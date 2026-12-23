/* Settings, cameras and our car for the drivable copy of Bike NYC.
   Loaded before the game. cab.py connects it: the game calls CABX.*, and CABX calls CABLIB() / CABSET(). */
(() => {
const query = new URLSearchParams(location.search);
const CAB = globalThis.CAB = !query.has('bike');

/* ---------- settings ---------- */
const DEFAULTS = {
  vehicle: 'gt', paint: 'yellow', camera: 'chase',
  distance: 'near', graphics: 'fast', traffic: 'normal', intro: false,
  sound: true, voices: true, text: true, speed: true, minimap: true, plots: true, zoom: 'medium',
};
const KEY = 'cab.settings', WHERE = 'cab.where';
const read = k => { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } };
const write = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* private window */ } };
const BENCH = globalThis.CABBENCH;                      // set when a program drives: bench.js
const s = { ...DEFAULTS, ...read(KEY), ...BENCH?.settings };

const { VEHICLES: V, PAINTS } = globalThis.GARAGE;       // the cars, shared by all cities
if (!V[s.vehicle]) s.vehicle = DEFAULTS.vehicle;

function spec() {
  const v = V[s.vehicle], [length, width, height, front, rear] = v.size, big = length > 6;
  const eye = v.eye ?? (big ? [0, height * .72, -length / 2 - .1] : [-.36, height * .755, .16]);
  const hood = v.hood ?? (big ? [0, height * .72, -length / 2 - .1] : [0, height * .8 + .05, -.95]);
  const at = s.camera === 'hood' ? hood : eye;
  const far = s.camera === 'far';
  globalThis.GARAGE.fit(s.vehicle);
  return {
    front, rear,
    body: { radius: width * .48, ends: length / 2 - width * .48 },
    half: [length / 2, width / 2, height],
    eye: { x: at[0], y: at[1], z: at[2] },
    back: (v.back ?? 1.6 + length) * (far ? 1.9 : 1),
    up: (v.up ?? height + .05) * (far ? 2.1 : 1),
  };
}

/* ---------- render budget ---------- */
/* metres: close = full detail, middle = simple buildings, props = scale of street-object distances (210 is normal) */
const REACH = { near: { close: 120, middle: 280, props: 210 }, medium: { close: 140, middle: 440, props: 230 }, far: { close: 170, middle: 640, props: 250 } };
const SEEN = 125;                                       // cones, crates, benches... show from at least this far
const TINY = /^(warm|shop\.steps|litter|falling)/;
const CROWD = { light: { cars: 30, people: 70 }, normal: { cars: 70, people: 200 }, busy: { cars: 140, people: 400 } };
const TIER = { fast: 'low', balanced: 'standard', best: 'high' };
const ROOM = { near: .7, medium: .8, far: 1 };
const pick = (table, key, fallback) => table[key] ?? table[fallback];

/* walk-in shop interiors are no use to a driver (about 400 MB); with Near, the distant city (about 250 MB) waits until the big map is first opened */
const skyline = () => booted.distance !== 'near' || booted.intro;
const unused = () => ['rooms', 'rider.body', 'rider.motion', ...(skyline() ? [] : ['far'])];

const ZOOM = { close: .42, medium: .2, wide: .1 };      // minimap pixels per metre
const CAMERAS = { chase: 'Behind', far: 'Far behind', driver: "Driver's seat", hood: 'Hood' };

let ctx = null, garage = null, mine = null, rows = null, needsReload = {};
const booted = { ...s };

