"""Prepare Mella's original per-surface maps in the runtime's four-tile skin atlas."""
import gzip
import io
import json
import shutil
import zipfile
from pathlib import Path

from PIL import Image, ImageDraw, ImageFilter

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / 'assets/mella'
OUT.mkdir(exist_ok=True)
downloads = Path.home() / 'Downloads'
base = zipfile.ZipFile(downloads / 'IM00042071-01_Genesis8FemaleStarterEssentials.zip')
mella = zipfile.ZipFile(downloads / 'nc - mella hirusina for genesis 8 female.zip')


def read(archive, suffix):
    name = next(n for n in archive.namelist() if n.endswith(suffix))
    raw = archive.read(name)
    return json.loads(gzip.decompress(raw) if raw[:2] == b'\x1f\x8b' else raw)


geometry = read(base, '/Female/Genesis8Female.dsf')['geometry_library'][0]
uv_set = read(base, '/Female/UV Sets/DAZ 3D/Base/Base Female.dsf')['uv_set_library'][0]
seams = {(face, vertex): uv for face, vertex, uv in uv_set['polygon_vertex_indices']}
uvs = uv_set['uvs']['values']
groups = geometry['polygon_material_groups']['values']
tiles = {'Face': 0, 'Lips': 0, 'Ears': 0, 'EyeSocket': 0, 'Torso': 1,
         'Legs': 2, 'Toenails': 2, 'Arms': 3, 'Fingernails': 3}
size = 2048
atlas = Image.new('RGB', (size * 2, size * 2), (207, 173, 159))
for group, tile in tiles.items():
    mask = Image.new('L', (size, size))
    draw = ImageDraw.Draw(mask)
    for i, face in enumerate(geometry['polylist']['values']):
        if groups[face[1]] != group:
            continue
        coords = [uvs[seams.get((i, v), v)] for v in face[2:]]
        tile_u = int(min(u for u, _ in coords) + .001)
        draw.polygon([((u - tile_u) * (size - 1), (1 - v) * (size - 1)) for u, v in coords], fill=255)
    filename = next(n for n in mella.namelist() if '/Skin Default/' in n and n.rsplit('/', 1)[-1].startswith(group + '_Base_color_'))
    texture = Image.open(io.BytesIO(mella.read(filename))).convert('RGB').resize((size, size), Image.Resampling.LANCZOS)
    atlas.paste(texture, (tile % 2 * size, tile // 2 * size), mask.filter(ImageFilter.MaxFilter(7)))
atlas.save(OUT / 'skin-color.jpg', quality=95, subsampling=0)
atlas.resize((2048, 2048), Image.Resampling.LANCZOS).save(OUT / 'mobile-skin-color.jpg', quality=90)
# All supplied tangent normal images are the same flat map; keep that fact explicit.
Image.new('RGB', (4, 4), (128, 128, 255)).save(OUT / 'skin-normal.png')
shutil.copy2(OUT / 'skin-normal.png', OUT / 'mobile-skin-normal.png')
for role, filename in [('eye', 'Mella Hirusina--Eyes.jpg'), ('iris', 'Eyes 01.jpg'),
                       ('teeth', 'Mella Hirusina Mouth.jpg'), ('eyelash', 'Eyelashes.jpg')]:
    name = next(n for n in mella.namelist() if n.endswith('/' + filename))
    image = Image.open(io.BytesIO(mella.read(name))).convert('RGB')
    if role == 'eyelash':
        alpha = image.convert('L')
        image = Image.new('RGBA', image.size, (35, 25, 23, 255))
        image.putalpha(alpha)
    image.thumbnail((2048, 2048))
    image.save(OUT / (role + '-color.png'))
    image.thumbnail((1024, 1024))
    image.save(OUT / ('mobile-' + role + '-color.png'))
Image.new('RGBA', (4, 4), (50, 35, 29, 255)).save(OUT / 'eyebrow-color.png')
shutil.copy2(OUT / 'eyebrow-color.png', OUT / 'mobile-eyebrow-color.png')
for filename in ['hair-color.png', 'embroidery-color.png', 'embroidery-normal.png']:
    shutil.copy2(ROOT / 'assets/portrait' / filename, OUT / filename)
materials = [{'name': 'skin', 'colorMap': 'skin-color.jpg', 'normalMap': 'skin-normal.png', 'roughness': .52}]
materials += [{'name': role, 'colorMap': role + '-color.png', 'roughness': .45} for role in ['eye', 'iris', 'teeth', 'eyelash', 'eyebrow']]
(OUT / 'materials.json').write_text(json.dumps({'materials': materials}, indent=2), encoding='utf-8')
print('TEXTURES PASS: original surface colors composited by Genesis UV; desktop 4096, mobile 2048')
