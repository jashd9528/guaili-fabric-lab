'use strict';
// A fitted garment keeps its original surface; only the cloth lifts under a pull.
const upperFabric = {
  contact: { value: new THREE.Vector3(0, 5.2, .8) }, lift: { value: 0 },
  target: 0, velocity: 0, pointer: null, start: new THREE.Vector2(),
  straps: null, proxy: null, style: 0, view: null
};
const upperMotion = matchMedia('(prefers-reduced-motion: reduce)');
const upperSelector = document.getElementById('upperWear');
const upperBounce = document.getElementById('upperBounce');

function releaseUpperWear(reset = false) {
  const id = upperFabric.pointer;
  upperFabric.pointer = null; upperFabric.target = 0;
  if (id !== null) {
    if (canvas.hasPointerCapture(id)) canvas.releasePointerCapture(id);
    canvas.style.cursor = 'grab';
  }
  if (reset) { upperFabric.velocity = 0; upperFabric.lift.value = 0; }
}

function syncUpperWear() {
  const style = portraitUniforms.upperWear.value;
  if (style !== upperFabric.style) releaseUpperWear(true);
  upperFabric.style = style;
  upperBounce.disabled = !REAL_PARTS.ready || !style;
  if (!upperFabric.straps) return;
  upperFabric.straps.visible = style === 1 || style === 3;
}

function stepUpperWear(dt) {
  if (upperFabric.view !== viewMode || cameraGesture) releaseUpperWear();
  upperFabric.view = viewMode;
  if (upperMotion.matches) {
    upperFabric.lift.value += (upperFabric.target - upperFabric.lift.value) * (1 - Math.exp(-20 * dt));
    upperFabric.velocity = 0;
  } else {
    // Substeps keep the spring stable when rendering a detailed model on mobile.
    const steps = Math.max(1, Math.ceil(dt / .008)), h = dt / steps;
    for (let i = 0; i < steps; i++) {
      upperFabric.velocity += ((upperFabric.target - upperFabric.lift.value) * 180 - upperFabric.velocity * 13) * h;
      upperFabric.lift.value += upperFabric.velocity * h;
    }
  }
  if (!upperFabric.target && Math.abs(upperFabric.lift.value) < .0001 && Math.abs(upperFabric.velocity) < .001) {
    upperFabric.lift.value = upperFabric.velocity = 0;
  }
}

function upperWearBounds(p, style) {
  const front = smooth(.05, .32, p.z), cup = Math.exp(-Math.pow((Math.abs(p.x) - .34) / .29, 2));
  return style === 2 ? [4.81, 5.10 + (5.43 - .045 * Math.cos(p.x * 7) - 5.10) * front] :
    [4.88 + (4.77 + .10 * (1 - cup) - 4.88) * front, 5.10 + (5.24 + .29 * cup - 5.10) * front];
}

// This is the upper-torso subset of shapeBody, including the Mella bust correction.
// Use displayed dimensions for picking instead of raycasting the unshaped mesh.
function upperWearPoint(p) {
  return new THREE.Vector3(...MellaShape.point(p.toArray(),SHAPE_TWEEN,shapeLut));
}

