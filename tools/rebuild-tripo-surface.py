"""Replace source surfaces without rebuilding the already fitted editable body."""
import argparse
import copy
import hashlib
import json
from pathlib import Path
import numpy as np
from scipy import sparse
from scipy.sparse.csgraph import connected_components
from scipy.spatial import cKDTree

def read_array(raw, spec, dtype='<f4'):
    return np.frombuffer(raw, dtype, spec['length'], spec['offset']).copy()

class Buffer:
    def __init__(self): self.data = bytearray()
    def add(self, values, dtype='<f4'):
        self.data.extend(b'\0' * (-len(self.data) % 4))
        values = np.asarray(values, dtype=dtype).ravel()
        spec = dict(offset=len(self.data), length=len(values))
        self.data.extend(values.tobytes())
        return spec

def smooth(a, b, x):
    t = np.clip((x-a)/(b-a), 0, 1)
    return t*t*(3-2*t)

def mesh_normals(p, faces):
    normal=np.zeros_like(p)
    a,b,c=p[faces].transpose(1,0,2)
    cross=np.cross(b-a,c-a)
    for i in range(3):np.add.at(normal,faces[:,i],cross)
    _,group=np.unique(np.round(p,6),axis=0,return_inverse=True)
    shared=np.zeros((group.max()+1,3));np.add.at(shared,group,normal);normal=shared[group]
    return normal/np.maximum(np.linalg.norm(normal,axis=1,keepdims=True),1e-12)

