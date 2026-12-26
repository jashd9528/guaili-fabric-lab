'use strict';
// Shared rest-space field for rendering, picking and the pose Worker.
(function(scope){
 const region={bellyCenter:4.30,bellyWidth:.30,bellyDepth:.108};
 const smooth=(a,b,x)=>{const t=Math.max(0,Math.min(1,(x-a)/(b-a)));return t*t*(3-2*t);};
 const bell=(x,c,w)=>Math.exp(-(((x-c)/w)**2));
 function sample(values,y,step){const t=Math.max(0,Math.min(values.length-1,y/step)),i=Math.floor(t);return values[i]+(values[Math.min(i+1,values.length-1)]-values[i])*(t-i);}
 function fromSections(sections,count=40,step=.19){
  const lut={centerX:new Float32Array(count),centerZ:new Float32Array(count),legZ:new Float32Array(count),halfWidth:new Float32Array(count),step,skirtColumns:64,skirtRings:new Float32Array(count*64*3)};
  for(let i=0;i<count;i++){
   const t=Math.min(sections.rows-1,i*step/sections.height*(sections.rows-1)),a=Math.floor(t),b=Math.min(a+1,sections.rows-1),f=t-a;
   const mix=(x,y)=>x+(y-x)*f,legs=sections.legs,torso=sections.torso;
   lut.centerX[i]=mix((Math.abs(legs[a][0][0])+legs[a][1][0])*.5,(Math.abs(legs[b][0][0])+legs[b][1][0])*.5);
   lut.legZ[i]=mix((legs[a][0][1]+legs[a][1][1])*.5,(legs[b][0][1]+legs[b][1][1])*.5);
   lut.centerZ[i]=mix(torso[a][1],torso[b][1]);
   lut.halfWidth[i]=mix(Math.max(torso[a][2][sections.columns/4],torso[a][2][sections.columns*3/4]),Math.max(torso[b][2][sections.columns/4],torso[b][2][sections.columns*3/4]));
   for(let j=0;j<64;j++){
    const turn=j*sections.columns/64,k=Math.floor(turn),u=turn-k;
    const radius=mix(torso[a][2][k]*(1-u)+torso[a][2][k+1]*u,torso[b][2][k]*(1-u)+torso[b][2][k+1]*u),angle=(j/64-.5)*Math.PI*2;
    lut.skirtRings.set([Math.sin(angle)*radius,i*step,lut.centerZ[i]+Math.cos(angle)*radius],(i*64+j)*3);
   }
  }
  return lut;
 }
 function boneRegions(bones){
  return bones.map((bone,index)=>{
   for(let i=index;i>=0;i=bones[i].parent){
    const id=bones[i].id;
    if(id==='neck'||id==='neck_2'||id==='head')return [0,0,0,0];
    if(/^[lr](Collar|Shldr|ForeArm|Hand)/.test(id))return [0,0,0,1];
    if(/^[lr]Thigh/.test(id)||id==='pelvis'||id==='hip')return [1,1,0,0];
    if(/^(abdomen|chest)|Pectoral/.test(id))return [0,1,1,1];
   }
   return [0,0,0,0];
  });
 }
 function regions(bones,part,binary){
  const masks=boneRegions(bones),offsets=new Uint32Array(binary,part.offsets.offset,part.offsets.length),joints=new Uint16Array(binary,part.joints.offset,part.joints.length),weights=new Float32Array(binary,part.weights.offset,part.weights.length);
  const result=new Uint8Array(part.vertexCount*4);
  for(let i=0;i<part.vertexCount;i++){
   const sums=[0,0,0,0];let total=0;
   for(let k=offsets[i];k<offsets[i+1];k++){total+=weights[k];for(let c=0;c<4;c++)sums[c]+=masks[joints[k]][c]*weights[k];}
   // Remove weak skinning tails while retaining a smooth anatomical seam.
   for(let c=0;c<4;c++)result[i*4+c]=Math.round(255*smooth(.2,.8,sums[c]/total));
  }
  return result;
 }
 function point(p,s,lut,chestEnabled=true,influence=[1,1,1,1]){
  const [x,y,z]=p,zc=sample(lut.centerZ,y,lut.step),xc=sample(lut.centerX,y,lut.step)*(x<0?-1:1),lz=sample(lut.legZ||lut.centerZ,y,lut.step);
  const width=lut.halfWidth?sample(lut.halfWidth,y,lut.step):.62;
  const torso=(1-smooth(width+.015,width+.105,Math.abs(x)))*influence[1];
  const scale=((s.hip-1)*bell(y,3.50,.46)+(s.waist-1)*bell(y,4.20,.36))*torso;
  const legScale=((s.thigh-1)*smooth(1.82,2.35,y)*(1-smooth(3.05,3.72,y))+(s.calf-1)*smooth(.10,.55,y)*(1-smooth(1.28,1.70,y)))*influence[0];
  const chest=chestEnabled?bell(y,5.38,.42)*(1-smooth(.60,.85,Math.abs(x)))*smooth(.02,.25,z)*influence[2]:0;
  const q=[x+x*scale+(x-xc)*legScale,(y-(s.sag-.35)*.10*chest)*Math.max(.35,s.height),z+(z-zc)*scale+(z-lz)*legScale+(s.bust-1)*.25*chest];
  const face=smooth(.02,.78,Math.cos(Math.atan2(x,Math.max(.05,z-zc))))*smooth(.004,.055,z-zc)*torso;
  q[2]+=s.belly*region.bellyDepth*bell(y,region.bellyCenter,region.bellyWidth)*face;
  q[0]*=1+(s.shoulder-1)*smooth(5.30,6.24,y)*(1-smooth(6.30,6.62,y))*influence[3];
  return q;
 }
 // Rebuild the skirt's collision envelope in displayed body space, not bind space.
 function skirtHull(lut,s){
  const columns=lut.skirtColumns,rows=lut.centerZ.length,data=new Float32Array(rows*columns*4);
  for(let row=0;row<rows;row++){
   if(row*lut.step<2.28||row*lut.step>4.75)continue;
   const ring=[];let minZ=Infinity,maxZ=-Infinity;
   for(let j=0;j<columns;j++){const i=(row*columns+j)*3,q=point(Array.from(lut.skirtRings.subarray(i,i+3)),s,lut);ring.push(q);minZ=Math.min(minZ,q[2]);maxZ=Math.max(maxZ,q[2]);}
   const center=(minZ+maxZ)*.5;
   for(let j=0;j<columns;j++){
    const angle=(j/columns-.5)*Math.PI*2,dx=Math.sin(angle),dz=Math.cos(angle);let radius=0;
    for(let k=0;k<columns;k++){
     const a=ring[k],b=ring[(k+1)%columns],x=a[0],z=a[2]-center,ex=b[0]-x,ez=b[2]-a[2],den=dx*ez-dz*ex;
     if(Math.abs(den)<1e-10)continue;
     const r=(x*ez-z*ex)/den,u=(x*dz-z*dx)/den;
     if(u>=0&&u<=1)radius=Math.max(radius,r);
    }
    data.set([radius+.025,center,0,1],(row*columns+j)*4);
   }
  }
  return data;
 }
 function skirtClearance(p,hull,lut,height){
  const columns=lut.skirtColumns,rows=lut.centerZ.length,t=Math.max(0,Math.min(rows-1,p[1]/height/lut.step)),a=Math.floor(t),b=Math.min(rows-1,a+1),f=t-a;
  const center=hull[a*columns*4+1]*(1-f)+hull[b*columns*4+1]*f,z=p[2]-center;
  const turn=((Math.atan2(p[0],z)/Math.PI/2+.5)*columns+columns)%columns,j=Math.floor(turn),k=(j+1)%columns,u=turn-j;
  const radius=(hull[(a*columns+j)*4]*(1-u)+hull[(a*columns+k)*4]*u)*(1-f)+(hull[(b*columns+j)*4]*(1-u)+hull[(b*columns+k)*4]*u)*f;
  const distance=Math.hypot(p[0],z),scale=distance>1e-8?Math.max(1,radius/distance):1;
  return [p[0]*scale,p[1],center+z*scale];
 }
 function skirtGlsl(count,step,columns=64){
  return `uniform sampler2D sSkirtHull;
vec2 skirtHullAt(float column,float row){return texture2D(sSkirtHull,vec2((mod(column,${columns}.)+.5)/${columns}.,(row+.5)/${count}.)).rg;}
vec3 skirtClearance(vec3 p){
 float t=clamp(p.y/max(.35,sHeight)/${step.toFixed(4)},0.,${count-1}.),a=floor(t),b=min(${count-1}.,a+1.),f=fract(t);
 float center=mix(skirtHullAt(0.,a).y,skirtHullAt(0.,b).y,f),z=p.z-center;
 float turn=mod((atan(p.x,z)/6.28318530718+.5)*${columns}.+${columns}.,${columns}.),j=floor(turn),u=fract(turn);
 float radius=mix(mix(skirtHullAt(j,a).x,skirtHullAt(j+1.,a).x,u),mix(skirtHullAt(j,b).x,skirtHullAt(j+1.,b).x,u),f);
 float distance=length(vec2(p.x,z)),scale=distance>.00000001?max(1.,radius/distance):1.;
 return vec3(p.x*scale,p.y,center+z*scale);
}
`;
 }
 function glsl(count,step){
  const lookup=(name,values)=>`float ${name}(float y){float t=clamp(y/${step.toFixed(4)},0.,${count-1}.);int i=int(t),j=min(${count-1},i+1);return mix(${values}[i],${values}[j],t-float(i));}`;
  return `uniform float sWaist,sHip,sThigh,sCalf,sBelly,sHeight,sBust,sSag,sShoulder;
#ifdef SHAPE_ANATOMY
attribute vec4 shapeRegion;
#endif
uniform vec2 sHipContact;uniform vec3 sHipOffset;
uniform float sCenterX[${count}],sCenterZ[${count}],sLegZ[${count}],sTorsoWidth[${count}];
float sBell(float x,float c,float w){float t=(x-c)/w;return exp(-t*t);}
${lookup('sLutX','sCenterX')}${lookup('sLutZ','sCenterZ')}${lookup('sLutLegZ','sLegZ')}${lookup('sLutWidth','sTorsoWidth')}
vec3 shapeBody(vec3 p){
 vec4 region=vec4(1.);
#ifdef SHAPE_ANATOMY
 region=shapeRegion;
#endif
 float y=p.y,zc=sLutZ(y),xc=sLutX(y)*(p.x<0.?-1.:1.),lz=sLutLegZ(y),width=sLutWidth(y);
 float torso=(1.-smoothstep(width+.015,width+.105,abs(p.x)))*region.y;
 float s=((sHip-1.)*sBell(y,3.50,.46)+(sWaist-1.)*sBell(y,4.20,.36))*torso;
 float ls=((sThigh-1.)*smoothstep(1.82,2.35,y)*(1.-smoothstep(3.05,3.72,y))+(sCalf-1.)*smoothstep(.10,.55,y)*(1.-smoothstep(1.28,1.70,y)))*region.x;
 vec3 q=p;
 q.y=p.y*max(.35,sHeight);
 q.x=p.x+p.x*s+(p.x-xc)*ls;
 q.z=p.z+(p.z-zc)*s+(p.z-lz)*ls;
 float face=smoothstep(.02,.78,cos(atan(p.x,max(.05,p.z-zc))))*smoothstep(.004,.055,p.z-zc)*torso;
 q.z+=sBelly*${region.bellyDepth}*sBell(y,${region.bellyCenter.toFixed(2)},${region.bellyWidth.toFixed(2)})*face;
 q.x*=1.+(sShoulder-1.)*smoothstep(5.30,6.24,y)*(1.-smoothstep(6.30,6.62,y))*region.w;
 float press=exp(-dot((p.xy-sHipContact)/vec2(.40,.38),(p.xy-sHipContact)/vec2(.40,.38))*1.7)*(1.-smoothstep(-.18,.03,p.z));
 q+=sHipOffset*press*region.y;return q;
}
vec3 shapeNormal(vec3 p,vec3 n){
 const float e=.0032;vec3 sp=shapeBody(p);
 vec3 dx=(shapeBody(p+vec3(e,0.,0.))-sp)/e,dy=(shapeBody(p+vec3(0.,e,0.))-sp)/e,dz=(shapeBody(p+vec3(0.,0.,e))-sp)/e;
 return normalize(cross(dy,dz)*n.x+cross(dz,dx)*n.y+cross(dx,dy)*n.z);
}
`;
 }
 const api={region,fromSections,point,glsl,boneRegions,regions,skirtHull,skirtClearance,skirtGlsl};
 if(typeof module!=='undefined'&&module.exports)module.exports=api;else scope.MellaShape=api;
})(typeof self!=='undefined'?self:globalThis);
