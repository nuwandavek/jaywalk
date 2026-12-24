"""Depth in every city, from the first picture on, and it leaves the drive as it was.  uv run python tests/depth.py"""
from concurrent.futures import ThreadPoolExecutor

import numpy as np

from jaywalk import Control, World, load
from jaywalk.city import cities


def drive(job):
    name, depth = job
    with World(load(f'{name}/person_crosses'), size=(480, 300), depth=depth) as world:
        for _ in range(40):
            state = world.tick(Control(gas=.3))
        if depth:
            seen = np.isfinite(state.depth)
            assert seen.mean() > .5, f'{name}: depth is mostly empty'
            assert state.depth[-1].min() < 10 < state.depth[seen].max(), f'{name}: the road before us is near, the houses are far'
        return state.pose, [(o['id'], o['x'], o['y']) for o in state.objects]


if __name__ == '__main__':
    jobs = [(c, d) for c in cities() for d in (False, True)]
    with ThreadPoolExecutor(2) as pool:
        out = dict(zip(jobs, pool.map(drive, jobs)))
    for c in cities():
        assert out[c, False] == out[c, True], f'{c}: depth changed the drive'
    print('all good')
