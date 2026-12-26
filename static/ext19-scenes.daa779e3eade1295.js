'use strict';
const SceneArchive = (() => {
  const pendingKey='filament-pending-scene',returnKey='filament-scene-return',characterKey='filament-character';
  let databasePromise=null,saving=false,listRevision=0,returnFocus=null;
  const coverUrls=new Set();
  const dialog=document.createElement('dialog');dialog.id='sceneArchiveDialog';dialog.className='studio-dialog';dialog.setAttribute('aria-labelledby','sceneArchiveTitle');
  dialog.innerHTML=`<header class="studio-dialog-head"><div><small>NIGHT STUDIO / COLLECTION</small><h2 id="sceneArchiveTitle">场景簿</h2></div><button type="button" class="studio-close" aria-label="关闭场景簿">×</button></header><div class="scene-toolbar"><p class="studio-muted">把光线、衣料和此刻一起留下。<br>场景保存在这台设备的当前浏览器。</p><button type="button" id="sceneNew" class="studio-primary">存下此刻</button></div><p id="sceneArchiveStatus" class="studio-status" role="status" aria-live="polite"></p><div id="sceneArchiveList" class="scene-archive-list"></div>`;
  document.body.appendChild(dialog);
  const status=dialog.querySelector('#sceneArchiveStatus'),list=dialog.querySelector('#sceneArchiveList');
  const nameDialog=document.createElement('dialog');nameDialog.id='sceneNameDialog';nameDialog.className='studio-dialog studio-small-dialog';nameDialog.setAttribute('aria-labelledby','sceneNameTitle');
  nameDialog.innerHTML=`<form id="sceneNameForm"><header class="studio-dialog-head"><div><small>KEEP THIS MOMENT</small><h2 id="sceneNameTitle">为场景命名</h2></div><button type="button" class="studio-close" aria-label="关闭命名窗口">×</button></header><label for="sceneNameInput">场景名称</label><input id="sceneNameInput" name="name" maxlength="80" required autocomplete="off"><p id="sceneNameStatus" class="studio-status" role="status" aria-live="polite"></p><button type="submit" class="studio-primary">保存场景</button></form>`;
  document.body.appendChild(nameDialog);
  const viewDialog=document.createElement('dialog');viewDialog.id='sceneCoverDialog';viewDialog.className='studio-dialog';viewDialog.setAttribute('aria-labelledby','sceneCoverTitle');
  viewDialog.innerHTML=`<header class="studio-dialog-head"><h2 id="sceneCoverTitle">场景照片</h2><button type="button" class="studio-close" aria-label="关闭场景照片">×</button></header><img id="sceneCoverImage" alt="已保存的场景照片"><button type="button" id="sceneCoverDownload">下载 PNG</button>`;
  document.body.appendChild(viewDialog);
  const shareDialog=document.createElement('dialog');shareDialog.id='lookShareDialog';shareDialog.className='studio-dialog studio-small-dialog';shareDialog.setAttribute('aria-labelledby','lookShareTitle');
  shareDialog.innerHTML=`<header class="studio-dialog-head"><div><small>SHARE YOUR LOOK</small><h2 id="lookShareTitle">分享造型</h2></div><button type="button" class="studio-close" aria-label="关闭造型分享">×</button></header><p class="studio-muted">链接包含角色、造型、姿势、镜头与环境；照片、破损和水渍留在你的场景簿中。</p><label for="lookShareUrl">造型链接</label><textarea id="lookShareUrl" readonly rows="4"></textarea><button id="lookShareCopy" class="studio-primary" type="button">复制链接</button><p id="lookShareStatus" class="studio-status" role="status" aria-live="polite"></p>`;
  document.body.appendChild(shareDialog);
  const recovery=document.createElement('dialog');recovery.id='sceneRecoveryDialog';recovery.className='studio-dialog studio-small-dialog';recovery.setAttribute('aria-labelledby','sceneRecoveryTitle');
  recovery.innerHTML=`<header class="studio-dialog-head"><div><small>SCENE RECOVERY</small><h2 id="sceneRecoveryTitle">场景尚未恢复</h2></div></header><p id="sceneRecoveryStatus" class="studio-status" role="alert"></p><p class="studio-muted">原始归档仍完整保留。可以重试，或返回打开前的造型。</p><div class="scene-recovery-actions"><button id="sceneRecoveryRetry" class="studio-primary" type="button">重试恢复</button><button id="sceneRecoveryBack" type="button">返回原造型</button><button id="sceneRecoveryCover" type="button">查看封面</button></div>`;
  document.body.appendChild(recovery);
  const style=document.createElement('style');style.textContent=`
    .scene-toolbar{display:flex;justify-content:space-between;align-items:center;gap:16px;margin-top:-10px}.scene-toolbar .studio-muted{margin:0}.scene-toolbar button{flex-shrink:0}.scene-archive-list{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:18px}.scene-card{border:1px solid #393d45;border-radius:12px;overflow:hidden;background:#1c212a;min-width:0}.scene-card .scene-cover{display:block;width:100%;padding:0;border:0;border-radius:0;background:#0e131b}.scene-cover img{display:block;width:100%;aspect-ratio:3/4;object-fit:cover}.scene-card-body{padding:12px}.scene-card h3{font-size:14px;font-weight:500;margin:0 0 5px;overflow-wrap:anywhere}.scene-card time{display:block;color:#aaa9b0;font-size:11px;line-height:1.6}.scene-card-actions{display:flex;flex-wrap:wrap;gap:6px;margin-top:12px}.scene-card-actions button{padding:7px 9px;min-height:36px;font-size:11px}.scene-card-actions .scene-restore{width:100%;min-height:40px;color:#ddbf9d;border-color:#78634d}.scene-card-delete{color:#f0b6a7!important}.scene-empty{grid-column:1/-1;padding:50px 15px;text-align:center;border:1px dashed #4a4a50;border-radius:12px;font-size:14px;color:#b8b1a8;line-height:2}.studio-small-dialog{width:min(470px,calc(100vw - 24px))}.studio-small-dialog label{display:block;font-size:12px;color:#c4beb6;margin-bottom:8px}.studio-small-dialog input,.studio-small-dialog textarea{box-sizing:border-box;width:100%;margin-bottom:12px}.studio-small-dialog textarea{padding:12px;border:1px solid #4a4d54;background:#10151e;border-radius:8px;color:#c6b59f;resize:vertical;overflow-wrap:anywhere;font-size:12px}.studio-small-dialog button[type=submit]{width:100%}#sceneCoverImage{display:block;max-height:66dvh;max-width:100%;margin:0 auto 16px;object-fit:contain}.scene-recovery-actions{display:flex;gap:8px;flex-wrap:wrap}
    @media(max-width:600px){.scene-archive-list{grid-template-columns:repeat(2,minmax(0,1fr));gap:10px}.scene-card-body{padding:10px}.scene-card-actions{gap:5px}.scene-toolbar{align-items:flex-start}.scene-toolbar .studio-muted{font-size:11px}.scene-toolbar button{padding:8px 10px;font-size:12px}}
  `;document.head.appendChild(style);

  function openDatabase() {
    if (!databasePromise) databasePromise=new Promise((resolve,reject)=>{
      const request=indexedDB.open('night-studio-scenes',1);
      request.onupgradeneeded=()=>request.result.createObjectStore('scenes',{keyPath:'id'});
      request.onerror=()=>reject(request.error);
      request.onblocked=()=>{status.textContent='请关闭其他仍在使用旧版场景簿的标签页。';};
      request.onsuccess=()=>{const db=request.result;db.onversionchange=()=>{db.close();databasePromise=null;};resolve(db);};
    }).catch(error=>{databasePromise=null;throw error;});
    return databasePromise;
  }
  async function transaction(mode,operation) {
    const db=await openDatabase();
    return new Promise((resolve,reject)=>{
      const tx=db.transaction('scenes',mode),request=operation(tx.objectStore('scenes'));
      tx.oncomplete=()=>resolve(request.result);
      tx.onabort=()=>reject(tx.error||request.error||new Error('场景操作未完成'));
      tx.onerror=()=>{}; // Abort supplies the one final failure result.
    });
  }
  async function fingerprint(id) {
    if (!['mella','tripo-06','tripo-07'].includes(id)) throw new Error('归档角色无效');
    const response=await fetch('./assets/'+id+'/portrait-stream.json',{cache:'no-cache'});
    if (!response.ok) throw new Error('角色版本读取失败：'+response.status);
    const bytes=await response.arrayBuffer(),hash=await crypto.subtle.digest('SHA-256',bytes);
    return Array.from(new Uint8Array(hash),byte=>byte.toString(16).padStart(2,'0')).join('');
  }
  function validName(name) {
    if (typeof name!=='string'||!name.trim()||name.trim().length>80) throw new Error('请输入 1–80 个字符的场景名称。');
    return name.trim();
  }
  function storageError(error) {
    return error.name==='QuotaExceededError'?'设备存储空间不足。已有场景完整保留；当前照片仍可独立下载。':error.message||'场景操作失败，请重试。';
  }
  async function save(name,snapshot) {
    name=validName(name);
    if (saving) throw new Error('正在保存另一个场景，请稍候。');
    saving=true;
    try {
      const frame=snapshot||await PhotoCapture.captureScene({aspect:'3:4',longEdge:1024});
      const record={schemaVersion:1,assetFingerprint:await fingerprint(frame.character.id),...frame,id:crypto.randomUUID(),name,createdAt:Date.now()};
      await transaction('readwrite',store=>store.add(record));
      return record;
    } finally { saving=false; }
  }
  async function validatedRecord(id) {
    const record=await transaction('readonly',store=>store.get(id));
    if (!record) throw new Error('这个场景已被移除。');
    if (record.schemaVersion!==1) throw new Error('此场景版本暂不支持恢复，封面仍可查看。');
    const character=LookCodec.validateSnapshot(record.character),environment=LookCodec.validateEnvironment(record.environment);
    if (record.assetFingerprint!==await fingerprint(character.id)) throw new Error('角色资源版本已变化，场景未应用；封面仍可查看和下载。');
    if (!record.clock||!Number.isFinite(record.clock.elapsed)||record.clock.elapsed<0||!Number.isFinite(record.clock.scale)||record.clock.scale<0||record.clock.scale>4) throw new Error('场景时间记录无效。');
    return {...record,character,environment};
  }
  async function restore(id) {
    const reason=PhotoCapture.busyReason();if(reason)throw new Error(reason);
    const record=await validatedRecord(id);
    const previous=JSON.stringify(CHARACTER.captureState());
    try {
      sessionStorage.setItem(returnKey,previous);sessionStorage.setItem(pendingKey,id);
      if (!CHARACTER.stageState(record.character)) throw new Error('浏览器未保存恢复请求，请重试。');
    } catch (error) { sessionStorage.removeItem(pendingKey);sessionStorage.removeItem(returnKey);throw error; }
  }
  function pendingScene() {
    try { return sessionStorage.getItem(pendingKey); } catch { return null; }
  }
  async function restorePending() {
    const pending=pendingScene();
    if (!pending) {
      if (CHARACTER.sharedEnvironment) Environment.setState(CHARACTER.sharedEnvironment);
      if (CHARACTER.shareError) { status.textContent='造型链接未应用：'+CHARACTER.shareError;status.setAttribute('role','alert');dialog.showModal(); }
      return false;
    }
    let record;
    try {
      record=await validatedRecord(pending);
      await ClothSnapshot.prepareState(record.cloth);
      StudioClock.paused=true;Environment.setState(record.environment);ClothSnapshot.importState(record.cloth);
      await CHARACTER.restorePose();CHARACTER.restoreCamera();
      WaterEffects.importState(record.water);ClothSnapshot.restoreMotion(record.cloth);
      StudioClock.scale=record.clock.scale;StudioClock.elapsed=record.clock.elapsed;
      if (typeof elapsed!=='undefined') elapsed=record.clock.elapsed;
      sessionStorage.removeItem(pendingKey);sessionStorage.removeItem(returnKey);
      window.dispatchEvent(new CustomEvent('scene-restored',{detail:{id:record.id,name:record.name}}));
      return true;
    } catch (error) {
      recovery.querySelector('#sceneRecoveryStatus').textContent=storageError(error);
      const coverButton=recovery.querySelector('#sceneRecoveryCover');coverButton.disabled=false;
      coverButton.onclick=async()=>{try{const stored=record||await transaction('readonly',store=>store.get(pending));if(stored)openCover(stored);}catch(failure){recovery.querySelector('#sceneRecoveryStatus').textContent=storageError(failure);}};
      recovery.showModal();error.sceneRestoreFailure=true;throw error;
    }
  }
  function backFromRestore() {
    const previous=sessionStorage.getItem(returnKey);
    if (!previous)throw new Error('打开前的造型记录已失效，请重试场景恢复。');
    const saved=JSON.parse(previous);
    if(!CHARACTER.stageState(saved))throw new Error('浏览器未保存返回请求，请重试。');
    sessionStorage.removeItem(pendingKey);sessionStorage.removeItem(returnKey);
  }
  function createLookUrl() {
    const reason=PhotoCapture.busyReason();if(reason)throw new Error(reason);
    return location.origin+location.pathname+location.search+LookCodec.encode(CHARACTER.captureState(),Environment.getState());
  }
  function releaseCovers() { for(const url of coverUrls)URL.revokeObjectURL(url);coverUrls.clear(); }
  function openCover(record) {
    const image=viewDialog.querySelector('#sceneCoverImage'),url=URL.createObjectURL(record.cover);
    image.src=url;viewDialog.querySelector('#sceneCoverTitle').textContent=record.name;
    viewDialog.querySelector('#sceneCoverDownload').onclick=()=>PhotoCapture.download(record.cover);
    viewDialog.onclose=()=>{URL.revokeObjectURL(url);image.removeAttribute('src');viewDialog.querySelector('#sceneCoverDownload').onclick=null;};
    viewDialog.showModal();
  }
  async function refresh() {
    const revision=++listRevision;status.setAttribute('role','status');status.textContent='正在翻阅场景簿…';
    try {
      const records=(await transaction('readonly',store=>store.getAll())).map(({id,name,cover,createdAt})=>({id,name,cover,createdAt}));
      if(revision!==listRevision||!dialog.open)return;
      records.sort((a,b)=>b.createdAt-a.createdAt);releaseCovers();list.replaceChildren();
      status.textContent=records.length?records.length+' 个已保存场景':'';
      if(!records.length){const empty=document.createElement('p');empty.className='scene-empty';empty.textContent='场景簿还空着。\n调整好光线与造型，存下第一刻。';list.appendChild(empty);return;}
      for(const record of records) {
        const card=document.createElement('article');card.className='scene-card';
        const cover=document.createElement('button');cover.type='button';cover.className='scene-cover';cover.setAttribute('aria-label','查看 '+record.name+' 的封面');
        const image=document.createElement('img');image.alt=record.name;image.loading='lazy';const url=URL.createObjectURL(record.cover);coverUrls.add(url);image.src=url;cover.appendChild(image);cover.onclick=()=>openCover(record);
        const content=document.createElement('div');content.className='scene-card-body';
        const title=document.createElement('h3');title.textContent=record.name;
        const time=document.createElement('time');time.dateTime=new Date(record.createdAt).toISOString();time.textContent=new Date(record.createdAt).toLocaleString('zh-CN',{year:'numeric',month:'short',day:'numeric',hour:'2-digit',minute:'2-digit'});
        const actions=document.createElement('div');actions.className='scene-card-actions';
        for(const [label,action] of [['打开场景','restore'],['重命名','rename'],['删除','delete']]) {
          const button=document.createElement('button');button.type='button';button.textContent=label;button.dataset.action=action;button.className='scene-'+action;
          button.setAttribute('aria-label',label+' '+record.name);
          button.onclick=async()=>{
            if(action==='rename'){openName(record);return;}
            if(action==='delete'&&button.dataset.confirm!=='true'){button.dataset.confirm='true';button.textContent='确认删除';return;}
            button.disabled=true;status.setAttribute('role','status');status.textContent=action==='restore'?'正在核对资源版本…':'正在删除…';
            try { if(action==='restore')await restore(record.id);else{await transaction('readwrite',store=>store.delete(record.id));await refresh();} }
            catch(error){status.setAttribute('role','alert');status.textContent=storageError(error);button.disabled=false;}
          };
          actions.appendChild(button);
        }
        content.append(title,time,actions);card.append(cover,content);list.appendChild(card);
      }
    } catch(error){status.setAttribute('role','alert');status.textContent=storageError(error);}
  }
  function openName(record=null,snapshot=null) {
    const input=nameDialog.querySelector('input'),nameStatus=nameDialog.querySelector('.studio-status'),submit=nameDialog.querySelector('[type=submit]');
    input.value=record?.name||'夜色 · '+new Date().toLocaleString('zh-CN',{month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit'});
    nameDialog.querySelector('h2').textContent=record?'重命名场景':'为场景命名';submit.textContent=record?'保存名称':'保存场景';nameStatus.textContent='';submit.disabled=false;
    nameDialog.querySelector('form').onsubmit=async event=>{
      event.preventDefault();submit.disabled=true;nameStatus.setAttribute('role','status');nameStatus.textContent='正在保存…';
      try {
        const name=validName(input.value);
        if(record) {
          const db=await openDatabase();
          await new Promise((resolve,reject)=>{const tx=db.transaction('scenes','readwrite'),store=tx.objectStore('scenes'),request=store.get(record.id);request.onsuccess=()=>{if(!request.result){tx.abort();return;}store.put({...request.result,name});};tx.oncomplete=resolve;tx.onabort=()=>reject(tx.error||new Error('场景已被移除。'));});
        } else await save(name,snapshot);
        nameStatus.textContent='已保存';nameDialog.close();
        if(dialog.open)await refresh();
        else { status.textContent='场景已保存。';dialog.showModal();await refresh(); }
      }catch(error){nameStatus.setAttribute('role','alert');nameStatus.textContent=storageError(error);}
      finally {submit.disabled=false;}
    };
    nameDialog.showModal();input.focus();input.select();
  }
  function openSave(snapshot=null) { openName(null,snapshot); }
  function open() { returnFocus=document.activeElement;dialog.showModal();refresh(); }
  function openShare() {
    const field=shareDialog.querySelector('textarea'),shareStatus=shareDialog.querySelector('.studio-status'),copy=shareDialog.querySelector('#lookShareCopy');
    try {field.value=createLookUrl();shareStatus.textContent='';copy.disabled=false;}
    catch(error){field.value='';shareStatus.textContent=error.message;copy.disabled=true;}
    shareDialog.showModal();
  }
  for(const panel of [dialog,nameDialog,viewDialog,shareDialog])panel.querySelector('.studio-close').onclick=()=>{if(panel!==nameDialog||!nameDialog.querySelector('[type=submit]').disabled)panel.close();};
  nameDialog.addEventListener('cancel',event=>{if(nameDialog.querySelector('[type=submit]').disabled)event.preventDefault();});
  nameDialog.addEventListener('close',()=>{nameDialog.querySelector('form').onsubmit=null;});
  dialog.addEventListener('close',()=>{listRevision++;releaseCovers();list.replaceChildren();returnFocus?.focus({preventScroll:true});});
  dialog.querySelector('#sceneNew').onclick=()=>openSave();
  recovery.querySelector('#sceneRecoveryRetry').onclick=()=>CHARACTER.stageState(JSON.parse(sessionStorage.getItem(characterKey)));
  recovery.querySelector('#sceneRecoveryBack').onclick=()=>{try{backFromRestore();}catch(error){recovery.querySelector('#sceneRecoveryStatus').textContent=storageError(error);}};
  recovery.addEventListener('cancel',event=>event.preventDefault());
  shareDialog.querySelector('#lookShareCopy').onclick=async()=>{
    const field=shareDialog.querySelector('textarea'),shareStatus=shareDialog.querySelector('.studio-status');
    try {await navigator.clipboard.writeText(field.value);shareStatus.textContent='造型链接已复制。';}
    catch {field.focus();field.select();shareStatus.textContent='请复制已选中的链接。';}
  };
  window.addEventListener('pagehide',releaseCovers);
  return {save,restore,restorePending,hasPending:()=>!!pendingScene(),createLookUrl,open,openSave,openShare,refresh,dialog};
})();
window.SceneArchive=SceneArchive;
