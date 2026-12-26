'use strict';
/* ============================================================================
   Filament 扩展 · 第十一层：触感（方向 · 距离 · 压力 → 分层形变）

   本层由两部分合成：
   A. 移植自已发布版 filament-fabric-lab 的接触模型：一条按压轴 + 高斯核 +
      唇环（lip）+ 褶皱（fold）+ 平面位移，衣物与皮肤分两层求解，衣物不得压到
      皮肤之下；组织层用内射线取真实间隙（gap）。
   B. 本层新增的物理：输入拆成方向 / 距离 / 压力三项；每种面料有独立的
      k（劲度）、ζ（阻尼比）、屈服点、蠕变、极限拉伸，松手冲量与 ζ 决定过冲与
      收敛时间；胸部与臀部是四个低频软体弹簧，成对反相回摆。

   与 ext8 / ext9 的关系：它们的手感是单一弹簧（目标值只由像素距离决定）。本层
   在 window 捕获阶段先判定命中，命中即接管该次手势，旧弹簧被清零后不再参与。
   ========================================================================== */

// ---------- 位移场槽位 ----------
// 6 个槽：0/1 = 左/右胸，2/3 = 左/右臀，4 = 组织层按压，5 = 衣料层按压
const HP_SLOTS = 6;
const HP_BUST = 0, HP_GLUTE = 2, HP_TISSUE = 4, HP_CLOTH = 5;
const MASK_SKIN = 1, MASK_CLOTH = 2, MASK_BOTH = 3;

const hpCenter = Array.from({ length: HP_SLOTS }, () => new THREE.Vector4(0, 0, 0, 0)); // xyz, 半径（0 = 空槽）
const hpPush = Array.from({ length: HP_SLOTS }, () => new THREE.Vector4(0, 0, 1, 0));    // 按压轴, 深度
const hpShape = Array.from({ length: HP_SLOTS }, () => new THREE.Vector4(1, 1, 1, 1.6)); // 各向异性, 锐度
const hpShear = Array.from({ length: HP_SLOTS }, () => new THREE.Vector4(1, 0, 0, 0));   // 切向方向, 切向位移
const hpRim = Array.from({ length: HP_SLOTS }, () => new THREE.Vector4(0, 0, 0, 0));     // 唇环, 褶皱, 相位, 平面增益
const hpFit = Array.from({ length: HP_SLOTS }, () => new THREE.Vector4(1, 1, MASK_BOTH, 0)); // 纵向拉伸, 横向拉伸, 层级掩码, 皮肤标记
// 活跃槽位紧凑化：GLSL 只循环到 hpCount，空闲时位移场几乎零开销
const hpCount = { value: 0 };
const hapticUniforms = {
  hpA: { value: hpCenter }, hpB: { value: hpPush }, hpC: { value: hpShape },
  hpD: { value: hpShear }, hpE: { value: hpRim }, hpF: { value: hpFit }, hpCount
};

const HAPTIC_GLSL = `
uniform vec4 hpA[${HP_SLOTS}];
uniform vec4 hpB[${HP_SLOTS}];
uniform vec4 hpC[${HP_SLOTS}];
uniform vec4 hpD[${HP_SLOTS}];
uniform vec4 hpE[${HP_SLOTS}];
uniform vec4 hpF[${HP_SLOTS}];
uniform int hpCount;
// 局部按压场：轴向高斯核 + 唇环 + 褶皱 + 平面位移 + 切向剪切
vec3 hapticField(vec3 p,vec3 n,inout vec3 nn){
 vec3 sum=vec3(0.);
 if(hpCount<=0)return sum;
 for(int i=0;i<${HP_SLOTS};i++){
  if(i>=hpCount)break;
  float radius=hpA[i].w;
  if(radius<=1e-4)continue;
  // hpF.z 是层级掩码：1 皮肤、2 衣料、3 两者；HP_LAYER 由注入时确定
  // 掩码按位判定：材质层 1=皮肤 / 2=衣料，槽位掩码与之按位与
  if(mod(floor(hpF[i].z/float(HP_LAYER)),2.)<.5)continue;
  vec3 axis=hpB[i].xyz;
  vec3 d=p-hpA[i].xyz;
  float axial=dot(d,axis);
  if(abs(axial)>radius*2.4)continue;
  vec3 planar=d-axis*axial;
  vec3 wale=abs(axis.y)<.93?normalize(vec3(0.,1.,0.)-axis*axis.y):normalize(vec3(0.,0.,1.)-axis*axis.z);
  vec3 weft=cross(axis,wale);
  vec2 uv=vec2(dot(planar,weft)*hpF[i].x,dot(planar,wale)*hpF[i].y)/(hpC[i].xy*radius);
  float r2=dot(uv,uv);
  if(r2>9.)continue;
  float r=sqrt(r2+1e-5);
  float sharp=hpC[i].w;
  float core=exp(-1.85*sharp*r2);
  float lip=exp(-6.5*(r-1.01)*(r-1.01));
  float gate=(1.-smoothstep(radius*.37,radius*1.80,abs(axial)))*smoothstep(-.5,.40,dot(n,axis));
  float fold=hpE[i].y*lip*(.64*sin(uv.x*8.+uv.y*1.5+hpE[i].z)+.36*cos(uv.x*4.-uv.y*7.));
  float depth=hpB[i].w;
  sum+=gate*(axis*(depth*core+hpE[i].x*lip+fold)
        + planar/max(radius,1e-4)*hpE[i].w*exp(-1.55*r2)
        + hpD[i].xyz*hpD[i].w*exp(-1.55*r2));
  float amount=abs(depth)+length(hpD[i].xyz*hpD[i].w);
  if(amount>1e-5){
   vec3 g=vec3(uv.x,uv.y,0.)*2.*sharp*core;
   nn=normalize(nn-(g-dot(g,nn)*nn*.30)*amount*1.7);
  }
 }
 return sum;
}
`;

