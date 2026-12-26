'use strict';
/* ============================================================================
   Filament 扩展 · 第二层：躯干（肚脐→胸部→肩颈）、脚、仿真性器官
   ----------------------------------------------------------------------------
   躯干由单张网格接管原腹部：腹直肌/脐窝/乳量全部是同一条连续曲面上的位移，
   没有拼接缝。胸部是高度场（与原站臀部/腹部同一手法），随身材参数实时改变。
   ========================================================================== */
// ---------- 1. 截面（y, 半宽, 前, 后） ----------
const upperSections = [
  [torsoMeshTop, 0.515, 0.385, -0.290],
  [4.50, 0.512, 0.381, -0.288],
  [4.66, 0.514, 0.374, -0.290],
  [4.82, 0.524, 0.363, -0.296],
  [4.98, 0.542, 0.348, -0.304],
  [5.14, 0.606, 0.331, -0.312],
  [5.30, 0.640, 0.312, -0.320],
  [5.46, 0.678, 0.292, -0.326],
  [5.62, 0.722, 0.270, -0.328],
  [5.78, 0.768, 0.248, -0.326],
  [5.92, 0.812, 0.226, -0.318],
  [6.04, 0.846, 0.204, -0.308],
  [6.14, 0.852, 0.186, -0.294],
  [6.22, 0.784, 0.173, -0.278],
  [6.30, 0.548, 0.160, -0.256],
  [6.38, 0.396, 0.147, -0.230],
  [6.46, 0.232, 0.137, -0.212],
  [6.56, 0.198, 0.133, -0.206],
  [6.72, 0.194, 0.131, -0.204],
  [6.86, 0.192, 0.130, -0.203]
];
const upperSlopes = curveSlopes(upperSections);
const UPPER_TOP = 6.86;
function upperSection(y) {
  return {
    width: sampleCurve(upperSections, upperSlopes, y, 1),
    front: sampleCurve(upperSections, upperSlopes, y, 2),
    back: sampleCurve(upperSections, upperSlopes, y, 3)
  };
}
// ---------- 2. 胸部高度场 ----------
const BUST = { spread: 0.278, apex: 5.145 };
function bustSpread(b) { return BUST.spread + 0.032 * (b - 1); }
function bustApex(side) {
  const b = Math.max(0.4, SHAPE.bust);
  return { x: side * bustSpread(b), y: BUST.apex - 0.055 * SHAPE.sag * b };
}
function breastHeight(x, y) {
  const b = Math.max(0.4, SHAPE.bust);
  const A = 0.246 * b;
  const rx = 0.268 * Math.sqrt(b) + 0.012;
  const ry = 0.286 * Math.sqrt(b) + 0.014;
  let h = 0;
  for (const side of [-1, 1]) {
    const cx = side * bustSpread(b);
    const cy = BUST.apex - 0.055 * SHAPE.sag * b;
    const belowRaw = y > cy;
    let dy = y - cy;
    dy *= belowRaw ? 0.88 : 1.18;
    const dx = (x - cx) / rx, dyy = dy / ry;
    const rr = dx * dx + dyy * dyy;
    if (rr >= 1) continue;
    // 真实乳房剖面：乳头上方平顺、中段快速转折、根部圆滑归零（无硬边）
    const u = Math.sqrt(rr);
    const below = smooth(-1, 1, (dy / ry));
    let dome = (1 - smooth(0.05, 0.97, u)) * (1 + (below - 0.20) * 0.13);
    dome = Math.max(0, dome);
    const r = Math.hypot((x - cx) * 0.94, (y - cy) * 1.12);
    const plateau = 0.0075 * b * Math.exp(-Math.pow((r - 0.070) / 0.030, 2));
    const tip = 0.0175 * b * Math.exp(-Math.pow(r / 0.047, 2));
    h = Math.max(h, A * dome + plateau + tip);
  }
  return h;
}
function nippleMasks(x, y) {
  let nip = 0, are = 0;
  for (const side of [-1, 1]) {
    const a = bustApex(side);
    const r = Math.hypot((x - a.x) * 0.94, (y - a.y) * 1.12);
    nip = Math.max(nip, 1 - smooth(0.014, 0.042, r));
    are = Math.max(are, 1 - smooth(0.048, 0.086, r));
  }
  return [nip, are];
}
// ---------- 3. 连续躯干网格（肚脐→颈根） ----------
const UT_COLS = 216, UT_ROWS = 176;
function upperChart(v) {
  // 肚脐附近加密：腹部细节靠拓扑密度支撑
  if (v < 0.13) return THREE.MathUtils.lerp(lowerAbdomenY, 4.10, v / 0.13);
  if (v < 0.26) return THREE.MathUtils.lerp(4.10, 4.34, (v - 0.13) / 0.13);
  if (v < 0.44) return THREE.MathUtils.lerp(4.34, 4.94, (v - 0.26) / 0.18);
  if (v < 0.62) return THREE.MathUtils.lerp(4.94, 5.60, (v - 0.44) / 0.18);
  if (v < 0.80) return THREE.MathUtils.lerp(5.60, 6.16, (v - 0.62) / 0.18);
  return THREE.MathUtils.lerp(6.16, UPPER_TOP, (v - 0.80) / 0.20);
}
const upperGeometry = grid(UT_COLS, UT_ROWS, (u, v) => {
  const y = upperChart(v), a = (u - 0.5) * TAU;
  const sn = Math.sin(a), cs = Math.cos(a);
  const { width, front, back } = upperSection(y);
  const x = width * sn;
  const pz = 0.5 * (front + back) + 0.5 * (front - back) * cs;
  const face = smooth(0.06, 0.89, cs);
  // 腹部（与原站同一组隆起）
  const dy = y - navelHeight, dx = x - 0.085 * dy;
  const relief = smooth(lowerAbdomenY, navelHeight + 0.06, y);
  const ax = Math.abs(x), rise = smooth(-0.115, 0.755, dy), belly = gauss(dy, 0.315, 0.48);
  const rectus = 0.025 * gauss(ax, 0.12 + 0.052 * rise, 0.125 + 0.030 * rise) * belly;
  const midline = 0.0065 * gauss(x, 0.004 * Math.sin(5 * y), 0.043) * gauss(dy, 0.365, 0.37);
  const tendinous = 0.007 * gauss(dy, 0.475 + 0.13 * ax, 0.040) * gauss(ax, 0.16, 0.12);
  const oblique = 0.021 * gauss(ax, 0.34 + 0.12 * rise, 0.128) * gauss(dy, 0.275, 0.39);
  const furrow = 0.009 * gauss(ax, 0.265 + 0.074 * rise, 0.060) * gauss(dy, 0.325, 0.35);
  const abdominalPlane = 0.016 * gauss(dy, 0.025, 0.29) * gauss(x, 0, 0.28) + rectus - midline - tendinous + oblique - furrow;
  const pocketWidth = 0.015 + 0.008 * smooth(-0.026, 0.021, dy);
  const hollow = 0.026 * gauss(dx, 0, 0.032) * gauss(dy, 0, 0.049)
    + 0.023 * gauss(dx, 0, pocketWidth) * Math.exp(-Math.pow((dy - 0.005) / 0.029, 4));
  const lidY = 0.026 - 0.009 * Math.pow(dx / 0.030, 2) + 0.07 * dx;
  const hood = 0.010 * gauss(dx, 0.001, 0.031) * gauss(dy, lidY, 0.0085);
  const lowerFold = 0.010 * gauss(dx, -0.002, 0.012) * gauss(dy, -0.014, 0.014);
  const abdomen = face * (relief * abdominalPlane - hollow + hood + lowerFold);
  // 胸部与斜方肌
  const bust = breastHeight(x, y);
  const trap = 0.016 * gauss(y, 6.30, 0.085) * smooth(0.25, 0.96, Math.abs(sn));
  return new THREE.Vector3(x, y, pz + abdomen + face * bust + face * trap);
});
{
  const count = (UT_COLS + 1) * (UT_ROWS + 1);
  const mask = new Float32Array(count * 2);
  const band = new Float32Array(count);
  const pos = upperGeometry.attributes.position, uv = upperGeometry.attributes.uv;
  for (let j = 0; j <= UT_ROWS; j++) for (let i = 0; i <= UT_COLS; i++) {
    const id = j * (UT_COLS + 1) + i;
    const x = pos.getX(id), y = pos.getY(id);
    const [nip, are] = nippleMasks(x, y);
    mask[2 * id] = nip; mask[2 * id + 1] = are;
    const az = (i / UT_COLS - 0.5) * TAU;
    uv.setXY(id, 0.5 + az / TAU, (y - lowerAbdomenY) / 1.72);
    // 与裙子腰头之间的距离，用于腹部的接触阴影
    const zz = pos.getZ(id) - dressHull.centerZ;
    const radius = Math.hypot(x, zz) || 1;
    band[id] = y - waistbandTop(x / radius, zz / radius);
  }
  upperGeometry.setAttribute('bustMask', new THREE.BufferAttribute(mask, 2));
  upperGeometry.setAttribute('heightAboveBand', new THREE.BufferAttribute(band, 1));
  uv.needsUpdate = true;
}
const upperVertex = vertexShader
  .replace('varying vec2 vUv;', 'attribute vec2 bustMask; attribute float heightAboveBand; varying vec2 vBust; varying float beltDistance; varying vec2 vUv;')
  .replace('vUv=uv;', 'vUv=uv; vBust=bustMask; beltDistance=heightAboveBand;');
