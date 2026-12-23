"""Make the shared cars (cars.bin, sheet_a.webp, sheet_b.webp) from what the two games' own cars are made of. Only needed to add or change cars:
run export_nyc.js and export_sf.js in the console of each running game, save what they give as nyc.json and sf.json, then
    uv run --with numpy --with pillow python shared/cars/make.py <folder with the two files>
cars.bin: length of the head, head (JSON), numbers; everything gzipped. A corner is place (3 x 16 bit, 1/4000 m), normal (4 x 8), place on the sheet (2 x 16), and
[finish, shade, -, -] (4 x 8). Cars look along -z, each comes in detail (parts) and light (far). finish: 0 as on the sheet, 1 glass, 2 headlight, 3 tail light, 4 siren, 5 cut out, 6 lit sign.
On the sheets alpha 1 = the colour is what you see, .5 = it is taken from the car's paint."""
import base64
import gzip
import json
import struct
import sys
from pathlib import Path

import numpy as np
from PIL import Image

HERE = Path(__file__).resolve().parent
FROM = Path(sys.argv[1])
SF = {'hatch': 'hatch', 'hybrid': 'hybrid', 'electric': 'electric', 'cuv': 'cuv', 'wagon': 'wagon', 'minivan': 'minivan', 'van': 'van', 'truck': 'truck', 'sedan': 'classic', 'coach': 'coach', 'robo': 'robotaxi'}
nyc, sf = (json.loads((FROM / f'{n}.json').read_text()) for n in ('nyc', 'sf'))
head, body = {'cars': {}}, b''


def numbers(text, kind, across):
    return np.frombuffer(base64.b64decode(text), kind).reshape(-1, across)


def add(name, sheet, far, at, up, uv, fin, index, wheel, hubs, clear, size, look):
    """index: corners, three for each triangle; wheel: which wheel each corner turns with, 0 = none; clear: per triangle, see-through"""
    global body
    parts, tri = [], index.reshape(-1, 3)
    if far:                                                         # the light one, for a distance: a single piece
        wheel, hubs = np.zeros(len(at), int), []
    for w in range(len(hubs) + 1):
        for see in (False, True):
            t = tri[(wheel[tri[:, 0]] == w) & (clear == see)]
            if not len(t):
                continue
            used, new = np.unique(t, return_inverse=True)
            spot = at[used] - (hubs[w - 1] if w else 0)
            columns = [np.c_[np.round(spot * 4000), np.zeros(len(used))].astype('<i2'), up[used].astype('i1'), np.round(np.clip(uv[used], 0, 1) * 65535).astype('<u2'), fin[used].astype('u1'), new.reshape(-1).astype('<u4')]
            parts.append({'wheel': w, 'clear': see, 'at': len(body), 'corners': len(used), 'count': int(new.size)})
            body += b''.join(c.tobytes() for c in columns)
    if far:
        head['cars'][name]['far'] = parts
        return
    head['cars'][name] = {'sheet': sheet, 'size': [round(float(x), 3) for x in size], 'paint': look, 'hubs': [[round(float(x), 3) for x in h] for h in hubs], 'parts': parts}


