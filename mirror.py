"""Mirror bikenyc.netlify.app into ./bikenyc for local use. Safe to re-run: verified files are kept."""
import hashlib, json, re, shutil, sys, urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

BASE = 'https://bikenyc.netlify.app/'
HERE = Path(__file__).resolve().parent
OUT = HERE / 'bikenyc'
NAME = re.compile(r'^(code|files)/[A-Za-z0-9_.\-]+$')   # only flat, plain names are ever written
tally = {'kept': 0, 'reused from map-data': 0, 'downloaded': 0}


def get(rel):
    req = urllib.request.Request(BASE + rel, headers={'User-Agent': 'Mozilla/5.0'})
    for attempt in range(4):
        try:
            with urllib.request.urlopen(req, timeout=60) as r:
                return r.read()
        except Exception as e:
            if getattr(e, 'code', 0) == 404 or attempt == 3:
                raise


def fetch(rel, sha=None):
    assert NAME.match(rel), rel
    ok = lambda b: sha is None or hashlib.sha256(b).hexdigest().startswith(sha)
    dest, local = OUT / rel, HERE / 'map-data' / Path(rel).name
    if dest.exists() and ok(dest.read_bytes()):
        tally['kept'] += 1
        return
    if sha and local.exists() and ok(local.read_bytes()):
        shutil.copyfile(local, dest)
        tally['reused from map-data'] += 1
        return
    data = get(rel)
    if not ok(data):
        raise ValueError(f'hash mismatch: {rel}')
    dest.write_bytes(data)
    tally['downloaded'] += 1


def attempt(job):
    try:
        fetch(*job)
    except Exception as e:
        return f'{job[0]}: {e}'


for d in ('code', 'files'):
    (OUT / d).mkdir(parents=True, exist_ok=True)
page = get('').decode()
(OUT / 'index.html').write_text(page)
mark = 'globalThis.__fwFiles = '
manifest, _ = json.JSONDecoder().raw_decode(page[page.index(mark) + len(mark):])

jobs = {v[0][2:]: v[1] for v in manifest.values()}
for rel in re.findall(r'\./(files/[\w.\-]+\.\w+)', page):
    jobs.setdefault(rel, None)
bad = []
with ThreadPoolExecutor(8) as pool:
    bad += filter(None, pool.map(attempt, jobs.items()))
    seen, todo = set(), set(re.findall(r'\./(code/[\w.\-]+\.js)', page))
    while todo:
        bad += filter(None, pool.map(attempt, [(r, None) for r in todo]))
        seen |= todo
        found = set()
        for rel in todo:
            p = OUT / rel
            if p.exists():
                found |= {'code/' + n for n in re.findall(r'["\'`/]([\w\-]+-[\w\-]{8}\.js)["\'`]', p.read_text())}
        todo = found - seen
print(tally, f'{len(jobs)} assets, {len(seen)} scripts')
print('\n'.join(['FAILED:'] + bad) if bad else 'all files present, asset hashes verified')
sys.exit(bool(bad))
