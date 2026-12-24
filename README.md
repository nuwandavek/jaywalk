# jaywalk

**Test your driving agent before it meets a jaywalker.**

A driving simulator with the real streets of New York and San Francisco, busy traffic, and people who don't always look.
Drive it yourself in the browser, or let your own program drive it from Python.

![A cab in a crowd on Times Square](docs/media/times-square.jpg)

## Start

You need Linux, a graphics card, [uv](https://docs.astral.sh/uv/) and `ffmpeg`. So far it has only been tried on one computer, an NVIDIA DGX Spark.
The clone downloads about 230 MB and takes 600 MB on disk.

```bash
git clone <address of this repository> jaywalk && cd jaywalk
```

Check the computer, and get what is missing:

```bash
uv run jaywalk doctor
```

## Play

You drive, in the browser: a cab, a bus, a fire engine, wherever you like.

```bash
uv run jaywalk play sf
```

![Six games: the Golden Gate Bridge, 42nd Street, Alamo Square, 5th Avenue, Hyde Street and Washington Square](docs/media/playwall.gif)

## Simulate

A program drives, in many drives at once, and gets a score for each.

```bash
uv run jaywalk sim sf --workers 6
```

![Six drives of the built-in agent, with the cars, people and lanes it knew about](docs/media/agents.gif)

## Replay

Every camera in step with the map and the plots. Runs made with `--depth` have depth maps too.

```bash
uv run jaywalk show
```

![The results page during a drive on Mason Street](docs/media/replay.gif)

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
