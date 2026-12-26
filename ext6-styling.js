'use strict';
// Face morphs, hairstyles and outfits share the existing body and fabric controls.
const STYLING = { jaw: 0, eyes: 0, nose: 0, lips: 0, hair: CHARACTER.sourceModel ? 'source' : 'waves', length: 1, volume: 1, curl: .5,
  noseWidth: 0, mouthWidth: 0, chinLength: 0,
  color: '#3c302c', outfit: CHARACTER.nativeOutfit ? 'source' : 'portrait', boots: false };
const styleUniforms = {
  outfitMode: { value: 0 }, laceMap: { value: wardrobe.stockings[3].map },
  hairTint: { value: new THREE.Color(STYLING.color) }, hairMode: { value: 0 }, laceTop: { value: 0 }
};
const laceSurface = `
vec3 outfitLace(vec3 p,vec3 N){
 float pattern=texture2D(laceMap,vec2(atan(p.x,p.z)/tau*4.,p.y*1.6)).g;
 vec3 dye=mix(vec3(.20,.15,.16),vec3(.025,.023,.032),smoothstep(.08,.65,pattern));
 return dye*(.72+.27*max(dot(N,keyLight()),0.)+.10*max(dot(N,normalize(vec3(.65,.30,-.65))),0.));
}`;
for (const leg of legs) {
  const material = leg.cloth.material;
  material.uniforms.outfitMode = styleUniforms.outfitMode;
  material.uniforms.laceMap = styleUniforms.laceMap;
  material.fragmentShader = material.fragmentShader.replace('void main(){', 'uniform float outfitMode;uniform sampler2D laceMap;\n' + laceSurface + '\nvoid main(){')
    .replace('gl_FragColor=vec4(C,clamp(density*intact,0.,.98));', `
 // Fade the overlapping front and back of the sheer shell at grazing angles.
 if(patterned<.5)density*=mix(gl_FrontFacing?.24:.06,1.,smoothstep(.09,.55,facing));
 if(outfitMode>1.5&&outfitMode<2.5){C=outfitLace(vLocal,N);density=1.;}
 if(outfitMode>2.5){
  float suit=smoothstep(3.18+.42*smoothstep(.08,.60,abs(vLocal.x)),3.20+.42*smoothstep(.08,.60,abs(vLocal.x)),vLocal.y);
  vec3 satin=vec3(.075,.065,.095)*(.72+.27*max(dot(N,keyLight()),0.)+.10*max(dot(N,normalize(vec3(.65,.30,-.65))),0.));
  C=mix(C,satin,suit);density=mix(density,1.,suit);
 }
 gl_FragColor=vec4(C,clamp(density*intact,0.,.98));`);
  material.needsUpdate = true;
}
const skirtCutUniforms = { skirtLength: { value: 1 }, skirtFlare: { value: 1 } };
const skirtHullTexture=new THREE.DataTexture(new Float32Array(SHAPE_LUT_N*64*4),64,SHAPE_LUT_N,THREE.RGBAFormat,THREE.FloatType);
skirtHullTexture.needsUpdate=true;
let skirtHullKey='';
function updateSkirtHull(){
 if(!shapeLut.skirtRings)return;
 const key=JSON.stringify(SHAPE_TWEEN);if(key===skirtHullKey)return;
 skirtHullTexture.image.data=MellaShape.skirtHull(shapeLut,SHAPE_TWEEN);skirtHullTexture.needsUpdate=true;skirtHullKey=key;
}
for (const mesh of [skirt, skirtPile, hemFacing]) {
  const material = mesh.material;
  Object.assign(material.uniforms, skirtCutUniforms);
  material.uniforms.sSkirtHull={value:skirtHullTexture};
  const skirtShape=`uniform float skirtLength,skirtFlare;
${MellaShape.skirtGlsl(SHAPE_LUT_N,SHAPE_LUT_DY)}
vec3 shapeSkirt(vec3 p){
 vec3 q=shapeBody(p);float flare=1.+(skirtFlare-1.)*(1.-smoothstep(2.5,3.92,p.y));
 q.y=3.92*sHeight+(q.y-3.92*sHeight)*skirtLength;q.xz*=flare;return skirtClearance(q);
}
vec3 skirtNormal(vec3 p,vec3 n){
 const float e=.0032;vec3 q=shapeSkirt(p);
 vec3 dx=(shapeSkirt(p+vec3(e,0.,0.))-q)/e,dy=(shapeSkirt(p+vec3(0.,e,0.))-q)/e,dz=(shapeSkirt(p+vec3(0.,0.,e))-q)/e;
 return normalize(cross(dy,dz)*n.x+cross(dz,dx)*n.y+cross(dx,dy)*n.z);
}
`;
  material.vertexShader=material.vertexShader.replace('vec4 region=vec4(1.);','vec4 region=vec4(0.,1.,0.,0.);').replace('void main(){',skirtShape+'\nvoid main(){')
   .replace('vec3 shapedPosition=shapeBody(position);','vec3 shapedPosition=shapeSkirt(position);')
   .replace('vec3 shapedNormal=shapeNormal(position,normal);','vec3 shapedNormal=skirtNormal(position,normal);');
  material.needsUpdate = true;
}
const hairstyleGroup = new THREE.Group(), costumeGroup = new THREE.Group();
body.add(hairstyleGroup, costumeGroup);
let outfitBefore = null;
const hairAssets = new Map();
let hairReady = false, hairLoading = false;

