"""light_cycle and light_start in every city: a car stands and watches the first traffic light.  uv run python tests/lights.py"""
from concurrent.futures import ThreadPoolExecutor
from dataclasses import replace

from jaywalk import Control, World
from jaywalk.scene import Scene, load

STAND = Control(brake=1)


def watch(place, seconds, **settings):
    """The first light's changes, as [(second, colour)]"""
    seen = []
    with World(replace(load(place), cars=0, people=0, time_limit=500, **settings)) as world:
        for _ in range(int(seconds * world.hz)):
            s = world.tick(STAND)
            assert s.light, f'{place}: no traffic light in sight'
            if not seen or seen[-1][1] != s.light['colour']:
                seen.append((s.time, s.light['colour']))
    return seen


def check(place, start):
    a = watch(place, 62, start=start, light_cycle=60, light_start=0)
    b = watch(place, 31, start=start, light_cycle=60, light_start=30)
    print(place, 'from green:', a, '\n   30 s later:', b, flush=True)
    assert [c for _, c in a[:4]] == ['green', 'yellow', 'red', 'green'], 'green first, then round once'
    assert abs(a[2][0] - a[1][0] - 3.5) < .1, 'amber takes 3.5 s'
    assert abs(a[3][0] - 60) < .1, 'the next green comes after light_cycle'
    again = next(t for t, c in b if c == 'green' and t > 1)
    assert abs(again - 30) < .1, 'light_start moves the light'


def refused(**settings):
    try:
        Scene(start={'x': 0, 'z': 0, 'yaw': 0}, **settings)
    except ValueError:
        return
    raise AssertionError(f'{settings} should be refused')


for bad in ({'light_cycle': 10}, {'light_cycle': 900}, {'light_start': -1}, {'light_start': 90}, {'light_cycle': 60, 'light_start': 70}):
    refused(**bad)
with ThreadPoolExecutor() as pool:
    list(pool.map(check, ('nyc/traffic_lights', 'sf/traffic_lights'), ('8th Avenue, Chelsea', {'x': 903.7, 'z': -1676.9, 'yaw': -1.729})))
print('\nall good')
