'use strict';
// Pure cloth response; reference-site rates are independent of compliance.
const FABRIC={
 nylon:{name:'细旦尼龙',omega:17,zeta:.82,radius:.132,stretch:1.08,limit:.91,fold:.05},
 elastic:{name:'高弹包芯丝',omega:26,zeta:.64,radius:.172,stretch:1.25,limit:1.40,fold:.022},
 mesh:{name:'结网丝袜',omega:20,zeta:.69,radius:.144,stretch:1.34,limit:1.14,fold:.095},
 lace:{name:'蕾丝提花',omega:12,zeta:.92,radius:.195,stretch:.76,limit:.82,fold:.11},
 wool:{name:'羊毛混纺',omega:12,zeta:.94,radius:.235,stretch:.84,limit:.89,fold:.13},
 twill:{name:'精纺斜纹',omega:17,zeta:.80,radius:.204,stretch:1.03,limit:.81,fold:.08},
 flannel:{name:'磨毛法兰绒',omega:9,zeta:.92,radius:.243,stretch:1.13,limit:.74,fold:.14},
 poplin:{name:'棉府绸',omega:22,zeta:.73,radius:.169,stretch:.78,limit:.94,fold:.17},
 satin:{name:'有衬缎面',omega:18,zeta:.84,radius:.18,stretch:.65,limit:.80,fold:.035},
 modal:{name:'莫代尔',omega:15,zeta:.88,radius:.17,stretch:1.1,limit:1.05,fold:.07}
};
function inputPressure(e){return e.pointerType==='pen'&&Number.isFinite(e.pressure)?Math.max(0,Math.min(1,e.pressure)):.5;}
function clothSpringStep(s,target,omega,zeta,dt){
 const y=s.x-target,v=s.v,t=Math.max(0,dt),decay=Math.exp(-zeta*omega*t);
 if(Math.abs(zeta-1)<1e-5){const b=v+omega*y;s.x=target+(y+b*t)*decay;s.v=(v-omega*b*t)*decay;}
 else if(zeta<1){const w=omega*Math.sqrt(1-zeta*zeta),c=Math.cos(w*t),a=Math.sin(w*t),b=(v+zeta*omega*y)/w;
  s.x=target+decay*(y*c+b*a);s.v=decay*(v*c-(zeta*omega*b+w*y)*a);
 }else{const q=Math.sqrt(zeta*zeta-1),r1=-omega*(zeta-q),r2=-omega*(zeta+q),a=(v-r2*y)/(r1-r2),b=y-a;
  s.x=target+a*Math.exp(r1*t)+b*Math.exp(r2*t);s.v=a*r1*Math.exp(r1*t)+b*r2*Math.exp(r2*t);}
 return s;
}
function clothTarget(distance,pressure,p,elastic,hold=0){
 const compliance=.35+.65*Math.max(0,Math.min(1,elastic/100));
 return Math.min(.32*p.limit,Math.max(0,distance)*p.stretch*compliance*(.35+.65*pressure)*(1+.06*Math.min(hold,2)));
}
// Runtime: one cloth gesture. The character's skin is a collision surface only.
const HAPTICS={enabled:true,mode:'pull',damping:1,speed:1,profileKey:'auto',stockings:true,gesture:null};
const clothMotion={center:{value:new THREE.Vector3(0,-20,0)},axis:{value:new THREE.Vector3(0,0,1)},displacement:{value:new THREE.Vector3()},radius:{value:.2},gap:{value:0},fold:{value:0}};
const clothState=[0,1,2].map(()=>({x:0,v:0})),clothDesired=new THREE.Vector3(),clothRay=new THREE.Raycaster(),clothNdc=new THREE.Vector2();
let clothProfile=FABRIC.nylon,feedbackMeshes=[],clothProxies=[],clothSkin=null,clothRead=null;
const clothReduced=matchMedia('(prefers-reduced-motion: reduce)');
const clothInstalled=new WeakSet();
function fabricProfile(key){const p=FABRIC[key];return {...p,omega:p.omega*HAPTICS.speed,zeta:p.zeta*HAPTICS.damping};}
function garmentProfile(mesh){
 if(HAPTICS.profileKey!=='auto')return fabricProfile(HAPTICS.profileKey);
 if(mesh===REAL_PARTS.parts.get('source-dress'))return fabricProfile('wool');
 if([skirt,skirtPile,hemFacing].includes(mesh))return fabricProfile(['wool','twill','flannel','poplin'][fabric.skirt%4]);
 if(mesh.userData.leg||mesh===REAL_PARTS.stockingFeet)return fabricProfile(['nylon','elastic','mesh','lace'][fabric.color%4]);
 return fabricProfile(/lace|cup|binding|underband/.test(mesh.name)?'lace':/brief/.test(mesh.name)?'modal':'satin');
}
// Cloth writes its final colors directly. Share its program across the canvas,
// reflection and shadow targets without changing the editable shader sources.
class ClothMaterial extends THREE.RawShaderMaterial{
 static from(source){
  const material=new ClothMaterial().copy(source);
  material.glslVersion=THREE.GLSL3;
  Object.assign(material.uniforms,source.uniforms);
  return material;
 }
 onBeforeCompile(shader){
  const common=`precision highp float;precision highp int;precision highp sampler2D;
   uniform mat4 viewMatrix;uniform vec3 cameraPosition;
   #define texture2D texture
  `;
  shader.vertexShader=common+`uniform mat4 modelMatrix,modelViewMatrix,projectionMatrix;
   in vec3 position,normal;in vec2 uv;
   #define attribute in
   #define varying out
  `+shader.vertexShader;
  shader.fragmentShader=common+`out vec4 clothColor;
   #define gl_FragColor clothColor
   #define varying in
  `+shader.fragmentShader;
 }
}
// These panels use the same lighting, but are not independently draggable.
for(const mesh of [modalBriefs,waistband])mesh.material=ClothMaterial.from(mesh.material);
function installClothMaterial(mesh){
 if(clothInstalled.has(mesh))return;
 const source=mesh.material,material=source.isShaderMaterial?ClothMaterial.from(source):source.clone();
 mesh.material=material;
 material.uniforms=Object.assign(material.uniforms||{...source.uniforms},shapeUniforms);
 const rigidity=/underwire/.test(mesh.name)?0:/shoulder-straps|cup-seam/.test(mesh.name)?.18:1;
 Object.assign(material.uniforms,{clothCenter:clothMotion.center,clothAxis:clothMotion.axis,clothDisplacement:clothMotion.displacement,clothRadius:clothMotion.radius,clothGap:clothMotion.gap,clothFold:clothMotion.fold,clothFlex:{value:rigidity}});
 const header=`uniform vec3 clothCenter,clothAxis,clothDisplacement;uniform float clothRadius,clothGap,clothFold,clothFlex;
 vec3 displaceCloth(vec3 p,vec3 n){
  vec3 d=p-clothCenter;float r=max(.02,clothRadius),along=dot(d,clothAxis);vec3 tangent=d-clothAxis*along;
  float weight=exp(-dot(tangent,tangent)/(r*r)*1.8)*(1.-smoothstep(r*.5,r*1.8,abs(along)));
  vec3 delta=clothDisplacement*weight*clothFlex;vec3 supportNormal=dot(n,clothAxis)<0.?-n:n;
  float support=max(-clothGap*.7,dot(delta,supportNormal));delta+=supportNormal*(support-dot(delta,supportNormal));
  float wrinkle=sin(dot(tangent,vec3(18.,25.,11.)))*clothFold*length(clothDisplacement-clothAxis*dot(clothDisplacement,clothAxis))*weight*.12;
  return p+delta+n*max(0.,wrinkle);
 }`;
 if(material.isMeshPhysicalMaterial){
  const originalCompile=source.onBeforeCompile,originalKey=source.customProgramCacheKey;
  material.onBeforeCompile=function(shader,renderer){
   originalCompile.call(this,shader,renderer);
   Object.assign(shader.uniforms,material.uniforms);
   shader.vertexShader=header+'\n'+shader.vertexShader.replace('transformed=shapeBody(position);','transformed=shapeBody(position);transformed=displaceCloth(transformed,objectNormal);');
  };
  material.customProgramCacheKey=()=>originalKey.call(source)+'-cloth-v1';
  material.needsUpdate=true;clothInstalled.add(mesh);return;
 }
 const token=[skirt,skirtPile,hemFacing].includes(mesh)?'vec3 shapedNormal=skirtNormal(position,normal);':'vec3 shapedNormal=shapeNormal(position,normal);';
 if(!material.vertexShader.includes(token))throw new Error('Cloth shape injection point missing: '+mesh.name);
 material.vertexShader=header+material.vertexShader.replace(token,token+`
  vec3 clothN=shapedNormal,clothP=shapedPosition;
  vec3 clothT=normalize(cross(clothN,abs(clothN.y)<.9?vec3(0.,1.,0.):vec3(1.,0.,0.))),clothB=cross(clothN,clothT);
  shapedPosition=displaceCloth(clothP,clothN);
  shapedNormal=normalize(cross(displaceCloth(clothP+clothT*.002,clothN)-shapedPosition,displaceCloth(clothP+clothB*.002,clothN)-shapedPosition));`);
 material.needsUpdate=true;
 clothInstalled.add(mesh);
}
function collectCloth(){
 feedbackMeshes=[...legs.map(l=>l.cloth),skirt,skirtPile,hemFacing,REAL_PARTS.stockingFeet,REAL_PARTS.parts.get('bodice'),REAL_PARTS.parts.get('straps'),...lowerWear.values()];
 for(const leg of legs)if(leg.inset)feedbackMeshes.push(leg.inset);
 if(upperFabric.straps)feedbackMeshes.push(upperFabric.straps);
 if(linedLace.upper)linedLace.upper.traverse(m=>{if(m.isMesh)feedbackMeshes.push(m);});
 const nativeDress=REAL_PARTS.parts.get('source-dress');if(nativeDress)feedbackMeshes.push(nativeDress);
 for(const lower of lowerWear.values())lower.traverse(m=>{if(m.isMesh&&m!==lower)feedbackMeshes.push(m);});
 for(const mesh of feedbackMeshes)installClothMaterial(mesh);
 const previous=new Map(clothProxies.map(p=>[p.userData.garment,p]));
 clothProxies=feedbackMeshes.filter(m=>![skirtPile,hemFacing].includes(m)&&!/underwire|seam|edge/.test(m.name)).map(mesh=>{
  const old=previous.get(mesh);
  if(old&&old.userData.sourceGeometry===mesh.geometry){previous.delete(mesh);return old;}
  const proxy=new THREE.Mesh(mesh.geometry.clone(),new THREE.MeshBasicMaterial({side:THREE.DoubleSide}));proxy.userData.garment=mesh;proxy.userData.sourceGeometry=mesh.geometry;return proxy;});
 for(const proxy of previous.values()){proxy.geometry.dispose();proxy.material.dispose();}
 if(!clothSkin)clothSkin=new THREE.Mesh(REAL_PARTS.upper.geometry.clone(),new THREE.MeshBasicMaterial({side:THREE.DoubleSide}));
 for(const control of clothPane.querySelectorAll('input,select'))control.disabled=false;
}
function clothPoint(mesh,p,index){
 const a=mesh.geometry.attributes,offset=a.textileOffset;
 if(index!==undefined&&(offset||a.fastenerSag)){
  p=p.clone();if(offset)p.add(new THREE.Vector3().fromBufferAttribute(offset,index));
  if(upperFasteners.mask&&a.fastenerSag){const s=a.fastenerSag,b=a.fastenerBack,v=upperFasteners.amount.value,w=v.y+(v.x-v.y)*s.getW(index);
   p.x+=s.getX(index)*w+b.getX(index)*v.z;p.y+=s.getY(index)*w+b.getY(index)*v.z;p.z+=s.getZ(index)*w+b.getZ(index)*v.z;}
 }
 const q=lowerShapePoint(p,[skirt,skirtPile,hemFacing].includes(mesh)?[0,1,0,0]:undefined);
 if([skirt,skirtPile,hemFacing].includes(mesh)){const flare=1+(skirtCutUniforms.skirtFlare.value-1)*(1-smooth(2.5,3.92,p.y));q.y=3.92*SHAPE_TWEEN.height+(q.y-3.92*SHAPE_TWEEN.height)*skirtCutUniforms.skirtLength.value;q.x*=flare;q.z*=flare;q.fromArray(MellaShape.skirtClearance(q.toArray(),skirtHullTexture.image.data,shapeLut,SHAPE_TWEEN.height));}
 return q;
}
function clothVisible(mesh){for(let m=mesh;m&&m!==body;m=m.parent)if(!m.visible)return false;return true;}
function visibleSkinHit(hit){
 if(!CHARACTER.sourceModel)return true;
 const face=hit.face,posed=hit.object.geometry.attributes.position,rest=REAL_PARTS.upper.geometry.attributes.position;
 const ids=[face.a,face.b,face.c],local=body.worldToLocal(hit.point.clone());
 const bary=THREE.Triangle.getBarycoord(local,...ids.map(i=>new THREE.Vector3().fromBufferAttribute(posed,i)),new THREE.Vector3());
 const p=new THREE.Vector3();for(let k=0;k<3;k++)p.addScaledVector(new THREE.Vector3().fromBufferAttribute(rest,ids[k]),bary.getComponent(k));
 if(CHARACTER.id==='tripo-07')return !(p.y>6.16&&p.z>-.12)&&!(portraitUniforms.sourceDress.value>.5&&p.y<6.18)&&!(portraitUniforms.sourceShoes.value>.5&&p.y<.53);
 return !(p.y>6.13&&p.z>-.12)&&!(portraitUniforms.sourceDress.value>.5&&p.y>3.26&&p.y<5.43)&&!(portraitUniforms.sourceShoes.value>.5&&p.y<.105);
}
function updateClothRay(e){const r=canvas.getBoundingClientRect();clothNdc.set((e.clientX-r.left)*2/r.width-1,1-(e.clientY-r.top)*2/r.height);clothRay.setFromCamera(clothNdc,camera);}
function clothHitRest(mesh,hit){
 const ids=[hit.face.a,hit.face.b,hit.face.c],posed=hit.object.geometry.attributes.position,source=mesh.geometry.attributes.garmentRest||mesh.geometry.attributes.position;
 const bary=THREE.Triangle.getBarycoord(body.worldToLocal(hit.point.clone()),...ids.map(i=>new THREE.Vector3().fromBufferAttribute(posed,i)),new THREE.Vector3());
 const rest=new THREE.Vector3();for(let i=0;i<3;i++)rest.addScaledVector(new THREE.Vector3().fromBufferAttribute(source,ids[i]),bary.getComponent(i));return rest;
}
function pickCloth(e){
 updateClothRay(e);const candidates=[];
 for(const proxy of clothProxies){const mesh=proxy.userData.garment;if(!mesh.material.visible||!clothVisible(mesh))continue;
  const source=mesh.geometry.attributes.position,p=proxy.geometry.attributes.position;
  for(let i=0;i<p.count;i++){const q=clothPoint(mesh,new THREE.Vector3().fromBufferAttribute(source,i),i);p.setXYZ(i,q.x,q.y,q.z);}
  proxy.geometry.computeBoundingBox();proxy.geometry.computeBoundingSphere();proxy.matrixWorld.copy(body.matrixWorld);candidates.push(proxy);}
 const p=clothSkin.geometry.attributes.position;
 for(let i=0;i<p.count;i++){const q=bodyShapePoint(REAL_PARTS.upper,i);p.setXYZ(i,q.x,q.y,q.z);}
 clothSkin.geometry.computeBoundingBox();clothSkin.geometry.computeBoundingSphere();clothSkin.matrixWorld.copy(body.matrixWorld);const skin=clothRay.intersectObject(clothSkin).find(visibleSkinHit);
 for(const hit of clothRay.intersectObjects(candidates,false)){
  if(skin&&skin.distance+.012<hit.distance)break;
  const mesh=hit.object.userData.garment,point=body.worldToLocal(hit.point.clone()),rest=clothHitRest(mesh,hit),uv=textileHitUv(mesh,hit.uv,rest);
  if(openRearGap(mesh,rest))continue;
  const owner=textileOwners.get(mesh);
  if(owner&&uv){const u=((uv.x%1)+1)%1,v=((uv.y%1)+1)%1;
   if(owner.pen.getImageData(Math.floor(u*owner.mask.width),Math.min(owner.mask.height-1,Math.floor((1-v)*owner.mask.height)),1,1).data[0]<31)continue;}
  if(mesh===REAL_PARTS.stockingFeet&&rest.y>.02)continue;
  if(mesh===REAL_PARTS.parts.get('bodice')){const bounds=upperWearBounds(rest,upperFabric.style);if(rest.y<bounds[0]||rest.y>bounds[1])continue;}
  const normal=hit.face.normal.clone().normalize();if(normal.dot(clothRay.ray.direction.clone().transformDirection(body.matrixWorld.clone().invert()))>0)normal.negate();
  return {mesh,point,world:hit.point,normal,uv,fastener:upperFastenerAt(mesh,rest),gap:skin?Math.min(.18,Math.max(0,skin.distance-hit.distance)):.12};
 }
 return null;
}
function beginCloth(hit,e){
 endHaptic(true);release();releaseUpperWear(true);releaseHipInteraction(true);clothProfile=garmentProfile(hit.mesh);
 const plane=new THREE.Plane().setFromNormalAndCoplanarPoint(camera.getWorldDirection(new THREE.Vector3()),hit.world);
 HAPTICS.gesture={...hit,pointer:e.pointerId,mode:HAPTICS.mode,plane,start:hit.point.clone(),delta:new THREE.Vector3(),pressure:inputPressure(e),hold:0,profile:clothProfile};
 if(e.pointerType==='touch')contacts.set(e.pointerId,{x:e.clientX,y:e.clientY});
 clothMotion.center.value.copy(hit.point);clothMotion.axis.value.copy(hit.normal);clothMotion.gap.value=hit.gap;clothMotion.radius.value=clothProfile.radius*1.6;clothMotion.fold.value=clothProfile.fold;
 if(e.isTrusted)canvas.setPointerCapture(e.pointerId);canvas.style.cursor='grabbing';canvas.focus({preventScroll:true});updateHaptic(e);
}
function updateHaptic(e){const g=HAPTICS.gesture;if(!g||e.pointerId!==g.pointer)return;if(contacts.has(e.pointerId))contacts.set(e.pointerId,{x:e.clientX,y:e.clientY});updateClothRay(e);const world=new THREE.Vector3();if(!clothRay.ray.intersectPlane(g.plane,world))return;g.delta.copy(body.worldToLocal(world)).sub(g.start);g.pressure=inputPressure(e);updateClothTarget();}
function updateClothTarget(){
 const g=HAPTICS.gesture;if(!g)return;
 const distance=g.delta.length(),normal=g.delta.dot(g.normal),shear=g.delta.clone().addScaledVector(g.normal,-normal),tangent=shear.length();
 const target=clothTarget(distance,g.pressure,g.profile,fabric.elastic,g.hold);
 if(g.mode==='press')clothDesired.copy(g.normal).multiplyScalar(-Math.min(g.gap*.7,.045*g.pressure));
 else{clothDesired.copy(shear).multiplyScalar(tangent>1e-8?target/tangent*.55:0);clothDesired.addScaledVector(g.normal,Math.max(0,normal)+target*.6+.008*g.pressure);clothDesired.clampLength(0,.36*g.profile.limit);}
 if(g.mode==='pull'&&distance>.60*g.profile.limit){
  // Releasing a support must not fall through to a cosmetic hole, even on repeat drags.
  if(g.fastener){releaseUpperFastener(g.fastener);endHaptic();}
  else if(tearCloth(g.mesh,g.uv,g.delta))endHaptic();
 }
}
function endHaptic(reset=false){
 const g=HAPTICS.gesture;HAPTICS.gesture=null;clothDesired.set(0,0,0);
 if(g&&canvas.hasPointerCapture(g.pointer))canvas.releasePointerCapture(g.pointer);
 clothKeys.clear();
 if(reset){for(const s of clothState)s.x=s.v=0;clothMotion.displacement.value.set(0,0,0);}canvas.style.cursor='grab';
}
function stepHaptics(dt){
 if(document.hidden)return;stepUpperFasteners(dt);const g=HAPTICS.gesture;
 if(g){if(!clothVisible(g.mesh)||cameraGesture){endHaptic(true);return;}
  if(g.keyboard){const move=new THREE.Vector3(Number(clothKeys.has('ArrowRight'))-Number(clothKeys.has('ArrowLeft')),Number(clothKeys.has('ArrowUp'))-Number(clothKeys.has('ArrowDown')),0).applyQuaternion(camera.quaternion).transformDirection(body.matrixWorld.clone().invert());if(clothKeys.size)g.delta.addScaledVector(move,dt*.22);}
  g.hold+=dt;updateClothTarget();}
 const p=clothProfile,zeta=clothReduced.matches?1.05:p.zeta;
 for(let i=0;i<3;i++){clothSpringStep(clothState[i],clothDesired.getComponent(i),p.omega,zeta,Math.min(dt,.1));clothMotion.displacement.value.setComponent(i,clothState[i].x);}
 if(clothRead)clothRead.textContent=`${p.name} · ${g?'受力中':'已松开'} · 位移 ${clothMotion.displacement.value.length().toFixed(3)} · 输入强度 ${Math.round((g?.pressure??.5)*100)}%`;
}
window.addEventListener('pointerdown',e=>{
 if(typeof WaterEffects!=='undefined'&&WaterEffects.isActive())return;
 if(e.target!==canvas||!HAPTICS.enabled||!REAL_PARTS.ready||e.button!==0||e.shiftKey||e.altKey||e.ctrlKey||e.metaKey)return;
 if(HAPTICS.gesture){if(e.pointerId!==HAPTICS.gesture.pointer)endHaptic(true);return;}
 if(e.isPrimary===false||cameraGesture||activePointer!==null)return;
 if(HAPTICS.mode==='orbit'){startOrbit(e);activePointer=e.pointerId;canvas.setPointerCapture(e.pointerId);e.preventDefault();e.stopImmediatePropagation();return;}
 const hit=pickCloth(e);if(!hit)return;beginCloth(hit,e);e.preventDefault();e.stopImmediatePropagation();
},{capture:true});
window.addEventListener('pointermove',e=>{if(HAPTICS.gesture?.pointer===e.pointerId){updateHaptic(e);e.preventDefault();e.stopImmediatePropagation();}},{capture:true});
for(const event of ['pointerup','pointercancel','lostpointercapture'])window.addEventListener(event,e=>{if(HAPTICS.gesture?.pointer===e.pointerId){endHaptic(event!=='pointerup');e.preventDefault();e.stopImmediatePropagation();}},{capture:true});
window.addEventListener('blur',()=>endHaptic(true));document.addEventListener('visibilitychange',()=>{if(document.hidden)endHaptic(true);});lookPanel.addEventListener('change',()=>endHaptic(true));
const clothTab=document.createElement('button');clothTab.type='button';clothTab.id='look-tab-cloth';clothTab.dataset.tab='cloth';clothTab.setAttribute('role','tab');clothTab.setAttribute('aria-selected','false');clothTab.setAttribute('aria-controls','look-pane-cloth');clothTab.textContent='衣料';lookPanel.querySelector('.look-tabs').appendChild(clothTab);
const clothPane=document.createElement('div');clothPane.id='look-pane-cloth';clothPane.className='look-pane';clothPane.dataset.pane='cloth';clothPane.setAttribute('role','tabpanel');clothPane.setAttribute('aria-labelledby',clothTab.id);
clothPane.innerHTML=`<label class="look-check"><input id="clothEnabled" type="checkbox" checked>衣物反馈</label>
<label class="look-check"><input id="clothStockings" type="checkbox" checked>显示丝袜</label>
<label for="clothTool">操作方式</label><select id="clothTool"><option value="pull">拖拽衣物</option><option value="press">轻按衣物</option><option value="orbit">旋转观察</option></select>
<label for="clothProfile">面料响应</label><select id="clothProfile"><option value="auto">跟随当前衣物</option>${Object.entries(FABRIC).map(([k,p])=>`<option value="${k}">${p.name}</option>`).join('')}</select>
<label class="look-row" for="clothDamping">阻尼 <output id="clothDampingValue">1.00×</output></label><input id="clothDamping" class="look-range" type="range" min="0.25" max="1.5" step="0.05" value="1">
<label class="look-row" for="clothSpeed">回弹速度 <output id="clothSpeedValue">1.00×</output></label><input id="clothSpeed" class="look-range" type="range" min="0.5" max="2" step="0.05" value="1">
<fieldset id="upperFastenerControls" hidden><legend>上衣固定点</legend><div class="look-seg"><button type="button" data-fastener="1">松左肩带</button><button type="button" data-fastener="2">松右肩带</button><button type="button" data-fastener="4">解后扣</button></div><p class="look-hint">抓住肩带或背面中央扣，沿任意方向拉远即可松开。已松开的肩带可继续拖动；剩余固定点会挂住衣物，最后一处松开才会滑落。</p></fieldset>
<p class="look-hint">弹性在材质面板调节。触控笔读取笔压；鼠标采用固定输入强度。拖动衣料会拉伸，继续拉远可撕开破口；拖动背景或破口会旋转。丝袜、裙摆和上衣布片支持破损、撤销和修复，肩带与后扣优先松开，破损按款式保留。画布获得焦点后，按住空格并用方向键拉动衣料，松开空格回弹。</p><p id="clothRead" class="look-hint" aria-live="off">选择衣物并拖动。</p>`;
lookPanel.querySelector('.look-pane').parentNode.appendChild(clothPane);clothRead=clothPane.querySelector('#clothRead');clothTab.addEventListener('click',()=>selectLookTab(clothTab));
for(const control of clothPane.querySelectorAll('input,select'))control.disabled=true;
const fastenerControls=clothPane.querySelector('#upperFastenerControls');
fastenerControls.addEventListener('click',event=>{const b=event.target.closest('button[data-fastener]');if(!b||!HAPTICS.enabled||HAPTICS.mode!=='pull')return;endHaptic(true);releaseUpperFastener(Number(b.dataset.fastener));});
const nativeClothOutfit=applyOutfit;
applyOutfit=function(){nativeClothOutfit();for(const leg of legs)leg.cloth.visible=HAPTICS.stockings&&STYLING.outfit!=='source';if(REAL_PARTS.stockingFeet)REAL_PARTS.stockingFeet.visible&&=HAPTICS.stockings;};
document.getElementById('clothStockings').addEventListener('change',e=>{endHaptic(true);HAPTICS.stockings=e.target.checked;applyOutfit();});
document.getElementById('clothEnabled').addEventListener('change',e=>{HAPTICS.enabled=e.target.checked;endHaptic(true);showStatus();});
document.getElementById('clothTool').addEventListener('change',e=>{endHaptic(true);HAPTICS.mode=e.target.value;showStatus();});
document.getElementById('clothProfile').addEventListener('change',e=>{endHaptic(true);HAPTICS.profileKey=e.target.value;});
for(const [id,key] of [['clothDamping','damping'],['clothSpeed','speed']])document.getElementById(id).addEventListener('input',e=>{endHaptic(true);HAPTICS[key]=Number(e.target.value);document.getElementById(id+'Value').textContent=HAPTICS[key].toFixed(2)+'×';});
REAL_PARTS.prepare.push(collectCloth);
window.addEventListener('wardrobe-ready',collectCloth);
const clothKeys=new Set();
window.addEventListener('keydown',e=>{
 if(typeof WaterEffects!=='undefined'&&WaterEffects.isActive())return;
 if(e.target!==canvas||!HAPTICS.enabled||!REAL_PARTS.ready||HAPTICS.mode==='orbit'||e.ctrlKey||e.metaKey||e.altKey)return;
 if(e.code==='Space'){
  e.preventDefault();e.stopImmediatePropagation();if(e.repeat||HAPTICS.gesture||cameraGesture)return;
  const r=canvas.getBoundingClientRect();let hit=null;
  for(const y of [.52,.64,.76]){for(const x of [.5,.43,.57,.47,.53]){const event={clientX:r.left+r.width*x,clientY:r.top+r.height*y,pointerId:-1,pointerType:'keyboard',isTrusted:false};hit=pickCloth(event);if(hit){beginCloth(hit,event);HAPTICS.gesture.keyboard=true;break;}}if(hit)break;}
  if(!hit)toast('请切换到能看见衣料的视角');
 }else if(HAPTICS.gesture?.keyboard&&e.code.startsWith('Arrow')){e.preventDefault();e.stopImmediatePropagation();clothKeys.add(e.code);}
},{capture:true});
window.addEventListener('keyup',e=>{clothKeys.delete(e.code);if(e.code==='Space'&&HAPTICS.gesture?.keyboard){endHaptic();e.preventDefault();e.stopImmediatePropagation();}},{capture:true});
window.HAPTICS_DEBUG={HAPTICS,FABRIC,clothSpringStep,inputPressure,clothTarget,beginCloth,endHaptic,stepHaptics,pickCloth,clothMotion,clothState};
