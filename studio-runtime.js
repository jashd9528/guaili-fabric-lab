'use strict';
// One clock for all simulation; camera and UI keep their real-time response.
const StudioClock={paused:false,scale:1,elapsed:0};
window.StudioClock=StudioClock;
// Modal controls keep their native keyboard behavior without triggering stage shortcuts.
document.addEventListener('keydown',event=>{if(document.querySelector('dialog:modal'))event.stopPropagation();});
function studioFrame(dt){
  if(document.hidden)return;
  StudioClock.elapsed+=dt;
  if(dt>0)lookLoop(dt);
  if(typeof Environment!=='undefined')Environment.update(dt);
  if(typeof WaterEffects!=='undefined')WaterEffects.update(dt);
  if(typeof PhotoCapture!=='undefined')PhotoCapture.syncState();
}
function renderSceneFrame(view=camera,target=null){
  if(typeof Environment!=='undefined')return Environment.render(view,target);
  const previous=renderer.getRenderTarget();
  try{renderer.setRenderTarget(target);renderer.render(scene,view);}
  finally{renderer.setRenderTarget(previous);}
}
window.renderSceneFrame=renderSceneFrame;
window.addEventListener('woman-ready',()=>{
  if(!CHARACTER.hasSavedView&&viewMode==='full'){pitch=goalPitch=.13;applyView('full');}
},{once:true});

