"""Copy ridearoundsf.com into ./original for local use. Safe to run again: files that are there are kept."""
import json
import re
import sys
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

SITE = 'https://ridearoundsf.com/'
OUT = Path(__file__).resolve().parent / 'original'
PLAIN = re.compile(r'^[A-Za-z0-9_-][A-Za-z0-9_.-]*(/[A-Za-z0-9_-][A-Za-z0-9_.-]*)*\.[a-z0-9]+$')      # only plain names inside this folder are ever written
NAME = re.compile(r'''["'`(]((?:\.{0,2}/)?(?:[A-Za-z0-9_-]+/)*[A-Za-z0-9_.-]+\.(?:bin|json|js|css|webp|png|jpg|svg|woff2|mp3|ogg|opus|m4a|webm|wasm|ktx2|glb))["'`)?]''')

FOLDER = re.compile(r'''["'`]([a-z]+(?:/[a-z]+)?)/["'`]''')

SPELT = '''fuel/grit.webp fuel/sheet.webp ground/n8.webp people/mask.webp rider/jeans_orm.webp tags/murals.webp tags/paint.webp tags/tone.webp'''.split()      # names the code puts together itself


def get(url):
    request = urllib.request.Request(url, headers={'User-Agent': 'Mozilla/5.0', 'Accept-Encoding': 'identity'})
    for attempt in range(4):
        try:
            with urllib.request.urlopen(request, timeout=60) as r:
                return r.read()
        except urllib.error.HTTPError as e:
            if e.code == 404:
                return None
            if attempt == 3:
                raise
        except OSError:
            if attempt == 3:
                raise


def main(more):
    OUT.mkdir(exist_ok=True)
    first = OUT / 'index.html'
    if not first.exists():
        first.write_bytes(get(SITE))
    page = first.read_text()
    base = SITE + re.search(r'<base href="/(r/[0-9a-f]+/)">', page)[1]

    def fetch(name):
        file = OUT / name
        if not PLAIN.match(name):
            return name, False
        if not file.exists():
            data = get(base + name)
            if data is None:
                return name, False
            file.parent.mkdir(parents=True, exist_ok=True)
            file.write_bytes(data)
        return name, True

    tried, missing, found = set(), [], 0
    todo = {n.removeprefix('./') for n in NAME.findall(page)} | {'world/index.json', 'world/graph.bin', 'world/far.bin', *SPELT, *more}
    with ThreadPoolExecutor(8) as pool:
        while todo:
            tried |= todo
            for name, there in pool.map(fetch, sorted(todo)):
                found += there
                if not there:
                    missing.append(name)
            todo = set()
            for file in [*OUT.glob('assets/*.js'), *OUT.glob('assets/*.css'), *OUT.glob('*/*.json')]:
                text = file.read_text(errors='replace')
                folders = {file.parent.name, *FOLDER.findall(text)}                     # new URL(`cars/`, ...) + `cars.bin`
                for n in NAME.findall(text):
                    n = n.lstrip('./')
                    todo |= {n, *(f'{f}/{n}' for f in folders)} if '/' not in n else {n}
            todo |= {f'world/tiles/{i}_{j}.bin' for i, j in json.loads((OUT / 'world/index.json').read_text())['tiles']}
            have = {f.name for f in OUT.rglob('*')}
            lost = {n for n in tried | todo if '/' not in n and n not in have}
            todo |= {f'{d.name}/{n}' for n in lost for d in OUT.iterdir() if d.is_dir()}           # said without its folder: look in all
            todo -= tried
    size = sum(f.stat().st_size for f in OUT.rglob('*') if f.is_file())
    print(f'{found} files, {size / 1e6:.0f} MB; {len(missing)} names that are not files')
    return missing


if __name__ == '__main__':
    main(sys.argv[1:])
