# /// script
# dependencies = ["numpy", "scikit-image"]
# ///
"""The map of San Francisco for `show`: streets from the game's street graph, the shore from its hills. Made once: uv run cities/sf/map.py"""
import gzip
import json
import struct
from pathlib import Path

import numpy as np
from skimage.measure import approximate_polygon, find_contours

HERE = Path(__file__).resolve().parent
KINDS = {'motorway': 0, 'trunk': 1, 'primary': 2, 'secondary': 3, 'tertiary': 4, 'motorway_link': 4, 'residential': 5, 'unclassified': 5, 'service': 6}      # smaller = more important


def read(name):
    """The game's packed files: a header, then arrays, some stored as differences and some with their bytes sorted."""
    data = gzip.decompress((HERE / 'original/world' / name).read_bytes())
    start = 4 + struct.unpack('<I', data[:4])[0]
    head, out = json.loads(data[4:start]), {}
    for key, (kind, at, count, *how) in head['arrays'].items():
        t, how = np.dtype(kind), how[0] if how else 0
        raw = np.frombuffer(data, np.uint8, count * t.itemsize, start + at)
        if how & 16 and t.itemsize > 1:
            raw = raw.reshape(t.itemsize, count).T.reshape(-1)
        a, step = np.frombuffer(raw.tobytes(), t), how & 15
        if step:
            a = np.frombuffer(raw.tobytes(), t.str.replace('i', 'u')).astype(np.int64)
            a = (a >> 1) ^ -(a & 1) if t.itemsize > 1 else a.copy()
            for i in range(step):
                a[i::step] = np.cumsum(a[i::step])
            a = a.astype(t)
        out[key] = a
    return head['meta'], out


meta, far = read('far.bin')
wide, deep, cell, x0, z0 = meta['hills']
hills = np.pad(far['hills'].reshape(deep, wide) / 10, 1, constant_values=-9)
land = []
for ring in find_contours(hills, .7):
    if len(ring) > 24:
        ring = approximate_polygon(ring, .2)
        land.append(np.rint(np.stack([(ring[:, 1] - 1) * cell + x0, (ring[:, 0] - 1) * cell + z0], 1)).astype(int).reshape(-1).tolist())
meta, g = read('graph.bin')
streets, names, at = [], [''], 0
number = {'': 0}
for i, n in enumerate(g['e_n'].astype(int)):
    line, at = g['e_pts'][2 * at:2 * (at + n)].reshape(-1, 2) / 10, at + n
    kind = KINDS.get(meta['classes'][g['e_cls'][i]], 9)
    if kind == 9 and not g['e_lanes'][i]:
        continue
    name = meta['names'][g['e_name'][i]]
    if name not in number:
        number[name] = len(names)
        names.append(name)
    p = np.rint(line * 2).astype(int)
    streets.append([number[name], kind, round((int(g['e_wl'][i]) + int(g['e_wr'][i])) / 10), *np.diff(p, axis=0, prepend=0).reshape(-1).tolist()])
(HERE / 'map.json').write_text(json.dumps({'about': 'Streets: OpenStreetMap contributors, ODbL, as in ridearoundsf.com. Shore: its hills (USGS).', 'land': land, 'parks': [], 'names': names, 'streets': streets}, separators=(',', ':')))
print(len(streets), 'streets,', len(land), 'rings of land,', len(names), 'names,', (HERE / 'map.json').stat().st_size // 1000, 'kB')
