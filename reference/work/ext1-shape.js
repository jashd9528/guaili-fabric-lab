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
  thigh: 1.00,   // 大腿围
  calf: 1.00,    // 小腿围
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
const shapeUniforms = {
  sWaist: { value: 1 }, sHip: { value: 1 }, sThigh: { value: 1 }, sCalf: { value: 1 },
  sBelly: { value: 0 }, sHeight: { value: 1 }, sBust: { value: 1 }, sSag: { value: 0.35 },
  sShoulder: { value: 1 },
  sCenterZ: { value: shapeCenterZ }, sCenterX: { value: shapeCenterX }
};
const SHAPE_GLSL = `
uniform float sWaist,sHip,sThigh,sCalf,sBelly,sHeight,sBust,sSag,sShoulder;
uniform float sCenterZ[${SHAPE_LUT_N}];
uniform float sCenterX[${SHAPE_LUT_N}];
float sBell(float x,float c,float w){float t=(x-c)/w;return exp(-t*t);}
float sLutZ(float y){
 float t=clamp(y*(1./${SHAPE_LUT_DY.toFixed(4)}),0.,${SHAPE_LUT_N - 1}.);
 int i=int(t);int j=min(${SHAPE_LUT_N - 1},i+1);
 return mix(sCenterZ[i],sCenterZ[j],t-float(i));
}
float sLutX(float y){
 float t=clamp(y*(1./${SHAPE_LUT_DY.toFixed(4)}),0.,${SHAPE_LUT_N - 1}.);
 int i=int(t);int j=min(${SHAPE_LUT_N - 1},i+1);
 return mix(sCenterX[i],sCenterX[j],t-float(i));
}
vec3 shapeBody(vec3 p){
 float y=p.y/max(.35,sHeight);
 float legW=1.-smoothstep(2.62,3.30,y);
 float s=1.
  +(sHip-1.)*sBell(y,3.16,.46)
  +(sWaist-1.)*sBell(y,4.20,.36)
  +(sThigh-1.)*sBell(y,2.36,.55)*legW
  +(sCalf-1.)*sBell(y,1.04,.33);
 float zc=sLutZ(y);
 float sd=p.x<0.?-1.:1.;
 float xc=sLutX(min(y,2.88))*sd;
 float medial=smoothstep(-.13,.13,(p.x-xc)*sd);
 float sm=1.+(s-1.)*mix(1.,.42,medial*legW);
 vec3 q=p;
 q.y=p.y*max(.35,sHeight);
 float tx=p.x*s, tz=zc+(p.z-zc)*s;
 float lx=xc+(p.x-xc)*sm, lz=zc+(p.z-zc)*sm;
 q.x=mix(tx,lx,legW);
 q.z=mix(tz,lz,legW);
 // 小腹：只向前鼓，横向随面部收敛
 float az=atan(p.x,max(.05,p.z-zc));
 float face=smoothstep(.02,.78,cos(az))*smoothstep(.004,.055,p.z-zc);
 q.z+=sBelly*.108*sBell(y,3.87,.185)*face;
 // 肩宽：锁骨以上向两侧延展
 float up=1.-smoothstep(4.30,5.95,y);
 float sw=1.+(sShoulder-1.)*smoothstep(5.30,6.24,y)*(1.-smoothstep(6.30,6.62,y));
 q.x*=sw;
 return q;
}
vec3 shapeNormal(vec3 p,vec3 n){
 const float e=.0032;
 vec3 sp=shapeBody(p);
 // d(p)=shape(p)-p；J=I+[dx dy dz]，取其逆转置的一阶近似
 vec3 dx=(shapeBody(p+vec3(e,0.,0.))-sp)/e-vec3(1.,0.,0.);
 vec3 dy=(shapeBody(p+vec3(0.,e,0.))-sp)/e-vec3(0.,1.,0.);
 vec3 dz=(shapeBody(p+vec3(0.,0.,e))-sp)/e-vec3(0.,0.,1.);
 vec3 g=n.x*dx+n.y*dy+n.z*dz;
 return normalize(n-clamp(g,vec3(-.85),vec3(.85)));
}
`;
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
const SHAPE_TWEEN = { waist: 1, hip: 1, thigh: 1, calf: 1, belly: 0, height: 1, bust: 1, sag: 0.35, shoulder: 1 };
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
