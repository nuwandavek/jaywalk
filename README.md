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

## Your own agent

`uv run jaywalk list` shows all scenes. To let your own model drive, start from [examples/my_agent.py](examples/my_agent.py):

```bash
uv run jaywalk sim quiet_street --agent examples/my_agent.py:MyAgent --show
```

## More

- **The website**, with the docs in short, is in `docs/`. To see it here, run this and open http://localhost:8790:
  ```bash
  uv run python -m http.server 8790 --bind 127.0.0.1 --directory docs
  ```
- [BENCH.md](BENCH.md) is the full guide: agents, cameras, scenes, logs, score, memory, and how the code is laid out.
- [ASSETS.md](ASSETS.md) lists where models, maps, sounds and fonts come from, and their licences.

The cities were first built by others, as browser games: [Bike NYC](https://bikenyc.netlify.app/) and [Ride Around SF](https://ridearoundsf.com/).
