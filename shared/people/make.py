"""Makes people.bin and the pictures beside it from San Francisco's files: Microsoft Rocketbox figures (MIT), without the bags and hats
that city adds, and only the movements a street needs.  python3 -I shared/people/make.py"""
import gzip
import json
import struct
from pathlib import Path

import numpy as np

HERE = Path(__file__).resolve().parent
FROM = HERE.parent.parent / 'cities/sf/game/people'
CLIPS = ['walk', 'stroll', 'brisk', 'jog', 'idle', 'idle2', 'look', 'talk', 'listen', 'text', 'call', 'sit', 'sit2', 'sittext', 'wtext', 'photo']
KIND = {'uint8': np.uint8, 'int8': np.int8, 'uint16': np.uint16, 'int16': np.int16}


def unpack(data):
    """The packing of that game: bytes of a number apart (16), and steps from the number `s` places earlier (s = low four bits)."""
    size, = struct.unpack('<I', data[:4])
    head, out = json.loads(data[4:4 + size]), {}
    for name, (kind, at, count, *how) in head['arrays'].items():
        kind, how = np.dtype(KIND[kind]), how[0] if how else 0
        raw = np.frombuffer(data, np.uint8, count * kind.itemsize, 4 + size + at)
        step, wide = how & 15, np.dtype(f'u{kind.itemsize}')
        if kind.itemsize == 2:
            v = raw[:count].astype(np.uint16) | raw[count:].astype(np.uint16) << 8 if how & 16 else np.frombuffer(raw.tobytes(), '<u2')
            if step:
                v = (v >> 1) ^ (0 - (v & 1)).astype(np.uint16)
        else:
            v = raw
        if step:
            pad = -count % step
            v = np.cumsum(np.pad(v, (0, pad)).reshape(-1, step), 0, dtype=wide).reshape(-1)[:count]
        out[name] = v.astype(wide).view(kind)
    return head['meta'], out


def signed(raw, part, n, scale):
    """Coordinates: low and high bytes apart, each the step from the one before."""
    v = raw[part * 2 * n:(part * 2 + 1) * n].astype(np.int32) | raw[(part * 2 + 1) * n:(part * 2 + 2) * n].astype(np.int32) << 8
    return np.cumsum((v >> 1) ^ -(v & 1)) / scale


def main():
    meta, a = unpack(gzip.decompress((FROM / 'crowd.bin').read_bytes()))
    n, chunks, size = len(a['part']), [], 0
    at = np.stack([signed(a['pos'], k, n, 8191) for k in range(3)], 1)
    uv = np.stack([signed(a['uv'], k, n, 16383) for k in range(2)], 1)
    part = a['part'] & 15

    def put(v):
        nonlocal size
        data = v.tobytes()
        data += bytes(-len(data) % 4)
        chunks.append(data)
        size += len(data)
        return size - len(data)

    figures = {}
    for name, level, first, count, start, corners, *box in meta['table']:
        if level > 1 or '+' in name or 'Child' in name or not name.split('_')[0] in ('Female', 'Male', 'Business', 'Sports', 'Delivery', 'Wood'):
            continue
        m = len(a['idx']) // 2
        steps = a['idx'][start:start + corners].astype(np.int32) | a['idx'][m + start:m + start + corners].astype(np.int32) << 8
        index, fresh = np.empty(corners, np.int32), 0                    # each corner: how far back from the next new one
        for i, step in enumerate(steps):
            index[i] = fresh - step
            fresh += step == 0
        tris = index.reshape(-1, 3)
        body = part[first:first + count]
        tris = tris[((body[tris] == 0) | (body[tris] > 7)).all(1)]          # 1 to 7: things to carry or wear
        used, tris = np.unique(tris, return_inverse=True)
        v = first + used
        xyz = np.array(box[:3]) + at[v] * np.array(box[3:])
        weight = a['wgt'].reshape(-1, 4)[v].astype(np.int32)
        weight[:, 3] = np.maximum(0, 255 - weight[:, :3].sum(1))
        figures.setdefault(name, {'rig': meta['figures'][name]['rig'], 'own': meta['own'].get(name, {}), 'levels': []})['levels'].append({
            'n': len(v), 'corners': tris.size, 'pos': put(np.round(xyz * 8000).astype(np.int16)), 'nor': put(a['nor'].reshape(-1, 2)[v]),
            'uv': put(np.round(np.clip(uv[v], 0, 1) * 65535).astype(np.uint16)), 'bone': put(a['bone'].reshape(-1, 4)[v]),
            'wgt': put(weight.astype(np.uint8)), 'idx': put(tris.reshape(-1).astype(np.uint16))})
    rigs, off = {}, 0
    for name, rig in meta['rigs'].items():
        cols, bones = rig['cols'], rig['bones']
        if name in ('m', 'f'):
            move = np.cumsum(a['move'][off:off + bones * 7 * cols].reshape(-1, cols), 1, dtype=np.int16)
            clips, take = {}, []
            for c in CLIPS:
                start, frames, dist, time = rig['clips'][c]
                clips[c] = [len(take), frames, dist, time]
                take += range(start, start + frames + 1)
            rigs[name] = {'bones': bones, 'cols': len(take), 'clips': clips, 'move': put(move[:, take])}
        off += bones * 7 * cols
    head = json.dumps({'figures': figures, 'rigs': rigs}).encode()
    head += b' ' * (-len(head) % 4)
    (HERE / 'people.bin').write_bytes(gzip.compress(struct.pack('<I', len(head)) + head + b''.join(chunks), 9, mtime=0))
    for f in ('colour.webp', 'mask.webp'):
        (HERE / f'people_{f}').write_bytes((FROM / f).read_bytes())
    print(len(figures), 'figures,', (HERE / 'people.bin').stat().st_size // 1024, 'KB')
    for f, d in figures.items():
        top = d['levels'][0]
        print(f, d['rig'], [(x['n'], x['corners'] // 3) for x in d['levels']], 'height', round(max(np.frombuffer(b''.join(chunks), np.int16, top['n'] * 3, top['pos']).reshape(-1, 3)[:, 1]) / 8000, 2))


if __name__ == '__main__':
    main()
