'use strict';
/* ============================================================================
   Filament 扩展 · 真实上半身与双脚（MakeHuman hm08 + asian-female-young，CC0）
   ----------------------------------------------------------------------------
   上半身（胸/肩/臂/手/颈/头）与双脚换成真实扫描级网格，替换手写程序化件；
   下半身、丝袜针织、裙摆物理与碰撞仍由原站模型负责。
   数据在 tools 侧烘焙：垂臂姿态、按原站裆/肩/头顶分段对齐。
   ========================================================================== */
const REAL_PARTS = { ready: false, upper: null, upperEye: null, feet: [] };
const realSkinMaterial = (tilesX, tilesY, warm) => {
  const m = new THREE.ShaderMaterial({
    vertexShader,
    uniforms: { ...skinUniforms(3, tilesX, tilesY), edgeTexture: { value: edgeTexture }, inspectionLight, warm: { value: warm } },
    fragmentShader: common + skinLayers + torsoLight + `
uniform float warm;
void main(){
 vec3 N=normalize(vNormal);
 SkinLayer skin=sampleSkin(N,warm,.16,.014);
 skin.normal=normalize(mix(skin.normal,N,.82));
 skin.color=mix(skin.color,vec3(.930,.748,.662),.72);
 vec3 C=illuminateSkin(skin,0.,1.);
 C=lightTorso(C,N);
 gl_FragColor=vec4(C,1.);
}`
  });
  injectShape(m);
  return m;
};
function realPartGeometry(part) {
  const count = part.vertices.length;
  const pos = new Float32Array(count * 3);
  const uv = new Float32Array(count * 2);
  for (let i = 0; i < count; i++) {
    const v = part.vertices[i];
    pos[3 * i] = v[0]; pos[3 * i + 1] = v[1]; pos[3 * i + 2] = v[2];
    uv[2 * i] = 0.5 + Math.atan2(v[0], v[2] + 0.05) / TAU;
    uv[2 * i + 1] = (v[1] - 3.6) / 4.0;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  const idx = [];
  for (const f of part.faces) {
    if (f.length === 3) idx.push(f[0], f[1], f[2]);
    else for (let k = 1; k + 1 < f.length; k++) idx.push(f[0], f[k], f[k + 1]);
  }
  g.setIndex(idx);
  g.computeVertexNormals();
  g.computeBoundingSphere();
  return g;
}
function buildRealParts() {
  return fetch('./assets/real-parts.json')
    .then(r => r.json())
    .then(data => {
      REAL_PARTS.upper = data.upper;
      REAL_PARTS.upperEye = data.upperEye;
      REAL_PARTS.feet = [data.footL, data.footR];
      return data;
    });
}
function attachRealParts() {
  if (REAL_PARTS.ready || !REAL_PARTS.upper) return;
  const upperGeo = realPartGeometry(REAL_PARTS.upper);
  embossBreasts(upperGeo);
  const upper = new THREE.Mesh(upperGeo, realSkinMaterial(0.26, 0.72, 0.15));
  upper.renderOrder = 1;
  body.add(upper);
  // 真实眼球组坐标系与身体不一致，不用
  // 眉与唇：填住网格开口（位置按烘焙后的真实头标定）
  // 用肤色补片封住眼窝/口部开口，再叠加眼与唇
  const patchSkin = realSkinMaterial(0.26, 0.72, 0.15);
  for (const side of [-1, 1]) {
    const patch = new THREE.Mesh(new THREE.SphereGeometry(1, 18, 12), patchSkin);
    patch.position.set(side * 0.112, 7.098, 0.272);
    patch.scale.set(0.048, 0.030, 0.014);
    body.add(patch);
  }
  const mouthPatch = new THREE.Mesh(new THREE.SphereGeometry(1, 18, 12), patchSkin);
  mouthPatch.position.set(0, 6.900, 0.268);
  mouthPatch.scale.set(0.082, 0.032, 0.014);
  body.add(mouthPatch);
  // 乳晕与乳头：按真实胸腔顶点求出前表面
  function frontAt(x0, y0) {
    const pos = upperGeo.attributes.position;
    let best = 0.2;
    for (let i = 0; i < pos.count; i++) {
      if (Math.abs(pos.getX(i) - x0) < 0.090 && Math.abs(pos.getY(i) - y0) < 0.090) best = Math.max(best, pos.getZ(i));
    }
    return best;
  }
  const bs = Math.max(0.4, SHAPE.bust);
  const areolaMat = new THREE.MeshBasicMaterial({ color: 0xa4615a });
  const nippleMat = new THREE.MeshBasicMaterial({ color: 0x8e4a44 });
  for (const side of [-1, 1]) {
    const cx = side * (0.185 + 0.030 * (bs - 1));
    const cy = 5.42;
    const cz = frontAt(cx, cy);
    const areola = new THREE.Mesh(new THREE.SphereGeometry(1, 22, 14), areolaMat);
    areola.position.set(cx, cy, cz + 0.008);
    areola.scale.set(0.055 * Math.sqrt(bs), 0.050 * Math.sqrt(bs), 0.006);
    body.add(areola);
    const nipple = new THREE.Mesh(new THREE.SphereGeometry(1, 18, 12), nippleMat);
    nipple.position.set(cx, cy, cz + 0.013);
    nipple.scale.set(0.020 * Math.sqrt(bs), 0.020 * Math.sqrt(bs), 0.012);
    body.add(nipple);
  }
  const browMat = new THREE.MeshBasicMaterial({ color: 0x2a1d15 });
  const lipMat = new THREE.MeshBasicMaterial({ color: 0x7d3a34 });
  for (const side of [-1, 1]) {
    const brow = new THREE.Mesh(new THREE.SphereGeometry(1, 16, 10), browMat);
    brow.position.set(side * 0.112, 7.166, 0.272);
    brow.scale.set(0.055, 0.0055, 0.009);
    body.add(brow);
  }
  const lipU = new THREE.Mesh(new THREE.SphereGeometry(1, 20, 12), lipMat);
  lipU.position.set(0, 6.906, 0.266);
  lipU.scale.set(0.060, 0.0060, 0.009);
  body.add(lipU);
  const lipL = new THREE.Mesh(new THREE.SphereGeometry(1, 20, 12), lipMat);
  lipL.position.set(0, 6.890, 0.268);
  lipL.scale.set(0.056, 0.0080, 0.010);
  body.add(lipL);
  // 脚
  REAL_PARTS.feet.forEach((part, i) => {
    const mesh = new THREE.Mesh(realPartGeometry(part), realSkinMaterial(0.14, 0.05, 0.22));
    mesh.renderOrder = 1;
    body.add(mesh);
  });
  REAL_PARTS.ready = true;
  for (const obj of syntheticHeadParts) obj.visible = false;
  for (const obj of syntheticFootParts) obj.visible = false;
  for (const obj of syntheticArmParts) obj.visible = false;
}
function embossBreasts(geo) {
  const pos = geo.attributes.position;
  const b = Math.max(0.4, SHAPE.bust);
  const A = 0.105 * b, spread = 0.185 + 0.030 * (b - 1);
  const apex = 5.42;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    if (y < 4.75 || y > 6.05 || z < 0.02) continue;
    let add = 0;
    for (const side of [-1, 1]) {
      const dx = (x - side * spread) / (0.205 * Math.sqrt(b) + 0.02);
      let dy = (y - apex);
      dy *= dy > 0 ? 1.24 : 0.88;
      dy /= (0.225 * Math.sqrt(b) + 0.02);
      const d = Math.exp(-(dx * dx + dy * dy));
      add = Math.max(add, A * d);
    }
    pos.setZ(i, z + add);
  }
  pos.needsUpdate = true;
  geo.computeVertexNormals();
}
window.addEventListener('load', () => {
  buildRealParts().then(attachRealParts).catch(e => console.warn('真实人体部件加载失败', e));
});
