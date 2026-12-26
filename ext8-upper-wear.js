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
  const outfit=portraitUniforms.outfit.value,x=Math.abs(p.x);
  if(!style&&outfit<.5){
    const tripo06=CHARACTER.id==='tripo-06';
    let top=5.46+.08*Math.exp(-(((x-.33)/.32)**2))-(tripo06?.14:.32)*smooth(.48,.70,x);
    if(CHARACTER.id==='mella')top-=.30*smooth(.43,.54,x)*(1-smooth(.20,.38,Math.abs(p.z)));
    if(tripo06)top+=(5.16-top)*smooth(.40,.66,x)*(1-smooth(.09,.42,Math.abs(p.z)));
    if(!tripo06 && x>.78-.14*smooth(5.08,5.50,p.y))top=-Infinity;
    return [portraitHem(p.z),top];
  }
  let bottom=shirtHem.front,top=5.6;
  if(!style){
    if(outfit<1.5){bottom=4.90;top=5.72-.10*Math.exp(-p.x*p.x/.08);}
    else if(outfit<3.5)top=5.76-.16*Math.exp(-p.x*p.x/.10);
    else if(outfit>3.5)top=5.18+.23*Math.exp(-(((x-.33)/.26)**2));
  }else{
    const front=smooth(.05,.32,p.z),cup=Math.exp(-Math.pow((x-.34)/.29,2));
    if(style===2){bottom=4.81;top=5.10+(5.43-.045*Math.cos(p.x*7)-5.10)*front;}
    else{bottom=4.88+(4.77+.10*(1-cup)-4.88)*front;top=5.10+(5.24+.29*cup-5.10)*front;}
  }
  if(style>0&&x>.78)top=Math.min(top,5.1);
  return [bottom,top];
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

// Fit each style from the original two ribbons, never from a previously fitted hem.
function fittedStraps(hem,clearance){
  const skin=mellaGarmentSurface(4.85,6.1,.56,true,REAL_PARTS.upper.geometry,REAL_PARTS.bodiceTriangles);
  const geometry=REAL_PARTS.parts.get('straps').geometry.clone();
  for(const name of Object.keys(geometry.attributes))if(name.startsWith('pose')||['garmentRest','textileOffset','fastenerSag','fastenerBack'].includes(name))geometry.deleteAttribute(name);
  const p=geometry.attributes.position,half=p.count/2,rows=half/2;
  const point=new THREE.Vector3(),direction=new THREE.Vector3();
  for(const block of [0,half])for(const sign of [1,-1])for(const edge of [0,1]){
    const front=sign===1,end=block+edge+(front?0:half-2);
    const delta=hem(p.getX(end),front)-p.getY(end);
    // Displace the seam, not every row to the seam height. Keep the crown intact.
    for(let row=0;row<rows*.27;row++){
      const i=end+sign*2*row,weight=1-smooth(0,.27,row/(rows-1));
      const x=p.getX(i),y=p.getY(i)+delta*weight;
      const hit=skin.raycast(point.set(x,y,2*sign),direction.set(0,0,-sign));
      if(!hit)throw new Error('肩带接缝采样未命中身体');
      const z=THREE.MathUtils.lerp(p.getZ(i),hit.z+sign*clearance,1-smooth(.19,.27,row/(rows-1)));
      p.setXYZ(i,x,y,z);
    }
  }
  geometry.computeVertexNormals();geometry.computeBoundingBox();geometry.computeBoundingSphere();
  return geometry;
}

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
  const strapGeometry=fittedStraps(
    (x,front)=>upperWearBounds(new THREE.Vector3(x,0,front?1:-1),1)[1]-.03,.012);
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
  // Registered garments use the shared picker, including its cutout rejection.
  if (textileOwners.has(REAL_PARTS.parts.get('bodice'))) return;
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

// Bits are anatomically left (+X), right (-X), and center back. No one bit implies another.
const upperFasteners = { mask:0, style:null, saved:new Map(), meshes:new Set(), drop:null,
  amount:{value:new THREE.Vector3()}, enabled:{value:0}, springs:[0,1,2].map(()=>({x:0,v:0})), poseActivity:null };