// Checkpoints contain data only. All materials are rebuilt from known local garments.
const ClothSnapshot=(()=>{
  function owners(){
    const result=new Map();
    for(const owner of new Set(textileOwners.values())){
      const leg=legs.indexOf(owner);
      result.set(leg>=0?'leg:'+leg:owner.channel==='upper'?'upper':owner.channel==='skirt'?'skirt':'feet',owner);
    }
    return result;
  }
  function imageRecord(owner){
    return {width:owner.mask.width,height:owner.mask.height,
      pixels:owner.pen.getImageData(0,0,owner.mask.width,owner.mask.height).data,
      holes:owner.holes.map(p=>p.toArray()),
      saved:[...owner.saved].map(([key,value])=>[key,{holes:value.holes.map(p=>p.toArray()),pixels:value.pixels.data.slice()}])};
  }
  function dropRecord(drop){
    if(!drop)return null;
    return {position:drop.group.position.toArray(),visible:drop.group.visible,landed:drop.group.userData.landed,
      across:drop.across.toArray(),sweep:[drop.sweep.min.toArray(),drop.sweep.max.toArray()],
      centerY:drop.centerY,time:drop.time,duration:drop.duration,
      pieces:drop.pieces.map(({piece,start,land,bow})=>({name:piece.name,index:piece.geometry.index.array.slice(),
        attributes:Object.fromEntries(['position','normal','uv','patternRest','damageRest'].map(key=>{
          const a=piece.geometry.attributes[key];return [key,{size:a.itemSize,data:a.array.slice()}];})),
        start:start.slice(),land:land.slice(),bow:bow.slice()}))};
  }
  const legFields=['rest','calmRest','calmSkin'];
  function exportState(){
    return {version:1,owners:[...owners()].map(([key,value])=>[key,imageRecord(value)]),
      previous:{...textilePrevious},drape:drape.exportState(),
      legs:legs.map(leg=>({poseAmount:leg.poseAmount,
        buffers:Object.fromEntries(legFields.map(key=>[key,leg[key].slice()])),
        cloth:leg.cloth.geometry.attributes.position.array.slice(),skin:leg.skin.geometry.attributes.position.array.slice()})),
      fasteners:{mask:upperFasteners.mask,style:upperFasteners.style,
        amount:upperFasteners.amount.value.toArray(),springs:upperFasteners.springs.map(s=>({...s})),
        drop:dropRecord(upperFasteners.drop),saved:[...upperFasteners.saved].map(([key,s])=>[key,{mask:s.mask,drop:dropRecord(s.drop)}])},
      motion:{center:clothMotion.center.value.toArray(),axis:clothMotion.axis.value.toArray(),
        displacement:clothMotion.displacement.value.toArray(),radius:clothMotion.radius.value,
        gap:clothMotion.gap.value,fold:clothMotion.fold.value,state:clothState.map(s=>({...s})),desired:clothDesired.toArray(),profile:{...clothProfile}},
      reflex:{...reflex},swing:{...swing},bodyPosition:body.position.toArray(),bodyRotation:body.rotation.toArray(),
      upper:{contact:upperFabric.contact.value.toArray(),lift:upperFabric.lift.value,target:upperFabric.target,velocity:upperFabric.velocity,view:upperFabric.view},
      hip:{enabled:hipInteraction.enabled,savedSkirt:hipInteraction.savedSkirt,previousStyle:hipInteraction.previousStyle,
        skirt:LOOK.skirt,target:hipInteraction.target.toArray(),velocity:hipInteraction.velocity.toArray(),
        offset:shapeUniforms.sHipOffset.value.toArray(),contact:shapeUniforms.sHipContact.value.toArray()},
      controls:{stillAir:stillAir.checked,sideLight:inspectionLight.value},
      elapsed,accumulator,silkPhase:silkLightPhase.value};
  }
  async function prepareState(state){
    if(!state||state.version!==1)throw new Error('衣料现场版本不兼容');
    const drops=[state.fasteners.drop,...state.fasteners.saved.map(([,v])=>v.drop)].filter(Boolean);
    const names=new Set(drops.flatMap(d=>d.pieces.map(p=>p.name)));
    if([...names].some(name=>name.startsWith('lined-')))await ensureWardrobe('lined');
    if([...names].some(name=>name==='upper-wear-straps'))await ensureWardrobe('straps');
  }
  function finiteArray(values,length,label){
    if(!values||values.length!==length||!Array.from(values).every(Number.isFinite))throw new Error('衣料现场数据无效：'+label);
  }
  function restoreDrop(record){
    if(!record)return null;
    const group=new THREE.Group();group.name='released-upper';group.userData.landed=record.landed;
    group.position.fromArray(record.position);group.visible=record.visible;
    const pieces=[];
    try{
      for(const saved of record.pieces){
        const source=[...upperFasteners.meshes].find(mesh=>mesh.name===saved.name);
        if(!source)throw new Error('收藏衣物已不存在：'+saved.name);
        if(saved.index.length!==source.geometry.index.count)throw new Error('收藏衣物网格版本不一致');
        for(const [key,a] of Object.entries(saved.attributes)){
          if(!['position','normal','uv','patternRest','damageRest'].includes(key))throw new Error('未知衣料属性');
          const size=key==='uv'?2:3;finiteArray(a.data,source.geometry.attributes.position.count*size,key);
        }
        finiteArray(saved.start,source.geometry.attributes.position.array.length,'start');finiteArray(saved.land,saved.start.length,'land');finiteArray(saved.bow,source.geometry.attributes.position.count,'bow');
        const g=new THREE.BufferGeometry();g.setIndex(new THREE.BufferAttribute(saved.index.slice(),1));
        for(const [key,a] of Object.entries(saved.attributes))g.setAttribute(key,new THREE.BufferAttribute(a.data.slice(),key==='uv'?2:3));
        const uniforms={...source.material.uniforms,openSupports:{value:new THREE.Vector3(1,1,1)},hasUpperClasp:{value:1}};
        const material=new THREE.ShaderMaterial({vertexShader:releasedUpperVertex,fragmentShader:source.material.fragmentShader,uniforms,side:THREE.DoubleSide});
        const piece=new THREE.Mesh(g,material);piece.name=saved.name;piece.frustumCulled=false;group.add(piece);
        if(typeof Environment!=='undefined')Environment.bindMesh(piece);
        if(typeof WaterEffects!=='undefined')WaterEffects.inheritSurface(source,piece);
        pieces.push({piece,start:saved.start.slice(),land:saved.land.slice(),bow:saved.bow.slice()});
      }
    }catch(error){for(const piece of group.children){piece.geometry.dispose();piece.material.dispose();}throw error;}
    scene.add(group);
    return {group,pieces,across:new THREE.Vector3().fromArray(record.across),
      sweep:new THREE.Box3(new THREE.Vector3().fromArray(record.sweep[0]),new THREE.Vector3().fromArray(record.sweep[1])),
      centerY:record.centerY,time:record.time,duration:record.duration};
  }
  function importState(state){
    if(!state||state.version!==1)throw new Error('衣料现场版本不兼容');
    LOOK.skirt=state.hip.skirt;lookPanel.querySelector('[data-toggle="skirt"]').checked=LOOK.skirt;applyLook();
    const current=owners();
    for(const [key,data] of state.owners){
      const owner=current.get(key);if(!owner||data.width!==owner.mask.width||data.height!==owner.mask.height)throw new Error('衣料遮罩版本不一致');
      finiteArray(data.pixels,data.width*data.height*4,'mask');
      owner.pen.putImageData(new ImageData(new Uint8ClampedArray(data.pixels),data.width,data.height),0,0);
      owner.holes=data.holes.map(p=>new THREE.Vector2().fromArray(p));owner.saved.clear();
      for(const [style,saved] of data.saved){
        finiteArray(saved.pixels,data.pixels.length,'saved-mask');
        owner.saved.set(style,{holes:saved.holes.map(p=>new THREE.Vector2().fromArray(p)),pixels:new ImageData(new Uint8ClampedArray(saved.pixels),data.width,data.height)});
      }
      refreshTextile(owner);
    }
    textilePrevious={...state.previous};
    for(let i=0;i<legs.length;i++){
      const leg=legs[i],saved=state.legs[i];
      for(const key of legFields){finiteArray(saved.buffers[key],leg[key].length,key);leg[key].set(saved.buffers[key]);}
      for(const key of ['cloth','skin']){const g=leg[key].geometry;finiteArray(saved[key],g.attributes.position.array.length,key);g.attributes.position.array.set(saved[key]);g.attributes.position.needsUpdate=true;g.computeVertexNormals();g.computeBoundingSphere();}
      leg.poseAmount=saved.poseAmount;
    }
    drape.importState(state.drape);
    resetUpperFasteners();const f=state.fasteners;
    upperFasteners.style=f.style;upperFasteners.mask=f.mask;upperFasteners.amount.value.fromArray(f.amount);
    f.springs.forEach((s,i)=>Object.assign(upperFasteners.springs[i],s));
    for(const [style,saved] of f.saved)upperFasteners.saved.set(style,{mask:saved.mask,drop:restoreDrop(saved.drop)});
    upperFasteners.drop=restoreDrop(f.drop);
    for(const mesh of upperFasteners.meshes)mesh.material.visible=!upperFasteners.drop;
    restoreMotion(state);
    lastTear=null;showStatus();
  }
  function restoreMotion(state){
    for(const key of ['center','axis','displacement'])clothMotion[key].value.fromArray(state.motion[key]);
    for(const key of ['radius','gap','fold'])clothMotion[key].value=state.motion[key];
    state.motion.state.forEach((s,i)=>Object.assign(clothState[i],s));clothDesired.fromArray(state.motion.desired);clothProfile={...state.motion.profile};
    Object.assign(reflex,state.reflex);Object.assign(swing,state.swing);body.position.fromArray(state.bodyPosition);body.rotation.fromArray(state.bodyRotation);body.updateMatrixWorld(true);
    upperFabric.contact.value.fromArray(state.upper.contact);upperFabric.lift.value=state.upper.lift;
    for(const key of ['target','velocity','view'])upperFabric[key]=state.upper[key];
    for(const key of ['enabled','savedSkirt','previousStyle'])hipInteraction[key]=state.hip[key];
    for(const key of ['target','velocity'])hipInteraction[key].fromArray(state.hip[key]);
    shapeUniforms.sHipOffset.value.fromArray(state.hip.offset);shapeUniforms.sHipContact.value.fromArray(state.hip.contact);
    hipToggle.checked=hipInteraction.enabled;hipButton.disabled=!hipInteraction.enabled;
    stillAir.checked=state.controls.stillAir;inspectionLight.value=state.controls.sideLight;
    document.getElementById('sideLight').checked=!!state.controls.sideLight;
    elapsed=state.elapsed;accumulator=state.accumulator;silkLightPhase.value=state.silkPhase;
  }
  return {exportState,prepareState,importState,restoreMotion};
})();
window.ClothSnapshot=ClothSnapshot;

