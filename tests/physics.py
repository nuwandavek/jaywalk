"""Is the car real? Puts the game's own physics (shared/physics.js) on an endless flat road and compares it with
measurements of real cars.     uv run python tests/physics.py

The real numbers, and where they are from:
  cab     Ford Crown Victoria Police Interceptor (the classic New York taxi's sister), Michigan State Police tests:
          0-60 mph 8.87 to 9.01 s; 60-0 mph 126.6 + 15 ft (given as "15 ft longer than" another car)
          https://www.policemag.com/articles/2011-michigan-vehicle-tests-patrol-cars
  sedan   Toyota Camry SE 2018, Car and Driver: 0-60 mph 7.9 s, 70-0 mph 175 ft, 0.88 g
          https://autos.yahoo.com/2018-toyota-camry-se-2-221500687.html
  pickup  Ford F-150 2016 and 2017, Car and Driver: 70-0 mph 188 and 177 ft, 0.75 and 0.76 g
          https://autos.yahoo.com/2016-ford-f-150-supercrew-201000348.html
          https://autos.yahoo.com/2017-ford-f-150-3-232800627.html
  gt      McLaren 570S 2016, Car and Driver: 70-0 mph 144 ft, 1.05 g
          https://autos.yahoo.com/2016-mclaren-570s-coupe-230900208.html
The rest has no measurement behind it here; it is checked against what the equations must give."""
import json
import re
import subprocess
import sys
import tempfile
import time
from pathlib import Path
from urllib.request import urlopen

from websockets.sync.client import connect

from jaywalk.city import ROOT
from jaywalk.engine import chrome, die_with_us

FT, MPH = .3048, .44704
REAL = {    # car: {test: (real value, allowed difference)}
    'cab': {'0-60 mph, s': (8.94, .07), '60-0 mph, m': (141.6 * FT, .07)},
    'sedan': {'0-60 mph, s': (7.9, .07), '70-0 mph, m': (175 * FT, .07), 'cornering, g': (.88, .07)},
    'pickup': {'70-0 mph, m': (182.5 * FT, .07), 'cornering, g': (.755, .07)},
    'gt': {'70-0 mph, m': (144 * FT, .07), 'cornering, g': (1.05, .07)},
}
TRACK = r"""
(cars => {
  const P = CABPHYS, DT = 1 / 120, G = 9.81, vector = { x: 0, y: 0, z: 0, set(x, y, z) { this.x = x; this.y = y; this.z = z; } };
  P.start({ world: { push() {} }, movers: { near: () => 0 } }, () => {}, vector);
  const under = { surface: 'ground.asphalt', kind: 'road' };
  const fresh = (name, u = 0) => {
    P.fit(...cars[name]); Object.assign(P.me, { x: 0, z: 0, yaw: 0, vx: 0, vz: 0, w: 0, u, v: 0, push: 0, still: 0 });
    return { at: { x: 0, y: 0, z: 0 }, yaw: 0, speed: u, moves: { before() {}, knock() {} }, rear: { under, clear: 0, shut: 0 }, front: { under, clear: 0, shut: 0 }, away: false, effort: 0, braking: 0, standstill: 0,
      steer: 0, slope: 0, safe: {}, turned: { front: 0, rear: 0 }, bars: 0, lean: 0, accel: 0, since: 0, touched: 0, giving: 0, height() {}, bumped() {} };
  };
  const key = (go = 0, brake = 0, steer = 0) => ({ go, brake, steer, stand: false });
  const out = {};
  for (const name in cars) {
    const r = out[name] = {}; let c = fresh(name), t = 0;
    while (c.speed < 60 * .44704 && t < 60) { P.drive(c, DT, key(1)); t += DT; } r['0-60 mph, s'] = t < 60 ? t : null;
    while (t < 90) { P.drive(c, DT, key(1)); t += DT; } r['top speed, mph'] = c.speed / .44704;
    for (const v of [30, 60, 70]) { c = fresh(name, v * .44704); t = 0; while (c.speed > .05 && t < 60) { P.drive(c, DT, key(0, 1)); t += DT; } r[v + '-0 mph, m'] = Math.hypot(c.at.x, c.at.z); }
    c = fresh(name, 50 * .44704); t = 0; while (c.speed > 40 * .44704 && t < 60) { P.drive(c, DT, key()); t += DT; } r['coasting 50-40 mph, m/s2'] = 10 * .44704 / t;
    while (c.speed > .01 && t < 300) { P.drive(c, DT, key()); t += DT; } r['coasting 50-0 mph, s'] = t;
    /* full lock, speed held at 14 m/s */
    c = fresh(name, 14); let sum = 0, n = 0, slip = 0;
    for (t = 0; t < 12; t += DT) { P.drive(c, DT, key(c.speed < 14 ? 1 : 0, 0, 1)); if (t > 5) { sum += Math.abs(P.me.w * P.me.u) / G; slip = Math.max(slip, Math.abs(Math.atan2(P.me.v, P.me.u))); n++; } }
    r['cornering, g'] = sum / n; r['slide in corner, deg'] = slip * 57.3;
    /* a sudden turn of the wheel at 22 m/s: how long until 90 % of the final turning */
    c = fresh(name, 22); const w = []; P.pilot = { go: .3, brake: 0, stand: false, steer: 0, wheel: 0, reverse: false };
    for (t = 0; t < 1; t += DT) P.drive(c, DT, P.pilot);            // straight ahead first
    P.pilot.wheel = .02 / P.MOST_STEER;
    for (t = 0; t < 4; t += DT) { P.drive(c, DT, P.pilot); w.push(P.me.w); } P.pilot = null;
    const end = w.at(-1); r['answer to the wheel, s'] = w.findIndex(x => x >= .9 * end) * DT; r['overshoot, %'] = (Math.max(...w) / end - 1) * 100;
    /* slowest tight circle */
    c = fresh(name, 2); let far = 0; for (t = 0; t < 40; t += DT) { P.drive(c, DT, key(c.speed < 2 ? .5 : 0, 0, 1)); far = Math.max(far, Math.hypot(c.at.x, c.at.z)); } r['turning circle, m'] = far;
  }
  return out;
})(CARS)"""


