'use strict';
// Poses are loaded on demand. The original meshes remain the editable bind surface.
const POSE={id:null,mirrored:false,busy:false,livePreview:false,revision:0,catalog:null,rig:null,worker:null,meshes:new Map(),pending:new Map(),sequence:0,request:0,timings:[],cache:new Map(),cacheBytes:0,cacheHits:0,resourceTimings:null,registrationTimings:null,preparation:null};
const POSE_RESOURCE_VERSION='grounded-contact-v21';
const POSE_WORKER_VERSION='pose-contact-v25g';
const POSE_THUMBNAIL_VERSION='cheek-contact-v7';
const poseEnabled={value:0};
let poseCatalogPromise=null,poseRigPromise=null,poseWarmPromise=null,poseMeshKey='',poseRefreshTimer=0,poseLastRequest=null,poseCandidates=new Map(),poseRegistration=null,poseWorkerEpoch=0,posePanelLoading=false,posePanelRequest=0,poseAdaptBusy=false;
const poseRegistered=new Map(),poseRemoved=new Set();
function clearPoseCache(){POSE.cache.clear();POSE.cacheBytes=0;}
function poseCacheKey(pose,mirrored,shape){return JSON.stringify([POSE_RESOURCE_VERSION,REAL_PARTS.stream?.baseSha256||'',pose.id,mirrored,shape,poseMeshKey]);}
function trimPoseCache(){
 const small=innerWidth<=700,maxEntries=small?2:3,maxBytes=(small?64:128)*1024*1024;
 while(POSE.cache.size>maxEntries||POSE.cacheBytes>maxBytes){const oldest=POSE.cache.keys().next().value;POSE.cacheBytes-=POSE.cache.get(oldest).bytes;POSE.cache.delete(oldest);}
}
function cachePoseResult(key,result){
 const maxBytes=(innerWidth<=700?64:128)*1024*1024;
 const bytes=result.meshes.reduce((sum,mesh)=>sum+mesh.positions.byteLength+mesh.normals.byteLength+mesh.shapedRest.byteLength+mesh.matrices.byteLength,0);
 if(POSE.cache.has(key)){POSE.cacheBytes-=POSE.cache.get(key).bytes;POSE.cache.delete(key);}
 if(bytes>maxBytes)return;
 POSE.cache.set(key,{result,bytes});POSE.cacheBytes+=bytes;
 trimPoseCache();
}
function cancelPoseWork(){POSE.worker?.postMessage({type:'cancel'});}
const poseTab=document.createElement('button');
poseTab.type='button';poseTab.dataset.tab='pose';poseTab.id='look-tab-pose';poseTab.setAttribute('role','tab');poseTab.setAttribute('aria-selected','false');poseTab.setAttribute('aria-controls','look-pane-pose');poseTab.textContent='姿势';
lookPanel.querySelector('.look-tabs').appendChild(poseTab);
const posePane=document.createElement('div');posePane.className='look-pane';posePane.dataset.pane='pose';posePane.id='look-pane-pose';posePane.setAttribute('role','tabpanel');posePane.setAttribute('aria-labelledby',poseTab.id);
posePane.innerHTML=`<div class="pose-filters"><select id="poseCategory" aria-label="姿势类别"><option value="">全部姿势</option></select><input id="poseSearch" type="search" aria-label="搜索姿势名称或编号" placeholder="名称或编号" autocomplete="off"></div>
<div class="look-seg"><button id="poseMirror" type="button" aria-pressed="false">左右镜像</button><button id="poseWear" type="button" aria-controls="look-pane-wear">保持换装</button><button id="poseReset" type="button">恢复站姿</button></div>
<div id="poseCards" class="pose-cards"></div>`;
lookPanel.appendChild(posePane);
const poseProgress=document.createElement('div');poseProgress.id='poseProgress';
poseProgress.innerHTML=`<span id="poseStatus" role="status" aria-atomic="true"></span><button id="poseAdapt" type="button" hidden>切换常规穿搭</button><button id="poseRetry" type="button" hidden>重试</button>`;
lookPanel.querySelector('.look-tabs').after(poseProgress);
const poseStyle=document.createElement('style');poseStyle.textContent=`
#look-pane-pose.on{height:0;min-height:0;flex:1;scrollbar-gutter:stable}
#poseProgress{display:none;align-items:center;gap:6px;min-height:32px;margin:-4px 4px 6px;flex-shrink:0;color:#415c4c;font-size:12px;line-height:1.45}
#lookPanel:not([data-collapsed=true]):has(#look-pane-pose.on) #poseProgress,#lookPanel:not([data-collapsed=true]) #poseProgress.active{display:flex}
#poseStatus{flex:1;overflow-wrap:anywhere}#poseStatus[role=alert]{color:#943c31}
#look-pane-pose .look-seg[hidden]{display:none}
#lookPanel:has(#look-pane-pose.on[aria-busy=true]) #poseReset{color:#365443;background:#e1ebdd}
#poseProgress button{border-radius:6px;background:#395747;color:#fffcf4;min-height:32px;padding:4px 9px;font-size:12px}
#lookPanel:has(#look-pane-pose[aria-busy=true]) #poseProgress:before,#lookPanel:has(#look-pane-pose.on) #poseProgress.warming:before{content:'';width:10px;height:10px;flex:none;border:2px solid #b8c3b4;border-top-color:#365443;border-radius:50%}
@keyframes pose-spin{to{transform:rotate(360deg)}}
@media(prefers-reduced-motion:no-preference){#poseProgress:before{animation:pose-spin .85s linear infinite}}
.pose-filters,#look-pane-pose .look-seg{display:grid;grid-template-columns:1fr 1.2fr;gap:6px;margin:0 0 7px}
.pose-filters :is(input,select){width:100%;min-width:0;min-height:36px;border:1px solid var(--line);border-radius:7px;background:#fafaf4;color:var(--ink);padding:5px 8px;font-size:12px}
#look-pane-pose .look-seg{grid-template-columns:repeat(3,1fr)}#look-pane-pose .look-seg button{font-size:12px;padding:4px 1px;min-height:32px}
.pose-cards{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px 6px;padding:2px}
.pose-card{display:flex;flex-direction:column;min-width:0;border:1px solid var(--line);border-radius:8px;overflow:hidden;background:#fafaf4}
.pose-card>button{position:relative;width:100%;padding:0;text-align:left;color:var(--ink);flex:1;display:flex;flex-direction:column}
.pose-thumbnail{position:relative;display:block;width:100%;aspect-ratio:3/4;overflow:hidden;background:#334347}
.pose-thumbnail img{position:absolute;inset:0;display:block;width:100%;height:100%;object-fit:contain}
.pose-missing{display:grid;width:100%;height:100%;place-items:center;font-size:11px;color:#fafaf4}.pose-card>button>span:not(.pose-thumbnail){display:block;font-size:11px;line-height:1.45;padding:5px 5px 0;overflow-wrap:anywhere}
.pose-card a{display:block;padding:4px 5px 6px;font-size:10px;color:#48614d;text-decoration:none;font-variant-numeric:tabular-nums}
.pose-card a:hover{text-decoration:underline}.pose-card:has(button:enabled:hover){border-color:#6b876f}
.pose-card:has([aria-pressed=true]){outline:2px solid #456a50;background:#e5eddf}.pose-card:has([aria-busy=true]){outline:2px solid #ad753c}
.pose-card button:is([aria-pressed=true],[aria-busy=true]):after{content:'已选';position:absolute;right:3px;top:3px;font-size:10px;background:#254334eb;color:white;padding:2px 5px;border-radius:4px}
.pose-card button[aria-busy=true]:after{content:'切换中';background:#805121}.pose-card button:disabled{cursor:default}
#lookPanel .pose-card :focus-visible{outline-offset:-2px}.pose-empty{grid-column:1/-1;text-align:center;font-size:12px;line-height:1.6;color:var(--muted)}
@media(min-width:360px) and (max-width:700px) and (min-height:521px){.pose-cards{grid-template-columns:repeat(4,minmax(0,1fr))}}
@media(max-width:700px) and (min-height:521px){
 .stage #lookPanel:not([data-collapsed=true]):has(#look-pane-pose.on){bottom:max(76px,env(safe-area-inset-bottom) + 60px);max-height:min(clamp(250px,39dvh,340px),100dvh - 310px - env(safe-area-inset-bottom))}
 .stage:has(#lookPanel[open]:not([data-collapsed=true]) #look-pane-pose.on) .views{top:60px}
 .stage:has(#lookPanel[open]:not([data-collapsed=true]) #look-pane-pose.on) .inspection-directions{top:108px;right:12px;left:auto;transform:none;display:grid;grid-auto-flow:column;grid-template-rows:repeat(5,32px);border-radius:16px}
 .stage:has(#lookPanel[open]:not([data-collapsed=true]) #look-pane-pose.on) .studio-actions{top:108px;left:12px;bottom:auto;transform:none;width:auto;display:grid;grid-template-columns:repeat(2,42px);gap:0;padding:2px}
 .stage:has(#lookPanel[open]:not([data-collapsed=true]) #look-pane-pose.on) .studio-actions button{min-width:0;min-height:44px}
 .stage:has(#lookPanel[open]:not([data-collapsed=true]) #look-pane-pose.on) .studio-actions button:last-child{grid-column:span 2}
}
@media(max-width:700px) and (min-height:521px) and (max-height:650px){
 .stage:has(#lookPanel[open]:not([data-collapsed=true]) #look-pane-pose.on) .inspection-directions{grid-template-rows:repeat(3,32px)}
 .stage:has(#lookPanel[open]:not([data-collapsed=true]) #look-pane-pose.on) .studio-actions button{min-height:32px}
}
@media(max-width:700px),(max-height:450px){
 .stage #lookPanel:not([data-collapsed=true]):has(#look-pane-pose.on){height:100dvh;padding-bottom:4px}
 #lookPanel:has(#look-pane-pose.on) :is(.look-title,.look-tabs){margin-bottom:3px}
 #lookPanel:has(#look-pane-pose.on) .look-tabs button{min-height:30px}
 #lookPanel:has(#look-pane-pose.on) #poseProgress{min-height:20px;margin:0 4px 4px}
 #look-pane-pose.on{container-type:size}
 #look-pane-pose :is(.pose-filters,.look-seg){margin-bottom:4px}
 #look-pane-pose .pose-filters :is(input,select){min-height:32px}
 /* Reserve both 32px control rows, their gaps and the card inset. */
 .pose-thumbnail{max-height:max(52px,100cqh - 75px)}
}
`;document.head.appendChild(poseStyle);
const poseStatus=document.getElementById('poseStatus'),poseRetry=document.getElementById('poseRetry'),poseCards=document.getElementById('poseCards'),poseAdapt=document.getElementById('poseAdapt');
// The held image belongs directly above the WebGL canvas, below all later controls.
const poseHold=document.createElement('canvas');poseHold.setAttribute('aria-hidden','true');poseHold.hidden=true;poseHold.width=0;poseHold.style.cssText='position:absolute;inset:0;width:100%;height:100%;pointer-events:none';stage.insertBefore(poseHold,canvas.nextSibling);
const poseHoldContext=poseHold.getContext('2d');
function capturePoseFrame(){
 renderSceneFrame();
 if(poseHold.width!==canvas.width||poseHold.height!==canvas.height){poseHold.width=canvas.width;poseHold.height=canvas.height;}
 poseHoldContext.globalCompositeOperation='copy';
 poseHoldContext.drawImage(canvas,0,0);
}
function holdPoseFrame(){
 // A newly selected garment has no posed vertices yet. Show the last fitted frame while it registers.
 if(!body.visible)return;
 if(REAL_PARTS.ready&&(!poseHold.width||(poseHold.hidden&&canPreviewPose())))capturePoseFrame();
 if(poseHold.width)poseHold.hidden=false;
}
function presentPoseFrame(sequence){
 return new Promise((resolve,reject)=>{
  // Saved poses are committed before the model loader reveals its staged meshes.
  if(!body.visible){resolve(true);return;}
  const present=()=>{
   if(sequence!==POSE.sequence){resolve(false);return;}
   if(document.hidden){requestAnimationFrame(present);return;}
   if(!body.visible){resolve(true);return;}
   try{capturePoseFrame();poseHold.hidden=true;resolve(true);}catch(error){reject(error);}
  };
  requestAnimationFrame(present);
 });
}
function poseMessage(message,error=false){
 // Opening the pose tab or resetting a request must not dismiss a failed outfit's retry action.
 if(standingCompilation&&!poseAdaptBusy&&!error)return;
 poseStatus.setAttribute('role',error?'alert':'status');poseStatus.textContent=message;
 poseProgress.classList.toggle('active',POSE.busy||!!poseRefreshTimer||posePanelLoading||poseAdaptBusy||error);poseRetry.hidden=!error;
 if(POSE.busy&&REAL_PARTS.loading&&!body.visible)studioLoader.advance(studioLoader.progress.value,'恢复姿势 · '+message);
}
function poseSummary(){
 if(STYLING.outfit==='source')return '原生套装仅支持站姿';
 if(poseAdaptBusy)return '正在准备常规穿搭 · 可直接选姿势';
 const pose=POSE.catalog?.find(p=>p.id===POSE.id);
 if(!pose&&poseWarmPromise)return '正在准备骨骼与衣物 · 可直接选姿势';
 return pose?pose.name+(POSE.mirrored?' · 镜像':'')+' · 已就绪':`${poseCards.querySelectorAll('[data-pose]').length} 个姿势 · 手势使用默认站姿`;
}
async function readPoseResource(root,file,binary=false){
 const response=await fetch(root+'/'+file+'?v='+POSE_RESOURCE_VERSION);if(!response.ok)throw new Error('姿势资源读取失败：'+file+' ('+response.status+')');
 return binary?response.arrayBuffer():response.json();
}
async function loadPoseCatalog(){
 if(POSE.catalog)return POSE.catalog;
 if(!poseCatalogPromise)poseCatalogPromise=(async()=>{
  const data=await readPoseResource(CHARACTER.sharedRoot,'poses.json');
  if(data.version!==1||!Array.isArray(data.poses)||data.poses.length!==98||new Set(data.poses.map(p=>p.id)).size!==98)throw new Error('姿势目录版本或数量不匹配');
  POSE.catalog=data.poses;
  const category=document.getElementById('poseCategory');
  for(const name of new Set(data.poses.map(p=>p.category))){const option=document.createElement('option');option.value=name;option.textContent=name;category.appendChild(option);}
  renderPoseCards();return POSE.catalog;
 })().catch(error=>{poseCatalogPromise=null;throw error;});
 return poseCatalogPromise;
}
function renderPoseCards(){
 if(!POSE.catalog)return;
 const category=document.getElementById('poseCategory').value,query=document.getElementById('poseSearch').value.trim().toLowerCase();
 const fragment=document.createDocumentFragment();
 for(const pose of POSE.catalog){
  if(category&&pose.category!==category||query&&!(pose.name+' '+pose.id).toLowerCase().includes(query))continue;
  const card=document.createElement('div');card.className='pose-card';const button=document.createElement('button');button.type='button';button.dataset.pose=pose.id;button.setAttribute('aria-pressed',String(POSE.id===pose.id));
  const preview=document.createElement('span');preview.className='pose-thumbnail';
  const image=document.createElement('img');image.alt='';image.loading='lazy';image.decoding='async';image.width=180;image.height=240;
  if(fragment.childElementCount<6)image.fetchPriority='high';
  image.addEventListener('error',()=>{const hint=document.createElement('small');hint.className='pose-missing';hint.textContent='暂无预览';preview.replaceChildren(hint);},{once:true});
  image.src=CHARACTER.sharedRoot+'/pose-thumbnails/'+pose.id+'.webp?v='+POSE_THUMBNAIL_VERSION;
  const series=pose.series==='upper'?'手势':'全身',number=pose.id.split('_').pop();
  button.setAttribute('aria-label',series+' '+number+' '+pose.name);
  const name=document.createElement('span');name.textContent=pose.name;preview.append(image);button.append(preview,name);
  const reference=document.createElement('a');reference.href=pose.reference||'https://posewear.pages.dev/#pose';reference.target='_blank';reference.rel='noopener noreferrer';reference.textContent=series+' '+number+' ↗';reference.title='PoseWear 参考';reference.setAttribute('aria-label',pose.name+'的 PoseWear 参考');card.append(button,reference);fragment.appendChild(card);
 }
 if(!fragment.childElementCount){const empty=document.createElement('p');empty.className='pose-empty';empty.textContent='没有匹配的姿势，请更换类别或关键词。';fragment.append(empty);}
 poseCards.replaceChildren(fragment);syncPoseOutfit();
 if(!POSE.busy&&!poseRefreshTimer&&!posePanelLoading&&!poseAdaptBusy&&poseRetry.hidden)poseMessage(poseSummary());
}
function syncPoseOutfit(){
 const option=document.querySelector('#outfitStyle option[value="source"]');
 if(option)option.disabled=!!POSE.id||POSE.busy||!!standingCompilation;
 const native=STYLING.outfit==='source';
 const wasNative=posePane.dataset.native==='true';posePane.dataset.native=String(native);
 poseAdapt.hidden=!native;poseAdapt.disabled=!REAL_PARTS.ready||poseAdaptBusy;
 posePane.querySelector('.look-seg').hidden=native;
 for(const button of poseCards.querySelectorAll('[data-pose]')){
  button.disabled=native;button.title=native?'切换常规穿搭后可使用':'';
  button.setAttribute('aria-busy',String(POSE.busy&&button.dataset.pose===poseLastRequest?.id));
 }
 document.getElementById('poseMirror').disabled=native;
 if(native&&!wasNative)poseLastRequest=null;
 if(!POSE.busy&&!poseRefreshTimer&&!posePanelLoading&&!poseAdaptBusy&&poseRetry.hidden&&POSE.catalog){
  poseMessage(poseSummary());
 }
}
function workerCall(type,payload,transfers=[],onProgress){
 const requestId=++POSE.request;
 return new Promise((resolve,reject)=>{
  POSE.pending.set(requestId,{resolve,reject,onProgress});
  try{POSE.worker.postMessage({type,requestId,...payload},transfers);}catch(error){POSE.pending.delete(requestId);reject(error);}
 });
}
async function loadPoseRig({silent=false}={}){
 if(poseRigPromise)return poseRigPromise;
 POSE.resourceTimings=null;POSE.registrationTimings=null;
 poseRigPromise=(async()=>{
  const started=performance.now(),resourceStarted=started;if(!silent)poseMessage('读取骨骼与关节修正…');const [rig,binary]=await Promise.all([readPoseResource(CHARACTER.root,'rig.json'),readPoseResource(CHARACTER.root,'rig.bin',true)]),resourcesMs=performance.now()-resourceStarted;
  if(rig.version!==1||!Array.isArray(rig.bones)||!rig.parts?.upper)throw new Error('骨骼资源版本不匹配');
  if(CHARACTER.sourceModel&&rig.assetVersion!==REAL_PARTS.stream.assetVersion)throw new Error('人物与骨骼资源版本不匹配');
  POSE.rig=rig;const worker=POSE.worker=new Worker(CHARACTER.sharedRoot+'/pose-worker.js?v='+POSE_WORKER_VERSION);poseWorkerEpoch++;
  worker.onmessage=event=>{
   const message=event.data,pending=POSE.pending.get(message.requestId);if(!pending)return;
   if(message.type==='progress'){pending.onProgress(message);return;}
   POSE.pending.delete(message.requestId);if(message.type==='error')pending.reject(new Error(message.message));else pending.resolve(message);
  };
  const failed=event=>{
   if(POSE.worker!==worker)return;
   for(const pending of POSE.pending.values())pending.reject(new Error(event.message||'姿势计算中断'));
   POSE.pending.clear();POSE.worker.terminate();POSE.worker=null;poseRigPromise=null;poseMeshKey='';
  };
  worker.onerror=worker.onmessageerror=failed;
  const {headFrame,faceLandmarks}=REAL_PARTS.sourceLook.defaults;
  const workerStarted=performance.now();await workerCall('prepare',{rig,binary,lut:shapeLut,headFrame,faceLandmarks},[binary]);POSE.resourceTimings={resourcesMs,workerPrepareMs:performance.now()-workerStarted,totalMs:performance.now()-started};
 })().catch(error=>{POSE.worker?.terminate();POSE.worker=null;poseRigPromise=null;poseMeshKey='';throw error;});
 return poseRigPromise;
}
const poseHeader=`uniform float poseEnabled;
attribute vec3 posePosition,poseNormal,poseRest,poseRow0,poseRow1,poseRow2;
vec3 poseDelta(vec3 d){return vec3(dot(poseRow0,d),dot(poseRow1,d),dot(poseRow2,d));}
`;
const poseMaterials=new WeakSet();
function installPoseMaterial(material){
 poseMaterials.add(material);
 if(material.isShaderMaterial){
  if(material.vertexShader.includes(poseHeader)){material.uniforms.poseEnabled=poseEnabled;material.needsUpdate=true;return;}
  const anchor='vLocal=shapedPosition;';if(!material.vertexShader.includes(anchor))throw new Error('姿态着色器接入点缺失');
  // Standing keeps the original cloth/lift order. Only posed cloth moves after the rest-space pattern lookup.
  let source=material.vertexShader,feedback='';
  const start=source.indexOf('vec3 clothN=shapedNormal,clothP=shapedPosition;');
  if(start>=0){
   const end=source.indexOf('));',source.indexOf('shapedNormal=normalize(cross(displaceCloth',start))+3;
   feedback=source.slice(start,end);source=source.slice(0,start)+`if(poseEnabled<.5){${feedback}}`+source.slice(end);
  }
  // Preserve the undeformed normal before lift and haptic feedback modify it.
  source=source.replace(/vec3 shapedNormal=(?:shape|skirt)Normal\(position,normal\);/,'$&vec3 poseBaseNormal=shapedNormal;');
  const conversion=`if(poseEnabled>.5){shapedPosition=posePosition+poseDelta(shapedPosition-poseRest);shapedNormal=normalize(poseNormal+poseDelta(shapedNormal-poseBaseNormal));${feedback}}`;
  material.vertexShader=poseHeader+source.replace(anchor,anchor+'\n'+conversion)
   .replace('yarnAxis=mat3(modelMatrix)*restWale;','yarnAxis=mat3(modelMatrix)*(poseEnabled>.5?poseDelta(restWale):restWale);');
  material.uniforms.poseEnabled=poseEnabled;
 }else{
  const originalCompile=material.onBeforeCompile,cacheKey=material.customProgramCacheKey.bind(material);
  material.onBeforeCompile=function(shader,context){
   originalCompile.call(this,shader,context);shader.uniforms.poseEnabled=poseEnabled;
   shader.vertexShader=poseHeader+shader.vertexShader
    .replace(/objectNormal=shapeNormal\([^;]+\);/,'$&if(poseEnabled>.5)objectNormal=poseNormal;')
    .replace(/transformed=shapeBody\([^;]+\);/,'$&if(poseEnabled>.5)transformed=posePosition+poseDelta(transformed-poseRest);');
  };
  material.customProgramCacheKey=()=>cacheKey()+'-pose-v2';
 }
 material.needsUpdate=true;
}
function installPoseMeshMaterials(mesh){
 let changed=false;
 for(const material of Array.isArray(mesh.material)?mesh.material:[mesh.material]){
  if(!poseMaterials.has(material)){installPoseMaterial(material);changed=true;}
 }
 return changed;
}
// Compile the disabled pose branch with the outfit, without loading a rig or changing skirt culling.
function primeStandingPoseMaterials(){
 if(!REAL_PARTS.ready||POSE.id||STYLING.outfit==='source')return;
 for(const mesh of poseMeshSet())installPoseMeshMaterials(mesh);
}
let poseCompilation=null,standingCompilation=null;
async function preparePoseMaterials(sequence){
 // Do not change skirt culling while the standing programs are still linking.
 if(standingCompilation)await standingCompilation;
 if(sequence!==POSE.sequence)return;
 let changed=false;
 for(const {mesh} of poseCandidates.values()){
  if(mesh===skirt&&mesh.material.side!==THREE.DoubleSide){mesh.material.side=THREE.DoubleSide;mesh.material.needsUpdate=true;changed=true;}
  if(installPoseMeshMaterials(mesh))changed=true;
 }
 // A saved pose is compiled by the loader after it restores the camera.
 if(changed&&body.visible)poseCompilation=Environment.compile(camera);
 const pending=poseCompilation;
 try{await pending;}finally{if(poseCompilation===pending)poseCompilation=null;}
}
function poseMeshSet(){
 const meshes=new Set([...REAL_PARTS.parts.values(),...feedbackMeshes,...skirtSet,modalBriefs,...Object.values(pantyPieces),...lowerGussetStockings.values()]);
 for(const group of [...meshes,hairstyleGroup,costumeGroup,garterGroup])group?.traverse(mesh=>{if(mesh.isMesh)meshes.add(mesh);});
 meshes.delete(REAL_PARTS.feet);
 return [...meshes].filter(mesh=>mesh?.isMesh&&mesh.geometry.attributes.position&&mesh.geometry.attributes.normal&&clothVisible(mesh));
}
function poseGeometryKey(geometry){const {position,normal}=geometry.attributes,index=geometry.index;return geometry.uuid+'/'+position.id+'/'+position.version+'/'+normal.id+'/'+normal.version+'/'+(index?index.id+'/'+index.version:'none');}
const poseStages={model:'读取模型…',body:'连接身体骨骼…',head:'适配头部…',surface:'建立碰撞表面…',lining:'对齐裙衬…',detail:'对齐衣物细节…',skin:'调整关节…',fit:'贴合衣物…',cloth:'计算衣料垂坠…',hair:'整理发丝…',contact:'检查手部接触…'};
async function registerPoseMeshes(onProgress){
 if(poseRegistration){
  // A selection can join a warm-up or replace an earlier selection mid-registration.
  poseRegistration.onProgress=onProgress;
  if(poseRegistration.text)onProgress(poseRegistration.text);
  await poseRegistration.promise;
  return registerPoseMeshes(onProgress);
 }
 const meshes=poseMeshSet(),key=meshes.map(m=>m.uuid+'/'+poseGeometryKey(m.geometry)).join('|')+'|'+JSON.stringify(shapeLut);
 if(key===poseMeshKey)return {cached:true,ms:0};
 const started=performance.now();
 const descriptors=[],partNames=new Map([...REAL_PARTS.parts].map(([name,mesh])=>[mesh,name]));
 const candidates=new Map(),transfers=[],registered=[];
 const lapLayers=new Set([modalBriefs,...legs.map(leg=>leg.cloth),...lowerWear.values()]);
 for(const mesh of meshes){
  const geometry=mesh.geometry,position=geometry.attributes.position,normal=geometry.attributes.normal;
  const partName=partNames.get(mesh),kind=[skirt,skirtPile,hemFacing].includes(mesh)?'skirt':mesh.parent===hairstyleGroup?'hair':['upper','source-head'].includes(partName)?'skin':['eye','iris','pupil','cornea','moisture','teeth','mouth','eyelash','eyebrow','scalp','source-hair','source-shoes'].includes(partName)?'surface':'garment';
  const revision=poseGeometryKey(geometry),previous=poseRegistered.get(mesh.uuid);
  let entry=previous;
  if(!previous||previous.revision!==revision){
   if(previous){clearPoseCache();disposePoseProxy(mesh);previous.geometry.removeEventListener('dispose',previous.onDispose);}
   entry={mesh,geometry,position,normal,index:geometry.index,kind,partName,revision,epoch:0};
   entry.onDispose=()=>{if(poseRegistered.get(mesh.uuid)!==entry)return;poseRegistered.delete(mesh.uuid);poseRemoved.add(mesh.uuid);poseMeshKey='';clearPoseCache();disposePoseProxy(mesh);cancelPoseWork();++POSE.sequence;};
   geometry.addEventListener('dispose',entry.onDispose);poseRegistered.set(mesh.uuid,entry);
  }
  candidates.set(mesh.uuid,entry);
  if(previous===entry&&entry.epoch===poseWorkerEpoch)continue;
  const index=geometry.index?geometry.index.array.slice():Uint32Array.from({length:position.count},(_,i)=>i);
  const positions=position.array.slice(),normals=normal.array.slice();
  const fittedSurface=kind==='garment'&&!['earrings','hairpin','source-dress'].includes(partName);
  const headAttachment=['eye','iris','pupil','cornea','moisture','teeth','mouth','eyelash','eyebrow','scalp','source-hair','earrings','hairpin'].includes(partName);
  const surfaceSource=mesh.name==='continuous-brief-binding'?mesh.parent.uuid:mesh.name==='stocking-gusset-original'?modalBriefs.uuid:mesh.name.startsWith('stocking-gusset-')?lowerWear.get(mesh.name.slice(16)).uuid:undefined;
  const ribbon=isShoulderRibbon(mesh),torsoAttachment=partName==='bodice'||ribbon||mesh.parent===garterGroup||mesh.parent===linedLace.upper;
  const description={id:mesh.uuid,name:mesh.name,sourceKey:geometry.uuid,revision,drapeSource:mesh===hemFacing?skirt.uuid:undefined,surfaceSource,surfaceBinding:geometry.userData.surfaceBinding,panelStart:geometry.userData.gussetStart,panelWidth:geometry.userData.panelWidth,panelTop:geometry.userData.panelTop,panelSeams:geometry.userData.panelSeams,torsoAttachment,transferSkin:partName==='bodice',fittedSurface,headAttachment,outerCount:geometry.userData.thickness?geometry.userData.outerCount:undefined,thickness:geometry.userData.thickness,partName,kind,positions,normals,index};
  if(ribbon)description.shoulderRibbon=true;
  if(mesh===skirt)description.skirtColumns=skirtColumns+1;
  if(mesh===REAL_PARTS.stockingFeet)description.toeFit=stockingToeFit;
  if(mesh.material.isMeshPhysicalMaterial&&geometry.attributes.shapeRegion)description.shapeRegions=geometry.attributes.shapeRegion.array.slice();
  if(mesh===waistband){description.waistbandOf=skirt.uuid;description.rowWidth=skirtColumns+1;}
  if(lapLayers.has(mesh))description.lapSupport=true;
  descriptors.push(description);transfers.push(positions.buffer,normals.buffer,index.buffer);registered.push(entry);
 }
 const remove=[...poseRemoved],registration=poseRegistration={onProgress};
 registration.promise=workerCall('register',{meshes:descriptors,active:meshes.map(mesh=>mesh.uuid),remove,lut:shapeLut,owned:true,progress:true},transfers,({stage,done,total})=>{
  registration.text=stage==='bind'?`绑定部件 ${done}/${total}`:poseStages[stage];
  registration.onProgress(registration.text);
 });
 try{const result=await registration.promise;if(result.type!=='ready')throw new Error('姿势衣物注册未完成');for(const entry of registered)entry.epoch=poseWorkerEpoch;for(const id of remove)poseRemoved.delete(id);poseMeshKey=key;poseCandidates=candidates;POSE.registrationTimings={ms:performance.now()-started,worker:result.timings};return POSE.registrationTimings;}
 finally{poseRegistration=null;}
}
function canPreviewPose(){
 const meshes=poseMeshSet();
 return !!POSE.id&&meshes.length===POSE.meshes.size&&meshes.every(mesh=>{const entry=POSE.meshes.get(mesh.uuid);return entry&&entry.geometry===mesh.geometry&&entry.position===mesh.geometry.attributes.position&&entry.normal===mesh.geometry.attributes.normal&&entry.index===mesh.geometry.index&&entry.committedVersion===entry.position.version&&entry.committedNormalVersion===entry.normal.version&&entry.committedIndexVersion===entry.index?.version;});
}
function setPoseBusy(busy,live=false){
 POSE.livePreview=busy&&live&&canPreviewPose();
 if(busy){if(POSE.livePreview)poseHold.hidden=true;else holdPoseFrame();}
 if(busy&&!POSE.busy){POSE.savedHaptics=HAPTICS.enabled;HAPTICS.enabled=false;endHaptic(true);release();releaseUpperWear(true);releaseHipInteraction(true);}
 if(!busy&&POSE.busy)HAPTICS.enabled=POSE.savedHaptics;
 if(!busy&&!POSE.id&&skirt.material.side!==THREE.FrontSide){skirt.material.side=THREE.FrontSide;skirt.material.needsUpdate=true;}
 POSE.busy=busy;posePane.setAttribute('aria-busy',String(busy||posePanelLoading||poseAdaptBusy||!!poseRefreshTimer));CHARACTER.syncSelector();syncPoseOutfit();
}
function posePending(){return POSE.busy||!!standingCompilation||poseRefreshTimer!==0||(POSE.id!==null&&!canPreviewPose());}
function commitPose(result,pose,mirrored,frame){
 POSE.meshes=poseCandidates;
 for(const output of result.meshes){
  const {mesh}=POSE.meshes.get(output.id),g=mesh.geometry;
  for(const [name,values] of [['posePosition',output.positions],['poseNormal',output.normals],['poseRest',output.shapedRest]]){
   const attribute=g.getAttribute(name);
   if(attribute){attribute.array=values;attribute.count=values.length/3;attribute.needsUpdate=true;}else g.setAttribute(name,new THREE.BufferAttribute(values,3));
  }
  let matrixBuffer=g.getAttribute('poseRow0')?.data;
  if(matrixBuffer){matrixBuffer.array=output.matrices;matrixBuffer.count=output.matrices.length/9;matrixBuffer.needsUpdate=true;}
  else{matrixBuffer=new THREE.InterleavedBuffer(output.matrices,9);for(let row=0;row<3;row++)g.setAttribute('poseRow'+row,new THREE.InterleavedBufferAttribute(matrixBuffer,3,row*3));}
  mesh.frustumCulled=false;
  const entry=POSE.meshes.get(output.id);entry.committedVersion=g.attributes.position.version;entry.committedNormalVersion=g.attributes.normal.version;entry.committedIndexVersion=g.index?.version;
 }
 REAL_PARTS.poseBounds=Object.fromEntries(Object.entries(result.anatomyBounds).map(([name,box])=>[name,new THREE.Box3(new THREE.Vector3(...box.min),new THREE.Vector3(...box.max))]));
 // The worker omits regions with no active vertices; merge only returned bounds.
 for(const [region,part] of [['upper','head'],['lower','feet']]){
  const bounds=REAL_PARTS.poseBounds;
  if(bounds[part])bounds[region]=bounds[region]?bounds[region].union(bounds[part]):bounds[part].clone();
 }
 REAL_PARTS.poseRevision=++POSE.revision;POSE.id=pose.id;POSE.mirrored=mirrored;POSE.joints=result.joints;poseEnabled.value=1;
 if(typeof Environment!=='undefined')Environment.alignGround();
 if(vulvaMesh)vulvaMesh.visible=false;maleGroup.visible=pubicHair.visible=false;
 document.getElementById('poseMirror').setAttribute('aria-pressed',String(mirrored));
 for(const button of poseCards.querySelectorAll('[data-pose]'))button.setAttribute('aria-pressed',String(button.dataset.pose===pose.id));
 if(frame){angle=goalAngle=pose.camera?.angle||0;pitch=goalPitch=pose.camera?.pitch||0;inspection.direction='front';applyView(pose.series==='upper'?'upper':'full');}
 else positionCamera();
}
async function applyPose(id,{mirrored=POSE.mirrored,frame=true,live=false}={}){
 if(STYLING.outfit==='source')throw new Error('原生服装仅支持站姿预览，请先选择常规穿搭');
 clearTimeout(poseRefreshTimer);poseRefreshTimer=0;
 const sequence=++POSE.sequence,started=performance.now();poseLastRequest={id,mirrored,frame,live};
 cancelPoseWork();
 if(!REAL_PARTS.ready){poseMessage('人物仍在加载，准备好后切换所选姿势…');return {pending:true};}
 if(standingCompilation&&!poseAdaptBusy)prepareStandingOutfit();
 setPoseBusy(true,live);poseRetry.hidden=true;
 try{
  poseMessage('准备姿势…');const setupWaitStarted=performance.now();
  const [catalog]=await Promise.all([loadPoseCatalog(),loadPoseRig()]),pose=catalog.find(item=>item.id===id);if(!pose)throw new Error('姿势编号不存在：'+id);
  const setupWaitMs=performance.now()-setupWaitStarted;
  if(sequence!==POSE.sequence)return {superseded:true};
  const stage=text=>{if(sequence===POSE.sequence&&POSE.busy)poseMessage(`${pose.name} · ${text}`);};
  const registrationStarted=performance.now(),registration=await registerPoseMeshes(stage),registrationMs=performance.now()-registrationStarted;if(sequence!==POSE.sequence)return {superseded:true};
  const shape={...(POSE.livePreview?SHAPE:SHAPE_TWEEN),skirtLength:skirtCutUniforms.skirtLength.value,skirtFlare:skirtCutUniforms.skirtFlare.value};
  trimPoseCache();const key=poseCacheKey(pose,mirrored,shape),cached=POSE.cache.get(key);
  let workerPoseMs=0;
  const workerStarted=performance.now();
  stage(cached?'读取已缓存姿势…':'适配体型…');
  const solve=cached?cached.result:workerCall('pose',{pose,mirrored,shape,progress:true},[],({stage:step,pass})=>{
   if(step==='skirt')stage(`贴合裙摆 · 第 ${pass} 轮`);
   else stage(poseStages[step]);
  }).then(output=>{workerPoseMs=performance.now()-workerStarted;return output;});
  const [result]=await Promise.all([solve,preparePoseMaterials(sequence)]);
  if(sequence!==POSE.sequence||result.type==='cancelled')return {superseded:true};
  if(cached){POSE.cache.delete(key);POSE.cache.set(key,cached);POSE.cacheHits++;}else cachePoseResult(key,result);
  stage('绘制画面…');const commitStarted=performance.now();commitPose(result,pose,mirrored,frame);const commitMs=performance.now()-commitStarted;POSE.shape=shape;poseLastRequest.frame=false;
  const presentStarted=performance.now();if(!await presentPoseFrame(sequence))return {superseded:true};const presentMs=performance.now()-presentStarted;if(sequence!==POSE.sequence)return {superseded:true};setPoseBusy(false);
  const elapsed=performance.now()-started;POSE.diagnostics={...result.diagnostics,cacheHit:!!cached};POSE.timings.push({id,mirrored,ms:elapsed,setupWaitMs,resources:POSE.resourceTimings,registrationMs,registrationCached:!!registration.cached,registrationWorker:registration.worker??null,workerPoseMs,commitMs,presentMs,cacheHit:!!cached});poseMessage(pose.name+(mirrored?' · 镜像':'')+' · 已就绪');
  window.dispatchEvent(new CustomEvent('pose-ready',{detail:{id,mirrored,ms:elapsed}}));return {id,mirrored,ms:elapsed};
 }catch(error){
  if(sequence===POSE.sequence){
   cancelPoseWork();setPoseBusy(false);
   if(!standingCompilation&&(!POSE.id||canPreviewPose())){poseHold.hidden=true;if(!POSE.id)poseHold.width=0;}
   poseMessage(error.message+'，已保留上一姿态。',true);
  }
  throw error;
 }
}
function resetPose(){
 ++POSE.sequence;cancelPoseWork();clearTimeout(poseRefreshTimer);poseRefreshTimer=0;poseLastRequest=null;poseEnabled.value=0;POSE.id=null;POSE.mirrored=false;setPoseBusy(false);REAL_PARTS.poseBounds=null;REAL_PARTS.poseRevision=++POSE.revision;
 if(!standingCompilation){poseHold.hidden=true;poseHold.width=0;}
 endHaptic(true);release();releaseUpperWear(true);releaseHipInteraction(true);if(typeof Environment!=='undefined')Environment.alignGround();angle=goalAngle=pitch=goalPitch=0;inspection.direction='front';applyView('full');
 document.getElementById('poseMirror').setAttribute('aria-pressed','false');for(const button of poseCards.querySelectorAll('[data-pose]'))button.setAttribute('aria-pressed','false');poseMessage(poseAdaptBusy?poseSummary():'已恢复默认站姿');
}
function refreshPose(live=false,appearance=false){
 if(!POSE.id&&!poseLastRequest)return;
 // Material-only changes keep the committed vertices; geometry/shape edits still refit.
 if(appearance&&!live&&!POSE.busy&&POSE.shape&&canPreviewPose()&&Object.keys(SHAPE).every(key=>SHAPE[key]===POSE.shape[key])&&skirtCutUniforms.skirtLength.value===POSE.shape.skirtLength&&skirtCutUniforms.skirtFlare.value===POSE.shape.skirtFlare){
  clearTimeout(poseRefreshTimer);poseRefreshTimer=0;++POSE.sequence;poseHold.hidden=true;capturePoseFrame();CHARACTER.syncSelector();return;
 }
 clearTimeout(poseRefreshTimer);++POSE.sequence;cancelPoseWork();
 // Uniform-only edits already deform the committed surface in its pose space.
 POSE.livePreview=live&&canPreviewPose();
 if(POSE.livePreview)poseHold.hidden=true;else holdPoseFrame();
 const target=poseLastRequest||{id:POSE.id,mirrored:POSE.mirrored,frame:false};
 posePane.setAttribute('aria-busy','true');poseRefreshTimer=setTimeout(()=>applyPose(target.id,{mirrored:target.mirrored,frame:target.frame,live:POSE.livePreview}).catch(console.error),350);poseMessage('正在更新当前姿势与衣物…');
 CHARACTER.syncSelector();
}
function browsingPoses(){
 return lookPanel.open&&lookPanel.dataset.collapsed!=='true'&&posePane.classList.contains('on')&&STYLING.outfit!=='source';
}
// Let the skirt settle without gusts while browsing. Keep grabs, gravity and the user's wind setting intact.
const stepWithWind=drape.step;
drape.step=function(dt,stocking,time,strength){
 const browsing=browsingPoses(),active=drape.active;
 stepWithWind(dt,stocking,time,browsing?0:strength);
 // A drag after preloading changes the skirt. Register again after this frame's flush, not during the drag.
 if(browsing&&active&&!drape.active&&skirt.visible)queueMicrotask(warmPoseResources);
};
function poseWarmState(){
 return browsingPoses()&&REAL_PARTS.ready&&!REAL_PARTS.loading&&!POSE.id&&!POSE.busy&&!poseRefreshTimer&&!(typeof WardrobeGallery!=='undefined'&&WardrobeGallery.busy())&&!upperSelector.disabled&&!lowerSelector.disabled;
}
function warmPoseResources(){
 if(poseWarmPromise||!poseWarmState())return;
 const started=performance.now();
 poseProgress.classList.add('warming');
 poseWarmPromise=(async()=>{
  await loadPoseRig({silent:true});
  POSE.preparation={...POSE.resourceTimings,elapsedMs:performance.now()-started,registered:false};
  if(!poseWarmState()||poseRegistration)return;
  if(skirt.visible&&(grab||drape.pinch||drape.active&&!StudioClock.paused))return;
  const registrationStarted=performance.now(),registration=await registerPoseMeshes(text=>{
   if(poseWarmState()&&!posePanelLoading&&!poseAdaptBusy&&poseRetry.hidden)poseMessage(text+' · 可直接选姿势');
  });
  POSE.preparation={...POSE.resourceTimings,elapsedMs:performance.now()-started,registered:true,registrationMs:performance.now()-registrationStarted,registrationWorker:registration.worker??null};
 })().catch(error=>{POSE.preparation={error:error.message};console.warn('姿势后台预热失败',error);}).finally(()=>{
  poseWarmPromise=null;poseProgress.classList.remove('warming');
  if(POSE.catalog&&!POSE.busy&&!poseRefreshTimer&&!posePanelLoading&&!poseAdaptBusy&&poseRetry.hidden)poseMessage(poseSummary());
 });
 if(POSE.catalog&&poseRetry.hidden)poseMessage(poseSummary());
}
// Raycasting and the rendered posed surface use exactly the same vertex arrays.
const bindPickCloth=pickCloth,posedClothProxy=new Map();
function disposePoseProxy(mesh){const proxy=posedClothProxy.get(mesh);if(proxy){proxy.geometry.dispose();proxy.material.dispose();posedClothProxy.delete(mesh);}}
function posedClothPoint(mesh,index){
 const g=mesh.geometry,a=g.attributes,source=new THREE.Vector3().fromBufferAttribute(a.position,index),q=mesh.material.isMeshPhysicalMaterial&&a.shapeRegion?bodyShapePoint(mesh,index):clothPoint(mesh,source,index);
 if(upperFabric.lift.value>0&&(mesh===REAL_PARTS.parts.get('bodice')||mesh===upperFabric.straps)){
  const d=source.clone().sub(upperFabric.contact.value).divide(new THREE.Vector3(.34,.30,.38));
  const normal=new THREE.Vector3().fromBufferAttribute(a.normal,index),shape=upperWearPoint(source),gradient=new THREE.Vector3();
  for(let axis=0;axis<3;axis++){
   const offset=new THREE.Vector3().setComponent(axis,.0032),change=upperWearPoint(source.clone().add(offset)).sub(shape).divideScalar(.0032);
   change.setComponent(axis,change.getComponent(axis)-1);gradient.addScaledVector(change,normal.getComponent(axis));
  }
  gradient.clampScalar(-.85,.85);normal.sub(gradient).normalize();
  q.addScaledVector(normal,Math.max(0,upperFabric.lift.value)*Math.exp(-d.lengthSq()*2));
 }
 const delta=q.sub(new THREE.Vector3().fromBufferAttribute(a.poseRest,index));
 const point=new THREE.Vector3().fromBufferAttribute(a.posePosition,index).add(new THREE.Vector3(
  delta.dot(new THREE.Vector3().fromBufferAttribute(a.poseRow0,index)),delta.dot(new THREE.Vector3().fromBufferAttribute(a.poseRow1,index)),delta.dot(new THREE.Vector3().fromBufferAttribute(a.poseRow2,index))));
 const uniforms=mesh.material.uniforms;if(!uniforms?.clothFlex)return point;
 const normal=new THREE.Vector3().fromBufferAttribute(a.poseNormal,index),axis=clothMotion.axis.value,d=point.clone().sub(clothMotion.center.value),r=Math.max(.02,clothMotion.radius.value),along=d.dot(axis),tangent=d.addScaledVector(axis,-along);
 const weight=Math.exp(-tangent.lengthSq()/(r*r)*1.8)*(1-smooth(r*.5,r*1.8,Math.abs(along))),displacement=clothMotion.displacement.value.clone().multiplyScalar(weight*uniforms.clothFlex.value),supportNormal=normal.clone().multiplyScalar(normal.dot(axis)<0?-1:1);
 displacement.addScaledVector(supportNormal,Math.max(-clothMotion.gap.value*.7,displacement.dot(supportNormal))-displacement.dot(supportNormal));
 const shear=clothMotion.displacement.value.clone().addScaledVector(axis,-clothMotion.displacement.value.dot(axis));
 const wrinkle=Math.sin(tangent.dot(new THREE.Vector3(18,25,11)))*clothMotion.fold.value*shear.length()*weight*.12;
 return point.add(displacement).addScaledVector(normal,Math.max(0,wrinkle));
}
pickCloth=function(event){
 if(!POSE.id)return bindPickCloth(event);if(POSE.busy)return null;
 updateClothRay(event);const candidates=[];
 for(const mesh of [REAL_PARTS.upper,...feedbackMeshes]){
  if(!mesh.material.visible||!clothVisible(mesh)||!POSE.meshes.has(mesh.uuid))continue;
  let proxy=posedClothProxy.get(mesh);
  if(!proxy){const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.BufferAttribute(new Float32Array(mesh.geometry.attributes.position.array.length),3));if(mesh.geometry.attributes.uv)g.setAttribute('uv',mesh.geometry.attributes.uv);g.setIndex(mesh.geometry.index);proxy=new THREE.Mesh(g,new THREE.MeshBasicMaterial({side:THREE.DoubleSide}));proxy.userData.garment=mesh;posedClothProxy.set(mesh,proxy);}
  const positions=proxy.geometry.attributes.position;for(let i=0;i<positions.count;i++){const p=posedClothPoint(mesh,i);positions.setXYZ(i,p.x,p.y,p.z);}
  proxy.geometry.computeBoundingSphere();proxy.matrixWorld.copy(body.matrixWorld);candidates.push(proxy);
 }
 const hits=clothRay.intersectObjects(candidates,false),skin=hits.find(hit=>hit.object.userData.garment===REAL_PARTS.upper&&visibleSkinHit(hit));
 for(const hit of hits){
  const mesh=hit.object.userData.garment;if(mesh===REAL_PARTS.upper)continue;
  if(skin&&skin.distance+.012<hit.distance)break;
  if([skirtPile,hemFacing].includes(mesh)||/underwire|seam|edge/.test(mesh.name))continue;
  const point=body.worldToLocal(hit.point.clone()),rest=clothHitRest(mesh,hit),uv=textileHitUv(mesh,hit.uv,rest);
  if(openRearGap(mesh,rest))continue;
  const owner=textileOwners.get(mesh);if(owner&&uv){const u=((uv.x%1)+1)%1,v=((uv.y%1)+1)%1;if(owner.pen.getImageData(Math.floor(u*owner.mask.width),Math.min(owner.mask.height-1,Math.floor((1-v)*owner.mask.height)),1,1).data[0]<31)continue;}
  if(mesh===REAL_PARTS.stockingFeet&&rest.y>.02)continue;
  if(mesh===REAL_PARTS.parts.get('bodice')){const bounds=upperWearBounds(rest,upperFabric.style);if(rest.y<bounds[0]||rest.y>bounds[1])continue;}
  const normal=hit.face.normal.clone().normalize();if(normal.dot(clothRay.ray.direction.clone().transformDirection(body.matrixWorld.clone().invert()))>0)normal.negate();
  return {mesh,point,world:hit.point,normal,uv,fastener:upperFastenerAt(mesh,rest),gap:skin?Math.min(.18,Math.max(0,skin.distance-hit.distance)):.12};
 }
 return null;
};
// A blank/skin drag remains camera rotation, rather than hitting the old bind mesh.
window.addEventListener('pointerdown',event=>{
 if(typeof WaterEffects!=='undefined'&&WaterEffects.isActive())return;
 if((!POSE.id&&!POSE.busy)||event.target!==canvas||event.button!==0||event.shiftKey||event.altKey||event.ctrlKey||event.metaKey||event.isPrimary===false||cameraGesture||activePointer!==null)return;
 startOrbit(event);activePointer=event.pointerId;canvas.setPointerCapture(event.pointerId);event.preventDefault();event.stopImmediatePropagation();
},{capture:true});
function preparePosePanel(){
 if(POSE.catalog){syncPoseOutfit();warmPoseResources();return Promise.resolve(POSE.catalog);}
 const request=++posePanelRequest;posePanelLoading=true;posePane.setAttribute('aria-busy','true');poseMessage('正在载入 98 个姿势预览…');
 warmPoseResources();
 return loadPoseCatalog().then(catalog=>{
  if(request===posePanelRequest){posePanelLoading=false;posePane.setAttribute('aria-busy',String(POSE.busy||!!poseRefreshTimer||poseAdaptBusy));if(!POSE.busy&&!poseRefreshTimer&&!poseAdaptBusy)poseMessage(poseSummary());}
  return catalog;
 },error=>{
  if(request===posePanelRequest){posePanelLoading=false;posePane.setAttribute('aria-busy',String(POSE.busy||!!poseRefreshTimer||poseAdaptBusy));poseMessage('姿势列表载入失败：'+error.message,true);}
  throw error;
 });
}
poseTab.addEventListener('click',()=>{selectLookTab(poseTab);preparePosePanel().catch(console.error);});
new MutationObserver(warmPoseResources).observe(lookPanel,{attributes:true,attributeFilter:['open','data-collapsed']});
poseTab.tabIndex=-1;
poseCards.addEventListener('click',event=>{const button=event.target.closest('[data-pose]');if(button&&button.getAttribute('aria-busy')!=='true')applyPose(button.dataset.pose).catch(console.error);});
document.getElementById('poseCategory').addEventListener('change',renderPoseCards);document.getElementById('poseSearch').addEventListener('input',renderPoseCards);
document.getElementById('poseMirror').addEventListener('click',()=>{const target=poseLastRequest||{id:POSE.id,mirrored:POSE.mirrored,frame:false};if(target.id)applyPose(target.id,{mirrored:!target.mirrored,frame:target.frame}).catch(console.error);else{POSE.mirrored=!POSE.mirrored;document.getElementById('poseMirror').setAttribute('aria-pressed',String(POSE.mirrored));}});
document.getElementById('poseReset').addEventListener('click',resetPose);
document.getElementById('poseWear').addEventListener('click',()=>{
 const tab=document.getElementById('look-tab-wear');
 selectLookTab(tab);tab.focus();
});
poseAdapt.addEventListener('click',()=>{
 if(!poseAdapt.disabled)WardrobeGallery.select({category:'outfit',itemId:'outfit:portrait'}).catch(error=>poseMessage(error.message,true));
});
// Individual garments can leave the native outfit without dispatching an outfitStyle change.
const applyClothOutfit=applyOutfit;
applyOutfit=function(){
 const adapting=REAL_PARTS.ready&&!REAL_PARTS.loading&&portraitUniforms.sourceDress.value===1&&STYLING.outfit!=='source';
 const first=adapting&&!poseMaterials.has(REAL_PARTS.upper.material);
 if(first)holdPoseFrame();
 applyClothOutfit();
 if(first)prepareStandingOutfit();
 else if(adapting)queueMicrotask(warmPoseResources);
};
function prepareStandingOutfit(){
 poseAdaptBusy=true;
 // Collect the final meshes after garment handlers and gallery selection have finished.
 standingCompilation=Promise.resolve().then(async()=>{
  primeStandingPoseMaterials();warmPoseResources();
  await yieldModel();
  await Environment.compile(camera,{sequential:true});
  standingCompilation=null;
 }).finally(()=>{
  poseAdaptBusy=false;
  posePane.setAttribute('aria-busy',String(POSE.busy||!!poseRefreshTimer||posePanelLoading));CHARACTER.syncSelector();syncPoseOutfit();
  if(!standingCompilation&&!POSE.busy&&!poseRefreshTimer){
   positionCamera();renderSceneFrame();
   poseHold.hidden=true;poseHold.width=0;
   if(!posePanelLoading&&poseRetry.hidden)poseProgress.classList.remove('active');
  }
 });
 posePane.setAttribute('aria-busy','true');CHARACTER.syncSelector();syncPoseOutfit();poseMessage(poseSummary());
 // Keep the native frame and the last selection until retry. Discard any in-flight solve.
 standingCompilation.catch(error=>{
  ++POSE.sequence;cancelPoseWork();clearTimeout(poseRefreshTimer);poseRefreshTimer=0;setPoseBusy(false);
  poseMessage('常规穿搭准备失败：'+error.message,true);
 });
}
poseRetry.addEventListener('click',()=>{
 if(poseLastRequest)applyPose(poseLastRequest.id,poseLastRequest).catch(console.error);
 else if(standingCompilation&&!poseAdaptBusy)prepareStandingOutfit();
 else preparePosePanel().catch(console.error);
});
lookPanel.addEventListener('input',event=>{if(!posePane.contains(event.target))refreshPose(!!event.target.dataset.shape,!event.target.dataset.shape);});lookPanel.addEventListener('change',event=>{if(!posePane.contains(event.target))refreshPose(!!event.target.dataset.shape,!event.target.dataset.shape);});
lookPanel.addEventListener('click',event=>{const id=event.target.closest('button')?.id;if(['resetBody','applyLaceSet'].includes(id))refreshPose(id==='resetBody');});
const poseFaceUpdate=updateFace;updateFace=function(){poseFaceUpdate();refreshPose();};
const poseHairUpdate=updateHairShape;updateHairShape=function(){poseHairUpdate();refreshPose();};
const poseLookUpdate=applyLook;applyLook=function(){poseLookUpdate();syncPoseOutfit();refreshPose(POSE.livePreview,true);};
// Already-loaded pieces may become visible only after the outfit handlers finish.
for(const control of lookPanel.querySelectorAll('#outfitStyle,#upperWear,#lowerWear,#clothStockings,#portraitBoots,[data-toggle]'))control.addEventListener('change',primeStandingPoseMaterials);
document.getElementById('applyLaceSet').addEventListener('click',primeStandingPoseMaterials);
window.addEventListener('woman-ready',()=>{primeStandingPoseMaterials();if(!POSE.id&&poseLastRequest)applyPose(poseLastRequest.id,poseLastRequest).catch(console.error);},{once:true});
window.addEventListener('resize',trimPoseCache);
window.addEventListener('pagehide',event=>{if(event.persisted)return;POSE.worker?.terminate();POSE.worker=null;poseRigPromise=null;poseMeshKey='';for(const pending of POSE.pending.values())pending.reject(new Error('页面已关闭'));POSE.pending.clear();clearPoseCache();for(const entry of poseRegistered.values())entry.geometry.removeEventListener('dispose',entry.onDispose);poseRegistered.clear();for(const proxy of posedClothProxy.values()){proxy.geometry.dispose();proxy.material.dispose();}posedClothProxy.clear();});
window.POSE_DEBUG={POSE,applyPose,resetPose,loadPoseCatalog,refreshPose,poseEnabled};
