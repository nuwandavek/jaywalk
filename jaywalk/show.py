"""uv run jaywalk show     a page with all runs in results/: the videos of all cameras, the route on a map, and the driving in plots"""
import gzip
import json
import os
import subprocess
import zipfile
from functools import lru_cache, partial
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Lock, Thread
from urllib.parse import unquote

from . import layout
from .city import cities, city
from .live import addresses

PAGE = Path(__file__).with_name('show.html')
PORT = 8772
TYPES = {'.mp4': 'video/mp4', '.jsonl': 'text/plain; charset=utf-8', '.csv': 'text/csv; charset=utf-8', '.json': 'application/json'}
PIECE = 1 << 20         # most that is sent at once: a browser has only six lines to us, and with many videos they must not be kept busy
LIGHT = {'light': ('light', 800, '700k'), 'small': ('light/small', 400, '220k')}         # folder, width, most bits a second


@lru_cache
def drawn(name):
    """The map of a city."""
    return gzip.compress((city(name).folder / 'map.json').read_bytes(), 6)


@lru_cache(maxsize=2000)
def still(video, changed, at):
    """A small picture out of a video, for the list."""
    got = subprocess.run(['ffmpeg', '-v', 'error', '-ss', f'{at:.2f}', '-i', video, '-frames:v', '1', '-vf', 'scale=224:-2', '-f', 'image2pipe', '-c:v', 'mjpeg', '-q:v', '5', '-'], capture_output=True, timeout=20)
    return got.stdout


making, one = {}, Lock()


def light(film, kind='light'):
    """A smaller copy of a video that starts quickly over the network. Made once, kept in light/ beside the video."""
    where, width, bits = LIGHT[kind]
    small = film.parent / where / film.name
    with one:
        lock = making.setdefault(small, Lock())
    with lock:
        if not small.is_file() or small.stat().st_mtime < film.stat().st_mtime:
            small.parent.mkdir(parents=True, exist_ok=True)
            half = small.with_name(f'{film.stem}.{os.getpid()}.part')
            try:
                subprocess.run(['nice', 'ffmpeg', '-v', 'error', '-y', '-threads', '4', '-i', film, '-vf', f"scale='min({width},iw)':-2:flags=lanczos", '-c:v', 'libx264', '-preset', 'medium', '-crf', '30',
                                '-maxrate', bits, '-bufsize', '1400k', '-g', '20', '-pix_fmt', 'yuv420p', '-threads', '6', '-movflags', '+faststart', '-f', 'mp4', half], check=True, capture_output=True, timeout=300)
                half.replace(small)
            finally:
                half.unlink(missing_ok=True)
    return small


def prepare(folder):
    """Make the missing small copies ahead of time, newest run first."""
    for rest in folder.glob('*/*/light/**/*.part'):         # left by a page that was closed in the middle
        rest.unlink(missing_ok=True)
    for run in runs(folder):
        for r in run['results']:
            films = [folder / run['name'] / r['folder'] / f"{c['name']}.mp4" for c in r.get('cameras', [])] + [folder / run['name'] / r['folder'] / f"{c['name']}_depth.mp4" for c in r.get('cameras', []) if c.get('depth')]
            for film, kind in [(films[0], 'light')] * bool(films) + [(f, 'small') for f in films[1:]] + [(f, 'light') for f in films[1:]]:
                try:
                    light(film, kind)
                except (OSError, subprocess.SubprocessError):
                    pass                            # the page then gets the full video


def runs(folder):
    """The newest first."""
    out = []
    for f in folder.glob('*/results.json'):
        try:
            out.append({'name': f.parent.name, 'when': f.stat().st_mtime, **json.loads(f.read_text())})
        except (OSError, ValueError):
            continue
    return sorted(out, key=lambda r: -r['when'])


