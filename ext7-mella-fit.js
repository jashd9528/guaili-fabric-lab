'use strict';
const mellaCenterWidth=y=>.14*smooth(3.08,3.24,y)*(1-smooth(3.56,3.74,y));
const mellaSeamKey=p=>Math.round(p.x*1e6)+','+Math.round(p.y*1e6)+','+Math.round(p.z*1e6);
function rebuildMellaTights({triangles,p,n,clear}) {
  for(const leg of legs){
    const g=leg.cloth.geometry,stride=leg.U+1,row=Math.floor(2.72/torsoHeight*leg.V),cut=2.82;
    const oldCount=g.attributes.position.count,positions=Array.from(leg.rest),uvs=Array.from(g.attributes.uv.array);
    const surfaceVertices=new Array(oldCount*3).fill(-1),surfaceBary=new Array(oldCount*3).fill(0);
    const indices=[],limit=(row+1)*stride;
    for(let i=0;i<g.index.count;i+=3){
      const a=g.index.getX(i),b=g.index.getX(i+1),c=g.index.getX(i+2);
      if(a<limit&&b<limit&&c<limit)indices.push(a,b,c);
    }
    const edge=[],center=REAL_PARTS.legCenter(cut,leg.side);
    const main={positions,uvs,indices,surfaceVertices,surfaceBary,shared:new Map()};
    // Keep the original leg's vertex/face order for cloth snapshots and wet fields.
    const inset=CHARACTER.sourceModel?null:{positions:[],uvs:[],indices:[],surfaceVertices:[],surfaceBary:[],shared:new Map()};
    function append({positions,uvs,surfaceVertices,surfaceBary,shared},v,t){
      const key=mellaSeamKey(v.p);
      if(shared.has(key))return shared.get(key);
      const q=clear(v.p.clone().addScaledVector(v.n,.024)),id=positions.length/3;
      positions.push(q.x,q.y,q.z);
      surfaceVertices.push(...t.ids);surfaceBary.push(...t.triangle.getBarycoord(v.p,new THREE.Vector3()).toArray());
      const a=Math.atan2(q.x-center.x,q.z-center.z);
      uvs.push(a/TAU+.5,clamp(q.y/torsoHeight,0,1));
      shared.set(key,id);
      if(Math.abs(v.p.y-cut)<1e-5)edge.push({id,a});
      return id;
    }
    function clip(poly,distance){
      const next=[];
      for(let i=0;i<poly.length;i++){
        const a=poly[i],b=poly[(i+1)%poly.length],da=distance(a.p),db=distance(b.p);
        if(da>=0)next.push(a);
        if((da>=0)!==(db>=0)){
          const f=da/(da-db);next.push({p:a.p.clone().lerp(b.p,f),n:a.n.clone().lerp(b.n,f).normalize()});
        }
      }
      return next;
    }
    function emit(part,poly,t){
      for(let i=1;i<poly.length-1;i++){
        const a=append(part,poly[0],t),b=append(part,poly[i],t),c=append(part,poly[i+1],t);
        if(part===main||a!==b&&b!==c&&a!==c)part.indices.push(a,b,c);
      }
    }
    const side=v=>v.x*leg.side,seam=v=>side(v)-mellaCenterWidth(v.y);
    for(const t of triangles){
      if(t.box.max.y<cut||t.box.min.y>tightsTop||(leg.side<0?t.box.min.x>0:t.box.max.x<0))continue;
      const face=t.ids.map(j=>({p:new THREE.Vector3().fromBufferAttribute(p,j),n:new THREE.Vector3().fromBufferAttribute(n,j)}));
      const poly=clip(clip(face,v=>v.y-cut),v=>tightsTop-v.y);
      emit(main,clip(poly,inset?seam:side),t);
      // The sewn panel follows the lower garment. Back it with the complementary
      // skin-bound strip so that moving the thighs apart cannot expose a gap.
      if(inset&&poly.some(v=>mellaCenterWidth(v.p.y)>0)&&poly.some(v=>seam(v.p)<0)&&poly.some(v=>side(v.p)>0)){
        emit(inset,clip(clip(poly,v=>-seam(v)),side),t);
      }
    }
    // Join the existing simulated leg ring to the body's clipped upper shell.
    const lower=Array.from({length:leg.U},(_,i)=>{const id=row*stride+i;return {id,a:Math.atan2(positions[id*3]-center.x,positions[id*3+2]-center.z)};});
    lower.sort((a,b)=>a.a-b.a);edge.sort((a,b)=>a.a-b.a);
    lower.push({...lower[0],a:lower[0].a+TAU});edge.push({...edge[0],a:edge[0].a+TAU});
    let i=0,j=0;
    while(i<lower.length-1||j<edge.length-1){
      let ids;
      if(j===edge.length-1||(i<lower.length-1&&lower[i+1].a<edge[j+1].a)){ids=[lower[i].id,lower[i+1].id,edge[j].id];i++;}
      else {ids=[lower[i].id,edge[j+1].id,edge[j].id];j++;}
      const v=ids.map(id=>new THREE.Vector3().fromArray(positions,id*3)),face=THREE.Triangle.getNormal(...v,new THREE.Vector3());
      if(face.dot(new THREE.Vector3(v[0].x-center.x,0,v[0].z-center.z))<0)ids.reverse();
      indices.push(...ids);
    }
    function finish(g,{positions,uvs,indices,surfaceVertices,surfaceBary},start){
      const count=positions.length/3,wale=new Float32Array(count*3),weave=new Float32Array(count*3);
      if(start){wale.set(g.attributes.restWale.array);weave.set(g.attributes.riseWeave.array);}
      for(let k=start;k<count;k++){
        const x=positions[k*3],y=positions[k*3+1],z=positions[k*3+2];
        wale[k*3+1]=1;
        weave[k*3]=.5+.43*x;weave[k*3+1]=.84+.13*Math.atan2(z+.055,3.65-y);
        weave[k*3+2]=smooth(2.96,3.15,y)*(1-smooth(.13,.31,Math.abs(x)));
      }
      g.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));
      g.setAttribute('uv',new THREE.Float32BufferAttribute(uvs,2));
      g.setAttribute('normal',new THREE.BufferAttribute(new Float32Array(count*3),3));
      g.setAttribute('restWale',new THREE.BufferAttribute(wale,3));
      g.setAttribute('stretch',new THREE.BufferAttribute(new Float32Array(count),1));
      g.setAttribute('riseWeave',new THREE.BufferAttribute(weave,3));
      g.setIndex(indices);g.computeVertexNormals();g.computeBoundingSphere();
      g.userData.surfaceBinding={vertices:surfaceVertices,bary:surfaceBary};
    }
    finish(g,main,oldCount);
    if(inset){
      const panel=new THREE.Mesh(new THREE.BufferGeometry(),leg.cloth.material);
      finish(panel.geometry,inset,0);
      panel.name=leg.side<0?'stocking-inset-left':'stocking-inset-right';panel.renderOrder=leg.cloth.renderOrder;
      panel.userData.leg=leg;leg.inset=panel;leg.cloth.add(panel);
    }
    for(const key of ['rest','baseCloth','calmRest'])leg[key]=g.attributes.position.array.slice();
  }
  // Rebuild the original rise solver's adjacency for the replacement triangles.
  riseStitches.length=0;joinedStitches.length=0;
  const byPosition=new Map();
  for(const leg of legs){
    const g=leg.cloth.geometry,p=g.attributes.position,ids=g.index.array;
    leg.riseIds=new Int32Array(p.count).fill(-1);
    for(let f=0;f<ids.length;f+=3){
      const stitches=[];
      for(let j=f;j<f+3;j++){
        const index=ids[j];
        if(p.getY(index)<2){stitches.push(-1);continue;}
        let id=leg.riseIds[index];
        if(id<0){
          const key=Math.round(p.getX(index)*1e5)+','+Math.round(p.getY(index)*1e5)+','+Math.round(p.getZ(index)*1e5);
          id=byPosition.get(key);
          if(id===undefined){id=riseStitches.length;byPosition.set(key,id);riseStitches.push({copies:[],adjacent:new Set(),faces:[]});}
          riseStitches[id].copies.push({leg,index});leg.riseIds[index]=id;
        }
        riseStitches[id].faces.push({geometry:g,face:f});stitches.push(id);
      }
      for(const [a,b] of [[0,1],[1,2],[2,0]])if(stitches[a]>=0&&stitches[b]>=0&&stitches[a]!==stitches[b]){
        riseStitches[stitches[a]].adjacent.add(stitches[b]);riseStitches[stitches[b]].adjacent.add(stitches[a]);
      }
    }
  }
  joinedStitches.push(...riseStitches.filter(s=>s.copies.length>1));joinKnitNormals(joinedStitches);
}
function mellaGarmentSurface(minY=2.3,maxY=4.5,maxX=.88,connectedOnly=true,source=REAL_PARTS.upper.geometry,faceOffsets) {
  const p=source.attributes.position,n=source.attributes.normal;
  const pointsById=[],count=faceOffsets?faceOffsets.length:source.index.count/3;
  const outside=id=>p.getY(id)<minY||p.getY(id)>maxY||Math.abs(p.getX(id))>maxX;
  let triangles=[];
  for(let face=0;face<count;face++){
    const i=faceOffsets?faceOffsets[face]:face*3,ids=[source.index.getX(i),source.index.getX(i+1),source.index.getX(i+2)];
    if(ids.some(outside))continue;
    const points=ids.map(id=>pointsById[id]??=new THREE.Vector3().fromBufferAttribute(p,id));
    const triangle=new THREE.Triangle(...points),box=new THREE.Box3().setFromPoints(points);
    if(triangle.getArea()<1e-10)continue;
    triangles.push({triangle,box,center:box.getCenter(new THREE.Vector3()),ids});
  }
  // Arms share the same height range; retain the main connected garment surface.
  if(connectedOnly){
  const vertices=new Map(),facesById=[];
  triangles.forEach((t,i)=>{
    for(const id of t.ids){
      if(!facesById[id]){
        const v=pointsById[id],key=Math.round(v.x*1e5)+','+Math.round(v.y*1e5)+','+Math.round(v.z*1e5);
        if(!vertices.has(key))vertices.set(key,[]);
        facesById[id]=vertices.get(key);
      }
      facesById[id].push(i);
    }
  });
  const seen=new Uint8Array(triangles.length);let pelvis=[];
  for(let i=0;i<triangles.length;i++){
    if(seen[i])continue;
    const connected=[i];seen[i]=1;
    for(let j=0;j<connected.length;j++){
      for(const id of triangles[connected[j]].ids)for(const k of facesById[id])if(!seen[k]){seen[k]=1;connected.push(k);}
    }
    if(connected.length>pelvis.length)pelvis=connected;
  }
  triangles=pelvis.map(i=>triangles[i]);
  }
  const byCenter={x:(a,b)=>a.center.x-b.center.x,y:(a,b)=>a.center.y-b.center.y,z:(a,b)=>a.center.z-b.center.z};
  function branch(items,sortedAxis){
    const box=new THREE.Box3();for(const t of items)box.union(t.box);
    if(items.length<=12)return {box,items};
    const size=box.getSize(new THREE.Vector3()),axis=size.x>size.y?(size.x>size.z?'x':'z'):(size.y>size.z?'y':'z');
    if(axis!==sortedAxis)items.sort(byCenter[axis]);
    const middle=Math.floor(items.length/2);
    return {box,left:branch(items.slice(0,middle),axis),right:branch(items.slice(middle),axis)};
  }
  const tree=branch(triangles.slice()),candidate=new THREE.Vector3(),nearest=new THREE.Vector3(),normal=new THREE.Vector3();
  const bary=new THREE.Vector3(),vertexNormal=new THREE.Vector3(),uv=new THREE.Vector2();
  function surface(point,clearance,smoothNormal,textureUV,binding){
    let distance=Infinity,closest;
    function visit(node,lowerBound){
      if(lowerBound**2>distance)return;
      if(node.items){
        for(const t of node.items){
          t.triangle.closestPointToPoint(point,candidate);
          const d=candidate.distanceToSquared(point);
          if(d<distance){distance=d;nearest.copy(candidate);closest=t;}
        }
      }else{
        const a=node.left.box.distanceToPoint(point),b=node.right.box.distanceToPoint(point);
        if(a<b){visit(node.left,a);visit(node.right,b);}else{visit(node.right,b);visit(node.left,a);}
      }
    }
    visit(tree,0);
    if(!smoothNormal)closest.triangle.getNormal(normal);
    if(smoothNormal||textureUV||binding){
      closest.triangle.getBarycoord(nearest,bary);
      if(binding){binding.vertices.push(...closest.ids);binding.bary.push(bary.x,bary.y,bary.z);}
      if(smoothNormal){
        smoothNormal.set(0,0,0);
        for(let i=0;i<3;i++)smoothNormal.addScaledVector(vertexNormal.fromBufferAttribute(n,closest.ids[i]),bary.getComponent(i));
        normal.copy(smoothNormal.normalize());
      }
      if(textureUV){
        textureUV.set(0,0);
        for(let i=0;i<3;i++)textureUV.addScaledVector(uv.fromBufferAttribute(source.attributes.uv,closest.ids[i]),bary.getComponent(i));
      }
    }
    return nearest.clone().addScaledVector(normal,clearance);
  }
  function clear(point){
    const q=surface(point,0);
    return candidate.subVectors(point,q).dot(normal)<.001?q.addScaledVector(normal,.001):point;
  }
  function raycast(origin,direction,backfaceCulling=false){
    const ray=new THREE.Ray(origin,direction),hit=new THREE.Vector3();let closest=null,distance=Infinity;
    function visit(node){
      if(!ray.intersectsBox(node.box))return;
      if(node.items){
        for(const {triangle:t} of node.items)if(ray.intersectTriangle(t.a,t.b,t.c,backfaceCulling,hit)){
          const d=hit.distanceToSquared(origin);if(d<distance){distance=d;closest=hit.clone();}
        }
      }else{visit(node.left);visit(node.right);}
    }
    visit(tree);return closest;
  }
  return {surface,clear,raycast,triangles,p,n};
}

