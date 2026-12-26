'use strict';
const lowerWear = new Map();
const lowerGussetStockings = new Map();
const lowerSelector = document.getElementById('lowerWear');
const hipToggle = document.getElementById('hipInteraction');
const hipButton = document.getElementById('hipBounce');
const hipMotion = matchMedia('(prefers-reduced-motion: reduce)');
const hipInteraction = {
  enabled:false, pointer:null, target:new THREE.Vector3(), velocity:new THREE.Vector3(),
  start:new THREE.Vector3(), plane:new THREE.Plane(), ray:new THREE.Raycaster(),
  proxy:null, savedSkirt:true, previousStyle:null
};

function lowerWearMaterial(style) {
  const colors={bikini:[.87,.83,.75],highwaist:[.49,.26,.29],shorts:[.045,.075,.14],lace:[.06,.035,.065],cartoon:[.83,.73,.61]};
  const material=new THREE.ShaderMaterial({
    vertexShader,side:THREE.DoubleSide,
    uniforms:{tint:{value:new THREE.Color(...colors[style])},laceMap:{value:wardrobe.stockings[3].map},inspectionLight,edgeTexture:{value:edgeTexture}},
    fragmentShader:common+`uniform vec3 tint;uniform sampler2D laceMap;
    void main(){
      vec3 N=normalize(vNormal);if(!gl_FrontFacing)N=-N;
      float edge=1.-smoothstep(.008,.026,vUv.y);vec3 dye=tint;
      ${style==='lace'?`float pattern=texture2D(laceMap,vec2(vUv.x*14.,vLocal.y*7.)).g;
      dye=mix(tint,vec3(.25,.16,.23),smoothstep(.10,.8,pattern));`:''}
      ${style==='cartoon'?`vec2 p=vec2(vLocal.x/.16,(vLocal.y/sHeight-3.61)/.14);
      float front=smoothstep(.05,.22,vLocal.z);
      float bear=max(1.-smoothstep(.73,.78,length(p)),1.-smoothstep(.27,.32,length(vec2(abs(p.x)-.55,p.y-.58))));
      dye=mix(dye,vec3(.40,.24,.15),bear*front);
      float eyes=1.-smoothstep(.055,.085,length(vec2(abs(p.x)-.25,p.y-.12)));
      float nose=1.-smoothstep(.075,.10,length(vec2(p.x,p.y+.18)));
      dye=mix(dye,vec3(.10,.06,.04),max(eyes,nose)*front);`:''}
      dye*=1.-edge*.22;
      float weave=sin(vUv.x*1600.)*sin(vLocal.y*600.)*.006;
      vec3 C=(dye+weave)*(.64+.36*max(dot(N,keyLight()),0.));
      C+=.025*pow(max(dot(N,normalize(keyLight()+sightLine())),0.),28.);
      gl_FragColor=vec4(C,1.);
    }`
  });
  if(style==='cartoon')material.fragmentShader='uniform float sHeight;\n'+material.fragmentShader;
  injectShape(material);return material;
}

function releaseHipInteraction(reset=false) {
  const id=hipInteraction.pointer;
  hipInteraction.pointer=null;hipInteraction.target.set(0,0,0);
  if(id!==null){
    if(canvas.hasPointerCapture(id))canvas.releasePointerCapture(id);
    canvas.style.cursor='grab';
  }
  if(reset){hipInteraction.velocity.set(0,0,0);shapeUniforms.sHipOffset.value.set(0,0,0);}
}

function syncLowerWear() {
  const nativeShell=STYLING.outfit==='source';
  for(const [style,mesh] of lowerWear)mesh.visible=!nativeShell&&LOOK.panty===style;
  for(const [style,mesh] of lowerGussetStockings)mesh.visible=!nativeShell&&HAPTICS.stockings&&LOOK.panty===style&&!LOOK.crotchless;
  if(hipInteraction.previousStyle!==LOOK.panty)releaseHipInteraction(true);
  hipInteraction.previousStyle=LOOK.panty;
  const full=typeof STYLING!=='undefined'&&['full-lace','bunny'].includes(STYLING.outfit);
  hipToggle.disabled=!REAL_PARTS.ready||full;
  if(hipInteraction.enabled&&(LOOK.skirt||full)){
    hipInteraction.enabled=false;hipToggle.checked=false;releaseHipInteraction(true);
  }
  hipButton.disabled=!REAL_PARTS.ready||!hipInteraction.enabled;
}

function stepHipInteraction(dt) {
  if(cameraGesture||viewMode==='upper')releaseHipInteraction();
  const offset=shapeUniforms.sHipOffset.value;
  if(hipMotion.matches){
    offset.lerp(hipInteraction.target,1-Math.exp(-22*dt));hipInteraction.velocity.set(0,0,0);
  }else{
    const count=Math.max(1,Math.ceil(dt/.008)),h=dt/count;
    for(let i=0;i<count;i++)for(const axis of ['x','y','z']){
      hipInteraction.velocity[axis]+=((hipInteraction.target[axis]-offset[axis])*170-hipInteraction.velocity[axis]*12)*h;
      offset[axis]+=hipInteraction.velocity[axis]*h;
    }
  }
  if(hipInteraction.target.lengthSq()===0&&offset.lengthSq()<1e-8&&hipInteraction.velocity.lengthSq()<1e-6){
    offset.set(0,0,0);hipInteraction.velocity.set(0,0,0);
  }
}

