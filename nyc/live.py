"""Watch drives while they happen: the pictures are made here and sent to a page that only shows them.
Only the newest picture is ever sent, so a slow connection skips pictures instead of falling behind."""
import io
import json
import multiprocessing as mp
import queue
import subprocess
import time
from pathlib import Path
from threading import Condition, Thread

from PIL import Image
from websockets.datastructures import Headers
from websockets.http11 import Response
from websockets.sync.server import serve

PAGE = Path(__file__).with_name('live.html')
PORT = 8771
MOST = 30           # pictures a second, per drive
LARGE = 960         # width of the pictures; with many drives they are sent smaller, except the enlarged one
AHEAD = 3           # pictures on their way to a viewer that has not confirmed them yet


def addresses():
    """This computer, and its Tailscale address if it has one. Never the open network."""
    try:
        out = subprocess.run(['tailscale', 'ip', '-4'], capture_output=True, text=True, timeout=3).stdout.split()
    except (OSError, subprocess.TimeoutExpired):
        out = []
    return ['127.0.0.1', *out[:1]]


class Feed:
    """The sending end, one per drive; it may live in another process."""

    def __init__(self, line, watched, large, slot, width):
        self.line, self.watched, self.large, self.slot, self.width = line, watched, large, slot, width
        self.last, self.began, self.news = 0, None, []

    def start(self, scene):
        self.last, self.began, self.news = 0, None, []
        self.scene = {'scene': scene.name, 'seed': scene.seed, 'about': scene.about}

    def wants(self):
        """Is it time for a picture? Asked once, before each tick."""
        now = time.time()
        if not self.watched.value or now - self.last < 1 / MOST:
            return False
        self.last = now
        return True

    def show(self, s, control, done, wanted):
        now = time.time()
        self.began = self.began or (now, s.time)
        self.news += [e for e in s.events if e['type'] in ('collision', 'red_light', 'actor')]
        if not (done or wanted):
            return
        out = io.BytesIO()                           # stays empty if the drive ended without a picture
        if s.image is not None:
            picture, width = Image.fromarray(s.image), LARGE if self.large.value == self.slot else self.width
            if picture.width > width:
                picture = picture.resize((width, round(width * picture.height / picture.width)), Image.BILINEAR)
            picture.save(out, 'JPEG', quality=72)
        head = {**self.scene, 'slot': self.slot, 't': s.time, 'speed': s.speed, 'limit': s.speed_limit, 'gas': control.gas, 'brake': control.brake, 'steer': control.steer,
                'light': s.light, 'progress': s.progress, 'length': s.route_length, 'events': self.news[-4:], 'done': done,
                'pace': (s.time - self.began[1]) / max(.001, now - self.began[0])}
        try:
            self.line.put_nowait((head, out.getvalue()))
        except queue.Full:
            pass                                     # never hold up the drive


class Live:
    """The receiving end: collects the newest picture of every drive and serves the page."""

    def __init__(self, slots=1, title='', total=1, context=None):
        context = context or mp.get_context('spawn')
        self.watched, self.line = context.Value('i', 0, lock=False), context.Queue(4 * slots)
        self.large, self.width = context.Value('i', -1, lock=False), LARGE if slots < 3 else 640
        self.news, self.count = Condition(), 0
        self.run = {'run': time.time(), 'title': title, 'total': total, 'slots': slots, 'results': [], 'over': False}
        self.version, self.newest, self.open = 1, {}, True
        self.servers, hosts = [], addresses()
        for port in range(PORT, PORT + 10):
            try:
                self.servers = []
                for host in hosts:
                    self.servers.append(serve(self._viewer, host, port, process_request=self._page, compression=None,
                                              origins=[None, f'http://localhost:{port}', *(f'http://{h}:{port}' for h in hosts)]))
                break
            except OSError:
                for s in self.servers:
                    s.socket.close()
        else:
            raise ValueError(f'no free port for watching between {PORT} and {PORT + 9}')
        self.url = f'http://{hosts[-1]}:{port}'
        for s in self.servers:
            Thread(target=s.serve_forever, daemon=True).start()
        Thread(target=self._collect, daemon=True).start()

    def feed(self, slot=0):
        return Feed(self.line, self.watched, self.large, slot, self.width)

    def result(self, r):
        with self.news:
            self.run['results'].append({k: r.get(k) for k in ('scene', 'seed', 'score', 'passed', 'end', 'crash', 'red_lights', 'error')})
            self.version += 1
            self.news.notify_all()

    def _collect(self):
        while self.open:
            try:
                head, picture = self.line.get(timeout=.5)
            except queue.Empty:
                continue
            except (OSError, EOFError, ValueError):
                return
            text = json.dumps(head).encode()
            with self.news:
                self.count += 1
                self.newest[head['slot']] = (self.count, len(text).to_bytes(4, 'little') + text + picture)
                self.news.notify_all()

    def _page(self, line, request):
        if request.headers.get('Upgrade', '').lower() == 'websocket':
            return None
        found = request.path.split('?')[0] == '/'
        body = PAGE.read_bytes() if found else b'not here'
        return Response(200 if found else 404, 'OK' if found else 'Not Found', Headers({
            'Content-Type': 'text/html; charset=utf-8' if found else 'text/plain', 'Content-Length': str(len(body)), 'Cache-Control': 'no-cache', 'Connection': 'close'}), body)

    def _viewer(self, line):
        flying, gone = 0, False

        def confirmations():
            nonlocal flying, gone
            try:
                for said in line:
                    if said.startswith('large '):
                        self.large.value = int(said[6:])
                        continue
                    with self.news:
                        flying -= 1
                        self.news.notify_all()
            except Exception:
                pass
            with self.news:
                gone = True
                self.news.notify_all()
        with self.news:
            self.watched.value += 1
        Thread(target=confirmations, daemon=True).start()
        seen, version = {}, 0
        try:
            while not gone:
                with self.news:
                    fresh = lambda: [(k, v) for k, v in self.newest.items() if v[0] > seen.get(k, 0)] if flying < AHEAD * self.run['slots'] else []
                    self.news.wait_for(lambda: gone or version != self.version or fresh(), timeout=5)
                    pictures = fresh()
                    text = json.dumps(self.run) if version != self.version else None
                    version, flying = self.version, flying + len(pictures)
                if text:
                    line.send(text)
                for slot, (n, message) in pictures:
                    line.send(message)
                    seen[slot] = n
        except Exception:
            pass                                     # the viewer closed the page
        finally:
            with self.news:
                self.watched.value -= 1
                if not self.watched.value:
                    self.large.value = -1

    def close(self):
        """Let the last pictures and results arrive, then stop. The page stays as it is and waits for the next run."""
        with self.news:
            self.run['over'] = True
            self.version += 1
            self.news.notify_all()
        if self.watched.value:
            time.sleep(.7)
        self.open = False
        for s in self.servers:
            s.shutdown()
        self.line.cancel_join_thread()
        self.line.close()