function wearableFasteners(){
  if(STYLING.outfit==='source')return false;
  return ['lace','cartoon','champagne'].includes(LOOK.upperWear)||
    (LOOK.upperWear==='outfit'&&STYLING.outfit==='portrait'&&!LOOK.bra);
}
function isShoulderRibbon(mesh){return mesh===upperFabric.straps||mesh===REAL_PARTS.parts.get('straps')||mesh.name==='lined-shoulder-straps';}
function rearFastenerZone(mesh,p){return (mesh===REAL_PARTS.parts.get('bodice')||mesh.name==='lined-underband')&&p.z<-.04&&Math.abs(p.x)<.14&&Math.abs(p.y-4.99)<.14;}
function upperFastenerAt(mesh,rest){
  if(!upperFasteners.enabled.value)return 0;
  return isShoulderRibbon(mesh)?(rest.x>0?1:2):rearFastenerZone(mesh,rest)?4:0;
}
function openRearGap(mesh,p){return upperFasteners.enabled.value&&rearFastenerZone(mesh,p)&&Math.abs(p.x)<.039*upperFasteners.amount.value.z;}

// The same two bind-space shapes drive the GPU and CPU picker, including the pose rows.
function bindUpperFastener(mesh){
  const f=upperFasteners;if(f.meshes.has(mesh))return;
  f.meshes.add(mesh);const g=mesh.geometry,m=mesh.material,rest=g.attributes.garmentRest||g.attributes.position;
  const sag=new THREE.Float32BufferAttribute(new Float32Array(rest.count*4),4),back=new THREE.Float32BufferAttribute(new Float32Array(rest.count*3),3);
  const strap=isShoulderRibbon(mesh);
  for(let i=0;i<rest.count;i++){
    const x=rest.getX(i),z=rest.getZ(i),sg=x<0?-1:1,front=smooth(-.21,.29,z),left=smooth(-.25,.25,x);
    const centerBack=(1-front)*(1-smooth(.11,.56,Math.abs(x))),free=1-centerBack;
    // Both ribbon ends stay sewn to the panel. The former shoulder crest rolls down and out.
    const crest=strap?Math.max(0,Math.sin(Math.PI*g.attributes.uv.getY(i))):0;
    sag.setXYZW(i,sg*(.031*front*free+.44*crest),-(.025+.132*front)*free-.65*crest,
      (.052+.074*smooth(4.99,5.43,rest.getY(i)))*front*free+(z<0?-.045:.04)*crest,left);
    back.setXYZ(i,sg*.095*centerBack,-.087*centerBack,-.115*centerBack);
  }
  g.setAttribute('fastenerSag',sag);g.setAttribute('fastenerBack',back);
  m.uniforms.openSupports=f.amount;m.uniforms.hasUpperClasp=f.enabled;
  const delta='(fastenerSag.xyz*mix(openSupports.y,openSupports.x,fastenerSag.w)+fastenerBack*openSupports.z)';
  let vs=m.vertexShader;
  if(vs.includes('shapeBody(position+textileOffset)'))vs=vs.replace('shapeBody(position+textileOffset)',`shapeBody(position+textileOffset+${delta})`);
  else vs=vs.replace('vLocal=shapedPosition;',`shapedPosition+=shapeBody(position+${delta})-shapeBody(position);vLocal=shapedPosition;`);
  m.vertexShader='uniform vec3 openSupports;attribute vec4 fastenerSag;attribute vec3 fastenerBack;varying vec3 fastenerRest;\n'+vs.replace('void main(){','void main(){fastenerRest=position;');
  if(mesh===REAL_PARTS.parts.get('bodice')||mesh.name==='lined-underband'){
    const at=m.fragmentShader.lastIndexOf('}');
    m.fragmentShader='uniform vec3 openSupports;uniform float hasUpperClasp;varying vec3 fastenerRest;\n'+m.fragmentShader.slice(0,at)+`
      if(hasUpperClasp>.5&&fastenerRest.z<-.04&&abs(fastenerRest.y-4.99)<.14){
        float x=abs(fastenerRest.x), y=abs(fastenerRest.y-4.99);
        if(x<.039*openSupports.z)discard;
        if(x<.061&&y<.036&&(x>.047||y>.025))gl_FragColor.rgb=mix(gl_FragColor.rgb,vec3(.67,.61,.53),.78);
      }`+m.fragmentShader.slice(at);
  }
  m.visible=!f.drop;m.needsUpdate=true;m.addEventListener('dispose',()=>f.meshes.delete(mesh));
}

