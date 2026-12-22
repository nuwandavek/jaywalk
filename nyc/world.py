"""The world as your program sees it: spawn, control, tick."""
import time
from dataclasses import dataclass, field

from .drivers import Control
from .engine import Engine
from .live import Live
from .scene import Scene, check
from .score import Judge


@dataclass
class State:
    """What is known after a tick. In the car's frame: x = metres ahead, y = metres to the right, angles grow to the right."""
    image: object                 # the camera's picture: height x width x 3, RGB; None if not asked for
    time: float                   # s
    speed: float                  # m/s
    accel: float                  # m/s2
    lateral_accel: float          # m/s2, right is positive
    yaw_rate: float               # rad/s
    steering_angle: float         # front wheels, rad
    pose: dict                    # x, y, z, yaw in the city
    route: list                   # the way to go: a point (x, y) for each of the next 60 metres
    speed_limit: float            # m/s
    route_offset: float           # metres beside the route
    light: dict                   # next traffic light: {colour, distance}, or None
    progress: float               # metres of the route done
    route_length: float
    off_road: float               # metres driven off the road
    driven: float
    objects: list                 # everyone near: {kind, x, y, yaw, speed, length, width, actor}
    events: list = field(default_factory=list)


FINE = 't', 'x', 'y', 'z', 'yaw', 'speed', 'accel', 'lateral_accel', 'yaw_rate', 'steering_angle'


class Actor:
    def __init__(self, world, id):
        self.world, self.id = world, id

    def do(self, what, **more):
        """Now: actor.do('brake_hard'). Later: actor.do('cut_in', when={'ego_within': 12})."""
        self.world.engine.ask('order', id=self.id, set={'do': what, **more})

    @property
    def state(self):
        """Where it is, seen from our car; None when out of sight."""
        return next((o for o in self.world.state.objects if o['actor'] == self.id), None)


class World:
    """with World(scene) as world:  state = world.state;  while not world.done:  state = world.tick(Control(gas=.4))"""

    def __init__(self, scene=None, *, hz=20, size=(960, 600), camera=None, images=True, graphics='fast', watch=False, realtime=False, **scene_options):
        if 120 % hz or hz < 10:
            raise ValueError('hz must be 10, 12, 15, 20, 24, 30, 40, 60 or 120')
        self.scene = scene or Scene(**scene_options)
        self.hz, self.images, self.done, self.control = hz, images, None, Control()
        self.realtime, self.next = realtime, 0
        s = self.scene
        self.live, self.feed = None, watch or None          # watch: True, or the runner's feed
        if watch is True:
            self.live = Live(title=s.name)
            self.feed = self.live.feed()
            print('watch: ' + self.live.url, flush=True)
        self.engine = None
        try:
            self.engine = Engine({'seed': s.seed, 'start': s.place(), 'vehicle': s.vehicle, 'cars': s.cars, 'people': s.people, 'graphics': graphics}, size)
            head, image = self.engine.ask('begin', images, size=size, camera=camera or {}, hour=s.hour, speed=s.speed,
                                          route={'metres': s.metres, 'turns': s.turns}, actors=s.actors)
        except BaseException:
            self.close()
            raise
        self.vehicle, self.camera = head['vehicle'], head['camera']
        self.actors = [Actor(self, i) for i in head['actors']]
        self.state, self.fine = State(image, **head['state']), []        # fine: the car at every 1/120 s of the last tick, see FINE
        self.judge = Judge(s, hz)
        if self.feed:
            self.feed.start(s)

    def tick(self, control=None, image=None):
        """Apply the control, let 1/hz seconds pass, and return the new State."""
        self.control = control or self.control
        wanted = self.images if image is None else image
        if self.realtime:
            time.sleep(max(0, self.next - time.time()))
            self.next = max(self.next, time.time()) + 1 / self.hz
        seen = bool(self.feed and self.feed.wants())
        head, picture = self.engine.ask('tick', wanted or seen, dt=1 / self.hz, control=vars(self.control))
        self.state, self.fine = State(picture, **head['state']), head['fine']
        self.done = self.judge.watch(self.state) or self.done
        if self.feed:
            self.feed.show(self.state, self.control, self.done, seen)
            if not wanted:
                self.state.image = None                     # the driver did not ask for it
        return self.state

    def spawn(self, type, ahead=30, **more):
        """world.spawn('cab', ahead=25, speed=8, do='brake_hard', when={'ego_within': 15})"""
        actor = {'type': type, 'ahead': ahead, **more}
        check(actor, 'spawn')
        head, _ = self.engine.ask('spawn', actor=actor)
        self.actors.append(Actor(self, head['id']))
        return self.actors[-1]

    @property
    def score(self):
        return self.judge.result()

    def close(self):
        if self.engine:
            self.engine.close()
        if self.live:
            if getattr(self, 'judge', None) and self.judge.last:
                self.live.result(self.score)
            self.live.close()
            self.live = None

    def __enter__(self):
        return self

    def __exit__(self, *_):
        self.close()
