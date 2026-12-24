# Jaywalk

A driving simulator with real cities in 3D, traffic, people and working traffic lights. So far there are two:

| | Made from | Simulate | Play |
|---|---|---|---|
| `nyc`, New York | [bikenyc.netlify.app](https://bikenyc.netlify.app/) | 10 scenes | yes |
| `sf`, San Francisco | [ridearoundsf.com](https://ridearoundsf.com/) | 8 scenes | yes |

## Start

You need Linux, a graphics card, [uv](https://docs.astral.sh/uv/) and `ffmpeg`. So far it has only been tried on one computer, an NVIDIA DGX Spark. To only play you need just uv and a browser.

Get the code and both cities, a download of about 230 MB that takes 600 MB on disk:

```bash
git clone <address of this repository> jaywalk && cd jaywalk
```

Check the computer. This also offers to download the hidden browser that draws the simulation (about 130 MB), and takes a one-second test drive:

```bash
uv run jaywalk doctor
```

Drive down Lombard Street, then open the link it prints to see the video:

```bash
uv run jaywalk sim sf/lombard --show
```

If anything fails, `doctor` says what is wrong and how to fix it.

### How much memory it needs

Most it used at any moment, in drives of up to a minute on the Spark:

| | Main memory | Graphics memory | Graphics card busy |
|---|---|---|---|
| Play, in the browser (1600x900) | 3.3 GB | 2.2 GB | 10 to 25% |
| Simulate, one drive (one camera, 960x600) | 3.2 GB | 2.3 GB | 10 to 20% |
| Four drives at once (`--workers 4`, the normal number) | 11 GB | 8.5 GB | 45% |
| Six drives at once (`--workers 6`) | 16.5 GB | 14 GB | 55% |
| One drive with `--cameras surround --size 1928x1208` | 4.5 GB | 5.2 GB | 45% |

So count about 3 GB of main memory and 2.3 GB of graphics memory for each drive at a time, plus whatever your own model needs.
With less, use fewer `--workers`. On the Spark both come out of the same 128 GB. Playing uses the memory of the computer the browser runs on.

## Three ways to use it

Run all commands in this folder.

| | Command | Open in a browser |
|---|---|---|
| **Play:** you drive, with the keys | `uv run jaywalk play nyc` or `sf` | port 8770 (New York), 8773 (San Francisco) |
| **Simulate:** a program drives, as fast as it can; add `--watch` to see it live | `uv run jaywalk sim ...` | port 8771, with `--watch` |
| **Look back:** videos, map, plots and logs of earlier runs | `uv run jaywalk show` | port 8772 |

On this computer that is `http://localhost:<port>`. From another one in your Tailscale network, use the address the command prints.

## Play

New York:

```bash
uv run jaywalk play nyc
```

San Francisco:

```bash
uv run jaywalk play sf
```

It prints the address to open. For both at once: `uv run jaywalk play nyc sf`. Ctrl+C ends it.

| Key | |
|---|---|
| W, S | gas, brake |
| A, D | steer |
| Space | handbrake |
| Esc | settings: vehicle, camera, traffic, sound; in San Francisco also places to jump to |

**Playing from another computer:** browsers only allow the fast graphics (WebGPU) on `https://` or `localhost`. On a plain Tailscale address the game still works, but loads streets more slowly. For the fast version, run this on the computer you play on, then open http://localhost:8770 and http://localhost:8773 there (stop `jaywalk play` on that computer first, if it runs there):

```bash
ssh -N -L 8770:127.0.0.1:8770 -L 8773:127.0.0.1:8773 <user>@<Tailscale address>
```

## Simulate

See all scenes and cities:

```bash
uv run jaywalk list
```

Drive one scene, then get a link to its video, plots and logs:

```bash
uv run jaywalk sim sf/lombard --show
```

Drive every scene of a city, six at a time:

```bash
uv run jaywalk sim nyc --workers 6
```

Drive everything:

```bash
uv run jaywalk sim --all --workers 6
```

Nothing opens on the screen: hidden browsers draw on this computer's graphics card, usually faster than real time. The driver is `rules`, a built-in one that knows the exact truth. For your own, copy [examples/my_agent.py](examples/my_agent.py). As it is, it follows the route without looking and will hit things; your model goes into its `act`:

```bash
uv run jaywalk sim quiet_street --agent examples/my_agent.py:MyAgent --show
```

| Option | |
|---|---|
| `--watch` | see the drives live |
| `--realtime` | not faster than real time |
| `--show` | when it is done, serve the results page |
| `--size 1928x1208` | size of the camera pictures (normally 960x600) |
| `--cameras surround` | other cameras, from `jaywalk/cameras/` or your own file |
| `--depth` | also record how far away everything is |
| `--seeds 5` | each scene five times, each with other traffic |
| `--no-video` | faster: only logs and scores |
| `--out results/my_run` | name the folder (normally the date and time) |

### Watch it live

```bash
uv run jaywalk sim busy_avenue --watch --realtime
```

It prints `watch: http://...:8771`; open that. Leave `--realtime` out to run at full speed. You can only look, not steer, and looking does not change the drive. When the run ends the page waits for the next one with `--watch`.

## See results and logs

```bash
uv run jaywalk show
```

This lists every run in `results/` and plays all cameras in step with the map and the plots. It has a download button for the videos and logs. If port 8772 is taken, it is already running: just open the page. Ctrl+C ends it.

The files themselves:

```
results/2026-12-23_141500/          one run
    results.json                    the score of every drive, and how it ended
    sf_lombard-0/                   one drive: city, scene, seed
        camera_1.mp4                one video for each camera, under the camera's name if it has one
        log.csv                     120 lines a second: position, latitude, longitude, speed, acceleration, steer, gas, brake
        log.jsonl                   20 lines a second, one per picture: also lane, traffic light, speed limit, events
        objects.jsonl               20 lines a second: every car, cyclist and person within 80 m
        road.json                   lanes along the way, parked cars
```

The newest log, in the terminal:

```bash
head -5 "$(ls -t results/*/*/log.csv | head -1)"
```

What happened in it, such as collisions and what scripted cars did (prints nothing if nothing did):

```bash
grep -v '"events": \[\]' "$(ls -t results/*/*/log.jsonl | head -1)"
```

In Python:

```python
import csv
rows = list(csv.DictReader(open('results/my_run/sf_lombard-0/log.csv')))
print(max(float(r['speed']) for r in rows), 'm/s')
```

Units are metres, seconds and radians. Playing leaves no log; only simulated drives do.

[BENCH.md](BENCH.md) is the full guide: driving from your own Python loop, scene files, cameras, the score, every log field.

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
| `shared/` | the same for every city: `physics.js`, `car.js` (our car), `brain.js` (lights, traffic), `crowd.js` (what people on foot do), `bench.js` (lets a program drive), `play.js` (lets you drive), `plots.js`, `picker.js`, `garage.js` (the shared cars), `people.js` (how the shared figures are drawn) |
| `shared/cars/` | the car models, [who made them](shared/cars/CREDITS.md), and the scripts that made the files |
| `shared/people/` | the shared figures, [who made them](shared/people/CREDITS.md), and the script that made the files |
| `cities/<city>/city.js` | connects a city's game to the shared part |
| `cities/<city>/original/` | the downloaded game, untouched |
| `cities/<city>/build.py` | puts everything together into `game/`; run `python3 cities/sf/build.py` after a change in `shared/` or the city |
| `cities/<city>/scenes/` | the scenes |
| `jaywalk/` | the Python side: engine, world, scenes, agents, score, runner, the server for playing (`play.py`), live view, results page, setup check (`doctor.py`) |
| `ASSETS.md` | [where models, maps, sounds and fonts come from](ASSETS.md), and their licences |
| `results/` | your runs (not in git) |
