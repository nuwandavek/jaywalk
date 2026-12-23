# /// script
# requires-python = ">=3.9"
# ///
"""Serve the playable game: uv run serve.py [city] [address ...]   (default: nyc, on localhost and the Spark's Tailscale address)"""
import gzip
import io
import re
import sys
from functools import lru_cache, partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Thread

args = sys.argv[1:]
CITY = args.pop(0) if args and re.fullmatch('[a-z]+', args[0]) and args[0] != 'localhost' else 'nyc'
HOME = Path(__file__).resolve().parent / 'cities' / CITY
if not (HOME / 'city.yaml').exists():
    sys.exit(f'no city "{CITY}"')
SITE, PORT = HOME / 'game', int(re.search(r'^port: (\d+)', (HOME / 'city.yaml').read_text(), re.M)[1])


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


ThreadingHTTPServer.request_queue_size = 128      # many pages may open at once
threads = []
for address in args or ['127.0.0.1', '100.95.68.120']:
    server = ThreadingHTTPServer((address, PORT), partial(Handler, directory=str(SITE)))
    threads.append(Thread(target=server.serve_forever))
    threads[-1].start()
    print(f'http://{address}:{PORT}', flush=True)
for t in threads:
    t.join()
