"""Export a bind rig for the unchanged, already exported Mella mesh.

Run: Blender --background --factory-startup --python tools/build-mella-rig.py
The original Blender/portrait files are read only. All skin influences survive
the same Catmull-Clark subdivision and the same export vertex deduplication.
"""
import gzip
import hashlib
import json
import math
import zipfile
from pathlib import Path

import bpy
import numpy as np
from mathutils import Euler, Matrix, Quaternion, Vector
from mathutils.bvhtree import BVHTree

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / 'assets/mella'
SOURCE_PATHS = [Path.home() / 'Downloads' / name for name in (
    'IM00042071-01_Genesis8FemaleStarterEssentials.zip',
    'nc - mella hirusina for genesis 8 female.zip')]
ARCHIVES = [zipfile.ZipFile(path) for path in SOURCE_PATHS]
ANATOMY = ['head', 'upper', 'lower', 'feet']


def digest(path):
    with path.open('rb') as handle:
        return hashlib.file_digest(handle, 'sha256').hexdigest()


def read(archive, suffix):
    name = next(name for name in archive.namelist() if name.endswith(suffix))
    raw = archive.read(name)
    return json.loads(gzip.decompress(raw) if raw[:2] == b'\x1f\x8b' else raw)


def values(node, field):
    return np.array([channel['value'] for channel in node[field]], dtype=float)


def web(points):
    return points * .042 + [0, -.4, .084]


def blender(points):
    return np.column_stack((points[:, 0], -points[:, 2], points[:, 1]))


def rotation_z(angle):
    c, s = math.cos(math.radians(angle)), math.sin(math.radians(angle))
    return np.array([[c, -s, 0], [s, c, 0], [0, 0, 1]])


doc = read(ARCHIVES[0], '/Female/Genesis8Female.dsf')
source_skinning = next(extra for modifier in doc['modifier_library'] if 'skin' in modifier
                       for extra in modifier['extra'] if extra['type'] == 'skin_settings')
assert source_skinning['general_map_mode'] == 'DualQuat'
geometry = doc['geometry_library'][0]
nodes = {node['id']: node for node in doc['node_library']}
ordered = list(nodes)
bone_ids = {name: index for index, name in enumerate(ordered)}
bone_names = {node['name']: node['id'] for node in nodes.values()}
bone_names.update({name: name for name in ordered})
assert all(not node.get('parent') or bone_ids[node['parent'][1:]] < bone_ids[name]
           for name, node in nodes.items())
original = np.array(geometry['vertices']['values'], dtype=float)
morphed = original.copy()
centers = {name: values(node, 'center_point') for name, node in nodes.items()}
ends = {name: values(node, 'end_point') for name, node in nodes.items()}
for label in ('Body', 'Head'):
    morph = read(ARCHIVES[1], '/Mella Hirusina ' + label + '.dsf')['modifier_library'][0]
    deltas = np.array(morph['morph']['deltas']['values'])
    morphed[deltas[:, 0].astype(int)] += deltas[:, 1:]
    for formula in morph.get('formulas', []):
        output = formula['output']
        for field, target in [('center_point', centers), ('end_point', ends)]:
            if '?' + field + '/' in output:
                target[output.split(':')[0]]['xyz'.index(output[-1])] += formula['operations'][1]['val']


def dense_skin(document):
    skin = next(modifier['skin'] for modifier in document['modifier_library'] if 'skin' in modifier)
    result = np.zeros((skin['vertex_count'], len(nodes)), dtype=float)
    for joint in skin['joints']:
        entries = np.array(joint['node_weights']['values'])
        if len(entries):
            result[entries[:, 0].astype(int), bone_ids[bone_names[joint['node'][1:]]]] = entries[:, 1]
    return result


source_weights = dense_skin(doc)
assert source_weights.shape == (16556, 171)
assert np.all(source_weights.sum(axis=1) > .99999)
descendants = {}
for name in ordered:
    branch = {name}
    for child in ordered[bone_ids[name] + 1:]:
        if nodes[child].get('parent', '')[1:] in branch:
            branch.add(child)
    descendants[name] = branch

