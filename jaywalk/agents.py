"""What drives the car. The world runs the loop: it asks the agent, moves one tick, and asks again. The agent sees only
what it subscribed to, and only answers; it cannot touch the world."""
import importlib.util
import math
import sys
import time
from dataclasses import astuple, dataclass
from pathlib import Path
from types import SimpleNamespace


# what an agent can subscribe to. A real car has sensors for the first group (here they are exact, without noise) ...
SENSORS = {
    'images': 'pictures by camera name, height x width x 3, RGB; image is the first one',
    'speed': 'm/s', 'accel': 'm/s2, forward', 'lateral_accel': 'm/s2, to the right', 'yaw_rate': 'rad/s, to the right', 'steering_angle': 'front wheels, rad',
    'position': 'like GPS and a compass: {lat, lon, heading}, heading in rad from north, to the right',
    'route': 'the way to go: (metres ahead, metres right), one point per metre, 60 m',
    'speed_limit': 'm/s',
}
# ... and the second group is the game's own knowledge. The results say which of these an agent used.
TRUTH = {
    'depths': 'metres by camera name, height x width; depth is the first one',
    'objects': 'everyone within 80 m', 'lane': 'where we are in our lane', 'lanes': 'all lanes within 80 m',
    'light': 'the next traffic light: {colour, distance}', 'route_offset': 'metres right of the route', 'pose': 'x, y, z, yaw, pitch in the city',
}
STREAMS = {**SENSORS, **TRUTH}


@dataclass
class Control:
    steer: float = 0          # -1 full left ... 1 full right (front wheels at 35 degrees)
    gas: float = 0            # 0..1
    brake: float = 0          # 0..1
    handbrake: bool = False
    reverse: bool = False     # gas drives backwards


@dataclass
class Plan:
    """For models that say where to go instead of moving the pedals. The car is steered along it on every tick, until there is a new one."""
    path: list                # (metres ahead, metres right), seen from where the car was when act() was called
    speed: float              # m/s


class Agent:
    """Your model goes in a class like this."""
    subscribe = ['images', 'speed', 'route']        # names from STREAMS; time is always there
    cameras = None                                  # its own cameras: a list as in a scene, or a name from jaywalk/cameras; None: those of the scene
    hz = None                                       # how often act() is asked, for example 10; None: on every tick
    latency = 0                                     # seconds from seeing to doing: the answer counts only then

    def setup(self):
        """Load the model. Once per worker, before the first drive."""

    def reset(self, info):
        """A new drive begins. info: vehicle {length, width, wheelbase, max_steer, ...}, cameras {name: place and lens}, hz."""

    def act(self, seen):
        """Return a Control or a Plan."""
        raise NotImplementedError


class Seen:
    """What the agent gets: the streams it subscribed to, as attributes."""

    def __init__(self, **streams):
        self.__dict__.update(streams)

    def __getattr__(self, name):
        stream = {'image': 'images', 'depth': 'depths'}.get(name, name)
        raise AttributeError(f"the agent did not subscribe to '{stream}'; add it to subscribe" if stream in STREAMS else f"there is no '{name}'; there are {', '.join(STREAMS)}")


def check(agent, hz=None):
    """A mistake in the settings shows before the first drive."""
    name = agent.__name__ if isinstance(agent, type) else type(agent).__name__
    if isinstance(agent.subscribe, str) or set(agent.subscribe) - set(STREAMS):
        wrong = agent.subscribe if isinstance(agent.subscribe, str) else ', '.join(sorted(map(str, set(agent.subscribe) - set(STREAMS))))
        raise ValueError(f'{name}: cannot subscribe to {wrong!r}; subscribe is a list with any of {", ".join(STREAMS)}')
    if agent.hz is not None and (agent.hz <= 0 or hz and hz % agent.hz):
        raise ValueError(f'{name}: hz is {agent.hz}, but the world runs at {hz or "--hz"}; it must divide that')
    if not 0 <= agent.latency <= 2:
        raise ValueError(f'{name}: latency is in seconds, from 0 to 2')


