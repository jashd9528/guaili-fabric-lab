"""Losslessly split the original Mella buffer into base and on-demand face data."""
import hashlib
import json
from pathlib import Path

root=Path(__file__).resolve().parents[1]/'assets/mella'
source=(root/'portrait.bin').read_bytes()
data=json.loads((root/'portrait.json').read_text(encoding='utf-8'))
version=hashlib.sha256((root/'portrait.json').read_bytes()+source).hexdigest()[:16]
base,face=bytearray(),bytearray()
morphs={}
def copy(field,target):
    start=field['offset']; block=source[start:start+field['length']*4]
    assert len(block)==field['length']*4
    result=dict(field,offset=len(target));target.extend(block)
    assert target[result['offset']:result['offset']+len(block)]==block
    return result
for name,part in data['parts'].items():
    morphs[name]={key:{field:copy(spec,face) for field,spec in fields.items()} for key,fields in part['morphs'].items()}
    part['morphs']={}
    for field in ['position','normal','uv','index']:
        part[field]=copy(part[field],base)
data['assetVersion']=version
data['baseFile']=f'portrait-base-{version}.bin'
data['faceFile']=f'portrait-face-{version}.bin'
data['baseBytes']=len(base);data['faceBytes']=len(face)
data['faceParts']=morphs
data['baseSha256']=hashlib.sha256(base).hexdigest()
data['faceSha256']=hashlib.sha256(face).hexdigest()
for filename,content in [(data['baseFile'],base),(data['faceFile'],face)]:
    path=root/filename
    if path.exists():assert path.read_bytes()==content, 'Existing version differs'
    else:path.write_bytes(content)
(root/'portrait-stream.json').write_text(json.dumps(data,ensure_ascii=False,indent=2),encoding='utf-8')
assert len(base)+len(face)==len(source)
print(f'SPLIT PASS: version={version}; base={len(base)}; face={len(face)}; original={len(source)}; every field byte-identical')
