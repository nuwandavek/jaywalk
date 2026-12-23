"""The lanes around the car, and how far away things are."""
import math
from collections.abc import Mapping

import numpy as np

LINES = 'centre', 'left', 'right'


class Depths(Mapping):
    """Metres to everything, by camera: height x width, float32; inf where there is nothing (sky, or beyond 655 m).
    Worked out when you ask for it. raw has whole centimetres (uint16, 0 is nothing)."""

    def __init__(self, raw):
        self.raw, self.done = raw, {}

    def __getitem__(self, name):
        if name not in self.done:
            metres = self.raw[name] * np.float32(.01)
            metres[self.raw[name] == 0] = np.inf
            self.done[name] = metres
        return self.done[name]

    def __iter__(self):
        return iter(self.raw)

    def __len__(self):
        return len(self.raw)


class Road:
    """All lanes seen so far, in city coordinates. A lane's points go the way its traffic goes."""

    def __init__(self):
        self.lanes, self.points = [], []

    def add(self, lanes):
        self.lanes += lanes
        self.points += [{k: np.array(lane[k])[:, [0, 2]] for k in LINES} for lane in lanes]

    def near(self, pose, metres=80):
        """In the car's frame: x ahead, y to the right. Only the part within so many metres."""
        s, c, out = math.sin(pose['yaw']), math.cos(pose['yaw']), []
        turn, here = np.array([[s, c], [-c, s]]), np.array([pose['x'], pose['z']])
        for lane, points in zip(self.lanes, self.points):
            mine = {k: (p - here) @ turn for k, p in points.items()}
            close = np.flatnonzero(np.hypot(*mine['centre'].T) < metres)
            if len(close) < 2:
                continue
            part = slice(close[0], close[-1] + 1)
            out.append({**{k: lane[k] for k in ('id', 'street', 'use', 'width', 'left_type', 'right_type')}, **{k: v[part] for k, v in mine.items()}})
        return out


def own(lanes):
    """The lane the car is in, or None (at a crossing, or beside the road)."""
    best = None
    for lane in lanes:
        a, b = lane['centre'][:-1], lane['centre'][1:]
        d = b - a
        long = np.maximum((d * d).sum(1), 1e-9)
        t = np.clip(-(a * d).sum(1) / long, 0, 1)
        away = np.hypot(*(a + d * t[:, None]).T)
        i = int(away.argmin())
        if away[i] > lane['width'] / 2 or not -.02 < t[i] < 1.02:
            continue
        if i in (0, len(d) - 1) and abs(a[i] @ d[i] + t[i] * long[i]) > .3 * math.sqrt(long[i]):
            continue                            # before its start, or past its end
        heading = -math.atan2(d[i][1], d[i][0])                 # ours, against the lane's
        offset = float((a[i][1] * d[i][0] - a[i][0] * d[i][1]) / math.sqrt(long[i])) * -1           # we are so far right of its middle, seen its way
        if best is None or away[i] < best[0]:
            best = away[i], lane, offset, heading
    if not best:
        return None
    _, lane, offset, heading = best
    half = lane['width'] / 2
    return {'id': lane['id'], 'use': lane['use'], 'width': lane['width'], 'offset': round(offset, 3), 'heading': round(heading, 4), 'oncoming': abs(heading) > math.pi / 2,
            'left': round(half + offset, 3), 'right': round(half - offset, 3), 'left_type': lane['left_type'], 'right_type': lane['right_type']}
