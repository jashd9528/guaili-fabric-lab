"""Extract the CC0 MakeHuman hairstyles exported by kblood/CharacterCreator."""
import json
import struct
from pathlib import Path

import numpy as np

root = Path(__file__).resolve().parents[1]
for name in ['long01', 'ponytail01']:
    raw = (root / f'assets/hair_{name}.glb').read_bytes()
    length = struct.unpack_from('<I', raw, 12)[0]
    doc = json.loads(raw[20:20 + length])
    binary = raw[28 + length:]

    def accessor(index):
        a = doc['accessors'][index]
        v = doc['bufferViews'][a['bufferView']]
        dtype = np.dtype({5126: '<f4', 5125: '<u4', 5123: '<u2', 5121: 'u1'}[a['componentType']])
        size = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4}[a['type']]
        return np.ndarray((a['count'], size), dtype=dtype, buffer=binary,
                          offset=v.get('byteOffset', 0) + a.get('byteOffset', 0),
                          strides=(v.get('byteStride', size * dtype.itemsize), dtype.itemsize)).copy()

    mesh = doc['meshes'][0]['primitives'][0]
    p = accessor(mesh['attributes']['POSITION'])
    p[:, 0] *= 3.4
    p[:, 1] = (p[:, 1] - 1.669) * 4.4 + 7.64
    p[:, 2] = p[:, 2] * 3.5 - .08
    normals = accessor(mesh['attributes']['NORMAL']) / [3.4, 4.4, 3.5]
    normals /= np.linalg.norm(normals, axis=1, keepdims=True)
    data = {'position': p.flatten().tolist(), 'normal': normals.flatten().tolist(),
            'uv': accessor(mesh['attributes']['TEXCOORD_0']).flatten().tolist(),
            'index': accessor(mesh['indices']).flatten().tolist()}
    (root / f'assets/hair-{name}.json').write_text(json.dumps(data, separators=(',', ':')), encoding='utf-8')
    v = doc['bufferViews'][doc['images'][0]['bufferView']]
    offset = v.get('byteOffset', 0)
    (root / f'assets/hair-{name}.png').write_bytes(binary[offset:offset + v['byteLength']])
    print(f'Built {name}: {len(p)} vertices, {len(data["index"]) // 3} triangles')
