# Drive New York

A 3D Manhattan with traffic, people and working traffic lights, made from [bikenyc.netlify.app](https://bikenyc.netlify.app/) and turned into a car game. There are two ways in:

- **Play it:** drive with the keys, in your browser.
- **Run it as an engine:** a Python program drives, many episodes at a time, and each drive is scored, filmed and logged.

## Play

```bash
uv run serve.py
```

Then open http://localhost:8770, or port 8770 on the Tailscale address it prints. W/S are gas and brake, A/D steer, space is the handbrake, Esc opens the settings (vehicle, camera, traffic, sound and more).

Browsers only allow WebGPU on secure pages: `https://` or `localhost`. Over plain `http://` on a Tailscale address the game falls back to WebGL 2, which loads streets more slowly. From another computer, a tunnel gives you the fast version at http://localhost:8770 (close any game server on that computer first):

```bash
ssh -N -L 8770:127.0.0.1:8770 <user>@<Tailscale address>
```

## Run episodes

```bash
uv run nyc run busy_avenue --size 1928x1208 --show
uv run nyc run --seeds 2 --workers 6
uv run nyc show
uv run nyc list
```

The first drives one scene at full resolution, as fast as it can, and then gives a link to watch the video. The second drives all ten scenes twice, six at a time. `show` is the page with all earlier runs, on port 8772. Add `--watch` to look in while a run is going.

To test your own model, copy [examples/my_driver.py](examples/my_driver.py) and pass `--driver path/to/file.py:ClassName`. [BENCH.md](BENCH.md) is the full guide: the API, scene files, the score and the log.

## What is shared, and what is not

It is one game. A change to the city, the traffic or the physics reaches both.

| | Play | Run episodes |
|---|---|---|
| City, traffic, people, traffic lights | shared | shared |
| Physics (`addon/physics.js`) | shared | shared |
| Who drives | you, with the keys | your program |
| Help for the driver | steering is held within the grip, slides are caught | none: the program's wheel goes straight to the wheels |
| Where it runs and is drawn | in your browser, on your computer's graphics card | on this computer's graphics card, in hidden browsers |
| Rendering engine | three.js, on WebGPU; on the slower WebGL 2 if the browser has no WebGPU or the page is not secure (see below) | three.js, on WebGPU (through Vulkan) |
| Time | real time | waits for your program, otherwise as fast as it can |
| Same seed | a new drive each time | the same drive each time |
| Streets still loading | the car slows down | the clock waits |
| View | four cameras, minimap, plots | any number of cameras on the car, also fisheye, set by you |
| What is left afterwards | nothing | video, log and score in `results/` |

## Is the physics real?

The car has mass, tyres that share their grip between braking and turning, weight that shifts, engine power, rolling and air resistance, and crashes that pass on momentum. The equations are explained in [addon/physics.js](addon/physics.js). This puts the cars on a test track and compares them with published measurements of real ones:

```bash
uv run python tests/physics.py
```

## Where things are

| | |
|---|---|
| `original/` | the downloaded game files that get changed, untouched |
| `addon/` | our part: `physics.js`, `cab.js` (vehicles, cameras, settings, plots), `bench.js` (lets a program drive) |
| `cab.py` | puts both together into `bikenyc/`; run `python3 cab.py` after a change in `addon/` |
| `bikenyc/` | the finished game, served by `serve.py` |
| `nyc/` | the Python side: engine, world, scenes, drivers, score, runner, live view, results page |
| `results/` | your runs (not in git) |

## Needs

[uv](https://docs.astral.sh/uv/), a graphics card, `ffmpeg` for the videos, and a headless Chrome: `uvx playwright install chromium-headless-shell`.