class Handler(BaseHTTPRequestHandler):
    protocol_version = 'HTTP/1.1'

    def __init__(self, folder, *rest):
        self.folder = folder
        super().__init__(*rest)

    def within(self, path):
        """A file or folder of the results, or None."""
        found = (self.folder / path).resolve()
        return found if found != self.folder and found.is_relative_to(self.folder) and found.exists() else None

    def do_GET(self):
        path, _, more = self.path.partition('?')
        path = unquote(path)
        kind, _, rest = path[1:].partition('/')
        if path == '/':
            return self.send(PAGE.read_bytes(), 'text/html; charset=utf-8')
        if path == '/runs':
            return self.send(json.dumps(runs(self.folder)).encode(), 'application/json')
        if path.startswith('/map/'):
            return self.send(drawn(path[5:]), 'application/json', zipped=True) if path[5:] in cities() else self.send_error(404)
        if path == '/layout':
            try:
                return self.send(json.dumps(layout.read()).encode(), 'application/json')
            except ValueError as e:
                return self.send(f'jaywalk/layout.yaml: {e}'.encode(), 'text/plain; charset=utf-8', 500)
        if path in ('/figtree-500.woff2', '/figtree-700.woff2'):
            return self.send((city('nyc').site / 'cab' / path[1:]).read_bytes(), 'font/woff2', keep=True)
        file = self.within(rest) if rest else None
        if kind == 'zip' and file and file.is_dir():
            return self.zip(file)
        if file and file.is_file() and file.suffix in TYPES:
            if kind == 'files':
                if file.suffix in ('.jsonl', '.json') and more != 'save' and 'gzip' in self.headers.get('Accept-Encoding', ''):
                    return self.send(gzip.compress(file.read_bytes(), 5), TYPES[file.suffix], keep=bool(more), zipped=True)
                return self.file(file, keep=bool(more), save=more == 'save')
            if kind in ('light', 'small', 'still') and file.suffix == '.mp4':
                try:
                    if kind == 'still':
                        return self.send(still(str(file), file.stat().st_mtime, max(0., float(more or 0))), 'image/jpeg', keep=True)
                    return self.file(light(file, kind), keep=True)
                except (ValueError, OSError, subprocess.SubprocessError):
                    if kind != 'still':
                        return self.file(file)
        self.send(b'not here', 'text/plain', 404)

    def do_POST(self):
        """Save the arrangement of the page. Only from the page itself: other sites cannot send this header, or a foreign name for this address."""
        size = int(self.headers.get('Content-Length') or 0)
        host = (self.headers.get('Host') or '').rpartition(':')[0]
        if self.path != '/layout' or self.headers.get('X-Jaywalk') != 'layout' or host not in ('localhost', *addresses()) or not 0 < size < 20000:
            self.close_connection = True
            return self.send(b'no', 'text/plain', 403)
        try:
            layout.save(json.loads(self.rfile.read(size)))
        except (ValueError, OSError) as e:
            return self.send(str(e).encode(), 'text/plain; charset=utf-8', 400)
        self.send(b'saved', 'text/plain')

    def send(self, body, kind, code=200, keep=False, zipped=False):
        self.send_response(code)
        self.send_header('Content-Type', kind)
        self.send_header('Content-Length', str(len(body)))
        self.send_header('Cache-Control', 'max-age=3600' if keep else 'no-cache')
        if zipped:
            self.send_header('Content-Encoding', 'gzip')
        self.end_headers()
        self.wfile.write(body)

    def name(self, path):
        return 'attachment; filename="' + ''.join(c if c.isascii() and (c.isalnum() or c in '-_.') else '_' for c in '-'.join(path.relative_to(self.folder).parts)) + '"'

    def zip(self, folder):
        """Everything as it was recorded, without the small copies; written while it is sent."""
        self.close_connection = True
        self.send_response(200)
        self.send_header('Content-Type', 'application/zip')
        self.send_header('Content-Disposition', self.name(folder)[:-1] + '.zip"')
        self.send_header('Connection', 'close')
        self.end_headers()
        with zipfile.ZipFile(self.wfile, 'w') as out:
            for f in sorted(folder.rglob('*')):
                if f.is_file() and 'light' not in f.relative_to(self.folder).parts[2:-1] and f.suffix in TYPES:
                    out.write(f, f.relative_to(folder.parent), zipfile.ZIP_STORED if f.suffix == '.mp4' else zipfile.ZIP_DEFLATED)

    def file(self, file, keep=False, save=False):
        """Browsers ask for parts of a video; without that nobody can jump in it."""
        size, first, last, part = file.stat().st_size, 0, None, self.headers.get('Range', '')
        if part.startswith('bytes=') and ',' not in part:
            a, _, b = part[6:].partition('-')
            try:
                first, last = (int(a), int(b) if b else size - 1) if a else (max(0, size - int(b)), size - 1)
            except ValueError:
                part = ''
        else:
            part = ''
        last = size - 1 if last is None else min(last, size - 1)
        if part and first > last:
            self.send_response(416)
            self.send_header('Content-Range', f'bytes */{size}')
            self.send_header('Content-Length', '0')
            return self.end_headers()
        if part and not save:
            last = min(last, first + PIECE - 1)
        self.send_response(206 if part else 200)
        self.send_header('Content-Type', TYPES[file.suffix])
        self.send_header('Accept-Ranges', 'bytes')
        self.send_header('Cache-Control', 'max-age=86400' if keep else 'no-cache')
        if save:
            self.send_header('Content-Disposition', self.name(file))
        if part:
            self.send_header('Content-Range', f'bytes {first}-{last}/{size}')
        self.send_header('Content-Length', str(last - first + 1))
        self.end_headers()
        with open(file, 'rb') as f:
            f.seek(first)
            left = last - first + 1
            try:
                while left > 0 and (piece := f.read(min(left, 1 << 18))):
                    self.wfile.write(piece)
                    left -= len(piece)
            except (BrokenPipeError, ConnectionResetError):
                self.close_connection = True         # the viewer jumped elsewhere

    def log_message(self, *_):
        pass


class Server(ThreadingHTTPServer):
    daemon_threads = True

    def handle_error(self, *_):
        pass                                        # a viewer who left in the middle of a video


def show(folder='results', tell=partial(print, flush=True), open_at=''):
    folder = Path(folder).resolve()
    if not folder.is_dir():
        raise ValueError(f'no folder {folder}; make a run first')
    servers = []
    for host in addresses():
        try:
            servers.append(Server((host, PORT), partial(Handler, folder)))
        except OSError:
            raise ValueError(f'port {PORT} is taken; probably "jaywalk show" is already running, then just open its page') from None
    threads = [Thread(target=s.serve_forever, daemon=True) for s in servers]
    for t in threads:
        t.start()
    Thread(target=prepare, args=(folder,), daemon=True).start()
    tell(f'\nsee it at http://{servers[-1].server_address[0]}:{PORT}/{"#" + open_at if open_at else ""}   (Ctrl+C ends it)')
    try:
        for t in threads:
            t.join()
    except KeyboardInterrupt:
        tell('')
