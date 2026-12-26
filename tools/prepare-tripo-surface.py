"""Blender: prepare a UV-preserving surface with extra face detail.

blender -b --python prepare-tripo-surface.py -- --character tripo-06
  --reference source-reference.blend --output surface.npz
"""
import argparse
import json
import sys
from pathlib import Path
import bpy
import numpy as np
from mathutils import Matrix

parser = argparse.ArgumentParser()
parser.add_argument('--character', choices=['tripo-06', 'tripo-07'], required=True)
parser.add_argument('--reference', type=Path, required=True)
parser.add_argument('--output', type=Path, required=True)
args = parser.parse_args(sys.argv[sys.argv.index('--') + 1:])
bpy.ops.wm.open_mainfile(filepath=str(args.reference.resolve()))
obj = next(o for o in bpy.context.scene.objects if o.type == 'MESH')
scale = 7.85 / (.98114013671875 if args.character == 'tripo-06' else .9808349609375)
transform = ((0, scale, 0, 0), (-scale, 0, 0, 0), (0, 0, scale, 3.525), (0, 0, 0, 1)) if args.character == 'tripo-06' else ((-scale, 0, 0, 0), (0, -scale, 0, 0), (0, 0, scale, 3.525), (0, 0, 0, 1))
obj.data.transform(Matrix(transform))
original = len(obj.data.vertices)
group = obj.vertex_groups.new(name='Protect face')
group.add(list(range(original)),1,'REPLACE')
for v in obj.data.vertices:
    x, z, y = v.co
    z = -z
    center = 0 if args.character == 'tripo-06' else -.07 - .25 * (y - 6.8)
    if 6.18 < y < 7.2 and abs(x - center) < .48 and z > -.04:
        group.add([v.index], .20, 'REPLACE')
modifier = obj.modifiers.new('Face-aware surface reduction', 'DECIMATE')
modifier.ratio = .065
modifier.vertex_group = group.name
modifier.vertex_group_factor = .01
modifier.use_collapse_triangulate = True
bpy.context.view_layer.objects.active = obj
obj.select_set(True)
bpy.ops.object.modifier_apply(modifier=modifier.name)
mesh = obj.data
mesh.calc_loop_triangles()
points = np.empty(len(mesh.vertices) * 3, dtype='f')
mesh.vertices.foreach_get('co', points)
points = points.reshape(-1, 3)[:, [0, 2, 1]]
points[:, 2] *= -1
triangles = np.empty(len(mesh.loop_triangles) * 3, dtype=np.int32)
mesh.loop_triangles.foreach_get('vertices', triangles)
triangles = triangles.reshape(-1, 3)
loops = np.empty(len(mesh.loop_triangles) * 3, dtype=np.int32)
mesh.loop_triangles.foreach_get('loops', loops)
uv = np.empty(len(mesh.loops) * 2, dtype='f')
mesh.uv_layers.active.data.foreach_get('uv', uv)
uv = uv.reshape(-1, 2)[loops].reshape(-1, 3, 2)
normal = np.empty(len(mesh.vertices) * 3, dtype='f')
mesh.vertices.foreach_get('normal', normal)
normal = normal.reshape(-1, 3)[:, [0, 2, 1]]
normal[:, 2] *= -1
corner = np.array([tuple(n.vector) for n in mesh.corner_normals], dtype='f')[:, [0, 2, 1]]
corner[:, 2] *= -1
corner = corner[loops].reshape(-1, 3, 3)
material = obj.data.materials[0]
bsdf = next(n for n in material.node_tree.nodes if n.type == 'BSDF_PRINCIPLED')
image = bsdf.inputs['Base Color'].links[0].from_node.image
pixels = np.empty(len(image.pixels), dtype='f')
image.pixels.foreach_get(pixels)
pixels = pixels.reshape(image.size[1], image.size[0], 4)
xy = (uv.mean(1) * np.array(image.size)).astype(int)
rgb = pixels[xy[:, 1].clip(0, image.size[1] - 1), xy[:, 0].clip(0, image.size[0] - 1), :3]
args.output.parent.mkdir(parents=True, exist_ok=True)
np.savez_compressed(args.output, positions=points, normals=normal, cornerNormals=corner, triangles=triangles, uv=uv, rgb=rgb)
print('SURFACE PASS ' + json.dumps(dict(character=args.character, originalVertices=original, vertices=len(points), triangles=len(triangles), facialTriangles=int(((points[triangles].mean(1)[:, 1] > 6.2) & (points[triangles].mean(1)[:, 2] > .1)).sum()))), flush=True)