bind_changes = [('lShldr', -32), ('rShldr', 32), ('lThigh', -7), ('rThigh', 7)]
posed = morphed.copy()
bind_linear = np.broadcast_to(np.eye(3), (len(original), 3, 3)).copy()
world_basis = {name: np.array(Euler(np.radians(values(node, 'orientation')), 'XYZ').to_matrix())
               for name, node in nodes.items()}
for name, angle in bind_changes:
    rotation = rotation_z(angle)
    branch = descendants[name]
    weights = np.clip(source_weights[:, sorted(bone_ids[child] for child in branch)].sum(axis=1), 0, 1)
    posed += ((morphed - centers[name]) @ rotation.T + centers[name] - morphed) * weights[:, None]
    bind_linear += weights[:, None, None] * (rotation - np.eye(3))
    pivot = centers[name].copy()
    for child in branch:
        centers[child] = (centers[child] - pivot) @ rotation.T + pivot
        ends[child] = (ends[child] - pivot) @ rotation.T + pivot
        world_basis[child] = rotation @ world_basis[child]
points = web(posed)


def anatomy(name):
    if name in descendants['lFoot'] | descendants['rFoot']:
        return 3
    if name in descendants['neck']:
        return 0
    if name == 'hip' or name in descendants['pelvis']:
        return 2
    return 1


bones = []
for name, node in nodes.items():
    parent = bone_ids.get(node.get('parent', '')[1:], -1)
    center, end = web(centers[name]), web(ends[name])
    basis = world_basis[name]
    parent_basis = world_basis[ordered[parent]] if parent >= 0 else np.eye(3)
    local = parent_basis.T @ basis
    parent_center = web(centers[ordered[parent]]) if parent >= 0 else np.zeros(3)
    quaternion = Matrix(basis).to_quaternion()
    local_quaternion = Matrix(local).to_quaternion()
    matrix = np.eye(4)
    matrix[:3, :3], matrix[:3, 3] = basis, center
    bones.append({'id': name, 'name': node['name'], 'parent': parent, 'center': center.tolist(), 'end': end.tolist(),
                  'orientation': [quaternion.x, quaternion.y, quaternion.z, quaternion.w],
                  'localOrientation': [local_quaternion.x, local_quaternion.y, local_quaternion.z, local_quaternion.w],
                  'localOffset': (parent_basis.T @ (center - parent_center)).tolist(),
                  'bindMatrix': matrix.T.ravel().tolist(),
                  'inverseBindMatrix': np.linalg.inv(matrix).T.ravel().tolist(),
                  'rotationOrder': node['rotation_order'],
                  'sourceOrientation': values(node, 'orientation').tolist(),
                  'sourceBindRotation': [0, 0, dict(bind_changes).get(name, 0)],
                  'rotationLimits': [[channel['min'], channel['max']] for channel in node['rotation']],
                  'anatomy': anatomy(name)})

# Reproduce build-mella.py's source-region vertex subsets, without rebuilding a
# single vertex, UV, normal, index, or morph of the existing web asset.
faces = [face[2:] for face in geometry['polylist']['values']]
groups = geometry['polygon_material_groups']['values']
face_groups = np.array([groups[face[1]] for face in geometry['polylist']['values']])
skin_groups = {'Torso', 'Face', 'Lips', 'Ears', 'Legs', 'EyeSocket', 'Arms', 'Fingernails', 'Toenails'}
is_skin = np.array([group in skin_groups for group in face_groups])
source_regions = {}


def region(name, mask):
    source_regions[name] = np.unique([vertex for face, keep in zip(faces, mask) if keep for vertex in face])


region('upper', is_skin)
region('feet', is_skin & np.array([max(points[face, 1]) < .08 for face in faces]))
for name, group in [('eye', 'Sclera'), ('iris', 'Irises'), ('pupil', 'Pupils'), ('cornea', 'Cornea'),
                    ('moisture', 'EyeMoisture'), ('teeth', 'Teeth'), ('mouth', 'Mouth')]:
    region(name, face_groups == group)
polygon_groups = geometry['polygon_groups']['values']
region('sleeves', [polygon_groups[face[0]] in {'lShoulder', 'rShoulder', 'lForearm', 'rForearm'}
                   for face in geometry['polylist']['values']])


