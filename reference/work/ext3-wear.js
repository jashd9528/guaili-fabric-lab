'use strict';
/* ============================================================================
   Filament 扩展 · 第三层：情趣内衣、开裆、饰品
   ========================================================================== */
// ---------- 通用：身体曲面 ----------
function bodySection(y) { return y < torsoMeshTop ? torsoSection(y) : upperSection(y); }
function bodySurfacePoint(a, y, off) {
  const s = bodySection(y);
  const sn = Math.sin(a), cs = Math.cos(a);
  const mid = 0.5 * (s.front + s.back), d = 0.5 * (s.front - s.back);
  const x = s.width * sn, z = mid + d * cs;
  const nx = sn / Math.max(0.05, s.width), nz = cs / Math.max(0.05, d);
  const n = Math.hypot(nx, nz) || 1;
  return new THREE.Vector3(x + nx / n * off, y, z + nz / n * off);
}
function bodyFrontZ(x, y) {
  const s = bodySection(y);
  const sn = clamp(x / Math.max(0.001, s.width), -0.999, 0.999), cs = Math.sqrt(1 - sn * sn);
  return 0.5 * (s.front + s.back) + 0.5 * (s.front - s.back) * cs;
}
function breastSurfaceZ(x, y) {
  const s = bodySection(y);
  const sn = clamp(x / Math.max(0.001, s.width), -0.999, 0.999), cs = Math.sqrt(1 - sn * sn);
  return 0.5 * (s.front + s.back) + 0.5 * (s.front - s.back) * cs + smooth(0.02, 0.90, cs) * breastHeight(x, y);
}
// ---------- 通用：面料材质 ----------
const WEAR_TINT = { lace: [0.055, 0.052, 0.061], laceWhite: [0.88, 0.855, 0.845], satin: [0.075, 0.070, 0.082], latex: [0.045, 0.042, 0.050] };
function wearMaterial(kind, tintArr, opts = {}) {
  const lace = kind === 'lace';
  const uniforms = {
    edgeTexture: { value: edgeTexture }, inspectionLight,
    weave: { value: opts.map || wardrobe.stockings[3].map },
    repeat: { value: new THREE.Vector2(...(opts.repeat || [3.4, 3.4])) },
    tint: { value: new THREE.Color(...tintArr) },
    sheen: { value: opts.sheen ?? 1 },
    alphaCut: { value: opts.alphaCut ?? 0.030 },
    alphaMul: { value: opts.alphaMul ?? 1.35 },
    baseAlpha: { value: opts.baseAlpha ?? 0.34 },
    gloss: { value: opts.gloss ?? 0.30 },
    trim: { value: opts.trim ?? 1 }
  };
  const mat = new THREE.ShaderMaterial({
    vertexShader,
    uniforms,
    transparent: true, depthWrite: false, side: THREE.DoubleSide,
    fragmentShader: common + `
uniform sampler2D weave; uniform vec2 repeat; uniform vec3 tint;
uniform float sheen,alphaCut,alphaMul,gloss,trim,baseAlpha;
void main(){
 ${lace ? 'float cover=texture2D(weave,vUv*repeat).g;' : 'float cover=1.;'}
 // 弹性饰边：uv.y 贴近边缘时织死（不透明）
 float band1=smoothstep(.055,.022,vUv.y)*trim;
 float band2=smoothstep(.945,.978,vUv.y)*trim*step(.5,trim);
 cover=max(cover,band1*.97);
 if(cover<.012) discard;
 // 情趣面料：薄纱底 + 花纹密处更不透
 float alpha=clamp((baseAlpha+.82*cover)*alphaMul,0.,.985);
 vec3 N=normalize(vNormal),L=keyLight(),V=sightLine();
 float nl=max(dot(N,L),0.);
 vec3 C=tint*(.34+.66*nl);
 vec3 H=normalize(L+V);
 C+=vec3(.62,.58,.54)*pow(max(dot(N,H),0.),28.)*sheen*.55;
 C+=vec3(.30,.30,.32)*pow(max(dot(N,H),0.),6.)*gloss;
 C+=vec3(.09,.11,.13)*pow(max(dot(N,edgeLight()),0.),3.);
 C+=vec3(.06,.06,.07)*(1.-abs(dot(N,V)));
 gl_FragColor=vec4(C,alpha);
}`
  });
  injectShape(mat);
  return mat;
}
// ---------- 通用：贴体补片 ----------
function wearPanel(a0, a1, yBottom, yTop, offset, cols, rows, offFn) {
  return patchGeometry(cols, rows, (u, v) => {
    const a = THREE.MathUtils.lerp(a0, a1, u);
    const yb = typeof yBottom === 'function' ? yBottom(u) : yBottom;
    const yt = typeof yTop === 'function' ? yTop(u) : yTop;
    const y = THREE.MathUtils.lerp(yb, yt, v);
    const off = offset + (offFn ? offFn(u, v) : 0);
    return bodySurfacePoint(a, y, off);
  });
}
function wearRing(y0, y1, offset, cols, rows) {
  return grid(cols, rows, (u, v) => {
    const a = u * TAU;
    const y = THREE.MathUtils.lerp(y0, y1, v);
    return bodySurfacePoint(a, y, offset);
  });
}
// 贴体扁带：沿曲线生成朝向体外的带状补片（比管体更薄、更贴）
function strapRibbon(points, halfWidth, samples = 24) {
  const curve = new THREE.CatmullRomCurve3(points);
  return patchGeometry(2, samples, (u, v) => {
    const p = curve.getPoint(v), t = curve.getTangent(v).normalize();
    const radial = new THREE.Vector3(p.x, 0, p.z);
    if (radial.lengthSq() < 1e-6) radial.set(0, 0, 1);
    radial.normalize();
    const across = new THREE.Vector3().crossVectors(t, radial).normalize().multiplyScalar((u * 2 - 1) * halfWidth);
    return p.clone().add(across);
  });
}
// ============================================================================
// 1. 文胸
// ============================================================================
const braMeshes = [];
const braGroup = new THREE.Group();
body.add(braGroup);
function buildBraMeshes() {
  for (const m of braMeshes) { braGroup.remove(m); m.geometry.dispose(); }
  braMeshes.length = 0;
  const cupMat = wearMaterial('lace', WEAR_TINT.lace, { repeat: [3.0, 3.0], sheen: 1.15, trim: 1, baseAlpha: 0.30 });
  const trimMat = wearMaterial('satin', WEAR_TINT.satin, { sheen: 0.9, gloss: 0.42, trim: 0 });
  for (const side of [-1, 1]) {
    const apex = bustApex(side);
    const bs = Math.max(0.4, SHAPE.bust);
    const RX = 0.268 * Math.sqrt(bs) + 0.012, RY = 0.276 * Math.sqrt(bs) + 0.012;
    // 罩杯：极坐标贴片，边缘自然收成椭圆
    const g = patchGeometry(84, 26, (u, v) => {
      const a = u * TAU, r = v;
      const x = apex.x + Math.cos(a) * RX * r;
      const y = apex.y + Math.sin(a) * RY * r;
      const z = breastSurfaceZ(x, y) + 0.0060 + 0.0075 * r * r;
      return new THREE.Vector3(x, y, z);
    });
    {
      const uv = g.attributes.uv;
      const pos = g.attributes.position;
      for (let id = 0; id < pos.count; id++) uv.setXY(id, pos.getX(id) * 2.2, pos.getY(id) * 2.2);
      uv.needsUpdate = true;
    }
    const cup = new THREE.Mesh(g, cupMat);
    cup.renderOrder = 4;
    braGroup.add(cup); braMeshes.push(cup);
    // 罩杯下缘饰边
    const rim = patchGeometry(84, 4, (u, v) => {
      const a = u * TAU;
      const r = 0.90 + 0.13 * v;
      const x = apex.x + Math.cos(a) * RX * r;
      const y = apex.y + Math.sin(a) * RY * r;
      const z = breastSurfaceZ(x, y) + 0.0060 + 0.0075 * r * r - 0.0016;
      return new THREE.Vector3(x, y, z);
    });
    const rimMesh = new THREE.Mesh(rim, trimMat);
    rimMesh.renderOrder = 4; braGroup.add(rimMesh); braMeshes.push(rimMesh);
    // 肩带
    const top = new THREE.Vector3(apex.x, apex.y + RY * 0.98, breastSurfaceZ(apex.x, apex.y + RY * 0.98) + 0.008);
    const pts = [
      top,
      new THREE.Vector3(side * 0.30, 5.96, 0.22),
      new THREE.Vector3(side * 0.34, 6.22, 0.02),
      new THREE.Vector3(side * 0.31, 6.16, -0.17),
      new THREE.Vector3(side * 0.26, 5.44, -0.31),
      new THREE.Vector3(side * 0.22, 5.03, -0.30)
    ];
    const strapCurve = new THREE.CatmullRomCurve3(pts);
    const strap = new THREE.Mesh(new THREE.TubeGeometry(strapCurve, 64, 0.0155, 10, false), trimMat);
    strap.renderOrder = 4; braGroup.add(strap); braMeshes.push(strap);
  }
  // 下胸围束带
  const bandMesh = new THREE.Mesh(wearRing(4.945, 5.035, 0.0075, 144, 5), cupMat);
  bandMesh.renderOrder = 4;
  braGroup.add(bandMesh); braMeshes.push(bandMesh);
  // 前中蝴蝶结
  const bowMat = trimMat;
  const bow = new THREE.Mesh(new THREE.TorusKnotGeometry(0.019, 0.0055, 48, 8, 2, 3), bowMat);
  bow.position.set(0, 4.985, bodyFrontZ(0, 4.985) + 0.012);
  bow.rotation.set(0.2, 0, Math.PI / 2);
  bow.renderOrder = 4; braGroup.add(bow); braMeshes.push(bow);
  braGroup.visible = false;
}
buildBraMeshes();
// ============================================================================
// 2. 吊带袜带
// ============================================================================
const garterGroup = new THREE.Group();
body.add(garterGroup);
(function buildGarter() {
  const bandMat = wearMaterial('lace', WEAR_TINT.lace, { repeat: [6, 1.5], sheen: 1.0, trim: 1, baseAlpha: 0.52 });
  const strapMat = wearMaterial('satin', WEAR_TINT.satin, { sheen: 0.8, gloss: 0.45, trim: 0 });
  // 腰带
  const belt = new THREE.Mesh(wearRing(3.842, 3.948, 0.0125, 148, 6), bandMat);
  belt.renderOrder = 3; garterGroup.add(belt);
  const legSurf = (theta, side, y, off) => {
    const p = saddleRail(theta, side, y);
    const c = legCenter(y, side);
    const nx = p.x - c.x, nz = p.z - c.z, n = Math.hypot(nx, nz) || 1;
    return new THREE.Vector3(p.x + nx / n * off, p.y, p.z + nz / n * off);
  };
  for (const side of [-1, 1]) {
    // 大腿袜口环（实心缎面）
    const ring = grid(96, 5, (u, v) => {
      const theta = u * TAU;
      const y = THREE.MathUtils.lerp(2.486, 2.574, v);
      return legSurf(theta, side, y, 0.0125);
    });
    const ringMesh = new THREE.Mesh(ring, strapMat);
    ringMesh.renderOrder = 3; garterGroup.add(ringMesh);
    // 3 条吊带：前侧 / 外侧 / 后侧，整条路径都取腿面，绝不穿体
    for (const theta of [0.92, 0.10, -0.92]) {
      const pts = [];
      for (let k = 0; k <= 10; k++) {
        const y = THREE.MathUtils.lerp(3.868, 2.560, k / 10);
        pts.push(legSurf(theta, side, y, 0.024));
      }
      const strap = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 40, 0.0120, 8, false), strapMat);
      strap.renderOrder = 5; garterGroup.add(strap);
      const lower = legSurf(theta, side, 2.556, 0.024);
      const clip = new THREE.Mesh(new THREE.BoxGeometry(0.032, 0.032, 0.012), metalMaterial());
      clip.position.copy(lower);
      clip.lookAt(lower.clone().add(new THREE.Vector3(side * 0.4, 0, 0.9)));
      clip.renderOrder = 5; garterGroup.add(clip);
    }
  }
  garterGroup.visible = false;
})();
// ============================================================================
// 3. 金属材质（夹扣 / 饰环）
// ============================================================================
function metalMaterial() {
  const m = new THREE.ShaderMaterial({
    vertexShader,
    uniforms: { edgeTexture: { value: edgeTexture }, inspectionLight },
    fragmentShader: common + `
uniform vec3 metalTint;
void main(){
 vec3 N=normalize(vNormal),L=keyLight(),V=sightLine();
 float nl=max(dot(N,L),0.);
 vec3 H=normalize(L+V);
 vec3 C=vec3(.60,.60,.64)*(.22+.62*nl);
 C+=vec3(1.,.97,.93)*pow(max(dot(N,H),0.),110.)*2.3;
 C+=vec3(.42,.46,.54)*pow(1.-max(dot(N,V),0.),3.2);
 C+=vec3(.24,.22,.20)*max(dot(N,edgeLight()),0.);
 gl_FragColor=vec4(min(C,vec3(1.4)),1.);
}`
  });
  m.uniforms.metalTint = { value: 1 };
  injectShape(m);
  return m;
}
// ============================================================================
// 4. 内裤（开裆 / 丁字）
// ============================================================================
const pantyGroup = new THREE.Group();
body.add(pantyGroup);
const pantyPieces = { open: new THREE.Group(), thong: new THREE.Group() };
pantyGroup.add(pantyPieces.open, pantyPieces.thong);
(function buildPanties() {
  const laceMat = wearMaterial('lace', WEAR_TINT.lace, { repeat: [7, 4], sheen: 1.05, trim: 1, baseAlpha: 0.94, alphaMul: 1.02 });
  const trimMat = wearMaterial('satin', WEAR_TINT.satin, { sheen: .85, gloss: .4, trim: 0 });
  // ---- 开裆：前片在会阴上方截断，臀部完整，跨下无布 ----
  const openBottom = u => {
    const a = Math.abs((u - 0.5) * TAU);
    if (a < 0.68) return 3.616 + 0.130 * Math.pow(a / 0.68, 1.7);
    if (a < 1.52) return THREE.MathUtils.lerp(3.746, 3.664, (a - 0.68) / 0.84);
    return THREE.MathUtils.lerp(3.664, 3.182, smooth(1.52, Math.PI, a));
  };
  const open = new THREE.Mesh(patchGeometry(180, 22, (u, v) => {
    const a = (u - 0.5) * TAU;
    const yb = openBottom(u), yt = 3.918 - 0.006 * Math.cos(a);
    const y = THREE.MathUtils.lerp(yb, yt, v);
    return bodySurfacePoint(a, y, 0.0085 + 0.0022 * Math.sin(Math.PI * v));
  }), laceMat);
  open.renderOrder = 3;
  pantyPieces.open.add(open);
  // 腰头
  const waistOpen = new THREE.Mesh(wearRing(3.898, 3.944, 0.0105, 150, 4), trimMat);
  waistOpen.renderOrder = 3;
  pantyPieces.open.add(waistOpen);
  // ---- 丁字：前片 + 细裆带 + 后缝细带 ----
  const thongFront = new THREE.Mesh(patchGeometry(70, 14, (u, v) => {
    const a = (u - 0.5) * 1.06;
    const yb = 3.678 + 0.086 * Math.pow(Math.abs(u - 0.5) * 2, 1.8);
    const y = THREE.MathUtils.lerp(yb, 3.916, v);
    return bodySurfacePoint(a, y, 0.0085);
  }), laceMat);
  thongFront.renderOrder = 3;
  pantyPieces.thong.add(thongFront);
  const thongStrip = new THREE.Mesh(patchGeometry(16, 26, (u, v) => {
    const x = (u - 0.5) * (0.040 - 0.014 * v);
    const y = THREE.MathUtils.lerp(3.676, 3.286, v);
    const z = frontZ(x, y) + 0.0018 + vulvaBump(x, y) + 0.0045;
    return new THREE.Vector3(x, y, z);
  }), laceMat);
  thongStrip.renderOrder = 3;
  pantyPieces.thong.add(thongStrip);
  const thongBack = new THREE.Mesh(patchGeometry(14, 22, (u, v) => {
    const a = Math.PI + (u - 0.5) * 0.20;
    const y = THREE.MathUtils.lerp(3.30, 3.912, v);
    return bodySurfacePoint(a, y, 0.0080);
  }), laceMat);
  thongBack.renderOrder = 3;
  pantyPieces.thong.add(thongBack);
  const waistThong = new THREE.Mesh(wearRing(3.898, 3.944, 0.0105, 150, 4), trimMat);
  waistThong.renderOrder = 3;
  pantyPieces.thong.add(waistThong);
  pantyPieces.open.visible = false;
  pantyPieces.thong.visible = false;
})();
// ============================================================================
// 5. 连裤袜开裆（着色器裁切，可逆，不动破损遮罩）
// ============================================================================
for (const leg of legs) {
  const m = leg.cloth.material;
  if (m.fragmentShader.indexOf('crotchOpen') >= 0) continue;
  m.uniforms.crotchOpen = { value: 0 };
  m.fragmentShader = 'uniform float crotchOpen;\n' + m.fragmentShader.replace('void main(){', `void main(){
 float cAng=atan(vLocal.x,vLocal.y-3.400);
 float cWob=1.+.11*sin(cAng*3.1+1.2)+.065*sin(cAng*5.7-2.0)+.04*sin(cAng*9.3+.4);
 float crotchMask=1.-smoothstep(.52,1.00,length(vec2(vLocal.x/.222,(vLocal.y-3.400)/.232))/cWob);
 if(crotchOpen*crotchMask>.26 && vLocal.z>.02) discard;`);
  m.needsUpdate = true;
}
// 开裆处袜料被裁掉，投影也随之消失
for (const leg of legs) {
  const sm = leg.skin.material;
  if (sm.fragmentShader.indexOf('crotchCut') >= 0) continue;
  sm.uniforms.crotchOpen = leg.cloth.material.uniforms.crotchOpen;
  sm.fragmentShader = 'uniform float crotchOpen;\nfloat crotchCut(vec3 p){\n float a=atan(p.x,p.y-3.400);\n float wob=1.+.11*sin(a*3.1+1.2)+.065*sin(a*5.7-2.0)+.04*sin(a*9.3+.4);\n return 1.-smoothstep(.52,1.00,length(vec2(p.x/.222,(p.y-3.400)/.232))/wob);\n}\n'
    + sm.fragmentShader.replace('yarnShadow(baseN,L)', 'yarnShadow(baseN,L)*(1.-crotchOpen*crotchCut(vLocal))');
  sm.needsUpdate = true;
}
// ============================================================================
// 6. 饰品：乳环、阴蒂环
// ============================================================================
const jewelGroup = new THREE.Group();
body.add(jewelGroup);
const jewelMeshes = [];
function buildJewelryMeshes() {
  for (const m of jewelMeshes) { jewelGroup.remove(m); m.geometry.dispose(); }
  jewelMeshes.length = 0;
  const metal = metalMaterial();
  for (const side of [-1, 1]) {
    const a = bustApex(side);
    const z = breastSurfaceZ(a.x, a.y) + 0.010;
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.023, 0.0034, 10, 26), metal);
    ring.position.set(a.x, a.y + 0.004, z);
    ring.rotation.set(0.22 * side, 0, 0);
    jewelGroup.add(ring); jewelMeshes.push(ring);
    const bead = new THREE.Mesh(new THREE.SphereGeometry(0.0062, 12, 10), metal);
    bead.position.set(a.x, a.y - 0.020, z + 0.004);
    jewelGroup.add(bead); jewelMeshes.push(bead);
  }
  // 阴蒂环
  const cz = frontZ(0, 3.487) + vulvaBump(0, 3.487) + 0.0075;
  const clitRing = new THREE.Mesh(new THREE.TorusGeometry(0.0155, 0.0026, 10, 22), metal);
  clitRing.position.set(0, 3.484, cz);
  clitRing.rotation.set(Math.PI * 0.5 - 0.30, 0, 0);
  jewelGroup.add(clitRing); jewelMeshes.push(clitRing);
  jewelGroup.visible = false;
}
buildJewelryMeshes();
// ============================================================================
// 7. 阴毛（程序化笔触贴图）
// ============================================================================
const pubicHair = (() => {
  const size = 512, canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, size, size);
  let seed = 91733;
  const rnd = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; };
  for (let i = 0; i < 1500; i++) {
    const px = rnd() * size, py = rnd() * size;
    // 中心更密，边缘稀疏
    const dx = (px / size - 0.5) * 2, dy = (py / size - 0.55) * 2;
    const d = Math.hypot(dx * 0.92, dy);
    if (rnd() > Math.max(0, 1.05 - d * 0.92)) continue;
    const angle = Math.PI * 0.5 + (rnd() - 0.5) * 1.5 + dx * 0.55;
    const len = 7 + rnd() * 13;
    const ex = px + Math.cos(angle) * len, ey = py + Math.sin(angle) * len;
    const bend = (rnd() - 0.5) * 9;
    const tone = Math.round(26 + rnd() * 30);
    ctx.strokeStyle = 'rgba(' + tone + ',' + Math.round(tone * 0.75) + ',' + Math.round(tone * 0.66) + ',' + (0.55 + rnd() * 0.45).toFixed(3) + ')';
    ctx.lineWidth = 0.9 + rnd() * 1.5;
    ctx.beginPath();
    ctx.moveTo(px, py);
    ctx.quadraticCurveTo(px + Math.cos(angle) * len * 0.5 - bend, py + Math.sin(angle) * len * 0.5 + bend, ex, ey);
    ctx.stroke();
  }
  const map = new THREE.CanvasTexture(canvas);
  const mat = new THREE.ShaderMaterial({
    vertexShader,
    uniforms: { edgeTexture: { value: edgeTexture }, inspectionLight, hairMap: { value: map } },
    transparent: true, depthWrite: false, side: THREE.DoubleSide,
    fragmentShader: common + `
void main(){
 // 程序化点刺：三层噪声叠出毛囊密度，避免贴图在该尺度下欠采样
 vec2 p=vLocal.xy;
 float f1=noise(p*248.), f2=noise(p*497.+11.3), f3=noise(p*121.+5.7);
 float d=f1*.52+f2*.30+f3*.18;
 vec2 q=vec2(vLocal.x/.148,(vLocal.y-3.752)/.176);
 float region=1.-smoothstep(.66,1.02,length(q));
 float a=smoothstep(.55,.76,d)*region;
 if(a<.12) discard;
 vec3 N=normalize(vNormal),L=keyLight(),V=sightLine();
 vec3 C=vec3(.052,.036,.030)*(.48+.95*max(dot(N,L),0.));
 C+=vec3(.11,.10,.10)*pow(1.-max(dot(N,V),0.),3.2);
 gl_FragColor=vec4(C,clamp(a,0.,.94));
}`
  });
  injectShape(mat);
  const g = patchGeometry(56, 62, (u, v) => {
    const x = THREE.MathUtils.lerp(-0.152, 0.152, u);
    const y = THREE.MathUtils.lerp(3.572, 3.905, v);
    const rim = Math.min(1 - Math.pow(Math.abs(u * 2 - 1), 5), 1 - Math.pow(Math.abs(v * 2 - 1), 5));
    const z = frontZ(x, y) + 0.0032 + vulvaBump(x, y) * 0.40 * smooth(0, 0.3, rim) + 0.003 * smooth(0.2, 1, rim);
    return new THREE.Vector3(x, y, z);
  });
  const mesh = new THREE.Mesh(g, mat);
  mesh.renderOrder = 2;
  body.add(mesh);
  return mesh;
})();
pubicHair.visible = false;
