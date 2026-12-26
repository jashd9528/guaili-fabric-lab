'use strict';
// Separate lined garment panels: the body and existing interaction systems are unchanged.
const linedLace = { upper:null, lowerShell:null };

function syncLinedLace() {
  if (linedLace.upper) linedLace.upper.visible = LOOK.upperWear === 'champagne';
}

function linedLaceMaterial(embroidery, upper) {
  const material = new THREE.ShaderMaterial({
    vertexShader: vertexShader.replace('varying vec2 vUv;', 'varying vec3 textileRest;varying vec2 vUv;')
      .replace('vLocal=position;', 'textileRest=position;vLocal=position;'),
    uniforms: { inspectionLight, edgeTexture:{value:edgeTexture}, embroidery:{value:embroidery} },
    side:THREE.DoubleSide, depthWrite:true, transparent:false,
    fragmentShader:common+`varying vec3 textileRest;uniform sampler2D embroidery;
    void main(){
      vec3 N=normalize(vNormal);if(!gl_FrontFacing)N=-N;
      float angle=atan(textileRest.x,textileRest.z+.04);
      vec2 chart=vec2(angle*.92,textileRest.y*1.65);
      float thread=texture2D(embroidery,chart).r;
      float weave=sin(chart.x*1100.)*sin(chart.y*1100.)*.008/max(1.,fwidth(chart.x)*1100.);
      vec3 dye=mix(vec3(.77,.71,.65),vec3(.97,.93,.87),thread*.85)+weave;
      vec3 dp1=dFdx(vPoint),dp2=dFdy(vPoint);
      vec3 r1=cross(dp2,N),r2=cross(N,dp1);
      float det=dot(dp1,r1);
      N=normalize(abs(det)*N-sign(det)*.0014*(dFdx(thread)*r1+dFdy(thread)*r2));
      vec3 C=dye*(.66+.34*max(dot(N,keyLight()),0.));
      C+=.018*pow(max(dot(N,normalize(keyLight()+sightLine())),0.),22.);
      gl_FragColor=vec4(C,1.);
    }`
  });
  injectShape(material);
  if (upper) material.vertexShader=material.vertexShader
    .replace('vec3 q=p;','float chest=sBell(p.y,5.38,.42)*(1.-smoothstep(.60,.85,abs(p.x)))*smoothstep(.02,.25,p.z);vec3 q=p;')
    .replace('q.y=p.y*max(.35,sHeight);','q.y=(p.y-(sSag-.35)*.10*chest)*max(.35,sHeight);')
    .replace('q.z=p.z+(p.z-zc)*s+(p.z-lz)*ls;','q.z=p.z+(p.z-zc)*s+(p.z-lz)*ls+(sBust-1.)*.25*chest;');
  return material;
}

// Add an inner face and sewn edge walls. Matching positions identify UV seam duplicates.
function lineLacePanel(g, thickness=.008) {
  // Pose attributes are derived from the old topology; the lining doubles its vertices.
  for(const name of Object.keys(g.attributes))if(name.startsWith('pose'))g.deleteAttribute(name);
  g.userData={...g.userData};
  const p=g.attributes.position,n=g.attributes.normal,uv=g.attributes.uv,count=p.count;
  const positions=Array.from(p.array),normals=Array.from(n.array),uvs=Array.from(uv.array);
  const source=g.index?Array.from(g.index.array):Array.from({length:count},(_,i)=>i),indices=source.slice(),edges=new Map();
  const keys=Array.from({length:count},(_,i)=>[p.getX(i),p.getY(i),p.getZ(i)].map(v=>Math.round(v*1e6)).join(','));
  for(let i=0;i<count;i++){
    positions.push(p.getX(i)-n.getX(i)*thickness,p.getY(i)-n.getY(i)*thickness,p.getZ(i)-n.getZ(i)*thickness);
    normals.push(-n.getX(i),-n.getY(i),-n.getZ(i));uvs.push(uv.getX(i),uv.getY(i));
  }
  for(let i=0;i<source.length;i+=3){
    const [a,b,c]=source.slice(i,i+3);indices.push(c+count,b+count,a+count);
    for(const [u,v] of [[a,b],[b,c],[c,a]]){
      if(keys[u]===keys[v])continue;
      const key=[keys[u],keys[v]].sort().join('|');
      if(edges.has(key))edges.get(key).count++;else edges.set(key,{a:u,b:v,count:1});
    }
  }
  const boundary=[...edges.values()].filter(e=>e.count===1);
  for(const {a,b} of boundary)indices.push(a,a+count,b,b,a+count,b+count);
  g.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));
  g.setAttribute('normal',new THREE.Float32BufferAttribute(normals,3));
  g.setAttribute('uv',new THREE.Float32BufferAttribute(uvs,2));g.setIndex(indices);
  g.computeBoundingSphere();g.userData.outerCount=count;g.userData.thickness=thickness;g.userData.edgeCount=boundary.length;
  g.userData.mellaRest=g.attributes.position.array.slice();
  return boundary;
}