// ---------- 面料物理库 ----------
// omega = 固有角频率（决定回弹快慢）, zeta = 阻尼比（决定过冲与收敛）,
// shear = 切向跟随, creep = 蠕变, limit = 极限拉伸, yield = 屈服深度,
// radius = 凹陷半径, lip/fold = 唇环与褶皱强度, stretch = [纵, 横] 各向异性。
// 四组「响应曲线」名称沿用已发布版的工艺命名，便于两边对照。
const FABRIC = {
  silk: { name: '细旦尼龙 · 20D', omega: 22, zeta: .17, shear: .58, creep: .07, limit: 1.30, yield: .052, radius: .150, lip: .040, fold: .055, planar: .085, stretch: [1.12, .94] },
  knit: { name: '结网丝袜 · 网眼', omega: 26, zeta: .29, shear: .30, creep: .03, limit: 1.02, yield: .040, radius: .175, lip: .052, fold: .105, planar: .070, stretch: [1.32, .74] },
  lace: { name: '蕾丝提花', omega: 18, zeta: .37, shear: .42, creep: .14, limit: 1.16, yield: .058, radius: .200, lip: .058, fold: .120, planar: .092, stretch: [1.20, .84] },
  satin: { name: '银白缎面', omega: 21, zeta: .19, shear: .70, creep: .09, limit: 1.28, yield: .050, radius: .178, lip: .036, fold: .048, planar: .096, stretch: [1.08, .96] },
  wool: { name: '羊毛混纺 · 百褶', omega: 15, zeta: .49, shear: .24, creep: .05, limit: .92, yield: .076, radius: .240, lip: .065, fold: .140, planar: .065, stretch: [1.17, .88] },
  flannel: { name: '磨毛法兰绒', omega: 13, zeta: .46, shear: .28, creep: .06, limit: .88, yield: .080, radius: .245, lip: .070, fold: .145, planar: .060, stretch: [1.06, 1.02] },
  modal: { name: '莫代尔 · 三角', omega: 19, zeta: .32, shear: .46, creep: .18, limit: 1.22, yield: .056, radius: .168, lip: .044, fold: .088, planar: .082, stretch: [1.10, .92] },
  latex: { name: '乳胶 · 高弹', omega: 34, zeta: .10, shear: .84, creep: .02, limit: 1.42, yield: .034, radius: .140, lip: .028, fold: .030, planar: .110, stretch: [1.25, .78] },
  skin: { name: '皮肤 · 脂肪层', omega: 16, zeta: .12, shear: .82, creep: .02, limit: 1.10, yield: .030, radius: .200, lip: .155, fold: 0, planar: .115, stretch: [1.05, 1.01] }
};
function fabricProfile(key) {
  const base = FABRIC[key] || FABRIC.satin;
  const elastic = typeof fabric === 'object' && fabric ? fabric.elastic : 65;
  const denier = typeof fabric === 'object' && fabric ? fabric.denier : 20;
  return {
    ...base,
    key: FABRIC[key] ? key : 'satin',
    // 宿主「弹性」抬高劲度，「纱线粗细」调凹陷半径与屈服点
    omega: base.omega * (.82 + elastic / 100 * .36) * (.90 + denier / 60 * .20),
    zeta: clamp(base.zeta * (1.12 - elastic / 100 * .26), .06, .78),
    radius: base.radius * (1.10 - denier / 60 * .24),
    yield: base.yield * (.86 + denier / 60 * .30)
  };
}
function overshoot(zeta) {
  if (zeta >= 1) return 0;
  return Math.exp(-Math.PI * zeta / Math.sqrt(1 - zeta * zeta));
}
// 二阶系统：a = ω²(target - x) - 2ζω·v
const stiffOf = p => p.omega * p.omega;
const dampOf = p => 2 * p.zeta * p.omega;

