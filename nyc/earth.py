"""Where is that in the real New York? The city is laid out in metres east and south of a corner in SoHo, on the
UTM map grid (zone 18, WGS84), so every place has a latitude and a longitude."""
import math

ORIGIN = 40.7233, -74.0003
A, F, K0, LON0 = 6378137.0, 1 / 298.257223563, .9996, math.radians(-75)
N = F / (2 - F)
R = A / (1 + N) * (1 + N ** 2 / 4 + N ** 4 / 64)
ALPHA = N / 2 - 2 * N ** 2 / 3 + 5 * N ** 3 / 16, 13 * N ** 2 / 48 - 3 * N ** 3 / 5, 61 * N ** 3 / 240
BETA = N / 2 - 2 * N ** 2 / 3 + 37 * N ** 3 / 96, N ** 2 / 48 + N ** 3 / 15, 17 * N ** 3 / 480
DELTA = 2 * N - 2 * N ** 2 / 3 - 2 * N ** 3, 7 * N ** 2 / 3 - 8 * N ** 3 / 5, 56 * N ** 3 / 15


def grid(lat, lon):
    """Degrees to metres on the map grid: east, north."""
    lat, lon, e = math.radians(lat), math.radians(lon) - LON0, 2 * math.sqrt(N) / (1 + N)
    t = math.sinh(math.atanh(math.sin(lat)) - e * math.atanh(e * math.sin(lat)))
    xi, eta = math.atan2(t, math.cos(lon)), math.atanh(math.sin(lon) / math.hypot(1, t))
    return (5e5 + K0 * R * (eta + sum(a * math.cos(2 * j * xi) * math.sinh(2 * j * eta) for j, a in enumerate(ALPHA, 1))),
            K0 * R * (xi + sum(a * math.sin(2 * j * xi) * math.cosh(2 * j * eta) for j, a in enumerate(ALPHA, 1))))


EAST, NORTH = grid(*ORIGIN)


def city(lat, lon):
    """Degrees to the city's x and z."""
    e, n = grid(lat, lon)
    return e - EAST, NORTH - n


def latlon(x, z):
    """The city's x and z to degrees."""
    xi, eta = (NORTH - z) / (K0 * R), (EAST + x - 5e5) / (K0 * R)
    a = xi - sum(b * math.sin(2 * j * xi) * math.cosh(2 * j * eta) for j, b in enumerate(BETA, 1))
    b = eta - sum(b * math.cos(2 * j * xi) * math.sinh(2 * j * eta) for j, b in enumerate(BETA, 1))
    c = math.asin(math.sin(a) / math.cosh(b))
    return math.degrees(c + sum(d * math.sin(2 * j * c) for j, d in enumerate(DELTA, 1))), math.degrees(LON0 + math.atan2(math.sinh(b), math.cos(a)))
