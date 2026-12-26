'use strict';
// This codec runs before the character loader reads session state.
const LookCodec = (() => {
  const stockings = ['ink','pearl','fine-net','white-lace','black-floral-lace','black-dots','black-stripes','diamond-net','cream-dots','cream-flowers'];
  const skirts = ['ink-pleated','blue-tartan','red-tartan','white','milk-tea-plaid','pink-plaid','navy-plaid','gray-check','black-floral','cream-dots'];
  const ids = ['mella','tripo-06','tripo-07'];
  const bool = value => typeof value === 'boolean';
  const number = (min,max) => value => Number.isFinite(value) && value >= min && value <= max;
  const choice = values => value => values.includes(value);
  const lower = ['original','bikini','highwaist','shorts','lace','cartoon','champagne','thong','open','none'];
  const poseIds = new Set([
    ...Array.from({length:79},(_,i)=>i+1).filter(i=>![23,28,53,55,60,76].includes(i)).map(i=>'full_single_P'+String(i).padStart(3,'0')),
    ...Array.from({length:25},(_,i)=>'upper80v2_P'+String(i+1).padStart(3,'0'))
  ]);
  const appearanceSchema = {
    shape: {waist:number(.84,1.24),hip:number(.86,1.32),thigh:number(.65,1.3),calf:number(.72,1.24),belly:number(0,1.3),height:number(.94,1.09),bust:number(.62,1.62),sag:number(0,1),shoulder:number(.92,1.14)},
    look: {jaw:number(-1,1),eyes:number(-1,1),nose:number(-1,1),lips:number(-1,1),noseWidth:number(-1,1),mouthWidth:number(-1,1),chinLength:number(-1,1),hair:choice(['source','straight','waves','ponytail','bun']),length:number(.65,1.35),volume:number(1,1.3),curl:number(0,1),color:value=>typeof value==='string'&&/^#[\da-f]{6}$/i.test(value)},
    nativeOutfit:bool
  };
  const sharedSchema = {
    clothing:{bra:bool,upperWear:choice(['outfit','lace-top','lace','bandeau','cartoon','champagne']),panty:choice(lower),garter:bool,crotchless:bool,skirt:bool,hair:bool,jewelry:bool},
    clothingIds:{stockings:choice(stockings),skirt:choice(skirts)},
    fabric:{color:value=>Number.isInteger(value)&&value>=0&&value<stockings.length,skirt:value=>Number.isInteger(value)&&value>=0&&value<skirts.length,denier:number(8,65),elastic:number(20,95)},
    outfit:choice(['source','portrait','sport','lace','full-lace','bunny']),
    outfitBefore:{skirt:bool,bra:bool,panty:choice(lower),color:value=>Number.isInteger(value)&&value>=0&&value<stockings.length,denier:number(8,65)},
    boots:bool,stockings:bool,skirtCut:choice(['classic','mini','flared']),
    pose:{id:value=>value===null||poseIds.has(value),mirrored:bool},
    view:{mode:choice(['lower','upper','full','head','feet']),direction:choice(['front','side','back','above','below','instep','sole']),angle:number(-10000,10000),pitch:number(-1.5,1.5),zoom:number(.1,8),focus:value=>Array.isArray(value)&&value.length===3&&value.every(number(-20,20))},
    interaction:{enabled:bool,mode:choice(['pull','press','orbit']),damping:number(.25,1.5),speed:number(.5,2),profileKey:choice(['auto','nylon','elastic','mesh','lace','wool','twill','flannel','poplin','satin','modal'])}
  };
  const environmentSchema = {lighting:choice(['moon','warm','soft']),brightness:number(.35,1.8),curtains:choice(['open','closed']),curtainAmount:number(.12,1),curtainTarget:number(.12,1),rainTime:number(0,14),weather:choice(['clear','light','heavy']),surfaceFinish:choice(['thin','matte','satin','patent'])};
  function pick(value,schema,path) {
    if (!value || typeof value!=='object' || Array.isArray(value)) throw new Error(path+' 格式错误');
    const result={};
    for (const [key,rule] of Object.entries(schema)) {
      if (!Object.hasOwn(value,key)) continue;
      if (key==='outfitBefore'&&value[key]===null) { result[key]=null; continue; }
      if (typeof rule==='function') {
        if (!rule(value[key])) throw new Error(path+'.'+key+' 数值无效');
        result[key]=Array.isArray(value[key])?[...value[key]]:value[key];
      } else result[key]=pick(value[key],rule,path+'.'+key);
    }
    return result;
  }
  function validateSnapshot(value) {
    if (!value || value.version!==2 || !ids.includes(value.id)) throw new Error('角色快照版本无效');
    const current=pick(value.characters?.[value.id],appearanceSchema,'appearance');
    const characters={[value.id]:current};
    for(const id of ids)if(id!==value.id&&value.characters[id])characters[id]=pick(value.characters[id],appearanceSchema,'appearance');
    const shared=pick(value.shared,sharedSchema,'shared');
    return {version:2,id:value.id,previous:null,characters,shared};
  }
  function decode(fragment) {
    if (!fragment.startsWith('#look=')) return null;
    if (fragment.length>16000) throw new Error('造型链接超出长度限制');
    const data=JSON.parse(decodeURIComponent(fragment.slice(6)));
    if (!data||typeof data!=='object'||data.v!==1) throw new Error('造型链接版本不受支持');
    const character=validateSnapshot(data.character),environment=pick(data.environment,environmentSchema,'environment');
    delete character.shared.interaction;character.characters={[character.id]:character.characters[character.id]};
    delete environment.curtainAmount;delete environment.curtainTarget;delete environment.rainTime;
    return {character,environment};
  }
  function encode(character,environment) {
    const saved=validateSnapshot(character);
    // Interaction simulation settings do not belong to a shared look.
    delete saved.shared.interaction;
    saved.characters={[saved.id]:saved.characters[saved.id]};
    const scene=pick(environment,environmentSchema,'environment');delete scene.curtainAmount;delete scene.curtainTarget;delete scene.rainTime;
    const fragment='#look='+encodeURIComponent(JSON.stringify({v:1,character:saved,environment:scene}));
    if (fragment.length>16000) throw new Error('造型链接超出长度限制');
    return fragment;
  }
  return {stockings,skirts,decode,encode,validateSnapshot,validateEnvironment:value=>pick(value,environmentSchema,'environment')};
})();
const CHARACTER = (() => {
  const names = Object.freeze({ mella: 'Mella', 'tripo-06': 'Tripo 06（适配版）', 'tripo-07': 'Tripo 07 · 长卷发（适配版）' });
  const storageKey = 'filament-character';
  const validId = id => typeof id === 'string' && Object.hasOwn(names, id);
  let state;
  try {
    const saved = JSON.parse(sessionStorage.getItem(storageKey));
    if ((saved?.version === 1 || saved?.version === 2) && validId(saved.id)) {
      // Retire the previous default preset without replacing custom proportions.
      const legacy = saved.characters?.mella?.shape;
      if (saved.version === 1 && legacy?.thigh === .88 && legacy.calf === .92) {
        legacy.thigh = legacy.calf = 1;
      }
      state = saved;
    }
  } catch { /* Storage may be disabled or contain an obsolete snapshot. */ }
  let sharedEnvironment=null,shareError=null;
  try {
    const staged=LookCodec.decode(location.hash);
    if (staged) {
      state=staged.character;
      sharedEnvironment=staged.environment;
      // The fragment must not override a later scene restore or character switch.
      history.replaceState(history.state,'',location.pathname+location.search);
    }
  } catch (error) { shareError=error.message; }
  const id = state?.id ?? 'mella';
  const previous = validId(state?.previous) && state.previous !== id ? state.previous : null;
  const shared = state?.shared;
  const appearance = state?.characters?.[id];
  const nativeOutfit = id !== 'mella' && appearance?.nativeOutfit !== false;
  const root = './assets/' + id;
  const sharedRoot = './assets/mella';
  let selector, selectorStatus, navigating = false;

  function syncSelector() {
    selector.disabled = navigating || !REAL_PARTS.ready || REAL_PARTS.loading || posePending() || upperSelector.disabled || lowerSelector.disabled || (typeof WardrobeGallery!=='undefined'&&WardrobeGallery.busy());
  }

  function snapshot(next) {
    positionCamera();
    const face = [...lookPanel.querySelectorAll('[data-face]')].map(input => input.dataset.face);
    const look = Object.fromEntries([...face, 'hair', 'length', 'volume', 'curl', 'color'].map(key => [key, STYLING[key]]));
    const { bra, upperWear, panty, garter, crotchless, skirt, hair, jewelry } = LOOK;
    const native = STYLING.outfit === 'source';
    return {
      version: 2,
      id: next,
      previous: next === id ? previous : id,
      characters: { ...state?.characters, [id]: { shape: { ...SHAPE }, look, nativeOutfit: native } },
      shared: {
        clothing: { bra, upperWear, panty, garter, crotchless, hair, jewelry, skirt: hipInteraction.enabled ? hipInteraction.savedSkirt : skirt },
        clothingIds: { stockings: LookCodec.stockings[fabric.color], skirt: LookCodec.skirts[fabric.skirt] },
        fabric: { ...fabric },
        outfit: native ? shared?.outfit ?? 'portrait' : STYLING.outfit,
        outfitBefore: native ? shared?.outfitBefore ?? null : outfitBefore,
        boots: STYLING.boots,
        stockings: HAPTICS.stockings,
        interaction: {enabled:HAPTICS.enabled,mode:HAPTICS.mode,damping:HAPTICS.damping,speed:HAPTICS.speed,profileKey:HAPTICS.profileKey},
        skirtCut: document.getElementById('skirtCut').value,
        pose: native && shared?.pose ? shared.pose : { id: POSE.id, mirrored: POSE.mirrored },
        view: {
          mode: viewMode, direction: inspection.direction, angle, pitch, zoom: zoomFactor,
          focus: cameraFocus.clone().sub(inspection.focus).divideScalar(overviewHeight).toArray()
        }
      }
    };
  }

  function reload(saved) {
    try {
      sessionStorage.setItem(storageKey, JSON.stringify(saved));
    } catch {
      return false;
    }
    navigating = true;
    if(location.hash.startsWith('#look='))history.replaceState(history.state,'',location.pathname+location.search);
    location.reload();
    return true;
  }

  window.addEventListener('extensions-ready', () => {
    const label = document.createElement('label');
    label.className = 'character-picker';
    label.textContent = '角色模型';
    selector = document.createElement('select');
    selector.id = 'characterSelect';
    selector.setAttribute('aria-describedby', 'characterStatus');
    for (const [value, name] of Object.entries(names)) selector.add(new Option(name, value, false, value === id));
    selectorStatus = document.createElement('p');
    selectorStatus.id = 'characterStatus';
    selectorStatus.setAttribute('role', 'status');
    label.append(selector);
    lookPanel.querySelector('.look-tabs').before(label, selectorStatus);

    const style = document.createElement('style');
    style.textContent = `
      #lookPanel .character-picker{display:flex;align-items:center;justify-content:space-between;gap:12px;flex-shrink:0;font-size:12.5px;margin:0 0 12px}
      #characterSelect{flex:1;min-width:0;min-height:34px;padding:4px 8px;border:1px solid var(--line);border-radius:6px;background:#fafaf4;color:var(--ink)}
      #characterStatus{flex-shrink:0;font-size:12px;margin:0 0 8px}#characterStatus:empty{display:none}
      #lookPanel[data-collapsed=true] :is(.character-picker,#characterStatus){display:none}
      .model-status[role=alert] button{color:inherit;border:1px solid #d1e1db4a;border-radius:5px;padding:3px 6px;margin-left:5px}
    `;
    document.head.appendChild(style);
    selector.addEventListener('change', event => {
      event.stopPropagation();
      const next = selector.value;
      if (next === id) return;
      if (validId(next) && !selector.disabled && reload(snapshot(next))) {
        selectorStatus.textContent = '正在切换角色…';
        syncSelector();
      } else {
        selector.value = id;
        selectorStatus.textContent = '当前无法保存角色切换状态。';
      }
    });
    syncSelector();
  }, { once: true });
  window.addEventListener('pagehide', () => {
    if (selector && !navigating && REAL_PARTS.ready && !REAL_PARTS.loading && !posePending()) {
      try { sessionStorage.setItem(storageKey, JSON.stringify(snapshot(id))); } catch { /* Keep state in this page. */ }
    }
  });

  function modelError(status, error) {
    status.setAttribute('role', 'alert');
    status.style.pointerEvents = 'auto';
    status.textContent = names[id] + ' 加载失败。';
    const retry = document.createElement('button');
    retry.type = 'button';
    retry.textContent = '重试';
    retry.addEventListener('click', () => { navigating = true; location.reload(); });
    status.append(retry);
    if (error.poseRestoreFailure) {
      const standing = document.createElement('button');
      standing.type = 'button'; standing.textContent = '以站姿打开';
      standing.addEventListener('click', () => {
        if (!reload({ ...state, shared: { ...shared, pose: { id: null, mirrored: false } } })) {
          status.firstChild.nodeValue = '角色状态保存失败，请重试。';
        }
      });
      status.append(standing);
    }
    if (previous) {
      const back = document.createElement('button');
      back.type = 'button';
      back.textContent = '返回 ' + names[previous];
      back.addEventListener('click', () => {
        if (!reload({ ...state, id: previous, previous: null })) status.firstChild.nodeValue = '当前无法保存角色切换状态。';
      });
      status.append(back);
    }
    console.error('人物模型加载失败', error);
  }

  function selectValue(control, value) {
    if ([...control.options].some(option => option.value === value)) control.value = value;
    return control.value;
  }

  function setRange(input, value) {
    return Number.isFinite(value) ? clamp(value, Number(input.min), Number(input.max)) : Number(input.value);
  }

  async function restoreAppearance() {
    if (appearance?.shape) {
      for (const input of lookPanel.querySelectorAll('[data-shape]')) {
        const key = input.dataset.shape;
        SHAPE_TWEEN[key] = SHAPE[key] = setRange(input, appearance.shape[key]);
      }
      stepShape(0);
      if (lastBust !== SHAPE.bust) {
        lastBust = SHAPE.bust;
        buildBraMeshes();
        buildJewelryMeshes();
      }
      syncShapeSliders();
    }
    const saved = appearance?.look;
    if (!saved) return;
    for (const input of stylingPane.querySelectorAll('[data-face],[data-hair]')) {
      const key = input.dataset.face ?? input.dataset.hair;
      STYLING[key] = setRange(input, saved[key]);
    }
    STYLING.hair = selectValue(document.getElementById('hairstyle'), saved.hair);
    if (typeof saved.color === 'string' && /^#[\da-f]{6}$/i.test(saved.color)) STYLING.color = saved.color;
    const hairAsset = { straight: 'long01', waves: 'long01', ponytail: 'ponytail01' }[STYLING.hair];
    if (hairAsset && !hairAssets.has(hairAsset)) {
      await loadHairstyles();
      if (!hairAssets.has(hairAsset)) {
        stage.querySelector('.model-status[data-asset="hair"][role="alert"]')?.remove();
        throw new Error('保存的发型加载失败：' + hairAsset);
      }
    } else buildHairstyle();
    syncHairControls();
    syncFaceControls();
    if ([...stylingPane.querySelectorAll('[data-face]')].some(input => STYLING[input.dataset.face] !== 0)) {
      await loadFaceMorphs({ duringPreparation: true });
      if (!REAL_PARTS.faceReady) throw new Error('保存的面部外观加载失败');
    }
  }

  async function restoreClothing() {
    if (!shared) return;
    const clothing = shared.clothing;
    const savedFabric = shared.fabric;
    const upper = document.getElementById('upperWear');
    const lower = document.getElementById('lowerWear');
    const denier = document.getElementById('denier'), elastic = document.getElementById('elastic');
    function applySavedLayers() {
      LOOK.upperWear = selectValue(upper, clothing?.upperWear);
      LOOK.panty = selectValue(lower, clothing?.panty);
      for (const key of ['bra', 'garter', 'crotchless', 'skirt', 'hair', 'jewelry']) {
        if (typeof clothing?.[key] === 'boolean') LOOK[key] = clothing[key];
      }
      if (Number.isInteger(savedFabric?.color) && wardrobe.stockings[savedFabric.color]) fabric.color = savedFabric.color;
      if (Number.isInteger(savedFabric?.skirt) && wardrobe.skirts[savedFabric.skirt]) fabric.skirt = savedFabric.skirt;
      if (shared.clothingIds) {
        const color=LookCodec.stockings.indexOf(shared.clothingIds.stockings),skirt=LookCodec.skirts.indexOf(shared.clothingIds.skirt);
        if (color>=0&&wardrobe.stockings[color]) fabric.color=color;
        if (skirt>=0&&wardrobe.skirts[skirt]) fabric.skirt=skirt;
      }
      if (Number.isFinite(savedFabric?.denier)) fabric.denier = savedFabric.denier === 65 ? 65 : setRange(denier, savedFabric.denier);
      if (Number.isFinite(savedFabric?.elastic)) fabric.elastic = setRange(elastic, savedFabric.elastic);
    }
    applySavedLayers();
    STYLING.outfit = selectValue(document.getElementById('outfitStyle'), nativeOutfit ? 'source' : shared.outfit === 'source' ? 'portrait' : shared.outfit);
    if (typeof shared.boots === 'boolean') STYLING.boots = shared.boots;
    if (typeof shared.stockings === 'boolean') HAPTICS.stockings = shared.stockings;
    if (shared.interaction) {
      for (const [key,controlId] of [['damping','clothDamping'],['speed','clothSpeed']]) {
        const input=document.getElementById(controlId);
        if (input&&Number.isFinite(shared.interaction[key])) { input.value=setRange(input,shared.interaction[key]);input.dispatchEvent(new Event('input')); }
      }
      if (typeof shared.interaction.enabled==='boolean') { HAPTICS.enabled=shared.interaction.enabled;document.getElementById('clothEnabled').checked=HAPTICS.enabled; }
      const tool=document.getElementById('clothTool');
      selectValue(tool,shared.interaction.mode);tool.dispatchEvent(new Event('change'));
      const profile=document.getElementById('clothProfile');
      if (profile) { selectValue(profile,shared.interaction.profileKey);profile.dispatchEvent(new Event('change')); }
    }
    document.getElementById('portraitBoots').checked = STYLING.boots;
    document.getElementById('clothStockings').checked = HAPTICS.stockings;
    const skirtCut = document.getElementById('skirtCut');
    selectValue(skirtCut, shared.skirtCut);
    skirtCut.dispatchEvent(new Event('change'));
    applyOutfit();
    if (outfitBefore) {
      const before = shared.outfitBefore;
      if (before) {
        if (typeof before.skirt === 'boolean') outfitBefore.skirt = before.skirt;
        if (typeof before.bra === 'boolean') outfitBefore.bra = before.bra;
        if ([...lower.options].some(option => option.value === before.panty)) outfitBefore.panty = before.panty;
        if (Number.isInteger(before.color) && wardrobe.stockings[before.color]) outfitBefore.color = before.color;
        if (Number.isFinite(before.denier)) outfitBefore.denier = before.denier===65?65:setRange(denier, before.denier);
      }
      applySavedLayers();
      applyLook();
    }
    REAL_PARTS.stockingFeet.visible &&= HAPTICS.stockings;
    const savedLower=outfitBefore&&garmentKey({id:lower.id,value:outfitBefore.panty});
    const required=new Set([garmentKey(upper),garmentKey(lower),savedLower].filter(Boolean));
    for(const key of required)await ensureWardrobe(key);
    applyLook();
    denier.value = fabric.denier;
    elastic.value = fabric.elastic;
    syncFabric();
  }

  async function restorePose() {
    if (!shared?.pose || STYLING.outfit === 'source') return;
    const mirrored = shared.pose.mirrored === true;
    if (typeof shared.pose.id === 'string') {
      try {
        await applyPose(shared.pose.id, { mirrored, frame: false });
        if(POSE.id!==shared.pose.id||poseEnabled.value!==1)throw new Error('保存的姿势尚未完成，请重试恢复。');
      }
      catch (error) { error.poseRestoreFailure = true; throw error; }
    }
    else {
      POSE.mirrored = mirrored;
      document.getElementById('poseMirror').setAttribute('aria-pressed', String(mirrored));
    }
  }

  function restoreCamera() {
    const saved = shared?.view;
    if (typeof saved?.mode !== 'string' || !Object.hasOwn(VIEWS, saved.mode)) return;
    inspection.direction = Object.hasOwn(inspectionAngles, saved.direction) ? saved.direction : 'front';
    angle = goalAngle = Number.isFinite(saved.angle) ? saved.angle : 0;
    pitch = goalPitch = Number.isFinite(saved.pitch) ? clamp(saved.pitch, -1.5, 1.5) : 0;
    applyView(saved.mode);
    for (const button of directions.children) button.setAttribute('aria-pressed', String(button.dataset.direction === inspection.direction));
    zoomSlider.value = zoomFactor = Number.isFinite(saved.zoom) ? clamp(saved.zoom, .1, 8) : 1;
    const zoomText = zoomFactor.toFixed(2) + '×';
    document.getElementById('zoomValue').textContent = zoomText;
    zoomSlider.setAttribute('aria-valuetext', zoomText);
    if (Array.isArray(saved.focus) && saved.focus.length === 3 && saved.focus.every(Number.isFinite)) {
      cameraFocus.copy(inspection.focus).addScaledVector(new THREE.Vector3(...saved.focus), overviewHeight);
    }
    positionCamera();
  }

  return {
    id, root, sharedRoot, appearance, nativeOutfit, sourceModel: id !== 'mella', deferReveal: id !== 'mella' || !!state, syncSelector,
    modelError, restoreAppearance, restoreClothing, restorePose, restoreCamera,
    captureState:()=>snapshot(id), stageState:reload, sharedEnvironment, shareError, hasSavedView:!!shared?.view
  };
})();
window.Character=CHARACTER;

const fitSectionsFile = 'fit-sections.json?v=evaluated-legs-20261130';
async function readCheckedBinary(url,bytes,sha256,onProgress){
  const response=await fetch(url);if(!response.ok)throw new Error('资源读取失败：'+url+' ('+response.status+')');
  const data=new Uint8Array(bytes),reader=response.body.getReader();let offset=0;
  while(true){const {value,done}=await reader.read();if(done)break;
    if(offset+value.length>bytes){await reader.cancel();throw new Error('资源长度不匹配：'+url);}
    data.set(value,offset);offset+=value.length;onProgress?.(offset);
  }
  if(offset!==bytes)throw new Error('资源长度不匹配：'+url);
  const digest=await crypto.subtle.digest('SHA-256',data);
  if(Array.from(new Uint8Array(digest),v=>v.toString(16).padStart(2,'0')).join('')!==sha256)throw new Error('资源版本不匹配：'+url);
  return data.buffer;
}
const portraitQuality = matchMedia('(max-width: 700px)').matches ? 'mobile' : 'desktop';

// Start once, before WebGL. The actor manifest is the single source of texture URLs.
const portraitLoad={progress:0,onProgress:null,request:null};
async function loadPortrait(){
  const read=async filename=>{const r=await fetch(CHARACTER.root+'/'+filename);if(!r.ok)throw new Error('人物资源读取失败：'+filename+' ('+r.status+')');return r.json();};
  const [data,sourceLook,shapeRegions]=await Promise.all([read('portrait-stream.json'),read('default-look.json'),read('shape-regions.json')]);
  if(shapeRegions.version!==1||shapeRegions.baseSha256!==data.baseSha256)throw new Error('形体分区与人物资源版本不匹配');
  const prefix=portraitQuality==='mobile'?'mobile-':'';
  const requests=[];
  for(const m of data.materials){
    for(const channel of ['color','normal']){
      if(!m[channel+'Map'])continue;
      const key=m.name+'-'+channel;
      const compact=CHARACTER.id==='mella'&&['eye-color','iris-color','teeth-color','eyelash-color'].includes(key);
      requests.push([key,compact?'studio-'+key+'.webp':prefix+m[channel+'Map']]);
    }
  }
  for(const [role,source] of Object.entries(sourceLook.materials)){
    if(source.alphaMap&&role!=='eyebrow'&&source.alphaMap!==source.colorMap)requests.push([role+'-alpha',source.alphaMap]);
  }
  requests.push(['skin-roughness','studio-'+prefix+'skin-roughness.webp',CHARACTER.sharedRoot]);
  for(const [key,filename] of [['hair-color','hair-color.png'],['scalp-color','hair-color.png'],['bodice-color','embroidery-color.png'],['bodice-normal','embroidery-normal.png'],['sheer-color','embroidery-color.png']]){
    if(!requests.some(([name])=>name===key))requests.push([key,filename,CHARACTER.sharedRoot]);
  }
  const byAddress=new Map();
  for(const [key,filename,root=CHARACTER.root] of requests){
    const address=new URL(root+'/'+filename,document.baseURI).href;
    if(!byAddress.has(address))byAddress.set(address,[]);
    byAddress.get(address).push(key);
  }
  let baseBytes=0,regionBytes=0;
  function progress(){
    portraitLoad.progress=(baseBytes+regionBytes)/(data.baseBytes+shapeRegions.bytes);
    portraitLoad.onProgress?.(portraitLoad.progress);
  }
  const [binary,regions,sections,...maps]=await Promise.allSettled([
    readCheckedBinary(CHARACTER.root+'/'+data.baseFile,data.baseBytes,data.baseSha256,n=>{baseBytes=n;progress();}),
    readCheckedBinary(CHARACTER.root+'/'+shapeRegions.file,shapeRegions.bytes,shapeRegions.sha256,n=>{regionBytes=n;progress();}),
    read(fitSectionsFile),
    ...Array.from(byAddress,async([url,keys])=>{
      const response=await fetch(url);
      if(!response.ok)throw new Error('贴图读取失败：'+url+' ('+response.status+')');
      const image=await createImageBitmap(await response.blob(),{premultiplyAlpha:'none',colorSpaceConversion:'none'});
      return {keys,image};
    })
  ]);
  const failure=[binary,regions,sections,...maps].find(r=>r.status==='rejected');
  if(failure){
    for(const r of maps)if(r.status==='fulfilled')r.value.image.close();
    throw failure.reason;
  }
  return {data,sourceLook,shapeRegions,binary:binary.value,regions:regions.value,sections:sections.value,maps:maps.map(r=>r.value)};
}
// Keep early failures for the existing retry UI, even when scripts are still downloading.
portraitLoad.request=loadPortrait().catch(error=>({error}));