def smooth(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


region('scalp', is_skin & np.array([all(points[vertex, 1] > 6.53 + .47 * smooth(-.08, .20, points[vertex, 2])
                                        for vertex in face) for face in faces]))
separate_weights = {}
for name, archive, suffix in [('eyelash', ARCHIVES[0], '/Female Eyelashes/Genesis8FemaleEyelashes.dsf'),
                              ('eyebrow', ARCHIVES[1], '/Mella Hirusina Eyebrows_52800.dsf')]:
    separate_weights[name] = dense_skin(read(archive, suffix))

inputs = {path.name: digest(path) for path in [*SOURCE_PATHS, OUT / 'mella.blend', OUT / 'portrait.json', OUT / 'portrait.bin']}
bpy.ops.wm.open_mainfile(filepath=str(OUT / 'mella.blend'))
portrait = json.loads((OUT / 'portrait.json').read_text())
portrait_binary = (OUT / 'portrait.bin').read_bytes()
chunks, byte_offset = [], 0


def append(array, dtype):
    global byte_offset
    padding = (-byte_offset) % 4
    if padding:
        chunks.append(bytes(padding))
        byte_offset += padding
    array = np.asarray(array, dtype=dtype)
    entry = {'offset': byte_offset, 'length': array.size}
    chunks.append(array.tobytes())
    byte_offset += array.nbytes
    return entry


def array(part, field, dtype='<f4'):
    entry = portrait['parts'][part][field]
    return np.frombuffer(portrait_binary, dtype=dtype, count=entry['length'], offset=entry['offset'])


def attach_weights(obj, weights):
    assert len(obj.data.vertices) == len(weights), (obj.name, len(obj.data.vertices), len(weights))
    assert len(obj.vertex_groups) == 0
    for bone, column in enumerate(weights.T):
        group = obj.vertex_groups.new(name=ordered[bone])
        for vertex in np.flatnonzero(column):
            group.add([int(vertex)], float(column[vertex]), 'REPLACE')


def evaluate(obj):
    # This is the exact Basis evaluation and np.unique export used by the
    # existing build-mella.py; the evaluated vertex ids provide skin mapping.
    temporary = obj.copy()
    temporary.data = obj.data.copy()
    bpy.context.collection.objects.link(temporary)
    if temporary.data.shape_keys:
        coordinates = np.array([point.co[:] for point in temporary.data.shape_keys.key_blocks['Basis'].data], dtype='f')
        temporary.shape_key_clear()
        temporary.data.vertices.foreach_set('co', coordinates.ravel())
    temporary.data.update()
    bpy.context.view_layer.update()
    evaluated = temporary.evaluated_get(bpy.context.evaluated_depsgraph_get())
    mesh = evaluated.to_mesh()
    mesh.calc_loop_triangles()
    triangles = [triangle for triangle in mesh.loop_triangles if triangle.area > 1e-12
                 and all(mesh.corner_normals[index].vector.length > .5 for index in triangle.loops)]
    loop_ids = np.array([index for triangle in triangles for index in triangle.loops])
    ids = np.array([mesh.loops[index].vertex_index for index in loop_ids])
    p = np.array([vertex.co[:] for vertex in mesh.vertices])[ids]
    n = np.array([normal.vector[:] for normal in mesh.corner_normals])[loop_ids]
    uv = np.array([entry.uv[:] for entry in mesh.uv_layers.active.data])[loop_ids]
    p = np.column_stack((p[:, 0], p[:, 2], -p[:, 1]))
    n = np.column_stack((n[:, 0], n[:, 2], -n[:, 1]))
    uv[:, 1] = 1 - uv[:, 1]
    _, unique, inverse = np.unique(np.column_stack((p, n, uv)).astype('f'), axis=0,
                                   return_index=True, return_inverse=True)
    weights = np.zeros((len(mesh.vertices), len(nodes)), dtype=np.float32)
    for vertex in mesh.vertices:
        for group in vertex.groups:
            weights[vertex.index, group.group] = group.weight
    merged_ids = ids[unique][inverse]
    ambiguous = ids != merged_ids
    merge_weight_error = float(np.max(abs(weights[ids[ambiguous]] - weights[merged_ids[ambiguous]]))) if np.any(ambiguous) else 0
    assert merge_weight_error < 2e-6, (obj.name, 'deduplicated-vertex-weight-conflict', merge_weight_error)
    vertex_positions = np.array([vertex.co[:] for vertex in mesh.vertices])
    vertex_positions = np.column_stack((vertex_positions[:, 0], vertex_positions[:, 2], -vertex_positions[:, 1]))
    triangle_vertices = np.array([triangle.vertices[:] for triangle in triangles])
    evaluated.to_mesh_clear()
    mesh_data = temporary.data
    bpy.data.objects.remove(temporary, do_unlink=True)
    bpy.data.meshes.remove(mesh_data)
    return {'position': p[unique], 'normal': n[unique], 'uv': uv[unique], 'index': inverse,
            'ids': ids[unique], 'weights': weights[ids[unique]], 'allWeights': weights,
            'allPositions': vertex_positions, 'triangles': triangle_vertices,
            'mergedVertexWeightMaximumError': merge_weight_error}


for name, source_ids in source_regions.items():
    attach_weights(bpy.data.objects[name], source_weights[source_ids])
for name, weights in separate_weights.items():
    attach_weights(bpy.data.objects[name], weights)
for name in ('updo', 'hairpin', 'earrings'):
    obj = bpy.data.objects[name]
    weights = np.zeros((len(obj.data.vertices), len(nodes)), dtype=np.float32)
    weights[:, bone_ids['head']] = 1
    attach_weights(obj, weights)

evaluations = {'upper': evaluate(bpy.data.objects['upper'])}
skin = evaluations['upper']
skin_tree = BVHTree.FromPolygons(skin['allPositions'].tolist(), skin['triangles'].tolist(), all_triangles=True)
derived_stats = {}
for name in ('bodice', 'sleeves', 'straps', 'boots', 'boot-shoes'):
    if name in source_regions:
        continue
    obj = bpy.data.objects[name]
    positions = np.array([vertex.co[:] for vertex in obj.data.vertices])
    positions = np.column_stack((positions[:, 0], positions[:, 2], -positions[:, 1]))
    weights = np.zeros((len(positions), len(nodes)), dtype=np.float32)
    distances = []
    for index, point in enumerate(positions):
        nearest, _, triangle, distance = skin_tree.find_nearest(Vector(point))
        ids = skin['triangles'][triangle]
        a, b, c = skin['allPositions'][ids]
        uv = np.linalg.lstsq(np.column_stack((b - a, c - a)), np.array(nearest) - a, rcond=None)[0]
        barycentric = np.clip([1 - uv.sum(), *uv], 0, 1)
        barycentric /= barycentric.sum()
        weights[index] = barycentric @ skin['allWeights'][ids]
        distances.append(distance)
    attach_weights(obj, weights)
    derived_stats[name] = {'method': 'nearest-skin-triangle-barycentric', 'maximumDistance': max(distances)}

parts, checks = {}, {}
for name, existing in portrait['parts'].items():
    result = evaluations.get(name) or evaluate(bpy.data.objects[name])
    evaluations[name] = result
    field_checks = {}
    for field in ('position', 'normal', 'uv', 'index'):
        dtype = '<u4' if field == 'index' else '<f4'
        generated = result[field].astype(dtype).ravel()
        expected = array(name, field, dtype)
        assert generated.shape == expected.shape, (name, field, generated.shape, expected.shape)
        field_checks[field] = {'sha256': hashlib.sha256(expected.tobytes()).hexdigest(),
                               'exact': generated.tobytes() == expected.tobytes(),
                               'maximumError': float(np.max(abs(generated.astype(float) - expected)))}
        assert field_checks[field]['exact'], (name, field, field_checks[field])
    weights = result['weights']
    nonzero = weights > 0
    counts = nonzero.sum(axis=1)
    sums = weights.sum(axis=1)
    assert np.all(counts > 0), name
    assert np.max(abs(sums - 1)) < 2e-5, (name, float(sums.min()), float(sums.max()))
    joints = np.nonzero(nonzero)[1]
    offsets = np.r_[0, np.cumsum(counts)]
    anatomy_weights = np.column_stack([weights[:, [index for index, bone in enumerate(bones) if bone['anatomy'] == label]].sum(axis=1)
                                      for label in range(4)])
    parts[name] = {'vertexCount': len(weights), 'offsets': append(offsets, '<u4'),
                   'joints': append(joints, '<u2'), 'weights': append(weights[nonzero], '<f4'),
                   'anatomy': append(anatomy_weights.argmax(axis=1), 'u1'),
                   'weightMethod': derived_stats.get(name, {}).get('method',
                       'rigid-head' if name in ('updo', 'hairpin', 'earrings') else 'native-subdivision')}
    checks[name] = {'fields': field_checks, 'vertices': len(weights), 'influences': int(counts.sum()),
                    'maximumInfluences': int(counts.max()), 'minimumWeightSum': float(sums.min()),
                    'maximumWeightSum': float(sums.max()),
                    'mergedVertexWeightMaximumError': result['mergedVertexWeightMaximumError']}
    print(f'RIG MAP {name}: {len(weights)} vertices; all 4 arrays exact; max {counts.max()} influences', flush=True)

# Subdivision is linear. Evaluate deltas alone instead of subtracting two
# float32 meshes; this keeps tiny authored corrective deltas without noise.
def subdivided_deltas(name, field):
    obj = bpy.data.objects[name]
    temporary = obj.copy()
    temporary.data = obj.data.copy()
    bpy.context.collection.objects.link(temporary)
    if temporary.data.shape_keys:
        temporary.shape_key_clear()
    temporary.data.vertices.foreach_set('co', blender(field[source_regions[name]]).astype('f').ravel())
    temporary.data.update()
    bpy.context.view_layer.update()
    evaluated = temporary.evaluated_get(bpy.context.evaluated_depsgraph_get())
    mesh = evaluated.to_mesh()
    delta = np.array([vertex.co[:] for vertex in mesh.vertices])[evaluations[name]['ids']]
    delta = np.column_stack((delta[:, 0], delta[:, 2], -delta[:, 1]))
    evaluated.to_mesh_clear()
    mesh_data = temporary.data
    bpy.data.objects.remove(temporary, do_unlink=True)
    bpy.data.meshes.remove(mesh_data)
    return delta


correctives, skipped = [], []
corrective_prefix = '/Genesis 8/Female/Morphs/DAZ 3D/Base Correctives/'
for path in ARCHIVES[0].namelist():
    if corrective_prefix not in path or not path.endswith('.dsf') or '/pJCM' not in path:
        continue
    modifier = read(ARCHIVES[0], path)['modifier_library'][0]
    formulas = modifier.get('formulas', [])
    primary = [formula for formula in formulas if formula.get('stage', 'sum') != 'mult']
    if len(primary) != 1 or 'morph' not in modifier or modifier['morph']['vertex_count'] != len(original):
        skipped.append({'id': modifier['name'], 'reason': 'compound-driver'})
        continue
    operations = primary[0]['operations']
    driver_urls = [operation['url'] for operation in operations if 'url' in operation]
    extras = [operation['url'] for formula in formulas if formula.get('stage') == 'mult'
              for operation in formula['operations'] if 'url' in operation]
    if len(driver_urls) != 1 or '?rotation/' not in driver_urls[0] or any('#JCMs%20On?value' not in url for url in extras):
        skipped.append({'id': modifier['name'], 'reason': 'non-rotation-or-extra-driver'})
        continue
    driver_bone = bone_names.get(driver_urls[0].split(':')[0], '')
    if driver_bone not in bone_ids or not all(operation['op'] in ('push', 'mult', 'spline_tcb') for operation in operations):
        skipped.append({'id': modifier['name'], 'reason': 'unsupported-operation'})
        continue
    axis = driver_urls[0][-1]
    knots = [operation['val'] for operation in operations if isinstance(operation.get('val'), list)]
    if knots and any(any(abs(value) > 0 for value in knot[2:]) for knot in knots):
        skipped.append({'id': modifier['name'], 'reason': 'nonzero-tcb-parameters'})
        continue
    scale = next((operation['val'] for operation in operations if isinstance(operation.get('val'), (int, float))), 1)
    bind_angle = dict(bind_changes).get(driver_bone, 0) if axis == 'z' else 0
    # Endpoint TCB splines with zero T/C/B use the same scalar interpolation
    # at rest endpoints. Store original operations and knots for full drivers.
    reference = float(np.interp(bind_angle, np.array(knots)[:, 0], np.array(knots)[:, 1])) if knots else float(np.clip(bind_angle * scale, 0, 1))
    deltas = np.array(modifier['morph']['deltas']['values'])
    field = np.zeros_like(original)
    field[deltas[:, 0].astype(int)] = deltas[:, 1:]
    field = np.einsum('nij,nj->ni', bind_linear, field) * .042
    mapped = {}
    for name in ('upper', 'feet'):
        if not np.any(field[source_regions[name]]):
            continue
        delta = subdivided_deltas(name, field)
        ids = np.flatnonzero(np.any(delta != 0, axis=1))
        if len(ids):
            mapped[name] = {'vertices': append(ids, '<u4'), 'position': append(delta[ids], '<f4')}
    if mapped:
        correctives.append({'id': modifier['name'], 'driver': {'bone': bone_ids[driver_bone], 'boneId': driver_bone,
                            'axis': axis, 'unit': 'degrees', 'scale': None if knots else scale,
                            'knots': knots or None, 'operations': operations,
                            'clamp': [modifier['channel'].get('min', 0), modifier['channel'].get('max', 1)],
                            'bindAngle': bind_angle, 'referenceValue': reference},
                            'parts': mapped})
        print(f'RIG JCM {modifier["name"]}: ' + ', '.join(f'{name}={part["vertices"]["length"]}' for name, part in mapped.items()), flush=True)

# Recompose every bind matrix from the hierarchy and prove neutral skin equals
# the existing exported body. Test a hip transform across all descendants too.
world_matrices = []
local_matrices = []
for bone in bones:
    local = np.eye(4)
    # The quaternion uses x,y,z,w; Mathutils constructor accepts w,x,y,z.
    qx, qy, qz, qw = bone['localOrientation']
    local[:3, :3] = np.array(Quaternion((qw, qx, qy, qz)).to_matrix())
    local[:3, 3] = bone['localOffset']
    local_matrices.append(local)
    world_matrices.append(world_matrices[bone['parent']] @ local if bone['parent'] >= 0 else local)
bind_matrices = [np.array(bone['bindMatrix']).reshape(4, 4).T for bone in bones]
hierarchy_error = max(float(np.max(abs(a - b))) for a, b in zip(world_matrices, bind_matrices))
assert hierarchy_error < 2e-6, hierarchy_error
neutral_error = 0
hip_transform_error = 0
knee_transform_error = 0
hip_rotation = rotation_z(27)
hip_center = np.array(bones[bone_ids['hip']]['center'])
knee_index = bone_ids['lShin']
knee_basis = bind_matrices[knee_index][:3, :3]
knee_rotation = np.array(Euler((math.radians(155), 0, 0), 'XYZ').to_matrix())
knee_world_rotation = knee_basis @ knee_rotation @ np.linalg.inv(knee_basis)
knee_center = np.array(bones[knee_index]['center'])
hip_delta = np.eye(4)
hip_delta[:3, :3] = hip_rotation
knee_delta = np.eye(4)
knee_delta[:3, :3] = knee_rotation


def posed_matrices(changed_index, delta):
    matrices = []
    for index, bone in enumerate(bones):
        local = local_matrices[index] @ delta if index == changed_index else local_matrices[index]
        matrices.append(matrices[bone['parent']] @ local if bone['parent'] >= 0 else local)
    return [matrix @ np.linalg.inv(bind) for matrix, bind in zip(matrices, bind_matrices)]


hip_skin = posed_matrices(bone_ids['hip'], hip_delta)
knee_skin = posed_matrices(knee_index, knee_delta)
neutral_skin = [matrix @ np.linalg.inv(bind) for matrix, bind in zip(world_matrices, bind_matrices)]
for name, result in evaluations.items():
    p = result['position']
    w = result['weights'].astype(float)
    q = sum(((p @ matrix[:3, :3].T + matrix[:3, 3]) * w[:, index, None])
            for index, matrix in enumerate(neutral_skin)) / w.sum(axis=1)[:, None]
    neutral_error = max(neutral_error, float(np.max(abs(q - p))))
    expected = (p - hip_center) @ hip_rotation.T + hip_center
    q = sum(((p @ matrix[:3, :3].T + matrix[:3, 3]) * w[:, index, None])
            for index, matrix in enumerate(hip_skin)) / w.sum(axis=1)[:, None]
    hip_transform_error = max(hip_transform_error, float(np.max(abs(q - expected))))
    knee_branch_weight = w[:, [bone_ids[child] for child in descendants['lShin']]].sum(axis=1) / w.sum(axis=1)
    knee_target = (p - knee_center) @ knee_world_rotation.T + knee_center
    expected = p + (knee_target - p) * knee_branch_weight[:, None]
    q = sum(((p @ matrix[:3, :3].T + matrix[:3, 3]) * w[:, index, None])
            for index, matrix in enumerate(knee_skin)) / w.sum(axis=1)[:, None]
    knee_transform_error = max(knee_transform_error, float(np.max(abs(q - expected))))
assert neutral_error < 3e-6, neutral_error
assert hip_transform_error < 3e-6, hip_transform_error
assert knee_transform_error < 3e-6, knee_transform_error
assert inputs == {path.name: digest(path) for path in [*SOURCE_PATHS, OUT / 'mella.blend', OUT / 'portrait.json', OUT / 'portrait.bin']}
binary = b''.join(chunks)
rig = {'version': 1, 'binary': 'rig.bin', 'coordinateSystem': 'web-y-up',
       'skinningMode': source_skinning['general_map_mode'], 'sourceSkinning': source_skinning,
       'sourceArchives': {path.name: inputs[path.name] for path in SOURCE_PATHS},
       'sourceVertexCount': len(original), 'sourceJointCount': 170, 'bones': bones,
       'matrixConvention': 'column-major; absolute bind orientation; local rest * local Euler delta; world * inverseBind',
       'orientationConvention': 'DSON source orientation = XYZ Euler degrees; absolute bind basis includes baked global-z rotations',
       'weightConvention': 'all positive native influences, no truncation; divide weighted sum by per-vertex sum',
       'correctiveConvention': 'apply sparse position deltas before skin; coefficient = clamped driver - referenceValue; original DSON zero-TCB operations retained',
       'anatomyLabels': ANATOMY, 'parts': parts, 'correctives': correctives}
report = {'result': 'PASS', 'inputsUnchanged': inputs, 'parts': checks, 'derivedWeights': derived_stats,
          'skinningMode': source_skinning['general_map_mode'], 'sourceSkinning': source_skinning,
          'boneCount': len(bones), 'nativeJointCount': 170, 'sourceMaximumInfluences': int((source_weights > 0).sum(axis=1).max()),
          'sourceWeightSumRange': [float(source_weights.sum(axis=1).min()), float(source_weights.sum(axis=1).max())],
          'hierarchyBindMaximumError': hierarchy_error, 'neutralMaximumError': neutral_error,
          'hipTransformMaximumError': hip_transform_error, 'correctiveCount': len(correctives),
          'knee155TransformMaximumError': knee_transform_error,
          'skippedCorrectives': skipped, 'binaryBytes': len(binary), 'binarySha256': hashlib.sha256(binary).hexdigest()}
(OUT / 'rig.bin').write_bytes(binary)
(OUT / 'rig.json').write_text(json.dumps(rig, indent=2), encoding='utf-8')
(OUT / 'rig-verification.json').write_text(json.dumps(report, indent=2), encoding='utf-8')
assert (OUT / 'rig.bin').read_bytes() == binary
assert json.loads((OUT / 'rig.json').read_text()) == rig
assert json.loads((OUT / 'rig-verification.json').read_text()) == report
print(f'RIG PASS: {len(bones)} bones; {len(parts)} exact parts; {len(correctives)} native correctives; '
      f'neutral error {neutral_error:.9g}; hierarchy error {hierarchy_error:.9g}; {len(binary)} bytes', flush=True)
