"""Build lossless, content-addressed hair buffers and lazy face chunks."""
import hashlib
import json
import struct
from pathlib import Path

root = Path(__file__).resolve().parents[1]
assets = root / 'assets'
runtime = assets / 'runtime'
runtime.mkdir(exist_ok=True)


def write_binary(label, data):
    digest = hashlib.sha256(data).hexdigest()
    name = f'{label}.{digest[:16]}.bin'
    path = runtime / name
    if path.exists():
        assert path.read_bytes() == data, 'Content-addressed asset changed'
    else:
        path.write_bytes(data)
    return {'file': name, 'bytes': len(data), 'sha256': digest}


for style in ('long01', 'ponytail01'):
    source = json.loads((assets / f'hair-{style}.json').read_text())
    fields, binary = {}, bytearray()
    for key, values in source.items():
        code = 'I' if key == 'index' else 'f'
        data = struct.pack('<' + code * len(values), *values)
        fields[key] = {'offset': len(binary), 'length': len(values)}
        binary.extend(data)
    meta = {'version': 1, **write_binary('hair-' + style, binary), 'fields': fields}
    (assets / f'hair-{style}.stream.json').write_text(json.dumps(meta, indent=2), encoding='utf-8')
    print(f'HAIR PASS: {style}; {len(binary)} bytes; exact Float32/Uint32 fields')

folder = assets / 'mella'
meta = json.loads((folder / 'portrait-stream.json').read_text())
source = (folder / meta['faceFile']).read_bytes()
assert hashlib.sha256(source).hexdigest() == meta['faceSha256']
meta['faceFiles'] = []
for start in range(0, len(source), 16 * 1024 * 1024):
    entry = write_binary('mella-face', source[start:start + 16 * 1024 * 1024])
    entry['file'] = '../runtime/' + entry['file']
    entry['offset'] = start
    meta['faceFiles'].append(entry)
assert b''.join((folder / p['file']).read_bytes() for p in meta['faceFiles']) == source
(folder / 'portrait-stream.json').write_text(json.dumps(meta, ensure_ascii=False, indent=2), encoding='utf-8')
print(f'FACE PASS: {len(meta["faceFiles"])} chunks; {len(source)} bytes; byte-identical; max 16 MiB')