function snapUpperSupports(){
  const f=upperFasteners;
  for(let i=0;i<3;i++){const value=+(!!(f.mask&(1<<i)));f.amount.value.setComponent(i,value);f.springs[i].x=value;f.springs[i].v=0;}
}
function syncUpperFasteners(style){
  const f=upperFasteners;f.enabled.value=Number(wearableFasteners());if(!f.enabled.value)style=null;if(style===f.style)return;
  if(f.mask){f.saved.set(f.style,{mask:f.mask,drop:f.drop});if(f.drop)f.drop.group.visible=false;}
  const next=f.saved.get(style);f.saved.delete(style);f.style=style;f.mask=next?.mask||0;f.drop=next?.drop||null;
  if(f.drop)f.drop.group.visible=true;for(const m of f.meshes)m.material.visible=!f.drop;snapUpperSupports();
}

// Once unsupported, snapshot the rendered garment in world coordinates. It no longer skins to the body.
const releasedUpperVertex=`varying vec2 vUv;varying vec3 vLocal,vPoint,vNormal,vRest,textileRest,textileDamageRest,fastenerRest;
attribute vec3 patternRest,damageRest;
void main(){vUv=uv;vRest=textileRest=fastenerRest=vLocal=patternRest;textileDamageRest=damageRest;
 vec4 p=modelMatrix*vec4(position,1.);vPoint=p.xyz;vNormal=mat3(modelMatrix)*normal;gl_Position=projectionMatrix*viewMatrix*p;}`;
