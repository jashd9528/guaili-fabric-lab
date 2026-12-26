'use strict';
// Preserve Mella's anatomical rest shape. Garments fit the source, not vice versa.
const referenceFit = { ready:false, source:null, sections:null };
function calibrateReferenceBody(sections) {
  referenceFit.source=sections;
  referenceFit.sections=sections;
  referenceFit.ready=true;
  return sections;
}

// Match foot clearance and yarn coordinates to the fitted ankle instead of skin UVs.
const nativeStockingFeet=attachStockingFeet;
const stockingToeFit={start:.15,end:.28};
attachStockingFeet=function(){
 nativeStockingFeet();const g=REAL_PARTS.stockingFeet.geometry,p=g.attributes.position,n=g.attributes.normal,uv=g.attributes.uv;
 // Match the skin's projection order so coincident faces pass the same depth test.
 const material=REAL_PARTS.stockingFeet.material;
 material.vertexShader=material.vertexShader.replace('gl_Position=projectionMatrix*viewMatrix*p;',
   'gl_Position=projectionMatrix*(modelViewMatrix*vec4(shapedPosition,1.));');
 for(let i=0;i<p.count;i++){
  const side=p.getX(i)<0?-1:1,leg=legs[side<0?0:1],c=REAL_PARTS.legCenter(0,side),x=p.getX(i)-c.x,z=p.getZ(i)-c.z;
  const u=.5+Math.atan2(x,z)/TAU,turn=clamp(u*leg.U,0,leg.U),a=Math.min(leg.U-1,Math.floor(turn)),f=turn-a;
  const rim=leg.cloth.geometry.attributes.position,rimNormal=leg.cloth.geometry.attributes.normal,seam=rim.getY(0);
  p.setXYZ(i,p.getX(i)+n.getX(i)*.009,p.getY(i)+n.getY(i)*.009,p.getZ(i)+n.getZ(i)*.009);
  const blend=smooth(seam-.10,seam,p.getY(i));
  p.setXYZ(i,THREE.MathUtils.lerp(p.getX(i),THREE.MathUtils.lerp(rim.getX(a),rim.getX(a+1),f),blend),p.getY(i),
    THREE.MathUtils.lerp(p.getZ(i),THREE.MathUtils.lerp(rim.getZ(a),rim.getZ(a+1),f),blend));
  const normal=new THREE.Vector3().fromBufferAttribute(rimNormal,a).lerp(new THREE.Vector3().fromBufferAttribute(rimNormal,a+1),f);
  normal.lerp(new THREE.Vector3().fromBufferAttribute(n,i),1-blend).normalize();n.setXYZ(i,normal.x,normal.y,normal.z);
  uv.setXY(i,u,(p.getY(i)-seam-Math.max(0,z)*.45*(1-blend))/torsoHeight);
 }
 // Keep the original pattern for cuts and saved wetness. The shell is thicker than the nail folds.
 g.setAttribute('garmentRest',p.clone());
 const skin=REAL_PARTS.feet.geometry.attributes.position;
 for(let i=0;i<p.count;i++){
  const contact=smooth(stockingToeFit.start,stockingToeFit.end,skin.getZ(i));
  p.setXYZ(i,THREE.MathUtils.lerp(p.getX(i),skin.getX(i),contact),
    THREE.MathUtils.lerp(p.getY(i),skin.getY(i),contact),THREE.MathUtils.lerp(p.getZ(i),skin.getZ(i),contact));
 }
 p.needsUpdate=n.needsUpdate=uv.needsUpdate=true;g.computeBoundingSphere();
};