async function loadHairstyles() {
  const name=STYLING.hair==='ponytail'?'ponytail01':'long01';
  if (hairAssets.has(name) || hairLoading || ['bun','source'].includes(STYLING.hair)) return;
  hairLoading = true;
  const status = document.createElement('div');
  status.className = 'model-status'; status.setAttribute('role', 'status');
  status.dataset.asset = 'hair';
  status.style.top=portraitQuality==='mobile'?'198px':'156px';
  status.textContent = '发型加载中…';
  if (!REAL_PARTS.loading) stage.appendChild(status);
  const loadedTextures = [];
  try {
    const results = await Promise.allSettled([name].map(async name => {
      const response = await fetch('./assets/hair-' + name + '.stream.json');
      if (!response.ok) throw new Error('发型资源读取失败：' + name);
      const manifest = await response.json();
      const resources=await Promise.allSettled([
        readCheckedBinary('./assets/runtime/'+manifest.file,manifest.bytes,manifest.sha256),
        new THREE.TextureLoader().loadAsync('./assets/hair-' + name + '.png?v=hair-polish-3').then(t=>{loadedTextures.push(t);return t;})
      ]);
      const failed=resources.find(r=>r.status==='rejected');if(failed)throw failed.reason;
      const [binary,texture]=resources.map(r=>r.value);
      const data=Object.fromEntries(Object.entries(manifest.fields).map(([key,field])=>[key,new (key==='index'?Uint32Array:Float32Array)(binary,field.offset,field.length)]));
      texture.flipY = false;
      texture.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
      return [name, { data, texture }];
    }));
    const failure = results.find(result => result.status === 'rejected');
    if (failure) throw failure.reason;
    for (const result of results) hairAssets.set(...result.value);
    hairReady = true;if(REAL_PARTS.ready)buildHairstyle();syncHairControls();status.remove();
  } catch (error) {
    for (const texture of loadedTextures) texture.dispose();
    status.setAttribute('role', 'alert'); status.textContent = '发型加载失败。';
    const retry = document.createElement('button'); retry.type = 'button'; retry.textContent = '重试';
    retry.addEventListener('click', () => { status.remove(); loadHairstyles(); }, { once: true });
    status.style.pointerEvents = 'auto'; status.appendChild(retry); stage.appendChild(status);
    console.error('发型加载失败', error);
  } finally {
    hairLoading = false;
    syncHairControls();
  }
}

// Apply the same local field to skin and mouth parts; transform normals by its
// inverse transpose rather than recomputing across duplicated UV seam vertices.
function applyFaceDetails(geometry) {
  const landmarks = REAL_PARTS.sourceLook.defaults.faceLandmarks || { nose: 6.64, mouth: 6.44, chin: 6.25 };
  const fields = [
    [STYLING.noseWidth * .18, landmarks.nose, .14, .17, false],
    [STYLING.mouthWidth * .18, landmarks.mouth, .24, .10, false],
    [STYLING.chinLength * -.04, landmarks.chin, .28, .18, true]
  ].filter(([amount]) => amount !== 0);
  if (!fields.length) return;
  const positions = geometry.attributes.position.array, normals = geometry.attributes.normal.array;
  for (let i = 0; i < positions.length; i += 3) {
    const x = positions[i], y = positions[i + 1], z = positions[i + 2];
    if (y < 5.8 || y > 7.2 || Math.abs(x) > .8 || z <= -.08) continue;
    const t = Math.min(1, (z + .08) / .24), front = t * t * (3 - 2 * t);
    const frontDerivative = t < 1 ? 6 * t * (1 - t) / .24 : 0;
    let dx = 0, dy = 0, a = 1, b = 0, c = 0, d = 0, e = 1, f = 0;
    for (const [amount, center, width, height, vertical] of fields) {
      const u = x / width, v = (y - center) / height;
      const gaussian = Math.exp(-u * u - v * v), weight = gaussian * front;
      const wx = -2 * u / width * weight, wy = -2 * v / height * weight, wz = gaussian * frontDerivative;
      if (vertical) {
        dy += amount * weight; d += amount * wx; e += amount * wy; f += amount * wz;
      } else {
        dx += amount * x * weight; a += amount * (weight + x * wx); b += amount * x * wy; c += amount * x * wz;
      }
    }
    positions[i] = x + dx; positions[i + 1] = y + dy;
    const nx = normals[i], ny = normals[i + 1], nz = normals[i + 2];
    normals[i] = e * nx - d * ny;
    normals[i + 1] = a * ny - b * nx;
    normals[i + 2] = (b * f - e * c) * nx + (d * c - a * f) * ny + (a * e - b * d) * nz;
  }
}

function updateFace() {
  if (!REAL_PARTS.ready) return;
  for (const mesh of REAL_PARTS.morphs) {
    const g = mesh.geometry, p = g.attributes.position, n = g.attributes.normal;
    const { rest, normals, morphs } = g.userData.portrait;
    p.array.set(rest); n.array.set(normals);
    for (const key of ['jaw', 'eyes', 'nose', 'lips']) {
      const value = STYLING[key];
      if (!value) continue;
      const delta = morphs[key + (value < 0 ? '_min' : '_max')], weight = Math.abs(value);
      for (let i = 0; i < p.array.length; i++) {
        p.array[i] += delta.position[i] * weight;
        n.array[i] += delta.normal[i] * weight;
      }
    }
    applyFaceDetails(g);
    g.normalizeNormals();
    p.needsUpdate = n.needsUpdate = true;
    g.computeBoundingSphere();
  }
  applyMellaPose();
}

function clearStyleGroup(group) {
  const materials = new Set();
  for (const mesh of [...group.children]) {
    group.remove(mesh);
    mesh.geometry.dispose();
    materials.add(mesh.material);
  }
  for (const material of materials) material.dispose();
}