class Seat:
    """Puts an agent in a world: shows it what it may see, at its own pace, and turns its answers into pedals."""

    def __init__(self, world, agent):
        check(agent, world.hz)
        self.world, self.agent, self.now, self.waiting, self.count, self.took = world, agent, None, [], 0, []
        self.every, self.delay = round(world.hz / (agent.hz or world.hz)), round(agent.latency * world.hz)
        self.mine = rig_names(agent) or [c['name'] for c in world.specs]
        short = [f'a picture from {n}' for n in self.mine if 'images' in agent.subscribe and n not in world.state.images]
        short += [f'the depth of {n}' for n in self.mine if 'depths' in agent.subscribe and n not in world.state.depths]
        if short:
            raise ValueError(f'the agent wants {short[0]}, but this world does not make it; use World.of(agent, ...)')
        agent.reset(SimpleNamespace(vehicle=world.vehicle, cameras={c['name']: c for c in world.specs if c['name'] in self.mine}, hz=agent.hz or world.hz))

    def seen(self):
        s, out = self.world.state, {'time': self.world.state.time}
        for name in self.agent.subscribe:
            if name == 'images':
                out['images'] = {n: still(s.images[n]) for n in self.mine}
                out['image'] = out['images'][self.mine[0]]
            elif name == 'depths':
                out['depths'] = {n: still(s.depths[n]) for n in self.mine}
                out['depth'] = out['depths'][self.mine[0]]
            elif name == 'position':
                lat, lon = self.world.city.latlon(s.pose['x'], s.pose['z'])
                out['position'] = {'lat': lat, 'lon': lon, 'heading': s.pose['yaw']}
            else:
                out[name] = getattr(s, name)
        return Seen(**out)

    def control(self):
        """What the pedals and the wheel do in the next tick."""
        if self.count % self.every == 0:
            began = time.perf_counter()
            answer = self.agent.act(self.seen())
            self.took.append(time.perf_counter() - began)
            self.waiting.append((self.count + self.delay, sound(answer), self.world.state.pose))
        while self.waiting and self.waiting[0][0] <= self.count:
            self.now = self.waiting.pop(0)
        self.count += 1
        if self.now is None:
            return Control()                            # it has not answered yet
        _, answer, then = self.now
        if isinstance(answer, Control):
            return answer
        return follow(moved(answer.path, then, self.world.state.pose), answer.speed, self.world.state, self.world.vehicle)


def drive(world, agent):
    """The loop. for state in drive(world, agent): ... to look on, or to change the world on the way."""
    agent.setup()
    seat = Seat(world, agent)
    while not world.done:
        yield world.tick(seat.control())


def rig_names(agent):
    from .camera import rig
    return [c.name for c in rig(agent.cameras)] if agent.cameras is not None else None


def still(array):
    """The same picture, but it cannot be written to: the video is made from it too."""
    out = array.view()
    out.flags.writeable = False
    return out


def sound(answer):
    if isinstance(answer, Control):
        numbers = astuple(answer)[:3]
    elif isinstance(answer, Plan):
        numbers = [answer.speed, *(n for p in answer.path for n in p)]
    else:
        raise TypeError(f'act() must return a Control or a Plan, not {type(answer).__name__}')
    if not all(math.isfinite(n) for n in numbers):
        raise ValueError(f'act() returned a number that is not finite: {answer}'[:300])
    return Control(*map(float, numbers), bool(answer.handbrake), bool(answer.reverse)) if isinstance(answer, Control) else answer


def moved(path, then, now):
    """A path seen from an earlier place, seen from here."""
    if then == now:
        return path
    s, c, S, C = math.sin(then['yaw']), math.cos(then['yaw']), math.sin(now['yaw']), math.cos(now['yaw'])
    out = []
    for x, y in path:
        dx, dz = then['x'] + x * s + y * c - now['x'], then['z'] - x * c + y * s - now['z']
        out.append((dx * S - dz * C, dx * C + dz * S))
    return out


def follow(path, speed, state, vehicle, look=None):
    """From a path and a speed to pedals; this is what happens with a Plan. path = [(metres ahead, metres right), ...]"""
    look = look or max(5, 1.1 * state.speed)
    x, y = next((p for p in path if math.hypot(*p) >= look and p[0] > 0), path[-1] if len(path) else (look, 0))
    back = vehicle['wheelbase'] / 2                 # measured from the rear axle
    d2 = (x + back) ** 2 + y ** 2
    angle = math.atan(2 * vehicle['wheelbase'] * y / d2) if d2 > 1 else 0
    push = (speed - state.speed) * .6
    gas, brake = (min(1, push + .12), 0) if push > -.12 and speed > .1 else (0, min(1, -push * .35))
    if speed <= .1:
        brake = max(brake, .25)
    return Control(max(-1, min(1, angle / vehicle['max_steer'])), max(0, gas), brake)


