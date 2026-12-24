"""uv run jaywalk doctor: is everything here that jaywalk needs? Each problem comes with its fix."""
import json
import os
import platform
import shutil
import subprocess
import sys
import tempfile
import time
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path
from queue import Empty, Queue
from threading import Thread

from .city import cities, city
from .engine import INSTALL, EngineError, chrome, launch
from .play import running

FFMPEG = 'sudo apt install ffmpeg' if shutil.which('apt') else 'install ffmpeg with your package manager'
SLOW = 'swiftshader', 'llvmpipe', 'lavapipe'      # graphics worked out on the processor
PAGE = b"""<!doctype html><script type=module>
let found = {};
try {
  const a = await navigator.gpu?.requestAdapter({ powerPreference: 'high-performance' });
  if (a) found = { vendor: a.info.vendor, architecture: a.info.architecture, description: a.info.description };
} catch (e) { found = { trouble: String(e) }; }
await fetch('/', { method: 'POST', body: JSON.stringify(found) });
</script>"""


def install_chrome():
    """Ask, then fetch the hidden browser. True if it is there now."""
    if not (sys.stdin.isatty() and sys.stdout.isatty()):
        return False
    try:
        answer = input('The hidden browser that draws the simulation is missing. Download it now? [Y/n] ')
    except EOFError:
        return False
    if answer.strip().lower() not in ('', 'y', 'yes'):
        return False
    uv = os.environ.get('UV') or shutil.which('uv')
    if not uv or subprocess.run([uv, 'tool', 'run', 'playwright', 'install', 'chromium-headless-shell']).returncode:
        return False
    try:
        chrome()
    except EngineError:
        return False
    return True


def ready(video=True):
    """Before a run: stop now, with the fix, rather than in every drive."""
    try:
        chrome()
    except EngineError as e:
        if not install_chrome():
            raise ValueError(e) from None
    if video and not shutil.which('ffmpeg'):
        raise ValueError(f'ffmpeg is missing, it writes the videos. {FFMPEG}, or use --no-video')


def graphics():
    """What the hidden browser draws on: (what it says, its last words)"""
    said = Queue()

    class Ask(BaseHTTPRequestHandler):
        def do_GET(self):
            self.send_response(200)
            self.send_header('Content-Type', 'text/html')
            self.end_headers()
            self.wfile.write(PAGE)

        def do_POST(self):
            said.put(json.loads(self.rfile.read(int(self.headers['Content-Length']))))
            self.send_response(204)
            self.end_headers()

        def log_message(self, *_):
            pass
    server = HTTPServer(('127.0.0.1', 0), Ask)
    Thread(target=server.serve_forever, daemon=True).start()
    with tempfile.TemporaryDirectory(prefix='jaywalk-', ignore_cleanup_errors=True) as home, tempfile.TemporaryFile() as words:
        browser = launch(home, (320, 240), f'http://127.0.0.1:{server.server_port}/', words)
        found, end = None, time.time() + 30
        while found is None and time.time() < end:
            try:
                found = said.get(timeout=.5)
            except Empty:
                if browser.poll() is not None:
                    break
        browser.kill()
        browser.wait()
        server.shutdown()
        server.server_close()
        words.seek(0)
        return found, words.read().decode(errors='replace').strip()[-600:]


def drive():
    """One second of a real scene, with a picture."""
    from .scene import load, scenes
    from .world import World
    began = time.time()
    with World(load(scenes(cities()[-1])[0]), size=(320, 200)) as world:
        for _ in range(20):
            state = world.tick()
        if state.image is None or state.image.std() < 5:
            raise EngineError('the picture is empty')
    return time.time() - began


def doctor():
    """Look at everything, print it. True if jaywalk can run."""
    bad = []

    def tell(good, what, detail, fix=None):
        print(f"  {'ok  ' if good else 'note' if good is None else 'FAIL'}  {what:<11} {detail}", flush=True)
        if fix:
            print(f'                    {fix}', flush=True)
        if good is False:
            bad.append(what)

    tell(True if sys.platform == 'linux' else None, 'computer', f'{platform.system()}, {platform.machine()}', None if sys.platform == 'linux' else 'simulating is only made for Linux; playing in the browser works anywhere')

    for c in map(city, cities()):
        there = (c.site / 'index.html').is_file()
        tell(there, c.name, c.title if there else 'its game files are missing', None if there else f'python3 cities/{c.name}/build.py')
        if there and running(f'http://127.0.0.1:{c.port}') is False:
            tell(False, 'port', f'{c.port} is used by another program; {c.title} needs it', 'stop that program')

    missing = [p for p in ('ffmpeg', 'ffprobe') if not shutil.which(p)]
    tell(not missing, 'videos', ' and '.join(missing) + ' missing' if missing else 'ffmpeg', FFMPEG if missing else None)

    try:
        path = chrome()
    except EngineError:
        path = chrome() if install_chrome() else None
    tell(bool(path), 'browser', path or 'the hidden Chrome is missing', None if path else INSTALL)
    if path:
        try:
            found, words = graphics()
        except OSError as e:
            found, words = None, str(e)
        name = ' '.join(dict.fromkeys(v for v in (found or {}).values() if v))
        if found is None:
            tell(False, 'graphics', 'the hidden Chrome does not start', words or 'it gave no reason')
            if 'shared libraries' in words:
                print('                    uvx playwright install-deps chromium-headless-shell', flush=True)
        elif 'trouble' in found or not found:
            tell(False, 'graphics', found.get('trouble') or 'no graphics card that Vulkan can use', 'install the driver of your graphics card, with Vulkan')
        elif any(s in name.lower() for s in SLOW):
            tell(None, 'graphics', f'{name}: drawn on the processor, very slow', 'install the driver of your graphics card, with Vulkan')
        else:
            tell(True, 'graphics', name)
    if not bad:
        try:
            tell(True, 'test drive', f'{drive():.0f} s, picture and all')
        except Exception as e:
            tell(False, 'test drive', f'{type(e).__name__}: {e}')
    print('\nReady. Try:  uv run jaywalk sim sf/lombard --show' if not bad else f"\nNot ready: {', '.join(bad)}")
    return not bad