function buildHairstyle() {
  if (!REAL_PARTS.ready) return;
  clearStyleGroup(hairstyleGroup);
  const available=hairAssets.has(STYLING.hair==='ponytail'?'ponytail01':'long01');
  const native = REAL_PARTS.parts.get('source-hair');
  if (native) native.visible = STYLING.hair === 'source';
  REAL_PARTS.parts.get('updo').visible = STYLING.hair !== 'source' && (STYLING.hair === 'bun' || !available);
  REAL_PARTS.parts.get('scalp').visible = STYLING.hair !== 'source' && (['bun', 'ponytail'].includes(STYLING.hair) || !available);
  REAL_PARTS.parts.get('hairpin').visible = STYLING.hair === 'bun' && STYLING.outfit === 'portrait';
  setHairColor();
  if (STYLING.hair === 'source') { updateHairShape(); return; }
  if (STYLING.hair === 'bun' || !available) return;
  const asset = hairAssets.get(STYLING.hair === 'ponytail' ? 'ponytail01' : 'long01');
  const material = new THREE.ShaderMaterial({
    vertexShader, side: THREE.DoubleSide, alphaToCoverage: true, transparent: false, depthWrite: true,
    uniforms: { hairTint: styleUniforms.hairTint, hairMap: { value: asset.texture }, inspectionLight, edgeTexture: { value: edgeTexture } },
    fragmentShader: common + `
uniform vec3 hairTint; uniform sampler2D hairMap;
void main(){
 vec4 strand=texture2D(hairMap,vUv);
 float edgeWidth=clamp(fwidth(strand.a),1./255.,.12);
 float coverage=smoothstep(.35-edgeWidth,.35+edgeWidth,strand.a);if(coverage<=0.)discard;
 vec3 N=normalize(vNormal);if(!gl_FrontFacing)N=-N;
 float detail=.39+pow(strand.r,1.15)*.81;
 float fiber=sin(vUv.x*1800.+sin(vUv.y*12.)*.6)*sin(vUv.x*2900.+vUv.y*2.);
 detail*=.95+.05*fiber/max(1.,fwidth(vUv.x)*2900.);
 vec3 dp1=dFdx(vPoint),dp2=dFdy(vPoint);vec2 duv1=dFdx(vUv),duv2=dFdy(vUv);
 vec3 strandDirection=duv1.x*dp2-duv2.x*dp1;
 strandDirection=normalize(strandDirection+N*1.e-7);
 float along=dot(strandDirection,normalize(keyLight()+sightLine()));
 float shine=pow(max(0.,1.-along*along),19.)*max(dot(N,keyLight()),0.);
 float rim=pow(1.-abs(dot(N,sightLine())),3.)*max(dot(N,edgeLight()),0.);
 vec3 C=hairTint*detail*(.68+.45*max(dot(N,keyLight()),0.));
 C+=vec3(.077,.063,.055)*shine*detail+vec3(.14,.16,.21)*rim;
 gl_FragColor=vec4(C,coverage);
}`
  });
  injectShape(material);
  const geometry = new THREE.BufferGeometry();
  for (const [key, size] of [['position', 3], ['normal', 3], ['uv', 2]]) {
    geometry.setAttribute(key, new THREE.Float32BufferAttribute(asset.data[key], size));
  }
  geometry.setIndex(new THREE.BufferAttribute(asset.data.index,1));
  hairstyleGroup.add(new THREE.Mesh(geometry, material));
  updateHairShape();
}
// Reuse the current mesh/material while editing; always deform source coordinates.
function updateHairShape() {
  if (STYLING.hair === 'source') {
    const geometry = REAL_PARTS.parts.get('source-hair').geometry;
    const rest = geometry.userData.portrait.rest, p = geometry.attributes.position;
    const frame=REAL_PARTS.sourceLook.defaults.headFrame;
    for (let i = 0; i < p.count; i++) {
      let x=rest[i*3],y=rest[i*3+1],z=rest[i*3+2];
      if(STYLING.volume===1&&STYLING.length===1){p.setXYZ(i,x,y,z);continue;}
      const c=Math.cos(frame?.rotationZ||0),s=Math.sin(frame?.rotationZ||0);
      if(frame){const dx=x-frame.pivot[0]-frame.offset[0],dy=y-frame.pivot[1]-frame.offset[1];x=frame.pivot[0]+dx*c+dy*s;y=frame.pivot[1]-dx*s+dy*c;z-=frame.offset[2];}
      const lower = 1-smooth(6.15,6.8,y);
      x*=1+(STYLING.volume-1)*lower;if(y<6.8)y=6.8+(y-6.8)*STYLING.length;
      if(frame){const dx=x-frame.pivot[0],dy=y-frame.pivot[1];x=frame.pivot[0]+dx*c-dy*s+frame.offset[0];y=frame.pivot[1]+dx*s+dy*c+frame.offset[1];z+=frame.offset[2];}
      p.setXYZ(i,x,y,z);
    }
    p.needsUpdate = true;
    if (STYLING.volume === 1 && STYLING.length === 1) {
      geometry.attributes.normal.array.set(geometry.userData.portrait.normals);
      geometry.attributes.normal.needsUpdate = true;
    } else geometry.computeVertexNormals();
    geometry.computeBoundingSphere();
    return;
  }
  if (!hairstyleGroup.children.length) return;
  const geometry = hairstyleGroup.children[0].geometry;
  const source = hairAssets.get(STYLING.hair === 'ponytail' ? 'ponytail01' : 'long01').data.position;
  const p = geometry.attributes.position;
  for (let i = 0; i < p.count; i++) {
    let x = source[i * 3] * 1.15, y = source[i * 3 + 1] - .34, z = (source[i * 3 + 2] + .08) * 1.24 - .13;
    if (STYLING.hair !== 'ponytail') y -= .04 * smooth(6.85, 7.25, y);
    const lower = 1 - smooth(6.25, 6.85, y);
    // The source hair's lower locks must clear the fitted shoulders and chest.
    z += (z > .02 ? .26 : -.06) * lower;
    if (y < 6.8) y = 6.8 + (y - 6.8) * STYLING.length;
    x *= 1 + (STYLING.volume - 1) * lower;
    if (STYLING.hair === 'waves') x += Math.sign(x) * .14 * STYLING.curl * Math.sin((6.8 - y) * 7) * lower;
    const frame=REAL_PARTS.sourceLook.defaults.headFrame;
    if(frame){
      const a=frame.rotationZ,c=Math.cos(a),s=Math.sin(a),scale=frame.scale||1,dx=(x-frame.pivot[0])*scale,dy=(y-frame.pivot[1])*scale;
      x=frame.pivot[0]+dx*c-dy*s+frame.offset[0];y=frame.pivot[1]+dx*s+dy*c+frame.offset[1];z=z*scale+frame.offset[2];
    }
    p.setXYZ(i, x, y, z);
  }
  p.needsUpdate = true;
  geometry.computeVertexNormals();
  // UV seams duplicate vertices; share their normals without welding the UVs.
  const groups = geometry.userData.hairNormalGroups ||= (() => {
    const grouped = new Map();
    for (let i = 0; i < source.length; i += 3) {
      const key = [source[i], source[i + 1], source[i + 2]].map(v => Math.round(v * 1e5)).join(',');
      if (!grouped.has(key)) grouped.set(key, []);
      grouped.get(key).push(i / 3);
    }
    return [...grouped.values()].filter(ids => ids.length > 1);
  })();
  const normals = geometry.attributes.normal, normal = new THREE.Vector3();
  for (const ids of groups) {
    normal.set(0, 0, 0);
    for (const i of ids) normal.add(new THREE.Vector3().fromBufferAttribute(normals, i));
    normal.normalize();
    for (const i of ids) normals.setXYZ(i, normal.x, normal.y, normal.z);
  }
  normals.needsUpdate = true;
  geometry.computeBoundingSphere();
}
function setHairColor() {
  const c = new THREE.Color(STYLING.color);
  const source = new THREE.Color().fromArray(REAL_PARTS.sourceLook.defaults.hairColor);
  if (STYLING.color === '#' + source.getHexString()) c.copy(source);
  for (const name of ['updo', 'scalp']) REAL_PARTS.parts.get(name).material.color.copy(c);
  const native = REAL_PARTS.parts.get('source-hair');
  if (native) native.material.color.setRGB(c.r/source.r, c.g/source.g, c.b/source.b);
  c.convertLinearToSRGB();
  styleUniforms.hairTint.value.copy(c);
  portraitUniforms.hairTint.value.copy(c);
}

