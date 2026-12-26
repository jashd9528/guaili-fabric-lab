// Derive compact anatomical influence masks from the existing native skin weights.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const root=path.resolve(__dirname,'..'),field=require(path.join(root,'assets/mella/shape-field.js'));
for(const character of ['mella','tripo-06','tripo-07']){
 const dir=path.join(root,'assets',character),read=name=>JSON.parse(fs.readFileSync(path.join(dir,name),'utf8'));
 const rig=read('rig.json'),model=read('portrait-stream.json'),bytes=fs.readFileSync(path.join(dir,'rig.bin'));
 const binary=bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength),chunks=[],parts={};let offset=0;
 for(const [name,part] of Object.entries(model.parts)){
  const n=part.position.length/3,skin=rig.parts[name];let mask;
  if(skin&&skin.vertexCount===n)mask=field.regions(rig.bones,skin,binary);
  else if(['eye','iris','pupil','cornea','moisture','teeth','mouth','eyelash','eyebrow','scalp','updo','hairpin','earrings','source-head','source-hair'].includes(name))mask=new Uint8Array(n*4);
  else mask=new Uint8Array(n*4).fill(255);
  parts[name]={offset,length:mask.length};offset+=mask.length;chunks.push(Buffer.from(mask));
 }
 const data=Buffer.concat(chunks),sha256=crypto.createHash('sha256').update(data).digest('hex'),file='shape-regions.bin';
 fs.writeFileSync(path.join(dir,file),data);
 fs.writeFileSync(path.join(dir,'shape-regions.json'),JSON.stringify({version:1,baseSha256:model.baseSha256,file,bytes:data.length,sha256,parts}));
 console.log(`SHAPE REGIONS: ${character}; ${data.length} bytes; ${Object.keys(parts).length} parts`);
}