def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--character', choices=['tripo-06', 'tripo-07'], required=True)
    parser.add_argument('--baseline', type=Path, required=True)
    parser.add_argument('--surface', type=Path, required=True)
    parser.add_argument('--source', type=Path, required=True)
    parser.add_argument('--output', type=Path, required=True)
    args = parser.parse_args()
    before, out = args.baseline, args.output
    meta = json.loads((before/'portrait-stream.json').read_text())
    raw = (before/meta['baseFile']).read_bytes()
    assert hashlib.sha256(raw).hexdigest() == meta['baseSha256']
    look = json.loads((before/'default-look.json').read_text())
    assert hashlib.sha256(args.source.read_bytes()).hexdigest() == look['sourceSha256']
    rig = json.loads((before/'rig.json').read_text())
    rb = (before/rig['binary']).read_bytes()
    s = np.load(args.surface)
    source, faces, uv = s['positions'].astype(float), s['triangles'], s['uv']
    centers, rgb = source[faces].mean(1), s['rgb']
    skin_color = (rgb[:, 0]-rgb[:, 2] > .12) & (rgb[:, 0] > .34)
    tilt=.23 if args.character=='tripo-07' else 0
    face_x=(centers[:,0]+(.08 if tilt else 0))*np.cos(tilt)+(centers[:,1]-6.78)*np.sin(tilt)
    face_y=-(centers[:,0]+(.08 if tilt else 0))*np.sin(tilt)+(centers[:,1]-6.78)*np.cos(tilt)+6.78
    head_center = np.interp(centers[:,1], [6.18,6.5,6.8,7.4], [.08,-.03,-.11,-.26]) if args.character == 'tripo-07' else np.zeros(len(centers))
    head_region = (centers[:,1] > 6.12) & (abs(centers[:,0]-head_center) < .56)
    face_region = head_region & (centers[:,2] > -.12) & skin_color
    hair = (centers[:,1] > 4.55) & (rgb.max(1) < .39) & ~face_region
    hair |= (centers[:,1] > 7.15) | ((centers[:,1] > 6.45) & (centers[:,2] < -.25) & ~skin_color)
    # Recover enclosed dark facial islands (eyes/brows/mouth), not rectangular
    # chunks of the fringe. Hair connected to the crown/locks stays hair.
    ids=faces[hair];edges=np.concatenate([ids[:,[0,1]],ids[:,[1,2]],ids[:,[2,0]]])
    graph=sparse.coo_matrix((np.ones(len(edges)),(edges[:,0],edges[:,1])),shape=(len(source),len(source))).tocsr()
    _,labels=connected_components(graph,directed=False)
    groups=labels[faces[:,0]]
    exterior=(abs(face_x)>.38)|(face_y>7.15)|(face_y<6.45)|(centers[:,2]<-.12)
    hair &= np.isin(groups,np.unique(groups[hair&exterior]))
    eyes=((abs(face_x)-.17)/.16)**2+((face_y-6.86)/.075)**2<1
    brows=((abs(face_x)-.17)/.15)**2+((face_y-6.96)/.035)**2<1
    hair &= ~((eyes|brows)&(centers[:,2]>.18))
    hair &= ~((centers[:,1]<6.45)&(abs(centers[:,0]-head_center)<.24)&(centers[:,2]>.10))
    neck=(abs(centers[:,0]-head_center)<.26)&(centers[:,2]>-.18)&(centers[:,2]<.31)&skin_color
    head = head_region & ~hair & ((centers[:,1]>6.38)|neck)
    shoes = (centers[:,1] < .53) & ~head & ~hair
    dress = ~head & ~hair & ~shoes
    assert np.all(head.astype(int)+hair+shoes+dress == 1)
    parts = {}
    for name, spec in meta['parts'].items():
        if name.startswith('source-'): continue
        parts[name] = {k: read_array(raw, spec[k], '<u4' if k=='index' else '<f4').reshape(-1,2 if k=='uv' else 3) for k in ('position','normal','uv','index')}
        parts[name]['material'] = spec['material']
    upper = parts['upper']
    # Align the hidden template skull and its neck before sampling the seam.
    # Sampling the old chin as a neck produced a folded horizontal lip.
    p=upper['position'];blend=smooth(5.95,6.35,p[:,1]);q=p.astype(float).copy()
    unshrink=smooth(6.15,6.48,q[:,1])
    q[:,0]/=1-.30*unshrink;q[:,2]=(q[:,2]+.025*unshrink)/(1-.32*unshrink)
    pivot=np.array([0,6.75,0.0]);rotation=np.eye(3)
    if args.character=='tripo-07':
        rotation=np.array([[np.cos(tilt),-np.sin(tilt),0],[np.sin(tilt),np.cos(tilt),0],[0,0,1]])
        q=(q-pivot)@rotation.T+pivot+[-.08,.10,.06]
    p[:]=p*(1-blend[:,None])+q*blend[:,None]
    seam=6.30 if args.character=='tripo-07' else 6.16
    source_neck=source[np.unique(faces[head])].copy()
    if args.character=='tripo-06':source_neck[:,1]-=.12
    source_neck=source_neck[(source_neck[:,1]>seam-.12)&(source_neck[:,1]<seam+.10)]
    neck_vertices=np.flatnonzero((p[:,1]>max(5.95,seam-.22))&(p[:,1]<seam+.12)&(abs(p[:,0])<.38))
    neck_target=cKDTree(source_neck*[1,20,1])
    distance,nearest=neck_target.query(p[neck_vertices]*[1,20,1],k=8)
    amount=1/np.maximum(distance,.003)**2;amount/=amount.sum(1,keepdims=True)
    target=(source_neck[nearest]*amount[:,:,None]).sum(1);target[:,1]=p[neck_vertices,1]
    blend=smooth(seam-.22,seam-.02,p[neck_vertices,1])
    p[neck_vertices]=p[neck_vertices]*(1-blend[:,None])+target*blend[:,None]
    upper['normal']=mesh_normals(p,upper['index'])
    tree = cKDTree(upper['position'])
    neck_ids=np.flatnonzero((upper['position'][:,1]>5.95)&(upper['position'][:,1]<6.5)&(abs(upper['position'][:,0])<.32))
    neck_tree=cKDTree(upper['position'][neck_ids]*[1,20,1])
    bone_count = len(rig['bones'])
    head_id = next(i for i,b in enumerate(rig['bones']) if b['id']=='head')
    def weights(name):
        spec=rig['parts'][name]
        return sparse.csr_matrix((read_array(rb,spec['weights']),read_array(rb,spec['joints'],'<u2'),read_array(rb,spec['offsets'],'<u4')),shape=(spec['vertexCount'],bone_count))
    body_weights=weights('upper')
    new_weights={name:weights(name) for name in parts}
    # Native coordinates remain a uniform transform of the source, never a height warp.
    for name, mask, role in [('source-head',head,'sourceSkin'),('source-hair',hair,'sourceHair'),('source-dress',dress,'source'),('source-shoes',shoes,'source')]:
        ids=faces[mask].ravel()
        texture=uv[mask].reshape(-1,2).copy();texture[:,1]=1-texture[:,1]
        corner=s['cornerNormals'][mask].reshape(-1,3)
        keys=np.column_stack([ids,np.round(texture,7),np.round(corner,5)])
        _, first, inverse=np.unique(keys,axis=0,return_index=True,return_inverse=True)
        native=source[ids[first]].copy();p=native.copy();normal=corner[first].copy()
        if args.character=='tripo-06' and name in ('source-head','source-hair'): p[:,1]-=.12
        part=dict(position=p,normal=normal,uv=texture[first],index=inverse.reshape(-1,3),material=role)
        if name in ('source-head','source-hair'):
            part['nativeOffset']=native-p
            part['nativeNormalOffset']=np.zeros_like(normal)
        if name=='source-head':
            _,nearest=neck_tree.query(p*[1,20,1]);near=neck_ids[nearest]
            part['nativeOffset']=native-p
            part['neckUv']=upper['uv'][near]
            part['neckBlend']=smooth(seam+.01,seam+.09,p[:,1])
        parts[name]=part
        if name in ('source-head','source-hair'):
            new_weights[name]=sparse.csr_matrix((np.ones(len(p)),(np.arange(len(p)),np.full(len(p),head_id))),shape=(len(p),bone_count))
            if name=='source-head':
                blend=smooth(6.10,6.40,p[:,1]);_,near=tree.query(p)
                new_weights[name]=new_weights[name].multiply(blend[:,None])+body_weights[near].multiply((1-blend)[:,None])
        else:
            joint=next(i for i,b in enumerate(rig['bones']) if b['id']=='hip')
            new_weights[name]=sparse.csr_matrix((np.ones(len(p)),(np.arange(len(p)),np.full(len(p),joint))),shape=(len(p),bone_count))
    seam=6.30 if args.character=='tripo-07' else 6.16
    p=upper['position']
    upper['headCover']=(smooth(seam-.01,seam+.03,p[:,1])*smooth(-.10,.05,p[:,2])).astype(float)
    base,face,rig_buffer=Buffer(),Buffer(),Buffer()
    result=copy.deepcopy(meta);result['parts']={};result['faceParts']={}
    rig_parts={}
    for name,part in parts.items():
        spec=dict(material=part['material'],morphs={})
        for field,values in part.items():
            if field!='material':spec[field]=base.add(values,'<u4' if field=='index' else '<f4')
        result['parts'][name]=spec;result['faceParts'][name]={}
        if name=='source-head':
            p=part['position'];local=(p-np.array([-.07,6.78,.06]))@rotation if args.character=='tripo-07' else p-np.array([0,6.75,0])
            x,y,z=local.T;front=smooth(.08,.30,z)
            for key in ['jaw','eyes','nose','lips']:
                delta=np.zeros_like(local)
                if key=='jaw':delta[:,0]=x*.16*np.exp(-((y+.30)/.24)**2)*front
                elif key=='eyes':
                    w=np.exp(-((abs(x)-.17)/.13)**2-((y-.12)/.11)**2)*front
                    delta[:,0]=(x-np.sign(x)*.17)*.3*w;delta[:,1]=(y-.12)*.4*w
                elif key=='nose':delta[:,2]=.055*np.exp(-(x/.11)**2-((y+.04)/.19)**2)*front
                else:
                    w=np.exp(-(x/.17)**2-((y+.18)/.08)**2)*front
                    delta[:,1]=(y+.18)*.45*w;delta[:,2]=.025*w
                if args.character=='tripo-07':delta=delta@rotation.T
                neutral_normal=mesh_normals(p,part['index'])
                for suffix,sign in [('min',-1),('max',1)]:
                    offset=delta*sign
                    result['faceParts'][name][key+'_'+suffix]=dict(position=face.add(offset),normal=face.add(mesh_normals(p+offset,part['index'])-neutral_normal))
        w=new_weights[name].tocsr();w.eliminate_zeros()
        labels=np.array([b['anatomy'] for b in rig['bones']])
        anatomy=np.argmax(np.column_stack([np.asarray(w[:,labels==a].sum(1)).ravel() for a in range(4)]),axis=1)
        rig_parts[name]=dict(vertexCount=w.shape[0],offsets=rig_buffer.add(w.indptr,'<u4'),joints=rig_buffer.add(w.indices,'<u2'),weights=rig_buffer.add(w.data),anatomy=rig_buffer.add(anatomy,'u1'))
    for corrective in rig['correctives']:
        for part in corrective['parts'].values():
            for field,spec in list(part.items()):part[field]=rig_buffer.add(read_array(rb,spec,'<u4' if field=='vertices' else '<f4'),'<u4' if field=='vertices' else '<f4')
    rig['parts']=rig_parts
    version=hashlib.sha256(base.data+face.data).hexdigest()[:16]
    result.update(assetVersion=version,baseFile=f'portrait-base-{version}.bin',faceFile=f'portrait-face-{version}.bin',baseBytes=len(base.data),faceBytes=len(face.data),baseSha256=hashlib.sha256(base.data).hexdigest(),faceSha256=hashlib.sha256(face.data).hexdigest())
    rig['assetVersion']=version
    look['defaults']['neckSeam']=seam
    look['defaults']['headFrame']=dict(pivot=[0,6.75,0],offset=[-.08,.10,.06] if args.character=='tripo-07' else [0,.06,0],rotationZ=tilt,scale=1.12 if tilt else 1.06)
    out.mkdir(parents=True,exist_ok=True)
    (out/result['baseFile']).write_bytes(base.data);(out/result['faceFile']).write_bytes(face.data)
    (out/'rig.bin').write_bytes(rig_buffer.data)
    for filename,value in [('portrait-stream.json',result),('rig.json',rig),('default-look.json',look)]:
        (out/filename).write_text(json.dumps(value,separators=(',',':')),encoding='utf-8')
    report=dict(character=args.character,assetVersion=version,sourceTriangles=len(faces),partitionTriangles={name:int(mask.sum()) for name,mask in [('head',head),('hair',hair),('dress',dress),('shoes',shoes)]},baseBytes=len(base.data),faceBytes=len(face.data),sourceSha256=look['sourceSha256'])
    (out/'surface-build.json').write_text(json.dumps(report,indent=2),encoding='utf-8')
    print('SOURCE REBUILD PASS '+json.dumps(report),flush=True)

if __name__=='__main__':main()