const NONE = new Set();
const X = globalThis.CABX = {
  s, V,
  get px() { return CAB ? pick(ZOOM, s.zoom, 'medium') : ZOOM.close; },
  get view() { return s.camera === 'driver' || s.camera === 'hood' ? 'bars' : 'chase'; },
  spec, get car() { return mine; },
  kit: scene => ({ ...globalThis.CABLIB(), scene, layers }),
  stock: async (models, wanted) => (await garage).stock(models, wanted),
  row: () => rows,                                        // draws the garage's cars in the traffic
  plain: CAB && !s.intro,                                 // go straight to the street, without waiting for the loading picture
  tier: () => query.get('q') ?? pick(TIER, booted.graphics, 'fast'),
  quality(q) {
    if (!CAB || q.tier === 'phone') return q;
    return Object.assign(q, pick(REACH, s.distance, 'near'), pick(CROWD, booted.traffic, 'normal'), BENCH?.amount);
  },
  /* the game reserves its city memory once, up front: reserve less when less is shown */
  room(full) {
    if (!CAB) return full;
    const k = pick(ROOM, booted.distance, 'near'), out = { ...full };
    /* shapes and words stay whole: they fill up while driving, and enlarging them on the way costs a hiccup */
    for (const n of ['vertices', 'triangles', 'view', 'shadow']) out[n] = Math.round(full[n] * k);
    return out;
  },
  /* true while a street close ahead is not there yet: the car then goes slowly instead of driving into nothing */
  late(dt) {
    if (BENCH || (X.asked = (X.asked ?? 0) + dt) < .1) return X.lateNow;
    X.asked = 0;
    const block = globalThis.CABBENCH_STREETS?.missing(35, NONE), now = !!block && block !== 'news';
    X.lateFor = now ? (X.lateFor ?? 0) + .1 : 0;
    if (X.lateFor > .95 && X.lateFor < 1.05) console.warn('late street', block, JSON.stringify(globalThis.CABBENCH_STREETS.stats()));
    return X.lateNow = X.lateFor > .25;
  },
  workers: n => CAB && booted.distance === 'near' ? Math.min(n, 4) : n,
  /* keep the simplest version of a street object until SEEN, instead of dropping it at 25-55 m */
  reach(name, levels) {
    const last = levels?.at?.(-1);
    if (!CAB || !last || last.to < 20 || last.to >= SEEN || TINY.test(name)) return levels;
    return [...levels.slice(0, -1), { ...last, to: SEEN }];
  },
  /* start where you left off, without the flight over the city */
  options(t) {
    const at = BENCH?.start ?? read(WHERE), ok = at && [at.x, at.z, at.yaw].every(Number.isFinite);
    const n = s.intro ? null : ok ? { x: at.x, z: at.z, yaw: at.yaw } : { x: -386.8, z: -1332.2, yaw: 1.37 };   // Perry Street
    return [n, { ...t, get: k => {
      if (k === 'ride' && !s.intro) return 'back';
      if (k === 'no') return [t.get(k), ...unused()].filter(Boolean).join();   // whole systems left out
      return t.get(k);
    } }];
  },
  nextView() {
    const all = Object.keys(CAMERAS);
    X.set('camera', all[(all.indexOf(s.camera) + 1) % all.length]);
  },
  set(key, value) {
    s[key] = value; write(KEY, s);
    for (const k of ['graphics', 'traffic', 'distance']) needsReload[k] = s[k] !== booted[k];
    if (key === 'distance' && ctx) Object.assign(ctx.quality, pick(REACH, value, 'near'));
    if (key === 'sound' && ctx) { ctx.bus.send('mute', !value); if (value) ctx.bus.send('gesture', undefined); }
    if (key === 'vehicle' || key === 'camera') { globalThis.CABSET?.(spec()); if (key === 'camera' && ctx) { ctx.rider.view = X.view; ctx.bus.send('view', X.view); } }
    if (key === 'vehicle') choose();
    dress(); plots.fit(); draw();
  },
  start(e) {
    if (!CAB) return;
    ctx = e; globalThis.CABPHYS.late = X.late; X.ctx = e;
    globalThis.CABSET(spec()); choose();
    e.bus.on('mute', m => { if (s.sound === m) { s.sound = !m; write(KEY, s); draw(); } });
    e.bus.on('view', v => { if (v !== X.view) X.set('camera', v === 'bars' ? 'driver' : 'chase'); });
    setInterval(() => { if (!document.hidden && e.rider.state === 'riding' && !e.clock.paused) remember(); }, 2000);
  },
  /* called every frame with the car's place */
  frame(Q, on) {
    if (on) plots.draw();
    mine?.set({ at: Q.at, turn: Q.turn, steer: Q.steer, rolled: Q.wheelFront * X.rolls, brake: +(ctx.rider.braking > .1), night: ctx.sky.night ?? 0, paint: X.colour(), seen: on });
  },
};

/* where you are, for the next start; the names are for the loading screen */
function remember() {
  const { at, yaw } = ctx.rider, { street, place } = ctx.world.whereabouts(at.x, at.z);
  write(WHERE, { x: at.x, z: at.z, yaw, street, place });
}

/* ---------- the loading screen: where you are going, and how far along it is ---------- */
let line = null;
X.title = () => {
  if (!CAB) return;
  const at = s.intro ? { street: 'New York' } : read(WHERE) ?? { street: 'Perry Street', place: 'West Village' };
  const title = at.street || at.place || 'New York', under = title === at.place ? '' : at.place ?? '';
  const put = (tag, text) => { const n = document.createElement(tag); n.textContent = text; return n; };
  const words = document.createElement('div'), track = put('i', ''); line = put('b', ''); track.append(line);
  words.append(put('strong', title), put('span', under), track);
  document.getElementById('loading').append(words);
};
X.progress = part => { if (line) line.style.transform = `scaleX(${Math.min(1, part)})`; };

/* our car, as the shared garage draws it */
X.colour = () => pick(PAINTS, s.paint, 'yellow');
const layers = (mesh, casts) => { mesh.layers.disableAll(); mesh.layers.enable(0); if (casts) { mesh.layers.enable(1); mesh.layers.enable(2); } };
async function choose() {
  const name = s.vehicle, scene = ctx.scene;
  try {
    garage ??= globalThis.GARAGE.open(X.kit(scene), [name]);
    await (await garage).learn(name); if (s.vehicle !== name) return;
    if (mine) scene.remove(mine.root); mine = (await garage).car(name); mine.root.visible = false; rows ??= (await garage).row();
  } catch (e) { console.error('the car did not load', e); }
}
X.picker = globalThis.PICKER(globalThis.GARAGE.picker(X.colour));

