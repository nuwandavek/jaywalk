"""One hidden copy of the game: a headless Chrome on the graphics card, and the line to talk to it."""
import ctypes
import glob
import json
import os
import shutil
import signal
import subprocess
import sys
import tempfile
import time
from pathlib import Path
from queue import Empty, Queue
from threading import Event, Thread
from urllib.parse import quote

import numpy as np
from websockets.sync.server import serve

from .city import ROOT
from .play import running

INSTALL = 'uvx playwright install chromium-headless-shell'


class EngineError(RuntimeError):
    pass


def chrome():
    """A Chrome that can run without a window."""
    found = os.environ.get('JAYWALK_CHROME')
    if found:
        return found
    ours = sorted(glob.glob(str(Path.home() / '.cache/ms-playwright/chromium_headless_shell-*/chrome*/chrome-headless-shell')))
    if ours:
        return ours[-1]
    for name in ('chrome-headless-shell', 'google-chrome', 'chromium'):
        if shutil.which(name):
            return shutil.which(name)
    raise EngineError(f'No Chrome found. Install one with:  {INSTALL}')


def site(city):
    """The address of this city's files; starts giving them out if nobody does yet."""
    url = f'http://127.0.0.1:{city.port}'
    state = running(url)
    if state is False:
        raise EngineError(f'{url} serves something else than this game. Stop what runs there, or run `python3 cities/{city.name}/build.py`.')
    if state is None:
        subprocess.Popen([sys.executable, '-m', 'jaywalk.play', city.name], cwd=ROOT, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, start_new_session=True)
        end = time.time() + 10
        while not running(url):
            if time.time() > end:
                raise EngineError(f'the game files did not appear on {url}')
            time.sleep(.1)
    return url


def die_with_us():
    """Linux: if this program is killed, its hidden browser goes too."""
    try:
        ctypes.CDLL(None).prctl(1, signal.SIGKILL)
    except (AttributeError, OSError):
        pass


def launch(home, size, url, words=subprocess.DEVNULL):
    """Start a hidden Chrome that draws on the graphics card. home: a folder for its profile."""
    return subprocess.Popen([
        # basic: without it Chrome waits for the desktop's password service before opening a page, sometimes forever
        chrome(), '--headless', '--no-sandbox', '--password-store=basic', '--use-angle=vulkan', '--enable-features=Vulkan', '--ignore-gpu-blocklist', '--mute-audio',
        '--disable-frame-rate-limit', '--disable-gpu-vsync', '--disable-background-timer-throttling', '--disable-renderer-backgrounding',
        '--hide-scrollbars', '--force-device-scale-factor=1', f'--window-size={size[0]},{size[1]}', f'--user-data-dir={home}',
        '--remote-debugging-port=0', url], stdout=subprocess.DEVNULL, stderr=words, start_new_session=True, preexec_fn=die_with_us)


class Engine:
    def __init__(self, city, options, size, cameras, timeout=90):
        """size: how large the game draws; cameras: a list of Camera.spec()"""
        self.cameras = {c['name']: (c['size'][1], c['size'][0], 3) for c in cameras}
        self.deep = [c['name'] for c in cameras if c['depth']]
        self.size, self.replies, self.line, self.trouble, self.file = size, Queue(), None, [], None
        connected, self.closing = Event(), False

        def talk(line):
            self.line = line
            connected.set()
            try:
                for message in line:
                    self.replies.put(message)
            except Exception:
                pass
            self.replies.put(None)
        self.server = serve(talk, '127.0.0.1', 0, max_size=None, compression=None, ping_interval=None)
        Thread(target=self.server.serve_forever, daemon=True).start()
        port = self.server.socket.getsockname()[1]
        url = site(city) + '/?bench=' + quote(json.dumps({**options, 'socket': f'ws://127.0.0.1:{port}'}))
        self.home = tempfile.mkdtemp(prefix='jaywalk-')
        self.chrome = launch(self.home, size, url)
        try:
            if not connected.wait(30):
                raise EngineError('Chrome did not open the game within 30 s')
            while 'ready' not in self._next(timeout)[0]:
                pass
        except BaseException:
            self.close()
            raise

    def _next(self, timeout):
        try:
            message = self.replies.get(timeout=timeout)
        except Empty:
            raise EngineError(f'the game did not answer within {timeout} s') from None
        if message is None:
            raise EngineError('the game stopped. ' + ' '.join(self.trouble))
        if isinstance(message, str):
            head = json.loads(message)
            if 'trouble' in head:
                self.trouble.append(head['trouble'])
                if head.get('fatal'):
                    raise EngineError(head['trouble'])
            return head, None
        n = int.from_bytes(message[:4], 'little')
        head = json.loads(message[4:4 + n])
        if 'error' in head:
            raise EngineError(head['error'])
        width, height = self.size
        if head.get('picture'):
            return head, self._pictures()
        if len(message) == 4 + n:
            return head, None
        return head, ({next(iter(self.cameras)): np.frombuffer(message, np.uint8, offset=4 + n).reshape(height, width, 4)[:, :, :3]}, {})

    def _pictures(self):
        """The page wrote it into a file of its own profile; the file is in memory, so this is only a copy.
        One camera after the other, each filled up to whole groups of four pixels; then the depths, in centimetres."""
        room = sum(-(-h * w // 4) * 12 for h, w, _ in self.cameras.values()) + sum(-(-self.cameras[n][0] * self.cameras[n][1] // 2) * 4 for n in self.deep)
        if self.file is None:
            found = [p for p in Path(self.home).glob('*/File System/**/*') if p.is_file() and p.stat().st_size == room]
            if len(found) != 1:
                raise EngineError(f'cannot find the picture ({len(found)} candidates)')
            self.file = os.open(found[0], os.O_RDONLY)
        sheet, at, out = np.empty(room, np.uint8), 0, {}
        if os.preadv(self.file, [sheet], 0) != room:
            raise EngineError('the picture is incomplete')
        for name, (h, w, _) in self.cameras.items():
            out[name] = sheet[at:at + h * w * 3].reshape(h, w, 3)
            at += -(-h * w // 4) * 12
        deep = {}
        for name in self.deep:
            h, w, _ = self.cameras[name]
            deep[name] = sheet[at:at + h * w * 2].view(np.uint16).reshape(h, w)
            at += -(-h * w // 2) * 4
        return out, deep

    def ask(self, op, image=False, timeout=60, **what):
        self.line.send(json.dumps({'op': op, 'image': image, **what}))
        while True:
            head, picture = self._next(timeout)
            if 'trouble' not in head:
                return head, picture

    def close(self):
        if self.closing:
            return
        self.closing = True
        self.chrome.terminate()
        try:
            self.chrome.wait(5)
        except subprocess.TimeoutExpired:
            self.chrome.kill()
            self.chrome.wait()
        self.server.shutdown()
        if self.file is not None:
            os.close(self.file)
        shutil.rmtree(self.home, ignore_errors=True)
