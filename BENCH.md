# Jaywalk from Python

There are two cities, `nyc` and `sf`. Agents, cameras, scenes, score and logs work the same in both.
New York is the same city, physics and traffic as the game in the browser. The difference is who holds the clock:

| | The game | The bench |
|---|---|---|
| Who drives | you, with the keys | your program |
| Time | runs by itself | waits for `tick()` |
| Where | a browser tab | hidden copies on this computer, several at once |
| Same seed | a new drive each time | the same drive each time |

## Run it

```bash
uv run jaywalk list
uv run jaywalk sim sf/lombard
uv run jaywalk sim sf
uv run jaywalk sim nyc --seeds 2 --workers 6
uv run jaywalk sim --all --workers 6
uv run jaywalk sim cut_in turn_left --agent examples/my_agent.py:MyAgent
```

A city's name runs all its scenes. A scene's name alone is enough if only one city has it.
Each run makes a folder in `results/` with a folder per episode (its videos and logs), and `results.json`.
The bench needs `ffmpeg` for the videos and a headless Chrome (`uvx playwright install chromium-headless-shell`, or set `JAYWALK_CHROME`).
`uv run jaywalk doctor` checks both, and the graphics card.

## Watch it live

```bash
uv run jaywalk sim nyc --workers 6 --watch
uv run jaywalk sim busy_avenue --watch --realtime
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
uv run jaywalk sim busy_avenue --size 1928x1208 --show
uv run jaywalk show
```

`--show` gives a link when the run is done; `jaywalk show` has all earlier runs in `results/`.
All cameras play at once and in step, with the map and the plots. Click the route or a plot to jump.

- **Streams**, on the left, lists every camera, the map and every signal in the log, in sections that fold: cameras, depth, map and route, car, world. **Boxes** and **Lane lines** are drawn on the videos. A yellow dot means it is on screen. Click to show or hide one, or drag it into the view.
- **Around the car** shows lanes and everybody near from above. Scroll to zoom. People are orange, cyclists green, moving cars blue, parked ones grey; whoever is behind a building is faint.
- **Move** a panel by its name: drop it in the middle of another to swap, near an edge to share the space. Drag the borders to resize. Double click the name to enlarge.
- **Layout** splits the view evenly (up to 6 x 5), goes back to the default, or saves yours as the default in `jaywalk/layout.yaml`. That file has one layout for each number of cameras. Your browser remembers changes you do not save.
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