// ---------- 状态 ----------
const HAPTICS = { enabled: true, soft: true, gain: 1, profileKey: 'auto', fabricName: FABRIC.satin.name, gesture: null, last: { depth: 0, skin: 0, shear: 0, kind: '' } };
const hpState = Array.from({ length: HP_SLOTS }, () => ({ amp: 0, vel: 0, tan: 0, tanVel: 0, target: 0, tanTarget: 0, profile: null, kind: 'idle', hold: 0 }));
const HUD = { read: null };

// ---------- 视图基 ----------
const hpRight = new THREE.Vector3(), hpUp = new THREE.Vector3(), hpFwd = new THREE.Vector3(), hpTmp = new THREE.Vector3();
const hpBasisQ = new THREE.Quaternion();
function bodyBasis() {
  hpBasisQ.copy(body.quaternion).invert();
  hpRight.set(1, 0, 0).applyQuaternion(camera.quaternion).applyQuaternion(hpBasisQ);
  hpUp.set(0, 1, 0).applyQuaternion(camera.quaternion).applyQuaternion(hpBasisQ);
  hpFwd.set(0, 0, -1).applyQuaternion(camera.quaternion).applyQuaternion(hpBasisQ);
}

// ---------- 着色器注入（按层级打掩码）----------
const hpPatched = new Set();
const hpToken = 'vec3 shapedNormal=shapeNormal(position,normal);';
function layerOf(mesh, material) {
  if (!mesh) return MASK_CLOTH;
  if (typeof REAL_PARTS !== 'undefined' && REAL_PARTS.ready) {
    if (mesh === REAL_PARTS.upper || mesh === REAL_PARTS.feet) return MASK_SKIN;
  }
  if (material?.uniforms?.mucosa) return MASK_SKIN;
  const n = (mesh.name || '').toLowerCase();
  if (/skin|body|torso|thigh|leg(?!-cloth)/.test(n) && !/wear|bra|brief|lace|stock|cloth|strap|band/.test(n)) return MASK_SKIN;
  return MASK_CLOTH;
}
function injectHaptics(material, mesh) {
  if (!material || !material.isShaderMaterial || hpPatched.has(material.uuid)) return material;
  const v = material.vertexShader;
  if (!v || v.indexOf('shapeBody') < 0 || v.indexOf('hapticField') >= 0) return material;
  if (v.indexOf(hpToken) < 0) return material;
  hpPatched.add(material.uuid);
  const layer = layerOf(mesh, material);
  Object.assign(material.uniforms, hapticUniforms);
  material.vertexShader = '#define HP_LAYER ' + layer + '\n' + HAPTIC_GLSL + v.replace(
    hpToken,
    hpToken + '\n vec3 hapticDisp=hapticField(shapedPosition,shapedNormal,shapedNormal);\n shapedPosition+=hapticDisp;');
  material.needsUpdate = true;
  return material;
}
function sweepHaptics() {
  body.traverse(obj => {
    if (!obj.isMesh || !obj.material) return;
    for (const m of (Array.isArray(obj.material) ? obj.material : [obj.material])) injectHaptics(m, obj);
  });
}
// ext3 / ext9 / ext10 会在运行时重建衣物并新建材质，链住注入点让新材质也带位移场。
if (typeof injectShape === 'function') {
  const baseInjectShape = injectShape;
  injectShape = function (material) {
    baseInjectShape(material);
    return injectHaptics(material, null);
  };
}

// ---------- 解剖中心 ----------
function lobeCenter(kind, side) {
  const t = SHAPE_TWEEN;
  if (kind === 'bust') {
    const spread = .34 * (1 + (t.bust - 1) * .12), sag = (t.sag - .35) * .10;
    return new THREE.Vector3(side * spread, 5.14 - sag, .46 + (t.bust - 1) * .10);
  }
  const spread = .30 * (1 + (t.hip - 1) * .16);
  return new THREE.Vector3(side * spread, 3.40, -.30 - (t.hip - 1) * .08);
}
const lobeRadius = kind => kind === 'bust' ? .44 * (.86 + .14 * SHAPE_TWEEN.bust) : .40 * (.88 + .12 * SHAPE_TWEEN.hip);