function fitMellaUpperGarment(bodiceTriangles) {
  REAL_PARTS.bodiceTriangles=bodiceTriangles;
  const skin=mellaGarmentSurface(3.7,6.25,.92,true,REAL_PARTS.upper.geometry,bodiceTriangles),{surface,raycast}=skin;
  const bodice=REAL_PARTS.parts.get('bodice').geometry;
  const point=new THREE.Vector3(),normal=new THREE.Vector3();
  if(CHARACTER.sourceModel){
    // A projected template can fold across a differently shaped chest. Use the
    // actual skin triangles, retaining the garment UV field and exact bindings.
    const pattern=mellaGarmentSurface(3.7,6.25,.92,false,bodice),uv=new THREE.Vector2();
    const ids=new Map(),positions=[],normals=[],uvs=[],indices=[],vertices=[],bary=[];
    for(const triangle of skin.triangles)for(const id of triangle.ids){
      if(!ids.has(id)){
        ids.set(id,positions.length/3);
        point.fromBufferAttribute(skin.p,id);normal.fromBufferAttribute(skin.n,id);
        pattern.surface(point,0,null,uv);
        positions.push(...point.addScaledVector(normal,.018).toArray());normals.push(...normal.toArray());uvs.push(uv.x,uv.y);
        vertices.push(id,id,id);bary.push(1,0,0);
      }
      indices.push(ids.get(id));
    }
    bodice.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));
    bodice.setAttribute('normal',new THREE.Float32BufferAttribute(normals,3));
    bodice.setAttribute('uv',new THREE.Float32BufferAttribute(uvs,2));bodice.setIndex(indices);
    bodice.userData.surfaceBinding={vertices,bary};
  }else{
    // Mella already has its own cut pattern. Preserve its edges and UVs while
    // recording the actual surface anchors used by the pose worker.
    const p=bodice.attributes.position,n=bodice.attributes.normal,binding={vertices:[],bary:[]};
    for(let i=0;i<p.count;i++){
      const q=surface(point.fromBufferAttribute(p,i),.008,normal,null,binding);
      p.setXYZ(i,q.x,q.y,q.z);n.setXYZ(i,normal.x,normal.y,normal.z);
    }
    p.needsUpdate=n.needsUpdate=true;bodice.userData.surfaceBinding=binding;
  }
  bodice.computeBoundingBox();bodice.computeBoundingSphere();
  const positions=[],normals=[],uvs=[],indices=[],rows=96;
  for(const side of [-1,1]){
    const start=positions.length/3;
    for(let row=0;row<=rows;row++){
      const t=row/rows,theta=-.11+(Math.PI+.25)*t;
      const direction=new THREE.Vector3(0,Math.sin(theta),Math.cos(theta));
      for(const edge of [-1,1]){
        const center=new THREE.Vector3(side*.43+edge*.018,5.56,0);
        const hit=raycast(center.clone().addScaledVector(direction,2),direction.clone().negate());
        if(!hit)throw new Error('肩带贴合采样未命中身体');
        const q=surface(hit,.010,normal);
        positions.push(q.x,q.y,q.z);normals.push(normal.x,normal.y,normal.z);uvs.push((edge+1)/2,t);
      }
      if(row){const k=start+row*2;indices.push(k-2,k,k-1,k-1,k,k+1);}
    }
  }
  const geometry=new THREE.BufferGeometry();
  geometry.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));
  geometry.setAttribute('normal',new THREE.Float32BufferAttribute(normals,3));
  geometry.setAttribute('uv',new THREE.Float32BufferAttribute(uvs,2));
  geometry.setIndex(indices);geometry.computeBoundingBox();geometry.computeBoundingSphere();
  const straps=REAL_PARTS.parts.get('straps');straps.geometry.dispose();straps.geometry=geometry;
  // Keep the textile straps distinct from the shared metallic accessories.
  straps.material=straps.material.clone();
  Object.assign(straps.material.uniforms,shapeUniforms,portraitUniforms);
  straps.material.fragmentShader=common+`void main(){vec3 N=normalize(vNormal);if(!gl_FrontFacing)N=-N;
    gl_FragColor=vec4(vec3(.60,.59,.63)*(.72+.28*max(dot(N,keyLight()),0.)),1.);}`;
  straps.material.needsUpdate=true;
}

