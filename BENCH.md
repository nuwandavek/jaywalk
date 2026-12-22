# Driving New York from Python

Same city, same physics, same traffic as the game in the browser. The difference is who holds the clock:

| | The game | The bench |
|---|---|---|
| Who drives | you, with the keys | your program |
| Time | runs by itself | waits for `tick()` |
| Where | a browser tab | hidden copies on this computer, several at once |
| Same seed | a new drive each time | the same drive each time |

## Run it

```bash
uv run nyc list
uv run nyc run
uv run nyc run --seeds 2 --workers 6
uv run nyc run cut_in turn_left --driver examples/my_driver.py:MyDriver
```

Each run makes a folder in `results/` with one video and one log per episode, and `results.json`.
The bench needs `ffmpeg` for the videos and a headless Chrome (`uvx playwright install chromium-headless-shell`, or set `NYC_CHROME`).

## Watch it live

```bash
uv run nyc run --workers 6 --watch
uv run nyc run busy_avenue --watch --realtime
```

The run prints an address such as `http://<Spark's Tailscale address>:8771`. Open it on any computer in your Tailscale network.
The game runs and is drawn on the Spark; the page only shows the pictures. Click a drive to enlarge it, click again to go back.
Leave the page open: the next run with `--watch` appears by itself.

For a window of its own without tabs, on a Mac with Chrome:

```bash
open -na "Google Chrome" --args --app=http://<address>:8771
```

`--realtime` keeps drives from going faster than real time. In your own script: `World(..., watch=True, realtime=True)`.
Pictures are only sent while somebody watches, and watching does not change the drive.

## Watch it afterwards

```bash
uv run nyc run busy_avenue --size 1928x1208 --show
uv run nyc show
```

`--show` gives a link when the run is done; `nyc show` has all earlier runs in `results/`.
Speed, pedals, wheel angle and sideways acceleration run along with the video. Click in the plots to jump, use the arrow keys to go one picture at a time.

## The log

Two files per episode, next to the video:

| File | One line per | Holds |
|---|---|---|
| `.csv` | 1/120 s (every step of the physics) | time, latitude, longitude, x, y, z, heading, speed, forward and sideways acceleration, turning speed, front wheel angle, steer, gas, brake |
| `.jsonl` | tick (20 a second, or `--hz`), one per picture | the same, and speed limit, distance beside the route, progress, traffic light, events |

Units are m, s, rad. Positions are of the car's middle. Latitude and longitude are WGS84: the city is laid out on the real map grid (UTM 18N), `nyc/earth.py` converts both ways.
Cars and people nearby (`state.objects`) are not in the log.

## Speed

Pictures are packed on the graphics card and handed over through a file in memory, so they cost almost nothing.
On a DGX Spark at 1928x1208: one copy about 50 steps a second; six copies with video about 190 together. 20 steps are one second of driving.
The same seed gives the same drive, to the last digit in the log. The pictures are the same except for faint noise (on average below 1 of 255).

## Your own driver

Copy `examples/my_driver.py`. `act(state)` is called every tick and returns `Control(steer, gas, brake)`.
If your model gives a path instead of pedals, `follow(path, speed, state, vehicle)` turns it into a `Control`.

Directions are as seen from the car: x = metres ahead, y = metres to the right, right turns are positive.

| `state.` | |
|---|---|
| `image` | front camera, height x width x 3, RGB |
| `speed`, `accel`, `lateral_accel`, `yaw_rate`, `steering_angle` | m/s, m/s², m/s², rad/s, rad |
| `route` | the way to go: one point per metre, 60 m ahead |
| `speed_limit`, `light` | m/s; `{colour, distance}` or `None` |
| `objects` | everything within 80 m: kind, x, y, yaw, speed, length, width |
| `events` | crashes, red lights, actors that started their action |

`light` and `objects` are the exact truth from the game. A model that should drive by camera must not use them.

## Scenes

A scene is a small file in `nyc/scenes/`. This is `person_crosses.yaml`:

```yaml
about: Somebody steps out from the right
start: West 12th Street        # or "8th Avenue, Chelsea", or {x: .., z: .., yaw: ..}
metres: 200
speed: 6                       # m/s at the start
actors:
  - {type: person, ahead: 50, side: right, speed: 1.6, do: cross, when: {ego_within: 24}}
```

Also: `turns: [left, straight, right]`, `lane`, `cars`, `people`, `hour`, `vehicle`, `time_limit`, `seed`.

| Actor | `do` |
|---|---|
| `person` (`side`: left, right) | `cross`, `stand` |
| `cab`, `sedan`, `suv`, `minivan`, `pickup`, `panelvan`, `box`, `bus`, `ambulance`, `fire`, ... (`lane`: left, right, or none for ours) | `drive`, `stop`, `brake_hard` (both with `hold`: seconds), `cut_in`, `parked` |

`when` is `{ego_within: metres}` or `{after: seconds}`; without it the action starts at once.
Everybody else is ordinary traffic: `cars` and `people` say how many, `seed` which ones.

## Without the runner

```python
from nyc import World, follow

with World(start='6th Avenue', metres=200, seed=3) as world:
    taxi = world.spawn('cab', ahead=25, speed=8, do='brake_hard', when={'ego_within': 15})
    while not world.done:
        state = world.state
        world.tick(follow(state.route, 7, state, world.vehicle))
    print(world.score)
```

`World(..., hz=20, size=(960, 600), camera={'fov': 50, 'up': 1.32, 'forward': .55, 'pitch': -.02})` sets the clock and the camera.

## Score

`score = share of the route done x penalties`, 0 to 100, in the style of the CARLA leaderboard.
Person or cyclist x 0.5, vehicle x 0.6, object x 0.65, red light x 0.7. Metres off the road count against the route.
A crash ends the drive. Being hit while standing still is not a mistake.
Hardest braking, hardest turn and jerk are listed but do not change the score.

An episode ends with `goal`, `crash`, `stuck` (40 s without moving), `lost` (15 m beside the route) or `time`.

## How it is built

`addon/bench.js` is the part inside the game: it holds the clock, spawns, and reports. It sleeps unless the page is opened by `nyc/`.
`nyc/engine.py` starts a hidden Chrome and talks to it, `world.py` is the API, `score.py` the rules, `run.py` the batch runner,
`live.py` and `live.html` the live view.
