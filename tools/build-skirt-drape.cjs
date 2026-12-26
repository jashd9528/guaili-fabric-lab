// Run the original, character-independent gravity settle before the page ships.
const fs=require('node:fs');
const [three,textiles,core]=JSON.parse(fs.readFileSync(0,'utf8'));
const loop='for(let i=0;i<208;i++)step(1/90,null,0,0);';
function locate(anchor){
 const i=core.indexOf(anchor);
 if(i<0||i!==core.lastIndexOf(anchor))throw new Error('Expected one skirt build anchor: '+anchor);
 return i;
}
const start=locate(loop),hullReturn=locate('return {centerZ,sample,deposit,clear:');

// Only rendering is stubbed. The collision hull needs the actual garment and leg geometry.
const win={};
new Function('window',three)(win);
const THREE={...win.THREE,
 WebGLRenderer:class {capabilities={getMaxAnisotropy:()=>1};setClearColor(){}},
 TextureLoader:class {load(){return new win.THREE.Texture();}}
};
const document={querySelector:()=>null,createElement:()=>({getContext:()=>({fillRect(){}})})};
const solve=textiles+'\n'+core.slice(0,hullReturn)+'return {radii,'+core.slice(hullReturn+'return {'.length,start+loop.length)+
 '\nreturn [pos,prev,dressHull.radii];})();\nreturn drape;';
const [pos,prev,radii]=new Function('THREE','document',solve)(THREE,document);
if(!pos.length||pos.length!==prev.length||radii.length!==145*129||![pos,prev,radii].every(a=>a.every(Number.isFinite))){
 throw new Error('Invalid initial skirt state');
}

// The fitted garment replaces the template before reveal. Only the build needs
// its triangles to measure the hull. Keep its material and the live hull solver.
const brief=locate('const modalBriefs=(()=>{'),material=locate('return new THREE.Mesh(g,surfaceMaterial(common+`');
const measure=locate('// At the lowered waist the band crosses'),hang=locate('// A hanging panel clears');
// rebuildMellaTights populates the stitch graph from the fitted triangles before reveal.
const stitches=locate('const riseStitches=(()=>{'),join=locate('function joinKnitNormals(stitches){');
const encode=(...arrays)=>Buffer.concat(arrays.map(a=>Buffer.from(a.buffer))).toString('base64');
process.stdout.write(core.slice(0,stitches)+'const riseStitches=[],joinedStitches=[];\n'+core.slice(join,brief)+`const modalBriefs=(()=>{
 const g=new THREE.BufferGeometry();
 `+core.slice(material,measure)+`radii.set(decodeSkirt('${encode(radii)}'));
 `+core.slice(hang,start)+`{
  const baked=decodeSkirt('${encode(pos,prev)}');
  pos.set(baked.subarray(0,pos.length));prev.set(baked.subarray(pos.length));
 }`+core.slice(start+loop.length)+`
function decodeSkirt(encoded){
 const bytes=atob(encoded),data=new Uint8Array(bytes.length);
 for(let i=0;i<bytes.length;i++)data[i]=bytes.charCodeAt(i);
 return new Float32Array(data.buffer);
}`);
