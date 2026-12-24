"""The world as your program sees it: spawn, control, tick."""
import time
from dataclasses import dataclass, field, replace
from functools import cached_property

from .agents import Control
from .agents import check as check_agent
from .camera import rig, sheet
from .camera import size as measure
from .city import city
from .engine import Engine
from .live import Live
from .road import Depths, Road, own
from .scene import Scene, check
from .score import Judge


@dataclass
class State:
    """What is known after a tick. In the car's frame: x = metres ahead, y = metres to the right, angles grow to the right."""
    image: object                 # the first camera's picture: height x width x 3, RGB; None if not asked for
    images: dict                  # the pictures of all cameras, by name
    time: float                   # s
    speed: float                  # m/s
    accel: float                  # m/s2
    lateral_accel: float          # m/s2, right is positive
    yaw_rate: float               # rad/s
    steering_angle: float         # front wheels, rad
    pose: dict                    # x, y, z, yaw, pitch in the city
    route: list                   # the way to go: a point (x, y) for each of the next 60 metres
    speed_limit: float            # m/s
    route_offset: float           # metres beside the route
    light: dict                   # next traffic light: {colour, distance}, or None
    progress: float               # metres of the route done
    route_length: float
    off_road: float               # metres driven off the road
    driven: float
    objects: list                 # everyone near: {id, kind, x, y, up, yaw, speed, length, width, height, seen, actor}
    events: list = field(default_factory=list)
    depths: Depths = field(default_factory=lambda: Depths({}))         # metres, for cameras with depth: true
    road: Road = field(default_factory=Road, repr=False)

    @property
    def depth(self):
        """Of the first camera that has it: height x width, metres."""
        return next(iter(self.depths.values()), None)

    @cached_property
    def lanes(self):
        """Every lane within 80 m: {id, street, use, width, centre, left, right, left_type, right_type}; the lines are arrays of (x, y)."""
        return self.road.near(self.pose)

    @cached_property
    def lane(self):
        """The one we are in: {offset, heading, width, left, right, ...}: metres right of its middle, and to its lines; or None."""
        return own(self.road.near(self.pose, 12))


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

    def __init__(self, scene=None, *, hz=20, size=(960, 600), cameras=None, depth=False, images=True, graphics='fast', watch=False, realtime=False, **scene_options):
        if 120 % hz or hz < 10:
            raise ValueError('hz must be 10, 12, 15, 20, 24, 30, 40, 60 or 120')
        self.scene = scene or Scene(**scene_options)
        self.city = city(self.scene.city)
        self.hz, self.images, self.done, self.control = hz, images, None, Control()
        self.realtime, self.next = realtime, 0
        s = self.scene
        self.cameras = rig(cameras) if cameras is not None else s.cameras        # cameras given here go before those of the scene
        if depth:
            self.cameras = rig([replace(c, depth=True) for c in self.cameras])
        if not images:
            self.cameras = self.cameras[:1]                  # only for watching
        specs = [c.spec(measure(size)) for c in self.cameras]
        size = sheet(specs)
        self.live, self.feed = None, watch or None          # watch: True, or the runner's feed
        if watch is True:
            self.live = Live(title=s.name)
            self.feed = self.live.feed()
            print('watch: ' + self.live.url, flush=True)
        self.engine = None
        try:
            self.engine = Engine(self.city, {'seed': s.seed, 'start': s.place(), 'vehicle': s.vehicle, 'cars': s.cars, 'people': s.people, 'careless': s.careless, 'light_cycle': s.light_cycle, 'graphics': graphics}, size, specs)
            head, pictures = self.engine.ask('begin', images, unseen=not images and not self.feed, size=size, cameras=specs, hour=s.hour, speed=s.speed,
                                          route={'metres': s.metres, 'turns': s.turns}, actors=s.actors, light_start=s.light_start)
        except BaseException:
            self.close()
            raise
        self.vehicle, self.specs, self.road = head['vehicle'], specs, Road()
        self.actors = [Actor(self, i) for i in head['actors']]
        self.state, self.fine = self._state(pictures, head), []        # fine: the car at every 1/120 s of the last tick, see FINE
        self.judge = Judge(s, hz)
        if self.feed:
            self.feed.start(s)

    @classmethod
    def of(cls, agent, scene=None, *, cameras=None, images=False, **options):
        """A world with what this agent needs: its cameras, and depth if it wants that. cameras: more of them, that it does not see.
        images: draw them even if the agent does not look."""
        check_agent(agent, options.get('hz', 20))
        if agent.cameras is not None:
            own = rig(agent.cameras)
            cameras = rig([*own, *(rig(cameras) if cameras is not None else [])])
        else:
            own = cameras = rig(cameras if cameras is not None else (scene.cameras if scene else None))
        if 'depths' in agent.subscribe:
            cameras = [replace(c, depth=True) if c in own else c for c in cameras]
        return cls(scene, cameras=cameras, images=images or bool({'images', 'depths'} & set(agent.subscribe)), **options)

    def _state(self, pictures, head):
        self.road.add(head['roads'])
        images, deep = pictures or ({}, {})
        return State(images.get(self.cameras[0].name), images, **head['state'], depths=Depths(deep), road=self.road)

    def tick(self, control=None, image=None):
        """Apply the control, let 1/hz seconds pass, and return the new State. image: a picture of this tick, yes or no; default: as in World(images=...)."""
        self.control = control or self.control
        wanted = self.images if image is None else image
        if self.realtime:
            time.sleep(max(0, self.next - time.time()))
            self.next = max(self.next, time.time()) + 1 / self.hz
        seen = bool(self.feed and self.feed.wants())
        head, pictures = self.engine.ask('tick', wanted or seen, dt=1 / self.hz, control=vars(self.control))
        self.state, self.fine = self._state(pictures, head), head['fine']
        self.done = self.judge.watch(self.state) or self.done
        if self.feed:
            self.feed.show(self.state, self.control, self.done, seen)
            if not wanted:
                self.state.image, self.state.images, self.state.depths = None, {}, Depths({})                     # nobody asked for it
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