// ---------- 命中与分层 ----------
const hpRay = new THREE.Raycaster();
let hpTissue = null;
function tissueMesh() {
  if (hpTissue || typeof REAL_PARTS === 'undefined' || !REAL_PARTS.ready) return hpTissue;
  hpTissue = new THREE.Mesh(REAL_PARTS.upper.geometry, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }));
  hpTissue.material.visible = false;
  return hpTissue;
}
function screenNdc(event, out) {
  const r = canvas.getBoundingClientRect();
  return out.set((event.clientX - r.left) * 2 / r.width - 1, 1 - (event.clientY - r.top) * 2 / r.height);
}
const hpNdc = new THREE.Vector2();
// 命中：先问 ext8 / ext9 的拾取（它们已带形体映射与区域过滤），再补一次组织内射线
function hapticHit(event) {
  if (typeof REAL_PARTS === 'undefined' || !REAL_PARTS.ready) return null;
  bodyBasis();
  let hit = null;
  if (typeof pickUpperWear === 'function' && viewMode !== 'lower') {
    const rest = pickUpperWear(event);
    if (rest) hit = { kind: rest.y > 4.86 && rest.y < 5.62 && Math.abs(rest.x) > .09 && rest.z > .16 ? 'bust' : 'upper', layer: 'upper', rest };
  }
  const skirtBlocks = typeof LOOK !== 'undefined' && LOOK.skirt && !(typeof hipInteraction === 'object' && hipInteraction.enabled);
  if (!hit && typeof pickHipSurface === 'function' && viewMode !== 'upper' && !skirtBlocks) {
    const h = pickHipSurface(event);
    if (h) hit = { kind: h.rest.z < -.02 && h.rest.y > 3.08 && h.rest.y < 3.96 ? 'glute' : 'lower', layer: 'lower', rest: h.rest, world: h.world };
  }
  if (!hit) return null;
  // 显示位置：干净地复用两个 CPU 形变映射，保证极端身材下滑杆一致
  const display = hit.layer === 'upper' && typeof upperWearPoint === 'function'
    ? upperWearPoint(hit.rest.clone())
    : (typeof lowerShapePoint === 'function' ? lowerShapePoint(hit.rest.clone()) : hit.rest.clone());
  hit.display = display;
  // 组织层：沿视线向体内再射一次，量出衣物与皮肤之间的真实间隙
  const skin = tissueMesh();
  if (skin) {
    screenNdc(event, hpNdc);
    hpRay.setFromCamera(hpNdc, camera);
    hpTissue.matrixWorld.copy(body.matrixWorld);
    const t = hpRay.intersectObject(skin, false)[0];
    if (t) {
      const tissue = body.worldToLocal(t.point.clone());
      hit.tissue = tissue;
      hit.gap = Math.max(0, display.clone().sub(tissue).dot(hpFwd.clone().negate()));
    } else {
      hit.tissue = display.clone().addScaledVector(hpFwd, -.012);
      hit.gap = .004;
    }
  } else {
    hit.tissue = display.clone().addScaledVector(hpFwd, -.012);
    hit.gap = .004;
  }
  return hit;
}
function fabricAt(hit) {
  if (HAPTICS.profileKey !== 'auto') return HAPTICS.profileKey;
  if (typeof LOOK === 'undefined') return 'satin';
  if (hit.layer === 'upper') {
    const wear = LOOK.upperWear;
    if (LOOK.bra || ['lace-top', 'lace', 'champagne'].includes(wear)) return 'lace';
    return 'satin';
  }
  const panty = LOOK.panty;
  if (panty === 'none') return 'skin';
  if (panty === 'lace' || panty === 'champagne') return 'lace';
  if (panty === 'shorts') return 'knit';
  if (panty === 'highwaist') return 'satin';
  return 'modal';
}

// ---------- 输入模型 ----------
// 压力通道：触控笔用真实压力；手指/鼠标没有可靠压力，用按住时长 + 速度合成。
function inputPressure(event, holdTime, speed) {
  const raw = typeof event.pressure === 'number' && event.pressure > 0 && event.pressure < 1 ? event.pressure : .5;
  const hold = Math.min(1, holdTime / 1.1), fast = clamp(speed, 0, 1);
  if (event.pointerType === 'pen') return clamp(.22 + .78 * raw + .18 * fast, .10, 1);
  return clamp(.30 + .40 * hold + .34 * fast + (raw - .5) * .30, .10, 1);
}
// 距离 → 目标深度：屈服点之后软化（继续拖会长，但增长变慢），并有面料极限
function depthFromDrag(distance, profile, pressure) {
  const reach = clamp(distance / 260, 0, 1);
  const want = (.016 + reach * .112 * profile.limit) * (.40 + .60 * pressure) * HAPTICS.gain;
  const cap = .16 * profile.limit;
  return want <= profile.yield ? want : Math.min(cap, profile.yield + (want - profile.yield) * .56);
}

