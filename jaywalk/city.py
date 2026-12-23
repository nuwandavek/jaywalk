"""The cities. Each is a folder in cities/ with a city.yaml, its game, its scenes, its streets and its map."""
import json
import math
from functools import lru_cache
from pathlib import Path

import yaml

ROOT = Path(__file__).resolve().parent.parent
HOME = ROOT / 'cities'

A, F, K0 = 6378137.0, 1 / 298.257223563, .9996
N = F / (2 - F)
R = A / (1 + N) * (1 + N ** 2 / 4 + N ** 4 / 64)
ALPHA = N / 2 - 2 * N ** 2 / 3 + 5 * N ** 3 / 16, 13 * N ** 2 / 48 - 3 * N ** 3 / 5, 61 * N ** 3 / 240
BETA = N / 2 - 2 * N ** 2 / 3 + 37 * N ** 3 / 96, N ** 2 / 48 + N ** 3 / 15, 17 * N ** 3 / 480
DELTA = 2 * N - 2 * N ** 2 / 3 - 2 * N ** 3, 7 * N ** 2 / 3 - 8 * N ** 3 / 5, 56 * N ** 3 / 15


class Utm:
    """Metres on the UTM map grid (WGS84), counted from a place: x east, z south."""

    def __init__(self, origin, zone):
        self.middle = math.radians(6 * zone - 183)
        self.east, self.north = self.grid(*origin)

    def grid(self, lat, lon):
        lat, lon, e = math.radians(lat), math.radians(lon) - self.middle, 2 * math.sqrt(N) / (1 + N)
        t = math.sinh(math.atanh(math.sin(lat)) - e * math.atanh(e * math.sin(lat)))
        xi, eta = math.atan2(t, math.cos(lon)), math.atanh(math.sin(lon) / math.hypot(1, t))
        return (5e5 + K0 * R * (eta + sum(a * math.cos(2 * j * xi) * math.sinh(2 * j * eta) for j, a in enumerate(ALPHA, 1))),
                K0 * R * (xi + sum(a * math.sin(2 * j * xi) * math.cosh(2 * j * eta) for j, a in enumerate(ALPHA, 1))))

    def place(self, lat, lon):
        e, n = self.grid(lat, lon)
        return e - self.east, self.north - n

    def latlon(self, x, z):
        xi, eta = (self.north - z) / (K0 * R), (self.east + x - 5e5) / (K0 * R)
        a = xi - sum(b * math.sin(2 * j * xi) * math.cosh(2 * j * eta) for j, b in enumerate(BETA, 1))
        b = eta - sum(b * math.cos(2 * j * xi) * math.sinh(2 * j * eta) for j, b in enumerate(BETA, 1))
        c = math.asin(math.sin(a) / math.cosh(b))
        return math.degrees(c + sum(d * math.sin(2 * j * c) for j, d in enumerate(DELTA, 1))), math.degrees(self.middle + math.atan2(math.sinh(b), math.cos(a)))


class Flat:
    """Metres east and south of a place, with a fixed number of metres per degree."""

    def __init__(self, origin, metres):
        (self.lat, self.lon), (self.down, self.across) = origin, metres

    def place(self, lat, lon):
        return (lon - self.lon) * self.across, (self.lat - lat) * self.down

    def latlon(self, x, z):
        return self.lat - z / self.down, self.lon + x / self.across


class City:
    def __init__(self, name):
        self.name, self.folder = name, HOME / name
        about = yaml.safe_load((self.folder / 'city.yaml').read_text())
        self.title, self.port = about['title'], about['port']
        self.site = self.folder / 'game'
        self.grid = {'utm': Utm, 'flat': Flat}[about['grid'].pop('kind')](**about['grid'])
        self.latlon, self.place = self.grid.latlon, self.grid.place

    @lru_cache
    def streets(self):
        """Places to start from: {street: [{x, z, yaw, place, lane, metres}]}"""
        return json.loads((self.folder / 'streets.json').read_text())

    def scenes(self):
        return sorted(p.stem for p in (self.folder / 'scenes').glob('*.yaml'))


@lru_cache
def city(name):
    if name not in cities():
        raise ValueError(f'no city "{name}"; there are ' + ', '.join(cities()))
    return City(name)


@lru_cache
def cities():
    return sorted(p.parent.name for p in HOME.glob('*/city.yaml'))
