'use strict';
// Water owns its buffers. Garment colour, cut masks and pose attributes stay with their owners.
const WaterEffects=(()=>{
 const mobile=matchMedia('(max-width:700px)').matches,MAX_AIR=mobile?400:1200,MAX_DROPS=mobile?48:128,N=128;
 const records=new Map(),stored=new Map(),listeners=[],touches=new Map();
 const group=new THREE.Group();group.name='studio-water';group.userData.excludeReflection=true;scene.add(group);
 const floorY=Environment.floorY,bounds=new THREE.Box3(new THREE.Vector3(-8,floorY,-4.4),new THREE.Vector3(8,Environment.bounds.max.y,9)),width=bounds.max.x-bounds.min.x,depth=bounds.max.z-bounds.min.z;
 const field=new Float32Array(N*N),velocity=new Float32Array(N*N),ripple=new Float32Array(N*N),pixels=new Uint8Array(N*N*4),activeCells=new Set();
 const fieldTexture=new THREE.DataTexture(pixels,N,N,THREE.RGBAFormat);fieldTexture.minFilter=fieldTexture.magFilter=THREE.LinearFilter;
 const reflection=Environment.getReflection(),waterLight={value:new THREE.Color(.94,.82,.65)};
 const puddleMaterial=new THREE.ShaderMaterial({transparent:true,depthWrite:false,side:THREE.DoubleSide,uniforms:{
  waterField:{value:fieldTexture},reflectionMap:{value:reflection.texture},reflectionMatrix:{value:reflection.matrix},waterLight,texel:{value:1/N}},
  vertexShader:`varying vec2 waterUv;varying vec4 waterMirror;varying vec3 waterWorld;uniform mat4 reflectionMatrix;
   void main(){waterUv=uv;vec4 w=modelMatrix*vec4(position,1.);waterWorld=w.xyz;waterMirror=reflectionMatrix*w;gl_Position=projectionMatrix*viewMatrix*w;}`,
  fragmentShader:`uniform sampler2D waterField,reflectionMap;uniform vec3 waterLight;uniform float texel;varying vec2 waterUv;varying vec4 waterMirror;varying vec3 waterWorld;
   void main(){vec2 p=waterWorld.xz;
    vec2 fieldUv=waterUv+texel*(.21*sin(p.yx*19.+sin(p*13.))+.072*sin(p*43.-p.yx*17.));
    vec4 f=texture2D(waterField,fieldUv);float coverage=smoothstep(.009,.061,f.r);if(coverage<.005)discard;
    vec2 gradient=vec2(texture2D(waterField,fieldUv+vec2(texel,0.)).r-texture2D(waterField,fieldUv-vec2(texel,0.)).r,
     texture2D(waterField,fieldUv+vec2(0.,texel)).r-texture2D(waterField,fieldUv-vec2(0.,texel)).r);
    float wave=f.g-128./255.;
    vec2 uv=waterMirror.xy/waterMirror.w+gradient*(.012+.045*wave)+wave*vec2(.026,-.018);
    vec3 reflected=texture2D(reflectionMap,clamp(uv,.001,.999)).rgb;vec3 V=normalize(cameraPosition-waterWorld);
    float fresnel=.16+.72*pow(1.-abs(V.y),3.);
    float irregular=.86+.14*sin(p.x*3.7+p.y*2.1+sin(p.y*5.));
    float rim=1.-smoothstep(.014,.051,f.r*irregular);
    float glint=max(0.,dot(gradient,vec2(-.65,.76)))/(length(gradient)+.001);
    vec3 tint=mix(vec3(.035,.047,.062),reflected,.44+.56*fresnel);
    float glimmer=pow(glint,6.)*(.014+.42*abs(wave))*smoothstep(.02,.16,length(gradient));
    float edge=rim*(.038+.51*pow(glint,5.))*(.77+.23*sin(p.x*26.+p.y*37.));
    gl_FragColor=vec4(tint+waterLight*(edge+glimmer),coverage*(.48+.44*fresnel));}`});
 const puddle=new THREE.Mesh(new THREE.PlaneGeometry(width,depth),puddleMaterial);puddle.visible=false;puddle.rotation.x=-Math.PI/2;
 puddle.position.set((bounds.min.x+bounds.max.x)/2,floorY+.014,(bounds.min.z+bounds.max.z)/2);puddle.renderOrder=3;group.add(puddle);
 const farView={value:0};
 const beadGeometry=new THREE.SphereGeometry(1,12,8),beadMaterial=new THREE.ShaderMaterial({transparent:true,depthWrite:false,uniforms:{waterLight,farView},
  vertexShader:`varying vec3 beadNormal;
   void main(){vec4 p=vec4(position,1.);vec3 n=normal;
    #ifdef USE_INSTANCING
     mat3 basis=mat3(instanceMatrix);
     n=basis*(n/vec3(dot(basis[0],basis[0]),dot(basis[1],basis[1]),dot(basis[2],basis[2])));
     p=instanceMatrix*p;
    #endif
    beadNormal=normalMatrix*n;gl_Position=projectionMatrix*modelViewMatrix*p;}`,
  fragmentShader:`varying vec3 beadNormal;uniform vec3 waterLight;uniform float farView;
   void main(){vec3 n=normalize(beadNormal);
    float rim=pow(1.-clamp(n.z,0.,1.),1.4)*smoothstep(-.2,.9,n.y-.45*n.x);
    // At full-body scale a narrow highlight often falls between samples.
    float glint=pow(max(0.,dot(n,normalize(vec3(-.38,.55,.77)))),38.-28.*farView);
    float caustic=pow(max(0.,dot(n,normalize(vec3(.24,-.72,.65)))),14.-9.*farView);
    float shine=clamp((.6+.25*farView)*rim+1.16*glint+(.39+.28*farView)*caustic,0.,1.);
    gl_FragColor=vec4(mix(vec3(.35,.46,.53),mix(waterLight,vec3(1.),.76),shine),.08+.18*farView+.79*shine);}`});
 const airMesh=new THREE.InstancedMesh(beadGeometry,beadMaterial,MAX_AIR),dropMesh=new THREE.InstancedMesh(beadGeometry,beadMaterial,MAX_DROPS);
 for(const mesh of [airMesh,dropMesh]){mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);mesh.frustumCulled=false;mesh.count=0;mesh.visible=false;mesh.renderOrder=4;group.add(mesh);}
 const air=new Float32Array(MAX_AIR*10),airTargets=new Array(MAX_AIR).fill(null),drops=[],pendingDrops=[];
 const dummy=new THREE.Object3D(),ray=new THREE.Raycaster(),collisionRay=new THREE.Ray(),ndc=new THREE.Vector2(),gravity=new THREE.Vector3(0,-9.81,0),up=new THREE.Vector3(0,1,0);
 let cursor=0,rng=0x6d2b79f5,tool='none',gesture=null,priorHaptics=true,emission=0,simulationTime=0,fieldTime=0,disposed=false,statusTime=0;
 const random=()=>{rng^=rng<<13;rng^=rng>>>17;rng^=rng<<5;return (rng>>>0)/4294967296;};
 const clamp=(n,a,b)=>Math.max(a,Math.min(b,n));
 // Each throw is a short travelling sheet, not a permanent ray to the cursor.
 // Reuse one small indexed mesh for the coherent water and the impact waves.
 const pours=[],MAX_POURS=6,FLIGHT=.31,TAIL=.29,WAVE=.55,ROWS=32,COLS=13,RING=96;
 const waterGeometry=new THREE.BufferGeometry(),verticesPer=(ROWS+1)*COLS+4*(RING+1);
 const positions=new Float32Array(MAX_POURS*verticesPer*3),uvs=new Float32Array(MAX_POURS*verticesPer*2),indices=[];
 for(let s=0;s<MAX_POURS;s++){
  const base=s*verticesPer;
  for(let i=0;i<ROWS;i++)for(let j=0;j<COLS-1;j++){
   const k=base+i*COLS+j;indices.push(k,k+COLS,k+1,k+1,k+COLS,k+COLS+1);
  }
  for(let wave=0;wave<2;wave++)for(let i=0;i<RING;i++){
   const k=base+(ROWS+1)*COLS+2*(wave*(RING+1)+i);indices.push(k,k+1,k+2,k+1,k+3,k+2);
  }
 }
 waterGeometry.setIndex(indices);
 waterGeometry.setAttribute('position',new THREE.BufferAttribute(positions,3).setUsage(THREE.DynamicDrawUsage));
 waterGeometry.setAttribute('uv',new THREE.BufferAttribute(uvs,2).setUsage(THREE.DynamicDrawUsage));
 const backdrop={value:null},crop={value:new THREE.Vector4()};
 const sheetMaterial=new THREE.ShaderMaterial({transparent:true,depthWrite:false,side:THREE.DoubleSide,uniforms:{waterLight,farSheet:farView,backdrop,crop,waterField:{value:fieldTexture},floorBounds:{value:new THREE.Vector4(bounds.min.x,bounds.max.z,width,depth)}},
  vertexShader:`varying vec2 sheetUv,fieldUv;varying float phase;uniform vec4 floorBounds;
   void main(){sheetUv=uv;phase=dot(position,vec3(2.7,3.4,1.8));fieldUv=(position.xz-floorBounds.xy)*vec2(1.,-1.)/floorBounds.zw;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
  fragmentShader:`varying vec2 sheetUv,fieldUv;varying float phase;uniform vec3 waterLight;uniform sampler2D waterField,backdrop;uniform vec4 crop;uniform float farSheet;
   void main(){float u=sheetUv.x,v=sheetUv.y;
    if(u>1.1){float crest=1.-smoothstep(.025,.13,abs(u-2.82));
     float wet=smoothstep(.002,.035,texture2D(waterField,fieldUv).r);
     float shine=crest*smoothstep(-.23,.94,sin(phase*6.2)+.55*sin(phase*17.));
     float veil=smoothstep(2.16,2.68,u)*(1.-smoothstep(2.83,3.,u));
     gl_FragColor=vec4(mix(vec3(.18,.3,.38),mix(waterLight,vec3(1.),.5),shine),(.32+.47*shine)*veil*v*wet);return;}
    // Keep a continuous core; the two thinner shoulders break away at different times.
    float head=1.-smoothstep(.09,.48,v);
    float x=u+.10*sin(14.*v+2.*u+phase)+.06*sin(31.*v-5.*u);
    float roll=sin(5.*x+7.*v+phase+1.45*sin(13.*v+3.*u));
    float ripple=sin(27.*v+6.*u+1.8*roll)*sin(14.*x-11.*v-phase);
    float split=sin(phase+v*12.+2.7*x);
    float branch=abs(x+.085*split)-(.52+.21*head+.09*roll);
    float lobe=max(.48+(.16+.14*farSheet)*head-.20*v-abs(x),.15+.085*head-.10*v+.10*split-abs(branch));
    float axis=x+.055*roll;
     float core=exp(-pow(abs(axis)/(.27+.055*v+.27*farSheet),2.));
    float breakup=sin(9.*x+18.*v+phase)*sin(15.*x-11.*v+phase*1.7);
    float flute=sin(35.*x+10.*v+2.*roll+phase);
     float film=lobe+.055*roll+.065*ripple+.03*flute+.42*core-.14*smoothstep(.6,1.,v);
    float mask=smoothstep(-.035,.035,film)*smoothstep(0.,.045,v)*(1.-smoothstep(.83,1.,v));
    float holes=(.035+.11*farSheet)*smoothstep(.18,.55,abs(x))*(1.-head)*smoothstep(.16,.82,v);
    mask*=1.-holes*(.5+.5*breakup);
    if(mask<.005)discard;
    float depth=clamp(sqrt(max(0.,film))*(1.-.22*v)+.43*core,0.,1.);
    float lens=(.64+.36*head)*farSheet;
    vec2 slope=vec2(.52*x+.31*roll+3.1*axis*core,.72*head+.35*ripple-.36*v);
    slope+=lens*vec2(.38*x,3.*v-.82)+.15*vec2(flute,ripple);
    vec2 st=(gl_FragCoord.xy-crop.xy+clamp(slope,-1.,1.)*(3.+13.*depth))/crop.zw;
    vec3 behind=texture2D(backdrop,clamp(st,0.,1.)).rgb;
    float rim=exp(-34.*abs(film-.024))*smoothstep(-.6,.75,ripple-.45*roll);
    float glint=smoothstep(.78,1.28,ripple-.38*roll+.33*flute);
    float ridge=exp(-(31.-13.*farSheet)*abs(axis+.18+.04*ripple))*(.56+.34*ripple);
    float lip=exp(-27.*abs(film-.13-.055*ripple))*smoothstep(-.45,.55,roll-x);
    float shine=min(1.,.86*rim+.64*glint+ridge+(.24+.53*lens)*lip);
    vec3 body=behind*(1.-vec3(.20,.12,.07)*depth)+vec3(.08,.13,.16)*depth*(.84+.36*roll);
    body+=vec3(.14,.17,.19)*lens*depth*(.72+.42*ripple+.18*flute);
    body+=waterLight*core*(.055+.14*lens)*(.88-.58*roll);
    vec3 c=mix(body,mix(waterLight,vec3(1.),.68),shine);
     gl_FragColor=vec4(c,mask*min(.98,.49+.24*farSheet+.54*depth+.66*shine+.14*core));}`});
 const sheets=new THREE.Mesh(waterGeometry,sheetMaterial);sheets.name='pour-sheets-and-ripples';sheets.frustumCulled=false;sheets.renderOrder=4;sheets.visible=false;group.add(sheets);
 // Only flying sheets refract. Grow the reusable copy in tiles, never beyond the viewport.
 const viewport=new THREE.Vector4(),offset=new THREE.Vector2(),projected=new THREE.Vector3();
 sheets.onBeforeRender=(renderer,scene,view)=>{
  renderer.getCurrentViewport(viewport);
  const {x,y,z:w,w:h}=viewport;
  let left=w,right=0,bottom=h,top=0;
  for(let s=0;s<pours.length;s++){
   if(pours[s].age>=FLIGHT+TAIL)continue;
   for(let i=s*verticesPer,end=i+(ROWS+1)*COLS;i<end;i++){
    projected.fromArray(positions,i*3).project(view);
    const px=(projected.x+1)*w*.5,py=(projected.y+1)*h*.5;
    left=Math.min(left,px);right=Math.max(right,px);bottom=Math.min(bottom,py);top=Math.max(top,py);
   }
  }
  if(left>=right||bottom>=top)return;
  const previous=backdrop.value;
  const cw=Math.min(w,Math.max(previous?.image.width||0,Math.ceil((right-left+32)/128)*128));
  const ch=Math.min(h,Math.max(previous?.image.height||0,Math.ceil((top-bottom+32)/128)*128));
  if(!previous||previous.image.width!==cw||previous.image.height!==ch){
   previous?.dispose();
   const texture=backdrop.value=new THREE.FramebufferTexture(cw,ch);
   texture.minFilter=texture.magFilter=THREE.LinearFilter;
  }
  offset.set(x+clamp(Math.floor(left)-16,0,w-cw),y+clamp(Math.floor(bottom)-16,0,h-ch));
  crop.value.set(offset.x,offset.y,cw,ch);
  renderer.copyFramebufferToTexture(backdrop.value,offset);
 };
 function drawPours(){
  sheets.visible=!!pours.length;if(!sheets.visible)return;
  const far=farView.value;
  function vertex(i,x,y,z,u,v){positions[i*3]=x;positions[i*3+1]=y;positions[i*3+2]=z;uvs[i*2]=u;uvs[i*2+1]=v;}
  for(let s=0;s<pours.length;s++){
   const p=pours[s],base=s*verticesPer,last=clamp(p.age/FLIGHT,0,1),first=clamp((p.age-TAIL)/FLIGHT,0,1);
   const [ox,oy,oz]=p.origin,[ex,ey,ez]=p.end,[sx,sy,sz]=p.side;
   const normal=new THREE.Vector3(ex-ox,ey-oy,ez-oz),scale=clamp(normal.length()*.55,.4,1.4);
   normal.cross(new THREE.Vector3(sx,sy,sz)).normalize();
   for(let i=0;i<=ROWS;i++){
    const t=first+(last-first)*i/ROWS,pulse=clamp((p.age-FLIGHT*t)/TAIL,0,1),phase=p.phase+pulse*9;
    const head=1-THREE.MathUtils.smoothstep(pulse,.04,.38);
    const span=scale*(.064+.15*t)*(1.10+2.25*far+(.78+.88*far)*head)*Math.sin(Math.PI*pulse)**.36*(1-.36*pulse);
    for(let j=0;j<COLS;j++){
     const u=j*2/(COLS-1)-1,w=span*(u*(1+.13*Math.sin(phase*1.65+u*1.8))+.12*Math.sin(phase));
     const fold=span*((.16-.06*far)*Math.sin(u*8+phase)+(.32+.19*far+(.36+.18*far)*head)*Math.sqrt(1-u*u)+.32*Math.exp(-8*u*u))*(1-t*t*t);
     vertex(base+i*COLS+j,ox+(ex-ox)*t+sx*w+normal.x*fold,oy+(ey-oy)*t+4.905*FLIGHT*FLIGHT*t*(1-t)+sy*w+normal.y*fold,oz+(ez-oz)*t+sz*w+normal.z*fold,u,pulse);
    }
   }
   const direction=Math.atan2(ez-oz,ex-ox);
   for(let wave=0;wave<2;wave++){
    const age=clamp((p.age-FLIGHT-wave*.105)/(WAVE-wave*.105),0,1),ringBase=base+(ROWS+1)*COLS+wave*2*(RING+1);
    const fade=p.floor&&age>0?Math.sqrt(1-age)*(wave?.72:1):0;
    for(let i=0;i<=RING;i++){
     const a=i*Math.PI*2/RING,forward=Math.cos(a-direction);
     const lobe=Math.sin(a*5+p.phase+wave*2)+.42*Math.sin(a*9-age*4);
     // Keep the lip smooth; small-scale breakup belongs in the opacity, not the silhouette.
     const crest=fade*(.6+.18*forward+.24*lobe);
     const broken=THREE.MathUtils.smoothstep(crest+.23*Math.sin(a*17+p.phase+wave)+.14*Math.sin(a*23-age*5),.08,.85);
     const irregular=1+.1*Math.sin(a*4+p.phase+wave)+.036*Math.sin(a*9-age*5);
     for(let j=0;j<=1;j++){
      const radius=fade?(.06+(.81-.28*wave)*Math.sqrt(age)+(j-.5)*(.091-.05*age+.04*far))*irregular*(1+.32*forward+.08*lobe):0;
      const lift=j*crest*(.055+.044*broken)
       *THREE.MathUtils.smoothstep(age,0,.075)*(1-THREE.MathUtils.smoothstep(age,.09,.42));
      vertex(ringBase+i*2+j,ex+radius*Math.cos(a),floorY+.018+lift,ez+radius*Math.sin(a),2+j,fade*broken);
     }
    }
   }
  }
  waterGeometry.setDrawRange(0,pours.length*(ROWS*(COLS-1)+2*RING)*6);
  waterGeometry.attributes.position.needsUpdate=waterGeometry.attributes.uv.needsUpdate=true;
 }
 function on(target,type,fn,options){target.addEventListener(type,fn,options);listeners.push([target,type,fn,options]);}
 function meshStyle(mesh){
  if(mesh.userData.waterDetached)return mesh.userData.waterDetached;
  const owner=textileOwners.get(mesh),character=CHARACTER.id;
  if(owner?.channel==='upper')return character+':upper:'+upperTextileStyle();
  if(owner?.channel==='color')return character+':stockings:'+fabric.color;
  if(owner?.channel==='skirt')return character+':skirt:'+fabric.skirt;
  if(mesh===REAL_PARTS.upper||mesh===REAL_PARTS.feet)return character+':skin';
  if(mesh===REAL_PARTS.parts.get('source-dress'))return character+':native-dress';
  if(mesh.name.startsWith('stocking-gusset-'))return character+':'+mesh.name+':'+fabric.color;
  return character+':garment:'+(mesh.name||'cloth');
 }
 function geometryId(mesh,ordinal){
  const g=mesh.geometry,p=mesh===REAL_PARTS.stockingFeet?g.attributes.garmentRest:g.attributes.position,index=g.index;let hash=2166136261;
  // v1 archives address wet vertices and drops by the original sample hash.
  // Re-fitting the seams changed positions only, not row/face order.
  const ribbon=mesh.name==='upper-wear-straps'?0:mesh.name==='lined-shoulder-straps'?1:-1;
  if(ribbon>=0){
   const keys={mella:['3ac090ef','13200375'],'tripo-06':['7f71d507','40cd7fb1'],'tripo-07':['9dab733f','1b1890ea']};
   return mesh.name+':'+ordinal+':'+p.count+':'+index.count+':'+keys[CHARACTER.id][ribbon];
  }
  for(let i=0;i<Math.min(p.count,64);i++){const k=Math.floor(i*(p.count-1)/Math.max(1,Math.min(p.count,64)-1));hash=Math.imul(hash^Math.round(p.getX(k)*10000),16777619);hash=Math.imul(hash^Math.round(p.getY(k)*10000),16777619);hash=Math.imul(hash^Math.round(p.getZ(k)*10000),16777619);}
  return (mesh.name||'surface')+':'+ordinal+':'+p.count+':'+(index?.count||p.count)+':'+(hash>>>0).toString(16);
 }
 function topology(position,faces){
  const count=position.count;
  const faceCount=faces.length/3,adj=Array.from({length:count},()=>new Set()),neighbors=new Int32Array(faces.length).fill(-1),edges=new Map();
  for(let f=0;f<faceCount;f++){
   for(let k=0;k<3;k++){
    const a=faces[f*3+(k+1)%3],b=faces[f*3+(k+2)%3];adj[a].add(b);adj[b].add(a);
    const key=Math.min(a,b)*count+Math.max(a,b),other=edges.get(key);
    if(other!==undefined){neighbors[f*3+k]=Math.floor(other/3);neighbors[other]=f;edges.delete(key);}else edges.set(key,f*3+k);
   }
  }
  // A UV split duplicates both ends of an edge. Only pair opposite, coincident boundaries.
  const seams=new Map(),coord=i=>position.getX(i)+','+position.getY(i)+','+position.getZ(i);
  for(const edge of edges.values()){
   const start=edge-edge%3,a=faces[start+(edge+1)%3],b=faces[start+(edge+2)%3];
   const x=coord(a),y=coord(b);if(x===y)continue;
   const reverse=y+'|'+x,other=seams.get(reverse);
   if(!other){seams.set(x+'|'+y,{edge,a,b});continue;}
   seams.delete(reverse);neighbors[edge]=Math.floor(other.edge/3);neighbors[other.edge]=Math.floor(edge/3);
   if(a!==other.b){adj[a].add(other.b);adj[other.b].add(a);}
   if(b!==other.a){adj[b].add(other.a);adj[other.a].add(b);}
  }
  return {neighbors,adj:adj.map(s=>Uint32Array.from(s))};
 }
 function injectMaterial(record){
  const m=record.mesh.material;
  if(m.userData.waterInstalled)return;
  const vertexHeader='attribute vec2 waterWet;varying vec2 vWaterWet;varying vec3 vWaterPoint,vWaterNormal;\n';
  const fragmentHeader='varying vec2 vWaterWet;varying vec3 vWaterPoint,vWaterNormal;uniform vec3 waterLight;\n';
  const fragmentFinish=`\n// STUDIO_WATER_FRAGMENT
   float waterS=clamp(vWaterWet.x,0.,1.),waterF=clamp(vWaterWet.y,0.,1.);
   vec3 waterN=normalize(vWaterNormal),waterV=normalize(cameraPosition-vWaterPoint),waterH=normalize(waterV+normalize(vec3(-.6,.85,.7)));
   float waterSpec=max(dot(waterN,waterH),0.),waterRim=1.-min(1.,abs(dot(waterN,waterV)));
   float waterFilm=waterF*(.055+.28*pow(waterSpec,8.)+.92*pow(waterSpec,110.)+.32*pow(waterRim,3.));
   gl_FragColor.rgb=gl_FragColor.rgb*(1.-.58*waterS)+waterLight*waterFilm;
   gl_FragColor.a+=gl_FragColor.a*(1.-gl_FragColor.a)*waterS*.8;\n`;
  record.materialOriginal={compile:m.onBeforeCompile,key:m.customProgramCacheKey,vertex:m.vertexShader,fragment:m.fragmentShader,clearcoat:m.clearcoat};
  if(m.isShaderMaterial){
   if(!m.vertexShader.includes('attribute vec2 waterWet'))m.vertexShader=vertexHeader+m.vertexShader.replace('void main(){','void main(){vWaterWet=waterWet;').replace(/}\s*$/,'vWaterPoint=vPoint;vWaterNormal=vNormal;\n}');
   if(!m.fragmentShader.includes('STUDIO_WATER_FRAGMENT'))m.fragmentShader=fragmentHeader+m.fragmentShader.replace(/}\s*$/,fragmentFinish+'}');
   m.uniforms.waterLight=waterLight;
  }else if(m.isMeshPhysicalMaterial||m.isMeshStandardMaterial){
   const compile=m.onBeforeCompile,key=m.customProgramCacheKey;
   m.onBeforeCompile=function(shader,renderer){
    compile.call(this,shader,renderer);shader.uniforms.waterLight=waterLight;
    shader.vertexShader=vertexHeader+shader.vertexShader.replace('void main() {','void main() {vWaterWet=waterWet;').replace(/}\s*$/,'vWaterPoint=(modelMatrix*vec4(transformed,1.)).xyz;vWaterNormal=mat3(modelMatrix)*objectNormal;\n}');
    shader.fragmentShader=fragmentHeader+shader.fragmentShader.replace('#include <roughnessmap_fragment>','#include <roughnessmap_fragment>\nroughnessFactor=mix(roughnessFactor,.09,clamp(vWaterWet.y,0.,1.)*.88);').replace('#include <opaque_fragment>','#include <opaque_fragment>'+fragmentFinish);
   };
   m.customProgramCacheKey=()=>key.call(m)+'-water-v1';
  }
  m.userData.waterInstalled=true;m.needsUpdate=true;
 }
 function bind(mesh,id,detached=false){
  if(records.has(mesh)&&records.get(mesh).geometry===mesh.geometry)return records.get(mesh);
  const g=mesh.geometry,count=g.attributes.position.count,wet=new Float32Array(count*2);
  // Snapshot the original triangles before tearing, but only build connectivity on first contact.
  const faces=g.index?new Uint32Array(g.index.array):Uint32Array.from({length:count},(_,i)=>i);
  let graph;
  const record={mesh,geometry:g,id,style:meshStyle(mesh),wet,active:new Set(),faces,detached,proxy:null,pending:new Float32Array(wet.length),disposed:false,
   get adj(){return (graph??=topology(g.attributes.position,faces)).adj;},
   get neighbors(){return (graph??=topology(g.attributes.position,faces)).neighbors;}};
  // The raised fibres reuse the skirt geometry. Keep its hit field bound for both materials.
  if(mesh!==skirtPile)g.setAttribute('waterWet',new THREE.BufferAttribute(wet,2).setUsage(THREE.DynamicDrawUsage));
  records.set(mesh,record);injectMaterial(record);
  const previous=stored.get(record.style+'|'+id);if(previous?.length===wet.length){wet.set(previous);for(let i=0;i<wet.length;i+=2)if(wet[i]+wet[i+1]>.0001)record.active.add(i/2);}
  record.onDispose=()=>{stored.set(record.style+'|'+id,wet.slice());record.disposed=true;if(records.get(mesh)===record)records.delete(mesh);if(record.proxy){record.proxy.geometry.dispose();record.proxy.material.dispose();}for(let i=drops.length-1;i>=0;i--)if(drops[i].record===record)drops.splice(i,1);};
  g.addEventListener('dispose',record.onDispose);return record;
 }
 function collect(){
  if(disposed||!REAL_PARTS.upper)return;
  const meshes=[...new Set([...feedbackMeshes,...lowerGussetStockings.values(),REAL_PARTS.upper,REAL_PARTS.feet].filter(m=>m?.geometry&&m.material))],ordinals=new Map();
  for(const mesh of meshes){const name=mesh.name||'surface',ordinal=ordinals.get(name)||0;ordinals.set(name,ordinal+1);bind(mesh,geometryId(mesh,ordinal));}
  for(let i=pendingDrops.length-1;i>=0;i--){const d=pendingDrops[i],r=[...records.values()].find(r=>d.key.endsWith('|'+r.id));if(r&&d.face<r.faces.length/3){drops.push({...d,record:r});pendingDrops.splice(i,1);}}
 }
 function syncStyles(){
  for(const r of records.values()){
   const style=meshStyle(r.mesh);if(style===r.style)continue;
   stored.set(r.style+'|'+r.id,r.wet.slice());r.style=style;r.wet.fill(0);r.active.clear();
   const next=stored.get(style+'|'+r.id);if(next?.length===r.wet.length)r.wet.set(next);
   for(let i=0;i<r.wet.length;i+=2)if(r.wet[i]+r.wet[i+1]>.0001)r.active.add(i/2);
   r.geometry.attributes.waterWet.needsUpdate=true;
  }
 }
 function visible(r){for(let p=r.mesh;p;p=p.parent)if(!p.visible)return false;return r.mesh.material.visible!==false&&!r.disposed;}
 function point(r,index){
  const mesh=r.mesh,a=r.geometry.attributes;let p;
  if(r.detached)p=new THREE.Vector3().fromBufferAttribute(a.position,index);
  else if(POSE.id&&a.posePosition&&poseEnabled.value)p=posedClothPoint(mesh,index);
  else if(mesh===REAL_PARTS.upper||mesh===REAL_PARTS.feet)p=bodyShapePoint(mesh,index);
  else p=clothPoint(mesh,new THREE.Vector3().fromBufferAttribute(a.position,index),index);
  return p.applyMatrix4(mesh.matrixWorld);
 }
 function triangle(r,f){return [0,1,2].map(k=>point(r,r.faces[f*3+k]));}
 function anchor(r,f,bary){const t=triangle(r,f);return {point:t[0].clone().multiplyScalar(bary[0]).addScaledVector(t[1],bary[1]).addScaledVector(t[2],bary[2]),normal:new THREE.Triangle(...t).getNormal(new THREE.Vector3()),triangle:t};}
 function intact(r,f,bary){
  const mesh=r.mesh,g=r.geometry,a=g.attributes,source=a.garmentRest||a.damageRest||a.position,rest=new THREE.Vector3(),uv=new THREE.Vector2();
  for(let k=0;k<3;k++){const i=r.faces[f*3+k];rest.addScaledVector(new THREE.Vector3().fromBufferAttribute(source,i),bary[k]);if(a.uv)uv.addScaledVector(new THREE.Vector2().fromBufferAttribute(a.uv,i),bary[k]);}
  if(!r.detached&&openRearGap(mesh,rest))return false;
  if(mesh===REAL_PARTS.parts.get('bodice')){const b=upperWearBounds(rest,upperFabric.style);if(rest.y<b[0]||rest.y>b[1])return false;}
  if(mesh===REAL_PARTS.stockingFeet&&rest.y>.02)return false;
  const owner=textileOwners.get(mesh)||r.sourceOwner;if(!owner)return true;
  const chart=owner.channel==='upper'?new THREE.Vector2(Math.atan2(rest.x,rest.z)/TAU+.5,(rest.y-4)/2.4):uv;
  const u=((chart.x%1)+1)%1,v=((chart.y%1)+1)%1;
  return owner.pen.getImageData(Math.floor(u*owner.mask.width),Math.min(owner.mask.height-1,Math.floor((1-v)*owner.mask.height)),1,1).data[0]>=31;
 }
 function makeProxy(r){
  if(!r.proxy){const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.BufferAttribute(new Float32Array(r.geometry.attributes.position.count*3),3));g.setIndex(new THREE.BufferAttribute(r.faces,1));if(r.geometry.attributes.uv)g.setAttribute('uv',r.geometry.attributes.uv);r.proxy=new THREE.Mesh(g,new THREE.MeshBasicMaterial({side:THREE.DoubleSide}));}
  const p=r.proxy.geometry.attributes.position;for(let i=0;i<p.count;i++){const v=point(r,i);p.setXYZ(i,v.x,v.y,v.z);}r.proxy.geometry.computeBoundingSphere();return r.proxy;
 }
 function setRay(event){const rect=canvas.getBoundingClientRect();ndc.set((event.clientX-rect.left)/rect.width*2-1,1-(event.clientY-rect.top)/rect.height*2);ray.setFromCamera(ndc,camera);}
 function pick(event){
  if(!REAL_PARTS.ready||POSE.busy)return null;
  scene.updateMatrixWorld(true);setRay(event);
  // Existing picker is authoritative for visible cloth and its shader cut mask.
  const cloth=pickCloth(event);let best=null;
  if(cloth){const r=records.get(cloth.mesh);if(r){
   const existing=POSE.id?posedClothProxy.get(cloth.mesh):clothProxies.find(p=>p.userData.garment===cloth.mesh),proxy=existing||makeProxy(r);
   const hits=ray.intersectObject(proxy);
   // A lifted hem can leave only the far, reversed panel under the pointer. Check the
   // leading edge of the pour, never a hole through a nearer panel or a two-sided pose.
   if(tool==='pour'&&cloth.mesh===skirt&&skirt.material.side===THREE.FrontSide&&hits.length===1&&
      hits[0].face.normal.clone().transformDirection(proxy.matrixWorld).dot(ray.ray.direction)>0){
    const probe=new THREE.Raycaster(),edge=ndc.clone();edge.y+=2*Math.min(8/canvas.clientHeight,.12/camHeight);
    probe.setFromCamera(edge,camera);
    const visibleProxies=clothProxies.filter(p=>p.userData.garment.material.visible&&clothVisible(p.userData.garment));
    const lip=probe.intersectObjects([clothSkin,...visibleProxies],false).find(h=>h.object!==clothSkin||visibleSkinHit(h));
    if(lip?.object===proxy&&lip.distance<hits[0].distance&&lip.face.normal.clone().transformDirection(proxy.matrixWorld).dot(probe.ray.direction)<0)hits.unshift(lip);
   }
   for(const hit of hits){const local=hit.point.clone();if(existing)local.applyMatrix4(proxy.matrixWorld.clone().invert());const p=proxy.geometry.attributes.position,f=hit.face,bary=THREE.Triangle.getBarycoord(local,...[f.a,f.b,f.c].map(i=>new THREE.Vector3().fromBufferAttribute(p,i)),new THREE.Vector3()).toArray();
    if(intact(r,hit.faceIndex,bary)){best={record:r,face:hit.faceIndex,bary,point:hit.point,normal:hit.face.normal.clone().transformDirection(proxy.matrixWorld),distance:hit.distance};break;}
   }
  }}
  // Skin behind a cut is a separate recipient; intact cloth always wins its depth test.
  for(const r of records.values())if((r.mesh===REAL_PARTS.upper||r.detached)&&visible(r)){
   const existing=r.mesh===REAL_PARTS.upper?(POSE.id?posedClothProxy.get(r.mesh):clothSkin):null,proxy=existing||makeProxy(r);for(const hit of ray.intersectObject(proxy)){
    if(best&&hit.distance>=best.distance-.006)break;
    const f=hit.face,p=proxy.geometry.attributes.position,local=hit.point.clone();if(existing)local.applyMatrix4(proxy.matrixWorld.clone().invert());
    const bary=THREE.Triangle.getBarycoord(local,...[f.a,f.b,f.c].map(i=>new THREE.Vector3().fromBufferAttribute(p,i)),new THREE.Vector3()).toArray();
    if(r.mesh===REAL_PARTS.upper){
     if(existing&&!visibleSkinHit(hit))continue;
    }
    if(!intact(r,hit.faceIndex,bary))continue;
    best={record:r,face:hit.faceIndex,bary,point:hit.point,normal:hit.face.normal.clone().transformDirection(proxy.matrixWorld),distance:hit.distance};break;
   }
  }
  if(best)return best;
  const floor=ray.ray.intersectPlane(new THREE.Plane(up,-floorY),new THREE.Vector3());
  if(floor&&floor.x>bounds.min.x&&floor.x<bounds.max.x&&floor.z>bounds.min.z&&floor.z<bounds.max.z)return {point:floor,normal:up.clone(),floor:true};
  return null;
 }
 function wetPatch(r,face,bary,amount,radius){
  const a=r.geometry.attributes.garmentRest||r.geometry.attributes.position,ids=[0,1,2].map(k=>r.faces[face*3+k]),center=new THREE.Vector3();
  for(let k=0;k<3;k++)center.addScaledVector(new THREE.Vector3().fromBufferAttribute(a,ids[k]),bary[k]);
  const queue=ids.slice(),seen=new Set(queue);let n=0;
  while(n<queue.length&&n<600){const i=queue[n++],p=new THREE.Vector3().fromBufferAttribute(a,i),distance=p.distanceTo(center);if(distance>radius)continue;
   const weight=Math.pow(1-distance/radius,1.5),k=i*2;
   if(amount>0){r.wet[k]=clamp(r.wet[k]+amount*weight*.6,0,1);r.wet[k+1]=clamp(r.wet[k+1]+amount*weight,0,1);}else{r.wet[k]=Math.max(0,r.wet[k]+amount*weight*.65);r.wet[k+1]=Math.max(0,r.wet[k+1]+amount*weight);}
   r.active.add(i);for(const neighbor of r.adj[i])if(!seen.has(neighbor)){seen.add(neighbor);queue.push(neighbor);}
  }
  r.geometry.attributes.waterWet.needsUpdate=true;
 }
 function addDrop(r,face,bary,amount=.06){
  if(drops.length+pendingDrops.length>=MAX_DROPS||!intact(r,face,bary))return;
  drops.push({record:r,key:r.style+'|'+r.id,face,bary:bary.slice(),volume:amount,speed:.05+random()*.04,age:0});
 }
 function spawn(position,velocityValue,size=.018,life=3,target=null){
  let i=cursor;for(let n=0;n<MAX_AIR;n++){i=(cursor+n)%MAX_AIR;if(air[i*10+6]<=0)break;}
  cursor=(i+1)%MAX_AIR;const k=i*10;position.toArray(air,k);velocityValue.toArray(air,k+3);air[k+6]=life;air[k+7]=size;air[k+8]=0;air[k+9]=target?.time||0;airTargets[i]=target;
 }
 function floorIndex(x,z){const ix=Math.floor((x-bounds.min.x)/width*N),iz=Math.floor((bounds.max.z-z)/depth*N);return ix>=0&&ix<N&&iz>=0&&iz<N?iz*N+ix:-1;}
 function floorWater(position,amount,radius=.17){
  const center=floorIndex(position.x,position.z);if(center<0)return;
  const cx=center%N,cz=Math.floor(center/N),rx=Math.ceil(radius/width*N),rz=Math.ceil(radius/depth*N);
  for(let dz=-rz;dz<=rz;dz++)for(let dx=-rx;dx<=rx;dx++){
   const x=cx+dx,z=cz+dz;if(x<0||x>=N||z<0||z>=N)continue;
   const d=Math.hypot(dx*width/N,dz*depth/N);if(d>radius)continue;
   const index=z*N+x,r=d/radius;
   field[index]=clamp(field[index]+amount*(1-r),0,3);
   // The advancing rim carries the impulse; the centre settles behind it.
   velocity[index]+=amount*(amount>0?7*r*(1-r)-.24:.8);activeCells.add(index);
  }
 }
 function emit(hit,mist){
  const right=new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld,0),screenUp=new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld,1),forward=camera.getWorldDirection(new THREE.Vector3());
  const side=ndc.x>.15?-1:1,reach=Math.min(1.8,(camera.top-camera.bottom)*.22/camera.zoom,(camera.right-camera.left)*.32/camera.zoom);
  const origin=hit.point.clone().addScaledVector(forward,-Math.min(mist?1.05:2.5,reach*1.8)).addScaledVector(right,side*reach).addScaledVector(screenUp,reach*.64);
  const across=screenUp.clone().multiplyScalar(.84).addScaledVector(right,-side*.54).normalize();
  if(!mist){
   if(pours.length===MAX_POURS)pours.shift();
   // Keep the convex fold facing the thrower from either side of the screen.
   pours.push({origin:origin.toArray(),end:hit.point.toArray(),side:across.clone().multiplyScalar(-side).toArray(),age:0,phase:random()*Math.PI*2,floor:!!hit.floor});
  }
  const n=mist?1:(mobile?23:37),scale=clamp(origin.distanceTo(hit.point)*.55,.4,1);
  for(let i=0;i<n;i++){
   // Keep one trajectory on the picked triangle; the others break away from the stream.
   const core=!mist&&i===0,spread=mist?.25:core?0:scale*(i%3?.29:.052),w=(random()-.5)*spread*2;
   const target=hit.point.clone().addScaledVector(across,w).addScaledVector(right,(random()-.5)*spread*.55);
   if(hit.floor)target.y=floorY;
   const start=origin.clone().addScaledVector(across,w*.16);
   const t=mist?.17+random()*.065:core?FLIGHT:FLIGHT*(.81+random()*.46),amount=mist?.025:core?.86:.095;
   const v=target.clone().sub(start).addScaledVector(gravity,-.5*t*t).divideScalar(t);
   const radius=mist?.003+random()*.003:(.004+random()**2*.011)*Math.sqrt(scale);
   spawn(start,v,radius,2.5,{record:hit.record,key:hit.record?hit.record.style+'|'+hit.record.id:null,face:hit.face,bary:hit.bary?.slice(),floor:!!hit.floor,point:target.toArray(),time:t,amount,mist});
  }
 }
 function splash(position,normal,travel){
  const ground=!!travel;
   const n=ground?52:36,phase=random()*Math.PI*2;
  const tangent=normal.clone().cross(Math.abs(normal.y)<.9?up:new THREE.Vector3(1,0,0)).normalize();
  const across=normal.clone().cross(tangent);
  for(let j=0;j<n;j++){
   // Low, fast skirt of spray, a slower crown of larger beads and fine high arcs.
    const fine=j%3===0,crown=j%3===1,a=phase+(j+random()*.85)*Math.PI*2/n;
    const speed=(fine?1.35:crown?.72:2.05)+random()*(ground?1.42:1.12);
   const v=tangent.clone().multiplyScalar(Math.cos(a)*speed).addScaledVector(across,Math.sin(a)*speed);
    if(ground)v.addScaledVector(travel,(crown?.30:.66)*speed);
    v.addScaledVector(normal,((fine?3.25:crown?1.55:.42)+random()*(fine?1.12:crown?.98:.66))*(ground?1:.78));
    const size=(fine?.0035:crown?.0095:.005)+random()**2*(fine?.0045:crown?.010:.009);
   spawn(position.clone().addScaledVector(normal,.017),v,size,.9);
  }
  if(ground){
   floorWater(position,.30,.54);
   floorWater(position.clone().addScaledVector(travel,.42),.20,.41);
   floorWater(position.clone().addScaledVector(travel,.82),.12,.25);
  }
 }
 function surfaceImpact(target,from,to){
  const r=target.record;if(!r||r.disposed||target.key!==r.style+'|'+r.id||!visible(r))return null;
  const direction=to.clone().sub(from),length=direction.length();if(length<1e-8)return null;collisionRay.set(from,direction.divideScalar(length));
  const queue=[target.face],seen=new Set(queue),limit=target.mist?48:16;let result=null,nearest=length+.003;
  for(let n=0;n<queue.length&&n<limit;n++){
   const face=queue[n],vertices=triangle(r,face),hit=collisionRay.intersectTriangle(...vertices,false,new THREE.Vector3());
   if(hit){const distance=hit.distanceTo(from);if(distance<=nearest){const bary=THREE.Triangle.getBarycoord(hit,...vertices,new THREE.Vector3()).toArray();if(intact(r,face,bary)){nearest=distance;result={face,bary,point:hit,normal:new THREE.Triangle(...vertices).getNormal(new THREE.Vector3())};}}}
   for(let k=0;k<3;k++){const neighbor=r.neighbors[face*3+k];if(neighbor>=0&&!seen.has(neighbor)){seen.add(neighbor);queue.push(neighbor);}}
  }
  if(result&&result.normal.dot(direction)>0)result.normal.negate();
  return result;
 }
 // Keep small highlights visible at full-body scale without adding water to the simulation.
 let pixel=0;
 function updateScale(){
  pixel=Math.min(.018,camHeight/canvas.clientHeight);
  farView.value=THREE.MathUtils.smoothstep(pixel,.004,.014);
 }
 function updateAir(dt){
  let count=0;
  for(let i=0;i<MAX_AIR;i++){
   const k=i*10;if(air[k+6]<=0)continue;const oldY=air[k+1],previous=new THREE.Vector3().fromArray(air,k);air[k+6]-=dt;air[k+8]+=dt;
   air[k]+=air[k+3]*dt;air[k+1]+=air[k+4]*dt-4.905*dt*dt;air[k+2]+=air[k+5]*dt;air[k+4]-=9.81*dt;
   const target=airTargets[i];
   if(dt>0&&target&&!target.floor&&air[k+8]>=air[k+9]*.45){
    const hit=surfaceImpact(target,previous,new THREE.Vector3().fromArray(air,k));
    if(hit){
     const core=target.time===FLIGHT;
     wetPatch(target.record,hit.face,hit.bary,target.amount,target.mist?.24:core?.28:.12);
     if(core||random()<(target.mist?.18:.33))addDrop(target.record,hit.face,hit.bary,core?.064:.018+random()*.026);
     if(core)splash(hit.point,hit.normal);
     air[k+6]=0;airTargets[i]=null;continue;
    }
    if(air[k+8]>air[k+9]+.18)airTargets[i]=null;
   }
   if(dt>0&&air[k+1]<=floorY+.015&&oldY>floorY){const p=new THREE.Vector3(air[k],floorY+.016,air[k+2]);floorWater(p,air[k+7]*2.5,.18+air[k+7]*4);air[k+6]=0;airTargets[i]=null;continue;}
   if(dt>0&&(air[k+6]<=0||air[k]<bounds.min.x||air[k]>bounds.max.x||air[k+2]<bounds.min.z||air[k+2]>bounds.max.z)){air[k+6]=0;airTargets[i]=null;continue;}
   const speed=new THREE.Vector3().fromArray(air,k+3),size=air[k+7];
   const spray=target?0:farView.value,bead=THREE.MathUtils.smoothstep(size,.004,.015);
   const radius=Math.hypot(size,pixel*(target?.mist?.48:target?1.05:.91+spray*(.42+1.68*bead)));
   const trail=(size+pixel*spray*(.36+.28*bead))*Math.min(3.8,speed.length()*(target?.64:1.06-.41*bead));
   dummy.position.fromArray(air,k);dummy.quaternion.setFromUnitVectors(up,speed.normalize());dummy.scale.set(radius,radius+trail,radius);dummy.updateMatrix();airMesh.setMatrixAt(count++,dummy.matrix);
  }
  airMesh.count=count;airMesh.visible=count>0;if(count)airMesh.instanceMatrix.needsUpdate=true;
 }
 const acrossDrop=new THREE.Vector3(),dropBasis=new THREE.Matrix4();
 function advanceDrops(dt){
  let count=0;
  for(let i=drops.length-1;i>=0;i--){
   const d=drops[i],r=d.record;if(r.disposed){drops.splice(i,1);continue;}
   if(d.key!==r.style+'|'+r.id||!visible(r))continue;
   d.age+=dt;d.volume-=dt*.0016;let a=anchor(r,d.face,d.bary),leave=!intact(r,d.face,d.bary);
   const tangent=gravity.clone().addScaledVector(a.normal,-gravity.dot(a.normal));
   // Small beads meet more resistance relative to their weight than a running drop.
   if(dt>0)d.speed=Math.min(.23,(d.speed+tangent.length()*dt*.026)/(1+dt*.14/d.volume));
   if(!leave&&tangent.lengthSq()>.0001&&dt>0){
    const next=a.point.clone().addScaledVector(tangent.normalize(),d.speed*dt),bary=THREE.Triangle.getBarycoord(next,...a.triangle,new THREE.Vector3());
    for(let crossing=0;crossing<5;crossing++){
     let edge=0;if(bary.y<bary.x)edge=1;if(bary.z<bary.getComponent(edge))edge=2;
     if(bary.getComponent(edge)>=-.00001){d.bary=bary.toArray();break;}
     const neighbor=r.neighbors[d.face*3+edge];if(neighbor<0){leave=true;break;}
     d.face=neighbor;a=anchor(r,d.face,[1/3,1/3,1/3]);THREE.Triangle.getBarycoord(next,...a.triangle,bary);
     if(crossing===4){bary.clampScalar(0,1);bary.divideScalar(bary.x+bary.y+bary.z||1);d.bary=bary.toArray();}
    }
    if(!leave){
     a=anchor(r,d.face,d.bary);
     tangent.copy(gravity).addScaledVector(a.normal,-gravity.dot(a.normal));
     for(let j=0;j<3;j++){
      const vertex=r.faces[d.face*3+j],trail=dt*(.12+.38*d.bary[j]);
      r.wet[vertex*2]=Math.min(1,r.wet[vertex*2]+trail*.55);r.wet[vertex*2+1]=Math.min(1,r.wet[vertex*2+1]+trail);r.active.add(vertex);
     }
     r.geometry.attributes.waterWet.needsUpdate=true;
    }
   }
   if(dt>0&&(leave||d.volume<=.003)){if(leave)spawn(a.point.clone().addScaledVector(a.normal,.016),tangent.clone().multiplyScalar(d.speed).addScaledVector(a.normal,.05),Math.cbrt(d.volume)*.055,3);drops.splice(i,1);continue;}
   const radius=Math.cbrt(d.volume)*Math.max(.033,pixel*5.6),stretch=1+d.speed*.58*tangent.length();
   dummy.position.copy(a.point).addScaledVector(a.normal,radius*.42);
   if(tangent.lengthSq()>.0001){
    tangent.normalize();acrossDrop.crossVectors(a.normal,tangent);
    dummy.quaternion.setFromRotationMatrix(dropBasis.makeBasis(acrossDrop,a.normal,tangent));
   }else dummy.quaternion.setFromUnitVectors(up,a.normal);
   dummy.scale.set(radius/Math.sqrt(stretch),radius*.72,radius*stretch);dummy.updateMatrix();dropMesh.setMatrixAt(count++,dummy.matrix);
  }
  dropMesh.count=count;dropMesh.visible=count>0;if(count)dropMesh.instanceMatrix.needsUpdate=true;
 }
 function diffuseWet(dt){
  for(const r of records.values()){
   if(!r.active.size)continue;const dirty=new Set(r.active),wet=r.wet,delta=r.pending;delta.fill(0);
   for(const i of r.active){
    const k=i*2;delta[k]-=Math.min(wet[k],dt*.0015);delta[k+1]-=Math.min(wet[k+1],dt*.008);
    const neighbors=r.adj[i],rate=dt*.32/Math.max(1,neighbors.length);
    for(const j of neighbors){if(j<i&&r.active.has(j))continue;const transfer=(wet[k]-wet[j*2])*rate;delta[k]-=transfer;delta[j*2]+=transfer;dirty.add(j);}
    const absorb=Math.min(wet[k+1],(1-wet[k])*dt*.06);delta[k]+=absorb;delta[k+1]-=absorb;
   }
   for(const i of dirty){const k=i*2;wet[k]=clamp(wet[k]+delta[k],0,1);wet[k+1]=clamp(wet[k+1]+delta[k+1],0,1);if(wet[k]+wet[k+1]>.0002)r.active.add(i);else{wet[k]=wet[k+1]=0;r.active.delete(i);}}
   r.geometry.attributes.waterWet.needsUpdate=true;
  }
 }
 function updateField(dt){
  const cells=new Set(activeCells),changes=new Map(),velocities=new Map();
  for(const i of cells){
   const x=i%N,z=Math.floor(i/N),neighbors=[];if(x>0)neighbors.push(i-1);if(x<N-1)neighbors.push(i+1);if(z>0)neighbors.push(i-N);if(z<N-1)neighbors.push(i+N);
   let lap=0;changes.set(i,(changes.get(i)||0)-Math.min(field[i],dt*.0018));
   for(const j of neighbors){lap+=ripple[j]-ripple[i];if(j<i&&cells.has(j))continue;
    const impulse=clamp(Math.max(velocity[i],velocity[j])*5,0,1);
    const flow=(field[i]-field[j])*Math.min(.2,dt*(.8+3.8*impulse));changes.set(i,(changes.get(i)||0)-flow);changes.set(j,(changes.get(j)||0)+flow);}
   velocities.set(i,(velocity[i]+lap*dt*13)*Math.exp(-dt*2.8));
  }
  for(const [i,change] of changes){field[i]=clamp(field[i]+change,0,3);velocity[i]=velocities.get(i)||0;ripple[i]=clamp(ripple[i]+velocity[i]*dt,-1,1);
   if(field[i]>.0004||Math.abs(velocity[i])>.0005||Math.abs(ripple[i])>.0005)activeCells.add(i);else{activeCells.delete(i);field[i]=velocity[i]=ripple[i]=0;}
   const k=i*4;pixels[k]=Math.min(255,field[i]*210);pixels[k+1]=clamp(Math.round(128+ripple[i]*110),0,255);pixels[k+2]=0;pixels[k+3]=255;
  }
  puddle.visible=activeCells.size>0;
  if(changes.size)fieldTexture.needsUpdate=true;
 }
 function stopGesture(){
  if(!gesture)return;const id=gesture.id;gesture=null;emission=0;
  if(id>=0&&canvas.hasPointerCapture(id))canvas.releasePointerCapture(id);canvas.style.cursor=tool==='none'?'grab':'crosshair';
 }
 function beginGesture(id,event){
  const hit=pick(event);gesture={id,event,hit,refresh:.12,moved:false};emission=0;
  if(hit&&(tool==='pour'||tool==='mist'))emit(hit,tool==='mist');
 }
 function setTool(value){
  if(!['none','pour','mist','dry','wipe'].includes(value))throw new Error('Unknown water tool');
  // Link the hidden water materials on tool selection, before the first impact.
  if(value!==tool&&(value==='pour'||value==='mist'))renderer.compile(group,camera,scene);
  stopGesture();if(tool==='none'&&value!=='none'){priorHaptics=HAPTICS.enabled;endHaptic(true);release();releaseUpperWear(true);releaseHipInteraction(true);HAPTICS.enabled=false;}
  if(tool!=='none'&&value==='none')HAPTICS.enabled=priorHaptics;
  tool=value;canvas.style.cursor=value==='none'?'grab':'crosshair';
  for(const button of panel.querySelectorAll('[data-water-tool]'))button.setAttribute('aria-pressed',String(button.dataset.waterTool===value));
  panel.querySelector('#waterHint').textContent=value==='none'?'选择工具，在衣物或地面使用。':({pour:'点击泼一次，按住连续泼水，拖动改变落点。',mist:'按住喷雾，缓慢湿润表面。',dry:'按住吹干表面和地面。',wipe:'拖动擦去局部水膜与水滴。'}[value])+' Esc 返回衣料操作。';
 }
 const panel=document.createElement('details');panel.id='waterControls';panel.className='look-group';
 panel.innerHTML=`<summary>水效果</summary><p id="waterHint" class="look-hint">选择工具，在衣物或地面使用。</p><div class="look-seg" role="group" aria-label="水效果工具"><button type="button" data-water-tool="pour" aria-pressed="false">泼水</button><button type="button" data-water-tool="mist" aria-pressed="false">喷雾</button><button type="button" data-water-tool="dry" aria-pressed="false">吹干</button><button type="button" data-water-tool="wipe" aria-pressed="false">擦水</button><button type="button" data-water-tool="none" aria-pressed="true">衣料操作</button></div><div class="look-seg"><button type="button" id="waterPause" aria-pressed="false">暂停模拟</button><button type="button" id="waterSlow" aria-pressed="false">慢动作 0.25×</button><button type="button" id="waterClear">清除全部水分</button></div><output id="waterRead" class="look-hint" aria-live="off">尚未沾水</output>`;clothPane.appendChild(panel);
 const style=document.createElement('style');style.textContent=`#waterControls summary{cursor:pointer;font-size:13px;font-weight:600;color:#405e4b;padding:7px 0}#waterControls .look-hint{border:0;margin:3px 0 8px;padding:0}#waterControls .look-seg{margin:6px 0}#waterRead{display:block;font-variant-numeric:tabular-nums}@media(max-width:700px){#waterControls :is(button,summary){min-height:44px}}`;document.head.appendChild(style);
 on(panel,'click',event=>{const button=event.target.closest('button');if(!button)return;if(button.dataset.waterTool){setTool(button.dataset.waterTool);
   if(tool!=='none'&&matchMedia('(max-width:700px)').matches){setLookPanel(false);canvas.focus({preventScroll:true});toast(button.textContent+'已选中');}}
  if(button.id==='waterPause'){StudioClock.paused=!StudioClock.paused;syncClockUI();}
  if(button.id==='waterSlow'){StudioClock.scale=StudioClock.scale===.25?1:.25;syncClockUI();}
  if(button.id==='waterClear'){clear();panel.querySelector('#waterRead').textContent='全部水分已清除';}
 });
 function syncClockUI(){const pause=panel.querySelector('#waterPause'),slow=panel.querySelector('#waterSlow');pause.setAttribute('aria-pressed',String(StudioClock.paused));pause.textContent=StudioClock.paused?'继续模拟':'暂停模拟';slow.setAttribute('aria-pressed',String(StudioClock.scale===.25));slow.textContent=StudioClock.scale===.25?'正常速度 1×':'慢动作 0.25×';}
 on(window,'pointerdown',event=>{
  if(event.target!==canvas)return;
  if(event.pointerType==='touch')touches.set(event.pointerId,{x:event.clientX,y:event.clientY});
  if(tool==='none')return;
  if(event.pointerType==='touch'&&touches.size>1){if(gesture){contacts.set(gesture.id,{x:gesture.event.clientX,y:gesture.event.clientY});stopGesture();}return;}
  if(event.button!==0||event.altKey||event.shiftKey||event.ctrlKey||event.metaKey)return;
  event.preventDefault();event.stopImmediatePropagation();if(StudioClock.paused||!REAL_PARTS.ready)return;
  beginGesture(event.pointerId,{clientX:event.clientX,clientY:event.clientY});if(event.isTrusted)canvas.setPointerCapture(event.pointerId);canvas.focus({preventScroll:true});
 },{capture:true});
 on(window,'pointermove',event=>{
  if(event.pointerType==='touch'&&touches.has(event.pointerId))touches.set(event.pointerId,{x:event.clientX,y:event.clientY});
  if(!gesture||gesture.id!==event.pointerId)return;
  if(event.altKey||event.shiftKey){stopGesture();return;}
  gesture.event={clientX:event.clientX,clientY:event.clientY};gesture.moved=true;event.preventDefault();event.stopImmediatePropagation();
 },{capture:true});
 for(const type of ['pointerup','pointercancel','lostpointercapture'])on(window,type,event=>{touches.delete(event.pointerId);if(gesture?.id!==event.pointerId)return;stopGesture();event.preventDefault();event.stopImmediatePropagation();},{capture:true});
 on(window,'keydown',event=>{
  if(document.querySelector('dialog:modal'))return;
  if(event.key==='Escape'&&tool!=='none'){setTool('none');event.preventDefault();return;}
  if(event.target!==canvas||tool==='none'||event.code!=='Space')return;event.preventDefault();event.stopImmediatePropagation();
  if(event.repeat||StudioClock.paused)return;const rect=canvas.getBoundingClientRect();beginGesture(-1,{clientX:rect.left+rect.width*.5,clientY:rect.top+rect.height*.55});
 },{capture:true});
 on(window,'keyup',event=>{if(event.code==='Space'&&gesture?.id===-1)stopGesture();},{capture:true});
 on(window,'blur',()=>{stopGesture();touches.clear();});on(document,'visibilitychange',()=>{if(document.hidden){stopGesture();touches.clear();}});
 on(window,'woman-ready',collect);on(window,'wardrobe-ready',collect);REAL_PARTS.prepare.push(collect);
 function applyTool(dt){
  if(!gesture)return;gesture.refresh-=dt;
  if(gesture.moved||gesture.refresh<=0){gesture.hit=pick(gesture.event);gesture.moved=false;gesture.refresh=.12;}
  const hit=gesture.hit;if(!hit)return;
  if(tool==='pour'||tool==='mist'){emission+=dt*(tool==='mist'?(mobile?70:140):5);while(emission>=1){emit(hit,tool==='mist');emission--;}}
  else if(tool==='dry'||tool==='wipe'){
   const strength=dt*(tool==='dry'?.6:2.3),radius=tool==='dry'?.43:.24;
   if(hit.record){wetPatch(hit.record,hit.face,hit.bary,-strength,radius);
    for(let i=drops.length-1;i>=0;i--){const d=drops[i];if(d.record===hit.record&&d.key===hit.record.style+'|'+hit.record.id&&anchor(d.record,d.face,d.bary).point.distanceTo(hit.point)<radius)drops.splice(i,1);}
   }else floorWater(hit.point,-strength,tool==='dry'?.65:.40);
  }
 }
 function update(dt){
  if(disposed)return;syncStyles();dt=StudioClock.paused?0:Math.min(.05,Math.max(0,dt));simulationTime+=dt;statusTime+=dt;
  const previousPixel=pixel;
  updateScale();
  if(dt>0){applyTool(dt);
   for(let i=pours.length-1;i>=0;i--){
    const p=pours[i],previous=p.age;p.age+=dt;
    if(p.floor&&previous<FLIGHT&&p.age>=FLIGHT){
     const travel=new THREE.Vector3(p.end[0]-p.origin[0],0,p.end[2]-p.origin[2]).normalize();
     splash(new THREE.Vector3().fromArray(p.end),up,travel);
    }
    if(p.age>=FLIGHT+(p.floor?WAVE:TAIL))pours.splice(i,1);
   }
   drawPours();updateAir(dt);advanceDrops(dt);fieldTime+=dt;if(fieldTime>=(mobile?.1:.05)){diffuseWet(fieldTime);updateField(fieldTime);fieldTime=0;}}
  else{if(pours.length)drawPours();if(airMesh.count&&previousPixel!==pixel)updateAir(0);advanceDrops(0);}
  const lighting=Environment.getState().lighting;waterLight.value.set(lighting==='moon'?0xa9c4df:lighting==='soft'?0xd8d9d2:0xecd1a4);
  if(statusTime>.4){statusTime=0;panel.querySelector('#waterRead').textContent='空中 '+airMesh.count+' / '+MAX_AIR+' · 表面 '+dropMesh.count+' / '+MAX_DROPS+' · 积水 '+activeCells.size;syncClockUI();}
 }
 function clear(){
  puddle.visible=airMesh.visible=dropMesh.visible=false;
  stopGesture();pours.length=0;sheets.visible=false;air.fill(0);airTargets.fill(null);drops.length=pendingDrops.length=0;stored.clear();field.fill(0);velocity.fill(0);ripple.fill(0);pixels.fill(0);activeCells.clear();fieldTexture.needsUpdate=true;airMesh.count=dropMesh.count=0;
  for(const r of records.values()){r.wet.fill(0);r.active.clear();r.geometry.attributes.waterWet.needsUpdate=true;}
 }
 function inheritSurface(source,piece){
  const sourceRecord=records.get(source);if(!sourceRecord)return;
  piece.userData.waterDetached='detached:'+sourceRecord.style;const r=bind(piece,sourceRecord.id+':detached',true);r.sourceOwner=textileOwners.get(source);r.wet.set(sourceRecord.wet);r.active=new Set(sourceRecord.active);r.geometry.attributes.waterWet.needsUpdate=true;
  for(const d of drops)if(d.record===sourceRecord&&d.key===sourceRecord.style+'|'+sourceRecord.id){d.record=r;d.key=r.style+'|'+r.id;}
 }
 function exportState(){
  const fields=new Map(stored);for(const r of records.values())fields.set(r.style+'|'+r.id,r.wet.slice());
  return {version:1,resolution:N,rng:rng>>>0,time:simulationTime,fieldTime,cursor,tool,pours:structuredClone(pours),priorHaptics:tool==='none'?HAPTICS.enabled:priorHaptics,fields:[...fields].map(([key,wet])=>({key,wet:wet.slice()})),
   air:air.slice(),airTargets:airTargets.map(target=>target?{key:target.key,face:target.face,bary:target.bary?.slice(),floor:!!target.floor,point:target.point.slice(),time:target.time,amount:target.amount,mist:!!target.mist}:null),
   drops:[...drops,...pendingDrops].map(d=>({key:d.key,face:d.face,bary:new Float32Array(d.bary),volume:d.volume,speed:d.speed,age:d.age})),puddle:{amount:field.slice(),velocity:velocity.slice(),ripple:ripple.slice()}};
 }
 function importState(state){
  if(state.version!==1||state.resolution!==N||!(state.air instanceof Float32Array)||state.air.length%10||state.air.length>12000)throw new Error('Water archive version or particle buffer mismatch');
  if(state.priorHaptics!==undefined&&typeof state.priorHaptics!=='boolean')throw new Error('Water archive haptics state mismatch');
  const packets=state.pours??[];
  if(!Array.isArray(packets)||packets.length>MAX_POURS||packets.some(p=>!p||!Number.isFinite(p.age)||p.age<0||p.age>FLIGHT+WAVE||!Number.isFinite(p.phase)||typeof p.floor!=='boolean'||[p.origin,p.end,p.side].some(a=>!Array.isArray(a)||a.length!==3||!a.every(Number.isFinite))))throw new Error('Water archive pour mismatch');
  if(!state.puddle||['amount','velocity','ripple'].some(k=>!(state.puddle[k] instanceof Float32Array)||state.puddle[k].length!==N*N))throw new Error('Water archive field mismatch');
  for(const entry of state.fields){if(!(entry.wet instanceof Float32Array)||entry.wet.length%2)throw new Error('Water archive surface mismatch');const r=[...records.values()].find(r=>entry.key===r.style+'|'+r.id);if(r&&entry.wet.length!==r.wet.length)throw new Error('Water archive geometry mismatch: '+r.id);}
  clear();rng=state.rng>>>0;simulationTime=state.time;fieldTime=state.fieldTime||0;cursor=state.cursor%MAX_AIR;
  for(const entry of state.fields)stored.set(entry.key,entry.wet.slice());
  for(const r of records.values()){const wet=stored.get(r.style+'|'+r.id);if(!wet)continue;if(wet.length!==r.wet.length)throw new Error('Water archive geometry mismatch: '+r.id);r.wet.set(wet);for(let i=0;i<wet.length;i+=2)if(wet[i]+wet[i+1]>.0001)r.active.add(i/2);r.geometry.attributes.waterWet.needsUpdate=true;}
  air.set(state.air.subarray(0,air.length));const byKey=new Map([...records.values()].map(r=>[r.style+'|'+r.id,r]));
  for(let i=0;i<Math.min(MAX_AIR,state.airTargets.length);i++){const t=state.airTargets[i];if(t)airTargets[i]={...t,bary:t.bary?.slice(),point:t.point.slice(),record:byKey.get(t.key)};}
  for(const d of state.drops.slice(0,MAX_DROPS)){const record=byKey.get(d.key)||[...records.values()].find(r=>d.key.endsWith('|'+r.id));if(record&&d.face>=0&&d.face<record.faces.length/3)drops.push({...d,bary:Array.from(d.bary),record});else pendingDrops.push({...d,bary:Array.from(d.bary)});}
  field.set(state.puddle.amount);velocity.set(state.puddle.velocity);ripple.set(state.puddle.ripple);
  for(let i=0;i<field.length;i++){if(field[i]+Math.abs(velocity[i])+Math.abs(ripple[i])>.0001)activeCells.add(i);pixels[i*4]=Math.min(255,field[i]*210);pixels[i*4+1]=clamp(Math.round(128+ripple[i]*110),0,255);pixels[i*4+3]=255;}fieldTexture.needsUpdate=true;
  puddle.visible=activeCells.size>0;
  const nextTool=state.tool||'none',nextHaptics=state.priorHaptics??(nextTool==='none'?HAPTICS.enabled:true);
  setTool(nextTool);priorHaptics=nextHaptics;HAPTICS.enabled=nextTool==='none'?nextHaptics:false;
  pours.push(...structuredClone(packets));updateScale();drawPours();updateAir(0);advanceDrops(0);syncClockUI();
 }
 function dispose(){
  if(disposed)return;setTool('none');disposed=true;
  for(const [target,type,fn,options] of listeners)target.removeEventListener(type,fn,options);const prepare=REAL_PARTS.prepare.indexOf(collect);if(prepare>=0)REAL_PARTS.prepare.splice(prepare,1);
  for(const r of records.values()){
   r.geometry.removeEventListener('dispose',r.onDispose);r.geometry.deleteAttribute('waterWet');if(r.proxy){r.proxy.geometry.dispose();r.proxy.material.dispose();}
   const m=r.mesh.material,o=r.materialOriginal;if(o){m.onBeforeCompile=o.compile;m.customProgramCacheKey=o.key;if(o.vertex!==undefined)m.vertexShader=o.vertex;if(o.fragment!==undefined)m.fragmentShader=o.fragment;delete m.uniforms?.waterLight;delete m.userData.waterInstalled;m.needsUpdate=true;}
  }
  records.clear();stored.clear();group.removeFromParent();waterGeometry.dispose();sheetMaterial.dispose();backdrop.value?.dispose();puddle.geometry.dispose();puddleMaterial.dispose();fieldTexture.dispose();beadGeometry.dispose();beadMaterial.dispose();airMesh.dispose();dropMesh.dispose();panel.remove();style.remove();
 }
 on(window,'pagehide',event=>{if(!event.persisted)dispose();});
 return {update,exportState,importState,clear,dispose,inheritSurface,setTool,isActive:()=>tool!=='none',group,collect,getStats:()=>({air:airMesh.count,drops:drops.length,wetVertices:[...records.values()].reduce((sum,r)=>sum+r.active.size,0),puddleCells:activeCells.size,capacity:{air:MAX_AIR,drops:MAX_DROPS}})};
})();
window.WaterEffects=WaterEffects;
