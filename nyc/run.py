"""uv run nyc run      drive scenes, several at the same time, and score them
uv run nyc show     watch the videos of all runs in the browser
uv run nyc list     the scenes and the streets"""
import argparse
import json
import multiprocessing as mp
import signal
import subprocess
import sys
import time
import traceback
from functools import partial
from pathlib import Path
from queue import Queue
from threading import Thread

import numpy as np

from .camera import rig
from .camera import size as measure
from .drivers import Control, find
from .earth import latlon
from .engine import die_with_us
from .live import Live
from .scene import load, scenes, streets
from .show import show

LINE = '{:<20} {:>4}  {:>5}  {:<6} {:>6}  {:>6}  {:<22} {:>4}  {:>7}'


class Film:
    """Writes the pictures to an mp4, on the graphics card's video encoder if it has one. The drive goes on meanwhile."""

    def __init__(self, path, size, hz):
        self.path, self.size, self.hz, self.pipe = path, size, hz, None
        self.waiting, self.trouble = Queue(8), None
        self.hand = Thread(target=self._write, daemon=True)
        self.hand.start()

    def _write(self):
        while (image := self.waiting.get()) is not None:
            if self.trouble is None:                    # after an error: keep emptying the queue, so nobody waits forever
                try:
                    self._put(image)
                except Exception as e:
                    self.trouble = e

    def add(self, image):
        self.waiting.put(image)
        if self.trouble:
            raise self.trouble

    def _put(self, image):
        if self.pipe is None:
            test = subprocess.run(['ffmpeg', '-v', 'error', '-f', 'lavfi', '-i', 'color=size=320x240:rate=1:duration=1', '-c:v', 'h264_nvenc', '-f', 'null', '-'], capture_output=True)
            how = ['-c:v', 'h264_nvenc', '-cq', '26'] if test.returncode == 0 else ['-c:v', 'libx264', '-preset', 'veryfast', '-crf', '25']
            self.pipe = subprocess.Popen(['ffmpeg', '-v', 'error', '-y', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-s', '{}x{}'.format(*self.size), '-r', str(self.hz), '-i', '-',
                                          *how, '-pix_fmt', 'yuv420p', '-movflags', '+faststart', str(self.path)], stdin=subprocess.PIPE)
        self.pipe.stdin.write(np.ascontiguousarray(image))

    def close(self):
        self.waiting.put(None)
        self.hand.join()
        if self.pipe:
            self.pipe.stdin.close()
            if self.pipe.wait() and not self.trouble:
                self.trouble = RuntimeError(f'ffmpeg could not write {self.path.name}')
        if self.trouble:
            raise self.trouble


def episode(scene, driver, folder, options, video):
    from .world import FINE, World
    began = time.time()
    folder = folder / f'{scene.name}-{scene.seed}'
    folder.mkdir(exist_ok=True)
    with World(scene, **options) as world:
        loaded = time.time()
        films = {c['name']: Film(folder / f"{c['name']}.mp4", c['size'], options['hz']) for c in world.specs} if video and options['images'] else {}
        driver.reset(scene, world.vehicle)
        with open(folder / 'log.jsonl', 'w') as log, open(folder / 'log.csv', 'w') as fine:
            fine.write(','.join(('t', 'lat', 'lon', *FINE[1:], 'steer', 'gas', 'brake')) + '\n')
            while not world.done:
                control = driver.act(world.state) or Control()
                s = world.tick(control)
                for name, film in films.items():
                    film.add(s.images[name])
                pedals = f'{control.steer:.5f},{control.gas:.4f},{control.brake:.4f}'
                for row in world.fine:
                    lat, lon = latlon(row[1], row[3])
                    fine.write(f"{row[0]},{lat:.8f},{lon:.8f},{','.join(map(str, row[1:]))},{pedals}\n")
                lat, lon = latlon(s.pose['x'], s.pose['z'])
                log.write(json.dumps({'t': s.time, 'lat': round(lat, 8), 'lon': round(lon, 8), **s.pose, 'speed': s.speed, 'accel': s.accel, 'side': s.lateral_accel, 'yaw_rate': s.yaw_rate,
                                      'steering_angle': s.steering_angle, 'control': vars(control), 'speed_limit': s.speed_limit, 'route_offset': s.route_offset, 'progress': s.progress, 'light': s.light, 'events': s.events}) + '\n')
        for film in films.values():
            film.close()
        return {**world.score, 'folder': folder.name, 'cameras': [{k: v for k, v in c.items() if k != 'views'} for c in world.specs] if films else [], 'load_seconds': round(loaded - began, 1), 'drive_seconds': round(time.time() - loaded, 1)}


def worker(todo, done, driver_name, folder, options, video, feed):
    signal.signal(signal.SIGTERM, lambda *_: sys.exit(1))
    signal.signal(signal.SIGINT, signal.SIG_IGN)     # Ctrl+C: the main program ends us
    die_with_us()
    driver = find(driver_name)()                    # one copy of the model per worker, used for all its episodes
    for scene in iter(todo.get, None):
        for attempt in (1, 2):
            try:
                done.put(episode(scene, driver, folder, {**options, 'watch': feed}, video))
                break
            except Exception as e:
                if attempt == 2:
                    traceback.print_exc()
                    done.put({'scene': scene.name, 'seed': scene.seed, 'error': f'{type(e).__name__}: {e}'})


