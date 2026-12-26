"""Transfer the existing CC0 MakeHuman facial target as a smooth local field."""
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parents[1]
out = ROOT / 'assets/portrait'
base = np.array([[float(x) for x in line.split()[1:4]]
    for line in (ROOT / 'assets/base.obj').read_text().splitlines() if line.startswith('v ')])


def target(path):
    result = np.zeros_like(base)
    for line in path.read_text().splitlines():
        if line and not line.startswith('#'):
            values = line.split()
            result[int(values[0])] = [float(x) for x in values[1:]]
    return result


asian = target(ROOT / 'assets/asian-female-young.target')
caucasian = target(out / 'caucasian-female-young.target')
source = base / 10 + [0, .82, 0]
selected = (source[:, 1] > 1.39) & (np.arange(len(source)) < 13380)
source = source[selected]
delta = (asian - caucasian)[selected] / 10
# Keep the existing adult head height; transfer cheek, nasal and orbital planes.
delta[:, 1] -= np.median(delta[:, 1])
delta *= [.52, .26, .46]
np.savez(out / 'face-field.npz', points=source, delta=delta)
print(f'FACE FIELD PASS: {len(source)} control points, finite={np.isfinite(delta).all()}')