def measure():
    text = (ROOT / 'shared/garage.js').read_text()
    cars = {n: [drives, json.loads(size)] for n, size, drives in re.findall(r"^\s*(\w+):\s*\{ label: '[^']*', size: (\[[^\]]*\]), drives: '(\w+)'", text, re.M)}
    if not set(REAL) <= set(cars):
        raise SystemExit(f'shared/garage.js was not understood: found only {sorted(cars)}')
    home = tempfile.TemporaryDirectory(prefix='jaywalk-test-', ignore_cleanup_errors=True)
    browser = subprocess.Popen([chrome(), '--headless', '--no-sandbox', '--password-store=basic', '--remote-debugging-port=0', f'--user-data-dir={home.name}', 'about:blank'],
                               stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, preexec_fn=die_with_us)
    try:
        note = Path(home.name) / 'DevToolsActivePort'
        end = time.time() + 20
        while not (note.exists() and note.read_text().strip()):
            if time.time() > end:
                raise SystemExit('Chrome did not start')
            time.sleep(.05)
        pages = json.load(urlopen(f'http://127.0.0.1:{note.read_text().split()[0]}/json'))
        with connect(next(p for p in pages if p['type'] == 'page')['webSocketDebuggerUrl'], max_size=None) as line:
            def run(code):
                line.send(json.dumps({'id': 1, 'method': 'Runtime.evaluate', 'params': {'expression': code, 'returnByValue': True}}))
                r = json.loads(line.recv(timeout=60))['result']
                if 'exceptionDetails' in r:
                    raise SystemExit(json.dumps(r['exceptionDetails'], indent=1)[:1500])
                return r['result'].get('value')
            run((ROOT / 'shared/physics.js').read_text())
            return run(TRACK.replace("CARS", json.dumps(cars)))
    finally:
        browser.kill()
        browser.wait()
        home.cleanup()


def main():
    got, bad = measure(), 0
    print(f"{'car':<10} {'test':<26} {'game':>7} {'real':>7}")
    for car, tests in got.items():
        for test, value in tests.items():
            real = REAL.get(car, {}).get(test)
            verdict = ''
            if real:
                off = None if value is None else value / real[0] - 1
                fine = off is not None and abs(off) <= real[1]
                bad += not fine
                verdict = f"{real[0]:7.2f}  {'never reached' if off is None else f'{off:+.0%}'}  {'ok' if fine else 'WRONG'}"
            print(f"{car:<10} {test:<26} {'-' if value is None else format(value, '7.2f'):>7} {verdict}")
        print()
    laws = [
        ('a longer stop from 60 than from 30 mph: 4 times, plus the time to press the pedal', all(3.4 < t['60-0 mph, m'] / t['30-0 mph, m'] < 4.1 for t in got.values())),
        ('every car comes to rest on its own when rolling', all(t['coasting 50-0 mph, s'] < 120 for t in got.values())),
        ('no car spins in a steady corner', all(t['slide in corner, deg'] < 12 for t in got.values())),
        ('cars follow the wheel within half a second', all(.1 < t['answer to the wheel, s'] < .5 for n, t in got.items() if n not in ('bus', 'fire', 'ambulance'))),
        ('and turn no more than a quarter too far at first', all(t['overshoot, %'] < 25 for t in got.values())),
    ]
    for law, holds in laws:
        bad += not holds
        print(f"{'ok   ' if holds else 'WRONG'}  {law}")
    print(f'\n{bad} wrong' if bad else '\nall good')
    sys.exit(bool(bad))


if __name__ == '__main__':
    main()