function costumeMaterial(color) {
  const tint = new THREE.Color(color).convertLinearToSRGB();
  const material = new THREE.ShaderMaterial({
    vertexShader, uniforms: { tint: { value: tint }, inspectionLight, edgeTexture: { value: edgeTexture } },
    fragmentShader: common + `uniform vec3 tint;
void main(){vec3 N=normalize(vNormal);float l=max(dot(N,keyLight()),0.);
gl_FragColor=vec4(tint*(.58+.42*l)+.06*pow(max(dot(N,normalize(keyLight()+sightLine())),0.),22.),1.);}`
  });
  injectShape(material);
  return material;
}

function buildCostume() {
  clearStyleGroup(costumeGroup);
  if (STYLING.outfit !== 'bunny' && STYLING.outfit !== 'full-lace') return;
  const bottomMaterial = costumeMaterial('#181721');
  if (STYLING.outfit === 'full-lace') {
    bottomMaterial.uniforms.laceMap = styleUniforms.laceMap;
    bottomMaterial.fragmentShader = common + 'uniform sampler2D laceMap;\n' + laceSurface + '\nvoid main(){gl_FragColor=vec4(outfitLace(vLocal,normalize(vNormal)),1.);}';
  }
  const bottom = new THREE.Mesh(modalBriefs.geometry.clone(), bottomMaterial);
  bottom.renderOrder = 3;
  costumeGroup.add(bottom);
  if (STYLING.outfit === 'full-lace') return;
  const satin = costumeMaterial('#181721'), white = costumeMaterial('#f2ede5'), pink = costumeMaterial('#c997a3');
  function ellipsoid(material, position, scale) {
    const g = new THREE.SphereGeometry(1, 28, 22);
    g.scale(...scale); g.translate(...position);
    costumeGroup.add(new THREE.Mesh(g, material));
  }
  for (const side of [-1, 1]) {
    ellipsoid(satin, [side * .20, 7.94, -.12], [.13, .52, .055]);
    ellipsoid(pink, [side * .20, 7.95, -.062], [.078, .40, .015]);
    ellipsoid(satin, [side * .075, 6.28, .22], [.085, .048, .030]);
  }
  ellipsoid(white, [0, 6.30, .12], [.21, .070, .14]);
  ellipsoid(satin, [0, 6.28, .26], [.030, .032, .020]);
  ellipsoid(white, [0, 3.50, -.51], [.18, .18, .15]);
}

function applyOutfit() {
  styleUniforms.outfitMode.value = Math.max(0, ['sport', 'lace', 'full-lace', 'bunny'].indexOf(STYLING.outfit));
  const full = STYLING.outfit === 'full-lace' || STYLING.outfit === 'bunny';
  if (full && !outfitBefore) outfitBefore = { skirt: LOOK.skirt, panty: LOOK.panty, bra: LOOK.bra, color: fabric.color, denier: fabric.denier };
  if (full) {
    LOOK.skirt = false;
    LOOK.panty = 'none';
    LOOK.bra = false;
    fabric.color = STYLING.outfit === 'full-lace' ? 4 : 0;
    fabric.denier = STYLING.outfit === 'full-lace' ? 65 : 30;
  } else if (outfitBefore) {
    LOOK.skirt = outfitBefore.skirt;
    LOOK.panty = outfitBefore.panty;
    LOOK.bra = outfitBefore.bra;
    fabric.color = outfitBefore.color; fabric.denier = outfitBefore.denier;
    outfitBefore = null;
  }
  document.querySelector('#denier').value = fabric.denier;
  applyLook(); syncFabric(); buildCostume(); syncPortraitOutfit();
  VIEWS.full.top = VIEWS.upper.top = STYLING.outfit === 'bunny' ? 8.54 : 7.75;
  if (viewMode !== 'lower' && !POSE.id && !POSE.busy) applyView(viewMode);
}