function fitMellaUnderwear({surface,clear,raycast,triangles,p,n}) {
  const fitted=new Set(),sample=new THREE.Vector3();
  for(const group of [garterGroup,pantyPieces.open,pantyPieces.thong])for(const mesh of group.children){
    const g=mesh.geometry;if(fitted.has(g))continue;fitted.add(g);
    const position=g.attributes.position;
    if(g.type==='BoxGeometry'){
      g.computeBoundingBox();const center=g.boundingBox.getCenter(new THREE.Vector3());
      const shift=surface(center,.018).sub(center);g.translate(shift.x,shift.y,shift.z);
    }else for(let i=0;i<position.count;i++){
      const q=surface(sample.fromBufferAttribute(position,i),group===garterGroup?.018:.008);
      position.setXYZ(i,q.x,q.y,q.z);
    }
    position.needsUpdate=true;g.computeVertexNormals();g.computeBoundingBox();g.computeBoundingSphere();
    if(group===garterGroup)g.userData.mellaRest=position.array.slice();
  }
  // Cut the basic briefs from the current body surface, including its underside.
  modalBriefs.geometry.dispose();modalBriefs.geometry=createMellaBriefs({clear,raycast,triangles,p,n});
}

function mellaBriefBoundary(v,style,top) {
  const x=Math.abs(v.x),front=smooth(-.10,.18,v.z);
  const scallop=style==='champagne'?.010*Math.cos(Math.atan2(v.x,v.z+.04)*40):0;
  const waist=(style==='highwaist'?4.18:style==='champagne'?3.80:3.92)-.10*(1-smooth(.15,.65,x))*front+scallop;
  let leg=THREE.MathUtils.lerp(3.22+.55*Math.pow(Math.min(1,x/.8),1.7),3.30+.47*Math.pow(Math.min(1,x/.78),.8),front);
  if(style==='bikini')leg=THREE.MathUtils.lerp(3.24+.62*Math.pow(Math.min(1,x/.8),.70),3.30+.55*Math.pow(Math.min(1,x/.8),.7),front);
  if(style==='shorts')leg=2.98+.13*(1-smooth(.06,.40,x));
  else if(style!=='original')leg-=.14*(1-smooth(.04,.22,x));
  if(style==='champagne')leg-=.19*smooth(.25,.60,x);
  return top?waist-v.y:v.y-leg+scallop;
}