# New York's: a picture for each kind of surface, put side by side on one sheet
side, layers = nyc['size'][0], list(nyc['layers'])
sheet = Image.new('RGBA', (4 * side, 4 * side))
for i, l in enumerate(layers):
    sheet.paste(Image.frombytes('RGBA', (side, side), gzip.decompress(base64.b64decode(nyc['layers'][l]))), (i % 4 * side, i // 4 * side))
sheet.save(HERE / 'sheet_a.webp', quality=88, alpha_quality=100, exact=True, method=6)
for name, both in nyc['cars'].items():
    for far, c in enumerate(both):
        at, up, uv, kind, axle = numbers(c['position'], 'f4', 3), numbers(c['normal'], 'i1', 4), numbers(c['uv'], 'f4', 2), numbers(c['kind'], 'u1', 4), numbers(c['axle'], 'f4', 3).round(3)
        where = np.array([layers.index(str(k)) for k in kind[:, 0]])
        uv = (np.clip(uv, .002, .998) + np.c_[where % 4, where // 4]) / 4
        fin = np.zeros((len(at), 4)); fin[:, 1] = kind[:, 2]; k = kind[:, 1]
        fin[:, 0] = np.select([k == 1, k == 2, (k == 3) | (k == 4), k == 5, k == 6, k == 7], [1, np.where(at[:, 2] < 0, 2, 3), np.where(at[:, 2] < 0, 2, 3), 4, 5, 6], 0)
        hubs = [h for h in np.unique(axle, axis=0) if h[1] > 0]
        wheel = np.zeros(len(at), int)
        for i, h in enumerate(hubs):
            wheel[(axle == h).all(1)] = i + 1
        index = numbers(c['index'], '<u4', 1).ravel()
        low, high = at.min(0), at.max(0)
        front, rear = -min(h[2] for h in hubs), max(h[2] for h in hubs)
        look = nyc['look'][name]
        add(name, 'a', far, at, up, uv, fin, index, wheel, hubs, np.zeros(len(index) // 3, bool), (high[2] - low[2], 2 * np.abs(at[wheel > 0][:, 0]).max() + .03, high[1], front, rear), [look >> 16 & 255, look >> 8 & 255, look & 255])

atlas = np.array(Image.open(HERE.parent.parent / 'cities/sf/original/cars/atlas.webp').convert('RGBA'))
atlas[..., 3] = 255 - np.clip(atlas[..., 3].astype(int) - 128, 0, 127)
Image.fromarray(atlas).save(HERE / 'sheet_b.webp', quality=88, alpha_quality=100, exact=True, method=6)
for name, called in SF.items():
    k = next(k for k in sf['kinds'] if k['id'] == name)
    for far, c in enumerate(sf['cars'][name]):
        flip = np.array([-1, 1, -1])
        at, up = numbers(c['position'], 'f4', 3) * flip, numbers(c['normal'], 'i1', 4) * np.array([-1, 1, -1, 1])
        uv, mat, hub = numbers(c['uv'], '<u2', 2) / 65535, numbers(c['mat'], 'u1', 4), numbers(c['hub'], 'f4', 4)
        m = mat[:, 0] & 15
        fin = np.zeros((len(at), 4)); fin[:, 0] = np.select([(m == 2) | (m == 12) | (m == 8), m == 3, m == 4, (m == 9) | (m == 13)], [1, 2, 3, 6], 0); fin[:, 1] = mat[:, 3]
        turns = (hub[:, 3] > .5) & (hub[:, 3] < 2.5)
        spots = np.where(turns[:, None], hub[:, :3] * flip, 0).round(3)
        hubs = [h for h in np.unique(spots, axis=0) if h[1] > 0]
        wheel = np.zeros(len(at), int)
        for i, h in enumerate(hubs):
            wheel[(spots == h).all(1)] = i + 1
        index = numbers(c['index'], '<u4', 1).ravel()
        hard, soft = index[:c['hard']], index[c['from']:c['from'] + c['soft']]
        index = np.r_[hard, soft]
        clear = np.r_[np.zeros(len(hard) // 3, bool), np.ones(len(soft) // 3, bool)]
        keep = hub[index.reshape(-1, 3)[:, 0], 3] < 10.5                    # signs that are only out while a passenger gets in
        add(called, 'b', far, at, up, uv, fin, index.reshape(-1, 3)[keep].ravel(), wheel, hubs, clear[keep], (k['len'], k['wide'], k['high'], k['front'], -k['rear']), [200, 202, 204])

text = json.dumps(head, separators=(',', ':')).encode()
text += b' ' * (-(4 + len(text)) % 4)
(HERE / 'cars.bin').write_bytes(gzip.compress(struct.pack('<I', len(text)) + text + body, 9, mtime=0))
print({n: (c['size'], len(c['hubs']), sum(p['count'] for p in c['parts']) // 3) for n, c in head['cars'].items()})
