'use strict';
// Character geometry, textures and garment fit load as one actor.
const REAL_PARTS = { ready: false, loading: false, upper: null, feet: null, parts: new Map(), morphs: [], sourceLook: null, faceReady:false, faceLoading:null, prepare:[] };
const modelTiming={};
const yieldModel=()=>globalThis.scheduler?.yield?globalThis.scheduler.yield():new Promise(resolve=>setTimeout(resolve,0));
async function readCheckedBinary(url,bytes,sha256,onProgress){
  const response=await fetch(url);if(!response.ok)throw new Error('资源读取失败：'+url+' ('+response.status+')');
  const data=new Uint8Array(bytes),reader=response.body.getReader();let offset=0;
  while(true){const {value,done}=await reader.read();if(done)break;
    if(offset+value.length>bytes){await reader.cancel();throw new Error('资源长度不匹配：'+url);}
    data.set(value,offset);offset+=value.length;onProgress?.(offset);
  }
  if(offset!==bytes)throw new Error('资源长度不匹配：'+url);
  const digest=await crypto.subtle.digest('SHA-256',data);
  if(Array.from(new Uint8Array(digest),v=>v.toString(16).padStart(2,'0')).join('')!==sha256)throw new Error('资源版本不匹配：'+url);
  return data.buffer;
}
const portraitQuality = matchMedia('(max-width: 700px)').matches ? 'mobile' : 'desktop';
const portraitUniforms = { outfit: { value: 0 }, upperWear: { value: 0 }, sourceShoes: { value: 0 }, sourceDress: { value: 0 }, hairTint: { value: new THREE.Color(.10, .065, .05) } };
// The fitted shirt dips into the waistband at the back. Picking uses the same rest-space curve.
const shirtHem = { front: 4.12, drop: CHARACTER.id === 'tripo-06' ? .19 : 0, backZ: -.25, frontZ: .26 };
function portraitHem(z) {
  const { front, drop, backZ, frontZ } = shirtHem;
  return drop && portraitUniforms.outfit.value < .5 ? front - drop * (1 - smooth(backZ, frontZ, z)) : front;
}

