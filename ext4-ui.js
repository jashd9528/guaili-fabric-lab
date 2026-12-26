'use strict';
/* ============================================================================
   Filament 扩展 · 第四层：界面、视角、装配
   ========================================================================== */
const LOOK = {
  bra: false,
  upperWear: 'outfit',
  garter: false,
  panty: 'original',     // original | open | thong | none
  crotchless: false,
  skirt: true,
  gender: 'none',
  jewelry: false,
  hair: false
};
// ---------- 样式 ----------
{
  const style = document.createElement('style');
  style.textContent = `
#lookOpener{display:inline-flex;align-items:center;gap:7px}
#lookOpener svg{width:17px}
#lookOpener[aria-expanded=true]{background:#eff0e5;color:#304039}
#lookPanel{position:fixed;inset:auto auto max(96px,env(safe-area-inset-bottom)) 50%;transform:translateX(-50%);
 width:min(392px,calc(100% - 24px));max-height:min(74dvh,640px);padding:20px 20px 16px;overflow:hidden}
#lookPanel[open]{display:flex;flex-direction:column}
#lookPanel .look-title{display:flex;flex-direction:column;gap:2px;margin:0 0 12px;padding-right:68px;flex-shrink:0}
#lookPanel .look-tabs{flex-shrink:0}
#lookPanel .look-pane{min-height:0;overflow-y:auto;overscroll-behavior:contain;padding:0 4px 4px;scrollbar-width:thin}
#lookPanel[data-collapsed=true] :is(.look-tabs,.look-pane,.look-title small){display:none}
#lookPanel[data-collapsed=true] .look-title{margin-bottom:0}
#lookPanel .look-actions{position:absolute;right:10px;top:10px;display:flex;gap:4px}
#lookPanel .look-actions .x{position:static;width:32px;height:32px}
#lookCollapse{width:32px;height:32px;border-radius:8px;color:var(--ink);font-size:20px}
#lookPanel .look-title h1{font-size:19px;margin:0}
#lookPanel .look-title small{font-size:11px;color:var(--muted);letter-spacing:.12em}
.look-tabs{display:flex;gap:2px;background:#e1e4da;border-radius:9px;padding:3px;margin:0 0 14px}
.look-tabs button{flex:1;min-height:30px;border-radius:6px;color:var(--muted);font-size:12.5px}
.look-tabs [aria-selected=true]{color:var(--ink);background:#fafaf4;box-shadow:0 1px 3px #26382f20;font-weight:600}
.look-pane{display:none}.look-pane.on{display:block}
.look-row{display:flex;justify-content:space-between;align-items:baseline;font-size:12.5px;margin:9px 0 3px}
.look-row output{font-variant-numeric:tabular-nums;color:var(--muted);font-size:12px}
.look-range{width:100%;height:22px;accent-color:#476552;cursor:pointer;margin:0 0 6px}
.look-seg{display:flex;gap:4px;flex-wrap:wrap;margin:4px 0 12px}
.look-seg button{border:1px solid var(--line);border-radius:6px;padding:6px 10px;font-size:12.5px;color:var(--muted);background:#fafaf4}
.look-seg button[aria-pressed=true]{border-color:#496953;color:#26382f;background:#eef1e4;font-weight:600}
.look-check{display:flex;align-items:center;gap:7px;min-height:30px;font-size:12.5px;margin:1px 0}
.look-check input{accent-color:#476552;width:15px;height:15px}
.look-hint{font-size:11.5px;color:var(--muted);line-height:1.6;margin:10px 0 0;border-top:1px solid var(--line);padding-top:9px}
.look-group{border-top:1px solid var(--line);margin:12px 0 0;padding-top:10px}
.look-group h2{font-size:12px;margin:0 0 4px;color:#405e4b;letter-spacing:.08em;font-weight:600}
.views{display:flex;gap:3px;background:var(--glass);border:1px solid #d1e1db4a;backdrop-filter:blur(12px);border-radius:20px;padding:3px;pointer-events:auto}
.views button{border:0;border-radius:16px;color:#e8ecdf;font-size:12px;padding:5px 11px;background:transparent;white-space:nowrap}
.views button[aria-pressed=true]{background:#eff0e5;color:#2c4039;font-weight:600}
@media(max-width:700px){.views button{padding:4px 8px;font-size:11px}#lookOpener span{display:none}}
.model-status{position:absolute;top:90px;left:50%;transform:translateX(-50%);padding:8px 14px;border-radius:14px;background:var(--glass);font-size:12px;pointer-events:none}
@media(max-width:700px){.views{position:fixed;left:50%;top:72px;transform:translateX(-50%)}.views button{min-height:32px;padding:5px 13px}}
`;
  document.head.appendChild(style);
}
// ---------- 顶部视角切换 ----------
const viewBar = document.createElement('div');
viewBar.className = 'views';
viewBar.setAttribute('role', 'group');
viewBar.setAttribute('aria-label', '观察范围');
viewBar.innerHTML = '<button data-view="lower" aria-pressed="false">下半身</button><button data-view="upper" aria-pressed="false">上半身</button><button data-view="full" aria-pressed="true">全身</button><button data-view="head" aria-pressed="false">头部</button>';
const topbar = stage.querySelector('.topbar');
topbar.insertBefore(viewBar, topbar.querySelector('nav'));
// ---------- dock 按钮 ----------
const lookOpener = document.createElement('button');
lookOpener.id = 'lookOpener';
lookOpener.type = 'button';
lookOpener.className = 'action';
lookOpener.setAttribute('aria-haspopup', 'dialog');
lookOpener.setAttribute('aria-expanded', 'false');
lookOpener.setAttribute('aria-controls', 'lookPanel');
lookOpener.title = '身材 · 内衣 · 情趣';
lookOpener.innerHTML = '<svg viewBox="0 0 24 24"><path d="M12 3.2a3.1 3.1 0 0 1 3.1 3.1M9 21v-3.4M15 21v-3.4M7.2 9.4c0-2.4 2.1-4.1 4.8-4.1s4.8 1.7 4.8 4.1c0 2.7-2.1 3.4-2.1 5.4v1.6H9.3v-1.6c0-2-2.1-2.7-2.1-5.4Z"/></svg><span>角色</span>';
const dockEl = stage.querySelector('.dock');
dockEl.insertBefore(lookOpener, dockEl.querySelector('.tools'));
// ---------- 面板 ----------
const lookPanel = document.createElement('dialog');
lookPanel.id = 'lookPanel';
lookPanel.innerHTML = `
<div class="look-title"><h1>角色与情趣</h1><small>BODY · LINGERIE</small></div>
<div class="look-tabs" role="tablist">
 <button data-tab="body" role="tab" aria-selected="true">身材</button>
 <button data-tab="wear" role="tab" aria-selected="false">内衣</button>
 <button data-tab="kink" role="tab" aria-selected="false">情趣</button>
</div>
<div class="look-pane on" data-pane="body">
 <div class="look-seg"><button type="button" id="previewBody">全身查看</button><button type="button" id="resetBody">恢复默认身材</button></div>
 <div class="look-row"><span>腰围</span><output data-out="waist">1.00×</output></div>
 <input class="look-range" type="range" data-shape="waist" min="0.84" max="1.24" step="0.005" value="1">
 <div class="look-row"><span>臀围</span><output data-out="hip">1.00×</output></div>
 <input class="look-range" type="range" data-shape="hip" min="0.86" max="1.32" step="0.005" value="1">
 <div class="look-row"><span>大腿围</span><output data-out="thigh">1.00×</output></div>
 <input class="look-range" type="range" data-shape="thigh" min="0.65" max="1.30" step="0.005" value="1">
 <div class="look-row"><span>小腿围</span><output data-out="calf">1.00×</output></div>
 <input class="look-range" type="range" data-shape="calf" min="0.72" max="1.24" step="0.005" value="1">
 <div class="look-row"><span>小腹</span><output data-out="belly">0.00</output></div>
 <input class="look-range" type="range" data-shape="belly" min="0" max="1.3" step="0.01" value="0">
 <div class="look-row"><span>身高</span><output data-out="height">1.00×</output></div>
 <input class="look-range" type="range" data-shape="height" min="0.94" max="1.09" step="0.005" value="1">
 <div class="look-row"><span>胸围 / 罩杯</span><output data-out="bust">1.00×</output></div>
 <input class="look-range" type="range" data-shape="bust" min="0.62" max="1.62" step="0.01" value="1">
 <div class="look-row"><span>垂坠</span><output data-out="sag">0.35</output></div>
 <input class="look-range" type="range" data-shape="sag" min="0" max="1" step="0.01" value="0.35">
 <div class="look-row"><span>肩宽</span><output data-out="shoulder">1.00×</output></div>
 <input class="look-range" type="range" data-shape="shoulder" min="0.92" max="1.14" step="0.005" value="1">
 <p class="look-hint">形体改动只作用于渲染层，丝袜的针织张力、裙摆模拟与捏拉手感保持连续。</p>
</div>
<div class="look-pane" data-pane="wear">
 <div class="look-group"><h2>上身</h2>
  <label class="look-row" for="upperWear">上身款式</label>
  <select id="upperWear" disabled>
   <option value="outfit">跟随套装</option><option value="lace-top">贴体蕾丝上衣</option>
   <option value="lace">蕾丝胸罩</option><option value="bandeau">柔软布料抹胸</option>
   <option value="cartoon">卡通胸罩 · 小熊</option><option value="champagne">米杏花卉 · 有衬钢圈</option>
  </select>
  <div class="look-seg"><button type="button" id="upperBounce" disabled>试试布料回弹</button><button type="button" id="applyLaceSet" disabled>穿上米杏蕾丝套装</button></div>
  <p class="look-hint">选择胸罩或抹胸后，在衣料上轻按、拖动，松手查看弹性回弹。触觉开关开启且设备支持时会轻震动。</p>
 </div>
 <div class="look-group"><h2>下身</h2>
  <label class="look-row" for="lowerWear">内裤款式</label>
  <select id="lowerWear" disabled>
   <option value="original">经典三角 · 原版</option><option value="bikini">细边三角 · 奶白</option>
   <option value="highwaist">高腰 · 豆沙粉</option><option value="shorts">平角 · 深蓝</option>
   <option value="lace">花卉蕾丝 · 黑色</option><option value="cartoon">卡通 · 小熊</option><option value="champagne">米杏花卉 · 有衬低腰</option>
   <option value="thong">丁字</option><option value="open">开裆</option><option value="none">不穿</option>
  </select>
  <label class="look-check"><input id="hipInteraction" type="checkbox" disabled>背面试穿 · 臀部回弹</label>
  <div class="look-seg"><button id="hipBounce" type="button" disabled>试试回弹</button></div>
  <p class="look-hint">背面试穿会收起短裙。按住后侧局部可按压、拖动，松手回弹；关闭后恢复短裙。背景或右键拖动旋转，双指缩放。</p>
  <label class="look-check"><input type="checkbox" data-toggle="crotchless">开裆连裤袜（档部开口）</label>
  <label class="look-check"><input type="checkbox" data-toggle="garter">吊带袜带（腰带 + 大腿环 + 夹扣）</label>
  <label class="look-check"><input type="checkbox" data-toggle="skirt" checked>显示短裙</label>
 </div>
 <p class="look-hint">脱下短裙与内裤后，吊带袜带与开裆连裤袜同时可见；左侧滑杆可继续调形体。</p>
</div>
<div class="look-pane" data-pane="kink">
 <label class="look-check"><input type="checkbox" data-toggle="hair">阴毛</label>
 <label class="look-check"><input type="checkbox" data-toggle="jewelry">乳环 · 阴蒂环</label>
</div>
<form method="dialog" class="look-actions"><button id="lookCollapse" type="button" aria-expanded="true" aria-label="收起面板">−</button><button class="x" aria-label="关闭"><svg viewBox="0 0 24 24"><path d="m6 6 12 12M18 6 6 18"/></svg></button></form>`;
stage.appendChild(lookPanel);
// ---------- 面板开关 ----------
const lookCollapse = document.getElementById('lookCollapse');
function setLookCollapsed(collapsed) {
  lookPanel.dataset.collapsed = String(collapsed);
  lookCollapse.setAttribute('aria-expanded', String(!collapsed));
  lookCollapse.setAttribute('aria-label', collapsed ? '展开面板' : '收起面板');
  lookCollapse.textContent = collapsed ? '+' : '−';
}
lookCollapse.addEventListener('click', () => setLookCollapsed(lookPanel.dataset.collapsed !== 'true'));
let lookPanelInset = 104, lookPanelRightInset = 0;
const lookPanelObserver = new ResizeObserver(() => {
  const width=stage.clientWidth,frame=stage.getBoundingClientRect(),panel=lookPanel.getBoundingClientRect();
  const landscape=width>=540 && frame.height<=520;
  lookPanelInset = landscape ? 72 : width<=700 ? Math.max(148,lookPanel.open ? frame.bottom-panel.top+16 : 0) : 104;
  lookPanelRightInset = lookPanel.open && (landscape || width>700 && width<=1100) ? frame.right-panel.left+16 : 0;
});
lookPanelObserver.observe(lookPanel);
lookPanelObserver.observe(stage);
function setLookPanel(open, restoreFocus = false) {
  if (open) {
    if (materials.open) materials.close();
    setZoomPanel(false);
    setLookCollapsed(false);
    lookPanel.show();
    lookPanel.querySelector('[role="tab"][aria-selected="true"]').focus({ preventScroll: true });
  } else lookPanel.close();
  lookOpener.setAttribute('aria-expanded', String(open));
  if (!open && restoreFocus) lookOpener.focus({ preventScroll: true });
}
lookOpener.addEventListener('click', () => setLookPanel(!lookPanel.open, lookPanel.open));
lookPanel.addEventListener('close', () => lookOpener.setAttribute('aria-expanded', String(lookPanel.open)));
lookPanel.querySelector('form[method="dialog"]').addEventListener('submit', event => {
  event.preventDefault(); setLookPanel(false, true);
});
onTap(materialsButton, () => { if (materials.open) setLookPanel(false); });
document.getElementById('help').addEventListener('click', () => setLookPanel(false));
const baseSetZoomPanel = setZoomPanel, baseSetImmersive = setImmersive;
setZoomPanel = function (open) {
  if (open) setLookPanel(false);
  baseSetZoomPanel(open);
};
setImmersive = function (enabled) {
  if (enabled) setLookPanel(false);
  baseSetImmersive(enabled);
};
// ---------- tab ----------
function selectLookTab(tab) {
  tab.scrollIntoView({block:'nearest',inline:'nearest'});
  for (const button of lookPanel.querySelectorAll('.look-tabs button')) {
    const selected = button === tab;
    button.setAttribute('aria-selected', String(selected)); button.tabIndex = selected ? 0 : -1;
  }
  for (const pane of lookPanel.querySelectorAll('.look-pane')) pane.classList.toggle('on', pane.dataset.pane === tab.dataset.tab);
}
for (const btn of lookPanel.querySelectorAll('.look-tabs button')) {
  btn.addEventListener('click', () => selectLookTab(btn));
}
// ---------- 形体滑杆 ----------
function syncShapeSliders() {
  for (const input of lookPanel.querySelectorAll('[data-shape]')) {
    const key = input.dataset.shape;
    input.value = SHAPE[key];
    const out = lookPanel.querySelector('[data-out="' + key + '"]');
    if (out) out.textContent = (key === 'belly' || key === 'sag') ? SHAPE[key].toFixed(2) : SHAPE[key].toFixed(2) + '×';
  }
}
for (const input of lookPanel.querySelectorAll('[data-shape]')) {
  input.setAttribute('aria-label', input.previousElementSibling.querySelector('span').textContent);
  input.addEventListener('input', () => {
    const key = input.dataset.shape;
    queueShape(key, Number(input.value));
    const out = lookPanel.querySelector('[data-out="' + key + '"]');
    if (out) out.textContent = (key === 'belly' || key === 'sag') ? SHAPE[key].toFixed(2) : SHAPE[key].toFixed(2) + '×';
  });
}
document.getElementById('previewBody').addEventListener('click', () => applyView('full'));
document.getElementById('resetBody').addEventListener('click', () => {
  for (const [key, value] of Object.entries(SHAPE_BASE)) queueShape(key, value);
  syncShapeSliders();
});
// ---------- 分段 / 开关 ----------
function syncSegments() {
  document.getElementById('lowerWear').value = LOOK.panty;
  document.getElementById('upperWear').value = LOOK.bra && LOOK.upperWear === 'outfit' ? 'lace-top' : LOOK.upperWear;
  for (const seg of lookPanel.querySelectorAll('[data-seg]')) {
    const value = LOOK[seg.dataset.seg];
    for (const b of seg.querySelectorAll('button')) b.setAttribute('aria-pressed', String(b.dataset.value === value));
  }
  for (const input of lookPanel.querySelectorAll('[data-toggle]')) {
    const key = input.dataset.toggle;
    input.checked = !!LOOK[key];
  }
}
for (const seg of lookPanel.querySelectorAll('[data-seg]')) {
  seg.addEventListener('click', e => {
    const btn = e.target.closest('button[data-value]');
    if (!btn) return;
    LOOK[seg.dataset.seg] = btn.dataset.value;
    applyLook();
  });
}
for (const input of lookPanel.querySelectorAll('[data-toggle]')) {
  input.addEventListener('change', () => {
    LOOK[input.dataset.toggle] = input.checked;
    if (input.dataset.toggle === 'skirt' && STYLING.outfit === 'source') {
      STYLING.outfit = 'portrait';
      document.getElementById('outfitStyle').value = STYLING.outfit;
      applyOutfit();
    }
    applyLook();
  });
}
// ---------- 装配 ----------
const skirtSet = [skirt, skirtPile, hemFacing, waistband];
let vulvaDepth = 0.16;
function applyLook() {
  const fitted = typeof REAL_PARTS !== 'undefined' && REAL_PARTS.ready;
  const covered = typeof STYLING !== 'undefined' && ['full-lace', 'bunny', 'source'].includes(STYLING.outfit);
  braGroup.visible = LOOK.bra && !fitted;
  if (fitted) { styleUniforms.laceTop.value = LOOK.bra ? 1 : 0; syncPortraitOutfit(); }
  garterGroup.visible = LOOK.garter;
  pantyPieces.open.visible = LOOK.panty === 'open';
  pantyPieces.thong.visible = LOOK.panty === 'thong';
  modalBriefs.visible = LOOK.panty === 'original';
  if (typeof syncLowerWear === 'function') syncLowerWear();
  if (fitted && STYLING.outfit === 'source') {
    garterGroup.visible = pantyPieces.open.visible = pantyPieces.thong.visible = modalBriefs.visible = false;
  }
  const crotch = LOOK.crotchless && !covered ? 1 : 0;
  for (const leg of legs) if (leg.cloth.material.uniforms.crotchOpen) leg.cloth.material.uniforms.crotchOpen.value = crotch;
  for (const m of skirtSet) m.visible = LOOK.skirt && !(typeof STYLING !== 'undefined' && STYLING.outfit === 'source');
  const targetDepth = LOOK.crotchless ? 1 : 0.16;
  if (vulvaDepth !== targetDepth) { buildVulva(targetDepth); vulvaDepth = targetDepth; }
  const anatomyCovered=covered||LOOK.panty!=='none'||typeof POSE!=='undefined'&&!!POSE.id;
  if (vulvaMesh) vulvaMesh.visible = LOOK.gender === 'female' && !anatomyCovered;
  maleGroup.visible = LOOK.gender === 'male' && !anatomyCovered;
  pubicHair.visible = LOOK.hair && !anatomyCovered;
  jewelGroup.visible = LOOK.jewelry && LOOK.gender === 'female' && !covered && !fitted;
  syncSegments();
}
// 男性器官也需要阴毛/耻骨区
applyLook();
syncShapeSliders();
// ---------- 视角 ----------
const VIEWS = {
  lower: { top: null, height: null },
  upper: { top: 7.75, bottom: 3.65, width: 3.3 },
  full: { top: 7.75, bottom: -.42, width: 3.6 },
  head: { top: 7.45, bottom: 5.80, width: 2.2 }
};
function viewFrame(mode) {
  const v = VIEWS[mode], w = stage.clientWidth, h = Math.max(1, stage.clientHeight);
  const height = SHAPE_TWEEN.height;
  const topInset = w <= 700 ? 118 : 82, bottomInset = lookPanelInset;
  const usable = Math.max(1, h - topInset - bottomInset) / h;
  const span = Math.max((v.top - v.bottom) * height / usable, v.width / (w / h));
  return { height: span, top: (v.top + v.bottom) * .5 * height + span * .5 + (topInset - bottomInset) * span / (2 * h) };
}
let frameTop = torsoFrameTop;
let viewMode = 'full';
const baseConstrain = constrainFocus, basePosition = positionCamera;
constrainFocus = function () {
  const restY = frameTop - overviewHeight * 0.5;
  if (zoomFactor === 1) { cameraFocus.set(0, restY, 0); return; }
  const travel = (overviewHeight - camHeight) * 0.5;
  cameraFocus.y = clamp(cameraFocus.y,
    Math.max(0.16 + camHeight * 0.5, restY - travel * 1.35),
    Math.min(frameTop - camHeight * 0.5, restY + travel * 1.35));
  const lateral = Math.hypot(cameraFocus.x, cameraFocus.z);
  const limit = viewMode === 'lower' ? 1.36 : 1.9;
  if (lateral > limit) { cameraFocus.x *= limit / lateral; cameraFocus.z *= limit / lateral; }
};
positionCamera = function () {
  const along = cameraFocus.x * Math.sin(angle) + cameraFocus.z * Math.cos(angle), s = Math.sin(pitch);
  const crownTop = viewMode === 'lower' ? torsoMeshTop : frameTop + 0.02;
  const top = crownTop - (camHeight * 0.5 + 0.60 * Math.abs(s) - along * s) / Math.cos(pitch);
  if (viewMode === 'lower') cameraFocus.y = Math.min(cameraFocus.y, frameTop - camHeight * 0.5, top);
  camera.position.set(Math.sin(angle) * 7 * Math.cos(pitch), 7 * Math.sin(pitch), Math.cos(angle) * 7 * Math.cos(pitch)).add(cameraFocus);
  camera.lookAt(cameraFocus); camera.updateMatrixWorld();
  const rightIsNear = 0.78 * Math.sin(angle) + 0.10 * Math.cos(angle) > 0;
  legs[0].cloth.renderOrder = rightIsNear ? 1 : 2;
  legs[1].cloth.renderOrder = rightIsNear ? 2 : 1;
  if (!interacted) {
    const p = body.localToWorld(new THREE.Vector3(0, 2.2, 0.42)).project(camera);
    const el = document.getElementById('grabHint');
    if (el) {
      el.style.display = viewMode === 'lower' ? '' : 'none';
      if (viewMode === 'lower') {
        el.style.left = ((p.x + 1) * stage.clientWidth / 2) + 'px';
        el.style.top = ((1 - p.y) * stage.clientHeight / 2) + 'px';
      }
    }
  }
};
function applyView(mode) {
  viewMode = mode;
  for (const b of viewBar.querySelectorAll('button')) b.setAttribute('aria-pressed', String(b.dataset.view === mode));
  if (mode === 'lower') {
    frameTop = torsoFrameTop;
    overviewHeight = clamp(2.28 / (stage.clientWidth / Math.max(1, stage.clientHeight)), 3.96, torsoFrameTop - 0.16);
    zoomFactor = 1;
  } else {
    const frame = viewFrame(mode);
    frameTop = frame.top;
    overviewHeight = frame.height;
    zoomFactor = 1;
    const hint = document.getElementById('grabHint');
    if (hint) hint.style.display = 'none';
  }
  updateLens();
}
for (const [i, b] of [...viewBar.querySelectorAll('button')].entries()) {
  b.addEventListener('click', () => applyView(b.dataset.view));
  b.setAttribute('aria-keyshortcuts', 'Shift+' + (i + 1));
  b.title = b.textContent + '（Shift + ' + (i + 1) + '）';
}
// ---------- 主循环 ----------
let lastBust = SHAPE.bust;
function lookLoop(dt) {
  stepShape(dt);
  if (typeof updateSkirtHull === 'function') updateSkirtHull();
  if (typeof stepUpperWear === 'function') stepUpperWear(dt);
  if (typeof stepHipInteraction === 'function') stepHipInteraction(dt);
  if (typeof stepHaptics === 'function') stepHaptics(dt);
  // 胸围变化时重建罩杯与乳环，使其贴合新的乳量
  if (Math.abs(SHAPE.bust - lastBust) > 0.015) { lastBust = SHAPE.bust; buildBraMeshes(); buildJewelryMeshes(); applyLook(); }
  if (viewMode !== 'lower') {
    const frame = viewFrame(viewMode);
    if (Math.abs(overviewHeight - frame.height) > 1e-3 || Math.abs(frameTop - frame.top) > 1e-3) {
      frameTop = frame.top;
      overviewHeight = frame.height;
      updateLens();
    }
  }
}
// ---------- 键盘 ----------
window.addEventListener('keydown', e => {
  if (e.key === 'Escape' && lookPanel.open && !guide.open) {
    e.preventDefault(); setLookPanel(false, true); return;
  }
  if (e.defaultPrevented || e.isComposing || e.repeat || e.ctrlKey || e.metaKey || e.altKey || guide.open ||
      e.target.closest('input,textarea,select,[contenteditable=true]')) return;
  const mode = { Digit1: 'lower', Digit2: 'upper', Digit3: 'full', Digit4: 'head' }[e.code];
  if (e.shiftKey && mode) { e.preventDefault(); applyView(mode); return; }
  if (e.shiftKey) return;
  if (e.key.toLowerCase() === 'b') { LOOK.upperWear = 'outfit'; LOOK.bra = !LOOK.bra; applyLook(); }
});
