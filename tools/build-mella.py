"""Blender --background --factory-startup --python tools/build-mella.py.

Read the two user-supplied ZIPs directly. Preserve Genesis topology and Mella's
authored morphs; fit only the pose and world scale for the existing cloth scene.
"""
import gzip
import hashlib
import json
import math
import runpy
import zipfile
from pathlib import Path

import bpy
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / 'assets/mella'
downloads = Path.home() / 'Downloads'
paths = [downloads / 'IM00042071-01_Genesis8FemaleStarterEssentials.zip',
         downloads / 'nc - mella hirusina for genesis 8 female.zip']
base, mella = [zipfile.ZipFile(p) for p in paths]
source_hashes = {p.name: hashlib.file_digest(p.open('rb'), 'sha256').hexdigest() for p in paths}


def read(archive, suffix):
    name = next(n for n in archive.namelist() if n.endswith(suffix))
    raw = archive.read(name)
    return json.loads(gzip.decompress(raw) if raw[:2] == b'\x1f\x8b' else raw)


def smooth(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def coords(p):
    return np.column_stack((p[:, 0], -p[:, 2], p[:, 1]))


doc = read(base, '/Female/Genesis8Female.dsf')
geo = doc['geometry_library'][0]
original = np.array(geo['vertices']['values'], dtype=float)
assert len(original) == 16556
morphed = original.copy()
morphs = {}
nodes = {n['id']: n for n in doc['node_library']}
centers = {k: np.array([v['value'] for v in n['center_point']], dtype=float) for k, n in nodes.items()}
for label in ['Body', 'Head']:
    modifier = read(mella, '/Mella Hirusina ' + label + '.dsf')['modifier_library'][0]
    assert modifier['morph']['vertex_count'] == len(original)
    delta = np.array(modifier['morph']['deltas']['values'])
    field = np.zeros_like(original)
    field[delta[:, 0].astype(int)] = delta[:, 1:]
    morphed += field
    morphs[label] = field
    for formula in modifier.get('formulas', []):
        output = formula['output']
        if '?center_point/' in output:
            bone = output.split(':')[0]
            axis = 'xyz'.index(output[-1])
            centers[bone][axis] += formula['operations'][1]['val']

# Use the original skin weights for a relaxed arm pose, retaining hand anatomy.
weights = {j['node'][1:]: j['node_weights']['values'] for j in doc['modifier_library'][0]['skin']['joints']}
posed = morphed.copy()
for side, bone, angle in [(1, 'lShldr', 32), (-1, 'rShldr', 32), (1, 'lThigh', 7), (-1, 'rThigh', 7)]:
    descendants = {bone}
    for _ in range(len(nodes)):
        descendants.update(k for k, n in nodes.items() if n.get('parent', '')[1:] in descendants)
    w = np.zeros(len(original))
    for joint in descendants:
        for i, value in weights.get(joint, []):
            w[i] += value
    a = -side * math.radians(angle)
    r = np.array([[math.cos(a), -math.sin(a), 0], [math.sin(a), math.cos(a), 0], [0, 0, 1]])
    rotated = (morphed - centers[bone]) @ r.T + centers[bone]
    posed += (rotated - morphed) * np.clip(w, 0, 1)[:, None]


def world(p):
    return p * .042 + [0, -.4, .084]


points = world(posed)
groups = geo['polygon_material_groups']['values']
skin_groups = {'Torso', 'Face', 'Lips', 'Ears', 'Legs', 'EyeSocket', 'Arms', 'Fingernails', 'Toenails'}
tiles = {'Face': 0, 'Lips': 0, 'Ears': 0, 'EyeSocket': 0, 'Torso': 1,
         'Legs': 2, 'Toenails': 2, 'Arms': 3, 'Fingernails': 3}
faces = [f[2:] for f in geo['polylist']['values']]
face_groups = [groups[f[1]] for f in geo['polylist']['values']]
eye_vertices = sorted({v for f, group in zip(faces, face_groups) if group == 'Irises' for v in f})
eye_centers = [points[[i for i in eye_vertices if points[i, 0] * side > 0]].mean(0) for side in [-1, 1]]


def controls(p):
    """Small local edits around Mella, shared by skin, eyes, brows and lashes."""
    x, y, z = p.T
    front = smooth(-.08, .16, z)
    jaw = np.zeros_like(p)
    jaw[:, 0] = x * .10 * np.exp(-((y - 6.37) / .20) ** 2) * smooth(6.12, 6.25, y)
    eyes = np.zeros_like(p)
    for center in eye_centers:
        weight = np.exp(-((x - center[0]) / .16) ** 4 - ((y - center[1]) / .12) ** 4) * front
        eyes[:, 1] += (y - center[1]) * .16 * weight
    nose = np.zeros_like(p)
    nose[:, 2] = .032 * np.exp(-(x / .105) ** 4 - ((y - 6.64) / .16) ** 4) * front
    lips = np.zeros_like(p)
    lip_weight = np.exp(-(x / .14) ** 4 - ((y - 6.44) / .085) ** 4) * front
    lips[:, 1] = (y - 6.44) * .20 * lip_weight
    lips[:, 2] = .014 * lip_weight
    return {key + suffix: p + delta * sign for key, delta in [('jaw', jaw), ('eyes', eyes), ('nose', nose), ('lips', lips)]
            for suffix, sign in [('_min', -1), ('_max', 1)]}


# Reuse the existing independently editable hair, jewellery and boot objects.
bpy.ops.wm.open_mainfile(filepath=str(ROOT / 'assets/portrait/portrait.blend'))
bpy.context.preferences.filepaths.save_version = 0
retain = {'updo', 'hairpin', 'earrings', 'boots', 'boot-shoes'}
for obj in list(bpy.data.objects):
    if obj.name not in retain:
        bpy.data.objects.remove(obj, do_unlink=True)
objects = list(bpy.data.objects)
materials = {m.name: m for m in bpy.data.materials}
material_info = json.loads((OUT / 'materials.json').read_text())['materials']
for item in material_info:
    mat = materials.get(item['name']) or bpy.data.materials.new(item['name'])
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes.get('Principled BSDF')
    bsdf.inputs['Roughness'].default_value = item['roughness']
    tex = mat.node_tree.nodes.new('ShaderNodeTexImage')
    tex.image = bpy.data.images.load(str(OUT / item['colorMap']))
    mat.node_tree.links.new(tex.outputs['Color'], bsdf.inputs['Base Color'])
    if item['name'] == 'eyelash':
        mat.node_tree.links.new(tex.outputs['Alpha'], bsdf.inputs['Alpha'])
    materials[item['name']] = mat
pupil_material = bpy.data.materials.new('Mella pupil')
pupil_material.use_nodes = True
pupil_material.node_tree.nodes.get('Principled BSDF').inputs['Base Color'].default_value = (0, 0, 0, 1)
materials['pupil'] = pupil_material
cornea = materials['cornea'].node_tree.nodes.get('Principled BSDF')
cornea.inputs['Base Color'].default_value = (1, 1, 1, 1)
cornea.inputs['Transmission Weight'].default_value = 0
cornea.inputs['Alpha'].default_value = .08
cornea.inputs['IOR'].default_value = 1.38
materials['cornea'].surface_render_method = 'BLENDED'


def mesh_object(name, p, polygons, loop_uv, role, keys=None, subdiv=1):
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(coords(p).tolist(), [], polygons)
    mesh.update()
    layer = mesh.uv_layers.new(name='UVMap')
    layer.data.foreach_set('uv', np.asarray(loop_uv, dtype='f').ravel())
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    mesh.materials.append(materials[role])
    for poly in mesh.polygons:
        poly.use_smooth = True
    if keys:
        obj.shape_key_add(name='Basis')
        for key, values in keys.items():
            block = obj.shape_key_add(name=key)
            block.value = 0
            block.data.foreach_set('co', coords(values).astype('f').ravel())
    if subdiv:
        mod = obj.modifiers.new('Genesis Catmull-Clark', 'SUBSURF')
        mod.levels = mod.render_levels = subdiv
    obj['material_role'] = role
    objects.append(obj)
    return obj


uv_set = read(base, '/Female/UV Sets/DAZ 3D/Base/Base Female.dsf')['uv_set_library'][0]
uvs = np.array(uv_set['uvs']['values'])
seams = {(f, v): u for f, v, u in uv_set['polygon_vertex_indices']}
loops = []
for i, (face, group) in enumerate(zip(faces, face_groups)):
    uv = uvs[[seams.get((i, v), v) for v in face]].copy()
    uv[:, 0] -= math.floor(uv[:, 0].min() + .001)
    if group in tiles:
        tile = tiles[group]
        uv[:, 0] = (uv[:, 0] + tile % 2) / 2
        uv[:, 1] = (uv[:, 1] + 1 - tile // 2) / 2
    loops.append(uv)


def region(name, mask, role, keys=True, offset=0, subdiv=1):
    ids = [i for i, keep in enumerate(mask) if keep]
    used = np.unique([v for i in ids for v in faces[i]])
    remap = {v: i for i, v in enumerate(used)}
    p = points[used].copy()
    if offset:
        p[:, 0] *= 1.02
        p[:, 2] += np.where(p[:, 2] > -.04, offset, -offset)
    uv = np.concatenate([loops[i] for i in ids])
    if role in ('bodice', 'sheer'):
        uv *= [6, 8]
    return mesh_object(name, p, [[remap[v] for v in faces[i]] for i in ids], uv, role, controls(p) if keys else None, subdiv)


is_skin = np.array([g in skin_groups for g in face_groups])
# Keep the complete skin as one connected surface, including ankles and toes.
# The feet subset supplies only the separate stocking overlay in the viewer.
region('upper', is_skin, 'skin')
region('feet', is_skin & np.array([max(points[f, 1]) < .08 for f in faces]), 'skin', False)
for name, group, role in [('eye', 'Sclera', 'eye'), ('iris', 'Irises', 'iris'), ('pupil', 'Pupils', 'pupil'),
                           ('cornea', 'Cornea', 'cornea'), ('moisture', 'EyeMoisture', 'cornea'),
                           ('teeth', 'Teeth', 'teeth'), ('mouth', 'Mouth', 'teeth')]:
    region(name, [g == group for g in face_groups], role)
arm_groups = {'lShoulder', 'rShoulder', 'lForearm', 'rForearm'}
regions = geo['polygon_groups']['values']
torso_groups = {'lPectoral', 'rPectoral', 'ChestUpper', 'Chest', 'AbdomenUpper', 'Abdomen', 'Hip', 'lCollar', 'rCollar'}
bodice = region('bodice', [regions[f[0]] in torso_groups and all(3.78 < points[v, 1] < 5.94 for v in f[2:]) for f in geo['polylist']['values']], 'bodice', False, .028)
# Subdivision shrinks the cropped garment at the armholes and side seams.
# Fit its evaluated surface after subdivision so it stays outside the skin.
fit = bodice.modifiers.new('Mella garment clearance', 'SHRINKWRAP')
fit.target = bpy.data.objects['upper']
fit.wrap_method = 'NEAREST_SURFACEPOINT'
fit.wrap_mode = 'ABOVE_SURFACE'
fit.offset = .022
# In narrow armpits the outward offset can enter the opposing arm surface.
# Bake the fitted mesh, then correct only those points against the final skin.
bpy.context.view_layer.update()
depsgraph = bpy.context.evaluated_depsgraph_get()
bodice.data = bpy.data.meshes.new_from_object(bodice.evaluated_get(depsgraph))
bodice.modifiers.clear()
skin_surface = BVHTree.FromObject(bpy.data.objects['upper'], depsgraph)
for vertex in bodice.data.vertices:
    surface, normal, _, _ = skin_surface.find_nearest(vertex.co)
    if (vertex.co - surface).dot(normal) < .001:
        vertex.co = surface + normal * .001
bodice.data.update()
region('sleeves', [regions[f[0]] in arm_groups for f in geo['polylist']['values']], 'sheer', False, .020)
region('scalp', is_skin & np.array([all(points[v, 1] > 6.53 + .47 * smooth(-.08, .20, points[v, 2]) for v in f) for f in faces]), 'scalp', False, .012)

# Smooth straps follow the new shoulder surface, without per-vertex runtime snapping.
strap_points, strap_faces, strap_uv = [], [], []
surface_tree = BVHTree.FromPolygons(points.tolist(), [f for f, group in zip(faces, face_groups) if group in skin_groups])
for side in [-1, 1]:
    start = len(strap_points)
    for row, t in enumerate(np.linspace(0, 1, 65)):
        target = Vector((side * .43, 5.36 + .50 * math.sin(math.pi * t), .43 * math.cos(math.pi * t) - .04))
        nearest, normal, _, _ = surface_tree.find_nearest(target)
        center = np.array(nearest) + np.array(normal) * .035
        for col in [-1, 1]:
            strap_points.append(center + [side * col * .014, 0, 0])
            strap_uv.append([(col + 1) / 2, t])
        if row:
            k = start + row * 2
            strap_faces.append([k - 2, k, k + 1, k - 1])
mesh_object('straps', np.array(strap_points), strap_faces, [strap_uv[v] for face in strap_faces for v in face], 'silver', subdiv=1)

# Daz auto-follow for separate lashes/brows, projected onto the source surface.
triangles = [(f[0], f[i], f[i + 1]) for f in faces for i in range(1, len(f) - 1)]
bvh = BVHTree.FromPolygons(original.tolist(), triangles, all_triangles=True)
for name, archive, suffix, uv_suffix in [
    ('eyelash', base, '/Female Eyelashes/Genesis8FemaleEyelashes.dsf', '/Female Eyelashes/UV Sets/DAZ 3D/Base/Basic Female.dsf'),
    ('eyebrow', mella, '/Mella Hirusina Eyebrows_52800.dsf', '/Mella Hirusina Eyebrows/UV Sets/Nara Creations/Base/default.dsf')]:
    g = read(archive, suffix)['geometry_library'][0]
    p = np.array(g['vertices']['values'], dtype=float)
    followed = p.copy()
    for i, v in enumerate(p):
        nearest, _, face_id, _ = bvh.find_nearest(Vector(v))
        ids = triangles[face_id]
        a, b, c = original[list(ids)]
        weights2 = np.linalg.lstsq(np.column_stack((b - a, c - a)), np.array(nearest) - a, rcond=None)[0]
        w = np.array([1 - weights2.sum(), *weights2])
        followed[i] += w @ (morphed - original)[list(ids)]
    u = read(archive, uv_suffix)['uv_set_library'][0]
    seam = {(f, v): k for f, v, k in u['polygon_vertex_indices']}
    polygons = [f[2:] for f in g['polylist']['values']]
    uv = [u['uvs']['values'][seam.get((i, v), v)] for i, face in enumerate(polygons) for v in face]
    fitted = world(followed)
    mesh_object(name, fitted, polygons, uv, name, controls(fitted), 1 if name == 'eyelash' else 0)

# Keep a complete, native-topology source with the exact two authored deltas.
source = mesh_object('Mella complete source', original * .01, faces, np.concatenate(loops), 'skin',
                     {label: (original + delta) * .01 for label, delta in morphs.items()})
source.data.shape_keys.key_blocks['Body'].value = 1
source.data.shape_keys.key_blocks['Head'].value = 1
source_roles = {'Sclera': 'eye', 'Irises': 'iris', 'Pupils': 'pupil', 'Cornea': 'cornea',
                'EyeMoisture': 'cornea', 'Teeth': 'teeth', 'Mouth': 'teeth'}
source_materials = ['skin', 'eye', 'iris', 'pupil', 'cornea', 'teeth']
for role in source_materials[1:]:
    source.data.materials.append(materials[role])
for polygon, group in zip(source.data.polygons, face_groups):
    polygon.material_index = source_materials.index(source_roles.get(group, 'skin'))
source['source_archives'] = json.dumps(source_hashes)
source.hide_render = True
source.hide_set(True)
objects.remove(source)

# Cross-sections of the complete source drive clothes/colliders, never the body.
lower_faces = [f for f, group in zip(faces, face_groups) if group in {'Torso', 'Legs', 'Toenails'} and max(points[f, 1]) < 4.8]
lower_bvh = BVHTree.FromPolygons(points.tolist(), lower_faces)
lower_points = points[sorted({v for f in lower_faces for v in f})]
sections = {'rows': 257, 'columns': 64, 'height': 4.4, 'legs': [], 'torso': []}


def convex_ring(points2):
    ordered = sorted(set(map(tuple, points2)))
    def half(sequence):
        hull = []
        for p in sequence:
            while len(hull) >= 2:
                a, b = hull[-2:]
                if (b[0]-a[0])*(p[1]-a[1])-(b[1]-a[1])*(p[0]-a[0]) > 0:
                    break
                hull.pop()
            hull.append(p)
        return hull[:-1]
    return np.array(half(ordered) + half(ordered[::-1]))


for y in np.linspace(0, 4.4, 257):
    rings = []
    for side in [-1, 1, 0]:
        # Exclude hands/forearms when measuring the hip and waist.
        selected = lower_points[abs(lower_points[:, 1] - y) < .06]
        if side:
            selected = selected[selected[:, 0] * side > .02]
        center = (selected.min(0) + selected.max(0)) / 2
        center[1] = y
        if side == 0:
            center[0] = 0
            hull = convex_ring(selected[:, [0, 2]]) - center[[0, 2]]
        radius = []
        for theta in np.linspace(-math.pi, math.pi, 65):
            direction = Vector((math.sin(theta), 0, math.cos(theta)))
            if side == 0:
                # A skirt spans the gap between the legs. Use its convex
                # support envelope rather than a ray through that gap.
                dx, dz = math.sin(theta), math.cos(theta)
                distances = []
                for a, b in zip(hull, np.roll(hull, -1, axis=0)):
                    ex, ez = b - a
                    det = dx * ez - dz * ex
                    if abs(det) > 1e-10:
                        r = (a[0] * ez - a[1] * ex) / det
                        t = (a[0] * dz - a[1] * dx) / det
                        if r > 0 and 0 <= t <= 1:
                            distances.append(r)
                radius.append(float(max(distances)))
                continue
            hit, _, _, distance = lower_bvh.ray_cast(Vector(center), direction, 2.5)
            if hit is None:
                # Torso rings are only consumed above the crotch; low torso
                # rays cross the gap, so use the outer reverse intersection.
                hit, _, _, distance = lower_bvh.ray_cast(Vector(center) + direction * 2.5, -direction, 2.5)
                distance = 2.5 - distance if hit is not None else .05
            radius.append(float(distance))
        rings.append([float(center[0]), float(center[2]), radius])
    sections['legs'].append(rings[:2])
    sections['torso'].append(rings[2])
(OUT / 'fit-sections.json').write_text(json.dumps(sections), encoding='utf-8')

# Fit the legacy updo foundation and ornaments to the new head dimensions.
for obj in objects:
    if obj.name in ('updo', 'hairpin'):
        for v in obj.data.vertices:
            v.co.x *= 1.08
            v.co.y -= .065
    if obj.name == 'earrings':
        for v in obj.data.vertices:
            v.co.z += .28
            v.co.x *= 1.08

chunks, parts, offset = [], {}, 0


def append(a, dtype='<f4'):
    global offset
    a = np.asarray(a, dtype=dtype)
    entry = {'offset': offset, 'length': a.size}
    chunks.append(a.tobytes())
    offset += a.nbytes
    return entry


def evaluate(obj, topology=None, key=None):
    temporary = obj.copy()
    temporary.data = obj.data.copy()
    bpy.context.collection.objects.link(temporary)
    if temporary.data.shape_keys:
        values = np.array([p.co[:] for p in temporary.data.shape_keys.key_blocks[key or 'Basis'].data], dtype='f')
        temporary.shape_key_clear()
        temporary.data.vertices.foreach_set('co', values.ravel())
    temporary.data.update()
    bpy.context.view_layer.update()
    evaluated = temporary.evaluated_get(bpy.context.evaluated_depsgraph_get())
    mesh = evaluated.to_mesh()
    mesh.calc_loop_triangles()
    if topology is None:
        # Genesis lashes contain collapsed polygons; omit their zero-area triangles.
        valid_triangles = [t for t in mesh.loop_triangles if t.area > 1e-12
                           and all(mesh.corner_normals[i].vector.length > .5 for i in t.loops)]
        loop_ids = np.array([l for t in valid_triangles for l in t.loops])
        ids = np.array([mesh.loops[i].vertex_index for i in loop_ids])
    else:
        loop_ids, ids = topology
    p = np.array([v.co[:] for v in mesh.vertices])[ids]
    n = np.array([v.vector[:] for v in mesh.corner_normals])[loop_ids]
    uv = np.array([v.uv[:] for v in mesh.uv_layers.active.data])[loop_ids]
    p = np.column_stack((p[:, 0], p[:, 2], -p[:, 1]))
    n = np.column_stack((n[:, 0], n[:, 2], -n[:, 1]))
    uv[:, 1] = 1 - uv[:, 1]
    evaluated.to_mesh_clear()
    mesh_data = temporary.data
    bpy.data.objects.remove(temporary, do_unlink=True)
    bpy.data.meshes.remove(mesh_data)
    return p, n, uv, (loop_ids, ids)


# Put the torso first; the existing shoulder straps use it as their fit surface.
objects.sort(key=lambda o: o.name != 'upper')
for obj in objects:
    p, n, uv, topology = evaluate(obj)
    _, unique, inverse = np.unique(np.column_stack((p, n, uv)).astype('f'), axis=0, return_index=True, return_inverse=True)
    part = {'material': obj['material_role'], 'position': append(p[unique]), 'normal': append(n[unique]),
            'uv': append(uv[unique]), 'index': append(inverse, '<u4'), 'morphs': {}}
    if obj.data.shape_keys:
        for block in list(obj.data.shape_keys.key_blocks)[1:]:
            q, qn, _, _ = evaluate(obj, topology, block.name)
            if obj.name == 'eyelash':
                # Thin overlapping lash cards lose smooth normals under tiny
                # float32 edits. Transform valid rest normals by the same face
                # field's inverse-transpose Jacobian instead of re-averaging.
                center = controls(p)[block.name]
                jacobian = np.stack([(controls(p + axis * 1e-4)[block.name] - center) / 1e-4 for axis in np.eye(3)], axis=2)
                qn = np.linalg.solve(jacobian.transpose(0, 2, 1), n[:, :, None])[:, :, 0]
                qn /= np.linalg.norm(qn, axis=1)[:, None]
            part['morphs'][block.name] = {'position': append(q[unique] - p[unique]), 'normal': append(qn[unique] - n[unique])}
    parts[obj.name] = part
    print(f'PART {obj.name}: {len(unique)} vertices, {len(inverse) // 3} triangles', flush=True)
(OUT / 'portrait.bin').write_bytes(b''.join(chunks))
(OUT / 'portrait.json').write_text(json.dumps({'version': 2, 'character': 'Mella Hirusina', 'sourceArchives': source_hashes,
    'sourceVertexCount': len(original), 'fullBody': True, 'mellaWeights': {'Head': 1, 'Body': 1},
    'parts': parts, 'materials': material_info}, indent=2), encoding='utf-8')
bpy.ops.file.pack_all()
bpy.ops.wm.save_as_mainfile(filepath=str(OUT / 'mella.blend'), compress=True)
runpy.run_path(str(ROOT / 'tools/export-mella-look.py'), run_name='__main__')
print(f'MELLA PASS: {len(parts)} parts; {offset} binary bytes; exact source morphs retained', flush=True)
