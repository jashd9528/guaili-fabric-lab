'use strict';
// Shared rest-space field for rendering, picking and the pose Worker.
(function(scope){
 const region={bellyCenter:4.30,bellyWidth:.30,bellyDepth:.108};
 const smooth=(a,b,x)=>{const t=Math.max(0,Math.min(1,(x-a)/(b-a)));return t*t*(3-2*t);};
 const bell=(x,c,w)=>Math.exp(-(((x-c)/w)**2));
 function sample(values,y,step){const t=Math.max(0,Math.min(values.length-1,y/step)),i=Math.floor(t);return values[i]+(values[Math.min(i+1,values.length-1)]-values[i])*(t-i);}
 function fromSections(sections,count=40,step=.19){
  const lut={centerX:new Float32Array(count),centerZ:new Float32Array(count),legZ:new Float32Array(count),halfWidth:new Float32Array(count),step};
  for(let i=0;i<count;i++){
   const t=Math.min(sections.rows-1,i*step/sections.height*(sections.rows-1)),a=Math.floor(t),b=Math.min(a+1,sections.rows-1),f=t-a;
   const mix=(x,y)=>x+(y-x)*f,legs=sections.legs,torso=sections.torso;
   lut.centerX[i]=mix((Math.abs(legs[a][0][0])+legs[a][1][0])*.5,(Math.abs(legs[b][0][0])+legs[b][1][0])*.5);
   lut.legZ[i]=mix((legs[a][0][1]+legs[a][1][1])*.5,(legs[b][0][1]+legs[b][1][1])*.5);
   lut.centerZ[i]=mix(torso[a][1],torso[b][1]);
   lut.halfWidth[i]=mix(Math.max(torso[a][2][sections.columns/4],torso[a][2][sections.columns*3/4]),Math.max(torso[b][2][sections.columns/4],torso[b][2][sections.columns*3/4]));
  }
  return lut;
 }
 function point(p,s,lut,chestEnabled=true){
  const [x,y,z]=p,zc=sample(lut.centerZ,y,lut.step),xc=sample(lut.centerX,y,lut.step)*(x<0?-1:1),lz=sample(lut.legZ||lut.centerZ,y,lut.step);
  const width=lut.halfWidth?sample(lut.halfWidth,y,lut.step):.62;
  const torso=1-smooth(width+.015,width+.105,Math.abs(x));
  const scale=((s.hip-1)*bell(y,3.50,.46)+(s.waist-1)*bell(y,4.20,.36))*torso;
  const legScale=(s.thigh-1)*smooth(1.82,2.35,y)*(1-smooth(3.05,3.72,y))+(s.calf-1)*smooth(.10,.55,y)*(1-smooth(1.28,1.70,y));
  const chest=chestEnabled?bell(y,5.38,.42)*(1-smooth(.60,.85,Math.abs(x)))*smooth(.02,.25,z):0;
  const q=[x+x*scale+(x-xc)*legScale,(y-(s.sag-.35)*.10*chest)*Math.max(.35,s.height),z+(z-zc)*scale+(z-lz)*legScale+(s.bust-1)*.25*chest];
  const face=smooth(.02,.78,Math.cos(Math.atan2(x,Math.max(.05,z-zc))))*smooth(.004,.055,z-zc)*torso;
  q[2]+=s.belly*region.bellyDepth*bell(y,region.bellyCenter,region.bellyWidth)*face;
  q[0]*=1+(s.shoulder-1)*smooth(5.30,6.24,y)*(1-smooth(6.30,6.62,y));
  return q;
 }
 function glsl(count,step){
  const lookup=(name,values)=>`float ${name}(float y){float t=clamp(y/${step.toFixed(4)},0.,${count-1}.);int i=int(t),j=min(${count-1},i+1);return mix(${values}[i],${values}[j],t-float(i));}`;
  return `uniform float sWaist,sHip,sThigh,sCalf,sBelly,sHeight,sBust,sSag,sShoulder;
uniform vec2 sHipContact;uniform vec3 sHipOffset;
uniform float sCenterX[${count}],sCenterZ[${count}],sLegZ[${count}],sTorsoWidth[${count}];
float sBell(float x,float c,float w){float t=(x-c)/w;return exp(-t*t);}
${lookup('sLutX','sCenterX')}${lookup('sLutZ','sCenterZ')}${lookup('sLutLegZ','sLegZ')}${lookup('sLutWidth','sTorsoWidth')}
vec3 shapeBody(vec3 p){
 float y=p.y,zc=sLutZ(y),xc=sLutX(y)*(p.x<0.?-1.:1.),lz=sLutLegZ(y),width=sLutWidth(y);
 float torso=1.-smoothstep(width+.015,width+.105,abs(p.x));
 float s=((sHip-1.)*sBell(y,3.50,.46)+(sWaist-1.)*sBell(y,4.20,.36))*torso;
 float ls=(sThigh-1.)*smoothstep(1.82,2.35,y)*(1.-smoothstep(3.05,3.72,y))+(sCalf-1.)*smoothstep(.10,.55,y)*(1.-smoothstep(1.28,1.70,y));
 vec3 q=p;
 q.y=p.y*max(.35,sHeight);
 q.x=p.x+p.x*s+(p.x-xc)*ls;
 q.z=p.z+(p.z-zc)*s+(p.z-lz)*ls;
 float face=smoothstep(.02,.78,cos(atan(p.x,max(.05,p.z-zc))))*smoothstep(.004,.055,p.z-zc)*torso;
 q.z+=sBelly*${region.bellyDepth}*sBell(y,${region.bellyCenter.toFixed(2)},${region.bellyWidth.toFixed(2)})*face;
 q.x*=1.+(sShoulder-1.)*smoothstep(5.30,6.24,y)*(1.-smoothstep(6.30,6.62,y));
 float press=exp(-dot((p.xy-sHipContact)/vec2(.40,.38),(p.xy-sHipContact)/vec2(.40,.38))*1.7)*(1.-smoothstep(-.18,.03,p.z));
 q+=sHipOffset*press;return q;
}
vec3 shapeNormal(vec3 p,vec3 n){
 const float e=.0032;vec3 sp=shapeBody(p);
 vec3 dx=(shapeBody(p+vec3(e,0.,0.))-sp)/e,dy=(shapeBody(p+vec3(0.,e,0.))-sp)/e,dz=(shapeBody(p+vec3(0.,0.,e))-sp)/e;
 return normalize(cross(dy,dz)*n.x+cross(dz,dx)*n.y+cross(dx,dy)*n.z);
}
`;
 }
 const api={region,fromSections,point,glsl};
 if(typeof module!=='undefined'&&module.exports)module.exports=api;else scope.MellaShape=api;
})(typeof self!=='undefined'?self:globalThis);
