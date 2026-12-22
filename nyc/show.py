"""uv run nyc show     a page with all runs in results/: videos, with speed, pedals and steering beside them"""
import json
from functools import partial
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Thread
from urllib.parse import unquote

from .live import addresses

PAGE = Path(__file__).with_name('show.html')
PORT = 8772
TYPES = {'.mp4': 'video/mp4', '.jsonl': 'text/plain; charset=utf-8', '.csv': 'text/csv; charset=utf-8'}


def runs(folder):
    """The newest first."""
    out = []
    for f in folder.glob('*/results.json'):
        try:
            run = json.loads(f.read_text())
        except (OSError, ValueError):
            continue
        for r in run.get('results', []):
            r['video'] = (f.parent / f"{r['scene']}-{r['seed']}.mp4").is_file()
        out.append({'name': f.parent.name, 'when': f.stat().st_mtime, **run})
    return sorted(out, key=lambda r: -r['when'])


class Handler(BaseHTTPRequestHandler):
    protocol_version = 'HTTP/1.1'

    def __init__(self, folder, *rest):
        self.folder = folder
        super().__init__(*rest)

    def do_GET(self):
        path = unquote(self.path.split('?')[0])
        if path == '/':
            return self.send(PAGE.read_bytes(), 'text/html; charset=utf-8')
        if path == '/runs':
            return self.send(json.dumps(runs(self.folder)).encode(), 'application/json')
        file = (self.folder / path.removeprefix('/files/')).resolve()
        if path.startswith('/files/') and file.is_relative_to(self.folder) and file.suffix in TYPES and file.is_file():
            return self.file(file)
        self.send(b'not here', 'text/plain', 404)

    def send(self, body, kind, code=200):
        self.send_response(code)
        self.send_header('Content-Type', kind)
        self.send_header('Content-Length', str(len(body)))
        self.send_header('Cache-Control', 'no-cache')
        self.end_headers()
        self.wfile.write(body)

    def file(self, file):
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
        self.send_response(206 if part else 200)
        self.send_header('Content-Type', TYPES[file.suffix])
        self.send_header('Accept-Ranges', 'bytes')
        if part:
            self.send_header('Content-Range', f'bytes {first}-{last}/{size}')
        self.send_header('Content-Length', str(last - first + 1))
        self.end_headers()
        with open(file, 'rb') as f:
            f.seek(first)
            left = last - first + 1
            try:
                while left > 0 and (piece := f.read(min(left, 1 << 20))):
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
            raise ValueError(f'port {PORT} is taken; probably "nyc show" is already running, then just open its page') from None
    threads = [Thread(target=s.serve_forever, daemon=True) for s in servers]
    for t in threads:
        t.start()
    tell(f'\nsee it at http://{servers[-1].server_address[0]}:{PORT}/{"#" + open_at if open_at else ""}   (Ctrl+C ends it)')
    try:
        for t in threads:
            t.join()
    except KeyboardInterrupt:
        tell('')