def run(names, driver='rules', seeds=1, workers=4, folder=None, video=True, watch=False, tell=partial(print, flush=True), **options):
    """Drive every scene with every seed. Returns the results, also saved as results.json."""
    options = {'hz': 20, 'size': (960, 600), 'images': True, **options}
    find(driver)
    if options.get('cameras') is not None:
        rig(options['cameras'])                     # a mistake in it shows now, not in every episode
    chosen = [load(n) for n in names]
    jobs = [s.with_seed(s.seed + k) for k in range(seeds) for s in chosen]
    for j in jobs:
        j.place()
    folder = Path(folder or Path('results') / time.strftime('%Y-%m-%d_%H%M%S')).resolve()
    folder.mkdir(parents=True, exist_ok=True)
    workers = min(workers, len(jobs))
    context, began = mp.get_context('spawn'), time.time()
    todo, done = context.Queue(), context.Queue()
    for j in jobs + [None] * workers:
        todo.put(j)
    live = Live(workers, f'{len(jobs)} episodes, driver: {driver}', len(jobs), context) if watch else None
    crew = [context.Process(target=worker, args=(todo, done, driver, folder, options, video, live and live.feed(k)), daemon=False) for k in range(workers)]
    if live:
        tell(f'watch: {live.url}')
    tell(f'{len(jobs)} episodes, {workers} at a time, driver: {driver}\n')
    tell(LINE.format('scene', 'seed', 'score', 'end', 'route', 'time', 'crash', 'red', 'brake'))
    results = []
    try:
        for p in crew:
            p.start()
        while len(results) < len(jobs):
            try:
                r = done.get(timeout=2)
            except Exception:
                if not any(p.is_alive() for p in crew) and done.empty():
                    raise RuntimeError('all workers stopped early') from None
                continue
            results.append(r)
            if live:
                live.result(r)
            tell(f"{r['scene']:<20} {r['seed']:>4}  FAILED TO RUN: {r['error']}" if 'error' in r else
                 LINE.format(r['scene'], r['seed'], f"{r['score']:.0f}", r['end'], f"{r['route']:.0f}%", f"{r['seconds']:.0f} s", r['crash'] or '-', r['red_lights'] or '-', f"{r['hardest_brake']:.1f}"))
    finally:
        for p in crew:
            if p.is_alive() and len(results) < len(jobs):
                p.terminate()
            if p.pid:
                p.join(20)
        if live:
            live.close()
    results.sort(key=lambda r: (r['scene'], r['seed']))
    good = [r for r in results if 'error' not in r]
    total = {'driver': driver, 'score': round(sum(r['score'] for r in good) / len(good), 1) if good else None, 'passed': sum(r['passed'] for r in good),
             'episodes': len(jobs), 'failed_to_run': len(jobs) - len(good), 'wall_seconds': round(time.time() - began, 1),
             'options': {**options, 'workers': workers}, 'results': results}
    (folder / 'results.json').write_text(json.dumps(total, indent=1))
    tell(f"\nscore {total['score']}   passed {total['passed']} of {total['episodes']}   {total['wall_seconds']:.0f} s\nsaved in {folder}")
    return {**total, 'folder': str(folder)}


def main():
    p = argparse.ArgumentParser(prog='nyc', description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = p.add_subparsers(dest='what', required=True)
    r = sub.add_parser('run', help='drive scenes and score them')
    r.add_argument('scenes', nargs='*', help='names from "nyc list", or paths to your own .yaml files; default: all')
    r.add_argument('--driver', default='rules', help='rules, blind, or path/to/file.py:ClassName')
    r.add_argument('--seeds', type=int, default=1, help='drive each scene this many times, each with other traffic')
    r.add_argument('--workers', type=int, default=4, help='how many at the same time')
    r.add_argument('--hz', type=int, default=20)
    r.add_argument('--size', default='960x600', help='camera picture, for example 1928x1208; cameras with a size of their own keep it')
    r.add_argument('--cameras', help='use these cameras in every scene: a name from nyc/cameras, or a path to your own .yaml file')
    r.add_argument('--no-video', action='store_true')
    r.add_argument('--no-images', action='store_true', help='for drivers that do not look')
    r.add_argument('--watch', action='store_true', help='see the drives live, in a browser window on any of your computers')
    r.add_argument('--realtime', action='store_true', help='not faster than real time, nicer to watch')
    r.add_argument('--show', action='store_true', help='when all is done: watch the videos in the browser')
    r.add_argument('--out', help='folder for the results')
    sub.add_parser('list', help='show the scenes')
    w = sub.add_parser('show', help='watch the videos of all runs in the browser')
    w.add_argument('folder', nargs='?', default='results')
    a = p.parse_args()
    signal.signal(signal.SIGTERM, lambda *_: sys.exit(1))
    if a.what == 'list':
        for n in scenes():
            print(f'{n:<20} {load(n).about}')
        print(f'\n{len(streets())} streets to start from, for example ' + ', '.join(list(streets())[::97]))
        return
    if a.what == 'show':
        try:
            return show(a.folder)
        except ValueError as e:
            raise SystemExit(f'nyc: {e}') from None
    try:
        total = run(a.scenes or scenes(), a.driver, a.seeds, a.workers, a.out, not a.no_video, a.watch, realtime=a.realtime, hz=a.hz, size=measure(a.size), cameras=a.cameras, images=not a.no_images)
    except ValueError as e:
        raise SystemExit(f'nyc: {e}') from None
    except KeyboardInterrupt:
        raise SystemExit('\nstopped') from None
    if a.show:
        folder = Path(total['folder'])
        try:
            show(folder.parent, open_at=folder.name)
        except ValueError as e:
            raise SystemExit(f'nyc: {e}') from None
    raise SystemExit(1 if total['failed_to_run'] else 0)


if __name__ == '__main__':
    main()