function dropUpperGarment(){
  const group=new THREE.Group(),pieces=[],bounds=new THREE.Box3(),face=new THREE.Vector3(),rear=new THREE.Vector3();let nf=0,nb=0;
  group.name='released-upper';group.userData.landed=false;
  for(const mesh of upperFasteners.meshes){
    if(!clothVisible(mesh))continue;
    const src=mesh.geometry,p=src.attributes.position,g=new THREE.BufferGeometry(),start=new Float32Array(p.count*3);
    mesh.updateWorldMatrix(true,false);
    for(let i=0;i<p.count;i++){
      const q=POSE.id?posedClothPoint(mesh,i):clothPoint(mesh,new THREE.Vector3().fromBufferAttribute(p,i),i);
      q.applyMatrix4(mesh.matrixWorld);q.toArray(start,i*3);
      // The bodice is cut in its fragment shader; unused torso vertices are not part of its silhouette.
      if(mesh!==REAL_PARTS.parts.get('bodice')||(p.getY(i)>=(upperFabric.style?4.75:portraitHem(p.getZ(i)))&&p.getY(i)<=(upperFabric.style?5.55:5.60)))bounds.expandByPoint(q);
      if(!isShoulderRibbon(mesh)&&Math.abs(p.getX(i))<.42&&Math.abs(p.getY(i)-5.02)<.18){if(p.getZ(i)>.2){face.add(q);nf++;}else if(p.getZ(i)<-.07){rear.add(q);nb++;}}
    }
    // Own the snapshot attributes; disposing a fallen piece must not dispose any live GPU buffer.
    g.setIndex(src.index.clone());g.setAttribute('uv',src.attributes.uv.clone());g.setAttribute('patternRest',p.clone());g.setAttribute('damageRest',(src.attributes.garmentRest||p).clone());
    g.setAttribute('position',new THREE.BufferAttribute(start.slice(),3).setUsage(THREE.DynamicDrawUsage));g.computeVertexNormals();
    const uniforms={...mesh.material.uniforms,openSupports:{value:new THREE.Vector3(1,1,1)},hasUpperClasp:{value:1}};
    const material=new THREE.ShaderMaterial({vertexShader:releasedUpperVertex,fragmentShader:mesh.material.fragmentShader,uniforms,side:THREE.DoubleSide});
    const piece=new THREE.Mesh(g,material);piece.name=mesh.name;piece.frustumCulled=false;group.add(piece);
    if(typeof Environment!=='undefined')Environment.bindMesh(piece);
    if(typeof WaterEffects!=='undefined')WaterEffects.inheritSurface(mesh,piece);
    pieces.push({piece,start,land:new Float32Array(start.length),bow:new Float32Array(p.count)});
  }
  const center=bounds.getCenter(new THREE.Vector3()),forward=new THREE.Vector3(0,0,1).transformDirection(body.matrixWorld);
  if(nf&&nb){const dir=face.divideScalar(nf).sub(rear.divideScalar(nb));if(Math.hypot(dir.x,dir.z)>.1)forward.set(dir.x,0,dir.z);}
  forward.y=0;forward.normalize();const across=new THREE.Vector3(forward.z,0,-forward.x);
  // Open the band around the flanks, peel away from the torso, then settle in a folded crescent.
  for(const {piece,land,bow} of pieces){const rest=piece.geometry.attributes.patternRest;
    for(let i=0;i<rest.count;i++){const x=rest.getX(i),y=rest.getY(i),z=rest.getZ(i),a=Math.atan2(x,z),width=1.08*a/Math.PI,depth=1.56+(y-4.93)*.56+.10*Math.cos(2*a);
      land[3*i]=center.x+forward.x*depth+across.x*width;land[3*i+1]=center.y+.018+.043*(1+Math.cos(3*a+5*y))+.08*Math.max(0,z);
      land[3*i+2]=center.z+forward.z*depth+across.z*width;bow[i]=Math.sign(x)*(.21+.90*(1-smooth(-.25,.22,z)));
    }
  }
  const sweep=bounds.clone(),q=new THREE.Vector3();
  for(const {land} of pieces)for(let k=0;k<land.length;k+=3){q.fromArray(land,k);q.y-=center.y;sweep.expandByPoint(q);}
  sweep.expandByVector(new THREE.Vector3(1.12*Math.abs(across.x),.18,1.12*Math.abs(across.z)));
  scene.add(group);return {group,pieces,across,sweep,centerY:center.y,time:0,duration:Math.max(.7,Math.sqrt(Math.max(.1,center.y)/4.3))};
}
function disposeUpperDrop(drop){
  if(!drop)return;drop.group.removeFromParent();for(const {piece} of drop.pieces){piece.geometry.dispose();piece.material.dispose();}
}
function restoreUpperSupports(mask){
  const f=upperFasteners;disposeUpperDrop(f.drop);f.drop=null;f.mask=mask;snapUpperSupports();for(const mesh of f.meshes)mesh.material.visible=true;
}
function resetUpperFasteners(){
  for(const state of upperFasteners.saved.values())disposeUpperDrop(state.drop);upperFasteners.saved.clear();restoreUpperSupports(0);
}
function releaseUpperFastener(bit){
  const f=upperFasteners;if(!f.enabled.value||!bit||(f.mask&bit)||!REAL_PARTS.ready||POSE.busy)return false;
  const next=f.mask|bit,drop=next===7?dropUpperGarment():null;
  lastTear=[{supports:f.mask}];f.mask=next;f.drop=drop;
  if(drop)for(const mesh of f.meshes)mesh.material.visible=false;
  if(upperMotion.matches)stepUpperFasteners(0);showStatus();pulseUpperWear();return true;
}
function stepUpperFasteners(dt){
  if(!REAL_PARTS.ready||typeof POSE==='undefined')return;
  const f=upperFasteners;
  if(f.poseActivity!==POSE.busy){f.poseActivity=POSE.busy;fastenerControls.disabled=POSE.busy||!HAPTICS.enabled||HAPTICS.mode!=='pull';}
  if(!f.mask)return;
  for(let i=0;i<3;i++){
    const target=Number(!!(f.mask&(1<<i))),s=f.springs[i];if(s.x===target&&s.v===0)continue;
    clothSpringStep(s,target,12,.72,dt);if(upperMotion.matches||(Math.abs(s.x-target)<.0002&&Math.abs(s.v)<.001)){s.x=target;s.v=0;}f.amount.value.setComponent(i,s.x);
  }
  const d=f.drop;if(!d||d.group.userData.landed)return;
  d.time+=dt;const t=upperMotion.matches?1:Math.min(1,d.time/d.duration),h=smooth(0,.82,t),fold=smooth(.19,1,t),arc=4*h*(1-h);
  d.group.position.y=-d.centerY*t*t;
  for(const {piece,start,land,bow} of d.pieces){const p=piece.geometry.attributes.position,a=p.array;
    for(let i=0;i<p.count;i++){const k=i*3,b=bow[i]*arc;
      a[k]=start[k]+(land[k]-start[k])*h+d.across.x*b;a[k+1]=start[k+1]+(land[k+1]-start[k+1])*fold;
      a[k+2]=start[k+2]+(land[k+2]-start[k+2])*h+d.across.z*b;
    }p.needsUpdate=true;piece.geometry.computeVertexNormals();
  }
  d.group.userData.landed=t===1;
}