function createSewnBriefs(skin,style='original') {
  const {clear,raycast,triangles,p,n}=skin,cut=.20,positions=[],normals=[],uvs=[],surfaceVertices=[],surfaceBary=[],center=[];
  const panelTop=style==='champagne'?3.9:style==='highwaist'?4.3:4.05;
  const clip=(polygon,distance)=>{
    const result=[];
    for(let i=0;i<polygon.length;i++){
      const a=polygon[i],b=polygon[(i+1)%polygon.length],da=distance(a.p),db=distance(b.p);
      if(da>=0)result.push(a);
      if((da>=0)!==(db>=0)){
        const t=da/(da-db);result.push({p:a.p.clone().lerp(b.p,t),n:a.n.clone().lerp(b.n,t).normalize()});
      }
    }
    return result;
  };
  const fitted=v=>{
    const q=clear(v.p.clone().addScaledVector(v.n,.009));
    if(Math.abs(v.p.x)<cut&&v.p.y>3.65&&v.p.z<-.1){
      const left=raycast(new THREE.Vector3(-cut,v.p.y,-2),new THREE.Vector3(0,0,1)),right=raycast(new THREE.Vector3(cut,v.p.y,-2),new THREE.Vector3(0,0,1));
      q.x=v.p.x;q.z=Math.min(q.z,THREE.MathUtils.lerp(left.z,right.z,(v.p.x/cut+1)*.5)-.012);
    }
    return q;
  };
  const append=(q,normal,ids,bary)=>{
    positions.push(q.x,q.y,q.z);normals.push(normal.x,normal.y,normal.z);
    uvs.push(Math.atan2(q.x,q.z+.04)/TAU+.5,Math.max(0,Math.min(mellaBriefBoundary(q,style,true),mellaBriefBoundary(q,style,false))));
    surfaceVertices.push(...ids);surfaceBary.push(...bary);
  };
  // Retain the original waist and leg cuts. Only the narrow center panel is re-sewn.
  for(const triangle of triangles){
    let polygon=triangle.ids.map(i=>({p:new THREE.Vector3().fromBufferAttribute(p,i),n:new THREE.Vector3().fromBufferAttribute(n,i)}));
    for(const top of [true,false])polygon=clip(polygon,v=>mellaBriefBoundary(v,style,top));
    const outside=clip(polygon,v=>Math.abs(v.x)-cut),inside=clip(polygon,v=>cut-Math.abs(v.x));
    for(let i=1;i<outside.length-1;i++)for(const v of [outside[0],outside[i],outside[i+1]])append(fitted(v),v.n,triangle.ids,triangle.triangle.getBarycoord(v.p,new THREE.Vector3()).toArray());
    for(let i=1;i<inside.length-1;i++)center.push(inside[0],inside[i],inside[i+1]);
  }
  const shellCount=positions.length/3,edges=new Map(),vertices=new Map();
  for(let i=0;i<center.length;i+=3)for(const [a,b] of [[i,i+1],[i+1,i+2],[i+2,i]]){
    const ka=mellaSeamKey(center[a].p),kb=mellaSeamKey(center[b].p);if(ka===kb)continue;
    vertices.set(ka,center[a]);vertices.set(kb,center[b]);
    const id=[ka,kb].sort().join('|');
    if(edges.has(id))edges.get(id).count++;else edges.set(id,{a:ka,b:kb,count:1});
  }
  const boundary=[...edges.values()].filter(e=>e.count===1),adjacent=new Map();
  for(const {a,b} of boundary)for(const [u,v] of [[a,b],[b,a]]){
    if(!adjacent.has(u))adjacent.set(u,[]);adjacent.get(u).push(v);
  }
  const order=[];let current=boundary[0].a,previous=null;
  do{
    order.push(current);const next=adjacent.get(current).find(v=>v!==previous);previous=current;current=next;
  }while(current!==order[0]);
  const points=order.map(id=>fitted(vertices.get(id))),fixed=points.length;
  const chart=points.map(q=>new THREE.Vector2(q.x,Math.atan2(q.z-.02,panelTop-q.y)));
  const radii=points.map(q=>Math.hypot(panelTop-q.y,q.z-.02));
  let faces=THREE.ShapeUtils.triangulateShape(chart,[]).map(face=>{
    const [a,b,c]=face.map(i=>chart[i]);return (b.x-a.x)*(c.y-a.y)-(b.y-a.y)*(c.x-a.x)>0?face:[face[0],face[2],face[1]];
  });
  const triangulate=()=>{
    const cross=(a,b,c)=>(chart[b].x-chart[a].x)*(chart[c].y-chart[a].y)-(chart[b].y-chart[a].y)*(chart[c].x-chart[a].x);
    const orient=face=>cross(...face)>0?face:[face[0],face[2],face[1]];
    for(let pass=0;pass<24;pass++){
      const shared=new Map(),used=new Set();let changed=false;
      for(let i=0;i<faces.length;i++)for(let j=0;j<3;j++){
        const a=faces[i][j],b=faces[i][(j+1)%3],c=faces[i][(j+2)%3],id=a<b?a+','+b:b+','+a;
        if(!shared.has(id)){shared.set(id,{face:i,a,b,c});continue;}
        const old=shared.get(id),d=old.c;
        if(used.has(i)||used.has(old.face)||cross(c,d,a)*cross(c,d,b)>=0)continue;
        const ax=chart[a].x-chart[d].x,ay=(chart[a].y-chart[d].y)*.55,bx=chart[b].x-chart[d].x,by=(chart[b].y-chart[d].y)*.55,cx=chart[c].x-chart[d].x,cy=(chart[c].y-chart[d].y)*.55;
        const circle=(ax*ax+ay*ay)*(bx*cy-by*cx)-(bx*bx+by*by)*(ax*cy-ay*cx)+(cx*cx+cy*cy)*(ax*by-ay*bx);
        if(circle<=1e-13)continue;
        faces[i]=orient([c,d,a]);faces[old.face]=orient([d,c,b]);used.add(i);used.add(old.face);changed=true;
      }
      if(!changed)break;
    }
  };
  triangulate();
  // Subdivide internal edges only: both copies of every sewn edge remain exact.
  for(let pass=0;pass<2;pass++){
    const shared=new Map();
    for(const face of faces)for(let i=0;i<3;i++){
      const a=face[i],b=face[(i+1)%3],id=a<b?a+','+b:b+','+a;
      if(shared.has(id))shared.get(id).count++;else shared.set(id,{a,b,count:1});
    }
    const middle=new Map();
    for(const [id,{a,b,count}] of shared){
      const delta=chart[a].clone().sub(chart[b]);delta.y*=.55;
      if(count===1||delta.length()<.055)continue;
      middle.set(id,chart.length);chart.push(chart[a].clone().lerp(chart[b],.5));radii.push((radii[a]+radii[b])*.5);
    }
    const next=[];
    for(const face of faces){
      const loop=[];
      for(let i=0;i<3;i++){
        const a=face[i],b=face[(i+1)%3],mid=middle.get(a<b?a+','+b:b+','+a);loop.push(a);if(mid!==undefined)loop.push(mid);
      }
      if(loop.length===3){next.push(face);continue;}
      const id=chart.length,q=new THREE.Vector2();let radius=0;
      for(const i of face){q.add(chart[i]);radius+=radii[i];}
      chart.push(q.multiplyScalar(1/3));radii.push(radius/3);
      for(let i=0;i<loop.length;i++)next.push([id,loop[i],loop[(i+1)%loop.length]]);
    }
    faces=next;
    triangulate();
  }
  const neighbors=chart.map(()=>new Set()),minimum=radii.slice();
  for(const face of faces)for(let i=0;i<3;i++){const a=face[i],b=face[(i+1)%3];neighbors[a].add(b);neighbors[b].add(a);}
  // A radial obstacle keeps the cloth outside the skin without folding vertices
  // into the source's tight center creases. Fair only the cloth's scalar radius.
  for(let i=fixed;i<chart.length;i++){
    const q=chart[i],direction=new THREE.Vector3(0,-Math.cos(q.y),Math.sin(q.y)),origin=new THREE.Vector3(q.x,panelTop,.02);
    const hit=raycast(origin.clone().addScaledVector(direction,2),direction.clone().negate());
    if(!hit)throw new Error('衣物中心裁片采样未命中身体：'+style);
    minimum[i]=hit.distanceTo(origin)+.020;radii[i]=Math.max(radii[i],minimum[i]);
  }
  for(let pass=0;pass<80;pass++){
    const next=radii.slice();
    for(let i=fixed;i<radii.length;i++){
      let average=0;for(const id of neighbors[i])average+=radii[id];
      next[i]=Math.max(minimum[i],average/neighbors[i].size);
    }
    radii.splice(0,radii.length,...next);
  }
  for(let i=fixed;i<chart.length;i++)points.push(new THREE.Vector3(chart[i].x,panelTop-radii[i]*Math.cos(chart[i].y),.02+radii[i]*Math.sin(chart[i].y)));
  for(const face of faces)for(const id of face)append(points[id],new THREE.Vector3(),[-1,-1,-1],[0,0,0]);
  // Smooth sewn copies together, but retain UV duplicates and body bindings.
  const groups=new Map(),byVertex=[],a=new THREE.Vector3(),b=new THREE.Vector3(),c=new THREE.Vector3();
  for(let i=0;i<positions.length/3;i++){
    const id=mellaSeamKey(a.fromArray(positions,i*3));
    if(!groups.has(id))groups.set(id,{copies:[],normal:new THREE.Vector3(),faces:[]});
    const group=groups.get(id);group.copies.push(i);byVertex.push(group);
  }
  for(let i=0;i<positions.length/3;i+=3){
    a.fromArray(positions,i*3);b.fromArray(positions,i*3+3);c.fromArray(positions,i*3+6);
    const normal=b.sub(a).cross(c.sub(a)),unit=normal.clone().normalize();
    for(let j=0;j<3;j++){
      const group=byVertex[i+j];group.normal.add(normal);group.faces.push(unit);
    }
  }
  for(const {copies,normal,faces} of groups.values()){
    normal.normalize();
    // Skinny cut triangles share the same outward normal hemisphere, not an
    // area-weighted normal that can point through their neighboring face.
    for(let pass=0;pass<8;pass++)for(const face of faces){const dot=normal.dot(face);if(dot<.015)normal.addScaledVector(face,.015-dot).normalize();}
    for(const i of copies)normal.toArray(normals,i*3);
  }
  const geometry=new THREE.BufferGeometry();
  geometry.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));geometry.setAttribute('normal',new THREE.Float32BufferAttribute(normals,3));geometry.setAttribute('uv',new THREE.Float32BufferAttribute(uvs,2));
  geometry.setIndex(Array.from({length:positions.length/3},(_,i)=>i));geometry.computeBoundingBox();geometry.computeBoundingSphere();
  const panelSeams=[[],[]];
  for(const {copies} of groups.values())if(copies.some(i=>i<shellCount)&&copies.some(i=>i>=shellCount)){
    const i=copies.find(i=>i<shellCount);panelSeams[positions[i*3]<0?0:1].push(i);
  }
  geometry.userData={mellaRest:geometry.attributes.position.array.slice(),gussetStart:shellCount,panelWidth:cut,panelTop,panelSeams,surfaceBinding:{vertices:surfaceVertices,bary:surfaceBary},sewnCenter:true};
  return geometry;
}
function createMellaBriefs({clear,raycast,triangles,p,n},style='original') {
  return createSewnBriefs({clear,raycast,triangles,p,n},style);
}
function fitMellaShoes(){
  const skin=REAL_PARTS.upper.geometry,{positions,uv,index}=MellaShoes.build(skin.attributes.position.array,skin.index.array);
  const geometry=new THREE.BufferGeometry();
  geometry.setAttribute('position',new THREE.BufferAttribute(positions,3));geometry.setAttribute('uv',new THREE.BufferAttribute(uv,2));geometry.setIndex(new THREE.BufferAttribute(index,1));
  geometry.computeVertexNormals();geometry.computeBoundingBox();geometry.computeBoundingSphere();
  geometry.userData.portrait={rest:geometry.attributes.position.array.slice(),normals:geometry.attributes.normal.array.slice(),morphs:{}};
  const mesh=REAL_PARTS.parts.get('boot-shoes');mesh.geometry.dispose();mesh.geometry=geometry;
}
// Fit the existing cloth simulation to the complete Mella mesh at its boundary.
async function fitMellaClothes(inputSections) {
  if (REAL_PARTS.fullBody) return;
  const sections = calibrateReferenceBody(inputSections);
  const field=MellaShape.fromSections(sections,SHAPE_LUT_N,SHAPE_LUT_DY);
  for(const key of ['centerX','centerZ','legZ','halfWidth'])shapeLut[key].set(field[key]);
  syncShapeField();
  shapeLut.skirtColumns=field.skirtColumns;shapeLut.skirtRings=field.skirtRings;updateSkirtHull();
  fitMellaUpperGarment(inputSections.bodiceTriangles);
  await yieldModel();
  const garmentSurface=mellaGarmentSurface();
  await yieldModel();
  const oldLegCenter = legCenter, oldLegPoint = legPoint;
  const oldTorsoSection = torsoSection;
  function ring(y, side) {
    const row = clamp(y / sections.height * (sections.rows - 1), 0, sections.rows - 1);
    const lo = Math.min(sections.rows - 2, Math.floor(row)), f = row - lo;
    const a = side ? sections.legs[lo][side < 0 ? 0 : 1] : sections.torso[lo];
    const b = side ? sections.legs[lo + 1][side < 0 ? 0 : 1] : sections.torso[lo + 1];
    return { x: a[0] + (b[0] - a[0]) * f, z: a[1] + (b[1] - a[1]) * f,
      radius(theta) {
        const t = (theta / TAU + .5) * sections.columns;
        const i = clamp(Math.floor(t), 0, sections.columns - 1), w = t - i;
        return THREE.MathUtils.lerp(THREE.MathUtils.lerp(a[2][i], a[2][i + 1], w), THREE.MathUtils.lerp(b[2][i], b[2][i + 1], w), f);
      } };
  }
  const oldRings = legs.map(leg => leg.colliders.map(row => ({cx:row.cx,cz:row.cz,radial:row.base.slice()})));
  function mapPoint(x, y, z, torsoOnly=false) {
    const fade=1-smooth(4.25,4.45,y);
    if(!fade)return [x,y,z];
    const mix = torsoOnly ? 1 : smooth(2.65, 3.25, y);
    let lx=0,lz=0;
    if(mix<1){
      const side = x < 0 ? -1 : 1, c = oldLegCenter(y, side), targetLeg = ring(y, side);
      const theta = Math.atan2(x - c.x, z - c.z), turn = clamp((theta / TAU + .5) * 128, 0, 128);
      const column = Math.min(127, Math.floor(turn)), frac = turn - column;
      const row = clamp(y / torsoHeight * 256, 0, 256), j = Math.min(255, Math.floor(row)), fy = row - j;
      const rows = oldRings[side < 0 ? 0 : 1];
      const r0 = THREE.MathUtils.lerp(rows[j].radial[column], rows[j].radial[column+1], frac);
      const r1 = THREE.MathUtils.lerp(rows[j+1].radial[column], rows[j+1].radial[column+1], frac);
      const oldRadius = THREE.MathUtils.lerp(r0,r1,fy);
      const r = targetLeg.radius(theta) + Math.max(.012,Math.hypot(x-c.x,z-c.z) - oldRadius);
      lx = targetLeg.x + r * Math.sin(theta); lz = targetLeg.z + r * Math.cos(theta);
      if(!mix)return [lx,y,lz];
    }
    const section = oldTorsoSection(Math.min(y, torsoMeshTop));
    const oldTorsoZ = (section.front + section.back) * .5;
    const targetTorso = ring(y, 0);
    const a = Math.atan2(x,z-oldTorsoZ), sn = Math.sin(a), cs = Math.cos(a);
    const depth=(section.front-section.back)*.5;
    const torsoRadius = 1 / Math.hypot(sn/section.width,cs/depth);
    const tr = targetTorso.radius(a) + Math.max(.012,Math.hypot(x,z-oldTorsoZ)-torsoRadius);
    return [THREE.MathUtils.lerp(x,THREE.MathUtils.lerp(lx,tr*sn,mix),fade),y,
      THREE.MathUtils.lerp(z,THREE.MathUtils.lerp(lz,targetTorso.z+tr*cs,mix),fade)];
  }
  function mapArray(values, torsoOnly=false) {
    for(let i=0;i<values.length;i+=3){const p=mapPoint(values[i],values[i+1],values[i+2],torsoOnly);values.set(p,i);}
  }
  function geometry(g, torsoOnly=false) {
    mapArray(g.attributes.position.array,torsoOnly);
    g.attributes.position.needsUpdate=true;g.computeVertexNormals();g.computeBoundingBox();g.computeBoundingSphere();
  }
  for(const leg of legs){
    geometry(leg.skin.geometry);geometry(leg.cloth.geometry);
    const p=leg.cloth.geometry.attributes.position,w=leg.cloth.geometry.attributes.restWale;
    // These buffers start as independent copies of just two bind surfaces.
    const skin=leg.skin.geometry.attributes.position.array;
    leg.baseSkin.set(skin);leg.calmSkin.set(skin);
    leg.rest.set(p.array);leg.baseCloth.set(p.array);leg.calmRest.set(p.array);
    for(let j=0;j<=leg.V;j++)for(let i=0;i<=leg.U;i++){
      const a=Math.max(0,j-1)*(leg.U+1)+i,b=Math.min(leg.V,j+1)*(leg.U+1)+i;
      const v=new THREE.Vector3(p.getX(b)-p.getX(a),p.getY(b)-p.getY(a),p.getZ(b)-p.getZ(a)).normalize();w.setXYZ(j*(leg.U+1)+i,v.x,v.y,v.z);
    }
    w.needsUpdate=true;
    for(let j=0;j<leg.colliders.length;j++){
      const row=leg.colliders[j],y=j/256*torsoHeight,l=ring(y,leg.side),t=ring(y,0),mix=smooth(2.65,3.25,y);
      row.cx=row.bindX=l.x*(1-mix);row.cz=row.bindZ=THREE.MathUtils.lerp(l.z,t.z,mix);
      for(let k=0;k<=128;k++){
        const a=(k/128-.5)*TAU,old=oldRings[leg.side<0?0:1][j];
        const q=mapPoint(old.cx+Math.sin(a)*old.radial[k],y,old.cz+Math.cos(a)*old.radial[k]);
        row.radial[k]=row.base[k]=Math.hypot(q[0]-row.cx,q[2]-row.cz);
      }
      row.bound=Math.max(...row.radial)+.032;
    }
    await yieldModel();
  }
  const garmentGeometries = new Set([waistband.geometry]);
  for(const group of [pantyPieces.open,pantyPieces.thong])group.traverse(m=>{if(m.isMesh)garmentGeometries.add(m.geometry);});
  for(const g of garmentGeometries)geometry(g,true);
  for (const mesh of garterGroup.children) {
    mesh.updateMatrix();
    const anchor = mesh.position.clone();
    mesh.geometry.applyMatrix4(mesh.matrix);
    mesh.position.set(0,0,0); mesh.quaternion.identity(); mesh.scale.set(1,1,1);
    if (mesh.geometry.type === 'BoxGeometry') {
      const fitted = mapPoint(anchor.x,anchor.y,anchor.z);
      mesh.geometry.translate(fitted[0]-anchor.x,0,fitted[2]-anchor.z);
    } else geometry(mesh.geometry);
    mesh.geometry.userData.mellaRest = mesh.geometry.attributes.position.array.slice();
  }
  dressHull.fit((x,y,z)=>mapPoint(x,y,z,true));
  await yieldModel();
  drape.fit(values=>mapArray(values,true));
  await yieldModel();
  legPoint=(u,v,side,gap=0)=>{const p=oldLegPoint(u,v,side,gap);return new THREE.Vector3(...mapPoint(p.x,p.y,p.z));};
  geometry(REAL_PARTS.parts.get('boots').geometry);
  fitMellaShoes();
  fitMellaUnderwear(garmentSurface);
  await yieldModel();
  REAL_PARTS.garmentSurface=garmentSurface;
  const oldSetLegPose=setLegPose;
  setLegPose=(leg,value)=>{const changed=oldSetLegPose(leg,value);if(changed)applyMellaPose();return changed;};
  REAL_PARTS.legCenter=(y,side)=>ring(y,side);
  rebuildMellaTights(garmentSurface);
  REAL_PARTS.fullBody=true;
}

