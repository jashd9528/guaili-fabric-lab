"""Blender --background --python tools/build-portrait.py

Author a clothed portrait character from CC0 anatomy. Geometry, shape keys,
UVs, hair cards and jewelry remain editable in portrait.blend. The browser
uses the same evaluated geometry, exported into the project's binary format.
"""
import hashlib
import json
import math
import struct
from pathlib import Path

import bpy
import numpy as np

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / 'assets' / 'portrait'
OUT.mkdir(exist_ok=True)
bpy.ops.object.select_all(action='SELECT')
bpy.ops.object.delete(use_global=False)
raw = (ROOT / 'assets/portrait-source.glb').read_bytes()
size = struct.unpack_from('<I', raw, 12)[0]
doc = json.loads(raw[20:20 + size])
binary = raw[28 + size:]
DTYPES = {5120: 'i1', 5121: 'u1', 5122: '<i2', 5123: '<u2', 5125: '<u4', 5126: '<f4'}
face_field = np.load(OUT / 'face-field.npz')
face_points, face_delta = face_field['points'], face_field['delta']
face_tree = __import__('mathutils.kdtree', fromlist=['KDTree']).KDTree(len(face_points))
for i, point in enumerate(face_points):
    face_tree.insert(point, i)
face_tree.balance()


def accessor(index):
    a = doc['accessors'][index]
    dim = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4}[a['type']]
    dtype = np.dtype(DTYPES[a['componentType']])

    def view_data(view_index, count, components, dt, offset=0):
        v = doc['bufferViews'][view_index]
        return np.ndarray((count, components), dtype=dt, buffer=binary,
            offset=v.get('byteOffset', 0) + offset,
            strides=(v.get('byteStride', dt.itemsize * components), dt.itemsize)).copy()

    values = np.zeros((a['count'], dim), dtype=dtype)
    if 'bufferView' in a:
        values = view_data(a['bufferView'], a['count'], dim, dtype, a.get('byteOffset', 0))
    if 'sparse' in a:
        sparse = a['sparse']
        i, v = sparse['indices'], sparse['values']
        ids = view_data(i['bufferView'], sparse['count'], 1, np.dtype(DTYPES[i['componentType']]), i.get('byteOffset', 0)).ravel()
        values[ids] = view_data(v['bufferView'], sparse['count'], dim, dtype, v.get('byteOffset', 0))
    if a.get('normalized'):
        values = values.astype(np.float64) / np.iinfo(dtype).max
        values = np.maximum(values, -1)
    return values