const upperTorsoMaterial = new THREE.ShaderMaterial({
  vertexShader: upperVertex,
  uniforms: { ...skinUniforms(5, 0.42, 0.58), edgeTexture: { value: edgeTexture }, inspectionLight, navelY: { value: navelHeight } },
  fragmentShader: common + skinLayers + torsoLight + `
uniform float navelY;
varying vec2 vBust;
varying float beltDistance;
void main(){
 vec3 N=normalize(vNormal);
 float angle=(vUv.x-.5)*tau,front=smoothstep(.20,.90,cos(angle));
 float dy=vLocal.y-navelY,dx=vLocal.x-.085*dy;
 float hollow=bell(dx,0.,.021)*bell(dy,.004,.031)*front;
 float lidY=.026-.009*(dx/.030)*(dx/.030)+.07*dx;
 float innerFold=bell(dx,.001,.022)*bell(dy,lidY-.010,.0065)*front;
 float warmth=.13*front*bell(dy,.005,.27)+.26*hollow-.15*(1.-front);
 float golden=.15+.32*abs(sin(angle))+.16*bell(dy,-.115,.12);
 // 乳晕/乳头
 float areola=smoothstep(.10,.52,vBust.y);
 float nipple=smoothstep(.42,1.,vBust.x);
 warmth+=.20*areola-.02*smoothstep(4.9,5.9,vLocal.y);
 golden+=.10*smoothstep(5.5,6.4,vLocal.y);
 SkinLayer skin=sampleSkin(N,warmth,golden,-.016+.030*nipple);
 skin.color-=vec3(.034,.056,.049)*hollow;
 // 大块躯干上纹理法线经高光放大成横向条带：压制高频，补一层低频斑驳
 skin.normal=normalize(mix(skin.normal,N,.78));
 vec3 baseTone=vec3(.930,.748,.662)*(.950+.085*(noise(vLocal.xy*3.4)*.6+noise(vLocal.zy*8.1)*.4));
 skin.color=mix(skin.color,baseTone,.72);
 skin.roughness=clamp(skin.roughness+.04,.42,.70);
 vec3 color=illuminateSkin(skin,0.,1.-.26*hollow-.18*innerFold-.08*nipple);
 float lit=clamp(dot(N,normalize(vec3(-.73,.52,.87)))*.44+.64,0.,1.10);
 color=mix(color,vec3(.452,.238,.222)*lit*1.05,areola*.52);
 color=mix(color,vec3(.372,.176,.168)*lit,nipple*.44);
 color=lightTorso(color,skin.normal);
 float underCloth=mix(hemLight(vLocal),1.,smoothstep(-.072,-.008,beltDistance));
 gl_FragColor=vec4(color*underCloth,1.);
}`
});
injectShape(upperTorsoMaterial);
const syntheticArmParts = [];
const upperTorso = new THREE.Mesh(upperGeometry, upperTorsoMaterial); syntheticArmParts.push(upperTorso);
body.add(upperTorso);
upperBody.visible = false;
// ---------- 4. 脚 ----------
const footSections = [
  [-0.255, 0.088, 0.010, -0.300],
  [-0.185, 0.112, 0.048, -0.313],
  [-0.100, 0.134, 0.040, -0.316],
  [-0.010, 0.146, 0.006, -0.316],
  [0.085, 0.146, -0.078, -0.316],
  [0.190, 0.142, -0.128, -0.314],
  [0.300, 0.124, -0.176, -0.310],
  [0.372, 0.092, -0.222, -0.300],
  [0.404, 0.052, -0.252, -0.286]
];
const footSlopes = curveSlopes(footSections);
function limbMaterial(tiles, ox, oy, warm) {
  const m = new THREE.ShaderMaterial({
    vertexShader,
    uniforms: { ...skinUniforms(tiles, ox, oy), edgeTexture: { value: edgeTexture }, inspectionLight, limbWarm: { value: warm } },
    fragmentShader: common + skinLayers + torsoLight + `
uniform float limbWarm;
void main(){
 vec3 N=normalize(vNormal);
 SkinLayer skin=sampleSkin(N,limbWarm,.14,.014);
 vec3 C=illuminateSkin(skin,0.,1.);
 C=lightTorso(C,N);
 gl_FragColor=vec4(C,1.);
}`
  });
  injectShape(m);
  return m;
}
const syntheticFootParts = [];
for (const side of [-1, 1]) {
  const g = grid(72, 60, (u, v) => {
    const a = u * TAU;
    const z = THREE.MathUtils.lerp(footSections[0][0], footSections.at(-1)[0], v);
    const w = sampleCurve(footSections, footSlopes, z, 1);
    const top = sampleCurve(footSections, footSlopes, z, 2);
    const bot = sampleCurve(footSections, footSlopes, z, 3);
    const mid = 0.5 * (top + bot), half = 0.5 * (top - bot);
    const arch = 0.018 * gauss(z, -0.02, 0.13) * Math.max(0, -Math.cos(a));
    const bx = side * (0.470 + 0.014 * smooth(0, 1, v));
    return new THREE.Vector3(bx + w * Math.sin(a), mid + half * Math.cos(a) + arch, z);
  }, 0);
  const uv = g.attributes.uv;
  for (let j = 0; j <= 60; j++) for (let i = 0; i <= 72; i++) uv.setXY(j * 73 + i, i / 72, j / 60);
  uv.needsUpdate = true;
  const footMesh = new THREE.Mesh(g, limbMaterial(3, side < 0 ? 0.23 : 0.78, side < 0 ? 0.64 : 0.17, 0.12));
  body.add(footMesh); syntheticFootParts.push(footMesh);
}
// ---------- 4b. 手臂与手（真实比例：肩 6.09 → 肘 4.24 → 腕 3.42） ----------
const ARM_STATIONS = [
  // y,     x,     z,     r
  [6.090, 0.600, -0.010, 0.106],
  [5.900, 0.652,  0.004, 0.094],
  [5.620, 0.690,  0.018, 0.084],
  [5.260, 0.712,  0.028, 0.076],
  [4.860, 0.724,  0.036, 0.070],
  [4.480, 0.730,  0.046, 0.065],
  [4.240, 0.732,  0.056, 0.062],
  [4.020, 0.736,  0.068, 0.066],
  [3.780, 0.744,  0.086, 0.058],
  [3.580, 0.750,  0.104, 0.046],
  [3.430, 0.752,  0.118, 0.038]
];
function armStation(v) {
  const t = clamp(v, 0, 1) * (ARM_STATIONS.length - 1);
  const i = Math.min(ARM_STATIONS.length - 2, Math.floor(t)), f = t - i;
  const a = ARM_STATIONS[i], b2 = ARM_STATIONS[i + 1];
  return {
    y: a[0] + (b2[0] - a[0]) * f,
    x: a[1] + (b2[1] - a[1]) * f,
    z: a[2] + (b2[2] - a[2]) * f,
    r: a[3] + (b2[3] - a[3]) * f
  };
}
for (const side of [-1, 1]) {
  const armGeo = grid(30, 26, (u, v) => {
    const p = armStation(v), a = u * TAU;
    // 上臂略扁（前后薄）、前臂近圆
    const flat = 0.90 + 0.10 * smooth(0.55, 1.0, v);
    return new THREE.Vector3(
      side * (p.x + Math.cos(a) * p.r),
      p.y,
      p.z + Math.sin(a) * p.r * flat
    );
  });
  const uvA = armGeo.attributes.uv;
  for (let j = 0; j <= 26; j++) for (let i = 0; i <= 30; i++) {
    uvA.setXY(j * 31 + i, i / 30, (armStation(j / 26).y - 3.2) / 3.0);
  }
  uvA.needsUpdate = true;
  const armMesh = new THREE.Mesh(armGeo, limbMaterial(3, side < 0 ? 0.31 : 0.69, 0.52, 0.10));
  body.add(armMesh); syntheticArmParts.push(armMesh);
  // 手：掌 + 指块 + 拇指
  const wrist = armStation(1);
  const handParts = [
    [side * (wrist.x - 0.004), 3.300, wrist.z + 0.020, 0.036, 0.090, 0.026, 0.02],
    [side * (wrist.x - 0.004), 3.128, wrist.z + 0.030, 0.031, 0.078, 0.022, 0.10],
    [side * (wrist.x - 0.046), 3.336, wrist.z + 0.026, 0.017, 0.040, 0.017, 0.16]
  ];
  for (const [hx, hy, hz, rx, ry, rz, warm] of handParts) {
    const g = new THREE.SphereGeometry(1, 22, 16);
    const uvH = g.attributes.uv, posH = g.attributes.position, n = posH.count;
    for (let i = 0; i < n; i++) uvH.setXY(i, 0.5 + Math.atan2(posH.getX(i), posH.getZ(i)) / TAU, (posH.getY(i) + 1) * 0.5);
    uvH.needsUpdate = true;
    const m = new THREE.Mesh(g, limbMaterial(3, side < 0 ? 0.31 : 0.69, 0.52, warm));
    m.position.set(hx, hy, hz);
    m.scale.set(rx, ry, rz);
    body.add(m); syntheticArmParts.push(m);
  }
}
// ---------- 4c. 头部与长发 ----------
const syntheticHeadParts = [];
const HEAD_C = { x: 0, y: 7.045, z: -0.012 };
{
  // 颅骨
  const skull = new THREE.Mesh(new THREE.SphereGeometry(1, 40, 28), limbMaterial(3, 0.44, 0.22, 0.16));
  skull.position.set(HEAD_C.x, HEAD_C.y, HEAD_C.z);
  skull.scale.set(0.344, 0.474, 0.368);
  body.add(skull); syntheticHeadParts.push(skull);
  // 下颌与颈部过渡
  const jaw = new THREE.Mesh(new THREE.SphereGeometry(1, 32, 22), limbMaterial(3, 0.44, 0.22, 0.20));
  jaw.position.set(0, 6.770, 0.086);
  jaw.scale.set(0.268, 0.206, 0.238);
  body.add(jaw); syntheticHeadParts.push(jaw);
  // 克制的五官：眼白/虹膜/瞳孔、眉、鼻、唇、耳。全部使用简单漫反射着色，
  // 避免大尺度贴图在近景产生塑料感；脸朝 +Z。
  function facialMaterial(r, g, b, gloss = 0.12) {
    const m = new THREE.ShaderMaterial({
      vertexShader,
      uniforms: { edgeTexture: { value: edgeTexture }, inspectionLight, tint: { value: new THREE.Color(r, g, b) }, gloss: { value: gloss } },
      fragmentShader: common + `
uniform vec3 tint; uniform float gloss;
void main(){
 vec3 N=normalize(vNormal),L=keyLight(),V=sightLine();
 float nl=max(dot(N,L),0.);
 vec3 H=normalize(L+V);
 vec3 C=tint*(.32+.68*nl);
 C+=vec3(.36,.34,.31)*pow(max(dot(N,H),0.),42.)*gloss;
 C+=tint*.10*pow(1.-max(dot(N,V),0.),2.);
 gl_FragColor=vec4(C,1.);
}`
    });
    injectShape(m);
    return m;
  }
  const faceSkin = limbMaterial(3, 0.44, 0.22, 0.17);
  const eyeWhite = facialMaterial(0.72, 0.70, 0.66, 0.22);
  const irisMat = facialMaterial(0.105, 0.062, 0.042, 0.32);
  const pupilMat = facialMaterial(0.012, 0.009, 0.008, 0.38);
  const lipMat = facialMaterial(0.43, 0.175, 0.165, 0.20);
  const mouthMat = facialMaterial(0.12, 0.045, 0.040, 0.02);
  const browMat = facialMaterial(0.070, 0.043, 0.031, 0.04);
  function faceEllipsoid(mat, x, y, z, sx, sy, sz) {
    const mesh = new THREE.Mesh(new THREE.SphereGeometry(1, 24, 16), mat);
    mesh.position.set(x, y, z); mesh.scale.set(sx, sy, sz);
    body.add(mesh); syntheticHeadParts.push(mesh); return mesh;
  }
  for (const side of [-1, 1]) {
    // 眼球略向内收，虹膜不做夸张大眼
    faceEllipsoid(eyeWhite, side * 0.152, 7.100, 0.323, 0.058, 0.021, 0.011);
    faceEllipsoid(irisMat, side * 0.148, 7.100, 0.335, 0.022, 0.019, 0.006);
    faceEllipsoid(pupilMat, side * 0.148, 7.100, 0.340, 0.0095, 0.010, 0.004);
    faceEllipsoid(eyeWhite, side * 0.142, 7.106, 0.344, 0.0035, 0.0035, 0.0025);
    // 上眼睑细线
    const lid = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3([
      new THREE.Vector3(side * 0.096, 7.101, 0.331),
      new THREE.Vector3(side * 0.150, 7.124, 0.334),
      new THREE.Vector3(side * 0.208, 7.103, 0.318)
    ]), 14, 0.0042, 6, false), faceSkin);
    body.add(lid); syntheticHeadParts.push(lid);
    // 眉毛：短而细的椭圆，不延伸到发际线
    faceEllipsoid(browMat, side * 0.152, 7.178, 0.318, 0.061, 0.0045, 0.0055);
    faceEllipsoid(faceSkin, side * 0.339, 7.015, -0.010, 0.030, 0.054, 0.021);
  }
  // 鼻梁、鼻头、鼻翼、鼻孔
  faceEllipsoid(faceSkin, 0, 6.995, 0.348, 0.024, 0.083, 0.027);
  faceEllipsoid(faceSkin, 0, 6.905, 0.382, 0.038, 0.026, 0.033);
  for (const side of [-1, 1]) {
    faceEllipsoid(faceSkin, side * 0.041, 6.892, 0.366, 0.023, 0.018, 0.025);
    faceEllipsoid(mouthMat, side * 0.036, 6.881, 0.384, 0.0075, 0.0040, 0.0040);
  }
  // 上下唇与唇缝
  faceEllipsoid(lipMat, 0, 6.790, 0.330, 0.074, 0.007, 0.010);
  faceEllipsoid(lipMat, 0, 6.768, 0.331, 0.074, 0.010, 0.012);
  faceEllipsoid(mouthMat, 0, 6.779, 0.338, 0.071, 0.0018, 0.0030);
  // 长发：发壳（面部按单位球坐标裁掉）+ 背后垂发表面
  const hairMat = new THREE.ShaderMaterial({
    vertexShader,
    uniforms: { edgeTexture: { value: edgeTexture }, inspectionLight, hairTint: { value: new THREE.Color(0.118, 0.074, 0.052) } },
    fragmentShader: common + `
uniform vec3 hairTint;
void main(){
 // 面部开口：单位球坐标前方的下半区不生成头发
 // 不做面部裁孔：发壳整体后移，前额由刘海覆盖
 float strand=0.5+0.5*sin(vUv.x*430.+sin(vUv.y*26.)*3.1);
 float strand2=0.5+0.5*sin(vUv.x*167.+1.7+sin(vUv.y*9.)*2.3);
 vec3 N=normalize(vNormal),L=keyLight(),V=sightLine();
 float nl=max(dot(N,L),0.);
 vec3 C=hairTint*(.26+.58*nl)*(.70+.24*strand+.14*strand2);
 vec3 H=normalize(L+V);
 C+=vec3(.34,.29,.23)*pow(max(dot(N,H),0.),20.)*.60*(.35+.65*strand);
 C+=vec3(.10,.09,.08)*pow(1.-max(dot(N,V),0.),2.4);
 gl_FragColor=vec4(C,1.);
}`
  });
  injectShape(hairMat);
  const cap = new THREE.Mesh(new THREE.SphereGeometry(1, 40, 28), hairMat);
  cap.position.set(HEAD_C.x, HEAD_C.y + 0.060, HEAD_C.z - 0.190);
  cap.scale.set(0.392, 0.565, 0.440);
  body.add(cap); syntheticHeadParts.push(cap);
  // 垂发：从后脑到背中（曲面向后鼓，形成发量）
  const sheet = patchGeometry(26, 30, (u, v) => {
    const y = THREE.MathUtils.lerp(7.30, 4.86, v);
    const w = 0.46 - 0.10 * v + 0.05 * Math.sin(v * 3.2);
    const x = (u - 0.5) * 2 * w;
    const arc = 1 - Math.pow((u - 0.5) * 2, 2);
    const base = -0.30 - 0.10 * smooth(0, 0.5, v) - 0.06 * Math.sin(v * 2.6);
    return new THREE.Vector3(x, y, base - 0.26 * arc);
  });
  const backHair = new THREE.Mesh(sheet, hairMat); backHair.visible = false; body.add(backHair); syntheticHeadParts.push(backHair);
  const fringe = new THREE.Mesh(new THREE.SphereGeometry(1, 28, 18), hairMat);
  fringe.position.set(0, 7.395, 0.145);
  fringe.scale.set(0.300, 0.118, 0.170);
  body.add(fringe);
  syntheticHeadParts.push(fringe);
  // 肩前两束垂发：椭球体，正视图形成发量与面部框边
  for (const side of [-1, 1]) {
    const lock = new THREE.Mesh(new THREE.SphereGeometry(1, 22, 18), hairMat);
    lock.position.set(side * 0.292, 6.30, 0.070);
    lock.scale.set(0.104, 0.820, 0.118);
    lock.visible = false; body.add(lock); syntheticHeadParts.push(lock);
  }
}
// ---------- 5. 非周期补片 ----------
function patchGeometry(U, V, point) {
  const positions = [], uv = [], indices = [];
  for (let j = 0; j <= V; j++) for (let i = 0; i <= U; i++) {
    const p = point(i / U, j / V);
    positions.push(p.x, p.y, p.z); uv.push(i / U, j / V);
  }
  for (let j = 0; j < V; j++) for (let i = 0; i < U; i++) {
    const a = j * (U + 1) + i, b = a + U + 1;
    indices.push(a, a + 1, b + 1, a, b + 1, b);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(indices); g.computeVertexNormals(); g.computeBoundingSphere();
  return g;
}
// ---------- 6. 裆部曲面采样 ----------
const FRONT = { x0: -0.24, x1: 0.24, y0: 3.16, y1: 3.97, nx: 168, ny: 324 };
const BACK = { x0: -0.13, x1: 0.13, y0: 3.14, y1: 3.44, nx: 96, ny: 132 };
function buildSurfaceField(spec, mode) {
  const w = spec.nx, h = spec.ny;
  const data = new Float32Array(w * h).fill(NaN);
  for (const leg of legs) {
    const p = leg.skin.geometry.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
      if (y < spec.y0 || y > spec.y1 || x < spec.x0 || x > spec.x1) continue;
      if (mode === 'front' && Math.abs(x) < 0.055 && y < 3.42) continue;
      if (mode === 'back' && Math.abs(x) < 0.045) continue;
      const gi = Math.round((x - spec.x0) / (spec.x1 - spec.x0) * (w - 1));
      const gj = Math.round((y - spec.y0) / (spec.y1 - spec.y0) * (h - 1));
      const k = gj * w + gi;
      if (mode === 'front') { if (!(data[k] >= z)) data[k] = z; }
      else { if (!(data[k] <= z)) data[k] = z; }
    }
  }
  for (let j = 0; j < h; j++) {
    const row = j * w;
    let last = NaN;
    for (let i = 0; i < w; i++) { if (Number.isNaN(data[row + i])) data[row + i] = last; else last = data[row + i]; }
    last = NaN;
    for (let i = w - 1; i >= 0; i--) { if (Number.isNaN(data[row + i])) data[row + i] = last; else last = data[row + i]; }
    for (let i = 0; i < w; i++) if (Number.isNaN(data[row + i])) data[row + i] = 0;
  }
  for (let i = 0; i < w; i++) {
    let last = 0;
    for (let j = 0; j < h; j++) {
      const k = j * w + i;
      if (Math.abs(data[k]) < 1e-6) data[k] = last; else last = data[k];
    }
  }
  return { spec, data, w, h };
}
function sampleField(field, x, y) {
  const { spec, data, w, h } = field;
  const fx = clamp((x - spec.x0) / (spec.x1 - spec.x0) * (w - 1), 0, w - 1);
  const fy = clamp((y - spec.y0) / (spec.y1 - spec.y0) * (h - 1), 0, h - 1);
  const i = Math.floor(fx), j = Math.floor(fy), ti = fx - i, tj = fy - j;
  const i1 = Math.min(w - 1, i + 1), j1 = Math.min(h - 1, j + 1);
  const a = data[j * w + i], b = data[j * w + i1], c = data[j1 * w + i], d = data[j1 * w + i1];
  return (a * (1 - ti) + b * ti) * (1 - tj) + (c * (1 - ti) + d * ti) * tj;
}
// 可分离盒式模糊：抹掉分箱量化台阶，保留真实皮肤曲面
function blurField(field, radius, passes) {
  const { data, w, h } = field;
  const tmp = new Float32Array(data.length);
  const n = radius * 2 + 1;
  for (let pass = 0; pass < passes; pass++) {
    for (let j = 0; j < h; j++) {
      const row = j * w;
      for (let i = 0; i < w; i++) {
        let sum = 0;
        for (let k = -radius; k <= radius; k++) sum += data[row + Math.min(w - 1, Math.max(0, i + k))];
        tmp[row + i] = sum / n;
      }
    }
    for (let i = 0; i < w; i++) {
      for (let j = 0; j < h; j++) {
        let sum = 0;
        for (let k = -radius; k <= radius; k++) sum += tmp[Math.min(h - 1, Math.max(0, j + k)) * w + i];
        data[j * w + i] = sum / n;
      }
    }
  }
}
const frontField = buildSurfaceField(FRONT, 'front');
// 分箱可能吃进裆部桥接的背面顶点：用解析前表面夹紧到 ±3cm 带内
{
  const { spec, data, w, h } = frontField;
  for (let j = 0; j < h; j++) {
    const y = spec.y0 + (spec.y1 - spec.y0) * j / (h - 1);
    for (let i = 0; i < w; i++) {
      const x = spec.x0 + (spec.x1 - spec.x0) * i / (w - 1);
      const a = analyticFrontZ(x, y);
      const k = j * w + i;
      data[k] = clamp(data[k], a - 0.035, a + 0.030);
    }
  }
}
blurField(frontField, 3, 2);
const backField = buildSurfaceField(BACK, 'back');
blurField(backField, 3, 2);
function frontZ(x, y) { return sampleField(frontField, x, y); }
function backZ(x, y) { return sampleField(backField, x, y); }
// 解析前表面（与 pelvicSurface / thighSurface 同一组隆起），无分箱量化
function analyticFrontZ(x, y) {
  const s = y < torsoMeshTop ? torsoSection(y) : upperSection(y);
  const sn = clamp(x / Math.max(0.001, s.width), -0.999, 0.999), cs = Math.sqrt(1 - sn * sn);
  const mid = 0.5 * (s.front + s.back), d = 0.5 * (s.front - s.back);
  let z = mid + d * cs;
  const ax = Math.abs(x), shaped = 1 - smooth(3.80, 3.975, y), front = Math.max(0, cs);
  const belly = 0.030 * gauss(x, 0, 0.39) * gauss(y, 3.86, 0.33) + 0.012 * gauss(x, 0, 0.30) * gauss(y, 3.54, 0.25);
  const iliac = 0.023 * gauss(ax, 0.55, 0.155) * gauss(y, 4.00, 0.25);
  z += shaped * (belly + iliac) * front;
  const apron = 0.018 * gauss(x, 0, 0.29) * gauss(y, 3.64, 0.21);
  const underturn = 0.029 * gauss(x, 0, 0.23) * gauss(y, 3.255, 0.119);
  z += front * (0.62 * apron - underturn) * (1 - smooth(3.81, 3.916, y));
  return z;
}
// ---------- 7. 女性外阴 ----------
function vulvaBump(x, y) {
  const ax = Math.abs(x);
  let h = 0.0020;
  h += 0.021 * gauss(y, 3.615, 0.085) * gauss(x, 0, 0.115);                       // 阴阜
  const lobe = gauss(ax, 0.052, 0.031) * smooth(3.268, 3.325, y) * (1 - smooth(3.505, 3.585, y));
  h += 0.0205 * lobe;                                                             // 大阴唇
  h -= 0.0120 * gauss(x, 0, 0.021) * smooth(3.272, 3.325, y) * (1 - smooth(3.475, 3.555, y));
  h += 0.0096 * gauss(ax, 0.021, 0.016) * smooth(3.288, 3.335, y) * (1 - smooth(3.437, 3.500, y));
  h += 0.0108 * gauss(y, 3.503, 0.023) * gauss(x, 0, 0.031);                      // 阴蒂包皮
  h += 0.0054 * gauss(y, 3.484, 0.0135) * gauss(x, 0, 0.014);                     // 阴蒂
  h -= 0.0210 * gauss(x, 0, 0.023) * gauss(y, 3.372, 0.0385);                     // 阴道口
  h -= 0.0038 * gauss(x, 0, 0.010) * gauss(y, 3.428, 0.012);
  h += 0.0032 * gauss(y, 3.300, 0.038) * gauss(x, 0, 0.048);                      // 会阴
  return h;
}
function mucosaAt(x, y) {
  const ax = Math.abs(x);
  let m = 0;
  m = Math.max(m, gauss(ax, 0.020, 0.014) * smooth(3.286, 3.330, y) * (1 - smooth(3.435, 3.498, y)));
  m = Math.max(m, gauss(x, 0, 0.020) * gauss(y, 3.372, 0.040));
  m = Math.max(m, gauss(y, 3.484, 0.013) * gauss(x, 0, 0.015));
  m = Math.max(m, gauss(y, 3.503, 0.020) * gauss(x, 0, 0.026) * 0.8);
  return clamp(m, 0, 1);
}
const VULVA_PARTS = [
  // 名称,      x,      y,     z 偏移,    rx,    ry,    rz,   mucosa
  ['mons', 0.000, 3.612, -0.0175, 0.106, 0.064, 0.033, 0.04],
  ['bridge', 0.000, 3.540, -0.0130, 0.082, 0.058, 0.016, 0.04],
  ['hood', 0.000, 3.492, -0.0075, 0.036, 0.028, 0.021, 0.60],
  ['clit', 0.000, 3.472, -0.0022, 0.010, 0.010, 0.014, 0.95],
  ['labiumL', -0.048, 3.398, -0.0100, 0.036, 0.084, 0.046, 0.26],
  ['labiumR', 0.048, 3.398, -0.0100, 0.036, 0.084, 0.046, 0.26],
  ['innerL', -0.019, 3.398, -0.0062, 0.011, 0.045, 0.020, 0.90],
  ['innerR', 0.019, 3.398, -0.0062, 0.011, 0.045, 0.020, 0.90],
  ['vestibule', 0.000, 3.364, -0.0080, 0.019, 0.030, 0.012, 0.98],
  ['perineum', 0.000, 3.306, -0.0138, 0.034, 0.026, 0.014, 0.32]
];
let vulvaMesh = null;
function buildVulva(depth) {
  if (vulvaMesh) {
    body.remove(vulvaMesh);
    vulvaMesh.traverse(o => { if (o.isMesh) o.geometry.dispose(); });
  }
  const group = new THREE.Group();
  const d = clamp(depth, 0.1, 1);
  for (const [name, x, y, zoff, rx, ry, rz, muc] of VULVA_PARTS) {
    const geo = new THREE.SphereGeometry(1, 26, 18);
    const count = geo.attributes.position.count;
    const m = new Float32Array(count).fill(muc);
    geo.setAttribute('mucosa', new THREE.BufferAttribute(m, 1));
    const uv = geo.attributes.uv, pos = geo.attributes.position;
    for (let i = 0; i < count; i++) {
      uv.setXY(i, 0.5 + Math.atan2(x + pos.getX(i) * rx, zoff + 0.42) / TAU, (y - 2.9) / 0.9);
    }
    uv.needsUpdate = true;
    const mesh = new THREE.Mesh(geo, genitalsMaterial);
    // 深度控制：闭合连裤袜时只留微隆
    mesh.position.set(x, y, frontZ(x, y) + zoff - (1 - d) * 0.010);
    mesh.scale.set(rx, ry, rz * (0.40 + 0.60 * d));
    mesh.renderOrder = 1;
    group.add(mesh);
  }
  vulvaMesh = group;
  body.add(group);
  return group;
}const genitalsMaterial = new THREE.ShaderMaterial({
  vertexShader: vertexShader
    .replace('varying vec2 vUv;', 'attribute float mucosa; varying float vMucosa; varying vec2 vUv;')
    .replace('vUv=uv;', 'vUv=uv; vMucosa=mucosa;'),
  uniforms: { ...skinUniforms(5, 0.53, 0.28), edgeTexture: { value: edgeTexture }, inspectionLight },
  fragmentShader: common + skinLayers + torsoLight + `
varying float vMucosa;
void main(){
 vec3 N=normalize(vNormal);
 float m=clamp(vMucosa,0.,1.);
 SkinLayer skin0=pelvicSkin(N);
 vec3 mc=mix(skin0.color,vec3(.545,.268,.252),.92*m);
 SkinLayer skin=skin0;
 skin.color=mix(mc,vec3(.690,.455,.420),.42);
 skin.roughness=mix(skin.roughness,.40,.75*m);
 // 小尺度细节在此网格上欠采样，压低纹理法线避免网纹
 skin.normal=normalize(mix(skin.normal,N,.94));
 vec3 C=illuminateSkin(skin,0.,1.);
 vec3 V=sightLine(),L=normalize(vec3(-.73,.52,.87)),H=normalize(L+V);
 float nh=max(dot(N,H),0.);
 C+=vec3(.20,.09,.085)*pow(nh,26.)*.35*m;
 C=lightTorso(C,N);
 gl_FragColor=vec4(C,1.);
}`
});
injectShape(genitalsMaterial);
buildVulva(0.16);
// ---------- 8. 肛门 ----------
const anusGeometry = patchGeometry(48, 40, (u, v) => {
  const x = THREE.MathUtils.lerp(-0.075, 0.075, u);
  const y = THREE.MathUtils.lerp(3.232, 3.352, v);
  const dx = x, dy = y - 3.292, r = Math.hypot(dx, dy);
  const rim = 1 - Math.pow(Math.abs(u * 2 - 1), 6);
  const rimY = 1 - Math.pow(Math.abs(v * 2 - 1), 6);
  const fall = smooth(0, 0.3, Math.min(rim, rimY));
  const angle = Math.atan2(dy, dx);
  let bump = 0.0075 * gauss(r, 0.019, 0.009) + 0.0042 * Math.cos(angle * 9) * gauss(r, 0.021, 0.011);
  bump -= 0.0135 * gauss(r, 0, 0.0115);
  bump += 0.0030;
  return new THREE.Vector3(x, y, backZ(x, y) - 0.0038 - bump * fall);
});
const anusMaterial = new THREE.ShaderMaterial({
  vertexShader,
  uniforms: { ...skinUniforms(5, 0.47, 0.66), edgeTexture: { value: edgeTexture }, inspectionLight },
  fragmentShader: common + skinLayers + torsoLight + `
void main(){
 vec3 N=normalize(vNormal);
 SkinLayer skin=pelvicSkin(N);
 float dark=smoothstep(3.312,3.274,vLocal.y);
 skin.color=mix(skin.color,vec3(.395,.235,.230),.72*dark);
 vec3 C=illuminateSkin(skin,0.,1.-.34*dark);
 C=lightTorso(C,N);
 gl_FragColor=vec4(C,1.);
}`
});
injectShape(anusMaterial);
const anusMesh = new THREE.Mesh(anusGeometry, anusMaterial);
anusMesh.renderOrder = 1;
body.add(anusMesh);
// ---------- 9. 男性器官（可选） ----------
const maleGroup = new THREE.Group();
maleGroup.visible = false;
body.add(maleGroup);
function withMucosa(geo, value) {
  const count = geo.attributes.position.count;
  geo.setAttribute('mucosa', new THREE.BufferAttribute(new Float32Array(count).fill(value), 1));
  const uv = geo.attributes.uv, pos = geo.attributes.position;
  for (let i = 0; i < count; i++) {
    uv.setXY(i, 0.5 + Math.atan2(pos.getX(i), pos.getZ(i) + 0.05) / TAU, (pos.getY(i) - 3.0) / 0.8);
  }
  uv.needsUpdate = true;
  return geo;
}
(function buildMale() {
  const surface = frontZ(0, 3.448) + 0.004;
  const base = new THREE.Vector3(0, 3.448, surface);
  const dir = new THREE.Vector3(0, -0.972, 0.235).normalize();
  const length = 0.290, radius = 0.0395;
  const axis = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
  // 阴茎体（封闭圆柱）
  const shaft = new THREE.Mesh(
    withMucosa(new THREE.CylinderGeometry(radius * 1.00, radius * 0.86, length, 26, 1, false), 0.14),
    genitalsMaterial
  );
  shaft.position.copy(base).addScaledVector(dir, length * 0.5);
  shaft.quaternion.copy(axis);
  shaft.renderOrder = 1;
  maleGroup.add(shaft);
  // 龟头（含冠状沟）
  const glans = new THREE.Mesh(withMucosa(new THREE.SphereGeometry(radius * 1.10, 26, 20), 0.96), genitalsMaterial);
  glans.scale.set(1.0, 1.30, 1.0);
  glans.position.copy(base).addScaledVector(dir, length * 0.985);
  glans.quaternion.copy(axis);
  glans.renderOrder = 1;
  maleGroup.add(glans);
  // 阴囊两瓣
  for (const s of [-1, 1]) {
    const lobe = new THREE.Mesh(withMucosa(new THREE.SphereGeometry(0.068, 22, 16), 0.05), genitalsMaterial);
    lobe.scale.set(0.94, 1.06, 0.86);
    lobe.position.set(s * 0.032, 3.286 + (s > 0 ? 0.004 : -0.004), frontZ(0, 3.29) + 0.022);
    lobe.renderOrder = 1;
    maleGroup.add(lobe);
  }
})();
