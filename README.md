# jaywalk

**Hey! I'm drivin' here!** Driving school for robots.

A driving simulator with the real streets of New York and San Francisco, busy traffic, and people who don't always look both ways.
Drive it yourself in the browser, or let your own program drive it from Python.

![A red sports car on the Golden Gate Bridge](docs/media/golden-gate.jpg)

## Start

You need Linux, a graphics card, [uv](https://docs.astral.sh/uv/) and `ffmpeg`. So far it has only been tried on one computer, an NVIDIA DGX Spark.
The clone downloads about 230 MB and takes 600 MB on disk.

```bash
git clone https://github.com/nuwandavek/jaywalk && cd jaywalk
```

Check the computer, and get what is missing:

```bash
uv run jaywalk doctor
```

## Play

You drive, in the browser: a sports car over the Golden Gate Bridge, a bus down 5th Avenue, whatever you like.

```bash
uv run jaywalk play sf
```

![Six games: the Golden Gate Bridge, 42nd Street, Alamo Square, 5th Avenue, Hyde Street and Washington Square](docs/media/playwall.gif)

## Simulate

Create scenes and test your own driving agent in them, many at once. Each drive gets a score.

```bash
uv run jaywalk sim sf --workers 6
```

![Six drives of the built-in agent, with the cars, people and lanes it knew about](docs/media/agents.gif)

## Replay

Every camera in step with the map and the plots. Runs made with `--depth` have depth maps too.

```bash
uv run jaywalk show
```

![The results page of a drive that hits somebody: five cameras, depth, map and plots](docs/media/replay.gif)

## Cities

| New York | San Francisco |
|---|---|
| ![A yellow cab on Times Square at night](docs/media/nyc.jpg) | ![A red sports car at the top of Lombard Street](docs/media/sf.jpg) |
| Built on **[Bike NYC](https://bikenyc.netlify.app/)** by [Anmol Tukrel](https://x.com/anmoltukrel) ([post](https://x.com/anmoltukrel/status/2135147978532737435)) | Built on **[Ride Around SF](https://ridearoundsf.com/)** by [Asadbek Noyibjonov](https://x.com/asadbek) ([post](https://x.com/asadbek/status/2135543819357819005)) |
| `uv run jaywalk play nyc` | `uv run jaywalk play sf` |
| [Who made what](cities/nyc/LICENSE.md) | [Who made what](cities/sf/LICENSE.md) |

Anmol and Asadbek built these cities as games in the browser. Jaywalk adds the driving, the shared traffic and people, the sensors and the Python side.

## Under the hood

| | |
|---|---|
| Rendering | [three.js](https://threejs.org/) on WebGPU, or WebGL 2 in browsers without it. Simulations run in headless Chrome, on Vulkan |
| Physics | our own, 120 steps a second: tyre grip, weight transfer, engine power, crashes. [Compared](tests/physics.py) with track tests of real cars |
| Cameras | as many as you like, pinhole or fisheye; you set the place, lens and size of each |
| Depth | in metres, for every camera, out to 655 m |
| Ground truth | every car, cyclist and person within 80 m, all lanes, the next traffic light |
| Motion | latitude and longitude, speed, acceleration, turning, steering; logged 120 times a second |
| Repeatable | the clock waits for your agent, and the same seed gives the same drive, to the last digit |
| Scale | each drive is its own process: `--workers` says how many at once |
| Python | NumPy, Pillow, PyYAML and websockets; no game engine to install |

There is no lidar or radar yet, and the sensors have no noise.

How fast it is on one DGX Spark, all drives together, as a multiple of real time:

| Drives at once | With a camera at 1928x1208 | Without pictures |
|---|---|---|
| 1 | 2.4x | 8x |
| 2 | 3.8x | 22x |
| 4 | 6.0x | 39x |
| 6 | 7.2x | 53x |
| 8 | 7.8x | 66x |

With cameras, the graphics card is the limit. Count about 3 GB of memory and 2.2 GB of graphics memory for each drive.

## Your own agent

`uv run jaywalk list` shows all scenes. To let your own model drive, start from [examples/my_agent.py](examples/my_agent.py):

```bash
uv run jaywalk sim quiet_street --agent examples/my_agent.py:MyAgent --show
```

## Your own scenes

Copy [examples/scene.yaml](examples/scene.yaml), which has every key, and keep it anywhere. Run it by its path:

```bash
uv run jaywalk sim examples/scene.yaml --show
```

In `cities/<city>/scenes/` it also shows up in `jaywalk list` and runs by its name.

## More

- **The website**, with the docs in short, is in `docs/`. To see it here, run this and open http://localhost:8790:
  ```bash
  uv run python -m http.server 8790 --bind 127.0.0.1 --directory docs
  ```
- [BENCH.md](BENCH.md) is the full guide: agents, cameras, scenes, logs, score, memory, and how the code is laid out.
- [ASSETS.md](ASSETS.md) lists where models, maps, sounds and fonts come from, and their licences.

## Licence

Jaywalk's own code is [MIT](LICENSE). That does not cover the two city games, which belong to their creators ([New York](cities/nyc/LICENSE.md), [San Francisco](cities/sf/LICENSE.md)), nor the models, sounds and fonts, which have [their own licences](ASSETS.md).