function realPartGeometry(part, binary, name) {
  const geometry = new THREE.BufferGeometry();
  for (const [key, size] of [['position',3],['normal',3],['uv',2]]) {
    const {offset,length}=part[key];
    geometry.setAttribute(key,new THREE.BufferAttribute(new Float32Array(binary,offset,length).slice(),size));
  }
  if(part.neckUv){const {offset,length}=part.neckUv;geometry.setAttribute('neckUv',new THREE.BufferAttribute(new Float32Array(binary,offset,length).slice(),2));}
  if(part.neckBlend){const {offset,length}=part.neckBlend;geometry.setAttribute('neckBlend',new THREE.BufferAttribute(new Float32Array(binary,offset,length).slice(),1));}
  if(part.headCover){const {offset,length}=part.headCover;geometry.setAttribute('headCover',new THREE.BufferAttribute(new Float32Array(binary,offset,length).slice(),1));}
  for(const key of ['nativeOffset','nativeNormalOffset'])if(part[key]){const {offset,length}=part[key];geometry.setAttribute(key,new THREE.BufferAttribute(new Float32Array(binary,offset,length).slice(),3));}
  geometry.setIndex(new THREE.BufferAttribute(new Uint32Array(binary,part.index.offset,part.index.length).slice(),1));
  const p=geometry.attributes.position;
  const frame=['updo','scalp','hairpin','earrings'].includes(name)&&REAL_PARTS.sourceLook.defaults.headFrame;
  if(name==='eyelash'||name==='boots'||frame)for(let i=0;i<p.count;i++){
    let x=p.getX(i),y=p.getY(i),z=p.getZ(i);
    if(name==='eyelash'&&y>6.652){
      // The two upper lash cards were projected flat onto the lid. Their UV arcs retain the tip distance.
      const uv=geometry.attributes.uv,u=Math.abs(uv.getX(i)-.5),v=uv.getY(i);
      const radius=Math.hypot(u-.08,v-(v>.47 ? .91 : .44));
      const tip=smooth(.26,.42,radius)*smooth(.09,.13,Math.abs(x))*(1-smooth(.19,.201,Math.abs(x)));
      x+=Math.sign(x)*tip*.007;y+=tip*.012;z+=tip*.015;
    }
    if(name==='boots'){
      const side=x<0?-1:1,u=geometry.attributes.uv.getX(i),q=legPoint(u,y*1.23/torsoHeight,side);
      x=q.x+Math.sin((u-.5)*TAU)*.018;z=q.z+Math.cos((u-.5)*TAU)*.018;y=q.y;
    }
    if(frame){
      const c=Math.cos(frame.rotationZ),s=Math.sin(frame.rotationZ),scale=frame.scale||1,dx=(x-frame.pivot[0])*scale,dy=(y-frame.pivot[1])*scale;
      x=frame.pivot[0]+dx*c-dy*s+frame.offset[0];y=frame.pivot[1]+dx*s+dy*c+frame.offset[1];z=z*scale+frame.offset[2];
      const n=geometry.attributes.normal,nx=n.getX(i),ny=n.getY(i);n.setXYZ(i,nx*c-ny*s,nx*s+ny*c,n.getZ(i));
    }
    p.setXYZ(i,x,y,z);
  }
  if(name==='feet'&&CHARACTER.sourceModel){
    // Offset both sides of a stocking UV seam along the same normal, without welding vertices.
    const n=geometry.attributes.normal,groups=new Map(),normal=new THREE.Vector3(),v=new THREE.Vector3();
    for(let i=0;i<p.count;i++){
      const key=`${p.getX(i)},${p.getY(i)},${p.getZ(i)}`;
      if(!groups.has(key))groups.set(key,[]);
      groups.get(key).push(i);
    }
    for(const ids of groups.values()){
      if(ids.length===1)continue;
      normal.set(0,0,0);
      for(const i of ids)normal.add(v.fromBufferAttribute(n,i));
      normal.normalize();
      for(const i of ids)n.setXYZ(i,normal.x,normal.y,normal.z);
    }
  }
  if(['boots','straps'].includes(name))geometry.computeVertexNormals();
  geometry.computeBoundingBox();geometry.computeBoundingSphere();
  const morphs={};
  for(const [key,fields] of Object.entries(part.morphs))morphs[key]=Object.fromEntries(Object.entries(fields).map(([field,s])=>[field,new Float32Array(binary,s.offset,s.length)]));
  geometry.userData.portrait={rest:p.array.slice(),normals:geometry.attributes.normal.array.slice(),morphs};
  return geometry;
}