// Observation range and direction are independent. All presets retain clothing.
const inspection={direction:'front',focus:new THREE.Vector3(),size:new THREE.Vector3()};
const inspectionAngles={front:[0,0],side:[Math.PI/2,0],back:[Math.PI,0],above:[.2,55*Math.PI/180],below:[.2,-35*Math.PI/180],instep:[.3,.75],sole:[0,-1.42]};
VIEWS.feet={top:.65,bottom:-.55,width:1.8};
const footView=document.createElement('button');footView.type='button';footView.dataset.view='feet';footView.textContent='脚底';footView.setAttribute('aria-pressed','false');footView.setAttribute('aria-keyshortcuts','Shift+5');footView.title='脚底 / 正面全身（Shift + 5）';viewBar.appendChild(footView);
const directions=document.createElement('div');directions.className='inspection-directions';directions.setAttribute('role','group');directions.setAttribute('aria-label','观察方向');
directions.innerHTML=Object.entries({front:'正面',side:'侧面',back:'背面',above:'俯视',below:'仰视',instep:'脚背',sole:'脚底'}).map(([key,label])=>`<button type="button" data-direction="${key}" aria-pressed="${key==='front'}">${label}</button>`).join('');
stage.appendChild(directions);
const inspectionStyle=document.createElement('style');inspectionStyle.textContent=`
.inspection-directions{position:absolute;top:72px;left:50%;transform:translateX(-50%);display:flex;gap:3px;max-width:calc(100% - 24px);padding:4px;border:1px solid #d1e1db4a;border-radius:20px;background:var(--glass);pointer-events:auto}
.inspection-directions button{border:0;border-radius:15px;padding:6px 10px;background:transparent;color:#e8ecdf;white-space:nowrap;font-size:12px}
.inspection-directions button[aria-pressed=true]{background:#eff0e5;color:#2c4039}.inspection-directions button:focus-visible{outline:2px solid #c8e6cc;outline-offset:2px}
@media(max-width:700px){.views button{padding:5px 9px}.inspection-directions{top:114px;gap:0}.inspection-directions button{font-size:11px;padding:6px 8px}}
`;document.head.appendChild(inspectionStyle);
function inspectionBounds(mode) {
  if(REAL_PARTS.poseBounds?.[mode])return REAL_PARTS.poseBounds[mode].clone();
  const meshes=mode==='feet'?[REAL_PARTS.feet]:[REAL_PARTS.upper,REAL_PARTS.parts.get('source-head')];
  const activeMeshes=meshes.filter(Boolean),positions=activeMeshes.map(mesh=>mesh.geometry.attributes.position);
  const key=[REAL_PARTS.ready,...positions.map(p=>p.version),...Object.values(SHAPE_TWEEN)].join('/'),cached=inspectionBoundsCache.get(mode);
  if(key===cached?.key)return cached.box.clone();
  const v=mode==='lower'?{bottom:-.55,top:4.45}:VIEWS[mode],box=new THREE.Box3();
  if(positions.length){for(const mesh of activeMeshes){const p=mesh.geometry.attributes.position;for(let i=0;i<p.count;i++)if(p.getY(i)>=v.bottom&&p.getY(i)<=v.top){
    box.expandByPoint(bodyShapePoint(mesh,i));
  }
  }}else{box.set(new THREE.Vector3(-1,v.bottom,-.7),new THREE.Vector3(1,v.top,.9));}
  inspectionBoundsCache.set(mode,{key,box});return box.clone();
}
const inspectionBoundsCache=new Map();
let headHairBoundsKey='',headHairBoundsCache=new THREE.Box3();
function visibleHeadHairBounds(){
  const hairs=new Set();
  body.updateMatrixWorld(true);
  const sourceHair=REAL_PARTS.parts.get('source-hair');
  sourceHair?.traverseVisible(mesh=>{if(mesh.isMesh)hairs.add(mesh);});
  hairstyleGroup?.traverseVisible(mesh=>{if(mesh.isMesh)hairs.add(mesh);});
  const meshes=[...hairs].filter(mesh=>Array.isArray(mesh.material)?mesh.material.some(material=>material.visible):mesh.material.visible);
  const key=meshes.map(mesh=>mesh.uuid+'/'+mesh.geometry.uuid+'/'+mesh.geometry.attributes.position.version+'/'+mesh.matrixWorld.elements.join(',')).join('|');
  if(key===headHairBoundsKey)return headHairBoundsCache.clone();
  const inverse=body.matrixWorld.clone().invert(),bounds=new THREE.Box3();
  for(const mesh of meshes){
    mesh.geometry.computeBoundingBox();
    bounds.union(mesh.geometry.boundingBox.clone().applyMatrix4(mesh.matrixWorld).applyMatrix4(inverse));
  }
  headHairBoundsKey=key;headHairBoundsCache=bounds;return bounds.clone();
}
// Clipping follows every visible mesh, independently of the selected framing region.
function renderedBodyBounds() {
  body.updateWorldMatrix(true,true);
  if(REAL_PARTS.poseBounds?.full){
    const box=REAL_PARTS.poseBounds.full.clone();
    if(typeof POSE!=='undefined'&&POSE.livePreview&&POSE.shape){
      const s=SHAPE_TWEEN,b=POSE.shape;
      const margin=8*Math.abs(s.height-b.height)+1.4*(Math.abs(s.hip-b.hip)+Math.abs(s.waist-b.waist)+Math.abs(s.shoulder-b.shoulder))+.6*(Math.abs(s.thigh-b.thigh)+Math.abs(s.calf-b.calf))+.108*Math.abs(s.belly-b.belly)+.25*Math.abs(s.bust-b.bust)+.11*Math.abs(s.sag-b.sag);
      box.expandByScalar(margin);
    }
    return box.applyMatrix4(body.matrixWorld);
  }
  if(!body.visible)return inspectionBounds('full').applyMatrix4(body.matrixWorld);
  const bounds=new THREE.Box3(),s=SHAPE_TWEEN,height=Math.max(.35,s.height);
  const spread=Math.abs(s.hip-1)+Math.abs(s.waist-1)+Math.abs(s.thigh-1)+Math.abs(s.calf-1);
  const centerX=Math.max(...shapeCenterX),centerZ=Math.max(...shapeCenterZ.map(Math.abs));
  const offset=shapeUniforms.sHipOffset.value,lift=Math.max(0,upperFabric.lift.value);
  body.traverseVisible(mesh=>{
    if(!mesh.isMesh||(Array.isArray(mesh.material)?mesh.material.every(m=>!m.visible):!mesh.material.visible))return;
    const g=mesh.geometry;if(!g.boundingBox)g.computeBoundingBox();
    const raw=g.boundingBox.clone();
    // Live cloth and hair already update their spheres when CPU positions change.
    if(g.boundingSphere)raw.union(g.boundingSphere.getBoundingBox(new THREE.Box3()));
    const shaped=raw.clone(),x=Math.max(Math.abs(raw.min.x),Math.abs(raw.max.x)),z=Math.max(Math.abs(raw.min.z),Math.abs(raw.max.z));
    const dx=(x+centerX)*spread;
    shaped.min.y*=height;shaped.max.y*=height;
    shaped.expandByVector(new THREE.Vector3(dx+(x+dx)*Math.abs(s.shoulder-1)+Math.abs(offset.x)+lift,
      Math.abs(s.sag-.35)*.10*height+Math.abs(offset.y)+lift,
      (z+centerZ)*spread+Math.abs(s.belly)*.108+Math.abs(s.bust-1)*.25+Math.abs(offset.z)+lift));
    bounds.union(raw.union(shaped).applyMatrix4(mesh.matrixWorld));
  });
  return bounds;
}
let inspectionCache=null,inspectionKey='';
viewFrame=function(mode){
  const hairBounds=mode==='head'?visibleHeadHairBounds():null;
  const w=stage.clientWidth,h=Math.max(1,stage.clientHeight),bottomInset=lookPanelInset;
  const sideTools=w<=700&&h>520&&lookPanel.open&&lookPanel.dataset.collapsed!=='true'&&lookPanel.querySelector('#look-pane-pose.on');
  const topInset=sideTools?108:w>=540&&h<=520?100:w<=700?160:lookPanelRightInset?(w<=1000?182:148):112;
  const layout=[w,h,topInset,bottomInset,lookPanelRightInset].join('/');
  const key=[mode,angle.toFixed(3),pitch.toFixed(3),body.position.y,layout,REAL_PARTS.ready,REAL_PARTS.poseRevision||0,REAL_PARTS.upper?.geometry.attributes.position.version,REAL_PARTS.parts.get('source-head')?.geometry.attributes.position.version,...Object.values(SHAPE_TWEEN).map(v=>v.toFixed(3)),hairBounds?headHairBoundsKey:''].join('/');
  if(key===inspectionKey)return inspectionCache;
  const box=inspectionBounds(mode);
  if(hairBounds&&!hairBounds.isEmpty()){
    const frame=VIEWS[mode];hairBounds.min.y=Math.max(frame.bottom,hairBounds.min.y);hairBounds.max.y=Math.min(frame.top,hairBounds.max.y);
    if(hairBounds.min.y<=hairBounds.max.y)box.union(hairBounds);
  }
  box.getCenter(inspection.focus);inspection.focus.y+=body.position.y;box.getSize(inspection.size);
  const right=new THREE.Vector3(Math.cos(angle),0,-Math.sin(angle));
  const up=new THREE.Vector3(-Math.sin(angle)*Math.sin(pitch),Math.cos(pitch),-Math.cos(angle)*Math.sin(pitch));
  const vertical=Math.abs(up.x)*inspection.size.x+Math.abs(up.y)*inspection.size.y+Math.abs(up.z)*inspection.size.z;
  const horizontal=Math.abs(right.x)*inspection.size.x+Math.abs(right.z)*inspection.size.z;
  const usable=Math.max(64,h-topInset-bottomInset)/h,span=Math.max((vertical+.26)/usable,(horizontal+.20)*h/(w-lookPanelRightInset));
  inspection.focus.addScaledVector(up,(topInset-bottomInset)*span/(2*h));
  inspection.focus.addScaledVector(right,lookPanelRightInset*span/(2*h));
  inspectionKey=key;inspectionCache={height:span,top:inspection.focus.y+span*.5,layout};return inspectionCache;
};
constrainFocus=function(){};
positionCamera=function(){
  const frame=viewFrame(viewMode);overviewHeight=frame.height;frameTop=frame.top;camHeight=overviewHeight/zoomFactor;
  const layout=frame.layout;
  if(inspection.layout&&inspection.layout!==layout)cameraFocus.add(inspection.focus.clone().sub(inspection.layoutFocus));
  inspection.layout=layout;inspection.layoutFocus=inspection.focus.clone();
  const aspect=stage.clientWidth/Math.max(1,stage.clientHeight);
  camera.left=-camHeight*aspect*.5;camera.right=-camera.left;camera.top=camHeight*.5;camera.bottom=-camera.top;
  const box=renderedBodyBounds(),points=[],direction=new THREE.Vector3(Math.sin(angle)*Math.cos(pitch),Math.sin(pitch),Math.cos(angle)*Math.cos(pitch));
  if(typeof upperFasteners!=='undefined'&&upperFasteners.drop)box.union(upperFasteners.drop.sweep);
  if(typeof Environment!=='undefined')box.union(Environment.bounds);
  for(const x of [box.min.x,box.max.x])for(const y of [box.min.y,box.max.y])for(const z of [box.min.z,box.max.z])points.push(new THREE.Vector3(x,y,z));
  const distance=Math.max(9,...points.map(p=>p.clone().sub(cameraFocus).dot(direction)+.25));
  camera.position.copy(cameraFocus).addScaledVector(direction,distance);
  camera.lookAt(cameraFocus);camera.updateMatrixWorld();
  const depths=points.map(p=>-p.applyMatrix4(camera.matrixWorldInverse).z);
  camera.near=Math.max(.01,Math.min(...depths)-.08);camera.far=Math.max(camera.near+.1,Math.max(...depths)+.08);
  camera.updateProjectionMatrix();
  const near=Math.sin(angle)>0;legs[0].cloth.renderOrder=near?1:2;legs[1].cloth.renderOrder=near?2:1;
};
const baseApplyView=applyView;
applyView=function(mode){
  const frozen=typeof StudioClock!=='undefined'&&StudioClock.paused&&!HAPTICS.gesture&&!grab&&upperFabric.pointer===null&&hipInteraction.pointer===null;
  if(!frozen){if(typeof endHaptic==='function')endHaptic(true);release();releaseUpperWear(true);releaseHipInteraction(true);}
  if(mode!=='feet'&&['instep','sole'].includes(inspection.direction)){
    inspection.direction='front';angle=goalAngle=0;pitch=goalPitch=0;
    for(const b of directions.children)b.setAttribute('aria-pressed',String(b.dataset.direction==='front'));
  }
  baseApplyView(mode);
  cameraFocus.copy(inspection.focus);
  for(const b of directions.querySelectorAll('button'))b.hidden=['instep','sole'].includes(b.dataset.direction)&&mode!=='feet';
  positionCamera();
};
function toggleSoleView(){
  const returning=viewMode==='feet';
  inspection.direction=returning?'front':'sole';
  [angle,pitch]=inspectionAngles[inspection.direction];goalAngle=angle;goalPitch=pitch;
  cameraFocus.set(0,0,0);zoomFactor=1;
  for(const b of directions.children)b.setAttribute('aria-pressed',String(b.dataset.direction===inspection.direction));
  applyView(returning?'full':'feet');
  rememberLoadingView();
}
function rememberLoadingView(){
  if(REAL_PARTS.loading)inspection.pending={mode:viewMode,direction:inspection.direction,angle,pitch};
}
footView.addEventListener('click',toggleSoleView);
directions.addEventListener('click',e=>{
  const b=e.target.closest('[data-direction]');if(!b)return;
  inspection.direction=b.dataset.direction;[angle,pitch]=inspectionAngles[inspection.direction];goalAngle=angle;goalPitch=pitch;
  for(const button of directions.children)button.setAttribute('aria-pressed',String(button===b));
  applyView(viewMode);
});
for(const b of directions.children)b.hidden=['instep','sole'].includes(b.dataset.direction);
viewBar.addEventListener('click',rememberLoadingView);
directions.addEventListener('click',rememberLoadingView);
window.addEventListener('keydown',e=>{if(e.shiftKey&&e.code==='Digit5'&&!e.repeat&&!e.isComposing&&!e.ctrlKey&&!e.metaKey&&!e.altKey&&!guide.open&&!e.target.closest('input,textarea,select,[contenteditable=true]')){e.preventDefault();toggleSoleView();}});
function restoreLoadingView(){
  inspectionKey='';
  if(inspection.pending){
    const saved=inspection.pending;inspection.direction=saved.direction;angle=goalAngle=saved.angle;pitch=goalPitch=saved.pitch;
    for(const b of directions.children)b.setAttribute('aria-pressed',String(b.dataset.direction===saved.direction));
    applyView(saved.mode);
  }else applyView(viewMode);
}
window.addEventListener('woman-ready',()=>{restoreLoadingView();inspection.pending=null;},{once:true});
