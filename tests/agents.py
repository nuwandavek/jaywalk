"""The agent API without the game: what an agent sees, how often it is asked, and when its answers count.  uv run python tests/agents.py"""
import math
from types import SimpleNamespace

import numpy as np

from jaywalk.agents import Agent, Control, Plan, Seat, check, moved


class Fake:
    """A world that only counts, with a car that goes straight north at 10 m/s."""
    hz, specs, vehicle = 20, [{'name': 'front'}, {'name': 'extra'}], {'wheelbase': 2.8, 'max_steer': .61}

    def __init__(self):
        self.n = 0
        self.look()

    def look(self):
        t = self.n / self.hz
        self.state = SimpleNamespace(time=t, speed=10, objects=['secret'], images={'front': np.zeros((4, 4, 3), np.uint8), 'extra': np.ones((4, 4, 3), np.uint8)}, depths={},
                                     route=[(i, 0) for i in range(1, 60)], pose={'x': 0, 'y': 0, 'z': -10 * t, 'yaw': 0})

    def tick(self):
        self.n += 1
        self.look()


def ask(kind, ticks):
    world, agent = Fake(), kind()
    seat, out = Seat(world, agent), []
    for _ in range(ticks):
        out.append(seat.control())
        world.tick()
    return out, agent


def fails(what, error, words):
    try:
        what()
    except error as e:
        assert words in str(e), e
        return True
    raise AssertionError(f'no error about "{words}"')


class Counting(Agent):
    subscribe, asked = ['speed'], 0

    def act(self, seen):
        self.asked += 1
        return Control(gas=self.asked / 100)


def test_asked_on_every_tick():
    out, agent = ask(Counting, 10)
    assert agent.asked == 10 and [round(c.gas * 100) for c in out] == list(range(1, 11))


def test_slower_agent_keeps_its_last_answer():
    out, agent = ask(type('Slow', (Counting,), {'hz': 5}), 12)
    assert agent.asked == 3 and [round(c.gas * 100) for c in out] == [1] * 4 + [2] * 4 + [3] * 4


def test_late_answers_count_later():
    out, _ = ask(type('Late', (Counting,), {'hz': 10, 'latency': .15}), 8)
    assert [round(c.gas * 100) for c in out] == [0, 0, 0, 1, 1, 2, 2, 3]


def test_sees_only_what_it_subscribed_to():
    class Look(Agent):
        subscribe, cameras = ['images'], [{'name': 'front'}]

        def act(self, seen):
            assert list(seen.images) == ['front'] and seen.image.max() == 0
            fails(lambda: seen.objects, AttributeError, "did not subscribe to 'objects'")
            fails(lambda: seen.depth, AttributeError, "did not subscribe to 'depths'")
            fails(lambda: seen.lidar, AttributeError, "there is no 'lidar'")
            fails(lambda: seen.image.__setitem__(0, 1), ValueError, 'read-only')
            return Control()
    ask(Look, 1)


def test_a_plan_stays_where_it_was_made():
    class Turn(Agent):
        hz, subscribe = 1, []

        def act(self, seen):
            return Plan([(i, 0 if i < 12 else i - 12) for i in range(1, 40)], 10)
    out, _ = ask(Turn, 20)
    assert abs(out[0].steer) < .02 < out[8].steer < out[14].steer, [round(c.steer, 3) for c in out]


def test_moving_a_path():
    a, b = {'x': 3, 'z': 4, 'yaw': .3}, {'x': -2, 'z': 9, 'yaw': 2}
    back = moved(moved([(5, 1), (9, -2)], a, b), b, a)
    assert np.allclose(back, [(5, 1), (9, -2)])
    assert np.allclose(moved([(10, 0)], {'x': 0, 'z': 0, 'yaw': 0}, {'x': 0, 'z': -4, 'yaw': math.pi / 2}), [(0, -6)])


def test_mistakes():
    make = lambda **k: type('Mine', (Agent,), k)
    fails(lambda: check(make(subscribe=['lidar'])), ValueError, "cannot subscribe to 'lidar'")
    fails(lambda: check(make(subscribe='images')), ValueError, 'is a list')
    fails(lambda: check(make(hz=7), 20), ValueError, 'must divide')
    fails(lambda: check(make(latency=100)), ValueError, 'seconds')
    fails(lambda: Seat(Fake(), make(subscribe=['depths'])()), ValueError, 'World.of')
    fails(lambda: ask(make(subscribe=[], act=lambda self, seen: None), 1), TypeError, 'not NoneType')
    fails(lambda: ask(make(subscribe=[], act=lambda self, seen: Control(steer=math.nan)), 1), ValueError, 'not finite')


for name, test in list(globals().items()):
    if name.startswith('test_'):
        test()
        print('ok    ', name[5:].replace('_', ' '))
print('\nall good')