function portraitMaterial(role,textures){
  if (['skin','eye','iris','pupil','cornea','teeth','eyebrow','eyelash','hair','scalp','source','sourceHair','sourceSkin'].includes(role)) {
    const source = REAL_PARTS.sourceLook.materials[role];
    const map = source.colorMap ? textures.get(role + '-color') : null;
    if (map) { map.colorSpace = THREE.SRGBColorSpace; map.needsUpdate = true; }
    // The brow mesh contains individual hairs, not two cards for a full-brow mask.
    const cutout = source.alphaMap && role !== 'eyebrow' && source.alphaMap !== source.colorMap;
    const material = new THREE.MeshPhysicalMaterial({
      color: new THREE.Color().fromArray(source.color), map,
      roughness: role === 'skin' ? 1 : role === 'sourceSkin' ? .71 : source.roughness,
      roughnessMap: role === 'skin' ? textures.get('skin-roughness') : null, metalness: source.metalness,
      ior: role === 'skin'||role === 'sourceSkin' ? 1.4 : source.ior, transmission: source.transmission,
      opacity: source.opacity, transparent: source.opacity < 1, depthWrite: source.opacity === 1,
      side: ['eyebrow','eyelash','hair','sourceHair','source'].includes(role) ? THREE.DoubleSide : THREE.FrontSide,
      alphaToCoverage: !!cutout
    });
    if(role==='eyebrow'||role==='eyelash'){
      material.transparent=true;material.depthWrite=false;material.opacity=role==='eyebrow' ? .24 : .62;
      material.roughness=.84;material.forceSinglePass=true;
    }
    if(role==='eye')material.color.setRGB(1.21,1.21,1.24);
    if(role==='iris')material.color.setRGB(1.65,1.47,1.36);
    material.onBeforeCompile = shader => {
      Object.assign(shader.uniforms, shapeUniforms);
      let shape = '#define SHAPE_ANATOMY\n'+SHAPE_GLSL;
      if (['skin','sourceSkin','source'].includes(role)) shape = shape
        .replace('vec3 q=p;', 'float chest=sBell(p.y,5.38,.42)*(1.-smoothstep(.60,.85,abs(p.x)))*smoothstep(.02,.25,p.z)*region.z;vec3 q=p;')
        .replace('q.y=p.y*max(.35,sHeight);', 'q.y=(p.y-(sSag-.35)*.10*chest)*max(.35,sHeight);')
        .replace('q.z=p.z+(p.z-zc)*s+(p.z-lz)*ls;', 'q.z=p.z+(p.z-zc)*s+(p.z-lz)*ls+(sBust-1.)*.25*chest;');
      shader.vertexShader = shape + shader.vertexShader
        .replace('#include <beginnormal_vertex>', '#include <beginnormal_vertex>\nobjectNormal=shapeNormal(position,normal);')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\ntransformed=shapeBody(position);');
      if (CHARACTER.sourceModel && role === 'skin') {
        shader.uniforms.sourceShoes = portraitUniforms.sourceShoes;
        shader.uniforms.sourceDress = portraitUniforms.sourceDress;
        shader.vertexShader='attribute float headCover;varying float vHeadCover;\n'+shader.vertexShader.replace('#include <begin_vertex>','#include <begin_vertex>\nvHeadCover=headCover;');
        shader.fragmentShader = 'varying float vHeadCover;uniform float sourceDress;\n' + shader.fragmentShader.replace('#include <clipping_planes_fragment>', '#include <clipping_planes_fragment>\nif(sourceDress>.5||vHeadCover>.5)discard;');
      }
      if (role === 'sourceSkin') {
        // Neighbouring neck vertices can map to separate atlas islands. Interpolate colours, not UVs.
        shader.uniforms.neckMap = { value: textures.get('skin-color') };
        shader.vertexShader = 'uniform sampler2D neckMap;attribute vec2 neckUv;varying vec3 vNeckColor;varying float sourceSkinY;\n' + shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nsourceSkinY=position.y;vNeckColor=texture2D(neckMap,neckUv).rgb;');
        shader.fragmentShader = 'varying vec3 vNeckColor;varying float sourceSkinY;\n' + shader.fragmentShader;
        if (CHARACTER.sourceModel) {
          shader.uniforms.sourceDress = portraitUniforms.sourceDress;
          shader.uniforms.neckSeam = { value: REAL_PARTS.sourceLook.defaults.neckSeam };
          shader.vertexShader = 'uniform float sourceDress;attribute float neckBlend;attribute vec3 nativeOffset,nativeNormalOffset;varying float vNeckBlend;\n' + shader.vertexShader
            .replace('#include <begin_vertex>', '#include <begin_vertex>\nvNeckBlend=mix(neckBlend,1.,sourceDress);')
            .replace('transformed=shapeBody(position);', 'transformed=shapeBody(position+nativeOffset*sourceDress);')
            .replace('objectNormal=shapeNormal(position,normal);', 'objectNormal=shapeNormal(position+nativeOffset*sourceDress,normalize(normal+nativeNormalOffset*sourceDress));');
          // Match the adapted body's warmth in linear light, leaving the native atlas intact.
          const tint=CHARACTER.id==='tripo-07'?'vec3(.94,.86,.74)':'vec3(1.,.96,.90)';
          shader.fragmentShader = 'uniform float sourceDress,neckSeam;varying float vNeckBlend;\n' + shader.fragmentShader
            .replace('#include <clipping_planes_fragment>','#include <clipping_planes_fragment>\nif(sourceDress<.5&&sourceSkinY<neckSeam)discard;')
            .replace('#include <map_fragment>',`#include <map_fragment>
              if(sourceDress<.5){
                float blend=mix(vNeckBlend,smoothstep(neckSeam,neckSeam+.16,sourceSkinY),.7);
                diffuseColor.rgb=mix(vNeckColor,diffuseColor.rgb*${tint},blend);
              }`);
        }
      }
      if(role==='sourceHair'){
        shader.uniforms.sourceDress=portraitUniforms.sourceDress;
        shader.vertexShader='uniform float sourceDress;attribute vec3 nativeOffset;\n'+shader.vertexShader.replace('transformed=shapeBody(position);','transformed=shapeBody(position+nativeOffset*sourceDress);');
        // Lift dark strands in the map before applying the selected hair colour.
        shader.fragmentShader=shader.fragmentShader.replace('#include <map_fragment>',`
          vec3 hairSample=texture2D(map,vMapUv).rgb;
          diffuseColor.rgb*=hairSample+${CHARACTER.id==='tripo-06'?'.038':'.018'}*(sqrt(hairSample)-hairSample);`);
      }
      if (role === 'skin') {
        shader.fragmentShader = shader.fragmentShader.replace('#include <roughnessmap_fragment>',
          '#include <roughnessmap_fragment>\nroughnessFactor=mix(roughnessFactor,.66,.45);');
      }
      if (role === 'cornea') {
        // A softbox reflection follows the corneal normal as the head turns.
        shader.fragmentShader = shader.fragmentShader.replace('#include <opaque_fragment>', `
          vec3 reflected=reflect(-geometryViewDir,normal);
          float glint=smoothstep(.972,.996,dot(reflected,normalize(vec3(-.39,.21,1.))));
          outgoingLight=mix(outgoingLight,vec3(1.,.94,.85),glint);
          diffuseColor.a+=glint*.72;
          #include <opaque_fragment>`);
      }
      if (cutout) {
        shader.uniforms.sourceAlpha = { value: textures.get(role + '-alpha') };
        shader.vertexShader = 'varying vec2 sourceUv;\n' + shader.vertexShader.replace('#include <uv_vertex>', '#include <uv_vertex>\nsourceUv=uv;');
        shader.fragmentShader = 'uniform sampler2D sourceAlpha;varying vec2 sourceUv;\n' + shader.fragmentShader
          .replace('#include <alphatest_fragment>', `float sourceOpacity=texture2D(sourceAlpha,sourceUv).a;
float edgeWidth=clamp(fwidth(sourceOpacity),1./255.,.12);
diffuseColor.a=smoothstep(.23-edgeWidth,.23+edgeWidth,sourceOpacity);
if(diffuseColor.a<=0.)discard;`);
      }
    };
    // Three already keys maps, sidedness and transparency. Only distinguish injected GLSL here.
    const shaderRole = ['skin','sourceSkin','source','sourceHair','cornea'].includes(role) ? role : 'basic';
    material.customProgramCacheKey = () => 'mella-surface-' + shaderRole + (cutout ? '-cutout' : '');
    return material;
  }
  const fragments={
    tongue:`C=vec3(.45,.20,.19)*(.55+.35*max(dot(N,L),0.));`,
    bodice:`if(upperWear>.5){
      float front=smoothstep(.05,.32,vRest.z);
      float cup=exp(-pow((abs(vRest.x)-.34)/.29,2.));
      float top=mix(5.10,5.24+.29*cup,front);
      float bottom=mix(4.88,4.77+.10*(1.-cup),front);
      if(upperWear>1.5&&upperWear<2.5){top=mix(5.10,5.43-.045*cos(vRest.x*7.),front);bottom=4.81;}
      if(abs(vRest.x)>.78&&vRest.y>5.1)discard;
      if(vRest.y<bottom||vRest.y>top)discard;
      float edge=1.-smoothstep(.012,.035,min(vRest.y-bottom,top-vRest.y));
      vec3 dye;
      if(upperWear<1.5){
        float flower=texture2D(laceMap,vec2(atan(vRest.x,vRest.z)/tau*12.,vRest.y*7.)).g;
        dye=mix(vec3(.045,.031,.051),vec3(.26,.17,.25),smoothstep(.12,.8,flower));
        dye=mix(dye,vec3(.12,.065,.11),edge);
      }else if(upperWear<2.5){
        float fold=sin(vRest.y*96.+sin(vRest.x*9.)*1.5)*.018;
        dye=vec3(.65,.43,.39)+fold;
        dye=mix(dye,vec3(.43,.26,.25),edge*.5);
      }else{
        vec2 p=vec2((abs(vRest.x)-.34)/.17,(vRest.y-5.16)/.16);
        float bear=1.-smoothstep(.73,.78,length(p));
        bear=max(bear,1.-smoothstep(.27,.32,length(vec2(abs(p.x)-.55,p.y-.58))));
        dye=mix(vec3(.80,.73,.65),vec3(.46,.30,.21),bear*front);
        float eyes=1.-smoothstep(.055,.078,length(vec2(abs(p.x)-.25,p.y-.12)));
        float nose=1.-smoothstep(.075,.095,length(vec2(p.x,p.y+.18)));
        dye=mix(dye,vec3(.10,.065,.06),max(eyes,nose)*front);
        dye=mix(dye,vec3(.44,.30,.27),edge);
      }
      C=dye*(.65+.35*max(dot(N,L),0.))+.018*pow(max(dot(N,H),0.),24.);
    }else{
      float hem=${shirtHem.front};
      ${shirtHem.drop ? `if(outfit<.5)hem-=${shirtHem.drop}*(1.-smoothstep(${shirtHem.backZ},${shirtHem.frontZ},vRest.z));` : ''}
      if(vRest.y<hem)discard;float neckline=5.46+.08*exp(-pow(abs(abs(vRest.x)-.33)/.32,2.));
      if(outfit<.5)neckline-=${CHARACTER.id==='tripo-06'?'.14':'.32'}*smoothstep(.48,.70,abs(vRest.x));
      ${CHARACTER.id==='mella'?'neckline-=.30*smoothstep(.43,.54,abs(vRest.x))*(1.-smoothstep(.20,.38,abs(vRest.z)));':''}
      ${CHARACTER.id==='tripo-06'?'neckline=mix(neckline,5.10,smoothstep(.46,.60,abs(vRest.x))*(1.-smoothstep(.11,.47,abs(vRest.z))));':''}
      if(outfit<.5&&vRest.y>neckline)discard;
      ${CHARACTER.id==='tripo-06'?'':'if(outfit<.5&&abs(vRest.x)>.78-.14*smoothstep(5.08,5.50,vRest.y))discard;'}
      if(outfit>.5&&outfit<1.5&&(vRest.y<4.90||vRest.y>5.72-.10*exp(-vRest.x*vRest.x/.08)))discard;
      if(outfit>3.5&&vRest.y>5.18+.23*exp(-pow((abs(vRest.x)-.33)/.26,2.)))discard;
      vec3 a=texture2D(colorMap,vUv*2.4).rgb;N=detailNormal(N,texture2D(normalMap,vUv*2.4).xyz*2.-1.,outfit<.5?.18:(outfit>1.5?.12:.65));
      if(outfit>.5&&outfit<1.5)a=vec3(.19,.18,.21);
      float lace=step(1.5,outfit)*(1.-step(3.5,outfit));
      if(lace>.5){
        if(vRest.y>5.76-.16*exp(-vRest.x*vRest.x/.10))discard;
        float pattern=texture2D(laceMap,vec2(atan(vRest.x,vRest.z)/tau*9.,vRest.y*4.2)).g;
        a=mix(vec3(.075,.061,.080),vec3(.24,.20,.25),smoothstep(.12,.78,pattern));
      }else if(outfit>3.5)a=vec3(.055,.042,.064);
      C=a*(.62+.38*max(dot(N,L),0.)+.12*max(dot(N,normalize(vec3(.72,.3,-.55))),0.));
      if(outfit<.5){
        float seam=1.-smoothstep(.008,.020,min(neckline-vRest.y,vRest.y-hem));
        C*=1.-seam*.12;
        ${CHARACTER.sourceModel?'C*=vec3(.955,.946,.935);':''}
      }
      C+=vec3(outfit<.5?.025:mix(.09,.018,lace))*pow(max(dot(N,H),0.),outfit<.5?28.:50.);}`, 
    sheer:`vec3 a=texture2D(colorMap,vUv*2.).rgb;C=a*(.68+.3*max(dot(N,L),0.));opacity=.10+.30*smoothstep(.86,.96,a.r);`,
    silver:`float spec=pow(max(dot(N,H),0.),90.),rim=pow(1.-max(dot(N,V),0.),3.);C=vec3(.65,.68,.74)*(.4+.5*max(dot(N,L),0.))+spec*.8+rim*.25;`,
    pearl:`C=vec3(.87,.84,.81)*(.62+.32*max(dot(N,L),0.))+pow(max(dot(N,H),0.),60.)*.35;`,
    boots:`C=vec3(.035,.029,.040)*(.55+.45*max(dot(N,L),0.))+vec3(.075)*pow(max(dot(N,H),0.),38.);`
  };
  const material=new ClothMaterial({
    glslVersion:THREE.GLSL3,
    vertexShader:vertexShader.replace('varying vec2 vUv;','varying vec3 vRest;varying vec2 vUv;').replace('vLocal=position;','vRest=position;vLocal=position;'),
    uniforms:{colorMap:{value:textures.get(role+'-color')||textures.get('skin-color')},normalMap:{value:textures.get(role+'-normal')||textures.get('skin-normal')},laceMap:{value:wardrobe.stockings[3].map},...portraitUniforms,inspectionLight,edgeTexture:{value:edgeTexture}},
    fragmentShader:common+`varying vec3 vRest;uniform sampler2D colorMap,normalMap,laceMap;uniform vec3 hairTint;uniform float outfit,upperWear;
      vec3 detailNormal(vec3 N,vec3 d,float strength){
        vec3 p1=dFdx(vPoint),p2=dFdy(vPoint);vec2 t1=dFdx(vUv),t2=dFdy(vUv);
        vec3 T=cross(p2,N)*t1.x+cross(N,p1)*t2.x,B=cross(p2,N)*t1.y+cross(N,p1)*t2.y;
        float k=inversesqrt(max(max(dot(T,T),dot(B,B)),1.e-12));d.xy*=strength;return normalize(mat3(T*k,B*k,N)*d);
      }
      void main(){vec3 N=normalize(vNormal);if(!gl_FrontFacing)N=-N;
        vec3 L=keyLight(),V=sightLine(),H=normalize(L+V),C=vec3(0.);float opacity=1.;
        ${fragments[role]}
        gl_FragColor=vec4(C,opacity);
      }`,
    side:['eyebrow','eyelash','hair','sheer','boots','silver'].includes(role)?THREE.DoubleSide:THREE.FrontSide,
    transparent:['cornea','sheer'].includes(role),depthWrite:!['cornea','sheer'].includes(role)
  });
  injectShape(material);
  if(['skin','bodice','sheer','silver'].includes(role))material.vertexShader=material.vertexShader
    .replace('vec3 q=p;','float chest=sBell(p.y,5.38,.42)*(1.-smoothstep(.60,.85,abs(p.x)))*smoothstep(.02,.25,p.z);vec3 q=p;')
    .replace('q.y=p.y*max(.35,sHeight);','q.y=(p.y-(sSag-.35)*.10*chest)*max(.35,sHeight);')
    .replace('q.z=p.z+(p.z-zc)*s+(p.z-lz)*ls;','q.z=p.z+(p.z-zc)*s+(p.z-lz)*ls+(sBust-1.)*.25*chest;');
  return material;
}

