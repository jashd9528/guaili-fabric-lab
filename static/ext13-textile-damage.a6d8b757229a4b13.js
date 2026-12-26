'use strict';
// Reference-style fiber breaks and per-material damage persistence.
const textileOwners=new Map();let textilePrevious={color:fabric.color,skirt:fabric.skirt};
function damageCanvas(mesh,woven){
 const mask=document.createElement('canvas');mask.width=mask.height=512;
 const pen=mask.getContext('2d',{willReadFrequently:true});pen.fillStyle='white';pen.fillRect(0,0,512,512);
 const texture=new THREE.CanvasTexture(mask);texture.wrapS=texture.wrapT=THREE.RepeatWrapping;
 return {mesh,mask,pen,texture,holes:[],saved:new Map(),woven};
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
function refreshTextile(owner){owner.texture.needsUpdate=true;if(legs.includes(owner))updateTearRelief(owner);}
function clearTextile(owner){owner.pen.fillStyle='white';owner.pen.fillRect(0,0,owner.mask.width,owner.mask.height);owner.holes=[];refreshTextile(owner);}
function tearCloth(mesh,uv,delta){
 const owner=textileOwners.get(mesh);if(!owner)return false;
 // The original leg solver owns the joined upper panel; local tears stay in the leg chart.
 if(legs.includes(owner)&&uv.y*torsoHeight>2.65)return false;
 lastTear=[{owner,holes:owner.holes.slice(),pixels:owner.pen.getImageData(0,0,owner.mask.width,owner.mask.height)}];
 const x=((uv.x%1)+1)%1*owner.mask.width,y=(1-((uv.y%1)+1)%1)*owner.mask.height;
 const kind=(owner.woven?fabric.skirt:fabric.color)%4,seed=uv.x*231+uv.y*59+owner.holes.length*7;
 owner.pen.save();owner.pen.globalCompositeOperation='darken';
 for(const sx of [-owner.mask.width,0,owner.mask.width])for(const sy of [-owner.mask.height,0,owner.mask.height]){
  owner.pen.save();owner.pen.translate(x+sx,y+sy);drawFiberBreak(owner.pen,kind,owner.woven?20:35,owner.woven?35:24,seed,delta.y,owner.woven);owner.pen.restore();
 }
 owner.pen.restore();owner.holes.push(uv.clone());refreshTextile(owner);clothSound.tear();showStatus();return true;
}
function installTextileDamage(){
 for(const leg of legs){leg.saved=new Map();leg.woven=false;textileOwners.set(leg.cloth,leg);}
 const foot=REAL_PARTS.stockingFeet,footDamage=damageCanvas(foot,false);textileOwners.set(foot,footDamage);
 foot.material.uniforms.integrity={value:footDamage.texture};
 foot.material.fragmentShader=foot.material.fragmentShader.replace('vec3 damage=vec3(1.);','vec3 damage=texture2D(integrity,fract(vUv)).rgb;');foot.material.needsUpdate=true;
 const skirtDamage=damageCanvas(skirt,true);
 for(const mesh of [skirt,skirtPile,hemFacing]){
  textileOwners.set(mesh,skirtDamage);mesh.material.uniforms.garmentIntegrity={value:skirtDamage.texture};
  mesh.material.fragmentShader='uniform sampler2D garmentIntegrity;\n'+mesh.material.fragmentShader.replace('void main(){','void main(){if(texture2D(garmentIntegrity,vUv).r<.12)discard;');mesh.material.needsUpdate=true;
 }
}
const nativeRepair=repair,nativeStatus=showStatus,nativeSyncFabric=syncFabric;
undoTear=function(){
 if(!lastTear)return;endHaptic(true);release();parkPatch();
 for(const {owner,holes,pixels} of lastTear){owner.pen.putImageData(pixels,0,0);owner.holes=holes;refreshTextile(owner);}
 lastTear=null;showStatus();
};
repair=function(){endHaptic(true);nativeRepair();for(const owner of new Set(textileOwners.values())){clearTextile(owner);owner.saved.clear();}showStatus();};
showStatus=function(){
 nativeStatus();const count=[...new Set(textileOwners.values())].reduce((sum,o)=>sum+o.holes.length,0);
 if(count){document.querySelector('#condition span').textContent='已产生 '+count+' 处破口';document.getElementById('repair').hidden=false;}
};
syncFabric=function(){
 endHaptic(true);
 for(const key of ['color','skirt'])if(textilePrevious[key]!==fabric[key]){
  for(const owner of new Set(textileOwners.values()))if(owner.woven===(key==='skirt')){
   if(owner.holes.length)owner.saved.set(textilePrevious[key],{holes:owner.holes.slice(),pixels:owner.pen.getImageData(0,0,owner.mask.width,owner.mask.height)});else owner.saved.delete(textilePrevious[key]);
   const next=owner.saved.get(fabric[key]);if(next){owner.pen.putImageData(next.pixels,0,0);owner.holes=next.holes.slice();refreshTextile(owner);}else clearTextile(owner);
  }
  lastTear=null;textilePrevious[key]=fabric[key];
 }
 nativeSyncFabric();showStatus();
};
for(const event of ['click','touchend'])document.addEventListener(event,e=>{
 const button=e.target.closest('#repair,#undoTear');if(!button)return;e.preventDefault();e.stopImmediatePropagation();if(button.id==='repair')repair();else undoTear();
},{capture:true});
window.addEventListener('woman-ready',installTextileDamage,{once:true});
