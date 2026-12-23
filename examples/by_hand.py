"""The world without the runner: put things in it yourself.  uv run python examples/by_hand.py"""
from jaywalk import World, drive
from jaywalk.agents import Rules

agent = Rules()                                      # or your own Agent
with World.of(agent, city='nyc', start='6th Avenue', metres=200, seed=3, speed=6) as world:
    taxi = world.spawn('cab', ahead=28, speed=6)
    world.spawn('person', ahead=90, side='right', do='cross', when={'ego_within': 25})
    braked = False
    for state in drive(world, agent):                # one round per tick; the agent has just driven
        if state.time > 5 and not braked:
            taxi.do('brake_hard', hold=3)            # once: it stands for 3 seconds, then drives on
            braked = True
    print({k: v for k, v in world.score.items() if k != 'events'})