function slotFor(hit, side) {
  if (hit.kind === 'bust') return HP_BUST + (side > 0 ? 1 : 0);
  if (hit.kind === 'glute') return HP_GLUTE + (side > 0 ? 1 : 0);
  return hit.layer === 'upper' ? HP_CLOTH : HP_CLOTH;
}

function beginHaptic(hit, event) {
  const profile = fabricProfile(fabricAt(hit));
  bodyBasis();
  const side = hit.rest.x < 0 ? -1 : 1;
  const soft = hit.kind === 'bust' || hit.kind === 'glute';
  const slot = soft ? slotFor(hit, side) : HP_CLOTH;
  const g = {
    kind: hit.kind, layer: hit.layer, soft, side, slot, profile,
    pointer: event.pointerId, hold: 0, distance: 0, startX: event.clientX, startY: event.clientY,
    pressure: .5, speed: 0, lastT: performance.now(), gap: hit.gap || .004,
    anchor: (soft ? lobeCenter(hit.kind, side) : hit.display.clone()), rest: hit.rest.clone(), tissue: hit.tissue.clone()
  };
  HAPTICS.gesture = g;
  HAPTICS.fabricName = profile.name;
  // 软体槽：掩码覆盖皮肤与衣料（胸臀是整块组织，衣物跟着走）
  // 衣料槽：衣料拿到叠加分量；组织槽单独写，只作用于皮肤
  for (const s of soft ? [slot] : [slot, HP_TISSUE]) {
    const st = hpState[s];
    st.profile = profile; st.kind = soft ? hit.kind : 'cloth'; st.hold = 0;
    st.target = st.tanTarget = 0;
    hpPush[s].set(hpFwd.x, hpFwd.y, hpFwd.z, 0);
    hpShear[s].set(0, 0, 0, 0);
    hpRim[s].set(profile.lip, profile.fold, Math.random() * 6.283, profile.planar);
  }
  const radius = soft ? lobeRadius(hit.kind) : profile.radius;
  hpCenter[slot].set(g.anchor.x, g.anchor.y, g.anchor.z, radius);
  hpShape[slot].set(soft ? (hit.kind === 'bust' ? .62 : .58) : .52, soft ? (hit.kind === 'bust' ? 1.02 : 1.06) : .48, 1, soft ? 1.35 : 1.62);
  if (soft) {
    hpFit[slot].set(profile.stretch[0], profile.stretch[1], MASK_BOTH, 0);
  } else {
    // 衣物层与组织层共用同一个锚点，半径略有差异（衣物包裹皮肤）
    hpFit[slot].set(profile.stretch[0], profile.stretch[1], MASK_CLOTH, 0);
    hpCenter[HP_TISSUE].copy(hpCenter[slot]); hpCenter[HP_TISSUE].w = radius * 1.06;
    hpShape[HP_TISSUE].copy(hpShape[slot]); hpShape[HP_TISSUE].w = 1.55;
    hpPush[HP_TISSUE].set(hpFwd.x, hpFwd.y, hpFwd.z, 0);
    hpShear[HP_TISSUE].set(0, 0, 0, 0);
    hpRim[HP_TISSUE].set(profile.lip, 0, 0, profile.planar * .92);
    hpFit[HP_TISSUE].set(1.06, 1.06, MASK_SKIN, 1);
  }
  return g;
}

