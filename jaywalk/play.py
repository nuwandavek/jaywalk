"""The playable game: gives a city's files to the browser. A run takes them from here too."""
import gzip
import io
import sys
import time
from functools import lru_cache, partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Thread
from urllib.error import HTTPError
from urllib.request import urlopen

from .city import cities, city
from .live import addresses

PATCHED = ('/code/main-',)          # rewritten by cities/nyc/build.py; every other file in these folders is named after its contents


@lru_cache(maxsize=600)
def squeezed(path, stamp):
    return gzip.compress(Path(path).read_bytes(), 6)


class Handler(SimpleHTTPRequestHandler):
    protocol_version = 'HTTP/1.1'     # keep connections open: hundreds of small files
    disable_nagle_algorithm = True
    timeout = 60

    def send_head(self):
        path = Path(self.translate_path(self.path))
        if (path.suffix in ('.js', '.css') and path.is_file() and 'gzip' in self.headers.get('Accept-Encoding', '')
                and 'If-Modified-Since' not in self.headers):
            stamp = path.stat().st_mtime
            body = squeezed(str(path), stamp)
            self.send_response(200)
            self.send_header('Content-Type', self.guess_type(str(path)))
            self.send_header('Content-Encoding', 'gzip')
            self.send_header('Content-Length', str(len(body)))
            self.send_header('Last-Modified', self.date_time_string(stamp))
            self.end_headers()
            return io.BytesIO(body)
        return super().send_head()

    def end_headers(self):
        fixed = self.path.startswith(('/files/', '/code/')) and not self.path.startswith(PATCHED)
        # a plain refresh still picks up build.py changes
        self.send_header('Cache-Control', 'public, max-age=31536000, immutable' if fixed else 'no-cache')
        super().end_headers()

    def send_error(self, code, *rest):    # a missing file must not be remembered
        self.path = '/missing'
        super().send_error(code, *rest)

    def log_request(self, code='-', size='-'):
        pass


class Server(ThreadingHTTPServer):
    request_queue_size = 128          # many pages may open at once
    daemon_threads = True


def running(url):
    """True: our game is there. False: something else is. None: nothing is."""
    try:
        return b'cab/city.js' in urlopen(url, timeout=2).read()
    except HTTPError:
        return False
    except OSError:
        return None


def serve(c, hosts):
    """Give out city c on these addresses; where that already happens, leave it."""
    servers = []
    for host in hosts:
        url = f'http://{host}:{c.port}'
        try:
            servers.append(Server((host, c.port), partial(Handler, directory=str(c.site))))
        except OSError as e:
            if not running(url):
                raise ValueError(f'{c.title} cannot use {url}: {e.strerror}. Is another program, or an old copy of the game, running there? Stop it first') from None
    for s in servers:
        Thread(target=s.serve_forever, daemon=True).start()
    return servers


def play(names):
    known = '\n'.join(f'  uv run jaywalk play {c:<6} {city(c).title}' for c in cities())
    if not names:
        raise ValueError(f'which city?\n{known}')
    for n in names:
        if n not in cities():
            raise ValueError(f'no city "{n}". There are:\n{known}')
    hosts, servers = addresses(), []
    for c in map(city, dict.fromkeys(names)):
        new = serve(c, hosts)
        servers += new
        print(f'{c.title}: ' + '  or  '.join(f'http://{"localhost" if h == "127.0.0.1" else h}:{c.port}' for h in hosts) + ('' if new else '   (was already running)'), flush=True)
    if servers:
        print('Ctrl+C ends it', flush=True)
        wait()


def wait():
    try:
        while True:
            time.sleep(3600)
    except KeyboardInterrupt:
        print()


if __name__ == '__main__':            # for runs: python -m jaywalk.play sf
    if serve(city(sys.argv[1]), ['127.0.0.1']):
        wait()