function syncPortraitOutfit() {
  if (!REAL_PARTS.ready) return;
  const reference = STYLING.outfit === 'portrait';
  portraitUniforms.outfit.value = ['portrait', 'sport', 'lace', 'full-lace', 'bunny'].indexOf(STYLING.outfit);
  if ((LOOK.bra && reference) || LOOK.upperWear === 'lace-top') portraitUniforms.outfit.value = 2;
  const upperStyle = Math.max(0, ['outfit', 'lace', 'bandeau', 'cartoon'].indexOf(LOOK.upperWear));
  portraitUniforms.upperWear.value = upperStyle;
  const lined = LOOK.upperWear === 'champagne';
  const nativeOutfit = STYLING.outfit === 'source';
  const sourceShell = nativeOutfit && CHARACTER.sourceModel;
  portraitUniforms.sourceShoes.value = nativeOutfit && !STYLING.boots ? 1 : 0;
  portraitUniforms.sourceDress.value = nativeOutfit ? 1 : 0;
  REAL_PARTS.parts.get('bodice').visible = !lined && !nativeOutfit;
  for (const name of ['sleeves', 'straps']) REAL_PARTS.parts.get(name).visible = reference && !LOOK.bra && !upperStyle;
  if (lined) for (const name of ['sleeves', 'straps']) REAL_PARTS.parts.get(name).visible = false;
  if (typeof syncLinedLace === 'function') syncLinedLace();
  if (typeof syncUpperWear === 'function') syncUpperWear();
  if (REAL_PARTS.parts.has('source-dress')) {
    REAL_PARTS.parts.get('source-dress').visible = nativeOutfit;
    REAL_PARTS.parts.get('source-shoes').visible = nativeOutfit && (!STYLING.boots || sourceShell);
    if (nativeOutfit) {
      if (linedLace.upper) linedLace.upper.visible = false;
      if (upperFabric.straps) upperFabric.straps.visible = false;
      for (const mesh of skirtSet) mesh.visible = false;
    }
  }
  REAL_PARTS.parts.get('earrings').visible = reference && CHARACTER.id !== 'tripo-07';
  REAL_PARTS.parts.get('hairpin').visible = reference && STYLING.hair === 'bun';
  REAL_PARTS.parts.get('boots').visible = STYLING.boots && !sourceShell;
  if (REAL_PARTS.parts.has('boot-shoes')) REAL_PARTS.parts.get('boot-shoes').visible = STYLING.boots && !sourceShell;
  document.getElementById('portraitBoots').disabled = sourceShell;
  REAL_PARTS.feet.visible = false; // Feet belong to the continuous Mella skin.
  if (REAL_PARTS.stockingFeet) {
    REAL_PARTS.stockingFeet.visible = HAPTICS.stockings && !STYLING.boots && !nativeOutfit;
    ankleJoin.value = REAL_PARTS.stockingFeet.visible;
  }
}

function attachStyling() {
  const defaults = REAL_PARTS.sourceLook.defaults;
  STYLING.color = '#' + new THREE.Color().fromArray(defaults.hairColor).getHexString();
  document.getElementById('hairColor').value = STYLING.color;
  attachStockingFeet();
  updateFace(); applyOutfit(); buildHairstyle(); loadHairstyles();
  document.getElementById('faceEditor').disabled = false;
  syncFaceLoading();if(faceRequested)loadFaceMorphs();
  syncHairControls();
  document.getElementById('outfitStyle').value = STYLING.outfit;
  document.getElementById('skirtCut').value = 'mini';
  skirtCutUniforms.skirtLength.value = .78;
  skirtCutUniforms.skirtFlare.value = .97;
}

REAL_PARTS.prepare.push(attachStyling);

const ankleJoin = { value: false };
function attachStockingFeet() {
  const geometry = REAL_PARTS.feet.geometry.clone();
  const p = geometry.attributes.position, n = geometry.attributes.normal;
  const uv = geometry.attributes.uv, wale = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) {
    const side = p.getX(i) < 0 ? -1 : 1, center = REAL_PARTS.legCenter(0, side);
    const x = p.getX(i) - center.x, z = p.getZ(i) - center.z;
    const u = .5 + Math.atan2(x / .11, z / .13) / TAU;
    // Continue the ankle chart down and around the instep without reusing skin UVs.
    uv.setXY(i, u, (p.getY(i) - stanceHeight(0, side) - Math.max(0, z) * .45) / torsoHeight);
    wale[i * 3 + 1] = 1;
    p.setXYZ(i, p.getX(i) + n.getX(i) * .003, p.getY(i) + n.getY(i) * .003, p.getZ(i) + n.getZ(i) * .003);
  }
  geometry.setAttribute('restWale', new THREE.BufferAttribute(wale, 3));
  geometry.setAttribute('riseWeave', new THREE.BufferAttribute(new Float32Array(p.count * 3), 3));
  geometry.setAttribute('stretch', new THREE.BufferAttribute(new Float32Array(p.count), 1));
  const source = legs[0].cloth.material;
  // Split optical density across the shared ankle strip instead of stacking two dark layers.
  const joinWidth = .018;
  const finish = 'gl_FragColor=vec4(C,clamp(density*intact,0.,.98));';
  const footFragment = source.fragmentShader
    .replace('vec3 damage=texture2D(integrity,vUv).rgb;', `float ankle=vLocal.y/sHeight-(vLocal.x<0.?.018:0.);
      if(ankle>=${joinWidth})discard;vec3 damage=vec3(1.);`)
    .replace(finish, `${finish}
      if(ankle>0.)gl_FragColor.a=1.-pow(1.-gl_FragColor.a,1.-smoothstep(0.,${joinWidth},ankle));`);
  for (const leg of legs) {
    const mat = leg.cloth.material;
    mat.uniforms.ankleJoin = ankleJoin;
    mat.fragmentShader = 'uniform bool ankleJoin;\n' + mat.fragmentShader.replace(finish, `${finish}
      if(ankleJoin&&vUv.y<${joinWidth/torsoHeight})gl_FragColor.a=1.-pow(1.-gl_FragColor.a,smoothstep(0.,${joinWidth/torsoHeight},vUv.y));`);
    mat.needsUpdate = true;
  }
  const material = new THREE.ShaderMaterial({
    vertexShader: source.vertexShader,
    fragmentShader: footFragment.replace('uniform float outfitMode;', 'uniform float sHeight;uniform float outfitMode;'),
    uniforms: { ...source.uniforms }, transparent: true, depthWrite: false, side: THREE.DoubleSide
  });
  const mesh = new THREE.Mesh(geometry, material); mesh.name = 'stocking-feet'; mesh.renderOrder = 2;
  body.add(mesh); REAL_PARTS.stockingFeet = mesh;
}

