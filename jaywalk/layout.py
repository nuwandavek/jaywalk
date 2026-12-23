"""The arrangement of the results page, in layout.yaml."""
import re
from pathlib import Path

import yaml

FILE = Path(__file__).with_name('layout.yaml')
MOST = 48


def check(layout):
    """A layout with nothing else in it than what belongs there, or ValueError."""
    def pair(v, what, low=1, high=MOST):
        if not isinstance(v, (list, tuple)) or len(v) != 2 or any(type(n) is not int or not low <= n <= high for n in v):
            raise ValueError(f'{what} must be two whole numbers from {low} to {high}, not {v!r}')
        return list(v)
    if not isinstance(layout, dict) or type(layout.get('cameras')) is not int or not 0 <= layout['cameras'] <= 64:
        raise ValueError('a layout needs cameras: how many cameras it is for')
    grid, panels, taken = pair(layout.get('grid'), 'grid'), [], set()
    if not isinstance(layout.get('panels'), list) or not 1 <= len(layout['panels']) <= 64:
        raise ValueError('a layout needs panels')
    for p in layout['panels']:
        if not isinstance(p, dict) or not isinstance(p.get('show'), str) or not re.fullmatch(r'[\w ,-]{1,200}', p['show']):
            raise ValueError(f'a panel needs show, at and size, not {p!r}')
        (x, y), (w, h) = pair(p.get('at'), 'at'), pair(p.get('size'), 'size')
        cells = {(i, j) for i in range(x, x + w) for j in range(y, y + h)}
        if x + w - 1 > grid[0] or y + h - 1 > grid[1]:
            raise ValueError(f'{p["show"]} is larger than the grid')
        if cells & taken:
            raise ValueError(f'{p["show"]} covers another panel')
        taken |= cells
        panels.append({'show': p['show'], 'at': [x, y], 'size': [w, h]})
    return {'cameras': layout['cameras'], 'grid': grid, 'panels': panels}


def read():
    try:
        layouts = [check(x) for x in yaml.safe_load(FILE.read_text())['layouts']]
    except (yaml.YAMLError, KeyError, TypeError, OSError) as e:
        raise ValueError(f'{e}') from None
    if not layouts:
        raise ValueError('there are no layouts in it')
    return sorted(layouts, key=lambda x: x['cameras'])


def save(layout):
    """Put it in the place of the one for the same number of cameras. The explanation at the top stays."""
    new = check(layout)
    top = ''.join(line for line in FILE.read_text().splitlines(True) if line.startswith('#'))
    out = [top, 'layouts:\n']
    for x in sorted([x for x in read() if x['cameras'] != new['cameras']] + [new], key=lambda x: x['cameras']):
        out.append(f"- cameras: {x['cameras']}\n  grid: {x['grid']}\n  panels:\n")
        out += [f"  - {yaml.safe_dump(p, default_flow_style=True, sort_keys=False, width=1000).strip()}\n" for p in x['panels']]
    half = FILE.with_suffix('.part')
    half.write_text(''.join(out))
    half.replace(FILE)
