'use strict';
/* ============================================================================
   Filament 扩展 · 第四层：界面、视角、装配
   ========================================================================== */
const LOOK = {
  bra: false,
  garter: false,
  panty: 'original',     // original | open | thong | none
  crotchless: false,
  skirt: true,
  gender: 'female',      // female | male | none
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
 width:min(392px,calc(100% - 24px));max-height:min(74dvh,640px);padding:20px 20px 16px;overflow:auto}
#lookPanel .look-title{display:flex;align-items:baseline;gap:9px;margin:0 0 12px}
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
@media(max-width:520px){.views{display:none}}
`;
  document.head.appendChild(style);
}
// ---------- 顶部视角切换 ----------
const viewBar = document.createElement('div');
viewBar.className = 'views';
viewBar.setAttribute('role', 'group');
viewBar.setAttribute('aria-label', '观察范围');
viewBar.innerHTML = '<button data-view="lower" aria-pressed="true">下半身</button><button data-view="upper" aria-pressed="false">上半身</button><button data-view="full" aria-pressed="false">全身</button>';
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
 <div class="look-row"><span>腰围</span><output data-out="waist">1.00×</output></div>
 <input class="look-range" type="range" data-shape="waist" min="0.84" max="1.24" step="0.005" value="1">
 <div class="look-row"><span>臀围</span><output data-out="hip">1.00×</output></div>
 <input class="look-range" type="range" data-shape="hip" min="0.86" max="1.32" step="0.005" value="1">
 <div class="look-row"><span>大腿围</span><output data-out="thigh">1.00×</output></div>
 <input class="look-range" type="range" data-shape="thigh" min="0.86" max="1.30" step="0.005" value="1">
 <div class="look-row"><span>小腿围</span><output data-out="calf">1.00×</output></div>
 <input class="look-range" type="range" data-shape="calf" min="0.88" max="1.24" step="0.005" value="1">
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
  <label class="look-check"><input type="checkbox" data-toggle="bra">蕾丝文胸（罩杯 + 束带 + 肩带）</label>
 </div>
 <div class="look-group"><h2>下身</h2>
  <div class="look-row"><span>内裤</span></div>
  <div class="look-seg" data-seg="panty">
   <button data-value="original" aria-pressed="true">原版</button>
   <button data-value="open" aria-pressed="false">开裆</button>
   <button data-value="thong" aria-pressed="false">丁字</button>
   <button data-value="none" aria-pressed="false">不穿</button>
  </div>
  <label class="look-check"><input type="checkbox" data-toggle="crotchless">开裆连裤袜（档部开口）</label>
  <label class="look-check"><input type="checkbox" data-toggle="garter">吊带袜带（腰带 + 大腿环 + 夹扣）</label>
  <label class="look-check"><input type="checkbox" data-toggle="skirt" checked>显示短裙</label>
 </div>
 <p class="look-hint">脱下短裙与内裤后，吊带袜带与开裆连裤袜同时可见；左侧滑杆可继续调形体。</p>
</div>
<div class="look-pane" data-pane="kink">
 <div class="look-row"><span>仿真性器官</span></div>
 <div class="look-seg" data-seg="gender">
  <button data-value="female" aria-pressed="true">女性</button>
  <button data-value="male" aria-pressed="false">男性</button>
  <button data-value="none" aria-pressed="false">关闭</button>
 </div>
 <label class="look-check"><input type="checkbox" data-toggle="hair">阴毛</label>
 <label class="look-check"><input type="checkbox" data-toggle="jewelry">乳环 · 阴蒂环</label>
 <p class="look-hint">器官按真实裆部曲面采样贴合，随身材参数（臀围、小腹、大腿）同步形变。</p>
</div>
<form method="dialog" style="position:absolute;right:10px;top:10px"><button class="x" aria-label="关闭"><svg viewBox="0 0 24 24"><path d="m6 6 12 12M18 6 6 18"/></svg></button></form>`;
stage.appendChild(lookPanel);
// ---------- 面板开关 ----------
function setLookPanel(open) {
  if (open) {
    if (materials.open) materials.close();
    setZoomPanel(false);
    lookPanel.show();
  } else lookPanel.close();
  lookOpener.setAttribute('aria-expanded', String(open));
}
lookOpener.addEventListener('click', () => setLookPanel(!lookPanel.open));
lookPanel.addEventListener('close', () => lookOpener.setAttribute('aria-expanded', 'false'));
// ---------- tab ----------
for (const btn of lookPanel.querySelectorAll('.look-tabs button')) {
  btn.addEventListener('click', () => {
    for (const b of lookPanel.querySelectorAll('.look-tabs button')) b.setAttribute('aria-selected', String(b === btn));
    for (const pane of lookPanel.querySelectorAll('.look-pane')) pane.classList.toggle('on', pane.dataset.pane === btn.dataset.tab);
  });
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
  input.addEventListener('input', () => {
    const key = input.dataset.shape;
    queueShape(key, Number(input.value));
    const out = lookPanel.querySelector('[data-out="' + key + '"]');
    if (out) out.textContent = (key === 'belly' || key === 'sag') ? SHAPE[key].toFixed(2) : SHAPE[key].toFixed(2) + '×';
  });
}
// ---------- 分段 / 开关 ----------
function syncSegments() {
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
    applyLook();
  });
}
// ---------- 装配 ----------
const skirtSet = [skirt, skirtPile, hemFacing, waistband];
let vulvaDepth = 0.16;
function applyLook() {
  braGroup.visible = LOOK.bra;
  garterGroup.visible = LOOK.garter;
  pantyPieces.open.visible = LOOK.panty === 'open';
  pantyPieces.thong.visible = LOOK.panty === 'thong';
  modalBriefs.visible = LOOK.panty === 'original';
  const crotch = LOOK.crotchless ? 1 : 0;
  for (const leg of legs) if (leg.cloth.material.uniforms.crotchOpen) leg.cloth.material.uniforms.crotchOpen.value = crotch;
  for (const m of skirtSet) m.visible = LOOK.skirt;
  const targetDepth = LOOK.crotchless ? 1 : 0.16;
  if (vulvaDepth !== targetDepth) { buildVulva(targetDepth); vulvaDepth = targetDepth; }
  if (vulvaMesh) vulvaMesh.visible = LOOK.gender === 'female';
  maleGroup.visible = LOOK.gender === 'male';
  pubicHair.visible = LOOK.hair;
  jewelGroup.visible = LOOK.jewelry && LOOK.gender === 'female';
  syncSegments();
}
// 男性器官也需要阴毛/耻骨区
applyLook();
syncShapeSliders();
// ---------- 视角 ----------
const VIEWS = {
  lower: { top: null, height: null },
  upper: { top: 6.62, height: 3.10 },
  full: { top: 7.64, height: 8.42 }
};
let frameTop = torsoFrameTop;
let viewMode = 'lower';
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
  cameraFocus.y = Math.min(cameraFocus.y, frameTop - camHeight * 0.5, top);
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
  const v = VIEWS[mode];
  for (const b of viewBar.querySelectorAll('button')) b.setAttribute('aria-pressed', String(b.dataset.view === mode));
  if (mode === 'lower') {
    frameTop = torsoFrameTop;
    overviewHeight = clamp(2.28 / (stage.clientWidth / Math.max(1, stage.clientHeight)), 3.96, torsoFrameTop - 0.16);
    zoomFactor = 1;
  } else {
    frameTop = v.top;
    overviewHeight = v.height;
    zoomFactor = 1;
    const hint = document.getElementById('grabHint');
    if (hint) hint.style.display = 'none';
  }
  updateLens();
}
for (const b of viewBar.querySelectorAll('button')) b.addEventListener('click', () => applyView(b.dataset.view));
// ---------- 主循环 ----------
let lastT = performance.now();
let lastBust = SHAPE.bust;
function lookLoop(t) {
  requestAnimationFrame(lookLoop);
  const dt = Math.min(0.05, (t - lastT) / 1000); lastT = t;
  stepShape(dt);
  // 胸围变化时重建罩杯与乳环，使其贴合新的乳量
  if (Math.abs(SHAPE.bust - lastBust) > 0.015) { lastBust = SHAPE.bust; buildBraMeshes(); buildJewelryMeshes(); applyLook(); }
  if (viewMode !== 'lower' && Math.abs(overviewHeight - VIEWS[viewMode].height) > 1e-3) {
    overviewHeight = VIEWS[viewMode].height;
    updateLens();
  }
}
requestAnimationFrame(lookLoop);
// ---------- 键盘 ----------
window.addEventListener('keydown', e => {
  if (e.target && /input|textarea/i.test(e.target.tagName)) return;
  if (e.key === '1' && !e.ctrlKey) applyView('lower');
  if (e.key === '2' && !e.ctrlKey) applyView('upper');
  if (e.key === '3' && !e.ctrlKey) applyView('full');
  if (e.key.toLowerCase() === 'b') { LOOK.bra = !LOOK.bra; applyLook(); }
});
