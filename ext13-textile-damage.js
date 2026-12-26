'use strict';
// Reference-style fiber breaks and per-material damage persistence.
const textileOwners=new Map();let textilePrevious={color:fabric.color,skirt:fabric.skirt,upper:upperTextileStyle()};
let upperTextileOwner=null;
function upperTextileStyle(){return LOOK.upperWear==='outfit'?'outfit:'+STYLING.outfit+':'+LOOK.bra:LOOK.upperWear;}
function textileHitUv(mesh,uv,rest){
 return textileOwners.get(mesh)?.channel==='upper'?new THREE.Vector2(Math.atan2(rest.x,rest.z)/TAU+.5,(rest.y-4)/2.4):uv;
}
function damageCanvas(mesh,woven,channel){
 const mask=document.createElement('canvas');mask.width=mask.height=512;
 const pen=mask.getContext('2d',{willReadFrequently:true});pen.fillStyle='white';pen.fillRect(0,0,512,512);
 const texture=new THREE.CanvasTexture(mask);texture.wrapS=texture.wrapT=THREE.RepeatWrapping;
 return {mesh,mask,pen,texture,holes:[],saved:new Map(),woven,channel};
}
function drawFiberBreak(pen,kind,rx,ry,seed,dy,woven){
 const rand=n=>{const v=Math.sin(n*31.37+seed)*41763.12;return v-Math.floor(v);};
 pen.save();
 if(woven){rx*=[.85,.62,1.07,.34][kind];ry*=[1,1.16,.94,1.42][kind];pen.rotate([.12,.62,-.23,.04][kind]*(dy<0?-1:1));}
 else if(kind===1){rx*=.64;ry*=.76;}
 if(!woven&&kind<2){pen.save();if(kind===1)pen.scale(.72,.38);drawLadders(pen,rx,ry,rand,dy);pen.restore();}
 const points=[],count=!woven&&kind===2?8:64;
 for(let i=0;i<count;i++){
  const a=i/count*TAU,edge=!woven&&kind===3?.90+.12*Math.cos(7*a)+.065*Math.sin(13*a):1+(woven?[.16,.055,.23,.085][kind]:.06)*(rand(i+140)*2-1);
  const x=!woven&&kind===2?[0,.72,1,.61,0,-.64,-1,-.54][i]:Math.cos(a)*edge;
  const y=!woven&&kind===2?[-1,-.44,0,.47,1,.45,0,-.49][i]:Math.sin(a)*edge;
  points.push([rx*x,ry*y]);
 }
 pen.beginPath();points.forEach(([x,y],i)=>i?pen.lineTo(x,y):pen.moveTo(x,y));pen.closePath();pen.lineWidth=3;pen.strokeStyle='rgb(155,108,53)';pen.stroke();pen.fillStyle='black';pen.fill();
 const threads=woven?[30,13,46,16][kind]:[5,7,8,21][kind];
 for(let i=0;i<threads;i++){
  const [x,y]=points[Math.floor(rand(i+392)*points.length)],length=.1+rand(i+757)*.42;
  pen.strokeStyle=`rgb(${Math.round(130+90*rand(i+99))},0,70)`;pen.lineWidth=.7+rand(i+29);
  pen.beginPath();pen.moveTo(x*1.035,y*1.035);pen.quadraticCurveTo(x*(1-length*.5)+1,y*(1-length*.5)+1,x*(1-length),y*(1-length));pen.stroke();
 }
 pen.restore();
}
function refreshTextile(owner){
 owner.texture.needsUpdate=true;if(legs.includes(owner))updateTearRelief(owner);
 if(owner.channel!=='upper')return;
 const w=owner.mask.width,h=owner.mask.height,pixels=owner.pen.getImageData(0,0,w,h).data;
 const sample=(u,v)=>pixels[(Math.min(h-1,Math.max(0,Math.floor((1-v)*h)))*w+((Math.floor(u*w)%w)+w)%w)*4]/255;
 for(const mesh of owner.meshes){
  const g=mesh.geometry,rest=g.attributes.garmentRest,n=g.attributes.normal,offset=g.attributes.textileOffset;
  const count=g.userData.outerCount||rest.count;
  for(let i=0;i<count;i++){
   const x=rest.getX(i),y=rest.getY(i),z=rest.getZ(i),u=Math.atan2(x,z)/TAU+.5,v=(y-4)/2.4;
   const intact=sample(u,v),left=sample(u-4/w,v),right=sample(u+4/w,v),down=sample(u,v-4/h),up=sample(u,v+4/h);
   const curl=intact*(1-Math.min(left,right,down,up)),around=Math.hypot(x,z)||1;
   const retreat=new THREE.Vector3(z/around*(right-left),up-down,-x/around*(right-left));
   if(retreat.lengthSq()>0)retreat.normalize().multiplyScalar(.025*curl);
   retreat.addScaledVector(new THREE.Vector3(n.getX(i),n.getY(i),n.getZ(i)),.035*curl);
   offset.setXYZ(i,retreat.x,retreat.y,retreat.z);
   if(count<rest.count)offset.setXYZ(i+count,retreat.x,retreat.y,retreat.z);
  }
  offset.needsUpdate=true;
 }
}
function clearTextile(owner){owner.pen.fillStyle='white';owner.pen.fillRect(0,0,owner.mask.width,owner.mask.height);owner.holes=[];refreshTextile(owner);}
function tearCloth(mesh,uv,delta){
 const owner=textileOwners.get(mesh);if(!owner)return false;
 lastTear=[{owner,holes:owner.holes.slice(),pixels:owner.pen.getImageData(0,0,owner.mask.width,owner.mask.height)}];
 const x=((uv.x%1)+1)%1*owner.mask.width,y=(1-((uv.y%1)+1)%1)*owner.mask.height;
 const kind=owner.channel==='upper'?(/lace|champagne/.test(LOOK.upperWear)?2:1):(owner.woven?fabric.skirt:fabric.color)%4,seed=uv.x*231+uv.y*59+owner.holes.length*7;
 owner.pen.save();owner.pen.globalCompositeOperation='darken';
 for(const sx of [-owner.mask.width,0,owner.mask.width])for(const sy of [-owner.mask.height,0,owner.mask.height]){
  owner.pen.save();owner.pen.translate(x+sx,y+sy);drawFiberBreak(owner.pen,kind,owner.woven?20:35,owner.woven?35:24,seed,delta.y,owner.woven);owner.pen.restore();
 }
 owner.pen.restore();owner.holes.push(uv.clone());refreshTextile(owner);clothSound.tear();showStatus();return true;
}
function installUpperTextileDamage(){
 const meshes=[REAL_PARTS.parts.get('bodice'),REAL_PARTS.parts.get('straps')];
 if(upperFabric.straps)meshes.push(upperFabric.straps);
 if(linedLace.upper)linedLace.upper.traverse(mesh=>{if(mesh.isMesh&&!/underwire/.test(mesh.name))meshes.push(mesh);});
 if(!upperTextileOwner){upperTextileOwner=damageCanvas(meshes[0],true,'upper');upperTextileOwner.meshes=new Set();}
 const owner=upperTextileOwner;
 for(const mesh of meshes){
  if(textileOwners.has(mesh))continue;
  const material=mesh.material,g=mesh.geometry,rest=g.attributes.position.clone(),count=g.userData.outerCount;
  // Inner faces use the outer panel's chart so a cut crosses the actual lining too.
  if(count)for(let i=0;i<count;i++)rest.setXYZ(i+count,rest.getX(i),rest.getY(i),rest.getZ(i));
  g.setAttribute('garmentRest',rest);
  g.setAttribute('textileOffset',new THREE.BufferAttribute(new Float32Array(rest.count*3),3));
  textileOwners.set(mesh,owner);owner.meshes.add(mesh);
  material.uniforms.garmentIntegrity={value:owner.texture};
  // Embroidery UVs repeat outside 0..1. Damage instead follows the rest surface,
  // including through body edits and pose changes, without repeating front/back.
  material.vertexShader='attribute vec3 garmentRest,textileOffset;varying vec3 textileDamageRest;\n'+material.vertexShader
   .replace('void main(){','void main(){textileDamageRest=garmentRest;')
   .replace('vLocal=shapedPosition;','shapedPosition+=shapeBody(position+textileOffset)-shapeBody(position);vLocal=shapedPosition;');
  material.fragmentShader='varying vec3 textileDamageRest;uniform sampler2D garmentIntegrity;\n'+material.fragmentShader.replace(/gl_FragColor=vec4\(([^;]+)\);/,`$&
   vec2 damageUv=vec2(atan(textileDamageRest.x,textileDamageRest.z)/tau+.5,(textileDamageRest.y-4.)/2.4);
   vec3 damage=texture2D(garmentIntegrity,damageUv).rgb;
   if(damage.r<.12)discard;
   float fray=(1.-damage.g)*damage.r;
   gl_FragColor.rgb=gl_FragColor.rgb*(1.-.28*fray)+vec3(.055)*fray;`);
  material.side=THREE.DoubleSide;material.needsUpdate=true;
  material.addEventListener('dispose',()=>{
   textileOwners.delete(mesh);owner.meshes.delete(mesh);
   if(!owner.meshes.size){owner.texture.dispose();owner.saved.clear();upperTextileOwner=null;}
  });
 }
 for(const mesh of meshes)bindUpperFastener(mesh);
 if(linedLace.upper)linedLace.upper.traverse(mesh=>{if(mesh.isMesh&&/underwire/.test(mesh.name))bindUpperFastener(mesh);});
 syncUpperFasteners(upperTextileStyle());
 refreshTextile(owner);
}
function installTextileDamage(){
 for(const leg of legs){
  leg.saved=new Map();leg.woven=false;leg.channel='color';textileOwners.set(leg.cloth,leg);
  if(leg.inset)textileOwners.set(leg.inset,leg);
 }
 const foot=REAL_PARTS.stockingFeet,footDamage=damageCanvas(foot,false,'color');textileOwners.set(foot,footDamage);
 foot.material.uniforms.integrity={value:footDamage.texture};
 foot.material.fragmentShader=foot.material.fragmentShader.replace('vec3 damage=vec3(1.);','vec3 damage=texture2D(integrity,fract(vUv)).rgb;');foot.material.needsUpdate=true;
 const skirtDamage=damageCanvas(skirt,true,'skirt');
 for(const mesh of [skirt,skirtPile,hemFacing]){
  textileOwners.set(mesh,skirtDamage);mesh.material.uniforms.garmentIntegrity={value:skirtDamage.texture};
  mesh.material.fragmentShader='uniform sampler2D garmentIntegrity;\n'+mesh.material.fragmentShader.replace('void main(){','void main(){if(texture2D(garmentIntegrity,vUv).r<.12)discard;');mesh.material.needsUpdate=true;
 }
 installUpperTextileDamage();
}
const nativeRepair=repair,nativeStatus=showStatus,nativeSyncFabric=syncFabric,nativeSyncUpperWear=syncUpperWear;
undoTear=function(){
 if(!lastTear)return;endHaptic(true);release();parkPatch();
 for(const change of lastTear){if('supports' in change){restoreUpperSupports(change.supports);continue;}const {owner,holes,pixels}=change;owner.pen.putImageData(pixels,0,0);owner.holes=holes;refreshTextile(owner);}
 lastTear=null;showStatus();
};
repair=function(){endHaptic(true);resetUpperFasteners();nativeRepair();for(const owner of new Set(textileOwners.values())){clearTextile(owner);owner.saved.clear();}showStatus();};
showStatus=function(){
 nativeStatus();const count=[...new Set(textileOwners.values())].reduce((sum,o)=>sum+o.holes.length,0);
 if(count){document.querySelector('#condition span').textContent='已产生 '+count+' 处破口';document.getElementById('repair').hidden=false;}
 const f=upperFasteners;fastenerControls.hidden=!f.enabled.value;fastenerControls.disabled=!HAPTICS.enabled||HAPTICS.mode!=='pull';
 for(const b of fastenerControls.querySelectorAll('button'))b.disabled=!!(f.mask&Number(b.dataset.fastener));
 if(f.mask){const loose=['左肩带','右肩带','后扣'].filter((_,i)=>f.mask&(1<<i)).join('、');
  const label=f.mask===7?'上衣已脱离':f.mask===3?'双肩带已松开 · 后扣仍扣着':loose+'已松开';
  document.querySelector('#condition span').textContent=label+(count?' · '+count+' 处破口':'');document.getElementById('repair').hidden=false;}
};
function syncTextileStyle(key,value){
 if(textilePrevious[key]!==value){
  for(const owner of new Set(textileOwners.values()))if(owner.channel===key){
   if(owner.holes.length)owner.saved.set(textilePrevious[key],{holes:owner.holes.slice(),pixels:owner.pen.getImageData(0,0,owner.mask.width,owner.mask.height)});else owner.saved.delete(textilePrevious[key]);
   const next=owner.saved.get(value);if(next){owner.pen.putImageData(next.pixels,0,0);owner.holes=next.holes.slice();refreshTextile(owner);}else clearTextile(owner);
  }
  lastTear=null;textilePrevious[key]=value;
 }
}
syncFabric=function(){
 endHaptic(true);
 for(const key of ['color','skirt'])syncTextileStyle(key,fabric[key]);
 nativeSyncFabric();showStatus();
};
syncUpperWear=function(){endHaptic(true);nativeSyncUpperWear();const style=upperTextileStyle();syncTextileStyle('upper',style);syncUpperFasteners(style);showStatus();};
for(const event of ['click','touchend'])document.addEventListener(event,e=>{
 const button=e.target.closest('#repair,#undoTear');if(!button)return;e.preventDefault();e.stopImmediatePropagation();if(button.id==='repair')repair();else undoTear();
},{capture:true});
REAL_PARTS.prepare.push(installTextileDamage);
window.addEventListener('wardrobe-ready',installUpperTextileDamage);