class Rules(Agent):
    """Knows exactly where everything is (no camera): follows the route, stops for lights and for what is in the way.
    A yardstick: a scene it cannot pass is probably unfair."""
    subscribe = ['speed', 'route', 'speed_limit', 'light', 'objects']

    def reset(self, info):
        self.vehicle, self.stopping = info.vehicle, False

    def act(self, s):
        room, top = 1e9, s.speed_limit
        for i in range(2, len(s.route) - 6, 3):                          # slow down for corners: at most 2.2 m/s2 sideways
            (ax, ay), (bx, by), (cx, cy) = s.route[i - 2], s.route[i + 2], s.route[min(len(s.route) - 1, i + 6)]
            bend = math.atan2(cy - by, cx - bx) - math.atan2(by - ay, bx - ax)
            bend = abs((bend + math.pi) % (2 * math.pi) - math.pi) / 4
            if bend > .01:
                corner = math.sqrt(2.2 / bend)
                top = min(top, math.sqrt(corner ** 2 + 2 * 1.8 * i))
        self.stopping = bool(s.light) and (s.light['colour'] == 'red' or s.light['colour'] == 'yellow' and (self.stopping or s.light['distance'] > s.speed ** 2 / 7))
        if self.stopping:                                                # yellow: decided once, not again halfway
            if s.light['distance'] > -1.5:
                room = min(room, s.light['distance'] - .5)
        nose, half = self.vehicle['length'] / 2, self.vehicle['width'] / 2
        for o in s.objects:
            if o['x'] < 0 or o['x'] > 60 or abs(o['y']) > 25:
                continue
            walks = o['kind'] in ('person', 'cyclist')
            away, moving = o['speed'] * math.cos(o['yaw']), o['speed'] * math.sin(o['yaw'])
            when = min(3.5, max(0, o['x'] - nose) / max(2, s.speed))     # where will it be when we get there
            size = abs(math.sin(o['yaw'])) * o['length'] / 2 + abs(math.cos(o['yaw'])) * o['width'] / 2
            along = abs(math.cos(o['yaw'])) * o['length'] / 2 + abs(math.sin(o['yaw'])) * o['width'] / 2
            for t in (0, when / 2, when, when + 1.2) if walks else (0, when / 2, when):
                x, y = o['x'] + (0 if away > 0 else away * t), o['y'] + moving * t
                near = min(range(len(s.route)), key=lambda i: (s.route[i][0] - x) ** 2 + (s.route[i][1] - y) ** 2, default=None)
                if near is None:
                    continue
                gap = math.hypot(s.route[near][0] - x, s.route[near][1] - y)
                if gap < half + size + ((1 if o['speed'] > .1 else .4) if walks else .25):
                    free = near + 1 - nose - along - (3 if walks else 2)
                    room = min(room, free + max(0, away) ** 2 / 7)
        if room < 1e8:
            top = min(top, math.sqrt(2 * 2.6 * max(0, room)))
        c = follow(s.route, top, s, self.vehicle)
        if room < s.speed ** 2 / 9:                                      # needs more than normal braking
            c.gas, c.brake = 0, 1
        return c


class Blind(Agent):
    """Follows the route at the speed limit and looks at nothing. Shows that the scenes are not passed by luck."""
    subscribe = ['route', 'speed_limit']

    def act(self, s):
        return Plan(s.route, s.speed_limit)


def find(name):
    """rules, blind, or your own: path/to/file.py:ClassName"""
    ours = {'rules': Rules, 'blind': Blind}
    if name in ours:
        return ours[name]
    file, _, cls = name.rpartition(':')
    if not file:
        raise ValueError(f'no agent "{name}"; use rules, blind, or path/to/file.py:ClassName')
    spec = importlib.util.spec_from_file_location('their_agent', file)
    if not spec or not Path(file).is_file():
        raise ValueError(f'no file {file}')
    module = importlib.util.module_from_spec(spec)
    sys.path.insert(0, str(Path(file).resolve().parent))            # so that it can import its neighbours
    spec.loader.exec_module(module)
    found = getattr(module, cls, None)
    if not (isinstance(found, type) and issubclass(found, Agent)):
        raise ValueError(f'{file} has no class {cls} that is an Agent')
    check(found)
    return found