function pickUpperWear(event) {
  const mesh = upperFabric.proxy, source = REAL_PARTS.parts.get('bodice').geometry.attributes.position;
  const target = mesh.geometry.attributes.position, p = new THREE.Vector3();
  for (let i = 0; i < source.count; i++) {
    p.fromBufferAttribute(source, i).copy(upperWearPoint(p)); target.setXYZ(i, p.x, p.y, p.z);
  }
  target.needsUpdate = true; mesh.geometry.computeBoundingSphere();
  mesh.matrixWorld.copy(body.matrixWorld);
  const rect = canvas.getBoundingClientRect(), picker = new THREE.Raycaster();
  picker.setFromCamera(new THREE.Vector2((event.clientX - rect.left) / rect.width * 2 - 1, 1 - (event.clientY - rect.top) / rect.height * 2), camera);
  for (const hit of picker.intersectObject(mesh)) {
    const local = body.worldToLocal(hit.point.clone()), f = hit.face;
    const a = new THREE.Vector3().fromBufferAttribute(target, f.a), b = new THREE.Vector3().fromBufferAttribute(target, f.b), c = new THREE.Vector3().fromBufferAttribute(target, f.c);
    const bary = THREE.Triangle.getBarycoord(local, a, b, c, new THREE.Vector3());
    const rest = new THREE.Vector3().fromBufferAttribute(source, f.a).multiplyScalar(bary.x)
      .addScaledVector(new THREE.Vector3().fromBufferAttribute(source, f.b), bary.y)
      .addScaledVector(new THREE.Vector3().fromBufferAttribute(source, f.c), bary.z);
    const [bottom, top] = upperWearBounds(rest, upperFabric.style);
    // Back and side drags remain available to orbit the character.
    if (rest.z > .32 && rest.y >= bottom && rest.y <= top && Math.abs(rest.x) < .72) return rest;
  }
  return null;
}

function pulseUpperWear() {
  if (document.getElementById('touchPulse').checked && navigator.vibrate) navigator.vibrate(12);
}

REAL_PARTS.prepare.push(() => {
  const bodice = REAL_PARTS.parts.get('bodice');
  const material = bodice.material;
  Object.assign(material.uniforms, { upperContact: upperFabric.contact, upperLift: upperFabric.lift });
  material.vertexShader = 'uniform vec3 upperContact;uniform float upperLift;\n' + material.vertexShader.replace(
    'vec3 shapedNormal=shapeNormal(position,normal);', `vec3 shapedNormal=shapeNormal(position,normal);
    vec3 d=(position-upperContact)/vec3(.34,.30,.38);
    float weight=exp(-dot(d,d)*2.);
    float lift=max(0.,upperLift)*weight;
    shapedPosition+=shapedNormal*lift;
    shapedNormal=normalize(shapedNormal+vec3(d.x/.34,d.y/.30,0.)*lift*4.);`);
  material.needsUpdate = true;
  upperFabric.strapSource=material.clone();
  Object.assign(upperFabric.strapSource.uniforms,material.uniforms);
  upperFabric.proxy = new THREE.Mesh(bodice.geometry.clone(), new THREE.MeshBasicMaterial({side:THREE.FrontSide}));
  upperSelector.disabled = false;
  syncUpperWear();
});

function prepareUpperStraps(){
  if(upperFabric.straps)return;
  const material=upperFabric.strapSource;
  const strapMaterial = material.clone();
  // Cloning a uniform must not disconnect it from the shared body dimensions.
  Object.assign(strapMaterial.uniforms, shapeUniforms, portraitUniforms,
    { upperContact: upperFabric.contact, upperLift: upperFabric.lift });
  strapMaterial.fragmentShader = common + `uniform float upperWear;
    void main(){vec3 N=normalize(vNormal);if(!gl_FrontFacing)N=-N;
      vec3 dye=upperWear<1.5?vec3(.12,.065,.11):vec3(.44,.30,.27);
      gl_FragColor=vec4(dye*(.65+.35*max(dot(N,keyLight()),0.)),1.);}`;
  strapMaterial.side = THREE.DoubleSide;
  const strapGeometry = REAL_PARTS.parts.get('straps').geometry.clone();
  for(const name of Object.keys(strapGeometry.attributes))if(name.startsWith('pose'))strapGeometry.deleteAttribute(name);
  const sp = strapGeometry.attributes.position, skin = mellaGarmentSurface(-Infinity,Infinity,Infinity,false);
  // Anchor each end to this garment's edge, not the default outfit's neckline.
  const ends = [Infinity, Infinity, Infinity, Infinity];
  const endGroup = i => (sp.getX(i) < 0 ? 0 : 2) + (sp.getZ(i) > .02 ? 0 : 1);
  for (let i = 0; i < sp.count; i++) ends[endGroup(i)] = Math.min(ends[endGroup(i)], sp.getY(i));
  for (let i = 0; i < sp.count; i++) {
    const x = sp.getX(i), front = sp.getZ(i) > .02, sign = front ? 1 : -1;
    const end = ends[endGroup(i)], weight = 1 - smooth(end, 5.90, sp.getY(i));
    if (!weight) continue; // Preserve the already fitted shoulder crest.
    const top = upperWearBounds(new THREE.Vector3(x, end, front ? 1 : -1), 1)[1];
    const y = sp.getY(i) + (top - .03 - end) * weight;
    const hit = skin.raycast(new THREE.Vector3(x, y, sign * 2), new THREE.Vector3(0, 0, -sign));
    if (hit) sp.setXYZ(i, x, y, hit.z + sign * .012);
  }
  strapGeometry.computeVertexNormals(); strapGeometry.computeBoundingSphere();
  const straps = new THREE.Mesh(strapGeometry, strapMaterial);
  straps.name = 'upper-wear-straps'; body.add(straps); upperFabric.straps = straps;
  syncUpperWear();
}

