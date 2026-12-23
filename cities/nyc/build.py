"""Turn the local Bike NYC copy into a driving game: vehicles, cameras, minimap and settings.

Always patches from the untouched originals in ./original. All physics lives in ./shared/physics.js.
Vehicles, cameras, render distances and the settings panel live in ./addon/cab.js.
Add ?bike to the address to ride the original bike.
"""
import re
import gzip
import shutil
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
SHARED = HERE.parent.parent / 'shared'
SITE, KEEP = HERE / 'game', HERE / 'original'
MAIN = 'code/main-CGLIIyFK.js'
CROWD = 'code/places-Daiy7iih.js'

CLIMB = .3      # metres of step a wheel can climb; all other physics: shared/physics.js


def gzip_or_plain(data):
    return gzip.decompress(data) if data[:2] == b'\x1f\x8b' else data


def patch(text, edits):
    for old, new in edits:
        n = text.count(old)
        if n != 1:
            sys.exit(f'expected one match, found {n}: {old[:90]}')
        text = text.replace(old, new)
    return text


edits = [
    # physics: our car, and everything it hits, is handed to shared/physics.js
    ('pivot:1.25},RJ=', f'pivot:1.25}},CAB&&(LJ.climb={CLIMB}),RJ='),
    ('XJ=Ox[2],ZJ=-Dx[2],', 'XJ=CAB?CABX.spec().rear:Ox[2],ZJ=CAB?CABX.spec().front:-Dx[2],'),
    ('step(e,t,n){let{moves:r,at:i}=this,a=this.speed;', 'step(e,t,n){if(CAB){this.ground=VJ(this.rear.under.surface);return CABPHYS.drive(this,e,t)}let{moves:r,at:i}=this,a=this.speed;'),
    ('EX=jU(CX,$),$.bumped=', 'EX=jU(CX,$),CAB&&(CABPHYS.start(CX,t,new z),CABPHYS.car=$),$.bumped='),
    ('$.away?EX.up:$.rise,-Math.cos($.yaw)*$.speed),t.crank', '$.away?EX.up:$.rise,-Math.cos($.yaw)*$.speed),CAB&&CABPHYS.velocity(t.velocity),t.crank'),
    ('t.pitch=i(MX.pitch,$.pitch);', 't.pitch=i(MX.pitch,$.pitch)+(CAB?$.dive??0:0);'),
    # some of the walkers look like the shared figures of shared/people.js: the game leaves those out
    ('return()=>{o.begin();let s=e.clock.now;', 'return()=>{o.begin();CAB&&CABX.walkers?.begin();let s=e.clock.now;'),
    ('for(let e of n.walkers){if(!e.here){', 'for(let e of n.walkers){if(!e.here||CAB&&CABX.walkers?.draw(e,n)){'),
    # traffic and its lights: shared/brain.js, by way of traffic.js
    ('step(){F8?.step()}', 'step(){CAB&&CABPHYS.step(Be),F8?.step(Be)}'),
    ('F8=Yue(e,()=>Wi(e)!==void 0);', 'F8=CAB?CABTRAFFIC({game:e,lanes:que(e.world.graph,e.world.data.city.t.nodes.flags,e.world.groundY),models:$r,cars:PC,bikes:FC}):Yue(e,()=>Wi(e)!==void 0);'),
    # people
    ('UN=await fa(e),', 'UN=await fa(e),globalThis.CABBENCH&&(CABBENCH.crowd=UN),'),
    ('step(){UN?.step()}', 'step(){UN?.step(),CAB&&UN&&CABPHYS.people(UN.walkers)}'),
    ('l.yaw=mL(e.pyaw,e.yaw,p),', 'l.yaw=mL(e.pyaw,e.yaw,p),CAB&&(l.pitch=e.fall?.pitch??0,l.lean=e.fall?.lean??0),'),
    # parked cars: keep each street's list, so that one can be taken out when it is hit
    ('h.push(()=>n.addSolids?.(e.tx,e.tz,o,s,c))', 'h.push(()=>{CAB?CABPHYS.walls(e.key,o,t=>n.addSolids?.(e.tx,e.tz,t,s,c)):n.addSolids?.(e.tx,e.tz,o,s,c)})'),
    ('h.push(()=>r.tile(e.key,a))', 'h.push(()=>{CAB?CABPHYS.stood(e.key,a,(t,n)=>r.tile(e.key,t,n)):r.tile(e.key,a)})'),
    ('tile:(e,t)=>{p.tile(e,t)}', 'tile:(e,t,n)=>{if(p.tile(e,t),n)for(let[e,t]of p.props)if(e.startsWith(`car.`))for(let e of t.patches)e.died<1e9&&(e.died=-1e9,t.dirty=!0)}'),
    ('frame(e,t){let n=t.options.get(`parade`);', 'tile(e,t){CAB&&CABPHYS.tile(e,t)},frame(e,t){CAB&&CABPHYS.frame();let n=t.options.get(`parade`);'),
    ('step(e,t,n){if(this.walkOut(e,t,n))return;', 'step(e,t,n){if(CAB){this.forget();return}if(this.walkOut(e,t,n))return;'),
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
    ('gw[t]=Array.from({length:i},(e,t)=>i-1-t)}},', 'gw[t]=Array.from({length:i},(e,t)=>i-1-t)}if(CAB){let n=new we,i=new z(1,1,1);CABX.rolls=Ex;CABX.start(e);CABPHYS.picture={take(e){let t=$r.findIndex(t=>t.name===e),n=uw[t],r=gw[t]?.pop();if(r===void 0)return null;if(n.count<=r){for(let e=n.count;e<r;e++)n.set(e,Sw);n.count=r+1}return n.jump(r),{t,n,r}},give({t:e,n:t,r:n}){t.set(n,Sw),gw[e].push(n)},put({n:e,r:t},r,a,o,s,c,l){e.set(t,n.compose(vw.set(r,a,o),yw.setFromEuler(bw.set(s,-c,0)),i),l,0,Gte(!1,0,!1,0,.3))}}}},'),
    ('n=Q.leftOn;for(let e of AS)RS[e].count=+!!t;', 'n=Q.leftOn;if(CAB){CABX.frame(Q,t);t=!1}for(let e of AS)RS[e].count=+!!t;'),
    ('a=this.shown??(', 'a=CAB?`none`:this.shown??('),
    ('`here soft`,p.box,f.line)', '`here soft`,p.box,...(CAB?[CABX.plots()]:[]),f.line)'),
    # the test bench (shared/bench.js and city.js): only when the page is opened by jaywalk/
    ('se(e),ce(),ln(8),await zm(h)', 'se(e),globalThis.CABBENCH?CABBENCH.look(()=>ce()):ce(),ln(8),await zm(h)'),
    # several cameras: what the game remembers about the last picture is kept for each of them; the world itself follows one fixed view
    ('MR.name=`post.depth`,', 'MR.name=`post.depth`,globalThis.CABBENCH&&(CABBENCH.depth=MR),'),
    ('SR=new xR,', 'SR=new xR,globalThis.CABBENCH&&(CABBENCH.motion=SR),'),
    ('LR={picture:W(FR.texture),view:X(new we)},', 'LR={picture:W(FR.texture),view:X(new we)},globalThis.CABBENCH&&(CABBENCH.mirror=LR,CABBENCH.mirrored=FR),'),
    ('frame(e,t){vO(t.camera),', 'frame(e,t){globalThis.CABBENCH&&(CABBENCH.trees=vO),vO(t.camera),'),
    ('e.here=this;', 'e.here=this,globalThis.CABBENCH&&(CABBENCH.blocks=this);'),
    ('yse(e.quality,e.options.get(`squares`)),e.camera,t)', 'yse(e.quality,e.options.get(`squares`)),globalThis.CABBENCH?CABBENCH.eye(e.camera):e.camera,t)'),
    ('r.lengthSq()>1e-6&&r.normalize(),this.on.value', 'globalThis.CABBENCH?.around&&r.set(0,0,0),r.lengthSq()>1e-6&&r.normalize(),this.on.value'),      # shadows on all sides
    ('ae=e.ball(L,ne,re,ie)&&!jg.hidesRound(L,re,ie,ne+ie)', 'ae=globalThis.CABBENCH?.around||e.ball(L,ne,re,ie)&&!jg.hidesRound(L,re,ie,ne+ie)'),      # cars and people on all sides
    # the picture's edges are smoothed over several frames, each shifted a little: in the bench the shifts start afresh with every drive
    ('let r=this.frame++%eB', 'let r=(globalThis.CABBENCH?(CABBENCH.smooth=this,CABBENCH.frame):this.frame++)%eB'),
    (':this.frame++%Math.round(', ':(globalThis.CABBENCH?(CABBENCH.smooth=this,CABBENCH.frame):this.frame++)%Math.round('),
    ('window.__fw=R;', 'window.__fw=R;globalThis.CABBENCH&&(j.clock.paused=!0);'),
    ('Dm=()=>Em()?Tm:', 'Dm=()=>Em()?Tm:globalThis.CABBENCH?{...Sm,vertices:26e6,triangles:21e6,shapes:4e6,words:24e6,standing:9e5}:'),      # room for more detailed blocks
    ('let Ee={liveTile(e,t)', 'let Ee=globalThis.CABBENCH_STREETS={missing(e,n){if(h.length)return`news`;for(let t of o.values())if(t.state!==`empty`&&t.distance<=e&&!t.tile.leaving&&!n.has(t.key)&&(t.tile.told<0||t.tile.wantsClose&&t.tile.told!==0))return t.key;return``},liveTile(e,t)'),
    ('random:e=>Bc(e,r.seed)', 'random:e=>globalThis.CABBENCH?CABBENCH.random(e,()=>Bc(e,r.seed+CABBENCH.seed)):Bc(e,r.seed)'),
    ('this.scaled=this.paced?rh.share:1;let n=Math.max(this.share*this.scaled,Math.min(this.share,o', 'this.scaled=this.paced&&!globalThis.CABBENCH?rh.share:1;let n=Math.max(this.share*this.scaled,Math.min(this.share,o'),
    ('this.scaled=this.paced?rh.share:1;let n=Math.max(this.share*this.scaled,Math.min(this.share,t', 'this.scaled=this.paced&&!globalThis.CABBENCH?rh.share:1;let n=Math.max(this.share*this.scaled,Math.min(this.share,t'),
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
    ('t?.tell(n)))},ready()', 't?.tell(n),CABX.progress(n)))},ready()'),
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
    ('function Rle(){', 'globalThis.CABLIB=()=>({Group:m,Mesh:Ee,Geometry:te,Attribute:B,Physical:ss,Color:pe,uniform:X,attribute:Xo,vec3:J,float:H,cars:e=>e.files.bytes(nw).then(LC),far:e=>e.files.bytes(rw).then(LC),Texture:_e,sample:W,uv:Ko,look:e=>Xte(e,.5)}),'
     'globalThis.CABSET=e=>{CABX.up=e.up,cW=e.back,XJ=e.rear,ZJ=e.front,QJ=XJ+ZJ,LJ&&Object.assign(LJ,e.body),OW&&Object.assign(OW,e.eye),[DX.halfLength,DX.halfWidth,DX.height]=e.half};function Rle(){'),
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
# the crowd: one more way in for the test bench. Browsers may keep the old copy of this file: the playable game does not need the change.
crowd = KEEP / 'crowd.js'
if not crowd.exists():
    crowd.write_bytes((SITE / CROWD).read_bytes())
(SITE / CROWD).write_text(patch(crowd.read_text(), [
    ('function gc({world:e,', 'globalThis.CABPEOPLE=()=>({DataTexture:h,vec4:en,view:yn,face:At});function gc({world:e,'),
    # someone in the road with a parked car between them and the pavement: they walk round it, sideways for a few seconds, the other way if that did not help
    ('leaving=!1;constructor(e,t){this.row=e', 'leaving=!1;round=0;roundBy=1;constructor(e,t){this.row=e'),
    ('r.stuck>2.5&&(r.stuck=0,', 'r.stuck>2.5&&(r.stuck=0,e.footing(r.x,r.z,r.y+.05,p).kind===`road`?(r.round=S+3.5,r.roundBy=-r.roundBy):'),
    ('if(r.steer+=($(se,-1,1)-r.steer)*.22,', 'if(S<r.round){let e=L;L=-R*r.roundBy,R=e*r.roundBy,se=0}if(r.steer+=($(se,-1,1)-r.steer)*.22,'),
    ('spots:o,doors:a,', 'spots:globalThis.CABBENCH?CABBENCH.spots=[]:o,doors:globalThis.CABBENCH?CABBENCH.doors=[]:a,'),     # only what is near, in a fixed order
    ('return Object.assign(d,{blend:', 'return Object.assign(d,{again(){d.empty();for(let e of d.walkers)Object.assign(e,new mc(e.row,e.mover));b=!1,C=-1,n.up.fill(NaN),r.changed(g,_,330,p)},idle:()=>!te&&!l.length&&!w&&C>=0,sorted(){C=-1;let e=(e,t)=>e.x-t.x||e.z-t.z||e.yaw-t.yaw||e.doing-t.doing;for(let[t,n]of[[o,CABBENCH.spots],[a,CABBENCH.doors]]){n.length=0;for(let e of t)Math.hypot(e.x-g,e.z-_)<CABBENCH.sure&&e.live!==!1&&n.push(e);n.sort(e)}u.sort((t,n)=>e(t.spot,n.spot))},blend:'),
]))

HUD = """
<link rel="preload" href="cab/figtree-700.woff2" as="font" type="font/woff2" crossorigin>
<link rel="preload" href="cab/figtree-500.woff2" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="cab/cab.css">
<script src="cab/physics.js"></script>
<script src="cab/bench.js"></script>
<script src="cab/city.js"></script>
<script src="cab/plots.js"></script>
<script src="cab/picker.js"></script>
<script src="cab/garage.js"></script>
<script src="cab/brain.js"></script>
<script src="cab/people.js"></script>
<script src="cab/traffic.js"></script>
<script src="cab/cab.js"></script>
</head>"""
(SITE / 'cab').mkdir(exist_ok=True)
for file in (*(SHARED / n for n in ('physics.js', 'bench.js', 'plots.js', 'picker.js', 'garage.js', 'brain.js', 'people.js')), HERE / 'city.js', HERE / 'traffic.js', *(HERE / 'addon' / n for n in ('cab.js', 'cab.css')), *(SHARED / 'people' / n for n in ('people.bin', 'people_colour.webp', 'people_mask.webp')), *(SHARED / 'cars' / n for n in ('cars.bin', 'sheet_a.webp', 'sheet_b.webp', 'sports.bin'))):
    shutil.copy2(file, SITE / 'cab' / file.name)
html = page.read_text()
i = html.index('</head>')
html = html[:i] + HUD.strip('\n') + html[i + 7:]
html = patch(html, [('<div id="loading" aria-hidden="true"></div>', '<div id="loading" aria-hidden="true"></div><script>CABX.title()</script>')])
# the game's typeface, there from the first moment for the loading screen
for weight, crate, size, at in re.findall(r'"ui/figtree-(\d+)\.woff2":\["\./([^"]+)","[^"]*",(\d+),(\d+),\d+\]', html):
    data = gzip_or_plain((SITE / crate).read_bytes())[int(at):int(at) + int(size)]
    if data[:4] != b'wOF2':
        sys.exit(f'figtree-{weight} is not where it should be')
    (SITE / 'cab' / f'figtree-{weight}.woff2').write_bytes(data)
html = html.replace('<title>Ride a bike through New York</title>', '<title>Drive through New York</title>')
(SITE / 'index.html').write_text(html)
print(f'patched: {len(edits)} edits')
