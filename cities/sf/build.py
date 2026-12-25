"""Put our driving sim into the local copy of ridearoundsf.com: original/ -> game/. Run it again after every change:
    python3 cities/sf/build.py
The city's own code stays as it is, but for one line about shadows and a few about its own cars, above all on the Golden Gate Bridge. Added are the shared scripts, city.js, and one small module that lets its lamps show our lights."""
import os
import re
import shutil
from pathlib import Path

HERE = Path(__file__).resolve().parent
SHARED, SITE, KEEP = HERE.parent.parent / 'shared', HERE / 'game', HERE / 'original'
SCRIPTS = *(SHARED / f'{n}.js' for n in ('physics', 'car', 'brain', 'crowd', 'bench', 'plots', 'picker', 'garage', 'squeeze', 'play')), HERE / 'city.js'
FILES = *(SHARED / n for n in ('play.css', 'figtree-500.woff2', 'figtree-700.woff2')), HERE / 'map.json', *(SHARED / 'cars' / n for n in ('cars.bin', 'sheet_a.webp', 'sheet_b.webp', 'sports.bin'))
LIGHTS = """/* The colours of the traffic lights: from shared/brain.js when that runs the city, otherwise the game's own. */
import * as own from './signals-own.js';
export const { AMBER, GREEN, HOLD, RED, YELLOW, phase } = own;
const colours = { go: GREEN, hurry: YELLOW, amber: YELLOW, stop: RED }, ours = graph => (globalThis.CABBENCH ?? globalThis.CABPLAY)?.timetable(graph);
export const turn = (node, edge, graph) => ours(graph)?.turn(node, edge) ?? own.turn(node, edge, graph);
export const across = (node, edge, graph) => ours(graph)?.across(node, edge) ?? own.across(node, edge, graph);
export const light = (node, edge, time, graph) => ours(graph) ? colours[ours(graph).cars(node, edge)] : own.light(node, edge, time, graph);
export const walk = (node, edge, time, graph) => ours(graph) ? colours[ours(graph).walk(node, edge)] : own.walk(node, edge, time, graph);
"""


def once(text, old, new):
    assert text.count(old) == 1, f'{text.count(old)} times: {old[:80]}'
    return text.replace(old, new)


def main():
    for file in KEEP.rglob('*'):                                    # the same files under a second name: no extra room
        to = SITE / file.relative_to(KEEP)
        if file.is_file() and file.name != 'index.html' and not file.name.startswith('signals-') and not to.exists():
            to.parent.mkdir(parents=True, exist_ok=True)
            os.link(file, to)
    page = (KEEP / 'index.html').read_text()
    base = re.search(r'<base href="[^"]*">', page)[0]
    page = once(page, base, '<base href="/">\n<link rel="stylesheet" href="cab/play.css">\n' + ''.join(f'<script src="cab/{s.name}"></script>\n' for s in SCRIPTS))
    counter = re.search(r"<script>\n// counts visits.*?\}\)\(\);\n", page, re.S)[0]
    page = once(page, counter, '<script>\n')                        # no visitor counting in a local copy
    (SITE / 'index.html').write_text(page)
    signals, = (KEEP / 'assets').glob('signals-*.js')
    (SITE / 'assets/signals-own.js').write_text(signals.read_text())
    (SITE / 'assets' / signals.name).write_text(LIGHTS)
    light, = (KEEP / 'assets').glob('light-*.js')                    # shadows on a bridge: the camera's height counts from the deck, not from the water
    to = SITE / 'assets' / light.name
    to.unlink(missing_ok=True)                                      # it was the same file under a second name
    to.write_text(once(light.read_text(), 't.world.height(a.position.x,a.position.z)-12', 't.world.ground(a.position.x,a.position.z,a.position.y).y-12'))
    freeway, = (f for f in (KEEP / 'assets').glob('freeway-*.js') if 'near.length' in f.read_text())   # its stream of cars crosses the Golden Gate too: there only beyond our own traffic (200 m)
    t = freeway.read_text()
    t = once(t, '(Math.hypot(A,j)-25)/30)),k<=0)continue;', '(Math.hypot(A,j)-25)/30)),A*A+j*j<4e4&&y>-3850&&y<-3390&&x>-6960&&x<-4180&&(k=0),k<=0)continue;')
    t = once(once(t, '(lt-Z.rank[l])*30)', '(lt-Z.rank[l])*3e4)'), 'this.share.sub(q.z).mul(30)', 'this.share.sub(q.z).mul(3e4)')      # by the hour there are more or fewer: a car is there or not, never half
    t = once(t, 'night=u(0);', 'night=u(0);mx=u(1e6);mz=u(1e6);')          # the graphics card draws their lamps: it has to know where we are
    t = once(t, 'if(!Z||!$)return;', 'if(!Z||!$)return;Q&&(Q.mx.value=ct.ride.x,Q.mz.value=ct.ride.z);')
    t = once(t, 'return{p:R(s.xyz,c.xyz,r.sub(i)).toVar(),', 'let at=R(s.xyz,c.xyz,r.sub(i)).toVar(),ours=at.x.greaterThan(-3850).and(at.x.lessThan(-3390)).and(at.z.greaterThan(-6960)).and(at.z.lessThan(-4180));return{p:at,')
    t = once(t, '.mul(N(this.share.sub(q.z).mul(3e4),0,1)).toVar()}', '.mul(N(this.share.sub(q.z).mul(3e4),0,1)).mul(le(ours,N(ae(de(at.x.sub(this.mx),at.z.sub(this.mz))).sub(200).mul(1e3),0,1),F(1))).toVar()}')
    to = SITE / 'assets' / freeway.name
    to.unlink(missing_ok=True)
    to.write_text(t)
    fleet, = (KEEP / 'assets').glob('cars-*.js')                     # a car becomes a simpler one further away: at once, not as a chequered mix of both for as long as it drives there
    to = SITE / 'assets' / fleet.name
    to.unlink(missing_ok=True)
    to.write_text(once(fleet.read_text(), '?.012:.09', '?.012:.012'))
    (SITE / 'cab').mkdir(exist_ok=True)
    kinds, = (KEEP / 'assets').glob('kinds-*.js')                    # the sizes of its cars
    (SITE / 'cab/kinds.js').write_text(f"export * from '../assets/{kinds.name}';\n")
    for s in (*SCRIPTS, *FILES):
        shutil.copy2(s, SITE / 'cab' / s.name)
    print(f'{sum(1 for f in SITE.rglob("*") if f.is_file())} files in {SITE.relative_to(HERE.parent.parent)}')


main()
