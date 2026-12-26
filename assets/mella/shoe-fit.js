'use strict';
(function(scope){
  function build(points,index,reference=points,sideOnly=null){
    const positions=[],uv=[],indices=[],columns=64,rows=32,margin=.035;
    for(const side of sideOnly===null?[-1,1]:[sideOnly]){
      const faces=[];let bottom=Infinity,top=.16;
      for(let i=0;i<index.length;i+=3){
        const ids=[index[i],index[i+1],index[i+2]];
        if(!ids.every(id=>reference[id*3]*side>0)||!ids.some(id=>reference[id*3+1]<.22))continue;
        faces.push(ids);
        for(const id of ids){bottom=Math.min(bottom,points[id*3+1]);if(reference[id*3+1]<.10)top=Math.max(top,points[id*3+1]+margin);}
      }
      const start=positions.length/3,base=bottom-margin;
      for(let row=0;row<=rows;row++){
        const y=base+(top-base)*row/rows,samples=[];
        for(const height of [y-margin,y,y+margin])for(const ids of faces)for(let j=0;j<3;j++){
          const a=ids[j]*3,b=ids[(j+1)%3]*3,ya=points[a+1],yb=points[b+1];
          if((ya<=height&&yb>height)||(yb<=height&&ya>height)){
            const t=(height-ya)/(yb-ya);samples.push([points[a]+(points[b]-points[a])*t,points[a+2]+(points[b+2]-points[a+2])*t]);
          }
        }
        if(!samples.length){
          let nearest=Infinity;
          for(const ids of faces)for(const id of ids)nearest=Math.min(nearest,Math.abs(points[id*3+1]-y));
          for(const ids of faces)for(const id of ids)if(Math.abs(points[id*3+1]-y)<=nearest+.02)samples.push([points[id*3],points[id*3+2]]);
        }
        const center=[0,0];for(const q of samples){center[0]+=q[0]/samples.length;center[1]+=q[1]/samples.length;}
        const support=Array.from({length:columns},(_,c)=>{
          const a=c/columns*Math.PI*2,n=[Math.sin(a),Math.cos(a)];let distance=-Infinity;
          for(const q of samples)distance=Math.max(distance,(q[0]-center[0])*n[0]+(q[1]-center[1])*n[1]);
          return {n,d:distance+margin};
        });
        for(let c=0;c<=columns;c++){
          const a=c/columns*Math.PI*2,dx=Math.sin(a),dz=Math.cos(a);let radius=Infinity;
          for(const plane of support){const facing=dx*plane.n[0]+dz*plane.n[1];if(facing>1e-8)radius=Math.min(radius,plane.d/facing);}
          positions.push(center[0]+dx*radius,y,center[1]+dz*radius);uv.push(c/columns,row/rows);
          if(row&&c){const k=positions.length/3-1;indices.push(k-columns-2,k-1,k-columns-1,k-1,k,k-columns-1);}
        }
      }
      const sole=positions.length/3,center=[0,0,0];
      for(let c=0;c<columns;c++)for(let a=0;a<3;a++)center[a]+=positions[(start+c)*3+a]/columns;
      positions.push(...center);uv.push(.5,.5);
      for(let c=0;c<columns;c++)indices.push(sole,start+c,start+c+1);
    }
    return {positions:Float32Array.from(positions),uv:Float32Array.from(uv),index:Uint32Array.from(indices)};
  }
  if(typeof module!=='undefined'&&module.exports)module.exports={build};
  else scope.MellaShoes={build};
})(typeof self!=='undefined'?self:globalThis);
