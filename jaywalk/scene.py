"""A scene: where the drive starts, how far it goes, and who else is there. Written as a small YAML file."""
from dataclasses import dataclass, field, fields, replace
from pathlib import Path

from .camera import rig
from .city import cities, city

DOING = {'person': {'cross', 'stand'}, 'car': {'drive', 'stop', 'brake_hard', 'cut_in', 'parked'}}


@dataclass
class Scene:
    name: str = 'free drive'
    city: str = 'nyc'                               # a folder in cities/
    start: object = None                            # a street, "street, neighbourhood", or {x, z, yaw}
    lane: str = None                                # left or right at the start; default: right, or left if the first turn is left
    metres: float = 300                             # length of the route
    turns: list = field(default_factory=list)       # e.g. [left, straight, right]: what to do at the next junctions
    speed: float = 0                                # m/s at the start
    seed: int = 0                                   # another seed = other traffic
    cars: int = 30
    people: int = 70
    careless: float = .15                           # share of the people who cross without looking, 0-1
    light_cycle: float = 90                         # seconds from green to the next green, at every traffic light
    light_start: float = None                       # at the start, the first light on the route turned green this many seconds ago; default: by the seed
    hour: float = None                              # time of day, 0-24
    vehicle: str = 'sedan'
    time_limit: float = None                        # seconds; default: 3 m/s on average, and one whole round of a traffic light
    actors: list = field(default_factory=list)      # {type, ahead, lane, side, speed, do, when, hold}
    cameras: object = None                          # a list of {name, forward, up, yaw, lens, fov, ...}, or the name of a file; see camera.py
    about: str = ''

    def __post_init__(self):
        if not 40 <= self.light_cycle <= 240:
            raise ValueError(f'{self.name}: light_cycle is 40 to 240 seconds, not {self.light_cycle}')
        if self.light_start is not None and not 0 <= self.light_start < self.light_cycle:
            raise ValueError(f'{self.name}: light_start is 0 to less than light_cycle ({self.light_cycle:g}), not {self.light_start}')
        if self.time_limit is None:
            self.time_limit = self.light_cycle + self.metres / 3
        if not 0 <= self.careless <= 1:
            raise ValueError(f'{self.name}: careless is a share from 0 to 1, not {self.careless}')
        for a in self.actors:
            check(a, self.name)
        try:
            self.cameras = rig(self.cameras)
        except ValueError as e:
            raise ValueError(f'{self.name}: {e}') from None

    def with_seed(self, seed):
        return replace(self, seed=seed)

    def place(self):
        streets = city(self.city).streets()
        if self.start is None:
            raise ValueError(f'{self.name}: where does it start? For example: start: {next(iter(streets))}')
        if isinstance(self.start, dict):
            return {k: float(self.start[k]) for k in ('x', 'z', 'yaw')}
        street, _, area = (part.strip() for part in self.start.partition(','))
        spots = streets.get(street)
        if not spots:
            near = [s for s in streets if street.lower() in s.lower()][:6]
            raise ValueError(f'{self.name}: no street called "{street}"' + (f'; did you mean {", ".join(near)}?' if near else ''))
        spots = [s for s in spots if area.lower() in s['place'].lower()] or None
        if not spots:
            raise ValueError(f'{self.name}: {street} does not run through "{area}"; it runs through ' + ', '.join(sorted({s["place"] for s in streets[street]})))
        side = self.lane or ('left' if self.turns[:1] == ['left'] else 'right')
        spots = [s for s in spots if s['lane'] in (side, 'only')] or spots
        best = max(spots, key=lambda s: (s['lane'] == side, s['metres']))
        return {k: best[k] for k in ('x', 'z', 'yaw')}


def check(a, where):
    known = {'type', 'ahead', 'lane', 'side', 'speed', 'do', 'when', 'hold'}
    if 'type' not in a:
        raise ValueError(f'{where}: every actor needs a type, for example cab or person')
    if set(a) - known:
        raise ValueError(f'{where}: unknown {", ".join(sorted(set(a) - known))} for a {a["type"]}; known are {", ".join(sorted(known))}')
    can = DOING['person' if a['type'] == 'person' else 'car']
    if a.get('do') and a['do'] not in can:
        raise ValueError(f'{where}: a {a["type"]} cannot "{a["do"]}"; it can {", ".join(sorted(can))}')
    if set(a.get('when') or {}) - {'ego_within', 'after'}:
        raise ValueError(f'{where}: "when" takes ego_within (metres) or after (seconds)')


def load(path):
    import yaml
    name, path = str(path), Path(path)
    if path.suffix and not path.exists():
        raise ValueError(f'no file {path}')
    if not path.suffix:                                     # "sf/lombard", or only "lombard" when one city has it
        found = [s for s in scenes() if name in (s, s.partition('/')[2])]
        if len(found) != 1:
            raise ValueError(f'which one: {" or ".join(found)}?' if found else f'no scene "{name}"; there are ' + ', '.join(scenes()))
        where, _, stem = found[0].partition('/')
        path = city(where).folder / 'scenes' / f'{stem}.yaml'
    data = yaml.safe_load(path.read_text())
    odd = set(data) - {f.name for f in fields(Scene)}
    if odd:
        raise ValueError(f'{path.name}: unknown {", ".join(sorted(odd))}')
    home = path.resolve().parent.parent
    own = {'city': home.name} if (home / 'city.yaml').exists() else {}
    return Scene(**{'name': path.stem, **own, **data})


def scenes(where=None):
    """All scenes, or those of one city, as city/name."""
    return [f'{c}/{s}' for c in ([where] if where else cities()) for s in city(c).scenes()]