upperSelector.addEventListener('change', () => {
  releaseUpperWear(true);
  LOOK.upperWear = upperSelector.value;
  LOOK.bra = LOOK.upperWear === 'lace-top';
  // Separate pieces leave a one-piece costume before applying the new upper piece.
  if (['full-lace', 'bunny', 'source'].includes(STYLING.outfit) && LOOK.upperWear !== 'outfit') {
    STYLING.outfit = 'portrait'; applyOutfit(); LOOK.bra = LOOK.upperWear === 'lace-top';
    document.getElementById('outfitStyle').value = STYLING.outfit;
  }
  applyLook(); if (!POSE.id && !POSE.busy) applyView('upper');
});
upperBounce.addEventListener('click', () => {
  releaseUpperWear(true); upperFabric.contact.value.set(.34, 5.18, .80);
  upperFabric.lift.value = .14; pulseUpperWear();
});

canvas.addEventListener('pointerdown', event => {
  if (!upperFabric.style || !REAL_PARTS.ready || viewMode === 'lower' || cameraGesture ||
      activePointer !== null || event.button !== 0 || event.altKey || !event.isPrimary) return;
  const contact = pickUpperWear(event);
  if (!contact) return;
  releaseUpperWear(true); upperFabric.contact.value.copy(contact);
  upperFabric.pointer = event.pointerId; upperFabric.start.set(event.clientX, event.clientY);
  upperFabric.target = .035; upperFabric.view = viewMode;
  canvas.setPointerCapture(event.pointerId); canvas.focus({preventScroll:true}); canvas.style.cursor = 'grabbing';
  pulseUpperWear(); event.preventDefault(); event.stopImmediatePropagation();
}, { capture: true });
canvas.addEventListener('pointermove', event => {
  if (event.pointerId !== upperFabric.pointer) return;
  const delta = Math.hypot(event.clientX - upperFabric.start.x, event.clientY - upperFabric.start.y);
  upperFabric.target = Math.min(.22, .035 + delta * camHeight / canvas.clientHeight * .65);
  event.preventDefault(); event.stopImmediatePropagation();
}, { capture: true });
for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) canvas.addEventListener(type, event => {
  if (event.pointerId === upperFabric.pointer) releaseUpperWear();
}, { capture: true });
// Window capture sees a second finger before the existing two-finger camera handler.
window.addEventListener('pointerdown', event => {
  if (upperFabric.pointer !== null && event.pointerId !== upperFabric.pointer) releaseUpperWear();
}, { capture: true });
window.addEventListener('blur', () => releaseUpperWear(true));
document.addEventListener('visibilitychange', () => { if (document.hidden) releaseUpperWear(true); });
viewBar.addEventListener('click', () => releaseUpperWear());
upperMotion.addEventListener('change', () => releaseUpperWear(true));
