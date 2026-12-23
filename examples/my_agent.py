"""Your own agent. Run it:  uv run jaywalk run quiet_street --agent examples/my_agent.py:MyAgent --show"""
from jaywalk import Agent, Plan


class MyAgent(Agent):
    subscribe = ['images', 'speed', 'route']            # it gets these, and nothing else
    cameras = [{'name': 'front', 'fov': 90, 'size': '640x400'}]
    hz = 10                                             # asked 10 times per second of driving
    latency = .1                                        # its answers count 0.1 s later, as in a real car

    def setup(self):
        """Once, before the first drive: load your model here."""

    def reset(self, info):
        """A new drive begins: forget the last one. info.cameras['front'] has the lens, info.vehicle the car's size."""

    def act(self, seen):
        """seen.image is height x width x 3, RGB; seen.speed is m/s; seen.route is points (metres ahead, metres right).

        This example ignores the picture. Put your model here:
            path, speed = self.model(seen.image, seen.speed, seen.route)
        Return a Plan (where to go, how fast), or Control(steer, gas, brake) with steer from -1 (left) to 1 (right).
        """
        return Plan(path=seen.route, speed=6)
