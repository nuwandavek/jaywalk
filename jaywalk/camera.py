"""Cameras on the car. In a scene file, or in a file of their own (jaywalk/cameras/):

cameras:
  - {name: front}                                               # everything has a default
  - {name: rear, forward: -2.3, up: 1.1, yaw: 180, fov: 90}
  - {name: roof, forward: 0, up: 1.9, lens: fisheye, fov: 190, size: [800, 800]}
"""
import math
import re
from dataclasses import dataclass, field, fields
from pathlib import Path

FOLDER = Path(__file__).with_name('cameras')
CUBE = [(0, 0), (90, 0), (-90, 0), (0, 90), (0, -90), (180, 0)]     # yaw, pitch of the flat pictures a wide fisheye is made of
OVERLAP = math.tan(math.radians(47.5))
MOST = 2048
LEAST = 520          # the game's page does not get smaller than this


@dataclass
class Camera:
    name: str = ''
    forward: float = .55            # metres from the middle of the car
    right: float = 0
    up: float = 1.32                # metres above the road
    yaw: float = 0                  # degrees, to the right
    pitch: float = math.degrees(-.02)       # degrees, up
    roll: float = 0                 # degrees, clockwise
    lens: str = 'pinhole'           # or fisheye
    fov: float = None               # degrees, across the picture; default: 50 from top to bottom, fisheye 180 across
    focal: float = None             # instead of fov: focal length in pixels
    distortion: list = field(default_factory=lambda: [0, 0, 0, 0])      # fisheye: k1 to k4, as in OpenCV
    size: tuple = None              # width, height; default: that of the run
    depth: bool = False             # also how far away everything is

    def __post_init__(self):
        def bad(why):
            raise ValueError(f'camera {self.name or "without a name"}: {why}')
        for k in ('forward', 'right', 'up', 'yaw', 'pitch', 'roll', 'fov', 'focal'):
            v = getattr(self, k)
            if (v is not None or k not in ('fov', 'focal')) and (isinstance(v, bool) or not isinstance(v, (int, float)) or not math.isfinite(v)):
                bad(f'{k} must be a number, not {v!r}')
        if self.name and not re.fullmatch(r'[\w-]+', str(self.name)):
            bad('a name may have letters, digits, _ and -')
        if self.name in ('log', 'light'):
            bad('this name is taken')
        if self.lens not in ('pinhole', 'fisheye'):
            bad(f'lens is pinhole or fisheye, not {self.lens!r}')
        if self.fov is not None and self.focal is not None:
            bad('give fov or focal, not both')
        if self.focal is not None and self.focal <= 0:
            bad('focal must be more than 0')
        most = 360 if self.lens == 'fisheye' else 150
        if self.fov is not None and not 1 <= self.fov <= most:
            bad(f'fov must be from 1 to {most} for a {self.lens} lens')
        if not isinstance(self.depth, bool):
            bad(f'depth is true or false, not {self.depth!r}')
        self.distortion = [float(k) for k in self.distortion] + [0.] * (4 - len(self.distortion))
        if len(self.distortion) > 4 or any(self.distortion) and self.lens != 'fisheye':
            bad('distortion is k1 to k4 of a fisheye lens')
        if self.size is not None:
            self.size = size(self.size)

    def spread(self, a):
        """Fisheye: how far from the middle, in focal lengths, light from the angle a arrives."""
        k = self.distortion
        return a * (1 + a**2 * (k[0] + a**2 * (k[1] + a**2 * (k[2] + a**2 * k[3]))))

    def angle(self, r):
        """The other way round; the lens must not fold over before that."""
        low, last = 0, 0
        for i in range(1, 1801):
            a = math.radians(i / 10)
            now = self.spread(a)
            if now >= r:
                return low + (a - low) * (r - last) / (now - last)
            if now <= last:
                break
            low, last = a, now
        return low

    def spec(self, standard):
        """What the game needs to know: angles in radians, and the flat pictures to draw."""
        w, h = self.size or standard
        out = {'name': self.name, 'size': [w, h], 'lens': self.lens, 'distortion': self.distortion, 'depth': self.depth,
               **{k: getattr(self, k) for k in ('forward', 'right', 'up')}, **{k: math.radians(getattr(self, k)) for k in ('yaw', 'pitch', 'roll')}}
        if self.pitch == Camera.pitch:
            out['pitch'] = -.02
        if self.lens == 'pinhole':
            if self.focal or self.fov:
                side = w / 2 / self.focal if self.focal else math.tan(math.radians(self.fov / 2))
                up = side * h / w
            else:
                up = math.tan(math.radians(25))
                side = up * w / h
            return {**out, 'focal': w / 2 / side, 'views': [{'yaw': 0, 'pitch': 0, 'side': side, 'up': up}]}
        half = math.radians((self.fov or 180) / 2)
        focal = self.focal or w / 2 / self.spread(half)
        if focal <= 0:
            raise ValueError(f'camera {self.name}: this distortion folds the picture over')
        if not self.focal and abs(self.angle(self.spread(half)) - half) > .02:
            raise ValueError(f'camera {self.name}: with this distortion the lens cannot see {math.degrees(2 * half):.0f} degrees')
        corner = self.angle(math.hypot(w, h) / 2 / focal)
        edge = min(corner, max(self.angle(w / 2 / focal), math.pi / 2)) + 1e-4       # black outside the lens's circle
        if edge < math.radians(50):
            tan = math.tan(edge) * 1.02
            return {**out, 'focal': focal, 'edge': edge, 'views': [{'yaw': 0, 'pitch': 0, 'side': tan, 'up': tan}]}
        used = set()
        for i in range(61):
            for j in range(61):
                x, y = (i / 60 - .5) * w / focal, (j / 60 - .5) * h / focal
                a = self.angle(math.hypot(x, y))
                if a > edge or math.hypot(x, y) == 0:
                    continue
                s = math.sin(a) / math.hypot(x, y)
                d = (x * s, -y * s, math.cos(a))                # right, up, ahead
                for n, (yaw, pitch) in enumerate(CUBE):
                    f = [(0, 0, 1), (1, 0, 0), (-1, 0, 0), (0, 1, 0), (0, -1, 0), (0, 0, -1)][n]
                    if sum(p * q for p, q in zip(d, f)) >= max(map(abs, d)) / OVERLAP:
                        used.add(n)
        return {**out, 'focal': focal, 'edge': edge, 'views': [{'yaw': math.radians(CUBE[n][0]), 'pitch': math.radians(CUBE[n][1]), 'side': OVERLAP, 'up': OVERLAP} for n in sorted({0} | used)]}