async function prepareLinedLace(){
  if(linedLace.lowerShell)return;
  prepareUpperStraps();
  const tile=document.createElement('canvas');tile.width=tile.height=512;
  const ctx=tile.getContext('2d');ctx.fillStyle='#181818';ctx.fillRect(0,0,512,512);
  ctx.strokeStyle='#454545';ctx.lineWidth=1;
  for(let k=-512;k<1024;k+=12){ctx.beginPath();ctx.moveTo(k,0);ctx.lineTo(k+512,512);ctx.stroke();ctx.beginPath();ctx.moveTo(k,0);ctx.lineTo(k-512,512);ctx.stroke();}
  ctx.strokeStyle='#e8e8e8';ctx.lineWidth=3;
  for(let y=-80;y<600;y+=128)for(let x=-80;x<600;x+=128){
    const cx=x+(Math.round(y/128)%2)*64,cy=y;
    for(let r=0;r<3;r++){
      ctx.beginPath();
      for(let a=0;a<=120;a++){
        const t=a/120*TAU,rad=10+r*9+(3+r)*Math.cos(5*t+r);
        const px=cx+Math.cos(t)*rad,py=cy+Math.sin(t)*rad;
        if(a)ctx.lineTo(px,py);else ctx.moveTo(px,py);
      }ctx.closePath();ctx.stroke();
    }
    ctx.beginPath();ctx.moveTo(cx,cy+30);ctx.bezierCurveTo(cx+35,cy+52,cx-20,cy+62,cx+18,cy+98);ctx.stroke();
    for(const sign of [-1,1]){ctx.beginPath();ctx.ellipse(cx+sign*19,cy+58,8,19,sign*.7,0,TAU);ctx.stroke();}
  }
  const texture=new THREE.CanvasTexture(tile);texture.wrapS=texture.wrapT=THREE.RepeatWrapping;
  texture.anisotropy=Math.min(8,renderer.capabilities.getMaxAnisotropy());
  const upperMaterial=linedLaceMaterial(texture,true),lowerMaterial=linedLaceMaterial(texture,false);
  // Smooth matching binding distinguishes seams and wire channels from lace panels.
  const bindingMaterial=upperMaterial.clone();Object.assign(bindingMaterial.uniforms,upperMaterial.uniforms);
  bindingMaterial.fragmentShader=bindingMaterial.fragmentShader.replace('float thread=texture2D(embroidery,chart).r;','float thread=.35;');
  const upper=new THREE.Group();upper.name='lined-lace-upper';upper.visible=false;body.add(upper);linedLace.upper=upper;
  const skin=mellaGarmentSurface(4.65,6.25,.92),normal=new THREE.Vector3();
  const front=(x,y,offset=.020)=>{
    const hit=skin.raycast(new THREE.Vector3(x,y,2),new THREE.Vector3(0,0,-1));
    if(!hit)throw new Error('Lined cup surface sample missed');
    return skin.surface(hit,offset,normal);
  };
  const add=(name,g,material=upperMaterial,parent=upper)=>{
    const mesh=new THREE.Mesh(g,material);mesh.name=name;parent.add(mesh);return mesh;
  };
  const piping=(name,points,radius=.005,parent=upper,material=bindingMaterial)=>
    add(name,new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points),points.length*2,radius,6,false),material,parent);
  for(const side of [-1,1]){
    await yieldModel();
    const rings=22,segments=96,positions=[],uvs=[],indices=[];
    const cupPoint=(a,r)=>{
      const top=Math.max(0,Math.sin(a)),edgeWave=.010*Math.sin(a*20)*top*Math.pow(r,8);
      const x=side*(.345+.302*Math.cos(a)*r*(1-.38*Math.max(0,-Math.sin(a))));
      const y=5.20+.30*Math.sin(a)*r+top*r*(.13*Math.cos(a)+.005)+edgeWave;
      return front(x,y,.020+.012*(1-r*r));
    };
    positions.push(...cupPoint(0,0).toArray());uvs.push(.5,.5);
    for(let r=1;r<=rings;r++)for(let i=0;i<segments;i++){
      const a=i/segments*TAU;positions.push(...cupPoint(a,r/rings).toArray());uvs.push(.5+Math.cos(a)*r/rings*.5,.5+Math.sin(a)*r/rings*.5);
    }
    for(let i=0;i<segments;i++)indices.push(0,1+i,1+(i+1)%segments);
    for(let r=1;r<rings;r++)for(let i=0;i<segments;i++){
      const a=1+(r-1)*segments+i,b=1+(r-1)*segments+(i+1)%segments,c=a+segments,d=b+segments;
      indices.push(a,c,b,b,c,d);
    }
    if(side===1)for(let i=0;i<indices.length;i+=3)[indices[i+1],indices[i+2]]=[indices[i+2],indices[i+1]];
    const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));g.setAttribute('uv',new THREE.Float32BufferAttribute(uvs,2));g.setIndex(indices);g.computeVertexNormals();
    // Orient outward before the lining is extruded inward.
    if(g.attributes.normal.getZ(0)<0){for(let i=0;i<indices.length;i+=3)[indices[i+1],indices[i+2]]=[indices[i+2],indices[i+1]];g.setIndex(indices);g.computeVertexNormals();}
    lineLacePanel(g);add('lined-cup-'+side,g);
    piping('underwire-'+side,Array.from({length:65},(_,i)=>cupPoint(Math.PI+i/64*Math.PI,1)),.008);
    piping('scalloped-cup-edge-'+side,Array.from({length:97},(_,i)=>cupPoint(i/96*Math.PI,1)),.0035);
    // A vertical dart meets the diagonal upper panel seam: a three-piece cup.
    piping('cup-seam-'+side,Array.from({length:33},(_,i)=>front(side*(.345+.018*Math.sin(i/32*Math.PI)),4.905+i/32*.29,.036)),.0022);
    piping('cup-seam-diagonal-'+side,Array.from({length:49},(_,i)=>{
      const t=i/48,x=.065+.555*t,y=5.19+.13*t+.025*Math.sin(t*Math.PI);
      return front(side*x,y,.036);
    }),.0022);
  }
  // Continuous underband, including the center bridge and back fastening area.
  await yieldModel();
  const torso=mellaGarmentSurface(4.65,5.55,CHARACTER.id==='mella'?.70:1.05);
  const band=grid(192,20,(u,v)=>{
    const a=u*TAU,top=5.025+.30*smooth(.30,.65,Math.abs(Math.sin(a)));
    const y=4.875+v*(top-4.875),dir=new THREE.Vector3(Math.sin(a),0,Math.cos(a));
    // Back rays exit the torso before reaching the arms; front rays bridge the underbust fold.
    const center=new THREE.Vector3(0,y,0);
    const hit=dir.z<0?torso.raycast(center,dir):torso.raycast(center.addScaledVector(dir,2),dir.negate(),true);
    if(!hit)throw new Error('Lined band surface sample missed');
    return torso.surface(hit,.014,normal);
  });
  band.computeVertexNormals();lineLacePanel(band);add('lined-underband',band);
  const strap=upperFabric.straps.geometry.clone(),sp=strap.attributes.position;
  // The fitted narrow ribbons already follow the shoulders; attach their front ends to the new cup edge.
  const ends=[Infinity,Infinity,Infinity,Infinity],group=i=>(sp.getX(i)<0?0:2)+(sp.getZ(i)>.02?0:1);
  for(let i=0;i<sp.count;i++)ends[group(i)]=Math.min(ends[group(i)],sp.getY(i));
  for(let i=0;i<sp.count;i++){
    const x=sp.getX(i),isFront=sp.getZ(i)>.02,end=ends[group(i)],w=1-smooth(end,5.9,sp.getY(i));
    if(!w)continue;
    const cosine=clamp((Math.abs(x)-.345)/.302,-1,1),sine=Math.sqrt(Math.max(0,1-cosine*cosine));
    const target=isFront?5.20+sine*(.305+.13*cosine)+.010*Math.sin(Math.acos(cosine)*20)*sine-.015:5.005;
    const y=sp.getY(i)+(target-end)*w,sign=isFront?1:-1;
    const hit=skin.raycast(new THREE.Vector3(x,y,sign*2),new THREE.Vector3(0,0,-sign));
    if(!hit)throw new Error('Lined strap surface sample missed');
    const p=skin.surface(hit,.020,normal);sp.setXYZ(i,p.x,p.y,p.z);
  }
  strap.computeVertexNormals();lineLacePanel(strap,.005);add('lined-shoulder-straps',strap);
  const briefs=createMellaBriefs(REAL_PARTS.garmentSurface,'champagne');
  await yieldModel();
  const edges=lineLacePanel(briefs,.005);linedLace.lowerShell=briefs;
  const lower=new THREE.Mesh(briefs,lowerMaterial);lower.name='lined-lowrise-briefs';body.add(lower);
  // Continuous piping around the actual waist/leg-cut boundaries, packed into one mesh.
  const trimPositions=[],trimNormals=[],trimUvs=[];
  const p=briefs.attributes.position;
  for(const {a,b} of edges){
    const pa=new THREE.Vector3().fromBufferAttribute(p,a),pb=new THREE.Vector3().fromBufferAttribute(p,b);
    const delta=pb.clone().sub(pa);if(delta.lengthSq()<1e-10)continue;
    const tube=new THREE.TubeGeometry(new THREE.LineCurve3(pa,pb),1,.003,5,false).toNonIndexed();
    trimPositions.push(...tube.attributes.position.array);trimNormals.push(...tube.attributes.normal.array);trimUvs.push(...tube.attributes.uv.array);tube.dispose();
  }
  const trim=new THREE.BufferGeometry();trim.setAttribute('position',new THREE.Float32BufferAttribute(trimPositions,3));trim.setAttribute('normal',new THREE.Float32BufferAttribute(trimNormals,3));trim.setAttribute('uv',new THREE.Float32BufferAttribute(trimUvs,2));
  add('continuous-brief-binding',trim,lowerMaterial,lower);
  lowerWear.set('champagne',lower);
  createLowerStocking(briefs,'champagne');
  REAL_PARTS.lowerWearMeshes=[...lowerWear.values()];
  document.getElementById('applyLaceSet').disabled=false;
  syncLinedLace();syncLowerWear();
}
window.addEventListener('woman-ready',()=>{document.getElementById('applyLaceSet').disabled=false;},{once:true});

document.getElementById('applyLaceSet').addEventListener('click',()=>{
  releaseUpperWear(true);releaseHipInteraction(true);hipInteraction.enabled=false;hipToggle.checked=false;
  if(['full-lace','bunny','source'].includes(STYLING.outfit)){STYLING.outfit='portrait';applyOutfit();document.getElementById('outfitStyle').value='portrait';}
  LOOK.upperWear='champagne';LOOK.panty='champagne';LOOK.bra=false;
  applyLook();if(!POSE.id&&!POSE.busy)applyView('full');
});
