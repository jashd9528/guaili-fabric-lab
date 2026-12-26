'use strict';
// World-space studio. Offscreen passes use the actor's actual deformation and cutout shaders.
const Environment=(()=>{
 const mobile=matchMedia('(max-width:700px)').matches,reduced=matchMedia('(prefers-reduced-motion:reduce)');
 const floorY=0,bounds=new THREE.Box3(new THREE.Vector3(-15.5,0,-10),new THREE.Vector3(15.5,15.5,9));
 const state={lighting:'moon',brightness:1,curtains:'open',weather:'clear',surfaceFinish:'satin'};
 const presets={
  moon:{key:0xfff6ed,fill:0xe8efff,edge:0xb6d6ff,direction:[-4,3.3,8],strength:1.72,ambient:1.56},
  warm:{key:0xffe8cc,fill:0xf3e9e0,edge:0xc0d3ee,direction:[-5,4.5,6.5],strength:1.95,ambient:1.28},
  soft:{key:0xf4f5f7,fill:0xf2f0ed,edge:0xe7d9c9,direction:[-2,5,7],strength:1.65,ambient:1.5}
 };
 const finishes={thin:[.65,.025,0,.15],matte:[.94,.012,0,0],satin:[.38,.085,.05,.025],patent:[.11,.28,.75,0]};
 const shared={envKeyDirection:{value:new THREE.Vector3()},envEdgeDirection:{value:new THREE.Vector3(.8,.45,-1).normalize()},
  envKeyColor:{value:new THREE.Color()},envFillColor:{value:new THREE.Color()},envEdgeColor:{value:new THREE.Color()},envStrength:{value:1}};
 const room=new THREE.Group();room.name='night-studio';room.userData.environment=true;scene.add(room);
 const owned=new Set(),wallSurfaces=[],curtains=[],materialBindings=new Map(),shadowEntries=new Map(),oldLights=[];
 const own=resource=>(owned.add(resource),resource);
 const boxGeometry=own(new THREE.BoxGeometry(1,1,1));
 const roomMaterial=(color,roughness=1,metalness=0)=>own(new THREE.MeshStandardMaterial({color,roughness,metalness}));
 const wallMaterial=roomMaterial(0x141c2a),frameMaterial=roomMaterial(0x28313c,.35,.7),trimMaterial=roomMaterial(0x968271,.45,.5);
 function block(name,size,position,material,parent=room){const mesh=new THREE.Mesh(boxGeometry,material);mesh.name=name;mesh.scale.set(...size);mesh.position.set(...position);parent.add(mesh);return mesh;}
 function wall(name,size,position,axis,sign){const material=wallMaterial.clone();own(material);material.transparent=true;const mesh=block(name,size,position,material);wallSurfaces.push({mesh,axis,sign});return mesh;}
 wall('rear-wall-left',[1.1,9.5,.2],[-7.45,4.75,-4.65],'z',-1);
 wall('rear-wall-right',[1.1,9.5,.2],[7.45,4.75,-4.65],'z',-1);
 wall('window-header',[14.8,.65,.3],[0,9.65,-4.62],'z',-1);
 wall('window-sill',[14.8,.36,.32],[0,.18,-4.62],'z',-1);
 wall('left-wall',[.18,10,12.5],[-8,5,1.4],'x',-1);
 wall('right-wall',[.18,10,12.5],[8,5,1.4],'x',1);
 const windowGroup=new THREE.Group();windowGroup.name='window-and-curtains';room.add(windowGroup);
 for(const x of [-6.9,-2.3,2.3,6.9])block('window-mullion',[.075,9.15,.13],[x,4.85,-4.45],frameMaterial,windowGroup);
 for(const y of [.3,7.3,9.4])block('window-crossbar',[13.9,.065,.13],[0,y,-4.45],frameMaterial,windowGroup);
 block('curtain-track',[14.6,.055,.09],[0,9.48,-4.08],trimMaterial,windowGroup);
 const glassMaterial=own(new THREE.MeshPhysicalMaterial({color:0x94aec9,roughness:.12,metalness:.1,transparent:true,opacity:.075,depthWrite:false,side:THREE.DoubleSide}));
 glassMaterial.forceSinglePass=true;
 const glass=new THREE.Mesh(own(new THREE.PlaneGeometry(13.8,9.1)),glassMaterial);glass.name='window-glass';glass.position.set(0,4.85,-4.48);windowGroup.add(glass);
 const cityMaterial=own(new THREE.ShaderMaterial({depthWrite:false,side:THREE.DoubleSide,uniforms:{envCityDim:{value:1}},
  vertexShader:'varying vec2 cityUv;void main(){cityUv=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
  fragmentShader:`varying vec2 cityUv;uniform float envCityDim;
   float random(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
   void main(){vec2 p=cityUv;
    vec3 color=mix(vec3(.28,.34,.45),vec3(.026,.049,.105),smoothstep(.13,.70,p.y));
    color+=vec3(.15,.07,.028)*exp(-abs(p.y-.265)*10.);
    float moonDistance=length((p-vec2(.615,.553))*vec2(2.63,1.));
    color+=vec3(.23,.26,.29)*exp(-moonDistance*18.);
    color=mix(color,vec3(.96,.90,.79),1.-smoothstep(.014,.016,moonDistance));
    float closeUp=1.-smoothstep(.0003,.001,abs(dFdy(p.y)));
    for(int layer=0;layer<3;layer++){
     float l=float(layer),scale=49.-l*10.,x=p.x*scale+l*.37,column=floor(x),within=fract(x);
     float seed=random(vec2(column,l+1.));
     float height=.195+seed*(.25-l*.044)-l*.045+smoothstep(.04,.21,abs((column+.5)/scale-.5))*.12;
     float blur=.004+.007*closeUp;
     float silhouette=smoothstep(0.,blur,height-p.y)*smoothstep(0.,blur*scale*.34,min(within,.95-within));
     if(silhouette>0.){
      vec3 tower=mix(vec3(.143,.19,.265),vec3(.028,.053,.102),l*.46);
      tower*=1.-.18*smoothstep(.64,.74,within);
      tower+=vec3(.06,.06,.08)*smoothstep(.23,.45,p.y);
      vec2 grid=vec2(within*(4.+floor(4.*seed)),p.y*(72.+seed*25.));
      vec2 cell=floor(grid)+vec2(column*9.,l*73.);
      float power=random(cell),radius=length(fract(grid)-.5);
      float light=(1.-smoothstep(.05,.38+closeUp*.12,radius))*smoothstep(.65,.99,power);
      vec3 tint=mix(vec3(.26,.46,.68),vec3(.98,.69,.41),smoothstep(.25,.65,random(cell+41.)));
      color=mix(color,tower+tint*light*(.48-.29*closeUp),silhouette);
     }
    }
    gl_FragColor=vec4(color*envCityDim,1.);}` }));
 const city=new THREE.Mesh(own(new THREE.PlaneGeometry(31,11.8)),cityMaterial);city.name='city-night';city.position.set(0,6.15,-10);room.add(city);
 const curtainMaterial=roomMaterial(0x403e40,.95);curtainMaterial.side=THREE.DoubleSide;
 for(const sign of [-1,1]){
  const geometry=own(new THREE.PlaneGeometry(7.1,9.05,88,10)),p=geometry.attributes.position;
  for(let i=0;i<p.count;i++){const x=p.getX(i),y=p.getY(i);p.setZ(i,.15*Math.cos((x/7.1+.5)*Math.PI*24)+.035*Math.sin(y*1.3));}
  geometry.computeVertexNormals();const curtain=new THREE.Mesh(geometry,curtainMaterial);curtain.name=sign<0?'left-curtain':'right-curtain';curtain.position.set(sign*6.55,4.91,-4.03);curtain.userData.sign=sign;windowGroup.add(curtain);curtains.push(curtain);
 }
 // Zero-intensity lights still add lighting loops to every physical material.
 scene.traverse(light=>{if(light.isLight){oldLights.push([light,light.visible]);light.visible=false;}});
 const ambient=new THREE.HemisphereLight(0xf4eee8,0xab9698,1.3),key=new THREE.DirectionalLight(0xf1f4fa,1.9),edge=new THREE.DirectionalLight(0xb8d0ef,.4);
 key.target.position.set(0,3,0);edge.target.position.set(0,3,0);room.add(ambient,key,key.target,edge,edge.target);
 const shadowSize=mobile?512:1024,reflectionSize=mobile?256:512;
 const reflectionTarget=own(new THREE.WebGLRenderTarget(reflectionSize,reflectionSize,{depthBuffer:true,minFilter:THREE.LinearMipmapLinearFilter,magFilter:THREE.LinearFilter,generateMipmaps:true}));
 const shadowTarget=own(new THREE.WebGLRenderTarget(shadowSize,shadowSize,{depthBuffer:true,generateMipmaps:false}));
 const reflectionMatrix=new THREE.Matrix4(),shadowMatrix=new THREE.Matrix4();
 const bias=new THREE.Matrix4().set(.5,0,0,.5,0,.5,0,.5,0,0,.5,.5,0,0,0,1);
 const mirrorCamera=camera.clone(),shadowCamera=new THREE.OrthographicCamera(-7,7,7,-7,.1,45),shadowScene=new THREE.Scene();
 // Three keys even unlit cloth programs by light counts. Match the reflection pass so alpha casters reuse them.
 shadowScene.add(ambient.clone(),key.clone(),edge.clone());
 const floorMaterial=own(new THREE.ShaderMaterial({transparent:true,depthWrite:true,side:THREE.DoubleSide,uniforms:{
  envReflection:{value:reflectionTarget.texture},envReflectionMatrix:{value:reflectionMatrix},envShadow:{value:shadowTarget.texture},envShadowMatrix:{value:shadowMatrix},
  envFloorOpacity:{value:1},envShadowTexel:{value:1/shadowSize},envReflectionTexel:{value:1/reflectionSize},...shared},
  vertexShader:`varying vec3 groundWorld;varying vec4 reflectionUv,shadowUv;uniform mat4 envReflectionMatrix,envShadowMatrix;
   void main(){vec4 p=modelMatrix*vec4(position,1.);groundWorld=p.xyz;reflectionUv=envReflectionMatrix*p;shadowUv=envShadowMatrix*p;gl_Position=projectionMatrix*viewMatrix*p;}`,
  fragmentShader:`varying vec3 groundWorld;varying vec4 reflectionUv,shadowUv;
   uniform sampler2D envReflection,envShadow;uniform float envFloorOpacity,envShadowTexel,envReflectionTexel,envStrength;uniform vec3 envKeyColor;
   float grain(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
   void main(){vec2 uv=reflectionUv.xy/reflectionUv.w,suv=shadowUv.xy/shadowUv.w;vec3 reflection=vec3(0.);float shade=0.;
    for(int x=-2;x<=2;x++)for(int y=-2;y<=2;y++){vec2 offset=vec2(float(x),float(y));
     reflection+=texture2D(envReflection,clamp(uv+offset*envReflectionTexel*4.,vec2(.002),vec2(.998)),2.).rgb/25.;
     shade+=texture2D(envShadow,suv+offset*envShadowTexel*2.6).a/25.;}
    shade*=step(0.,suv.x)*step(suv.x,1.)*step(0.,suv.y)*step(suv.y,1.);
    vec2 tile=abs(fract(groundWorld.xz/2.6)-.5);float seam=smoothstep(.492,.499,max(tile.x,tile.y));
    float pool=exp(-pow((groundWorld.z+1.8)/5.,2.))*(.55+.45*cos(groundWorld.x*.42));
    float fleck=(grain(floor(groundWorld.xz*95.))-.5)*.003;
    vec3 color=(vec3(.085,.098,.116)+vec3(.025,.032,.040)*pool+fleck-seam*.012)*mix(vec3(1.),envKeyColor,.25)*envStrength;
    reflection=mix(vec3(dot(reflection,vec3(.2126,.7152,.0722))),reflection,.55);
    color+=reflection*.085*step(0.,uv.x)*step(uv.x,1.)*step(0.,uv.y)*step(uv.y,1.);color*=1.-shade*.58;
    gl_FragColor=vec4(color,envFloorOpacity);}` }));
 const floor=new THREE.Mesh(own(new THREE.PlaneGeometry(80,80)),floorMaterial);floor.name='studio-floor';floor.rotation.x=-Math.PI/2;floor.position.y=floorY-.003;floor.userData.excludeReflection=true;room.add(floor);
 const rainCount=mobile?350:850,rainPositions=new Float32Array(rainCount*6),rainSeeds=new Float32Array(rainCount*3);
 let rainSeed=0x4e494748;
 const rainRandom=()=>((rainSeed=(Math.imul(rainSeed,1664525)+1013904223)>>>0)/4294967296);
 for(let i=0;i<rainCount;i++){rainSeeds[i*3]=rainRandom()*24-12;rainSeeds[i*3+1]=rainRandom()*14;rainSeeds[i*3+2]=-4.8-rainRandom()*4;}
 const rainGeometry=own(new THREE.BufferGeometry());rainGeometry.setAttribute('position',new THREE.BufferAttribute(rainPositions,3).setUsage(THREE.DynamicDrawUsage));
 const rainMaterial=own(new THREE.LineBasicMaterial({color:0xa3bedb,transparent:true,opacity:.19,depthWrite:false}));
 const rain=new THREE.LineSegments(rainGeometry,rainMaterial);rain.name='rain-outside-window';rain.frustumCulled=false;room.add(rain);rain.visible=false;
 const soundControl=document.getElementById('soundOn');let audioContext=null,rainSource=null,rainGain=null,audioActivated=false;
 let disposed=false,rendering=false,rainTime=0,curtainAmount=.12,curtainTarget=.12,lastReal=performance.now(),shadowFrame=0,groundKey='',lastGround=0;
 const originalBodyY=body.position.y;
 const surfaceHeader='uniform vec3 envKeyDirection,envEdgeDirection,envKeyColor,envFillColor,envEdgeColor;uniform float envStrength;uniform vec4 envSurface;\n';
 function bindMaterial(material,garment){
  if(!material||materialBindings.has(material))return;
  const binding={garment,surface:{value:new THREE.Vector4(...(garment?finishes[state.surfaceFinish]:[.65,0,0,0]))}};materialBindings.set(material,binding);
  if(material.isShaderMaterial&&material.fragmentShader.includes('vec3 keyLight()')){
   binding.originalFragment=material.fragmentShader;
   let fragment=material.fragmentShader;
   if(!fragment.includes('uniform vec3 envKeyDirection')){
    fragment=surfaceHeader+fragment.replace(/vec3 keyLight\(\)\s*\{[^}]+\}/,'vec3 keyLight(){return normalize(envKeyDirection);}')
     .replace(/vec3 edgeLight\(\)\s*\{[^}]+\}/,'vec3 edgeLight(){return normalize(envEdgeDirection);}')
     .replace('L=normalize(vec3(-.73,.52,.87))','L=keyLight()')
     .replace('normalize(mix(vec3(-.57+.29*sin(silkPhase),.44,.96),keyLight(),inspectionLight))','keyLight()')
     .replace(/void main\s*\(\s*\)/,'void environmentOriginalMain()')+`
     void main(){environmentOriginalMain();vec3 N=normalize(vNormal);if(!gl_FrontFacing)N=-N;
      float diffuse=max(dot(N,envKeyDirection),0.),rim=max(dot(N,envEdgeDirection),0.);
      vec3 tint=mix(envFillColor,envKeyColor,.3+.7*diffuse);gl_FragColor.rgb*=tint*envStrength;
      vec3 V=sightLine(),H=normalize(envKeyDirection+V);float exponent=mix(170.,5.,envSurface.x);
      float gloss=pow(max(dot(N,H),0.),exponent)*envSurface.y;
      float sheen=pow(1.-abs(dot(N,V)),4.)*envSurface.w;
      gl_FragColor.rgb+=envKeyColor*gloss*envStrength+envEdgeColor*(pow(rim,4.)*envSurface.z*.07+sheen)*envStrength;}`;
    material.fragmentShader=fragment;binding.boundFragment=fragment;
   }
   Object.assign(material.uniforms,shared,{envSurface:binding.surface});material.needsUpdate=true;
  }else if(garment&&material.isMeshStandardMaterial){
   binding.original={roughness:material.roughness,metalness:material.metalness,clearcoat:material.clearcoat,clearcoatRoughness:material.clearcoatRoughness};
   applyNativeFinish(material,state.surfaceFinish,binding);
  }
  material.addEventListener('dispose',()=>materialBindings.delete(material),{once:true});
 }
 function isGarment(mesh){return (typeof feedbackMeshes!=='undefined'&&feedbackMeshes.includes(mesh))||(typeof textileOwners!=='undefined'&&textileOwners.has(mesh))||/bodice|stocking|brief|skirt|sleeve|strap|lace|costume|source-cloth|source-dress/.test(mesh.name);}
 function bindMesh(mesh){if(!mesh.isMesh||mesh.userData.environment)return;for(let p=mesh;p;p=p.parent)if(p===room)return;
  for(const material of Array.isArray(mesh.material)?mesh.material:[mesh.material])bindMaterial(material,isGarment(mesh));}
 function bindScene(){scene.traverse(bindMesh);}
 function applyNativeFinish(material,id,binding){const f=finishes[id],original=binding.original;material.roughness=id==='satin'?original.roughness:f[0];if(material.isMeshPhysicalMaterial){material.clearcoat=id==='satin'?original.clearcoat:f[2];material.clearcoatRoughness=id==='satin'?original.clearcoatRoughness:f[0]*.55;}material.needsUpdate=true;}
 function setSurfaceFinish(id){
  if(!Object.hasOwn(finishes,id))throw new RangeError('Unknown surface finish: '+id);state.surfaceFinish=id;bindScene();
  scene.traverseVisible(mesh=>{if(!mesh.isMesh||!isGarment(mesh))return;for(const material of Array.isArray(mesh.material)?mesh.material:[mesh.material]){
   const binding=materialBindings.get(material);if(!binding)continue;binding.surface.value.set(...finishes[id]);if(material.isMeshStandardMaterial)applyNativeFinish(material,id,binding);
  }});syncControls();return getState();
 }
 // Match source deformation, alpha tests, garment holes, and posed vertex attributes without a CPU proxy.
 function shadowMaterial(source){
  const copy=source.clone();copy.visible=source.visible;copy.transparent=true;copy.depthWrite=true;
  // A solid double-sided surface casts the same silhouette in one depth-tested pass.
  if(source.isMeshPhysicalMaterial&&!source.transparent&&source.side===THREE.DoubleSide&&!source.alphaToCoverage&&!source.alphaMap&&!source.alphaTest)copy.forceSinglePass=true;
  if(source.isShaderMaterial){
   copy.uniforms={...source.uniforms};
   // The floor reads alpha alone. Preserve the original fragment for cutouts and sheer cloth.
   if(!source.transparent&&!source.alphaToCoverage&&!source.alphaTest&&!source.fragmentShader.includes('discard')){
    copy.fragmentShader='void main(){gl_FragColor=vec4(0.,0.,0.,1.);}';
   }
  }
  else{
   const compile=source.onBeforeCompile;
   copy.onBeforeCompile=function(shader,context){
    // Keep the physical vertex path and install all cutout/wetness hooks on the unlit alpha pass.
    if(source.isMeshPhysicalMaterial&&!source.transmission&&!source.customProgramCacheKey().includes('mella-surface-cornea'))shader.fragmentShader=THREE.ShaderLib.basic.fragmentShader;
    compile.call(this,shader,context);
    shader.fragmentShader=shader.fragmentShader.replace('#include <opaque_fragment>','#include <opaque_fragment>\ngl_FragColor=vec4(0.,0.,0.,diffuseColor.a);');
   };
   copy.customProgramCacheKey=()=>source.customProgramCacheKey()+'-environment-shadow';
  }
  return copy;
 }
 function createCaster(mesh,sources){
  const materials=sources.map(shadowMaterial),proxy=new THREE.Mesh(mesh.geometry,Array.isArray(mesh.material)?materials:materials[0]);
  proxy.matrixAutoUpdate=false;proxy.frustumCulled=false;
  return {proxy,materials,sources:sources.slice(),versions:sources.map(m=>m.version),dirty:false};
 }
 function casterMatches(entry,sources){
  return entry&&!entry.dirty&&entry.sources.length===sources.length&&sources.every((m,i)=>m===entry.sources[i]&&m.version===entry.versions[i]);
 }
 function releaseCaster(entry){entry.proxy.removeFromParent();for(const material of entry.materials)material.dispose();}
 function updateCasters(){
  const active=new Set();scene.updateMatrixWorld(true);
  scene.traverseVisible(mesh=>{
   if(!mesh.isMesh)return;let belongs=false;for(let p=mesh;p;p=p.parent){if(p===room||p.userData.excludeShadow)return;if(p===body||p.name==='released-upper')belongs=true;}if(!belongs)return;
   const sources=Array.isArray(mesh.material)?mesh.material:[mesh.material];if(sources.every(m=>!m.visible))return;active.add(mesh);
   let entry=shadowEntries.get(mesh);
   if(!casterMatches(entry,sources)){
    if(entry)releaseCaster(entry);
    entry=createCaster(mesh,sources);shadowScene.add(entry.proxy);shadowEntries.set(mesh,entry);
   }
   entry.proxy.geometry=mesh.geometry;entry.proxy.matrix.copy(mesh.matrixWorld);entry.proxy.visible=true;
   entry.materials.forEach((m,i)=>{m.visible=sources[i].visible;if(m.isShaderMaterial)Object.assign(m.uniforms,sources[i].uniforms);});
  });
  for(const [mesh,entry] of shadowEntries)if(!active.has(mesh)){
   entry.proxy.visible=false;
   // Hidden garments may be prewarmed before selection; retain their programs until detached.
   let attached=false;for(let p=mesh;p;p=p.parent)if(p===scene){attached=true;break;}
   if(!attached){releaseCaster(entry);shadowEntries.delete(mesh);}
  }
 }
 // Three increments version while drawing both sides, even when only the main view and reflection render.
 function rememberCasterVersions(){
  for(const {proxy,sources,versions} of shadowEntries.values())if(proxy.visible)for(let i=0;i<sources.length;i++){
   const m=sources[i];if(m.transparent&&m.side===THREE.DoubleSide&&!m.forceSinglePass)versions[i]=m.version;
  }
 }
 function syncLighting(){
  const preset=presets[state.lighting],strength=state.brightness;
  // Legacy fabric shaders already produce display-referred color; their tint stays in that space.
  shared.envKeyDirection.value.set(...preset.direction).normalize();shared.envKeyColor.value.set(preset.key).convertLinearToSRGB();shared.envFillColor.value.set(preset.fill).convertLinearToSRGB();shared.envEdgeColor.value.set(preset.edge).convertLinearToSRGB();shared.envStrength.value=strength;
  key.color.set(preset.key);key.intensity=preset.strength*strength;key.position.copy(key.target.position).addScaledVector(shared.envKeyDirection.value,12);
  edge.color.set(preset.edge);edge.intensity=.76*strength;edge.position.copy(edge.target.position).addScaledVector(shared.envEdgeDirection.value,12);
  ambient.color.set(preset.fill);ambient.intensity=preset.ambient*strength;cityMaterial.uniforms.envCityDim.value=.8+.2*strength;
 }
 function setState(patch){
  if(patch.lighting!==undefined){if(!Object.hasOwn(presets,patch.lighting))throw new RangeError('Unknown lighting preset');state.lighting=patch.lighting;}
  if(patch.brightness!==undefined){if(!Number.isFinite(patch.brightness))throw new TypeError('Brightness must be finite');state.brightness=THREE.MathUtils.clamp(patch.brightness,.35,1.8);}
  if(patch.curtains!==undefined){if(!['open','closed'].includes(patch.curtains))throw new RangeError('Unknown curtain state');state.curtains=patch.curtains;curtainTarget=state.curtains==='closed'?1:.12;
   if(typeof StudioClock!=='undefined'&&StudioClock.paused)curtainAmount=curtainTarget;
  }
  if(patch.curtainTarget!==undefined){if(!Number.isFinite(patch.curtainTarget))throw new TypeError('Curtain target must be finite');curtainTarget=THREE.MathUtils.clamp(patch.curtainTarget,.12,1);}
  if(patch.curtainAmount!==undefined){if(!Number.isFinite(patch.curtainAmount))throw new TypeError('Curtain amount must be finite');curtainAmount=THREE.MathUtils.clamp(patch.curtainAmount,.12,1);}
  if(patch.weather!==undefined){if(!['clear','light','heavy'].includes(patch.weather))throw new RangeError('Unknown weather');state.weather=patch.weather;}
  if(patch.rainTime!==undefined){if(!Number.isFinite(patch.rainTime)||patch.rainTime<0||patch.rainTime>14)throw new RangeError('Rain time must be between 0 and 14');rainTime=patch.rainTime%14;}
  if(patch.weather!==undefined||patch.rainTime!==undefined)syncRainGeometry();
  if(patch.surfaceFinish!==undefined)setSurfaceFinish(patch.surfaceFinish);syncLighting();syncControls();syncRainAudio();return getState();
 }
 function getState(){return {...state,curtainAmount,curtainTarget,rainTime};}
 function syncRainAudio(){if(rainGain){const gain=audioActivated&&soundControl?.checked&&state.weather!=='clear'?(state.weather==='heavy'?.085:.032):0;rainGain.gain.setTargetAtTime(document.hidden?0:gain,audioContext.currentTime,.2);}}
 function activateAudio(event){
  if(!event.isTrusted||!soundControl?.checked||state.weather==='clear')return;
  audioActivated=true;
  if(!audioContext){const Audio=window.AudioContext||window.webkitAudioContext;if(!Audio)return;audioContext=new Audio();
   const buffer=audioContext.createBuffer(1,audioContext.sampleRate*3,audioContext.sampleRate),data=buffer.getChannelData(0);let brown=0;
   for(let i=0;i<data.length;i++){brown=(brown+Math.random()*.04-.02)/1.02;data[i]=brown*3+(Math.random()*2-1)*.13;}
   rainSource=audioContext.createBufferSource();rainSource.buffer=buffer;rainSource.loop=true;const filter=audioContext.createBiquadFilter();filter.type='lowpass';filter.frequency.value=1800;
   rainGain=audioContext.createGain();rainGain.gain.value=0;rainSource.connect(filter);filter.connect(rainGain);rainGain.connect(audioContext.destination);rainSource.start();
  }
  if(audioContext.state==='suspended')audioContext.resume().catch(error=>console.warn('Rain audio:',error.message));syncRainAudio();
 }
 const controls=document.createElement('details');controls.id='environmentControls';controls.className='environment-controls';
 controls.innerHTML=`<summary>环境与灯光</summary><div class="environment-fields"><label for="environmentLight">灯光</label><select id="environmentLight"><option value="moon">月色</option><option value="warm">暖灯</option><option value="soft">柔光</option></select><label for="environmentBrightness">亮度 <output id="environmentBrightnessValue">100%</output></label><input id="environmentBrightness" type="range" min="35" max="180" value="100" aria-label="环境亮度"><label for="environmentWeather">窗外天气</label><select id="environmentWeather"><option value="clear">晴夜</option><option value="light">小雨</option><option value="heavy">大雨</option></select><label for="environmentFinish">当前衣物质感</label><select id="environmentFinish"><option value="thin">轻薄</option><option value="matte">哑光</option><option value="satin" selected>缎面</option><option value="patent">漆面</option></select><p>雨声跟随「织物声音」开关。</p></div>`;
 document.getElementById('zoomPanel').appendChild(controls);
 const style=document.createElement('style');style.textContent=`.stage.environment-3d{background-image:none;background-color:#080e19}.stage.environment-3d::before,.stage.environment-3d::after{display:none}.environment-3d .window-curtains{display:none!important}.environment-controls{margin-top:12px;border-top:1px solid #b6bfd52b;padding-top:10px;color:#dce2ec}.environment-controls summary{cursor:pointer;font-size:13px;padding:6px 0;color:#e4d5be}.environment-fields{display:grid;grid-template-columns:1fr 1fr;gap:10px;align-items:center;padding-top:10px}.environment-fields label{font-size:12px}.environment-fields select{width:100%;padding:7px 8px;border:1px solid #b6bfd53b;border-radius:6px;background:#192334;color:#eef0f3;font-size:12px}.environment-fields input[type=range]{width:100%;accent-color:#d4b98e}.environment-fields output{font-variant-numeric:tabular-nums}.environment-fields p{grid-column:1/-1;font-size:11px;color:#a6b1c3;margin:0}.environment-fields :focus-visible,.environment-controls summary:focus-visible{outline:2px solid #e1bd87;outline-offset:3px}#zoomPanel:has(.environment-controls){background:#101825f2;color:#dce2ec;max-height:calc(100dvh - 130px);overflow-y:auto}#zoomPanel:has(.environment-controls) label{color:#dce2ec}@media(max-width:700px){.environment-fields select{min-height:36px}.environment-controls summary{min-height:32px;display:list-item}}`;
 document.head.appendChild(style);stage.classList.add('environment-3d');
 const lightSelect=document.getElementById('environmentLight'),brightnessInput=document.getElementById('environmentBrightness'),weatherSelect=document.getElementById('environmentWeather'),finishSelect=document.getElementById('environmentFinish');
 const curtainButton=document.getElementById('curtainToggle');
 function syncControls(){lightSelect.value=state.lighting;brightnessInput.value=Math.round(state.brightness*100);document.getElementById('environmentBrightnessValue').value=Math.round(state.brightness*100)+'%';weatherSelect.value=state.weather;finishSelect.value=state.surfaceFinish;
  if(curtainButton){const closed=state.curtains==='closed';curtainButton.setAttribute('aria-pressed',String(closed));curtainButton.querySelector('span').textContent=closed?'开窗帘':'关窗帘';curtainButton.classList.toggle('is-active',closed);}
 }
 lightSelect.addEventListener('change',()=>setState({lighting:lightSelect.value}));brightnessInput.addEventListener('input',()=>setState({brightness:Number(brightnessInput.value)/100}));
 weatherSelect.addEventListener('change',event=>{setState({weather:weatherSelect.value});activateAudio(event);});finishSelect.addEventListener('change',()=>setSurfaceFinish(finishSelect.value));
 function toggleCurtains(event){event.preventDefault();event.stopImmediatePropagation();setState({curtains:state.curtains==='open'?'closed':'open'});}
 curtainButton?.addEventListener('click',toggleCurtains,true);
 function syncRainGeometry(){
  rain.visible=state.weather!=='clear';if(rain.visible){const heavy=state.weather==='heavy',count=heavy?rainCount:Math.floor(rainCount*.35),length=heavy?.5:.26,speed=heavy?9:5;
   rainGeometry.setDrawRange(0,count*2);for(let i=0;i<count;i++){const k=i*6,s=i*3,y=(rainSeeds[s+1]-rainTime*speed)%14;rainPositions[k]=rainSeeds[s];rainPositions[k+1]=y<0?y+14:y;rainPositions[k+2]=rainSeeds[s+2];rainPositions[k+3]=rainPositions[k]+.05;rainPositions[k+4]=rainPositions[k+1]-length;rainPositions[k+5]=rainPositions[k+2];}rainGeometry.attributes.position.needsUpdate=true;rainMaterial.opacity=heavy?.23:.13;
  }
 }
 function update(dt){
  if(disposed)return;const now=performance.now(),realDt=Math.min(.1,Math.max(0,(now-lastReal)/1000));lastReal=now;rainTime=(rainTime+dt)%14;
  if(!(typeof StudioClock!=='undefined'&&StudioClock.paused))curtainAmount=reduced.matches?curtainTarget:curtainAmount+(curtainTarget-curtainAmount)*(1-Math.exp(-realDt*4.2));
  for(const curtain of curtains){curtain.scale.x=curtainAmount;curtain.position.x=curtain.userData.sign*(7.1-3.55*curtainAmount);}
  syncRainGeometry();
  const shapeKey=[REAL_PARTS.poseRevision||0,typeof POSE!=='undefined'?POSE.id:'',...Object.values(SHAPE_TWEEN),portraitUniforms.sourceShoes.value].join('/');
  if(REAL_PARTS.ready&&groundKey!==shapeKey&&now-lastGround>150){alignGround();groundKey=shapeKey;lastGround=now;}
 }
 function alignGround(){
  if(!REAL_PARTS.ready)return;let minimum=REAL_PARTS.poseBounds?.full.min.y;
  if(minimum===undefined){minimum=Infinity;const shoes=REAL_PARTS.parts.get('source-shoes'),meshes=shoes?.visible?[shoes]:[REAL_PARTS.feet];
   for(const mesh of meshes){const p=mesh.geometry.attributes.position;for(let i=0;i<p.count;i++)minimum=Math.min(minimum,bodyShapePoint(mesh,i).y);}
  }
  if(Number.isFinite(minimum)){body.position.y=floorY-minimum;body.updateMatrixWorld(true);}
 }
 function fadeObstructions(view){
  const pos=view.position;floorMaterial.uniforms.envFloorOpacity.value=THREE.MathUtils.smoothstep(pos.y,-.1,.45);floor.visible=pos.y>-.1;
  // An orthographic view can see through the back of the window before its centre crosses the wall.
  const fromRear=view.matrixWorld.elements[10]<=1e-6;
  for(const wall of wallSurfaces){const distance=pos[wall.axis]*wall.sign;wall.mesh.material.opacity=1-THREE.MathUtils.smoothstep(distance,wall.axis==='x'?4:1.8,wall.axis==='x'?7:4.4);wall.mesh.visible=wall.mesh.material.opacity>.015&&!(fromRear&&wall.axis==='z');wall.mesh.material.depthWrite=wall.mesh.material.opacity>.95;}
  windowGroup.visible=!fromRear&&pos.z>-3.8;city.visible=!fromRear&&pos.z>-4.5;rain.visible=state.weather!=='clear'&&windowGroup.visible;
 }
 // Restore the renderer immediately: the previous outfit keeps drawing while the GPU links.
 function compilePass(target,objects,view,world,wait=true){
  const saved=renderer.getRenderTarget();
  try{renderer.setRenderTarget(target);return wait?renderer.compileAsync(objects,view,world):renderer.compile(objects,view,world);}
  finally{renderer.setRenderTarget(saved);}
 }
 const drawList=children=>({children,traverse:visit=>children.forEach(visit),traverseVisible:visit=>children.forEach(visit)});
 function warmRoom(view){
  const meshes=[];room.traverseVisible(object=>{if(object.isMesh)meshes.push(object);});
  // Submit now; compile() waits for the actual visible variants after the character is fitted.
  compilePass(reflectionTarget,drawList(meshes.filter(m=>!m.userData.excludeReflection)),view,scene,false);
  compilePass(null,drawList(meshes),view,scene,false);
 }
 function warmPortrait(meshes,view){
  const casters=[];
  for(const mesh of meshes){
   bindMesh(mesh);
   const entry=createCaster(mesh,[mesh.material]);
   shadowEntries.set(mesh,entry);shadowScene.add(entry.proxy);casters.push(entry.proxy);
  }
  compilePass(shadowTarget,drawList(casters),shadowCamera,shadowScene,false);
  compilePass(reflectionTarget,drawList(meshes),view,scene,false);
  compilePass(null,drawList(meshes),view,scene,false);
  for(const {material} of meshes){
   if(material.map)renderer.initTexture(material.map);
   if(material.roughnessMap)renderer.initTexture(material.roughnessMap);
  }
 }
 async function compileGarments(meshes,view){
  const warm=new THREE.Group(),shadows=new THREE.Scene(),pending=new Map();
  for(const mesh of meshes)warm.add(new THREE.Mesh(mesh.geometry,mesh.material));
  // Three polls the current program of each material, so finish the reflection before switching variants.
  await compilePass(reflectionTarget,warm,view,scene);
  await compilePass(null,warm,view,scene);
  try{
   for(const mesh of meshes){
    const sources=Array.isArray(mesh.material)?mesh.material:[mesh.material],cached=shadowEntries.get(mesh);
    if(casterMatches(cached,sources)){
     shadows.add(new THREE.Mesh(mesh.geometry,cached.proxy.material));continue;
    }
    const entry=createCaster(mesh,sources);
    pending.set(mesh,entry);shadows.add(entry.proxy);
   }
   await compilePass(shadowTarget,shadows,shadowCamera,shadowScene);
   for(const [mesh,entry] of pending){
    const sources=Array.isArray(mesh.material)?mesh.material:[mesh.material],cached=shadowEntries.get(mesh);
    if(disposed||!casterMatches(entry,sources)||casterMatches(cached,sources))continue;
    if(cached)releaseCaster(cached);
    entry.proxy.visible=false;shadowEntries.set(mesh,entry);shadowScene.add(entry.proxy);pending.delete(mesh);
   }
  }finally{for(const entry of pending.values())releaseCaster(entry);}
 }
 // During outfit changes let Three finish polling each material before switching targets.
 async function compile(view,{sequential=false}={}){
  bindScene();fadeObstructions(view);updateCasters();
  // compile traverses hidden children too. Keep a flat read-only view of the actual drawables
  // so instance attributes survive and cached, currently hidden garments stay out of this pass.
  const visible=[],reflected=[],casters=[];
  scene.traverseVisible(mesh=>{
   if(!mesh.isMesh)return;
   visible.push(mesh);
   for(let p=mesh;p;p=p.parent)if(p.userData.excludeReflection)return;
   reflected.push(mesh);
  });
  shadowScene.traverseVisible(mesh=>{if(mesh.isMesh)casters.push(mesh);});
  const shadows=compilePass(shadowTarget,drawList(casters),shadowCamera,shadowScene);
  if(sequential)await shadows;
  const reflection=compilePass(reflectionTarget,drawList(reflected),view,scene);
  if(sequential)await reflection;
  const main=compilePass(null,drawList(visible),view,scene);
  rememberCasterVersions();
  return Promise.all([shadows,reflection,main]);
 }
 function render(view,target=null){
  // The held native frame stays visible until the adapted outfit can draw without blocking.
  if(standingCompilation)return;
  if(disposed){renderer.setRenderTarget(target);renderer.render(scene,view);return;}if(rendering)throw new Error('Recursive environment render');rendering=true;
  const savedTarget=renderer.getRenderTarget(),savedColor=renderer.getClearColor(new THREE.Color()),savedAlpha=renderer.getClearAlpha(),savedBackground=scene.background;
  const hidden=[],savedAutoClear=renderer.autoClear;
  try{
   renderer.autoClear=true;bindScene();fadeObstructions(view);
   // The shadow pass preserves live displacement and every garment discard.
   const drawShadow=floor.visible&&(target!==null||!mobile||shadowFrame++%2===0);
   if(drawShadow){updateCasters();const center=new THREE.Vector3(0,2.5,0);shadowCamera.position.copy(center).addScaledVector(shared.envKeyDirection.value,20);shadowCamera.lookAt(center);shadowCamera.updateMatrixWorld();
    shadowMatrix.copy(bias).multiply(shadowCamera.projectionMatrix).multiply(shadowCamera.matrixWorldInverse);renderer.setClearColor(0,0);renderer.setRenderTarget(shadowTarget);renderer.render(shadowScene,shadowCamera);
   }else{
    // Preserve edits made before a skipped shadow pass, before recording Three's own version changes.
    for(const entry of shadowEntries.values())if(entry.sources.some((m,i)=>m.version!==entry.versions[i]))entry.dirty=true;
   }
   if(floor.visible){
    scene.traverse(object=>{if(object.visible&&object.userData.excludeReflection){hidden.push(object);object.visible=false;}});
    mirrorCamera.copy(view);mirrorCamera.position.y=2*floorY-view.position.y;
    const forward=view.getWorldDirection(new THREE.Vector3());forward.y=-forward.y;mirrorCamera.up.copy(view.up);mirrorCamera.up.y=-mirrorCamera.up.y;
    mirrorCamera.lookAt(mirrorCamera.position.clone().add(forward));mirrorCamera.near=.01;mirrorCamera.far=Math.max(view.far,60);mirrorCamera.updateProjectionMatrix();mirrorCamera.updateMatrixWorld();
    reflectionMatrix.copy(bias).multiply(mirrorCamera.projectionMatrix).multiply(mirrorCamera.matrixWorldInverse);
    renderer.setClearColor(0x080e19,1);renderer.setRenderTarget(reflectionTarget);renderer.render(scene,mirrorCamera);
    for(const object of hidden)object.visible=true;hidden.length=0;
   }
   renderer.setClearColor(0x080e19,1);renderer.setRenderTarget(target);renderer.render(scene,view);
   rememberCasterVersions();
  }finally{for(const object of hidden)object.visible=true;scene.background=savedBackground;renderer.autoClear=savedAutoClear;renderer.setClearColor(savedColor,savedAlpha);renderer.setRenderTarget(savedTarget);rendering=false;}
 }
 function dispose(){
  if(disposed)return;disposed=true;room.removeFromParent();controls.remove();style.remove();stage.classList.remove('environment-3d');
  curtainButton?.removeEventListener('click',toggleCurtains,true);soundControl?.removeEventListener('change',syncRainAudio);document.removeEventListener('pointerdown',activateAudio);document.removeEventListener('keydown',activateAudio);document.removeEventListener('visibilitychange',syncRainAudio);
  window.removeEventListener('woman-ready',bindScene);window.removeEventListener('woman-ready',alignGround);window.removeEventListener('pose-ready',alignGround);window.removeEventListener('wardrobe-ready',bindScene);window.removeEventListener('pagehide',onPageHide);
  const index=REAL_PARTS.prepare.indexOf(bindScene);if(index>=0)REAL_PARTS.prepare.splice(index,1);
  for(const resource of owned)resource.dispose();for(const entry of shadowEntries.values())for(const material of entry.materials)material.dispose();shadowEntries.clear();
  for(const [light,visible] of oldLights)light.visible=visible;
  for(const [material,binding] of materialBindings){if(binding.original)Object.assign(material,binding.original);if(binding.boundFragment===material.fragmentShader){material.fragmentShader=binding.originalFragment;material.needsUpdate=true;}if(material.uniforms?.envStrength)material.uniforms.envStrength={value:1};}materialBindings.clear();body.position.y=originalBodyY;
  if(rainSource)rainSource.stop();if(audioContext)audioContext.close().catch(error=>console.warn('Rain audio close:',error.message));
 }
 function onPageHide(event){if(!event.persisted)dispose();}
 REAL_PARTS.prepare.push(bindScene);window.addEventListener('woman-ready',bindScene);window.addEventListener('woman-ready',alignGround);window.addEventListener('pose-ready',alignGround);window.addEventListener('wardrobe-ready',bindScene);
 soundControl?.addEventListener('change',syncRainAudio);document.addEventListener('pointerdown',activateAudio);document.addEventListener('keydown',activateAudio);document.addEventListener('visibilitychange',syncRainAudio);window.addEventListener('pagehide',onPageHide);
 syncLighting();syncControls();bindScene();
  return {setState,getState,update,render,compile,warmRoom,warmPortrait,compileGarments,setSurfaceFinish,bindMesh,alignGround,floorY,bounds,getReflection:()=>({texture:reflectionTarget.texture,matrix:reflectionMatrix}),dispose};
})();