function applyMellaPose() {
  if (!REAL_PARTS.fullBody) return;
  for(const leg of legs){
    const g=leg.cloth.geometry,p=g.attributes.position,rest=leg.calmRest;
    for(let i=(leg.U+1)*(leg.V+1);i<p.count;i++){
      const y=rest[i*3+1];if(y>=3.05)continue;
      const row=clamp(y/torsoHeight*leg.V,0,leg.V),j=Math.min(leg.V-1,Math.floor(row)),f=row-j;
      const x=rest[i*3]+THREE.MathUtils.lerp(leg.poseRows[j][0],leg.poseRows[j+1][0],f)*leg.poseAmount;
      const z=rest[i*3+2]+THREE.MathUtils.lerp(leg.poseRows[j][1],leg.poseRows[j+1][1],f)*leg.poseAmount;
      p.setXYZ(i,p.getX(i)+x-leg.rest[i*3],y,p.getZ(i)+z-leg.rest[i*3+2]);
      leg.rest[i*3]=x;leg.rest[i*3+2]=z;
    }
    p.needsUpdate=true;g.computeVertexNormals();g.computeBoundingSphere();
  }
  for (const mesh of [REAL_PARTS.upper,...garterGroup.children,...(REAL_PARTS.lowerWearMeshes||[])]) {
    const g=mesh.geometry,p=g.attributes.position,rest=mesh===REAL_PARTS.upper?g.userData.portrait.rest:g.userData.mellaRest;
    for(let i=0;i<p.count;i++){
      const y=rest[i*3+1];if(y>=3.05)continue;
      const leg=legs[rest[i*3]<0?0:1],row=clamp(y/torsoHeight*leg.V,0,leg.V);
      const j=Math.min(leg.V-1,Math.floor(row)),f=row-j;
      const dx=THREE.MathUtils.lerp(leg.poseRows[j][0],leg.poseRows[j+1][0],f)*leg.poseAmount;
      const dz=THREE.MathUtils.lerp(leg.poseRows[j][1],leg.poseRows[j+1][1],f)*leg.poseAmount;
      p.setXYZ(i,rest[i*3]+dx,y,rest[i*3+2]+dz);
    }
    p.needsUpdate=true;
    if (mesh!==REAL_PARTS.upper) g.computeVertexNormals();
    g.computeBoundingSphere();
  }
}
