"""Build runtime maps from the original atlases, without changing model data."""
from pathlib import Path

from PIL import Image


assets = Path(__file__).resolve().parents[1] / 'assets'
source = assets / 'mella'
roughness = (source / 'skin-roughness.png').read_bytes()
for character in ('tripo-06', 'tripo-07'):
    if (assets / character / 'skin-roughness.png').read_bytes() != roughness:
        raise ValueError(f'{character} no longer shares the skin roughness atlas')

for name, size, quality in [('eye-color', 1024, 92), ('iris-color', 1024, 95),
                            ('teeth-color', 512, 88), ('eyelash-color', 1024, 92),
                            ('skin-roughness', 2048, 94), ('mobile-skin-roughness', 1024, 94)]:
    with Image.open(source / (name.removeprefix('mobile-') + '.png')) as image:
        texture = image.resize((size, size), Image.Resampling.LANCZOS)
        target = source / f'studio-{name}.webp'
        texture.save(target, quality=quality, method=5, alpha_quality=100)
        with Image.open(target) as check:
            check.load()
            assert check.size == texture.size
            if 'A' in texture.getbands():
                assert check.getchannel('A').tobytes() == texture.getchannel('A').tobytes()
        print(f'{target.name}: {size}px, {target.stat().st_size} bytes')
