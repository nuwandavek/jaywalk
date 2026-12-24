"""How good was the drive? score = share of the route done x a penalty for each mistake (as in the CARLA leaderboard)."""
import math

PENALTY = {'person': .5, 'cyclist': .5, 'vehicle': .6, 'object': .65, 'red_light': .7}
STUCK = 90          # seconds without moving, or one whole round of the traffic lights if that is longer
LOST = 15           # metres beside the route


class Judge:
    def __init__(self, scene, hz):
        self.scene, self.hz, self.events, self.reason, self.last = scene, hz, [], None, None
        self.still, self.side, self.brake, self.jerk, self.accel = 0, 0, 0, 0, None

    def watch(self, s):
        """Look at one tick; returns why the drive is over, or None."""
        if self.reason:
            return self.reason
        self.last, crash = s, False
        for e in s.events:
            if e['type'] == 'collision':
                e['fault'] = abs(e['speed']) > .5                       # standing still and being hit is not our mistake
                crash |= e['fault']
            self.events.append(e)
        self.still = self.still + 1 / self.hz if abs(s.speed) < .2 else 0
        self.side, self.brake = max(self.side, abs(s.lateral_accel)), max(self.brake, -s.accel)
        if self.accel is not None:
            self.jerk = max(self.jerk, abs(s.accel - self.accel) * self.hz)
        self.accel = s.accel
        self.reason = ('crash' if crash else 'goal' if s.progress >= s.route_length - .5 else 'lost' if abs(s.route_offset) > LOST
                       else 'stuck' if self.still > max(STUCK, self.scene.light_cycle) else 'time' if s.time >= self.scene.time_limit else None)
        return self.reason

    def result(self):
        s = self.last
        if s is None:
            return None
        faults = [e for e in self.events if e['type'] == 'red_light' or e['type'] == 'collision' and e['fault']]
        penalty = math.prod(PENALTY[e.get('with', e['type'])] for e in faults)
        route = min(1, s.progress / max(1, s.route_length - .5)) * (1 - min(1, s.off_road / max(1, s.driven)))
        crash = next((e for e in faults if e['type'] == 'collision'), None)
        return {
            'scene': self.scene.name, 'seed': self.scene.seed, 'score': round(100 * route * penalty, 1), 'passed': self.reason == 'goal' and not faults,
            'end': self.reason or 'stopped early', 'route': round(100 * min(1, s.progress / max(1, s.route_length - .5)), 1), 'seconds': round(s.time, 2),
            'crash': f"{crash['with']} at {crash['impact']:.1f} m/s" if crash else '', 'red_lights': sum(e['type'] == 'red_light' for e in faults),
            'off_road': round(s.off_road, 1), 'hardest_brake': round(self.brake, 2), 'hardest_turn': round(self.side, 2), 'jerk': round(self.jerk, 1),
            'events': [e for e in self.events],
        }