// CPU equivalent of shapeBody for picking the displayed pelvis at all slider settings.
function lowerShapePoint(p) {
  const q=new THREE.Vector3(...MellaShape.point(p.toArray(),SHAPE_TWEEN,shapeLut));
  const center=shapeUniforms.sHipContact.value;
  const weight=Math.exp(-1.7*(((p.x-center.x)/.40)**2+((p.y-center.y)/.38)**2))*(1-smooth(-.18,.03,p.z));
  return q.addScaledVector(shapeUniforms.sHipOffset.value,weight);
}

function pickHipSurface(event) {
  const proxy=hipInteraction.proxy,position=proxy.geometry.attributes.position;
  const source=REAL_PARTS.upper.geometry.attributes.position,ids=proxy.geometry.userData.sourceIds;
  const p=new THREE.Vector3();
  for(let i=0;i<ids.length;i++){
    p.fromBufferAttribute(source,ids[i]);const q=lowerShapePoint(p);position.setXYZ(i,q.x,q.y,q.z);
  }
  proxy.geometry.computeBoundingSphere();proxy.matrixWorld.copy(body.matrixWorld);
  const r=canvas.getBoundingClientRect();
  hipInteraction.ray.setFromCamera(new THREE.Vector2((event.clientX-r.left)*2/r.width-1,1-(event.clientY-r.top)*2/r.height),camera);
  const hit=hipInteraction.ray.intersectObject(proxy)[0];
  if(!hit)return null;
  const local=body.worldToLocal(hit.point.clone()),face=hit.face;
  const vertices=[face.a,face.b,face.c].map(i=>new THREE.Vector3().fromBufferAttribute(position,i));
  const b=THREE.Triangle.getBarycoord(local,...vertices,new THREE.Vector3());
  const rest=new THREE.Vector3().fromBufferAttribute(source,ids[face.a]).multiplyScalar(b.x)
    .addScaledVector(new THREE.Vector3().fromBufferAttribute(source,ids[face.b]),b.y)
    .addScaledVector(new THREE.Vector3().fromBufferAttribute(source,ids[face.c]),b.z);
  if(rest.z>-.18||rest.y<3.10||rest.y>3.94||Math.abs(rest.x)<.10||Math.abs(rest.x)>.73)return null;
  return {rest,world:hit.point};
}

async function prepareLowerWear(style){
  if(lowerWear.has(style))return;
  const surface=REAL_PARTS.garmentSurface;
    await yieldModel();
    const geometry=createMellaBriefs(surface,style),mesh=new THREE.Mesh(geometry,lowerWearMaterial(style));
    mesh.name='lower-wear-'+style;mesh.renderOrder=3;mesh.visible=false;body.add(mesh);lowerWear.set(style,mesh);
    createLowerStocking(geometry,style);
  REAL_PARTS.lowerWearMeshes=[...lowerWear.values()];
  applyMellaPose();syncLowerWear();
}
function createLowerStocking(geometry,style){
    // Continue the stocking layer across the garment's sewn gusset as well.
    const start=geometry.userData.gussetStart,end=geometry.userData.outerCount||geometry.attributes.position.count,count=end-start;
    const cover=new THREE.BufferGeometry(),positions=geometry.attributes.position.array.slice(start*3,end*3);
    const normals=geometry.attributes.normal.array.slice(start*3,end*3),uvs=new Float32Array(count*2),wale=new Float32Array(count*3);
    for(let i=0;i<count;i++){
      for(let axis=0;axis<3;axis++)positions[i*3+axis]+=normals[i*3+axis]*.018;
      uvs[i*2]=.5+Math.atan2(positions[i*3],positions[i*3+2]+.04)/TAU;uvs[i*2+1]=positions[i*3+1]/torsoHeight;
      wale[i*3+1]=1;
    }
    cover.setAttribute('position',new THREE.BufferAttribute(positions,3));cover.setAttribute('normal',new THREE.BufferAttribute(normals,3));
    cover.setAttribute('uv',new THREE.BufferAttribute(uvs,2));cover.setAttribute('restWale',new THREE.BufferAttribute(wale,3));
    cover.setAttribute('stretch',new THREE.BufferAttribute(new Float32Array(count),1));
    cover.setAttribute('riseWeave',new THREE.BufferAttribute(new Float32Array(count*3),3));
    const source=legs[0].cloth.material,material=source.clone();
    Object.assign(material.uniforms,source.uniforms);
    // Resolve the center layer first so the underlying stocking is not blended
    // twice where the sewn panel rises above the skin-fitted leg shells.
    if(CHARACTER.sourceModel)material.depthWrite=true;
    material.fragmentShader='uniform float sHeight;\n'+material.fragmentShader.replace('vec3 damage=texture2D(integrity,vUv).rgb;',
      (CHARACTER.sourceModel?'':'if(abs(vLocal.x)>.145||vLocal.y>3.46*sHeight)discard;')+'vec3 damage=vec3(1.);');
    const layer=new THREE.Mesh(cover,material);layer.name='stocking-gusset-'+style;layer.renderOrder=CHARACTER.sourceModel?-1:4;
    layer.visible=false;body.add(layer);lowerGussetStockings.set(style,layer);
}
REAL_PARTS.prepare.push(()=>{
  const surface=REAL_PARTS.garmentSurface;
  if(CHARACTER.sourceModel)createLowerStocking(modalBriefs.geometry,'original');
  const ids=surface.triangles.flatMap(t=>t.ids),positions=new Float32Array(ids.length*3);
  const geometry=new THREE.BufferGeometry();geometry.setAttribute('position',new THREE.BufferAttribute(positions,3));
  geometry.userData.sourceIds=ids;
  hipInteraction.proxy=new THREE.Mesh(geometry,new THREE.MeshBasicMaterial({side:THREE.FrontSide}));
  lowerSelector.disabled=hipToggle.disabled=false;
  applyMellaPose();syncLowerWear();
});

