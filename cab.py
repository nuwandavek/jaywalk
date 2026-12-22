"""Turn the local Bike NYC copy into a driving game: vehicles, cameras, minimap and settings.

Always patches from the untouched originals in ./original, so edit the numbers below and re-run.
Vehicles, cameras, render distances and the settings panel live in ./addon/cab.js.
Add ?bike to the address to ride the original bike.
"""
import shutil
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
SITE, KEEP = HERE / 'bikenyc', HERE / 'original'
MAIN = 'code/main-CGLIIyFK.js'

# --- the numbers worth playing with (metres, seconds) ---
DRIVE = dict(standing=0, governor=.6, push=.12, ease=.12,
             hub=.12, air=.0011, brake=8, lever=.09, back=4.5, backAfter=.2, hill=.4)   # speed and power per vehicle: addon/cab.js
STEER = dict(over=2.6, back=5, weight=0, counter=0, lean=9)
BODY = dict(climb=.3, pivot=0)


def js(d):
    return '{' + ','.join(f'{k}:{v}' for k, v in d.items()) + '}'


def patch(text, edits):
    for old, new in edits:
        n = text.count(old)
        if n != 1:
            sys.exit(f'expected one match, found {n}: {old[:90]}')
        text = text.replace(old, new)
    return text


edits = [
    # physics
    ('hill:1.3},IJ=', f'hill:1.3}},CAB&&Object.assign(FJ,{js(DRIVE)}),IJ='),
    ('counter:.085},LJ=', f'counter:.085}},CAB&&Object.assign(IJ,{js(STEER)}),LJ='),
    ('pivot:1.25},RJ=', f'pivot:1.25}},CAB&&Object.assign(LJ,{js(BODY)}),RJ='),
    ('XJ=Ox[2],ZJ=-Dx[2],', 'XJ=CAB?CABX.spec().rear:Ox[2],ZJ=CAB?CABX.spec().front:-Dx[2],'),
    ('IJ.spin*Kl(0,1.6,a)),f=', 'CAB?a/CABX.radius:IJ.spin*Kl(0,1.6,a)),f='),
    ('(f+=.075*Kl(1.5,4,a)', '(f+=(CAB?0:.075)*Kl(1.5,4,a)'),
    ('IJ.most)*i.upright:', 'IJ.most)*(CAB?-.1:i.upright):'),
    ('*this.effort*.03*(1-Kl(.6,4,a))', '*this.effort*(CAB?0:.03)*(1-Kl(.6,4,a))'),
    ('(1-.2*(1-Kl(5,10,s))', '(1-(CAB?0:.2)*(1-Kl(5,10,s))'),
    ('(this.hauling=.75,this.stuck=0)', '(this.hauling=CAB?0:.75,this.stuck=0)'),
    ('if(!l&&!u&&!p&&!m)break;', 'if(CAB){let q=this.pushed(n.x,n.z);l+=q.dx,p+=q.dx,u+=q.dz,m+=q.dz}if(!l&&!u&&!p&&!m)break;'),
    ('step(e,t,n){if(this.walkOut(e,t,n))return;', 'step(e,t,n){if(CAB){this.forget();return}if(this.walkOut(e,t,n))return;'),
    ('met:e=>EX.met(e)', 'met:e=>CAB?!1:EX.met(e)'),
    ('gX=-.13,', 'gX=CAB?0:-.13,'),
    ('xX=.9,SX=3.6,', 'xX=.9,SX=CAB?0:3.6,'),
    ('DX.halfLength=.9,DX.halfWidth=.32,DX.height=1.8;', 'DX.halfLength=.9,DX.halfWidth=.32,DX.height=1.8,CAB&&CABSET(CABX.spec());'),
    # controls: space is a handbrake, no bike tricks
    ('lY.free=RY.free||i(NY.free))}', 'lY.free=RY.free||i(NY.free),CAB&&(lY.hop&&(lY.brake=1,lY.go=0),lY.stand=lY.hop,lY.hop=lY.skid=lY.lift=lY.free=!1))}'),
    # start in a traffic lane; no docks, no walking, no shops
    ('n=au(CX.world,e,CX.sky.sunDir,t)??', 'n=(CAB?null:au(CX.world,e,CX.sky.sunDir,t))??'),
    ('t?(Q.waits=QX=!1,eZ=!0,tX(n)):nX(n)', 't&&!CAB?(Q.waits=QX=!1,eZ=!0,tX(n)):nX(n)'),
    ('function Rle(){', 'function Rle(){if(CAB){KX=qX=null;return}'),
    # draw the cab, not the bike and rider
    ('gw[t]=Array.from({length:i},(e,t)=>i-1-t)}},', 'gw[t]=Array.from({length:i},(e,t)=>i-1-t)}if(CAB){let t=null,n=new we,i=new z(1,1,1),a=0;CABX.boxy=e=>{if(!t)return;t.count=+!!e;if(e)t.set(0,n.compose(Q.at,Q.turn,i),a,Q.wheelFront*Ex%1e3,Gte(CX.rider.braking>.1,0,!1,Q.steer,.12));t.commit()};CABX.rolls=Ex;CABX.start(e,n=>{a=Xte(n,.5);t=e.props.moving(`moving.mine`,lw(n,r.get(n),o),1)})}},'),
    ('n=Q.leftOn;for(let e of AS)RS[e].count=+!!t;', 'n=Q.leftOn;if(CAB){CABX.frame(Q,t);t=!1}for(let e of AS)RS[e].count=+!!t;'),
    ('a=this.shown??(', 'a=CAB?`none`:this.shown??('),
    # cameras
    ('OW={x:.05,y:1.475,z:.295}', 'OW=CAB?CABX.spec().eye:{x:.05,y:1.475,z:.295}'),
    ('this.tip=r-Math.max(0,(AW-this.fov)/2)*RW*.95}', 'this.tip=r-Math.max(0,(AW-this.fov)/2)*RW*.95,CAB&&(this.fov=70,this.tip=-.05)}'),
    ('cW=3,lW=50,uW=56,', 'cW=CAB?CABX.spec().back:3,lW=50,uW=CAB?62:56,'),
    ('l=.41999999999999993+3.5*', 'l=(CAB?CABX.up:.42)+3.5*'),
    ('function GU(e,t,n){let r=', 'function GU(e,t,n){if(CAB)return 0;let r='),      # no hand-held camera sway
    # the distant city: when left out at startup, start it the first time the big map opens
    ('async function _e(){p&&P.stand(he,!1),await ge(',
     'if(CAB&&!r.shot&&!c.some(e=>e.system.name===`far`)){let t=!1;x.on(`map.fly`,({phase:e})=>{if(t||e===`street`||!pe)return;t=!0;let n=L9["../far/system.ts"].system,i=c.findLastIndex(e=>/^(spans|water)/.test(e.system.name))+1;c.splice(i,0,{system:n,opening:!0,shown:!1}),te.set(n,{start:`far.start`,step:`far.step`,frame:`far.frame`}),ge([n])})}async function _e(){p&&P.stand(he,!1),await ge('),
    # sound
    ('let m=o&&t.pedalling&&this.turning>.6;', 'if(CAB){let e=Math.min(1,s/4),n=5.5,r=.72+.5*(s%n/n)*Math.min(1,s/n)+.05*Math.min(4,s/n);this.loop(`car.idle`,o?-36-12*e:-99,1+.12*e),this.loop(`car.drive`,o&&s>.4?(t.pedalling?-28:-35)+4*Math.min(1,s/8):-99,r)}let m=!CAB&&o&&t.pedalling&&this.turning>.6;'),
    ('let h=o&&!m&&s>.35?', 'let h=!CAB&&o&&!m&&s>.35?'),
    ('let v=l&&s>.6?t.braking:0;', 'let v=!CAB&&l&&s>.6?t.braking:0;'),
    ('bell(){this.bike.once(', 'bell(){CAB?this.bike.once(`horn.0`,-17):this.bike.once('),
    # words
    ('u5={pedal:`Pedal`', 'u5={pedal:CAB?`Drive`:`Pedal`'),
    ('[`pedal`,`Pedal`]', '[`pedal`,CAB?`Drive`:`Pedal`]'),
    ('brake:`Brake`,stand:', 'brake:CAB?`Brake, then reverse`:`Brake`,stand:'),
    ('bell:`Bell`,', 'bell:CAB?`Horn`:`Bell`,'),
    ('hop:`Hop`,skid:', 'hop:CAB?`Handbrake`:`Hop`,skid:'),
    ('hint(e){let{rider:t}', 'hint(e){if(CAB)return;let{rider:t}'),
    ('hide:`Hide all this`},', 'hide:`Hide all this`},CAB&&[`stand`,`skid`,`wheelie`,`stoppie`,`hands`,`use`,`photo`].forEach(e=>delete u5[e]),'),
    ('!(t&&A.view===`bars`)', '!(t&&!CAB&&A.view===`bars`)'),
    # the loading picture plays, but nothing waits for it
    ('n=0,r=!1,i=!t,a=!1,o=()=>{t?.end()', 'n=0,r=!1,i=!t||CABX.plain,a=!1,o=()=>{t?.end()'),
    ('Promise.race([globalThis.__cover?.letters,', 'Promise.race([CABX.plain?0:globalThis.__cover?.letters,'),
    ('t(e.ui,()=>{i.style.visibility=``})', 't(e.ui,()=>{i.style.visibility=``,CAB&&x(n)})'),
    # the pause menu becomes the settings screen
    ('function _(e,t){o=e,s=t,i.classList.toggle(`in`,t);', 'function _(e,t){if(CAB){o=`Settings`,s=t,i.classList.toggle(`in`,t),r.replaceChildren(...CABX.menu(i,p(),m())),r.scrollTop=0;return}o=e,s=t,i.classList.toggle(`in`,t);'),
    ('{found:i,of:a}=h7();n.replaceChildren(', '{found:i,of:a}=h7();if(CAB){n.replaceChildren(r(`Resume`,T.hide),r(`City map`,()=>{T.hide(),e.bus.send(`map.open`,void 0)}),r(`Credits`,()=>{v()}),W8(`footer`,``,`\\u00a9 OpenStreetMap contributors`));return}n.replaceChildren('),
    ('i.setAttribute(`aria-label`,`Paused`)', 'i.setAttribute(`aria-label`,CAB?`Settings`:`Paused`)'),
    ('menu:`Pause`,', 'menu:CAB?`Settings`:`Pause`,'),
    ('e(`Pause`,p9,', 'e(CAB?`Settings`:`Pause`,p9,'),
    ('G8(``,()=>y.show(),`Pause`)', 'G8(``,()=>y.show(),CAB?`Settings`:`Pause`)'),
    ('else if(e.code===`KeyP`)v.open()', 'else if(e.code===`KeyP`&&!CAB)v.open()'),
    # plain http over the network has no crypto.subtle: skip the download check there
    ('return n&&(await sp(o)!==n&&', 'return n&&(globalThis.crypto?.subtle&&await sp(o)!==n&&'),
    ('s&&await sp(s)===i?s:null', 's&&globalThis.crypto?.subtle&&await sp(s)===i?s:null'),
    # a larger minimap needs a larger drawing behind it
    ('X5=330,Z5=130,Q5=.42,', 'Q5=CABX.px,X5=260/Q5,Z5=55/Q5,'),
    ('`277.2px`', '`520px`'),
    ('update(){let{at:t,yaw:a}=e.rider;if(!(Math.max(', 'update(){CABX.px!==Q5&&(Q5=CABX.px,X5=260/Q5,Z5=55/Q5,m=NaN);let{at:t,yaw:a}=e.rider;if(!(Math.max('),
    ('c.lineWidth=Math.max(n,e.width*.85)', 'c.lineWidth=Math.max(n*Math.max(1,.3/Q5),e.width*.85)'),
    ('c.arc(n.x,n.z,r,0,7)', 'c.arc(n.x,n.z,r*Math.max(1,.17/Q5),0,7)'),
    # hand the add-on what it needs from the game
    ('function Rle(){', 'globalThis.CABLIB=()=>({Group:m,Mesh:Ee,Geometry:te,Attribute:B,Physical:ss,Color:pe,uniform:X,attribute:Xo,vec3:J,float:H,cars:e=>e.files.bytes(nw).then(LC),look:e=>Xte(e,.5)}),'
     'globalThis.CABSET=e=>{CABX.up=e.up,CABX.radius=e.turn,cW=e.back,XJ=e.rear,ZJ=e.front,QJ=XJ+ZJ,FJ&&Object.assign(FJ,e.drive),IJ&&Object.assign(IJ,e.steer),LJ&&Object.assign(LJ,e.body),OW&&Object.assign(OW,e.eye),[DX.halfLength,DX.halfWidth,DX.height]=e.half};function Rle(){'),
    # render distance, memory and start-up
    ('C=Qy(r.tier??(', 'C=CABX.quality(Qy((CAB&&r.tier!==`phone`?CABX.tier():r.tier)??('),
    ('r.get(`hand`)===`1`?r.get:void 0,g);C.tier', 'r.get(`hand`)===`1`?r.get:void 0,g));C.tier'),
    ('room=Dm();', 'room=CABX.room(Dm());'),
    ('function goe(){let e=Zt(6,2,1),', 'function goe(){let e=CABX.workers(Zt(6,2,1)),'),
    ('?kae():null,r=n?{', '?kae():null,r;if(CAB&&!t.shot)[n,r]=CABX.options(t);else r=n?{'),
    ('t.get(e)}:t,i=ep(),a=Oae(', 't.get(e)}:t;let i=ep(),a=Oae('),
    ('return{define(e,t){w.add(e);let n=Jt()', 'return{define(e,t){t=CABX.reach(e,t);w.add(e);let n=Jt()'),
    # sound, dialogue and the other menu's switches
    ('r=()=>{eue(e).catch(', 'r=()=>{if(CAB&&!CABX.s.sound)return;eue(e).catch('),
    ('n.on(`mute`,e=>{j0=e}),', 'n.on(`mute`,e=>{j0=e}),CAB&&(j0=!CABX.s.sound),'),
    ('say(s,c,l,u){', 'say(s,c,l,u){if(CAB&&!CABX.s.voices)return!1;'),
    ('u=Y8(`silent`,!1);', 'u=CAB?!CABX.s.sound:Y8(`silent`,!1);'),
    ('...e.quality.tier===`phone`?[]:[p],d(', '...CAB||e.quality.tier===`phone`?[]:[p],d('),
    ('(e.view=e.view===`bars`?`chase`:`bars`,CX.bus.send(`view`,e.view))', '(CAB?CABX.nextView():(e.view=e.view===`bars`?`chase`:`bars`,CX.bus.send(`view`,e.view)))'),
]
main = (KEEP / 'main.js')
page = (KEEP / 'index.html')
if not main.exists():
    KEEP.mkdir(exist_ok=True)
    main.write_bytes((SITE / MAIN).read_bytes())
    page.write_bytes((SITE / 'index.html').read_bytes())

text = main.read_text()
start = text.count('view:`bars`')
if start != 1:
    sys.exit(f'start view: {start} matches')
edits.append(('view:`bars`', 'view:CAB?CABX.view:`bars`'))
(SITE / MAIN).write_text(patch(text, edits))

HUD = """
<link rel="stylesheet" href="cab/cab.css">
<script src="cab/cab.js"></script>
<script src="cab/cars.js"></script>
</head>"""
(SITE / 'cab').mkdir(exist_ok=True)
for name in ('cab.js', 'cars.js', 'cab.css', 'concept.bin'):
    shutil.copy2(HERE / 'addon' / name, SITE / 'cab' / name)
html = page.read_text()
i = html.index('</head>')
html = html[:i] + HUD.strip('\n') + html[i + 7:]
html = html.replace('<title>Ride a bike through New York</title>', '<title>Drive through New York</title>')
(SITE / 'index.html').write_text(html)
print(f'patched: {len(edits)} edits')
