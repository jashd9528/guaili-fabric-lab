"""Fit leg cloth to the evaluated portrait, not the low-resolution source cage."""
import json
from pathlib import Path

import numpy as np

root = Path(__file__).resolve().parents[1]
assets = root / 'assets/mella'
meta = json.loads((assets / 'portrait.json').read_text())['parts']['upper']
raw = (assets / 'portrait.bin').read_bytes()
def values(field, dtype):
    item = meta[field]
    return np.frombuffer(raw, dtype=dtype, count=item['length'], offset=item['offset'])

points = values('position', '<f4').reshape(-1, 3).astype(float)
triangles = points[values('index', '<u4').reshape(-1, 3)]
low, high = triangles[:, :, 1].min(1), triangles[:, :, 1].max(1)
sections = json.loads((assets / 'fit-sections.json').read_text())
count = 0
for row in range(sections['rows']):
    y = row * sections['height'] / (sections['rows'] - 1)
    if y > 2.82:
        break  # The upper stocking is already cut directly from the body.
    crossing = triangles[(low <= y) & (high > y)]
    for side in [-1, 1]:
        faces = crossing[(crossing[:, :, 0] * side > 0).all(1)]
        segments = []
        for triangle in faces:
            ends = []
            for a, b in zip(triangle, np.roll(triangle, -1, axis=0)):
                if (a[1] <= y < b[1]) or (b[1] <= y < a[1]):
                    ends.append((a + (b-a) * ((y-a[1])/(b[1]-a[1])))[[0, 2]])
            if len(ends) == 2:
                segments.append(ends)
        segments = np.array(segments)
        center = (segments.min((0, 1)) + segments.max((0, 1))) / 2
        a, edge = segments[:, 0] - center, segments[:, 1] - segments[:, 0]
        radii = []
        for theta in np.linspace(-np.pi, np.pi, sections['columns'] + 1):
            dx, dz = np.sin(theta), np.cos(theta)
            det = dx * edge[:, 1] - dz * edge[:, 0]
            valid = np.abs(det) > 1e-12
            r = (a[valid, 0]*edge[valid, 1] - a[valid, 1]*edge[valid, 0]) / det[valid]
            t = (a[valid, 0]*dz - a[valid, 1]*dx) / det[valid]
            hits = r[(r > 0) & (t >= 0) & (t <= 1)]
            if not len(hits):
                raise ValueError(f'Open leg contour: row={row}, side={side}, angle={theta}')
            radii.append(float(hits.min()))
        sections['legs'][row][0 if side < 0 else 1] = [*center.tolist(), radii]
        count += 1
(assets / 'fit-sections.json').write_text(json.dumps(sections), encoding='utf-8')
print(f'FIT PASS: {count} leg contours sampled from evaluated mesh; body and torso unchanged')