async function attachRealParts(){
  if(REAL_PARTS.ready||REAL_PARTS.loading)return;
  REAL_PARTS.loading=true;body.visible=false;modelTiming.start=performance.now();
  CHARACTER.syncSelector();
  lookPanel.inert=CHARACTER.deferReveal;
  const {cover,status,advance,progress}=studioLoader;
  advance(10,'读取角色信息');
  const loadedTextures=[],staged=[],materials=new Map();
  try{
    const read=async filename=>{const r=await fetch(CHARACTER.root+'/'+filename);if(!r.ok)throw new Error('人物资源读取失败：'+filename+' ('+r.status+')');return r.json();};
    const [data,sourceLook,shapeRegions]=await Promise.all([read('portrait-stream.json'),read('default-look.json'),read('shape-regions.json')]);
    if(shapeRegions.version!==1||shapeRegions.baseSha256!==data.baseSha256)throw new Error('形体分区与人物资源版本不匹配');
    advance(12,'加载模型与贴图');
    let baseBytes=0,regionBytes=0;
    const updateBytes=()=>advance(12+Math.floor(32*(baseBytes+regionBytes)/(data.baseBytes+shapeRegions.bytes)));
    const regionRequest=readCheckedBinary(CHARACTER.root+'/'+shapeRegions.file,shapeRegions.bytes,shapeRegions.sha256,n=>{regionBytes=n;updateBytes();});
    const binaryRequest=readCheckedBinary(CHARACTER.root+'/'+data.baseFile,data.baseBytes,data.baseSha256,n=>{baseBytes=n;updateBytes();});
    REAL_PARTS.stream=data;
    const textures=new Map(),byAddress=new Map();
    REAL_PARTS.sourceLook=sourceLook;
    const prefix=portraitQuality==='mobile'?'mobile-':'';
    const requests=[];
    for(const m of data.materials){
      for(const channel of ['color','normal']){
        if(!m[channel+'Map'])continue;
        const key=m.name+'-'+channel;
        const compact=CHARACTER.id==='mella'&&['eye-color','iris-color','teeth-color','eyelash-color'].includes(key);
        requests.push([key,compact?'studio-'+key+'.webp':prefix+m[channel+'Map']]);
      }
    }
    for(const [role,source] of Object.entries(sourceLook.materials)){
      if(source.alphaMap&&role!=='eyebrow'&&source.alphaMap!==source.colorMap)requests.push([role+'-alpha',source.alphaMap]);
    }
    requests.push(['skin-roughness','studio-'+prefix+'skin-roughness.webp',CHARACTER.sharedRoot]);
    for(const [key,filename] of [['hair-color','hair-color.png'],['scalp-color','hair-color.png'],['bodice-color','embroidery-color.png'],['bodice-normal','embroidery-normal.png'],['sheer-color','embroidery-color.png']]){
      if(!requests.some(([name])=>name===key))requests.push([key,filename,CHARACTER.sharedRoot]);
    }
    const bitmapLoader=new THREE.ImageBitmapLoader().setOptions({premultiplyAlpha:'none',colorSpaceConversion:'none'});
    const textureRequests=requests.map(async([key,filename,root=CHARACTER.root])=>{
      const address=new URL(root+'/'+filename,document.baseURI).href;
      if(!byAddress.has(address))byAddress.set(address,bitmapLoader.loadAsync(address).then(image=>{
        const t=new THREE.Texture(image);t.needsUpdate=true;
        t.addEventListener('dispose',()=>image.close());
        loadedTextures.push(t);t.flipY=false;t.wrapS=t.wrapT=THREE.RepeatWrapping;
        t.colorSpace=THREE.NoColorSpace;t.anisotropy=Math.min(portraitQuality==='mobile'?2:8,renderer.capabilities.getMaxAnisotropy());return t;
      }));
      textures.set(key,await byAddress.get(address));
    });
    const resources=Promise.allSettled([binaryRequest,read(fitSectionsFile),regionRequest,...textureRequests,loadHairstyles(),...textileRequests.map(load=>load())]);
    Environment.warmRoom(camera);
    const results=await resources;
    const failure=results.find(x=>x.status==='rejected');if(failure)throw failure.reason;
    const binary=results[0].value,sections=results[1].value;modelTiming.resources=performance.now();
    advance(48,'构建人物');
    const geometryStart=performance.now();
    for(const [name,part] of Object.entries(data.parts)){
      const role=name==='pupil'?'pupil':part.material;
      if(!materials.has(role))materials.set(role,portraitMaterial(role,textures));
      const geometry=realPartGeometry(part,binary,name),region=shapeRegions.parts[name];
      if(region.length!==geometry.attributes.position.count*4)throw new Error('形体分区顶点数量不匹配：'+name);
      geometry.setAttribute('shapeRegion',new THREE.BufferAttribute(new Uint8Array(results[2].value,region.offset,region.length),4,true));
      const mesh=new THREE.Mesh(geometry,materials.get(role));mesh.name='portrait-'+name;staged.push([name,mesh]);
      if(['cornea','sleeves'].includes(name))mesh.renderOrder=4;
      await yieldModel();
    }
    for(const [name,mesh] of staged){body.add(mesh);REAL_PARTS.parts.set(name,mesh);if(Object.keys(data.faceParts[name]).length)REAL_PARTS.morphs.push(mesh);}
    REAL_PARTS.upper=REAL_PARTS.parts.get('upper');REAL_PARTS.feet=REAL_PARTS.parts.get('feet');
    modelTiming.geometry=performance.now()-geometryStart;
    // Only the body and head already have their final geometry and material hooks.
    WaterEffects.collect();
    const portrait=staged.filter(([name,mesh])=>mesh.material.isMeshPhysicalMaterial&&
      !['feet','updo','scalp','source-dress','source-shoes'].includes(name)).map(([,mesh])=>mesh);
    if(!CHARACTER.nativeOutfit)for(const mesh of portrait)installPoseMeshMaterials(mesh);
    Environment.warmPortrait(portrait,camera);
    advance(56,'贴合衣物');await yieldModel();
    const fitStart=performance.now();await fitMellaClothes(sections);modelTiming.fit=performance.now()-fitStart;
    REAL_PARTS.ready=true;
    advance(70,'准备试穿工具');
    const prepareStart=performance.now();
    modelTiming.prepareSteps=[];
    for(const mesh of [...syntheticHeadParts,...syntheticFootParts,...syntheticArmParts])mesh.visible=false;
    upperTorso.visible=upperBody.visible=yoke.visible=pelvicSaddle.visible=anusMesh.visible=false;
    for(const leg of legs)leg.skin.visible=false;
    for(const prepare of REAL_PARTS.prepare){
      await yieldModel();const start=performance.now();await prepare();modelTiming.prepareSteps.push({name:prepare.name||'garment-controls',ms:performance.now()-start});
      advance(70+Math.floor(10*modelTiming.prepareSteps.length/REAL_PARTS.prepare.length));
    }
    if(CHARACTER.deferReveal){
      await CHARACTER.restoreAppearance();
      await CHARACTER.restoreClothing();
      if(!SceneArchive.hasPending())await CHARACTER.restorePose();
    }
    modelTiming.prepare=performance.now()-prepareStart;
    const readyStart=performance.now();window.dispatchEvent(new Event('woman-ready'));restoreLoadingView();applyView(viewMode);modelTiming.readyHooks=performance.now()-readyStart;
    if(CHARACTER.deferReveal)CHARACTER.restoreCamera();
    await SceneArchive.restorePending();
    advance(84,'布置灯光与倒影');await yieldModel();
    // All default material hooks are installed before the first compile/render.
    const compileStart=performance.now();body.visible=true;
    const compiled=Environment.compile(camera);
    body.visible=false;
    // Submit the remaining shaders before uploading the portrait maps.
    const maps=new Set(portrait.flatMap(({material:m})=>[m.map,m.roughnessMap]).filter(Boolean));
    for(const t of maps)renderer.initTexture(t);
    await compiled;modelTiming.compile=performance.now()-compileStart;
    advance(96,'绘制第一帧');
    await new Promise(requestAnimationFrame);
    body.visible=true;positionCamera();renderSceneFrame();modelTiming.firstFrame=performance.now();
    canvas.style.visibility='visible';advance(100,'准备就绪');
    await new Promise(requestAnimationFrame);
    cover.remove();modelTiming.interactive=performance.now();
  }catch(error){
    body.visible=false;canvas.style.visibility='hidden';
    for(const [,mesh] of staged){body.remove(mesh);mesh.geometry.dispose();}
    for(const m of materials.values())m.dispose();for(const t of loadedTextures)t.dispose();
    REAL_PARTS.parts.clear();REAL_PARTS.morphs.length=0;REAL_PARTS.ready=false;
    progress.hidden=status.nextElementSibling.hidden=true;CHARACTER.modelError(status,error);
  }finally{
    REAL_PARTS.loading=false;lookPanel.inert=false;CHARACTER.syncSelector();WardrobeGallery.sync();
    if(REAL_PARTS.ready&&faceRequested)loadFaceMorphs();
  }
}
window.addEventListener('extensions-ready',attachRealParts,{once:true});
