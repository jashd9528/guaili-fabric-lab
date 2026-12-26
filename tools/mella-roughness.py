"""Composite original roughness using the existing Genesis four-tile UV layout."""
import gzip
import io
import json
import zipfile
from pathlib import Path

from PIL import Image, ImageDraw, ImageFilter

ROOT = Path(__file__).resolve().parents[1]
TILES = {'Face': 0, 'Lips': 0, 'Ears': 0, 'EyeSocket': 0, 'Torso': 1,
         'Legs': 2, 'Toenails': 2, 'Arms': 3, 'Fingernails': 3}
ROUGHNESS = [round(255 * .32 + .48 * value) for value in range(256)]


def build(output):
    downloads = Path.home() / 'Downloads'
    with zipfile.ZipFile(downloads / 'IM00042071-01_Genesis8FemaleStarterEssentials.zip') as base, \
         zipfile.ZipFile(downloads / 'nc - mella hirusina for genesis 8 female.zip') as mella:
        def read(suffix):
            raw = base.read(next(n for n in base.namelist() if n.endswith(suffix)))
            return json.loads(gzip.decompress(raw) if raw[:2] == b'\x1f\x8b' else raw)

        geometry = read('/Female/Genesis8Female.dsf')['geometry_library'][0]
        uv_set = read('/Female/UV Sets/DAZ 3D/Base/Base Female.dsf')['uv_set_library'][0]
        seams = {(face, vertex): uv for face, vertex, uv in uv_set['polygon_vertex_indices']}
        uvs = uv_set['uvs']['values']
        groups = geometry['polygon_material_groups']['values']
        size = 2048
        atlas = Image.new('L', (size * 2, size * 2), round(.6 * 255))
        regions = []
        for group, tile in TILES.items():
            mask = Image.new('L', (size, size))
            draw = ImageDraw.Draw(mask)
            for i, face in enumerate(geometry['polylist']['values']):
                if groups[face[1]] != group:
                    continue
                coords = [uvs[seams.get((i, v), v)] for v in face[2:]]
                tile_u = int(min(u for u, _ in coords) + .001)
                draw.polygon([((u-tile_u)*(size-1), (1-v)*(size-1)) for u, v in coords], fill=255)
            name = next(n for n in mella.namelist() if '/Skin Default/' in n
                        and n.rsplit('/', 1)[-1].startswith(group + '_Roughness_'))
            source = Image.open(io.BytesIO(mella.read(name))).convert('L')
            texture = source.resize((size, size), Image.Resampling.LANCZOS).point(ROUGHNESS)
            atlas.paste(texture, (tile % 2 * size, tile // 2 * size), mask.filter(ImageFilter.MaxFilter(7)))
            regions.append({'group': group, 'tile': tile, 'source_range': source.getextrema(),
                            'mapped_range': texture.getextrema(), 'mask_pixels': mask.histogram()[255]})
    output.mkdir(parents=True, exist_ok=True)
    atlas.save(output / 'skin-roughness.png')
    atlas.resize((2048, 2048), Image.Resampling.BOX).save(output / 'mobile-skin-roughness.png')
    return {'status': 'PASS', 'desktop': [4096, 4096], 'mobile': [2048, 2048],
            'mapping': '0.32 + 0.48 * gray', 'atlas_range': atlas.getextrema(), 'regions': regions}


if __name__ == '__main__':
    print(json.dumps(build(ROOT / 'assets/mella')))