lowerSelector.addEventListener('change',()=>{
  const style=lowerSelector.value;
  if(['full-lace','bunny','source'].includes(STYLING.outfit)){
    STYLING.outfit='portrait';applyOutfit();document.getElementById('outfitStyle').value='portrait';
  }
  LOOK.panty=style;applyLook();
});
hipToggle.addEventListener('change',()=>{
  releaseHipInteraction(true);hipInteraction.enabled=hipToggle.checked;
  if(hipInteraction.enabled){
    hipInteraction.savedSkirt=LOOK.skirt;LOOK.skirt=false;applyView('lower');
    angle=goalAngle=Math.PI;pitch=goalPitch=0;positionCamera();
  }else LOOK.skirt=hipInteraction.savedSkirt;
  applyLook();
});
hipButton.addEventListener('click',()=>{
  releaseHipInteraction(true);shapeUniforms.sHipContact.value.set(.36,3.48);
  shapeUniforms.sHipOffset.value.set(0,0,.12);
});
canvas.addEventListener('pointerdown',event=>{
  if(!hipInteraction.enabled||!REAL_PARTS.ready||viewMode==='upper'||cameraGesture||activePointer!==null||
    event.button!==0||event.shiftKey||event.altKey||!event.isPrimary)return;
  const hit=pickHipSurface(event);if(!hit)return;
  releaseHipInteraction(true);hipInteraction.pointer=event.pointerId;
  shapeUniforms.sHipContact.value.set(hit.rest.x,hit.rest.y);
  hipInteraction.target.set(0,0,.075);hipInteraction.start.copy(hit.world);
  hipInteraction.plane.setFromNormalAndCoplanarPoint(camera.getWorldDirection(new THREE.Vector3()),hit.world);
  canvas.setPointerCapture(event.pointerId);canvas.focus({preventScroll:true});canvas.style.cursor='grabbing';
  event.preventDefault();event.stopImmediatePropagation();
},{capture:true});
canvas.addEventListener('pointermove',event=>{
  if(event.pointerId!==hipInteraction.pointer)return;
  const r=canvas.getBoundingClientRect(),ray=hipInteraction.ray;
  ray.setFromCamera(new THREE.Vector2((event.clientX-r.left)*2/r.width-1,1-(event.clientY-r.top)*2/r.height),camera);
  const point=ray.ray.intersectPlane(hipInteraction.plane,new THREE.Vector3());
  if(point){
    const delta=point.sub(hipInteraction.start).applyQuaternion(body.quaternion.clone().invert()).clampLength(0,.15);
    hipInteraction.target.set(delta.x*.65,delta.y*.65,.075+Math.min(.06,delta.length()*.4));
  }
  event.preventDefault();event.stopImmediatePropagation();
},{capture:true});
for(const type of ['pointerup','pointercancel','lostpointercapture'])canvas.addEventListener(type,event=>{
  if(event.pointerId===hipInteraction.pointer)releaseHipInteraction();
},{capture:true});
window.addEventListener('pointerdown',event=>{
  if(hipInteraction.pointer!==null&&event.pointerId!==hipInteraction.pointer)releaseHipInteraction();
},{capture:true});
window.addEventListener('blur',()=>releaseHipInteraction(true));
document.addEventListener('visibilitychange',()=>{if(document.hidden)releaseHipInteraction(true);});
viewBar.addEventListener('click',()=>releaseHipInteraction());
hipMotion.addEventListener('change',()=>releaseHipInteraction(true));
