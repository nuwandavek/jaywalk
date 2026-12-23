# Jaywalk

A driving simulator with real cities in 3D, traffic, people and working traffic lights. So far there are two:

| | Made from | Run episodes | Play |
|---|---|---|---|
| `nyc`, New York | [bikenyc.netlify.app](https://bikenyc.netlify.app/) | 10 scenes | yes |
| `sf`, San Francisco | [ridearoundsf.com](https://ridearoundsf.com/) | 8 scenes | yes |

There are two ways in:

- **Play it:** drive with the keys, in your browser.
- **Run it as an engine:** a Python program drives, many episodes at a time, and each drive is scored, filmed and logged.

## Play

```bash
uv run serve.py
```

```bash
uv run serve.py sf
```

New York is on http://localhost:8770, San Francisco on http://localhost:8773; or use the same port on the Tailscale address it prints. W/S are gas and brake, A/D steer, space is the handbrake, Esc opens the settings (vehicle, camera, traffic, sound and more; in San Francisco also a list of places to jump to).

Browsers only allow WebGPU on secure pages: `https://` or `localhost`. Over plain `http://` on a Tailscale address the game falls back to WebGL 2, which loads streets more slowly. From another computer, a tunnel gives you the fast version at http://localhost:8770 (close any game server on that computer first):

```bash
ssh -N -L 8770:127.0.0.1:8770 <user>@<Tailscale address>
```

## Run episodes

```bash
uv run jaywalk run busy_avenue --size 1928x1208 --show
uv run jaywalk run sf/lombard --show
uv run jaywalk run nyc --seeds 2 --workers 6
uv run jaywalk show
uv run jaywalk list
```

The first drives one scene at full resolution, as fast as it can, and then gives a link to watch the video. The second goes down Lombard Street. The third drives all scenes of New York twice, six at a time. `show` is the page with all earlier runs, on port 8772. Add `--watch` to look in while a run is going.

To test your own model, copy [examples/my_agent.py](examples/my_agent.py) and pass `--agent path/to/file.py:ClassName`. [BENCH.md](BENCH.md) is the full guide: the API, scene files, the score and the log.

## What is shared, and what is not

This is New York, played or run. It is one game: a change to the city, the traffic or the physics reaches both.

| | Play | Run episodes |
|---|---|---|
| City, traffic, people, traffic lights | shared | shared |
| Physics (`shared/physics.js`) | shared | shared |
| Who drives | you, with the keys | your program |
| Help for the driver | steering is held within the grip, slides are caught | none: the program's wheel goes straight to the wheels |
| Where it runs and is drawn | in your browser, on your computer's graphics card | on this computer's graphics card, in hidden browsers |
| Rendering engine | three.js, on WebGPU; on the slower WebGL 2 if the browser has no WebGPU or the page is not secure (see below) | three.js, on WebGPU (through Vulkan) |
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
| Cars | 21 shared ones (`shared/garage.js`, models in `shared/cars/`). You can drive all of them in every city, and some are in the traffic; each city chooses which, beside its own |
| People | 22 shared figures (`shared/people/`). San Francisco has them from the start, a third of New York's walkers use them (`shared/people.js`) |
| Also shared | the driving plots, the vehicle picker |
| Shared code, used by San Francisco only so far | how people on foot behave (`shared/brain.js`); keys, cameras, minimap and settings (`shared/play.js`) |
| Each city's own | map, buildings, how things are drawn, scene files, its own cars and people; New York keeps its own way of moving its crowd, which does more: sit, eat, walk a dog |

## Is the physics real?

The car has mass, tyres that share their grip between braking and turning, weight that shifts, engine power, rolling and air resistance, and crashes that pass on momentum. The equations are explained in [shared/physics.js](shared/physics.js). This puts the cars on a test track and compares them with published measurements of real ones:

```bash
uv run python tests/physics.py
```

## Where things are

| | |
|---|---|
| `shared/` | the same for every city: `physics.js`, `car.js` (our car), `brain.js` (lights, traffic, people), `bench.js` (lets a program drive), `play.js` (lets you drive), `plots.js`, `picker.js`, `garage.js` (the shared cars), `people.js` (the shared people) |
| `shared/cars/` | the car models, [who made them](shared/cars/CREDITS.md), and the scripts that made the files |
| `shared/people/` | the shared figures, [who made them](shared/people/CREDITS.md), and the script that made the files |
| `cities/<city>/city.js` | connects a city's game to the shared part |
| `cities/<city>/original/` | the downloaded game, untouched |
| `cities/<city>/build.py` | puts everything together into `game/`; run `python3 cities/sf/build.py` after a change in `shared/` or the city |
| `cities/<city>/scenes/` | the scenes |
| `cities/nyc/addon/` | the playable car game: cameras, settings |
| `jaywalk/` | the Python side: engine, world, scenes, agents, score, runner, live view, results page |
| `results/` | your runs (not in git) |

## Needs

[uv](https://docs.astral.sh/uv/), a graphics card, `ffmpeg` for the videos, and a headless Chrome: `uvx playwright install chromium-headless-shell`.
