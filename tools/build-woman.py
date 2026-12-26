"""Bake the downloaded Grab3D static mesh into the existing cloth mannequin.

Source: assets/woman-source.glb, CC0, https://grab3d.com/models/characters/woman-base-character/
Run: python tools/build-woman.py (NumPy and Pillow are required only at build time).
"""
import hashlib
import json
import struct
from pathlib import Path

import numpy as np
from PIL import Image
import io

ROOT = Path(__file__).resolve().parents[1]
source = (ROOT / 'assets/woman-source.glb').read_bytes()
json_length = struct.unpack_from('<I', source, 12)[0]
document = json.loads(source[20:20 + json_length])
binary = source[28 + json_length:]


def accessor(index):
    entry = document['accessors'][index]
    view = document['bufferViews'][entry['bufferView']]
    components = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3}[entry['type']]
    dtype = {5126: '<f4', 5125: '<u4'}[entry['componentType']]
    offset = view.get('byteOffset', 0) + entry.get('byteOffset', 0)
    width = np.dtype(dtype).itemsize
    return np.ndarray((entry['count'], components), dtype=dtype, buffer=binary,
                      offset=offset, strides=(view.get('byteStride', components * width), width)).copy()


primitive = document['meshes'][0]['primitives'][0]
positions = accessor(primitive['attributes']['POSITION'])
normals = accessor(primitive['attributes']['NORMAL'])
uv = accessor(primitive['attributes']['TEXCOORD_0'])
faces = accessor(primitive['indices']).reshape(-1, 3)
image_index = document['textures'][document['materials'][0]['pbrMetallicRoughness']['baseColorTexture']['index']]['source']
image = document['images'][image_index]
view = document['bufferViews'][image['bufferView']]
offset = view.get('byteOffset', 0)
color_bytes = binary[offset:offset + view['byteLength']]
color_image = Image.open(io.BytesIO(color_bytes)).convert('RGB')
pixels = np.asarray(color_image)
coords = np.clip(uv, 0, 1)
colors = pixels[(coords[:, 1] * (pixels.shape[0] - 1)).astype(int),
                (coords[:, 0] * (pixels.shape[1] - 1)).astype(int)].astype(float) / 255
# Semantic masks follow the actual UV material, rather than painting over a box.
skin = np.clip((colors[:, 0] - colors[:, 2] - .035) / .12, 0, 1)
hair = np.clip((.43 - colors.max(axis=1)) / .16, 0, 1) * (positions[:, 1] > 1.43)
cloth = (positions[:, 1] > .99) * (positions[:, 1] < 1.41) * (1 - skin)
masks = np.column_stack([skin, hair, cloth]).astype('<f4')

# Use the source topology/UVs, including face, hair, garment and individual toes.
# The waist is hidden below the existing waistband; retain the hands below it.
upper_mask = (positions[:, 1] > .93) | ((abs(positions[:, 0]) > .21) & (positions[:, 1] > .65))
feet_mask = positions[:, 1] < .105
parts = {}
chunks = []
byte_offset = 0
for name, mask in [('upper', upper_mask), ('feet', feet_mask)]:
    selected = faces[mask[faces].all(axis=1)]
    used, remapped = np.unique(selected, return_inverse=True)
    part = {}
    for attribute, values in [('position', positions[used]), ('normal', normals[used]), ('surfaceMask', masks[used]),
                              ('uv', uv[used]), ('index', remapped.astype('<u4'))]:
        raw = values.tobytes()
        part[attribute] = {'offset': byte_offset, 'length': values.size}
        chunks.append(raw)
        byte_offset += len(raw)
    parts[name] = part

(ROOT / 'assets/woman-color.jpg').write_bytes(color_bytes)
material = document['materials'][primitive.get('material', 0)]
for name, texture_index in [('normal', material['normalTexture']['index']),
                            ('roughness', material['pbrMetallicRoughness']['metallicRoughnessTexture']['index'])]:
    source_index = document['textures'][texture_index]['source']
    view = document['bufferViews'][document['images'][source_index]['bufferView']]
    start = view.get('byteOffset', 0)
    (ROOT / f'assets/woman-{name}.jpg').write_bytes(binary[start:start + view['byteLength']])
(ROOT / 'assets/woman-parts.bin').write_bytes(b''.join(chunks))
metadata = {
    'source': 'https://grab3d.com/models/characters/woman-base-character/',
    'license': 'CC0-1.0',
    'sourceSha256': hashlib.sha256(source).hexdigest(),
    'parts': parts,
}
(ROOT / 'assets/woman-parts.json').write_text(json.dumps(metadata, indent=2) + '\n', encoding='utf-8')
print(f"Built woman-parts: upper={parts['upper']['index']['length'] // 3} triangles, "
      f"feet={parts['feet']['index']['length'] // 3} triangles, bytes={byte_offset}")