// Extend the existing textile collection; swatches and simulated cloth share maps.
function textileTile(kind, colors) {
  const canvas = document.createElement('canvas'); canvas.width = canvas.height = 256;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = colors[0]; ctx.fillRect(0, 0, 256, 256);
  ctx.fillStyle = ctx.strokeStyle = colors[1];
  if (kind === 'plaid') {
    for (let i = 0; i < 256; i += 64) { ctx.fillRect(i, 0, 20, 256); ctx.fillRect(0, i, 256, 20); }
    ctx.fillStyle = colors[2];
    for (let i = 32; i < 256; i += 64) { ctx.fillRect(i, 0, 3, 256); ctx.fillRect(0, i, 256, 3); }
  } else if (kind === 'stripe') {
    for (let x = 0; x < 256; x += 32) ctx.fillRect(x, 0, 3, 256);
  } else if (kind === 'diamond') {
    ctx.lineWidth = 4;
    for (let i = -256; i <= 512; i += 64) for (const direction of [-1, 1]) {
      ctx.beginPath(); ctx.moveTo(i, 0); ctx.lineTo(i + direction * 256, 256); ctx.stroke();
    }
  } else {
    for (let y = 0; y < 256; y += 64) for (let x = 0; x < 256; x += 64) {
      const cx = x + 16 + (y % 128 ? 32 : 0), cy = y + 24;
      ctx.beginPath(); ctx.arc(cx, cy, kind === 'flower' ? 5 : 4, 0, TAU); ctx.fill();
      if (kind === 'flower') for (let a = 0; a < 6; a++) {
        ctx.beginPath(); ctx.ellipse(cx + Math.cos(a * TAU / 6) * 9, cy + Math.sin(a * TAU / 6) * 9, 5, 8, a * TAU / 6, 0, TAU); ctx.fill();
      }
    }
  }
  const texture = new THREE.CanvasTexture(canvas); texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  return texture;
}
wardrobe.stockings.push(
  { name: '黑色花卉蕾丝', ivory: 0, map: wardrobe.stockings[3].map, repeat: [5, 10] },
  { name: '黑色波点薄纱', ivory: 0, map: textileTile('dots', ['#292929', '#ffffff']), repeat: [3, 6] },
  { name: '黑色竖条纹', ivory: 0, map: textileTile('stripe', ['#242424', '#ffffff']), repeat: [3, 4] },
  { name: '菱格细网', ivory: 0, map: textileTile('diamond', ['#050505', '#ffffff']), repeat: [5, 9] },
  { name: '奶白波点', ivory: 1, map: textileTile('dots', ['#222222', '#ffffff']), repeat: [3, 6] },
  { name: '奶白小花', ivory: 1, map: textileTile('flower', ['#171717', '#ffffff']), repeat: [3, 7] }
);
for (const [name, kind, colors] of [
  ['奶茶格纹', 'plaid', ['#aa9583', '#5a4c46', '#ded1b6']],
  ['樱粉格纹', 'plaid', ['#c994a6', '#815f73', '#e7d8d0']],
  ['学院藏蓝', 'plaid', ['#283247', '#151d2c', '#8d9aaf']],
  ['灰白细格', 'plaid', ['#b5b5b3', '#686d74', '#e8e8df']],
  ['黑底碎花', 'flower', ['#242331', '#ad8394']],
  ['奶油波点', 'dots', ['#dcd1ba', '#665951']]
]) wardrobe.skirts.push({ name: name + '短裙', short: name, map: textileTile(kind, colors) });
body.traverse(mesh => {
  const material = mesh.material;
  if (material?.isShaderMaterial && material.fragmentShader.includes('if(skirtStyle>2.5)return')) {
    material.fragmentShader = material.fragmentShader.replace('if(skirtStyle>2.5)return', 'if(skirtStyle>2.5&&skirtStyle<3.5)return');
    material.needsUpdate = true;
  }
});
for (const [id, choices, key] of [['stockingSwatches', wardrobe.stockings, 'color'], ['skirtSwatches', wardrobe.skirts, 'skirt']]) {
  const container = document.getElementById(id); container.replaceChildren(); buildSwatches(container, choices, key);
}
syncFabric();

// Add one styling tab to the existing panel instead of opening a second editor.
const stylingTab = document.createElement('button'); stylingTab.type = 'button';
stylingTab.dataset.tab = 'styling'; stylingTab.setAttribute('role', 'tab');
stylingTab.setAttribute('aria-selected', 'false'); stylingTab.textContent = '造型';
lookPanel.querySelector('.look-tabs').prepend(stylingTab);
const stylingPane = document.createElement('div'); stylingPane.className = 'look-pane'; stylingPane.dataset.pane = 'styling';
stylingPane.innerHTML = `
 <fieldset id="faceEditor" class="appearance-group" disabled><legend>捏脸</legend>
 <div class="face-presets"><button type="button" id="faceCloseup">头部近景</button><button type="button" id="sourceFace">恢复原始脸型</button><button type="button" id="koreanPreset">韩系微调</button></div>
 ${[['jaw', '脸型 · 下颌'], ['chinLength', '下巴 · 长度'], ['eyes', '眼型 · 开合'], ['nose', '鼻梁 · 立体度'], ['noseWidth', '鼻翼 · 宽度'], ['lips', '唇形 · 饱满度'], ['mouthWidth', '嘴部 · 宽度']].map(([key, label]) => `<label class="look-row" for="style-${key}">${label}<output data-style-out="${key}"></output></label><input id="style-${key}" class="look-range" type="range" data-face="${key}" min="-1" max="1" step=".01" value="${STYLING[key]}">`).join('')}
 </fieldset>
 <fieldset id="hairEditor" class="appearance-group" disabled><legend>发型</legend>
 <label class="look-row" for="hairstyle">发型</label>
 <select id="hairstyle"><option value="straight">长直发</option><option value="waves">微卷长发</option><option value="ponytail">高马尾</option><option value="bun">盘发</option></select>
 <label class="look-row" for="hairLength">发长<output data-hair-out="length">1.00×</output></label><input id="hairLength" data-hair="length" class="look-range" type="range" min=".65" max="1.35" step=".01" value="1">
 <label class="look-row" for="hairVolume">蓬松度<output data-hair-out="volume">1.00×</output></label><input id="hairVolume" data-hair="volume" class="look-range" type="range" min="1" max="1.3" step=".01" value="1">
 <label class="look-row" for="hairCurl">卷曲度 · 微卷发型<output data-hair-out="curl">0.50</output></label><input id="hairCurl" data-hair="curl" class="look-range" type="range" min="0" max="1" step=".01" value=".5">
 <label class="look-row" for="hairColor">发色<input id="hairColor" type="color" value="${STYLING.color}"></label>
 <div class="face-presets"><button type="button" id="resetHair">恢复默认发型</button></div>
 </fieldset>`;
