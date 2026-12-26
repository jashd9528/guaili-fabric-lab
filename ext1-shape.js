'use strict';
/* ============================================================================
   Filament 扩展 · 第一层：身材自定义（形体位移）
   ----------------------------------------------------------------------------
   设计：所有角色的网格（皮肤/连裤袜/短裙/内裤/腰头/腹部）共用同一段
   GLSL 位移函数 shapeBody()。参数改动只改 uniform，不重建几何、不打断
   布料模拟与碰撞。位移在 model space 完成，因此身体自转/摆动自动跟随。
   ========================================================================== */
const SHAPE = {
  waist: 1.00,   // 腰围
  hip: 1.00,     // 臀围
  thigh: 1.00,   // 大腿围：保留当前模型原比例
  calf: 1.00,    // 小腿围：保留当前模型原比例
  belly: 0.00,   // 小腹（0 = 原版）
  height: 1.00,  // 身高（纵向）
  bust: 1.00,    // 胸围（罩杯）
  sag: 0.35,     // 胸部垂坠 0 挺拔 → 1 沉坠
  shoulder: 1.00 // 肩宽
};
const SHAPE_BASE = { ...SHAPE };
// 每隔两个采样点重取一次中线，避免高频抖动
const SHAPE_LUT_N = 40, SHAPE_LUT_DY = 0.19;
const shapeCenterZ = new Float32Array(SHAPE_LUT_N);
const shapeCenterX = new Float32Array(SHAPE_LUT_N);
const shapeLegZ = new Float32Array(SHAPE_LUT_N),shapeTorsoWidth=new Float32Array(SHAPE_LUT_N).fill(.62);
const shapeLut={centerX:shapeCenterX,centerZ:shapeCenterZ,legZ:shapeLegZ,halfWidth:shapeTorsoWidth,step:SHAPE_LUT_DY};
(function buildShapeLut() {
  for (let i = 0; i < SHAPE_LUT_N; i++) {
    const y = i * SHAPE_LUT_DY;
    let z;
    if (y < 2.86) z = 0.5 * (sampleProfile(y, 2) + sampleProfile(y, 4));
    else {
      const s = torsoSection(Math.min(y, torsoMeshTop));
      z = 0.5 * (s.front + s.back);
    }
    shapeCenterZ[i] = z;
    // 腿部轴线（支撑位）：踝 .47 → 膝 .41 → 髋 .43
    const bend = Math.exp(-Math.pow((y - 1.60) / 0.70, 2));
    shapeCenterX[i] = 0.407 + 0.063 * (1 - smooth(0.32, 1.64, y))
      - 0.044 * Math.exp(-Math.pow((y - 1.63) / 0.56, 2))
      + 0.022 * smooth(2.10, 3.23, y) + 0.009 * bend * 0;
  }
})();
// One interpolated vec4 per height; the worker keeps the original column arrays.
const shapeField = new Float32Array(SHAPE_LUT_N * 4);
function syncShapeField(){
  for(let i=0;i<SHAPE_LUT_N;i++)shapeField.set([shapeCenterX[i],shapeCenterZ[i],shapeLegZ[i],shapeTorsoWidth[i]],4*i);
}
syncShapeField();
const shapeUniforms = {
  sWaist: { value: 1 }, sHip: { value: 1 }, sThigh: { value: SHAPE.thigh }, sCalf: { value: SHAPE.calf },
  sBelly: { value: 0 }, sHeight: { value: 1 }, sBust: { value: 1 }, sSag: { value: 0.35 },
  sShoulder: { value: 1 },
  sHipContact: { value: new THREE.Vector2(.36, 3.48) }, sHipOffset: { value: new THREE.Vector3() },
  sShapeField: { value: shapeField }
};
const SHAPE_GLSL = MellaShape.glsl(SHAPE_LUT_N,SHAPE_LUT_DY);
function shapeRegionAt(mesh,index){
  const attribute=mesh.geometry.attributes.shapeRegion;
  return attribute?[attribute.getX(index),attribute.getY(index),attribute.getZ(index),attribute.getW(index)]:[1,1,1,1];
}
function bodyShapePoint(mesh,index){
  const p=new THREE.Vector3().fromBufferAttribute(mesh.geometry.attributes.position,index);
  return lowerShapePoint(p,shapeRegionAt(mesh,index));
}
// body 之外的辅助网格（手套/手部）不做形体位移：只处理 body 子树与自定义网格
const shapePatched = new Set();
function injectShape(material) {
  if (!material || !material.isShaderMaterial || shapePatched.has(material.uuid)) return material;
  shapePatched.add(material.uuid);
  Object.assign(material.uniforms, shapeUniforms);
  let v = material.vertexShader;
  if (!v || v.indexOf('shapeBody') >= 0) return material;
  v = SHAPE_GLSL + v
    .replace('void main(){', 'void main(){\n vec3 shapedPosition=shapeBody(position);\n vec3 shapedNormal=shapeNormal(position,normal);\n')
    .replace('vLocal=position;', 'vLocal=shapedPosition;')
    .replace('vec4 p=modelMatrix*vec4(position,1.);', 'vec4 p=modelMatrix*vec4(shapedPosition,1.);')
    .replace('vec4(position+.0048*normal,1.)', 'vec4(shapedPosition+.0048*shapedNormal,1.)')
    .replace('vNormal=mat3(modelMatrix)*normal;', 'vNormal=mat3(modelMatrix)*shapedNormal;')
    .replace('gl_Position=projectionMatrix*modelViewMatrix*vec3(position,1.);', 'gl_Position=projectionMatrix*modelViewMatrix*vec4(shapedPosition,1.);')
    .replace('gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);', 'gl_Position=projectionMatrix*modelViewMatrix*vec4(shapedPosition,1.);');
  material.vertexShader = v;
  material.needsUpdate = true;
  return material;
}
function patchBodyShapes() {
  body.traverse(obj => {
    if (obj.isMesh && obj.material) {
      for (const m of (Array.isArray(obj.material) ? obj.material : [obj.material])) injectShape(m);
    }
  });
}
patchBodyShapes();
// 参数缓动：滑杆瞬间改动，形体在 0.25s 内平滑追上
const SHAPE_TWEEN = { ...SHAPE };
let shapeDirty = false;
function queueShape(key, value) {
  SHAPE[key] = value; shapeDirty = true;
}
function stepShape(t) {
  const k = 1 - Math.exp(-t * 11);
  let moving = false;
  for (const key of Object.keys(SHAPE_TWEEN)) {
    const target = SHAPE[key], win = SHAPE_TWEEN[key];
    if (Math.abs(target - win) > 1e-4) { SHAPE_TWEEN[key] = win + (target - win) * k; moving = true; }
    else SHAPE_TWEEN[key] = target;
  }
  shapeUniforms.sWaist.value = SHAPE_TWEEN.waist;
  shapeUniforms.sHip.value = SHAPE_TWEEN.hip;
  shapeUniforms.sThigh.value = SHAPE_TWEEN.thigh;
  shapeUniforms.sCalf.value = SHAPE_TWEEN.calf;
  shapeUniforms.sBelly.value = SHAPE_TWEEN.belly;
  shapeUniforms.sHeight.value = SHAPE_TWEEN.height;
  shapeUniforms.sBust.value = SHAPE_TWEEN.bust;
  shapeUniforms.sSag.value = SHAPE_TWEEN.sag;
  shapeUniforms.sShoulder.value = SHAPE_TWEEN.shoulder;
  return moving || shapeDirty;
}
shapeDirty = false;