window.addEventListener('extensions-ready',()=>{
  const actions=document.createElement('nav');actions.className='studio-actions';actions.setAttribute('aria-label','场景与拍摄');
  const tools=[
    ['environment','环境','M12 3v2m0 14v2M3 12h2m14 0h2M5.6 5.6 7 7m10 10 1.4 1.4M18.4 5.6 17 7M7 17l-1.4 1.4M16.5 12a4.5 4.5 0 1 1-9 0 4.5 4.5 0 0 1 9 0Z'],
    ['photo','拍照','M3 8a1 1 0 0 1 1-1h4l1.5-3h5L16 7h4a1 1 0 0 1 1 1v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2ZM16 13a4 4 0 1 1-8 0 4 4 0 0 1 8 0Z'],
    ['archive','收藏','M5 5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v16l-7-4.5L5 21Z'],
    ['share','分享','M12 15V3m-5 5 5-5 5 5M5 11H4v8a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8h-1'],
    ['water','玩水','M19 14a7 7 0 1 1-14 0c0-4 5-9 7-12 2 3 7 8 7 12Zm-10 0a3 3 0 0 0 3 3']
  ];
  actions.innerHTML=tools.map(([id,label,path])=>`<button type="button" data-studio-action="${id}"${id==='water'?'':' aria-haspopup="dialog"'}><svg aria-hidden="true" viewBox="0 0 24 24"><path d="${path}"/></svg>${label}</button>`).join('');
  stage.appendChild(actions);
  const dialog=document.createElement('dialog');dialog.id='environmentDialog';dialog.className='studio-environment';dialog.setAttribute('aria-labelledby','environmentTitle');
  dialog.innerHTML='<form method="dialog"><h2 id="environmentTitle">房间与光线</h2><button class="x" aria-label="关闭环境面板">×</button></form>';
  document.body.appendChild(dialog);
  const controls=document.getElementById('environmentControls');controls.open=true;dialog.appendChild(controls);
  actions.addEventListener('click',async event=>{
    const button=event.target.closest('[data-studio-action]');if(!button)return;
    const action=button.dataset.studioAction;
    setExplore(false);button.focus({preventScroll:true});
    try{
      if(action==='environment')dialog.showModal();
      if(action==='photo')await PhotoCapture.open();
      if(action==='archive')await SceneArchive.open();
      if(action==='share')SceneArchive.openShare();
      if(action==='water'){
        setLookPanel(true);selectLookTab(clothTab);
        const water=document.getElementById('waterControls');water.open=true;
        const firstTool=water.querySelector('[data-water-tool]');
        firstTool.focus({preventScroll:true});firstTool.scrollIntoView({block:'center'});
      }
    }catch(error){toast(error.message);console.error(error);}
  });
  dialog.addEventListener('click',event=>{if(event.target===dialog){const r=dialog.getBoundingClientRect();if(event.clientX<r.left||event.clientX>r.right||event.clientY<r.top||event.clientY>r.bottom)dialog.close();}});
},{once:true});
