'use strict';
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
  const id = state?.id ?? 'mella';
  const previous = validId(state?.previous) && state.previous !== id ? state.previous : null;
  const shared = state?.shared;
  const appearance = state?.characters?.[id];
  const nativeOutfit = id !== 'mella' && appearance?.nativeOutfit !== false;
  const root = './assets/' + id;
  const sharedRoot = './assets/mella';
  let selector, selectorStatus, navigating = false;

  function syncSelector() {
    selector.disabled = navigating || !REAL_PARTS.ready || REAL_PARTS.loading || posePending() || upperSelector.disabled || lowerSelector.disabled;
  }

  function snapshot(next) {
    positionCamera();
    const face = [...lookPanel.querySelectorAll('[data-face]')].map(input => input.dataset.face);
    const look = Object.fromEntries([...face, 'hair', 'length', 'volume', 'curl', 'color'].map(key => [key, STYLING[key]]));
    const { bra, upperWear, panty, garter, crotchless, skirt } = LOOK;
    const native = STYLING.outfit === 'source';
    return {
      version: 2,
      id: next,
      previous: next === id ? previous : id,
      characters: { ...state?.characters, [id]: { shape: { ...SHAPE }, look, nativeOutfit: native } },
      shared: {
        clothing: { bra, upperWear, panty, garter, crotchless, skirt: hipInteraction.enabled ? hipInteraction.savedSkirt : skirt },
        fabric: { ...fabric },
        outfit: native ? shared?.outfit ?? 'portrait' : STYLING.outfit,
        outfitBefore: native ? shared?.outfitBefore ?? null : outfitBefore,
        boots: STYLING.boots,
        stockings: HAPTICS.stockings,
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
    if (!navigating && REAL_PARTS.ready && !REAL_PARTS.loading && !posePending()) {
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
      for (const key of ['bra', 'garter', 'crotchless', 'skirt']) {
        if (typeof clothing?.[key] === 'boolean') LOOK[key] = clothing[key];
      }
      if (Number.isInteger(savedFabric?.color) && wardrobe.stockings[savedFabric.color]) fabric.color = savedFabric.color;
      if (Number.isInteger(savedFabric?.skirt) && wardrobe.skirts[savedFabric.skirt]) fabric.skirt = savedFabric.skirt;
      if (Number.isFinite(savedFabric?.denier)) fabric.denier = savedFabric.denier === 65 ? 65 : setRange(denier, savedFabric.denier);
      if (Number.isFinite(savedFabric?.elastic)) fabric.elastic = setRange(elastic, savedFabric.elastic);
    }
    applySavedLayers();
    STYLING.outfit = selectValue(document.getElementById('outfitStyle'), nativeOutfit ? 'source' : shared.outfit === 'source' ? 'portrait' : shared.outfit);
    if (typeof shared.boots === 'boolean') STYLING.boots = shared.boots;
    if (typeof shared.stockings === 'boolean') HAPTICS.stockings = shared.stockings;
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
        if (Number.isFinite(before.denier)) outfitBefore.denier = setRange(denier, before.denier);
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
      try { await applyPose(shared.pose.id, { mirrored, frame: false }); }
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
    modelError, restoreAppearance, restoreClothing, restorePose, restoreCamera
  };
})();