def smooth(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


# Adult female anatomy and authored reference proportions; no age/gender UI.
PRESET = {'gender_female': 1., 'weight_min': .10, 'muscle_min': .12,
    'face_jaw_width_decr': .28, 'face_chin_decr': .12,
    'face_cheekbones_decr': .12, 'face_nose_width_decr': .36,
    'face_nose_length_decr': .12, 'face_nose_height_incr': .06,
    'face_eye_size_incr': .55, 'face_eye_spacing_incr': .03,
    'face_eye_tilt_incr': .12, 'face_lips_incr': .02, 'face_lips_decr': .32,
    'face_mouth_width_decr': .28, 'breast_cup_max': .16}
CONTROLS = {'jaw': ('face_jaw_width', .42), 'eyes': ('face_eye_size', .55),
            'nose': ('face_nose_height', .55), 'lips': ('face_lips', .55)}


def fitted(points):
    p = points.astype(float).copy()
    x, y, z = p.T.copy()
    side = np.sign(x)
    arm = smooth(.16, .23, abs(x)) * (1 - smooth(1.30, 1.43, y))
    angle = -.24 * side * arm
    dx, dy = x - side * .17, y - 1.36
    x = side * .17 + dx * np.cos(angle) - dy * np.sin(angle)
    y = 1.36 + dx * np.sin(angle) + dy * np.cos(angle)
    p[:, 0] = x * 4.35
    p[:, 1] = (y - .93) * 5.02 + 3.84
    # The source's head centre is +Z; put it on the existing cervical axis.
    p[:, 2] = (z - .075) * 3.7
    # Slightly fuller cheek plane and a soft tapered jaw; keep a real profile.
    head = smooth(6.12, 6.43, p[:, 1])
    p[:, 0] *= 1 + .11 * head
    # Shorten the lower face around the eye line, retaining jaw/neck continuity.
    lower_face = smooth(5.95, 6.18, p[:, 1]) * (1-smooth(6.59,6.70,p[:, 1]))
    p[:, 1] += .15 * (6.65-p[:, 1]) * lower_face
    return p


def blender_coords(points):
    return np.column_stack((points[:, 0], -points[:, 2], points[:, 1]))


materials = {}
material_info = json.loads((OUT / 'materials.json').read_text(encoding='utf-8'))
for item in material_info['materials']:
    name = item['name']
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    nodes = mat.node_tree.nodes
    bsdf = nodes.get('Principled BSDF')
    bsdf.inputs['Roughness'].default_value = item['roughness']
    if 'colorMap' in item:
        node = nodes.new('ShaderNodeTexImage')
        node.image = bpy.data.images.load(str(OUT / item['colorMap']))
        mat.node_tree.links.new(node.outputs['Color'], bsdf.inputs['Base Color'])
        if item['alpha'] != 'OPAQUE':
            mat.node_tree.links.new(node.outputs['Alpha'], bsdf.inputs['Alpha'])
    if name == 'skin':
        bsdf.inputs['Subsurface Weight'].default_value = .08
    materials[name] = mat
for name, color, rough, metal in [
    ('hair', (.045, .030, .025, 1), .36, 0),
    ('bodice', (.76, .75, .79, 1), .42, .2),
    ('sheer', (.83, .81, .83, .25), .7, 0),
    ('silver', (.78, .82, .87, 1), .2, .8),
    ('pearl', (.94, .92, .87, 1), .22, .15),
    ('boots', (.024, .022, .028, 1), .3, .03),
    ('scalp', (.045, .030, .025, 1), .4, 0)]:
    mat = bpy.data.materials.new(name)
    mat.diffuse_color = color
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes.get('Principled BSDF')
    bsdf.inputs['Base Color'].default_value = color
    bsdf.inputs['Roughness'].default_value = rough
    bsdf.inputs['Metallic'].default_value = metal
    if name in ['hair', 'bodice']:
        tex = mat.node_tree.nodes.new('ShaderNodeTexImage')
        tex.image = bpy.data.images.load(str(OUT / ('hair-color.png' if name == 'hair' else 'embroidery-color.png')))
        if name == 'bodice':
            mat.node_tree.links.new(tex.outputs['Color'], bsdf.inputs['Base Color'])
        else:
            mat.node_tree.links.new(tex.outputs['Alpha'], bsdf.inputs['Alpha'])
    materials[name] = mat

objects = []


def mesh_object(name, positions, indices, uv, material, keys=None, subdiv=0):
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(blender_coords(np.asarray(positions)).tolist(), [], np.asarray(indices).reshape(-1, 3).tolist())
    mesh.update()
    layer = mesh.uv_layers.new(name='UVMap')
    for loop in mesh.loops:
        u, v = uv[loop.vertex_index]
        layer.data[loop.index].uv = (float(u), 1 - float(v))
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    obj.data.materials.append(materials[material])
    for poly in mesh.polygons:
        poly.use_smooth = True
    if keys:
        obj.shape_key_add(name='Basis')
        for key, values in keys.items():
            block = obj.shape_key_add(name=key)
            block.data.foreach_set('co', blender_coords(values).astype('f').ravel())
    if subdiv:
        mod = obj.modifiers.new('Portrait surface', 'SUBSURF')
        mod.subdivision_type = 'CATMULL_CLARK'
        mod.levels = mod.render_levels = subdiv
    obj['material_role'] = material
    objects.append(obj)
    return obj


body_points = body_indices = body_uv = None
for source in doc['meshes']:
    names = source['extras']['targetNames']
    for prim_index, primitive in enumerate(source['primitives']):
        points = accessor(primitive['attributes']['POSITION']).astype(float)
        uv = accessor(primitive['attributes']['TEXCOORD_0'])
        ix = accessor(primitive['indices']).reshape(-1, 3)
        targets = {name: accessor(primitive['targets'][names.index(name)]['POSITION'])
                   for name in set(PRESET) | {prefix + suffix for prefix, _ in CONTROLS.values() for suffix in ['_decr', '_incr']}}
        for key, weight in PRESET.items():
            points += targets[key] * weight
        # Register the portrait once. User morphs then share the same smooth field.
        for i in np.where(points[:,1]>1.40)[0]:
            neighbors=face_tree.find_n(points[i],8)
            weights=np.array([1/max(distance,.003)**2 for _,_,distance in neighbors])
            change=np.array([face_delta[index] for _,index,_ in neighbors])
            points[i]+=np.average(change,axis=0,weights=weights)*smooth(1.40,1.47,points[i,1])
        positions = fitted(points)
        keys = {field + suffix: fitted(points + targets[prefix + target] * scale)
                for field, (prefix, scale) in CONTROLS.items()
                for suffix, target in [('_min', '_decr'), ('_max', '_incr')]}
        material = doc['materials'][primitive['material']]['name'].lower()
        if material == 'iris':
            # Enlarge the brown iris within the eyeball, keeping the orbital fit.
            for side in [-1,1]:
                mask=np.sign(positions[:,0])==side
                centre=positions[mask].mean(axis=0)
                positions[mask,:2]=centre[:2]+(positions[mask,:2]-centre[:2])*1.22
                for key in keys.values():
                    c=key[mask].mean(axis=0)
                    key[mask,:2]=c[:2]+(key[mask,:2]-c[:2])*1.22
        if source['name'] == 'base':
            body_points, body_indices, body_uv = positions, ix, uv
            # Retain hands below the waist; existing legs retain their cloth chart.
            keep = ((positions[:, 1] > 3.92) | (abs(positions[:, 0]) > .90))
            faces = ix[keep[ix].all(axis=1)]
            used, remap = np.unique(faces, return_inverse=True)
            mesh_object('upper', positions[used], remap, uv[used], 'skin', {k: v[used] for k, v in keys.items()}, 1)
            # New toes/instep; ankle fitting uses the live simulator's leg centres.
            feet = points[:, 1] < .095
            faces = ix[feet[ix].all(axis=1)]
            used, remap = np.unique(faces, return_inverse=True)
            foot = points[used].copy()
            for side in [-1,1]:
                mask = np.sign(foot[:,0]) == side
                ankle = mask & (foot[:,1] > .06)
                center = np.median(foot[ankle,0])
                foot[mask,0] = side*.47+(foot[mask,0]-center)*3.4
            foot[:, 1] = foot[:, 1] * 4.3 - .32
            foot[:, 2] = (foot[:, 2] - .12) * 3.4 - .06
            mesh_object('feet', foot, remap, uv[used], 'skin', subdiv=1)
        else:
            mesh_object(material, positions, ix, uv, material, keys, 1 if material in ['eye', 'iris', 'cornea'] else 0)

# Independent fitted garment surfaces; the shader cuts a smooth sweetheart edge.
for name, role, region in [
    ('bodice', 'bodice', (body_points[:, 1] > 3.95) & (body_points[:, 1] < 5.94) & (abs(body_points[:, 0]) < .82)),
    ('sleeves', 'sheer', (body_points[:, 1] > 4.74) & (body_points[:, 1] < 5.82) & (abs(body_points[:, 0]) > .70))]:
    faces = body_indices[region[body_indices].all(axis=1)]
    used, remap = np.unique(faces, return_inverse=True)
    points = body_points[used].copy()
    points[:, 0] *= 1.025
    points[:, 2] += np.where(points[:, 2] > -.04, .022, -.022)
    garment = mesh_object(name, points, remap, body_uv[used] * [5, 6], role, subdiv=1)
    if name == 'bodice':
        soften = garment.modifiers.new('Fabric smoothing','SMOOTH')
        soften.factor = .8
        soften.iterations = 5


def ribbon(name, paths, widths, material):
    verts, uv, faces = [], [], []
    for path, width in zip(paths, widths):
        path = np.asarray(path)
        for i, p in enumerate(path):
            tangent = path[min(i + 1, len(path) - 1)] - path[max(i - 1, 0)]
            outward = p - np.array([0, 7.03, -.08]) if material == 'hair' else np.array([0, 0, 1])
            across = np.cross(tangent, outward)
            across /= max(np.linalg.norm(across), 1e-8)
            t = i / (len(path) - 1)
            taper = max(.08, math.sin(math.pi * (.06 + .90 * t)) ** .35) if material == 'hair' else 1
            off = across * width * taper * .5
            start = len(verts)
            verts.extend([p - off, p + off])
            uv.extend([(0, t), (1, t)])
            if i:
                faces.extend([(start - 2, start, start - 1), (start - 1, start, start + 1)])
    return mesh_object(name, verts, faces, uv, material)


def bezier(points, count=30):
    a, b, c, d = map(np.asarray, points)
    return [a * (1-t)**3 + 3*b*t*(1-t)**2 + 3*c*t*t*(1-t) + d*t**3 for t in np.linspace(0, 1, count)]


# Swept scalp locks with an irregular centre part and a low folded chignon.
paths, widths = [], []
for side in [-1, 1]:
    for j in range(55):
        a = j / 54
        theta = side * (.035 + a * math.pi)
        start_phi = .96 + .65 * smooth(.2, 1.6, abs(theta))
        path = []
        for t in np.linspace(0, 1, 35):
            phi = start_phi * (1 - t) + .18 * math.sin(math.pi * t)
            th = theta + side * .42 * math.sin(math.pi * t)
            x = .388 * math.sin(phi) * math.sin(th)
            y = 6.98 + .64 * math.cos(phi)
            z = -.035 + .40 * math.sin(phi) * math.cos(th)
            # Lift alternating locks very slightly for visible swept strands.
            y += .014 * math.sin(j * 2.1) * math.sin(math.pi * t)
            path.append([x, y, z])
        paths.append(path); widths.append(.060)
    for j in range(38):
        a = j / 37
        path = []
        for t in np.linspace(0, 1, 35):
            th = a * math.pi * 2 + t * 4.6
            path.append([side * (.09 + .21 * math.cos(th)) * (1 - .14*t),
                6.98 + .27 * math.sin(th), -.39 - .16 * math.sin(math.pi * t)])
        paths.append(path); widths.append(.055)
    for j in range(12):
        a = j / 11
        paths.append(bezier([[side*(.29 + a*.06), 7.27-a*.08, .27],
            [side*(.39+a*.02), 6.97, .38], [side*(.25+a*.06), 6.61, .37],
            [side*(.37+a*.04), 6.33+a*.12, .17]]))
        widths.append(.0015 + .003 * math.sin(a*math.pi))
ribbon('updo', paths, widths, 'hair')

# Derive the opaque hair foundation from the actual head, so profile/back
# views cannot expose skin through an approximate ellipsoidal cap.
hairline=6.53+.36*smooth(-.08,.15,body_points[:,2])
cap=(body_points[:,1]>hairline)&~((abs(body_points[:,0])>.34)&(body_points[:,1]<6.75))
faces=body_indices[cap[body_indices].all(axis=1)]
used,remap=np.unique(faces,return_inverse=True)
cap_points=body_points[used].copy()
cap_points[:,0]*=1.025
cap_points[:,2]=-.10+(cap_points[:,2]+.10)*1.045
cap_points[:,1]+=.012
cap_uv=np.column_stack([np.arctan2(cap_points[:,0],cap_points[:,2]+.10)/math.tau*24,
    (7.17-cap_points[:,1])/.65])
mesh_object('scalp',cap_points,remap,cap_uv,'scalp',subdiv=1)

# Thin jewelled shoulder straps.
straps = []
for side in [-1, 1]:
    straps.append(bezier([[side*.40,5.38,.32],[side*.48,5.78,.05],[side*.49,5.84,-.20],[side*.43,5.35,-.40]]))
ribbon('straps', straps, [.028,.028], 'silver')
strap_obj=objects[-1]
for v in strap_obj.data.vertices:
    x,y=v.co.x,v.co.z
    distances=(body_points[:,0]-x)**2+(body_points[:,1]-y)**2
    nearby=body_points[distances<distances.min()+.0015]
    front=-v.co.y>-.10
    z=(nearby[:,2].max()+.014) if front else (nearby[:,2].min()-.014)
    v.co.y=-z


def gems(name, centres, scales, material):
    verts, faces, uvs = [], [], []
    for centre, scale in zip(centres, scales):
        for row in range(7):
            ph = math.pi * row/6
            for col in range(9):
                th = math.tau * col/8
                verts.append(np.asarray(centre) + np.asarray(scale) * [math.sin(ph)*math.cos(th), math.cos(ph), math.sin(ph)*math.sin(th)])
                uvs.append([col/8,row/6])
                if row and col:
                    k=len(verts)-1
                    faces.extend([(k-10,k-1,k-9),(k-1,k,k-9)])
    return mesh_object(name, verts, faces, uvs, material)


centres, scales = [], []
for side in [-1, 1]:
    for j in range(10):
        centres.append([side*(.355+.028*math.sin(j*2.4)), 6.77-j*.025, .045+.016*math.sin(j)])
        scales.append([.012 if j<2 else .018,.018,.010])
    centres.append([side*.357,6.48,.045]);scales.append([.028,.055,.016])
gems('earrings', centres, scales, 'silver')
centres, scales = [], []
for j in range(38):
    a = j / 37 * math.tau*2.7
    centres.append([-.355-.05*math.sin(a), 7.12+.25*math.cos(a), -.17+.09*math.sin(a*1.7)])
    scales.append([.018,.030,.013])
gems('hairpin', centres, scales, 'silver')

# Reusable long boot shells are fitted to legPoint by the browser at load.
verts, uv, faces = [], [], []
for side in [-1, 1]:
    start = len(verts)
    for row in range(45):
        y = row/44 * 1.90
        for col in range(65):
            theta = (col/64-.5)*math.tau
            verts.append([side*(.47+.15*math.sin(theta)), y, .15*math.cos(theta)])
            uv.append([col/64,row/44])
            if row and col:
                k=len(verts)-1
                faces.extend([(k-66,k-1,k-65),(k-1,k,k-65)])
boot = mesh_object('boots', verts, faces, uv, 'boots')
for obj in objects:
    if obj.name in ['updo','hairpin','earrings']:
        for v in obj.data.vertices:
            v.co.z -= .36
            if obj.name == 'updo' and v.co.z > 6.91:
                v.co.x *= 1.12
                v.co.z = 6.91+(v.co.z-6.91)*.76

# Closed toe boxes and slender heels; the ankle matches the runtime boot shell.
verts, uv, faces = [], [], []
for side in [-1,1]:
    for row in range(25):
        t=row/24
        y=-.30+t*.40
        zc=.13*(1-t)-.07*t
        rx=.145*(1-t)+.115*t
        rz=.34*(1-t)+.13*t
        if t<.12:
            rx*=.94+.06*t/.12
        for col in range(65):
            a=math.tau*col/64
            verts.append([side*.47+rx*math.sin(a),y,zc+rz*math.cos(a)])
            uv.append([col/64,t])
            if row and col:
                k=len(verts)-1;faces.extend([(k-66,k-65,k-1),(k-1,k-65,k)])
shoe=mesh_object('boot-shoes',verts,faces,uv,'boots')

# Mesh export shares exactly the surface used in the editable Blender scene.
chunks, parts, offset = [], {}, 0


def append(values, dtype='<f4'):
    global offset
    values = np.asarray(values, dtype=dtype)
    raw = values.tobytes()
    result = {'offset': offset, 'length': values.size}
    chunks.append(raw);offset += len(raw)
    return result


def evaluated(obj, topology=None, key_name=None):
    temporary = None
    if obj.data.shape_keys:
        # Evaluate explicit coordinates: shape-key cache invalidation differs
        # across Blender versions when many targets are switched headlessly.
        block=obj.data.shape_keys.key_blocks[key_name or 'Basis']
        coords=np.empty(len(block.data)*3,dtype=np.float32)
        block.data.foreach_get('co',coords)
        temporary=obj.copy()
        temporary.data=obj.data.copy()
        bpy.context.collection.objects.link(temporary)
        temporary.shape_key_clear()
        temporary.data.vertices.foreach_set('co',coords)
        obj=temporary
    obj.data.update()
    obj.update_tag(refresh={'DATA'})
    bpy.context.view_layer.update()
    evaluated = obj.evaluated_get(bpy.context.evaluated_depsgraph_get())
    mesh = evaluated.to_mesh()
    mesh.calc_loop_triangles()
    co = np.empty(len(mesh.vertices)*3,dtype=np.float32)
    mesh.vertices.foreach_get('co',co)
    co=co.reshape(-1,3)
    co = np.column_stack([co[:, 0], co[:, 2], -co[:, 1]])
    if topology is None:
        loops=np.empty(len(mesh.loop_triangles)*3,dtype=np.int32)
        mesh.loop_triangles.foreach_get('loops',loops)
        vertex_ids=np.empty(len(mesh.loops),dtype=np.int32)
        mesh.loops.foreach_get('vertex_index',vertex_ids)
        ids=vertex_ids[loops]
    else:
        loops, ids = topology
    normals=np.empty(len(mesh.corner_normals)*3,dtype=np.float32)
    mesh.corner_normals.foreach_get('vector',normals)
    normals=normals.reshape(-1,3)[loops]
    normals = np.column_stack([normals[:, 0], normals[:, 2], -normals[:, 1]])
    uv=np.empty(len(mesh.uv_layers.active.data)*2,dtype=np.float32)
    mesh.uv_layers.active.data.foreach_get('uv',uv)
    uv=uv.reshape(-1,2)[loops]
    uv[:, 1] = 1-uv[:, 1]
    evaluated.to_mesh_clear()
    if temporary:
        data=temporary.data
        bpy.data.objects.remove(temporary,do_unlink=True)
        bpy.data.meshes.remove(data)
    return co[ids], normals, uv, (loops, ids)


for obj in objects:
    pos, normal, uv, topology = evaluated(obj)
    # Indexed triangle-corner export retains UV boundaries and smooth normals.
    combined = np.column_stack([pos,normal,uv]).astype('<f4')
    _, unique, inverse = np.unique(combined,axis=0,return_index=True,return_inverse=True)
    part = {'material':obj['material_role'],'position':append(pos[unique]),
        'normal':append(normal[unique]),'uv':append(uv[unique]),'index':append(inverse,'<u4'), 'morphs':{}}
    if obj.data.shape_keys:
        key_names = [k.name for k in obj.data.shape_keys.key_blocks][1:]
        for key_name in key_names:
            for block in obj.data.shape_keys.key_blocks:
                block.value = 1 if block.name == key_name else 0
            # Triangulation can choose a different quad diagonal after a morph.
            # Reuse the neutral corner/vertex mapping for every exported delta.
            p,n,_,_ = evaluated(obj, topology, key_name)
            dp, dn = p[unique]-pos[unique], n[unique]-normal[unique]
            if obj.name == 'upper':
                fade = smooth(5.98,6.15,pos[unique,1])
                dp *= fade[:,None]
                dn *= fade[:,None]
            part['morphs'][key_name]={'position':append(dp),'normal':append(dn)}
        for block in obj.data.shape_keys.key_blocks:
            block.value=0
    parts[obj.name]=part
    print(f'PART {obj.name}: {len(unique)} vertices, {len(inverse)//3} triangles',flush=True)
(OUT / 'portrait.bin').write_bytes(b''.join(chunks))
(OUT / 'portrait.json').write_text(json.dumps({'version':1,'sourceSha256':hashlib.sha256(raw).hexdigest(),
    'preset':PRESET,'parts':parts,'materials':material_info['materials']},indent=2),encoding='utf-8')
for obj in bpy.data.objects:
    obj.select_set(obj.type=='MESH')
bpy.ops.file.pack_all()
bpy.ops.wm.save_as_mainfile(filepath=str(OUT / 'portrait.blend'),compress=True)
print(f'PORTRAIT PASS: {len(parts)} parts; {offset} binary bytes; editable Blender source saved',flush=True)