function updateHaptic(event) {
  const g = HAPTICS.gesture;
  if (!g || event.pointerId !== g.pointer) return;
  const now = performance.now(), dt = Math.max(.001, (now - g.lastT) / 1000);
  const dx = event.clientX - g.startX, dy = event.clientY - g.startY;
  const dist = Math.hypot(dx, dy);
  g.speed = g.speed * .70 + ((dist - g.distance) / dt / 900) * .30;
  g.distance = dist; g.lastT = now; g.hold += dt;
  g.pressure = inputPressure(event, g.hold, Math.abs(g.speed));
  const st = hpState[g.slot];
  st.hold = g.hold;
  // 拖拽时让凹陷跟着手指走 —— 仅衣料需要：软体锚定在解剖中心，重取只会引入抖动
  if (!g.soft && dist > 6) {
    const moved = hapticHit(event);
    if (moved && moved.layer === g.layer && moved.rest.distanceTo(g.rest) < .23) {
      g.rest.copy(moved.rest); g.tissue.copy(moved.tissue); g.gap = moved.gap;
      g.anchor.copy(moved.display);
      hpCenter[g.slot].set(g.anchor.x, g.anchor.y, g.anchor.z, hpCenter[g.slot].w);
      hpCenter[HP_TISSUE].set(g.anchor.x, g.anchor.y, g.anchor.z, hpCenter[HP_TISSUE].w);
    }
  }
  const shearDir = hpRight.clone().multiplyScalar(dx).addScaledVector(hpUp, -dy);
  const shearLen = shearDir.length();
  if (shearLen > 1e-4) shearDir.multiplyScalar(1 / shearLen); else shearDir.set(0, 0, 0);
  const creep = 1 + g.profile.creep * Math.min(1, g.hold / 1.2);
  if (g.soft) {
    // 软体：压力主导，拖动距离只小幅加码；上限受组织压缩极限约束
    const reach = Math.min(1, dist / 620);
    const want = (.020 + .058 * g.pressure + .030 * reach) * creep * HAPTICS.gain;
    st.target = -Math.min(.105, want);
    st.tanTarget = Math.min(.055, shearLen / 260 * .06) * g.profile.shear;
    hpPush[g.slot].set(hpFwd.x, hpFwd.y, hpFwd.z, st.amp);
    hpShear[g.slot].set(shearDir.x, shearDir.y, shearDir.z, st.tan);
  } else {
    const clothWant = -depthFromDrag(dist, g.profile, g.pressure) * creep;
    // 组织先塌，衣料被夹在皮肤与手指之间：衣料位移 = 组织位移 + 织物自身压缩，
    // 且不得压到皮肤之下 —— 这就是已发布版 displaced() 里 supported 分支的 JS 等价
    st.target = clothWant;
    const tissueState = hpState[HP_TISSUE];
    tissueState.profile = g.profile; tissueState.kind = 'tissue';
    tissueState.target = Math.max(st.target, -Math.min(.030, g.gap + Math.abs(st.target) * .55));
    const shearWant = clamp(shearLen / 260, 0, .45) * g.profile.shear * .085 * (.4 + .6 * g.pressure);
    st.tanTarget = shearWant;
    tissueState.tanTarget = shearWant * .82;
    hpPush[g.slot].set(hpFwd.x, hpFwd.y, hpFwd.z, st.amp);
    hpPush[HP_TISSUE].set(hpFwd.x, hpFwd.y, hpFwd.z, tissueState.amp);
    hpShear[g.slot].set(shearDir.x, shearDir.y, shearDir.z, st.tan);
    hpShear[HP_TISSUE].set(shearDir.x, shearDir.y, shearDir.z, tissueState.tan);
  }
  HAPTICS.last = { depth: -st.amp, skin: g.soft ? -st.amp : -hpState[HP_TISSUE].amp, shear: st.tan, kind: g.kind };
  refreshReadout();
}

function endHaptic() {
  const g = HAPTICS.gesture;
  if (!g) return;
  HAPTICS.gesture = null;
  const over = overshoot(g.profile.zeta);
  for (const s of g.soft ? [g.slot] : [g.slot, HP_TISSUE]) {
    const st = hpState[s];
    if (!st.profile) continue;
    st.target = 0; st.tanTarget = 0;
    // 回弹冲量：ζ 越小过冲越大，ω 越高回得越快
    st.vel += Math.abs(st.amp) * g.profile.omega * over * .55;
    st.tanVel += Math.abs(st.tan) * g.profile.omega * over * .38;
  }
}

// ---------- 积分 ----------
function stepHaptics(dt) {
  if (document.hidden) return;
  const t = clamp(dt, 0, .05), steps = Math.max(1, Math.ceil(t / .008)), h = t / steps;
  const active = HAPTICS.gesture ? [HAPTICS.gesture.slot, ...(HAPTICS.gesture.soft ? [] : [HP_TISSUE])] : [];
  for (let i = 0; i < HP_SLOTS; i++) {
    const st = hpState[i];
    if (!st.profile) continue;
    const p = st.profile, w2 = stiffOf(p), c = dampOf(p), wt2 = w2 * 1.35, ct = c * 1.1;
    for (let s = 0; s < steps; s++) {
      // 屈服之后的软化：压得越深，增量越小 —— 布料「拉长但不无限深」的来源
      const deep = Math.abs(st.amp) > p.yield ? 1 - .46 * Math.min(1, (Math.abs(st.amp) - p.yield) / p.yield) : 1;
      st.vel += ((st.target - st.amp) * w2 * deep - c * st.vel) * h;
      st.amp += st.vel * h;
      st.tanVel += ((st.tanTarget - st.tan) * wt2 - ct * st.tanVel) * h;
      st.tan += st.tanVel * h;
    }
    if (active.indexOf(i) < 0) {
      if (Math.abs(st.amp) < 1e-4 && Math.abs(st.vel) < 1e-3 && Math.abs(st.tan) < 1e-4) {
        st.amp = st.vel = st.tan = st.tanVel = st.target = st.tanTarget = 0;
        hpCenter[i].w = 0; hpPush[i].w = 0; hpShear[i].w = 0;
      }
    }
    hpPush[i].w = st.amp;
    hpShear[i].w = st.tan;
  }
  // 活跃槽位紧凑化：把在用的槽挤到前面，GLSL 循环到 hpCount 即止
  let count = 0;
  for (let i = 0; i < HP_SLOTS; i++) if (hpCenter[i].w > 0 && (Math.abs(hpState[i].amp) > 1e-5 || Math.abs(hpState[i].tan) > 1e-5 || (HAPTICS.gesture && (HAPTICS.gesture.slot === i || (!HAPTICS.gesture.soft && i === HP_TISSUE))))) count++;
  hpCount.value = count;
  // 读数必须自己每帧刷新：松手后手势已清空，但槽位仍在回弹
  let live = -1, biggest = 0;
  for (let i = 0; i < HP_SLOTS; i++) {
    const st = hpState[i];
    if (!st.profile) continue;
    const size = Math.abs(st.amp) + Math.abs(st.vel) * .05;
    if (size > biggest) { biggest = size; live = i; }
  }
  if (live >= 0) {
    const st = hpState[live];
    HAPTICS.last = { depth: -st.amp, skin: live === HP_TISSUE ? -st.amp : HAPTICS.last.skin, shear: st.tan, kind: st.kind, settling: !HAPTICS.gesture };
  }
  refreshReadout();
}