/* ---------- plots under the minimap ---------- */
const plots = globalThis.PLOTS({ shown: () => s.plots, room: () => (s.minimap ? 250 : 26) + (s.text ? 60 : 0) });
X.plots = plots.canvas;

/* ---------- what is on screen ---------- */
function dress() {
  const c = document.documentElement.classList;
  c.toggle('cab', CAB); c.toggle('cab-notext', CAB && !s.text); c.toggle('cab-nospeed', CAB && !s.speed);
  c.toggle('cab-noplots', CAB && !s.plots); c.toggle('cab-withplots', CAB && s.plots); c.toggle('cab-nomap', CAB && !s.minimap); c.toggle('cab-novoices', CAB && !s.voices);
}
dress();
if (!CAB) return;

/* ---------- the settings screen: the game's own pause menu, filled with our settings ---------- */
const make = (tag, cls, ...kids) => { const n = document.createElement(tag); if (cls) n.className = cls; n.append(...kids); return n; };
let redraw = [];
/* one line of the game's menu: a name and a set of choices */
function pick1(label, options, get, set) {
  const group = make('div', 'picks'); group.setAttribute('role', 'radiogroup'); group.setAttribute('aria-label', label);
  for (const [value, text] of options) {
    const b = make('button', '', text); b.type = 'button'; b.setAttribute('role', 'radio');
    b.onclick = () => set(value); group.append(b);
    redraw.push(() => b.setAttribute('aria-checked', String(get() === value)));
  }
  return make('div', 'row', make('span', '', label), group);
}
const choice = (label, key, options) => pick1(label, Object.entries(options), () => s[key], v => X.set(key, v));
const ONOFF = [[true, 'On'], [false, 'Off']];
const toggle = (label, key) => pick1(label, ONOFF, () => !!s[key], v => X.set(key, v));

/* called by the game each time its menu opens; theirs = its own rows (we keep the time of day), keys = its list of controls */
X.menu = (box, theirs, keys) => {
  redraw = []; box.classList.add('cab-menu');
  const colours = make('div', 'cab-paint');
  for (const [k, c] of Object.entries(PAINTS)) {
    const b = make('button'); b.type = 'button'; b.title = k; b.setAttribute('aria-label', 'Paint: ' + k);
    b.style.background = `rgb(${c.map(x => Math.round(255 * x ** (1 / 2.2))).join()})`;
    b.onclick = () => X.set('paint', k); colours.append(b);
    redraw.push(() => b.setAttribute('aria-pressed', String(s.paint === k)));
  }
  const paint = make('div', 'row', make('span', '', 'Paint'), colours); redraw.push(() => { paint.hidden = !V[s.vehicle].paint; });
  const again = make('button', 'go', 'Reload to apply'); again.type = 'button';
  again.onclick = () => { remember(); location.reload(); };
  redraw.push(() => { again.hidden = !Object.values(needsReload).some(Boolean); });
  const hours = theirs.find(n => n.querySelector('#hour'));
  const full = document.fullscreenEnabled ? [pick1('Full screen', ONOFF, () => !!document.fullscreenElement,
    v => (v ? document.documentElement.requestFullscreen() : document.fullscreenElement ? document.exitFullscreen() : Promise.resolve()).catch(() => {}))] : [];
  const part = (title, ...rows) => make('section', '', make('h3', '', title), ...rows);
  const page = make('div', 'cab-page',
    make('div', '',
      part('Drive',
        X.picker(V, () => s.vehicle, v => X.set('vehicle', v), redraw), paint,
        choice('Camera', 'camera', CAMERAS), ...(hours ? [hours] : []))),
    make('div', '',
      part('Speed and memory',
        choice('Distance', 'distance', { near: 'Near', medium: 'Medium', far: 'Far' }),
        choice('Graphics', 'graphics', { fast: 'Fast', balanced: 'Balanced', best: 'Best' }),
        choice('Traffic', 'traffic', { light: 'Light', normal: 'Normal', busy: 'Busy' }),
        toggle('Opening flight', 'intro'), again),
      part('Sound and screen',
        toggle('Sound', 'sound'), toggle('Dialogue', 'voices'), toggle('On-screen text', 'text'), toggle('Speedometer', 'speed'), toggle('Minimap', 'minimap'), toggle('Driving plots', 'plots'),
        choice('Minimap zoom', 'zoom', { close: 'Close', medium: 'Medium', wide: 'Wide' }), ...full)),
    make('div', '', part('Controls', ...keys)));
  draw();
  return [page];
};
function draw() { for (const f of redraw) f(); }
document.addEventListener('fullscreenchange', draw);
addEventListener('keydown', e => {
  if (e.code === 'KeyM' && document.querySelector('#loading:not(.gone)')) e.stopImmediatePropagation();   // the map needs a finished start
}, true);
})();
