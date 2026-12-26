'use strict';
// Prepare a requested garment before existing synchronous selection handlers run.
// A restored outfit or the lined set can create pieces before their first selection.
const wardrobeLoads=new Map(),wardrobePreparations=new Map(),preparedGarments=new Set();
function garmentKey(control){
  if(control.id==='applyLaceSet'||control.value==='champagne')return 'lined';
  if(control.id==='upperWear'&&['lace','cartoon'].includes(control.value))return 'straps';
  return control.id==='lowerWear'&&['bikini','highwaist','shorts','lace','cartoon'].includes(control.value)?control.value:null;
}
function garmentReady(key){return key==='lined'?!!linedLace.lowerShell:key==='straps'?!!upperFabric.straps:lowerWear.has(key);}
function ensureWardrobe(key){
  if(garmentReady(key))return Promise.resolve();
  if(wardrobeLoads.has(key))return wardrobeLoads.get(key);
  const names=key==='lined'?['lined-lace-upper','lined-lowrise-briefs','stocking-gusset-champagne']:key==='straps'?['upper-wear-straps']:['lower-wear-'+key,'stocking-gusset-'+key];
  const newStraps=(key==='lined'||key==='straps')&&!upperFabric.straps;
  if(newStraps&&key==='lined')names.push('upper-wear-straps');
  const pending=Promise.resolve().then(async()=>{
    try{
      await (key==='lined'?prepareLinedLace():key==='straps'?prepareUpperStraps():prepareLowerWear(key));
      window.dispatchEvent(new Event('wardrobe-ready'));
    }catch(error){
      const materials=new Set();
      for(const mesh of [...body.children])if(names.includes(mesh.name)){
        body.remove(mesh);mesh.traverse(part=>{if(part.isMesh){part.geometry.dispose();materials.add(part.material);}});
      }
      for(const material of materials)material.dispose();
      lowerWear.delete(key==='lined'?'champagne':key);lowerGussetStockings.delete(key==='lined'?'champagne':key);
      if(key==='lined'){linedLace.upper=null;linedLace.lowerShell=null;}
      if(newStraps)upperFabric.straps=null;
      throw error;
    }finally{wardrobeLoads.delete(key);}
  });
  wardrobeLoads.set(key,pending);return pending;
}
function prepareWardrobeMaterials(key){
  if(wardrobePreparations.has(key))return wardrobePreparations.get(key);
  const pending=Promise.resolve().then(async()=>{
    await ensureWardrobe(key);
    // wardrobe-ready has installed the final cloth materials. The new pieces are still hidden.
    const meshes=[],lower=key==='lined'?'champagne':key;
    const roots=key==='straps'?[upperFabric.straps,REAL_PARTS.parts.get('bodice')]:[lowerWear.get(lower),lowerGussetStockings.get(lower)];
    if(key==='lined')roots.push(linedLace.upper);
    for(const root of roots)root.traverse(mesh=>{
      if(!mesh.isMesh||clothVisible(mesh))return;
      installPoseMeshMaterials(mesh);
      meshes.push(mesh);
    });
    if(meshes.length)await Environment.compileGarments(meshes,camera);
    preparedGarments.add(key);
  }).finally(()=>wardrobePreparations.delete(key));
  wardrobePreparations.set(key,pending);return pending;
}
async function prepareWardrobeSelection(control,eventType,key){
  const value=control.value,status=document.createElement('p');status.className='look-hint';status.setAttribute('role','status');status.textContent='正在准备衣物，当前穿搭保持不变…';control.after(status);
  const controls=[upperSelector,lowerSelector,document.getElementById('applyLaceSet')];
  controls.forEach(c=>c.disabled=true);
  CHARACTER.syncSelector();
  try{
    await prepareWardrobeMaterials(key);
    status.remove();controls.forEach(c=>c.disabled=false);
    if(eventType==='change'){control.value=value;control.dispatchEvent(new Event('change',{bubbles:true}));}
    else control.click();
    CHARACTER.syncSelector();
  }catch(error){
    controls.forEach(c=>c.disabled=false);
    if(control===upperSelector)control.value=LOOK.upperWear;
    if(control===lowerSelector)control.value=LOOK.panty;
    status.setAttribute('role','alert');status.textContent='衣物准备失败，已保留原穿搭。';
    const retry=document.createElement('button');retry.type='button';retry.textContent='重试';
    retry.addEventListener('click',()=>{status.remove();control.value=value;prepareWardrobeSelection(control,eventType,key);},{once:true});status.append(retry);
    console.error('衣物准备失败',error);
    CHARACTER.syncSelector();
  }
}
for(const type of ['input','change','click'])lookPanel.addEventListener(type,event=>{
  const control=event.target.closest('#upperWear,#lowerWear,#applyLaceSet');
  if(!control||!REAL_PARTS.ready||type==='click'&&control.tagName!=='BUTTON')return;
  const key=garmentKey(control);if(!key||preparedGarments.has(key))return;
  event.preventDefault();event.stopImmediatePropagation();
  if(type!=='input')prepareWardrobeSelection(control,type,key);
},true);