// ---------- 指针接管 ----------
function hapticBlocked() {
  if (!HAPTICS.enabled) return true;
  if (typeof REAL_PARTS === 'undefined' || !REAL_PARTS.ready) return true;
  if (typeof cameraGesture !== 'undefined' && cameraGesture) return true;
  if (typeof activePointer !== 'undefined' && activePointer !== null) return true;
  return false;
}
const isUiTarget = event => event.target && event.target.closest &&
  event.target.closest('input,textarea,select,dialog,button,[contenteditable=true]');

window.addEventListener('pointerdown', event => {
  if (hapticBlocked() || event.button !== 0 || event.isPrimary === false) return;
  if (event.altKey || event.shiftKey || event.ctrlKey || event.metaKey || isUiTarget(event)) return;
  const hit = hapticHit(event);
  if (!hit) return;
  if ((hit.kind === 'bust' || hit.kind === 'glute')) {
    if (!HAPTICS.soft) return;
    if (hit.kind === 'glute' && typeof LOOK !== 'undefined' && LOOK.skirt) return;
  }
  // 接管本次手势：清掉 ext8 / ext9 的旧弹簧并阻断它们与宿主的按压
  if (typeof releaseUpperWear === 'function') releaseUpperWear(true);
  if (typeof releaseHipInteraction === 'function') releaseHipInteraction(true);
  beginHaptic(hit, event);
  // 合成事件或指针已被宿主接管时 setPointerCapture 会抛，不能因此中断手势
  try { canvas.setPointerCapture(event.pointerId); } catch (err) { /* 指针归属已被接管 */ }
  canvas.style.cursor = 'grabbing'; canvas.focus({ preventScroll: true });
  event.preventDefault(); event.stopImmediatePropagation();
}, { capture: true });

window.addEventListener('pointermove', event => {
  if (!HAPTICS.gesture || event.pointerId !== HAPTICS.gesture.pointer) return;
  updateHaptic(event);
  event.preventDefault(); event.stopImmediatePropagation();
}, { capture: true });

for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) {
  window.addEventListener(type, event => {
    if (!HAPTICS.gesture || event.pointerId !== HAPTICS.gesture.pointer) return;
    endHaptic();
    canvas.style.cursor = 'grab';
    event.preventDefault(); event.stopImmediatePropagation();
  }, { capture: true });
}
window.addEventListener('pointerdown', event => {
  if (HAPTICS.gesture && event.pointerId !== HAPTICS.gesture.pointer) endHaptic();
}, { capture: true });
window.addEventListener('blur', () => { if (HAPTICS.gesture) endHaptic(); });
document.addEventListener('visibilitychange', () => { if (document.hidden && HAPTICS.gesture) endHaptic(); });

