"""Your own driver. Run it:  uv run nyc run quiet_street --driver examples/my_driver.py:MyDriver"""
from nyc import Driver, follow


class MyDriver(Driver):
    def __init__(self):
        """Load your model here: this happens once per worker."""

    def reset(self, scene, vehicle):
        """A new episode begins."""
        self.vehicle = vehicle

    def act(self, state):
        """Called 20 times per second of game time. Return Control(steer, gas, brake), steer -1 (left) to 1 (right).

        state.image        what the camera sees: array of height x width x 3, RGB
        state.speed        m/s
        state.route        the way to go: points (metres ahead, metres to the right)

        This example ignores the picture. Put your model here:
            path = self.model(state.image, state.speed, state.route)
        """
        path = state.route
        return follow(path, 6, state, self.vehicle)      # turns a path and a speed into steering and pedals
