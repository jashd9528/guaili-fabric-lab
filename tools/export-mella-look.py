"""Export the saved Blender materials and verify the browser's evaluated mesh.

blender --background assets/mella/mella.blend --python-exit-code 1
  --python tools/export-mella-look.py -- OUTPUT_JSON
"""
import hashlib
import json
import sys
from pathlib import Path

import bpy
import numpy as np

root = Path(__file__).resolve().parents[1]
metadata = json.loads((root / 'assets/mella/portrait.json').read_text())
binary = (root / 'assets/mella/portrait.bin').read_bytes()
materials = {}
verified = 0
output = Path(sys.argv[sys.argv.index('--') + 1]) if '--' in sys.argv else root / 'assets/mella/default-look.json'
output.parent.mkdir(parents=True, exist_ok=True)
for name, part in metadata['parts'].items():
    obj = bpy.data.objects[name]
    # Use the exporter path: freeze the zero-weight Basis before subdivision.
    # Blender's live shape-key blending introduces sub-micron float rounding.
    temporary = obj.copy()
    temporary.data = obj.data.copy()
    bpy.context.collection.objects.link(temporary)
    if temporary.data.shape_keys:
        assert all(k.value == 0 for k in list(temporary.data.shape_keys.key_blocks)[1:])
        values = np.array([v.co[:] for v in temporary.data.shape_keys.key_blocks['Basis'].data], dtype='f')
        temporary.shape_key_clear()
        temporary.data.vertices.foreach_set('co', values.ravel())
    temporary.data.update()
    bpy.context.view_layer.update()
    evaluated = temporary.evaluated_get(bpy.context.evaluated_depsgraph_get())
    mesh = evaluated.to_mesh()
    mesh.calc_loop_triangles()
    positions = np.array([v.co[:] for v in mesh.vertices], dtype='<f4')[:, [0, 2, 1]]
    positions[:, 2] *= -1
    normals = np.array([n.vector[:] for n in mesh.corner_normals], dtype='<f4')[:, [0, 2, 1]]
    normals[:, 2] *= -1
    uv = np.array([v.uv[:] for v in mesh.uv_layers.active.data], dtype='<f4')
    uv[:, 1] = 1 - uv[:, 1]
    loops = [i for t in mesh.loop_triangles if t.area > 1e-12
             and all(mesh.corner_normals[i].vector.length > .5 for i in t.loops) for i in t.loops]
    vertex_ids = [mesh.loops[i].vertex_index for i in loops]
    index = np.frombuffer(binary, '<u4', part['index']['length'], part['index']['offset'])
    for field, expected, size in [('position', positions[vertex_ids], 3),
                                  ('normal', normals[loops], 3), ('uv', uv[loops], 2)]:
        spec = part[field]
        actual = np.frombuffer(binary, '<f4', spec['length'], spec['offset']).reshape(-1, size)[index]
        assert np.allclose(actual, expected, atol=2e-6), (name, field)
    evaluated.to_mesh_clear()
    temporary_mesh = temporary.data
    bpy.data.objects.remove(temporary, do_unlink=True)
    bpy.data.meshes.remove(temporary_mesh)
    verified += 1
    role = 'pupil' if name == 'pupil' else part['material']
    if role in materials:
        continue
    bsdf = obj.data.materials[0].node_tree.nodes.get('Principled BSDF')
    color = bsdf.inputs['Base Color']
    alpha = bsdf.inputs['Alpha']
    material = {
        'color': list(color.default_value[:3]) if not color.is_linked else [1, 1, 1],
        'roughness': bsdf.inputs['Roughness'].default_value,
        'metalness': bsdf.inputs['Metallic'].default_value,
        'ior': bsdf.inputs['IOR'].default_value,
        'transmission': bsdf.inputs['Transmission Weight'].default_value,
        'opacity': alpha.default_value,
    }
    for key, socket in [('colorMap', color), ('alphaMap', alpha)]:
        if socket.is_linked:
            node = socket.links[0].from_node
            assert node.type == 'TEX_IMAGE', (role, key, node.type)
            filename = Path(node.image.filepath).name
            packed = bytes(node.image.packed_file.data)
            disk = root / 'assets/mella' / filename
            if not disk.exists() or disk.read_bytes() != packed:
                filename = f'source-{role}-{key[:-3]}.png'
                (output.parent / filename).write_bytes(packed)
            material[key] = filename
    materials[role] = material

output.write_text(json.dumps({
    'sourceSha256': hashlib.sha256(Path(bpy.data.filepath).read_bytes()).hexdigest(),
    'materials': materials,
    'defaults': {'hair': 'bun', 'hairColor': materials['hair']['color'],
                 'jaw': 0, 'eyes': 0, 'nose': 0, 'lips': 0},
}, indent=2), encoding='utf-8')
assert json.loads(output.read_text())['sourceSha256']
print(f'BLENDER PARITY PASS: {verified} parts match saved mesh positions/normals/UVs; {len(materials)} materials exported', flush=True)
