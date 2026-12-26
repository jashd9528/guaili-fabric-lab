"""Create a local Cloudflare Pages release from an explicit runtime allowlist."""
import argparse
import hashlib
import json
import re
import shutil
from pathlib import Path

root = Path(__file__).resolve().parents[1]
parser = argparse.ArgumentParser()
parser.add_argument('destination', type=Path)
args = parser.parse_args()
destination = args.destination.resolve()
if destination.exists() and any(destination.iterdir()):
    raise ValueError('Use a new empty release directory; existing evidence is preserved')
page = (root / 'index.html').read_text(encoding='utf-8')
files = {'index.html', '_headers'}
files.update(re.findall(r'(?:src|href)="\./(static/[^"]+)"', page))
for stylesheet in [name for name in files if name.endswith('.css')]:
    css = (root/stylesheet).read_text(encoding='utf-8')
    files.update((Path(stylesheet).parent/url).as_posix() for url in re.findall(r'url\("([^\"]+)"\)', css))
files.update(p.relative_to(root).as_posix() for p in (root/'audio').glob('*.mp3'))
wardrobe_manifest = root/'assets/wardrobe/manifest.json'
if wardrobe_manifest.exists():
    files.add('assets/wardrobe/manifest.json')
    for character, thumbnails in json.loads(wardrobe_manifest.read_text(encoding='utf-8'))['characters'].items():
        files.update('assets/wardrobe/'+character+'/'+filename for filename in thumbnails.values())
config = json.loads((root/'site-config.json').read_text())
files.add(config['supportImage'])
files.add('assets/HAIR-LICENSE.txt')
files.update('assets/runtime/'+item['file'] for item in json.loads((root/'assets/runtime/textiles.json').read_text()).values())
for style in ('long01', 'ponytail01'):
    name = f'assets/hair-{style}.stream.json'
    manifest = json.loads((root/name).read_text())
    files.update([name, 'assets/runtime/'+manifest['file'], f'assets/hair-{style}.png'])
meta = json.loads((root/'assets/mella/portrait-stream.json').read_text())
for part in meta['faceFiles']:
    files.add((root/'assets/mella'/part['file']).resolve().relative_to(root).as_posix())
for p in (root/'assets/mella').rglob('*'):
    if not p.is_file() or p.name in ('portrait.bin', 'portrait.json', meta['faceFile']):
        continue
    if p.suffix in ('.json', '.js', '.bin', '.png', '.jpg', '.webp'):
        files.add(p.relative_to(root).as_posix())
manifest = []
for character in ('tripo-06','tripo-07'):
    directory=root/'assets'/character
    current=json.loads((directory/'portrait-stream.json').read_text())
    files.update(p.relative_to(root).as_posix() for p in directory.iterdir() if p.is_file()
                 and (not p.name.startswith(('portrait-base-','portrait-face-')) or p.name in (current['baseFile'],current['faceFile'])))
for name in sorted(files):
    source = (root/name).resolve(strict=True)
    if not source.is_relative_to(root) or source.is_symlink() or source.is_junction():
        raise ValueError('Invalid release source: '+name)
    data = source.read_bytes()
    if len(data) > 25 * 1024 * 1024:
        raise ValueError('Pages asset exceeds 25 MiB: '+name)
    target = destination/name
    target.parent.mkdir(parents=True, exist_ok=True)
    shutil.copy2(source, target)
    manifest.append({'path':name,'bytes':len(data),'sha256':hashlib.sha256(data).hexdigest()})
(destination/'release-manifest.json').write_text(json.dumps(manifest, indent=2), encoding='utf-8')
print(f'RELEASE PASS: {len(files)} runtime files; {sum(e["bytes"] for e in manifest)} bytes; each <=25 MiB; no upload')