// ---------- 面板 ----------
function refreshReadout() {
  if (!HUD.read) return;
  const g = HAPTICS.gesture, last = HAPTICS.last;
  if (!g) {
    if (!last || last.depth === 0 && last.shear === 0) return;
    // 回弹阶段：显示过冲与残余
    HUD.read.textContent = `回弹中 · ${last.kind === 'bust' ? '胸部' : last.kind === 'glute' ? '臀部' : last.kind === 'tissue' ? '组织' : '衣料'} · ` +
      `残余 ${(last.depth * 1000).toFixed(1)}mm · 切向 ${(last.shear * 1000).toFixed(1)}mm`;
    return;
  }
  const p = g.profile;
  HUD.read.textContent =
    `${g.kind === 'bust' ? '胸部' : g.kind === 'glute' ? '臀部' : '衣料'} · ${p.name} · ` +
    `压入 ${(last.depth * 1000).toFixed(1)}mm · 组织 ${(last.skin * 1000).toFixed(1)}mm · ` +
    `切向 ${(last.shear * 1000).toFixed(1)}mm · 压力 ${(g.pressure * 100).toFixed(0)}%`;
  if (HUD.curve) {
    HUD.curve.textContent = `${p.name} · ω=${p.omega.toFixed(1)} · ζ=${p.zeta.toFixed(2)} · 首冲 ${(overshoot(p.zeta) * 100).toFixed(0)}% · 屈服 ${(p.yield * 1000).toFixed(0)}mm · 极限 ${p.limit.toFixed(2)}×`;
  }
}
(function buildHapticPanel() {
  if (typeof lookPanel === 'undefined' || !lookPanel) return;
  const tabs = lookPanel.querySelector('.look-tabs');
  const wearPane = lookPanel.querySelector('.look-pane[data-pane="wear"]');
  if (!tabs || !wearPane) return;
  const tab = document.createElement('button');
  tab.type = 'button'; tab.dataset.tab = 'touch'; tab.setAttribute('role', 'tab');
  tab.setAttribute('aria-selected', 'false'); tab.textContent = '触感';
  tabs.appendChild(tab);
  const pane = document.createElement('div');
  pane.className = 'look-pane'; pane.dataset.pane = 'touch';
  pane.innerHTML = `
   <label class="look-check"><input type="checkbox" id="hapticOn" checked>手指触感（方向 · 距离 · 压力）</label>
   <label class="look-check"><input type="checkbox" id="hapticSoft" checked>胸部 / 臀部软体回弹</label>
   <div class="look-row"><span>手感增益</span><output id="hapticGainOut">1.00×</output></div>
   <input class="look-range" id="hapticGain" type="range" min="0.4" max="2" step="0.05" value="1">
   <label class="look-row" for="hapticFabric">面料曲线</label>
   <select id="hapticFabric">
    <option value="auto">跟随当前衣物</option>
    ${Object.keys(FABRIC).map(k => `<option value="${k}">${FABRIC[k].name}</option>`).join('')}
   </select>
   <div class="look-group"><h2>实时读数</h2>
    <p class="look-hint" id="hapticRead">按压衣料或身体：拖得越远压得越深，压得越重回弹越多。</p>
    <p class="look-hint" id="hapticCurve"></p>
   </div>`;
  wearPane.parentNode.insertBefore(pane, wearPane.nextSibling);
  tab.addEventListener('click', () => { if (typeof selectLookTab === 'function') selectLookTab(tab); });
  const on = pane.querySelector('#hapticOn'), soft = pane.querySelector('#hapticSoft');
  const gain = pane.querySelector('#hapticGain'), gainOut = pane.querySelector('#hapticGainOut');
  const sel = pane.querySelector('#hapticFabric');
  HUD.read = pane.querySelector('#hapticRead'); HUD.curve = pane.querySelector('#hapticCurve');
  on.addEventListener('change', () => { HAPTICS.enabled = on.checked; if (!on.checked) endHaptic(); });
  soft.addEventListener('change', () => { HAPTICS.soft = soft.checked; });
  gain.addEventListener('input', () => { HAPTICS.gain = Number(gain.value); gainOut.textContent = HAPTICS.gain.toFixed(2) + '×'; });
  sel.addEventListener('change', () => { HAPTICS.profileKey = sel.value; });
  refreshReadout();
  const p0 = fabricProfile('satin');
  HUD.curve.textContent = `当前面料 ${p0.name} · ω=${p0.omega.toFixed(1)} · ζ=${p0.zeta.toFixed(2)} · 首冲 ${(overshoot(p0.zeta) * 100).toFixed(0)}%`;
})();

// ---------- 启动 ----------
window.addEventListener('woman-ready', () => {
  sweepHaptics();
  setTimeout(sweepHaptics, 240);
  setTimeout(sweepHaptics, 1200);
}, { once: true });
sweepHaptics();
// 调试出口：槽位与状态只在模块内可见，测试与排查需要读到位移场本身
window.HAPTICS_DEBUG = { HAPTICS, FABRIC, fabricProfile, hpState, hpCenter, hpPush, hpFit, hpRim, stepHaptics, overshoot, sweepHaptics, get patched() { return hpPatched.size; } };
