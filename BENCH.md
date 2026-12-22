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

Each run makes a folder in `results/` with a folder per episode (its videos and logs), and `results.json`.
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
All cameras play at once and in step, with the map and the plots. Click the route or a plot to jump.

- **Streams**, on the left, lists every camera, the map and every signal in the log, in sections that fold: cameras, map and route, car, world. A yellow dot means it is on screen. Click to show or hide one, or drag it into the view.
- **Move** a panel by its name: drop it in the middle of another to swap, near an edge to share the space. Drag the borders to resize. Double click the name to enlarge.
- **Layout** splits the view evenly (up to 6 x 5), goes back to the default, or saves yours as the default in `nyc/layout.yaml`. That file has one layout for each number of cameras. Your browser remembers changes you do not save.
- **Download** has each camera's video, the logs, and a zip of the drive or the whole run.
- **Light** plays small copies, kept in `light/` in the drive's folder. **Full** plays the videos as recorded.

Keys: space plays, left and right go one picture (with shift, one second), up and down change the drive, B hides the left pane, F is full screen.

## Cameras

Without any, there is one camera on the car. Put your own in a scene:

```yaml
cameras:
  - {name: front, fov: 50}
  - {name: left, forward: .9, right: -1.05, up: 1.1, yaw: -90, fov: 100, size: 640x400}
  - {name: fisheye, forward: 2.45, up: .9, pitch: -10, lens: fisheye, fov: 190}
```

or in a file in `nyc/cameras/`, to use the same ones in every scene (this replaces the scene's own):

```bash
uv run nyc run busy_avenue --cameras surround --show
```

| Setting | Meaning |
|---|---|
| `name` | also the name of the video; without it `camera_1`, `camera_2`, ... |
| `forward`, `right`, `up` | place in metres, from the middle of the car on the ground |
| `yaw`, `pitch`, `roll` | direction in degrees; yaw to the right, pitch up |
| `lens` | `pinhole` (default) or `fisheye` |
| `fov` or `focal` | degrees across the picture, or pixels |
| `distortion` | k1 to k4 of a fisheye |
| `size` | such as `640x400`; without it, `--size` |

Cameras do not change the drive: the log is the same with one or five.

## The log

Each drive has a folder, `results/<run>/<scene>-<seed>/`, with one `.mp4` per camera and two logs:

| File | One line per | Holds |
|---|---|---|
| `log.csv` | 1/120 s (every step of the physics) | time, latitude, longitude, x, y, z, heading, speed, forward and sideways acceleration, turning speed, front wheel angle, steer, gas, brake |
| `log.jsonl` | tick (20 a second, or `--hz`), one per picture | the same, and speed limit, distance beside the route, progress, traffic light, events |

Units are m, s, rad. Positions are of the car's middle. Latitude and longitude are WGS84: the city is laid out on the real map grid (UTM 18N), `nyc/earth.py` converts both ways.
Cars and people nearby (`state.objects`) are not in the log.

## Speed

Pictures are packed on the graphics card and handed over through a file in memory, so they cost almost nothing.
On a DGX Spark at 1928x1208: one copy about 50 steps a second; six copies with video about 190 together. 20 steps are one second of driving.
More cameras cost more drawing. One copy at 1928x1208: 46 steps a second with one camera, 39 with two, 30 with four, 18 with `surround` (its fisheye alone takes five drawings).
With `surround` at that size the graphics card is full: six copies together were no faster than one.
The same seed gives the same drive, to the last digit in the log. The pictures are the same except for faint noise (on average below 1 of 255).

## Your own driver

Copy `examples/my_driver.py`. `act(state)` is called every tick and returns `Control(steer, gas, brake)`.
If your model gives a path instead of pedals, `follow(path, speed, state, vehicle)` turns it into a `Control`.

Directions are as seen from the car: x = metres ahead, y = metres to the right, right turns are positive.

| `state.` | |
|---|---|
| `image` | the first camera, height x width x 3, RGB |
| `images` | all cameras by name: `state.images['left']` |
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

Also: `cameras` (above), `turns: [left, straight, right]`, `lane`, `cars`, `people`, `hour`, `vehicle`, `time_limit`, `seed`.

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

`World(..., hz=20, size=(960, 600), cameras='surround')` sets the clock and the cameras; `cameras` can also be a list like in a scene, `[{'name': 'front', 'fov': 50}]`.
`world.specs` has each camera's exact place and lens.

## Score

`score = share of the route done x penalties`, 0 to 100, in the style of the CARLA leaderboard.
Person or cyclist x 0.5, vehicle x 0.6, object x 0.65, red light x 0.7. Metres off the road count against the route.
A crash ends the drive. Being hit while standing still is not a mistake.
Hardest braking, hardest turn and jerk are listed but do not change the score.

An episode ends with `goal`, `crash`, `stuck` (40 s without moving), `lost` (15 m beside the route) or `time`.

## How it is built

`addon/bench.js` is the part inside the game: it holds the clock, spawns, and reports. It sleeps unless the page is opened by `nyc/`.
`nyc/engine.py` starts a hidden Chrome and talks to it, `world.py` is the API, `score.py` the rules, `run.py` the batch runner,
`live.py` and `live.html` the live view, `camera.py` the cameras, `show.py`, `show.html` and `layout.py` the results page.