def size(value):
    """960x600, or [960, 600]"""
    try:
        w, h = (int(n) for n in (value.split('x') if isinstance(value, str) else value))
    except (ValueError, TypeError, AttributeError):
        raise ValueError(f'a size is like 960x600, not {value!r}') from None
    if not (64 <= w <= 4096 and 64 <= h <= 4096):
        raise ValueError(f'a size must be from 64 to 4096, not {w}x{h}')
    return w, h


def rig(cameras=None):
    """A list of cameras, from a list of settings, or from a file (its name, or its path). None: one camera behind the windscreen."""
    if isinstance(cameras, (str, Path)):
        import yaml
        path = Path(cameras)
        if not path.exists() and not path.suffix:
            path = FOLDER / f'{cameras}.yaml'
        if not path.exists():
            raise ValueError(f'no cameras "{cameras}"; there are ' + ', '.join(sorted(p.stem for p in FOLDER.glob('*.yaml'))))
        cameras = yaml.safe_load(path.read_text())
        cameras = cameras.get('cameras') if isinstance(cameras, dict) else cameras
        if not cameras:
            raise ValueError(f'{path.name}: there are no cameras in it')
    out, known = [], {f.name for f in fields(Camera)}
    if cameras is not None and (not isinstance(cameras, (list, tuple)) or not cameras):
        raise ValueError('cameras must be a list')
    for i, c in enumerate(cameras or [{}], 1):
        if not isinstance(c, Camera):
            if not isinstance(c, dict):
                raise ValueError(f'camera {i}: expected settings like {{name: front, fov: 90}}, not {c!r}')
            if set(c) - known:
                raise ValueError(f'camera {i}: unknown {", ".join(sorted(map(str, set(c) - known)))}; known are {", ".join(sorted(known))}')
            c = Camera(**c)
        c.name = c.name or f'camera_{i}'
        out.append(c)
    names = [c.name for c in out]
    if len(set(names)) < len(names):
        raise ValueError('two cameras have the same name')
    for c in out:
        if c.depth and f'{c.name}_depth' in names:
            raise ValueError(f'camera {c.name}_depth: this name is taken by the depth of {c.name}')
    return out


def sheet(specs):
    """How large to draw, so that every camera gets enough detail."""
    need = [s['size'] if s['lens'] == 'pinhole' else [min(MOST, math.ceil(2 * s['focal'] * v['side'])) for v in s['views'][:1]] * 2 for s in specs]
    w, h = (max(n[k] for n in need) for k in (0, 1))
    more = max(1, LEAST / w, LEAST / h)                  # smaller pictures are drawn larger, and then made smaller
    return math.ceil(w * more), math.ceil(h * more)
