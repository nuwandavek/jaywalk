"""The world without the runner: put things in it yourself.  uv run python examples/by_hand.py"""
from nyc import World
from nyc.drivers import Rules

with World(start='6th Avenue', metres=200, seed=3, speed=6) as world:
    taxi = world.spawn('cab', ahead=28, speed=6)
    world.spawn('person', ahead=90, side='right', do='cross', when={'ego_within': 25})
    driver, braked = Rules(), False
    driver.reset(world.scene, world.vehicle)
    while not world.done:
        if world.state.time > 5 and not braked:
            taxi.do('brake_hard', hold=3)            # once: it stands for 3 seconds, then drives on
            braked = True
        world.tick(driver.act(world.state))          # or your own Control(steer, gas, brake)
    print({k: v for k, v in world.score.items() if k != 'events'})