or in a file in `jaywalk/cameras/`, to use the same ones in every scene (this replaces the scene's own; an agent with its own cameras does not see them, they are only filmed):

```bash
uv run jaywalk sim busy_avenue --cameras surround --show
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
| `depth` | `true`: also how far away everything is |

`--depth` turns depth on for every camera:

```bash
uv run jaywalk sim busy_avenue --depth --show
```

An agent that subscribes to `depths` gets it in metres: `seen.depth` for its first camera, `seen.depths['left']` for any, `inf` where there is nothing (sky, or beyond 655 m).
For a pinhole camera it is measured along the camera's axis, for a fisheye along the ray. In your own loop, `state.depths.raw['left']` has whole centimetres, which is quicker.
With the standard graphics the game draws at 70% of the picture's size, and depth has that detail.
The run saves a coloured video, `<camera>_depth.mp4`: yellow is near, blue is far. It is for looking at, not for measuring.

Cameras do not change the drive: the log is the same with one or five.

## The log

Each drive has a folder, `results/<run>/<city>_<scene>-<seed>/`, with one `.mp4` per camera (and one for its depth) and these logs:

| File | One line per | Holds |
|---|---|---|
| `log.csv` | 1/120 s (every step of the physics) | time, latitude, longitude, x, y, z, heading, speed, forward and sideways acceleration, turning speed, front wheel angle, steer, gas, brake |
| `log.jsonl` | tick (20 a second, or `--hz`), one per picture | the same, and speed limit, distance beside the route, progress, traffic light, events |
| `objects.jsonl` | tick | everybody within 80 m, in city coordinates; for parked cars the numbers of those in sight |
| `road.json` | | the lanes along the way, and the parked cars |

Units are m, s, rad. Positions are of the car's middle. Latitude and longitude are WGS84: the cities are laid out on the real map, `jaywalk/city.py` converts both ways.

## Speed

Pictures are packed on the graphics card and handed over through a file in memory, so they cost almost nothing.
On a DGX Spark at 1928x1208: one copy about 50 steps a second; six copies about 145 together, eight about 155. 20 steps are one second of driving.
With `--no-video` and an agent that does not look, nothing is drawn: about 165 steps a second for one copy, 1,070 for six together, 1,300 for eight.
Depth costs little: 44 steps a second instead of about 50.
More cameras cost more drawing. One copy at 1928x1208: 46 steps a second with one camera, 39 with two, 30 with four, 18 with `surround` (its fisheye alone takes five drawings).
With `surround` at that size the graphics card is full: six copies together were no faster than one.
The same seed gives the same drive, to the last digit in the log. The pictures are the same except for faint noise (on average below 1 of 255).

## Memory

Most it used at any moment, in drives of up to a minute on the Spark:

| | Main memory | Graphics memory | Graphics card busy |
|---|---|---|---|
| Play, in the browser (1600x900) | 2.8 GB | 2.2 GB | 10 to 25% |
| Simulate, one drive (one camera, 960x600) | 3.0 GB | 2.2 GB | 10 to 20% |
| Four drives at once (`--workers 4`, the normal number) | 9 GB | 7.3 GB | 45% |
| Six drives at once (`--workers 6`) | 14 GB | 11.5 GB | 55% |
| One drive with `--cameras surround --size 1928x1208` | 3.7 GB | 5.0 GB | 45% |

The most is needed while a city loads. After that a drive takes about 2.3 GB of main and 1.7 GB of graphics memory.
The graphics card squeezes the pictures of a city itself, to a quarter of their size and with no loss you can see (`shared/squeeze.js`). It checks each one, and leaves alone what would suffer.

So count about 3 GB of main memory and 2.2 GB of graphics memory for each drive at a time, plus whatever your own model needs.
With less, use fewer `--workers`. On the Spark both come out of the same 128 GB. Playing uses the memory of the computer the browser runs on.

## Your own agent

The world runs the loop. On every tick it shows the agent what it subscribed to, takes its answer, and moves on. The agent cannot touch the world: no spawning, no clock, no score.
Copy `examples/my_agent.py`:

```python
from jaywalk import Agent, Plan

class MyAgent(Agent):
    subscribe = ['images', 'speed', 'route']     # it gets these, and nothing else
    cameras = [{'name': 'front', 'fov': 90, 'size': '640x400'}]
    hz = 10                                      # asked 10 times per second of driving
    latency = .1                                 # its answers count 0.1 s later

    def setup(self):                             # once: load the model
        ...
    def reset(self, info):                       # a new drive: info.vehicle, info.cameras, info.hz
        ...
    def act(self, seen):                         # seen.image, seen.speed, seen.route, seen.time
        return Plan(path=seen.route, speed=6)
```

```bash
uv run jaywalk sim quiet_street --agent examples/my_agent.py:MyAgent --show
```

`act` returns one of two things:
- `Control(steer, gas, brake)`: the wheel from -1 (left) to 1 (right), the pedals from 0 to 1.
- `Plan(path, speed)`: points (metres ahead, metres right) and m/s. The car is steered along it on every tick, also while the agent is not asked.

Only `subscribe` and `act` are needed. Without `cameras` the agent sees those of the scene; without `hz` it is asked on every tick.
The game waits while the agent thinks, so a slow model gives the same drive as a fast one. Set `latency` to test it as in a real car. The results have the time it really took (`act_ms`).
If your model needs other packages: `uv run --with torch jaywalk sim ...`

What it can subscribe to. Directions are as seen from the car: x = metres ahead, y = metres to the right, right turns are positive.

| Sensors | |
|---|---|
| `images` | all its cameras by name, `seen.images['left']`: height x width x 3, RGB. `seen.image` is the first |
| `speed`, `accel`, `lateral_accel`, `yaw_rate`, `steering_angle` | m/s, m/s², m/s², rad/s, rad |
| `position` | `{lat, lon, heading}`, like GPS and a compass |
| `route` | the way to go: one point per metre, 60 m ahead |
| `speed_limit` | m/s |

| Exact truth from the game | |
|---|---|
| `depths` | metres, by camera; `seen.depth` is the first. Depth is then drawn for its cameras by itself |
| `objects` | everything within 80 m: id, kind, x, y, up, yaw, speed, length, width, height, and `seen`: no building in between |
| `lane` | the lane we are in: `offset` to the right of its middle, `left` and `right` metres to its lines, `heading`, `width`; `None` at crossings |
| `lanes` | all lanes within 80 m: `centre`, `left`, `right` as points, `use` (car, bus, bike), `left_type`, `right_type` |
| `light` | the next traffic light: `{colour, distance}` or `None` |
| `route_offset`, `pose` | metres right of the route; x, y, z, yaw, pitch in the city |

The sensors have no noise. An agent may use the truth, but the run says so, and `results.json` lists it under `truth`: compare it only with others that do.
Built in: `rules` (uses the truth, a yardstick) and `blind` (follows the route and looks at nothing).

## Scenes

A scene is a small YAML file. Copy [examples/scene.yaml](examples/scene.yaml), which has every key with its default. There are two places for yours:

- **Anywhere you like**, say `my_scenes/my_scene.yaml`: run it by its path, `uv run jaywalk sim my_scenes/my_scene.yaml`. Say which `city` in it (without that it is `nyc`).
- **In `cities/<city>/scenes/`**: then it needs no `city`, shows up in `jaywalk list`, runs by its name (`jaywalk sim nyc/my_scene`), and belongs to `jaywalk sim nyc` and `--all`.

This is New York's `person_crosses.yaml`:

```yaml
about: Somebody steps out from the right
start: West 12th Street        # or "8th Avenue, Chelsea", or {x: .., z: .., yaw: ..}
metres: 200
speed: 6                       # m/s at the start
actors:
  - {type: person, ahead: 50, side: right, speed: 1.6, do: cross, when: {ego_within: 24}}
```

Also: `cameras` (above), `turns: [left, straight, right]`, `lane`, `cars`, `people`, `careless`, `light_cycle`, `light_start`, `hour`, `vehicle`, `time_limit`, `seed`.

`vehicle` is any car of the shared garage, in every city: `gt`, `cab`, `robotaxi`, `sedan`, `coupe`, `electric`, `hybrid`, `hatch`, `classic`, `wagon`, `cuv`, `suv`, `minivan`, `pickup`, `van`, `truck`, `police`, `ambulance`, `fire`, `bus`, `coach`.

| Actor | `do` |
|---|---|
| `person` (`side`: left, right) | `cross`, `stand` |
| `cab`, `sedan`, `suv`, `minivan`, `pickup`, `panelvan`, `box`, `bus`, `ambulance`, `fire`, ... (`lane`: left, right, or none for ours) | `drive`, `stop`, `brake_hard` (both with `hold`: seconds), `cut_in`, `parked` |

`when` is `{ego_within: metres}` or `{after: seconds}`; without it the action starts at once.
Everybody else is ordinary traffic: `cars` and `people` say how many at most (a quiet street at night has fewer people), `seed` which ones.

`careless` is the share of people who cross without looking, also against the light; 0.15 if not given, 0 for nobody, 1 for everybody. They can force hard braking, but keep away from a car that could no longer stop (7.5 m/s², a quarter of a second to react).

`light_cycle` is the time from one green to the next, at every traffic light: 90 seconds if not given, 40 to 240. Each direction gets its share by width of the street, usually about 40 of the 90 seconds; amber takes 3.5 s, then all are red for 1.5 s.
`light_start` is how many seconds before the start the first light on the route turned green. 0: it has just turned green; 60 of 90: it is red at most junctions. Without it, the `seed` decides.

```yaml
light_cycle: 60
light_start: 35
```

## Without the runner

When you want to change the world on the way, or train, take the loop yourself:

```python
from jaywalk import World, drive

agent = MyAgent()
with World.of(agent, city='nyc', start='6th Avenue', metres=200, seed=3) as world:
    taxi = world.spawn('cab', ahead=25, speed=8)
    for state in drive(world, agent):            # one round per tick
        if state.time > 5:
            taxi.do('brake_hard')
    print(world.score)
```

Or without an agent: `World(...)`, then `state = world.tick(Control(gas=.4))` until `world.done`. `state` has every stream of the tables above, and `events`.
`World(..., hz=20, size=(960, 600), cameras='surround')` sets the clock and the cameras; `cameras` can also be a list like in a scene. `world.specs` has each camera's exact place and lens.

## Score

`score = share of the route done x penalties`, 0 to 100, in the style of the CARLA leaderboard.
Person or cyclist x 0.5, vehicle x 0.6, object x 0.65, red light x 0.7. Metres off the road count against the route.
A crash ends the drive. Being hit while standing still is not a mistake.
Hardest braking, hardest turn and jerk are listed but do not change the score.

An episode ends with `goal`, `crash`, `stuck` (90 s without moving, or one `light_cycle` if that is longer), `lost` (15 m beside the route) or `time`.

## Traffic

Lights, cars and cyclists follow `shared/brain.js` in both cities, people on foot `shared/crowd.js`. Cars keep their distance, stop at lights and stop signs, take turns, let people cross, and give cyclists room.
All lights repeat every 90 s, one after the other along a street, so a red can last over a minute.

## San Francisco: what differs

- No moving cyclists, cable cars or streetcars.
- Parked cars are fixed: hitting one is like hitting a wall.
- Bus lanes are not in its street data, so ordinary cars use them too.

## Another city

A city is a folder in `cities/` with `city.yaml` (title, port, how metres become latitude and longitude), `streets.json` and `map.json` (for start places and the map), `scenes/`, `build.py`, and `city.js`.
`city.js` tells the shared part where the streets and the ground are, and draws the cars, people and lights it is given. `cities/sf/city.js` is the one to copy.

## What is shared, and what is not

Played or simulated, it is the same game: a change to the city, the traffic or the physics reaches both.

| | Play | Simulate |
|---|---|---|
| City, traffic, people, traffic lights | shared | shared |
| Physics (`shared/physics.js`) | shared | shared |
| Who drives | you, with the keys | your program |
| Help for the driver | steering is held within the grip, slides are caught | none: the program's wheel goes straight to the wheels |
| Where it runs and is drawn | in your browser, on your computer's graphics card | on this computer's graphics card, in hidden browsers |
| Rendering engine | three.js, on WebGPU; on the slower WebGL 2 if the browser has no WebGPU or the page is not secure (see above) | three.js, on WebGPU (through Vulkan) |
| Time | real time | waits for your program, otherwise as fast as it can |
| Same seed | a new drive each time | the same drive each time |
| Streets still loading | the car slows down | the clock waits |
| View | four cameras, minimap, plots | any number of cameras on the car, also fisheye, set by you |
| What is left afterwards | nothing | video, log and score in `results/` |

Between the cities:

| | |
|---|---|
| Shared by both | physics, scenes, actors, agents, cameras, depth, score, log, results page |
| How lights, cars and cyclists behave | shared (`shared/brain.js`) |
| How people on foot behave | shared (`shared/crowd.js`): they walk alone or in pairs, wait at the kerb, look at shop windows, sit on benches, talk, phone, walk a dog, jump aside |
| The play screen | shared (`shared/play.js`): keys, cameras, minimap, plots, vehicle picker, settings |
| Cars | 21 shared ones (`shared/garage.js`, models in `shared/cars/`). You can drive all of them in every city, and some are in the traffic; each city chooses which, beside its own |
| People | 22 shared figures (`shared/people/`). San Francisco has them from the start, a third of New York's walkers use them (`shared/people.js`) |
| Each city's own | map, buildings, how things are drawn, scene files, its own cars and people, and where its benches, bus stops and shops are |

## Is the physics real?

The car has mass, tyres that share their grip between braking and turning, weight that shifts, engine power, rolling and air resistance, and crashes that pass on momentum. The equations are explained in [shared/physics.js](shared/physics.js). This puts the cars on a test track and compares them with published measurements of real ones:

```bash
uv run python tests/physics.py
```

## Where things are

| | |
|---|---|
| `shared/` | the same for every city: `physics.js`, `car.js` (our car), `brain.js` (lights, traffic), `crowd.js` (what people on foot do), `bench.js` (lets a program drive), `play.js` (lets you drive), `plots.js`, `picker.js`, `garage.js` (the shared cars), `people.js` (how the shared figures are drawn), `squeeze.js` (pictures at a quarter of their graphics memory) |
| `shared/cars/` | the car models, [who made them](shared/cars/CREDITS.md), and the scripts that made the files |
| `shared/people/` | the shared figures, [who made them](shared/people/CREDITS.md), and the script that made the files |
| `cities/<city>/city.js` | connects a city's game to the shared part |
| `cities/<city>/original/` | the downloaded game, untouched |
| `cities/<city>/build.py` | puts everything together into `game/`; run `python3 cities/sf/build.py` after a change in `shared/` or the city |
| `cities/<city>/scenes/` | the scenes |
| `jaywalk/` | the Python side: engine, world, scenes, agents, score, runner, the server for playing (`play.py`), live view, results page, setup check (`doctor.py`) |
| `docs/` | the website, for GitHub Pages |
| `ASSETS.md` | [where models, maps, sounds and fonts come from](ASSETS.md), and their licences |
| `results/` | your runs (not in git) |

## How it is built

`shared/bench.js` is the part inside the game: it holds the clock, spawns, and reports. It sleeps unless the page is opened by `jaywalk/`.
`jaywalk/engine.py` starts a hidden Chrome and talks to it, `world.py` is the API, `score.py` the rules, `run.py` the batch runner,
`live.py` and `live.html` the live view, `camera.py` the cameras, `road.py` lanes and depth, `show.py`, `show.html` and `layout.py` the results page.