lookPanel.querySelector('[data-pane="wear"]').insertAdjacentHTML('afterbegin', `<div class="look-group"><h2>套装与裙型</h2>
 <label class="look-row" for="outfitStyle">穿搭套装</label>
 <select id="outfitStyle"><option value="portrait">银白刺绣 · 参考造型</option><option value="sport">运动上衣 + 短裙</option><option value="lace">花卉蕾丝上衣</option><option value="full-lace">全身蕾丝套装</option><option value="bunny">兔女郎套装</option></select>
 <label class="look-row" for="skirtCut">短裙版型</label>
 <select id="skirtCut"><option value="classic">经典百褶</option><option value="mini">短百褶</option><option value="flared">伞摆百褶</option></select>
 <label class="look-row" for="portraitBoots">黑色长靴<input id="portraitBoots" type="checkbox"></label>\n <p class="look-hint">更多短裙、丝袜花色在左下角“材质”中选择。</p></div>`);
lookPanel.querySelector('[data-tab="wear"]').textContent = '穿搭';
lookPanel.appendChild(stylingPane);
if (CHARACTER.sourceModel) {
  document.getElementById('hairstyle').add(new Option('原生长发', 'source'), 0);
  document.getElementById('outfitStyle').add(new Option(CHARACTER.id === 'tripo-07' ? '原生衬衫套装与高跟鞋（站姿预览）' : '原生针织裙与高跟鞋（站姿预览）', 'source'), 0);
  const note=document.createElement('p');note.className='look-hint';note.textContent='原生服装仅支持站姿预览。使用姿势库时，请选择常规穿搭。';document.getElementById('outfitStyle').after(note);
}
lookPanel.querySelector('.look-title h1').textContent = '角色与穿搭';
lookPanel.querySelector('.look-title small').textContent = 'STYLE · FABRIC';
lookOpener.title = '造型 · 身材 · 穿搭';
const stylingCss = document.createElement('style'); stylingCss.textContent = `
#lookPanel{left:auto;right:24px;top:100px;bottom:auto;transform:none;width:320px;max-height:calc(100dvh - 200px)}
#lookPanel select{width:100%;min-height:36px;border:1px solid var(--line);border-radius:7px;padding:6px;background:#fafaf4;color:var(--ink)}
.appearance-group{border:0;border-bottom:1px solid var(--line);margin:0 0 14px;padding:0 0 12px;min-width:0}
.appearance-group legend{font-size:13px;font-weight:600;margin-bottom:8px;color:var(--ink)}
.face-presets{display:flex;gap:6px;flex-wrap:wrap}
.face-presets button{padding:5px 8px;background:#e1e4da;border-radius:6px;font-size:11px;min-height:30px}
#hairColor{width:48px;height:28px;border:1px solid var(--line);padding:2px;border-radius:5px}
#lookPanel :is(select,button,input):focus-visible{outline:2px solid #56765d;outline-offset:3px}
.model-status button{margin-left:10px;padding:4px 10px;border:1px solid currentColor;border-radius:6px}
.model-status button:focus-visible{outline:2px solid #cfad74;outline-offset:3px}
@media(max-width:700px){#lookPanel{left:12px;right:12px;top:auto;bottom:90px;width:auto;max-height:43dvh;padding:16px}.look-tabs button{min-height:36px}}
`;
document.head.appendChild(stylingCss);
stylingTab.addEventListener('click', () => selectLookTab(stylingTab));
stylingTab.click();
for (const tab of lookPanel.querySelectorAll('[role="tab"]')) {
  const pane = lookPanel.querySelector(`[data-pane="${tab.dataset.tab}"]`);
  tab.id = 'look-tab-' + tab.dataset.tab; pane.id = 'look-pane-' + tab.dataset.tab;
  tab.setAttribute('aria-controls', pane.id); pane.setAttribute('role', 'tabpanel'); pane.setAttribute('aria-labelledby', tab.id);
}
// The cloth and pose tabs are appended later. Reuse their normal activation path.
lookPanel.querySelector('.look-tabs').addEventListener('keydown', event => {
  if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
  event.preventDefault();
  const tabs = [...event.currentTarget.children], index = tabs.indexOf(event.target);
  const next = event.key === 'Home' ? 0 : event.key === 'End' ? tabs.length - 1 : (index + (event.key === 'ArrowRight' ? 1 : -1) + tabs.length) % tabs.length;
  tabs[next].click(); tabs[next].focus();
});
function syncFaceControls() {
  for (const input of stylingPane.querySelectorAll('[data-face]')) {
    input.value = STYLING[input.dataset.face];
    stylingPane.querySelector(`[data-style-out="${input.dataset.face}"]`).textContent = Number(input.value).toFixed(2);
  }
}
const faceStatus=document.createElement('p');faceStatus.setAttribute('role','status');faceStatus.id='faceLoadStatus';faceStatus.className='look-hint';
document.querySelector('#faceEditor legend').after(faceStatus);
let faceRequested=false;
const faceChunkCache=new Map();
function syncFaceLoading(){
  for(const control of document.querySelectorAll('#faceEditor [data-face],#koreanPreset,#sourceFace'))control.disabled=!REAL_PARTS.faceReady;
  faceStatus.hidden=REAL_PARTS.faceReady;
  document.getElementById('faceEditor').setAttribute('aria-busy',String(!!REAL_PARTS.faceLoading));
}
function loadFaceMorphs({duringPreparation=false}={}){
  faceRequested=true;
  if(!REAL_PARTS.ready||(REAL_PARTS.loading&&!duringPreparation)||REAL_PARTS.faceReady)return Promise.resolve();
  if(REAL_PARTS.faceLoading)return REAL_PARTS.faceLoading;
  REAL_PARTS.faceLoading=(async()=>{
    faceStatus.hidden=false;faceStatus.setAttribute('role','status');faceStatus.textContent='读取捏脸数据…';
    try{
      const data=REAL_PARTS.stream,files=data.faceFiles||[{file:data.faceFile,offset:0,bytes:data.faceBytes,sha256:data.faceSha256}],progress=files.map(f=>faceChunkCache.has(f.sha256)?f.bytes:0);
      const results=await Promise.allSettled(files.map(async(file,i)=>{
        if(!faceChunkCache.has(file.sha256)){
          const chunk=await readCheckedBinary(CHARACTER.root+'/'+file.file,file.bytes,file.sha256,bytes=>{
            progress[i]=bytes;faceStatus.textContent='读取捏脸数据：'+(progress.reduce((a,b)=>a+b,0)/1e6).toFixed(1)+' / '+(data.faceBytes/1e6).toFixed(1)+' MB';
          });
          faceChunkCache.set(file.sha256,chunk);
        }
      }));
      const failure=results.find(r=>r.status==='rejected');if(failure)throw failure.reason;
      const buffer=new Uint8Array(data.faceBytes);let offset=0;
      for(const file of files){if(file.offset!==offset)throw new Error('捏脸分块顺序不匹配');const chunk=faceChunkCache.get(file.sha256);buffer.set(new Uint8Array(chunk),offset);offset+=chunk.byteLength;}
      if(offset!==data.faceBytes)throw new Error('捏脸数据长度不匹配');
      const digest=await crypto.subtle.digest('SHA-256',buffer);
      if(Array.from(new Uint8Array(digest),v=>v.toString(16).padStart(2,'0')).join('')!==data.faceSha256)throw new Error('捏脸数据版本不匹配');
      for(const [name,morphs] of Object.entries(data.faceParts)){
        if(!Object.keys(morphs).length)continue;
        const mesh=REAL_PARTS.parts.get(name);
        mesh.geometry.userData.portrait.morphs=Object.fromEntries(Object.entries(morphs).map(([key,fields])=>[key,Object.fromEntries(Object.entries(fields).map(([field,s])=>[field,new Float32Array(buffer.buffer,s.offset,s.length)]))]));
      }
      REAL_PARTS.faceReady=true;faceChunkCache.clear();updateFace();
    }catch(error){
      faceStatus.setAttribute('role','alert');faceStatus.textContent='捏脸数据加载失败，人物仍可浏览。';
      const retry=document.createElement('button');retry.type='button';retry.textContent='重试捏脸加载';retry.addEventListener('click',loadFaceMorphs,{once:true});faceStatus.appendChild(retry);
      console.error('捏脸数据加载失败',error);
    }finally{REAL_PARTS.faceLoading=null;syncFaceLoading();}
  })();
  syncFaceLoading();return REAL_PARTS.faceLoading;
}
new IntersectionObserver(entries=>{if(entries.some(e=>e.isIntersecting))loadFaceMorphs();}).observe(document.getElementById('faceEditor'));
syncFaceLoading();
for (const input of stylingPane.querySelectorAll('[data-face]')) input.addEventListener('input', () => {
  STYLING[input.dataset.face] = Number(input.value); updateFace(); syncFaceControls();
});
document.getElementById('faceCloseup').addEventListener('click', () => {
  angle = goalAngle = 0; pitch = goalPitch = 0; applyView('head');
});
document.getElementById('koreanPreset').addEventListener('click', () => {
  Object.assign(STYLING, { jaw: -.35, eyes: .18, nose: -.12, lips: .12, noseWidth: 0, mouthWidth: 0, chinLength: 0 }); updateFace(); syncFaceControls();
});
document.getElementById('sourceFace').addEventListener('click', () => {
  Object.assign(STYLING, { jaw: 0, eyes: 0, nose: 0, lips: 0, noseWidth: 0, mouthWidth: 0, chinLength: 0 }); updateFace(); syncFaceControls();
});
document.getElementById('hairstyle').addEventListener('change', e => {
  STYLING.hair = e.target.value;
  buildHairstyle();loadHairstyles(); syncHairControls();
});
function syncHairControls() {
  document.getElementById('hairEditor').disabled = !REAL_PARTS.ready;
  document.getElementById('hairstyle').value = STYLING.hair;
  for (const option of document.getElementById('hairstyle').options) option.disabled = hairLoading;
  document.getElementById('hairColor').value = STYLING.color;
  for (const input of stylingPane.querySelectorAll('[data-hair]')) {
    const key = input.dataset.hair;
    input.value = STYLING[key];
    input.disabled = (!hairReady && STYLING.hair !== 'source') || STYLING.hair === 'bun' || (key === 'curl' && STYLING.hair !== 'waves');
    stylingPane.querySelector('[data-hair-out="' + key + '"]').textContent = STYLING[key].toFixed(2) + (key === 'curl' ? '' : '×');
  }
}
for (const input of stylingPane.querySelectorAll('[data-hair]')) input.addEventListener('input', () => {
  STYLING[input.dataset.hair] = Number(input.value);
  updateHairShape(); syncHairControls();
});
document.getElementById('resetHair').addEventListener('click', () => {
  Object.assign(STYLING, { hair: CHARACTER.sourceModel ? 'source' : 'waves', length: 1, volume: 1, curl: .5,
    color: '#' + new THREE.Color().fromArray(REAL_PARTS.sourceLook.defaults.hairColor).getHexString() });
  buildHairstyle(); syncHairControls();
});
document.getElementById('hairColor').addEventListener('input', e => { STYLING.color = e.target.value; setHairColor(); });
document.getElementById('outfitStyle').addEventListener('change', e => {
  if(e.target.value==='source'&&(POSE.id||posePending())){e.target.value=STYLING.outfit;return;}
  if (STYLING.outfit !== 'source' && e.target.value !== 'source') { LOOK.upperWear = 'outfit'; LOOK.bra = false; }
  STYLING.outfit = e.target.value; applyOutfit();
});
document.getElementById('skirtCut').addEventListener('change', e => {
  const [length, flare] = { classic: [1, 1], mini: [.78, .97], flared: [1.08, 1.16] }[e.target.value];
  skirtCutUniforms.skirtLength.value = length; skirtCutUniforms.skirtFlare.value = flare;
});
syncFaceControls();
syncHairControls();
document.getElementById('portraitBoots').addEventListener('change', e => { STYLING.boots = e.target.checked; syncPortraitOutfit(); });

