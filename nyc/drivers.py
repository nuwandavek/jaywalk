"""What a driver is, and a simple one to compare with."""
import importlib.util
import math
from dataclasses import dataclass


@dataclass
class Control:
    steer: float = 0          # -1 full left ... 1 full right (front wheels at 35 degrees)
    gas: float = 0            # 0..1
    brake: float = 0          # 0..1
    handbrake: bool = False
    reverse: bool = False     # gas drives backwards


class Driver:
    """Your model goes in a class like this. act() gets a State every tick:
    state.image (height, width, 3), state.speed, state.route (points ahead, in metres: ahead, right), ..."""

    def reset(self, scene, vehicle):
        self.vehicle = vehicle

    def act(self, state):
        raise NotImplementedError


def follow(path, speed, state, vehicle, look=None):
    """For models that give a path instead of pedals: path = [(metres ahead, metres right), ...], speed = m/s wanted."""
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


class Rules(Driver):
    """Knows exactly where everything is (no camera): follows the route, stops for lights and for what is in the way.
    A yardstick: a scene it cannot pass is probably unfair."""

    def act(self, s):
        room, top = 1e9, s.speed_limit
        for i in range(2, len(s.route) - 6, 3):                          # slow down for corners: at most 2.2 m/s2 sideways
            (ax, ay), (bx, by), (cx, cy) = s.route[i - 2], s.route[i + 2], s.route[min(len(s.route) - 1, i + 6)]
            bend = math.atan2(cy - by, cx - bx) - math.atan2(by - ay, bx - ax)
            bend = abs((bend + math.pi) % (2 * math.pi) - math.pi) / 4
            if bend > .01:
                corner = math.sqrt(2.2 / bend)
                top = min(top, math.sqrt(corner ** 2 + 2 * 1.8 * i))
        if s.light and (s.light['colour'] == 'red' or s.light['colour'] == 'yellow' and s.light['distance'] > s.speed ** 2 / 7):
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


class Blind(Driver):
    """Follows the route at the speed limit and looks at nothing. Shows that the scenes are not passed by luck."""

    def act(self, s):
        return follow(s.route, s.speed_limit, s, self.vehicle)


def find(name):
    """rules, blind, or your own: path/to/file.py:ClassName"""
    ours = {'rules': Rules, 'blind': Blind}
    if name in ours:
        return ours[name]
    file, _, cls = name.rpartition(':')
    if not file:
        raise ValueError(f'no driver "{name}"; use rules, blind, or path/to/file.py:ClassName')
    spec = importlib.util.spec_from_file_location('their_driver', file)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return getattr(module, cls)
