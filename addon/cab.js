/* Settings, vehicles, cameras and the detailed car for the drivable copy of Bike NYC.
   Loaded before the game. cab.py connects it: the game calls CABX.*, and CABX calls CABLIB() / CABSET().
   Detailed car: "Car Concept" by the Khronos Group (glTF Sample Assets), CC BY 4.0, from a public-domain model by Unity Fan; logos removed, simplified and repainted. */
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

/* ---------- vehicles: [length, width, height, front axle, rear axle] in metres ---------- */
const V = {
  gt:       { label: 'Sports car', size: [4.36, 1.98, 1.15, 1.25, 1.55], eye: [0, .95, -.2], hood: [0, .98, -1.5], back: 6.1, up: 1.35 },
  cab:      { label: 'Yellow cab', size: [5.017, 1.917, 1.5, 1.495, 1.236] },
  sedan:    { label: 'Sedan', size: [4.803, 1.757, 1.45, 1.461, 1.426] },
  suv:      { label: 'SUV', size: [4.86, 1.846, 1.8, 1.506, 1.366] },
  coupe:    { label: 'Coupe', size: [4.612, 1.693, 1.37, 1.292, 1.326] },
  pickup:   { label: 'Pickup', size: [5.76, 1.889, 1.9, 1.905, 1.641] },
  ambulance:{ label: 'Ambulance', size: [6.8, 2.411, 2.75, 2.524, 1.422] },
  fire:     { label: 'Fire truck', size: [8.9, 2.345, 3.2, 2.351, 2.035] },
  bus:      { label: 'City bus', size: [12.1, 2.408, 3.1, 3.719, 3.627] },
};      // weight, power and grip: physics.js
if (!V[s.vehicle]) s.vehicle = DEFAULTS.vehicle;
const PAINTS = { yellow: [.86, .47, .012], red: [.55, .006, .008], blue: [.012, .07, .42], white: [.78, .78, .76], silver: [.36, .37, .39], black: [.012, .012, .014] };

function spec() {
  const v = V[s.vehicle], [length, width, height, front, rear] = v.size, big = length > 6;
  const eye = v.eye ?? (big ? [0, height * .72, -length / 2 - .1] : [-.36, height * .755, .16]);
  const hood = v.hood ?? (big ? [0, height * .72, -length / 2 - .1] : [0, height * .8 + .05, -.95]);
  const at = s.camera === 'hood' ? hood : eye;
  const far = s.camera === 'far';
  globalThis.CABPHYS.fit(s.vehicle, v.size);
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

let ctx = null, lib = null, gt = null, wanted = null, needsReload = {};
const booted = { ...s };

const NONE = new Set();
const X = globalThis.CABX = {
  s, V,
  get px() { return CAB ? pick(ZOOM, s.zoom, 'medium') : ZOOM.close; },
  get view() { return s.camera === 'driver' || s.camera === 'hood' ? 'bars' : 'chase'; },
  spec,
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
    if (key === 'paint') tint();
    dress(); fitPlots(); draw();
  },
  start(e, simple) {
    if (!CAB) return;
    ctx = e; lib = globalThis.CABLIB(); X.simple = simple; X.ctx = e;
    globalThis.CABSET(spec()); choose();
    e.bus.on('mute', m => { if (s.sound === m) { s.sound = !m; write(KEY, s); draw(); } });
    e.bus.on('view', v => { if (v !== X.view) X.set('camera', v === 'bars' ? 'driver' : 'chase'); });
    setInterval(() => { if (!document.hidden && e.rider.state === 'riding' && !e.clock.paused) remember(); }, 2000);
  },
  /* called every frame with the car's place */
  frame(Q, on) {
    if (on) plot();
    const detailed = s.vehicle === 'gt' && gt;
    if (gt) gt.root.visible = !!(detailed && on);
    X.boxy?.(on && s.vehicle !== 'gt');
    if (!detailed || !on) return;
    const { root, wheels, uniforms } = gt;
    root.position.copy(Q.at); root.quaternion.copy(Q.turn);
    for (const w of wheels) { w.mesh.rotation.set(-((w.front ? Q.wheelFront : Q.wheelRear) * X.rolls / w.radius) % (Math.PI * 2), w.front ? -Q.steer : 0, 0); }
    uniforms.brake.value = ctx.rider.braking > .1 ? 1 : 0;
    uniforms.night.value = ctx.sky.night ?? 0;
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

function choose() {
  if (!ctx) return;
  if (s.vehicle === 'gt') { if (!gt && !wanted) wanted = load().catch(e => { console.error('the detailed car did not load', e); X.set('vehicle', 'cab'); }); }
  else X.simple(s.vehicle);
}

/* ---------- the detailed car ---------- */
function tint() { gt?.uniforms.paint.value.setRGB(...pick(PAINTS, s.paint, 'yellow')); }
/* the file of the detailed car, and how to join its parts: colour, finish and light are stored per corner */
X.concept = async () => {
  const reply = await fetch('cab/concept.bin');
  if (!reply.ok) throw Error('concept.bin: ' + reply.status);
  const raw = await reply.arrayBuffer(), size = new DataView(raw).getUint32(0, true);
  const head = JSON.parse(new TextDecoder().decode(new Uint8Array(raw, 4, size))), base = 4 + size;
  return { head, pack(chunks) {
    const n = chunks.reduce((a, c) => a + c.verts, 0), corners = chunks.reduce((a, c) => a + c.corners, 0);
    const at = new Float32Array(n * 3), up = new Float32Array(n * 3), tone = new Uint8Array(n * 4), finish = new Uint8Array(n * 4), index = new Uint32Array(corners);
    let v = 0, i = 0;
    for (const c of chunks) {
      const m = head.mats[c.mat], p = base + c.at;
      at.set(new Float32Array(raw, p, c.verts * 3), v * 3);
      const nr = new Int8Array(raw, p + c.verts * 12, c.verts * 4), ao = new Uint8Array(raw, p + c.verts * 16, c.verts * 4), ix = new Uint32Array(raw, p + c.verts * 20, c.corners);
      const kind = m.paint ? 1 : m.brake ? 2 : c.mat === 'Headlight' ? 3 : c.mat === 'Dashboard' ? 4 : 0;
      for (let k = 0; k < c.verts; k++) {
        const o = (v + k) * 3, q = (v + k) * 4;
        for (let j = 0; j < 3; j++) { up[o + j] = nr[k * 4 + j] / 127; tone[q + j] = Math.sqrt(m.c[j]) * 255; }
        tone[q + 3] = ao[k * 4]; finish[q] = m.r * 255; finish[q + 1] = m.m * 255; finish[q + 2] = kind * 40; finish[q + 3] = 255;
      }
      for (let k = 0; k < c.corners; k++) index[i + k] = ix[k] + v;
      v += c.verts; i += c.corners;
    }
    return { at, up, tone, finish, index };
  } };
};
X.colour = () => pick(PAINTS, s.paint, 'yellow');
async function load() {
  const { head, pack } = await X.concept();
  const { Group, Mesh, Geometry, Attribute, Physical, Color, uniform, attribute, vec3, float } = lib;
  const uniforms = { paint: uniform(new Color(1, 1, 1)), brake: uniform(0), night: uniform(0) };
  /* all solid parts of a body or wheel become one mesh */
  function build(chunks) {
    const { at, up, tone, finish, index } = pack(chunks);
    const g = new Geometry();
    g.setAttribute('position', new Attribute(at, 3)); g.setAttribute('normal', new Attribute(up, 3));
    g.setAttribute('tone', new Attribute(tone, 4, true)); g.setAttribute('finish', new Attribute(finish, 4, true));
    g.setIndex(new Attribute(index, 1)); g.computeBoundingSphere();
    return g;
  }
  const solid = new Physical(); solid.name = 'mine.solid';
  const tone = attribute('tone', 'vec4'), finish = attribute('finish', 'vec4');
  const is = k => float(1).sub(finish.z.mul(255 / 40).sub(k).abs().mul(2).clamp(0, 1));
  const paint = is(1), shade = tone.w;
  const own = tone.xyz.mul(tone.xyz);
  solid.colorNode = own.mul(float(1).sub(paint)).add(uniforms.paint.mul(paint)).mul(shade.mul(.45).add(.55));
  solid.roughnessNode = finish.x; solid.metalnessNode = finish.y; solid.aoNode = shade;
  solid.clearcoatNode = paint; solid.clearcoatRoughnessNode = float(.04);
  solid.emissiveNode = vec3(1, .03, .015).mul(is(2)).mul(uniforms.brake.mul(5).add(uniforms.night.mul(.7)).add(.08))
    .add(vec3(1, .97, .9).mul(is(3)).mul(uniforms.night.mul(6).add(1.2)))
    .add(vec3(.05, .3, .45).mul(is(4)).mul(.012));
  const glass = new Physical(); glass.name = 'mine.glass';
  glass.color.setRGB(.012, .015, .017); glass.roughness = .04; glass.metalness = 0; glass.transparent = true; glass.opacity = .34; glass.depthWrite = false;

  const root = new Group(); root.name = 'mine';
  const add = (g, material, casts) => {
    const mesh = new Mesh(g, material); mesh.frustumCulled = false; mesh.receiveShadow = true; mesh.castShadow = casts;
    mesh.layers.disableAll(); mesh.layers.enable(0); if (casts) { mesh.layers.enable(1); mesh.layers.enable(2); }
    root.add(mesh); return mesh;
  };
  const of = (node, clear) => head.chunks.filter(c => c.node === node && (c.mat === 'Glass') === clear);
  add(build(of('body', false)), solid, true);
  const pane = add(build(of('body', true)), glass, false); pane.renderOrder = 4;
  const wheels = Object.entries(head.hubs).map(([k, hub]) => {
    const mesh = add(build(of(k, false)), solid, true);
    mesh.position.set(...hub.at); mesh.rotation.order = 'YXZ';
    return { mesh, front: k[0] === 'F', radius: hub.radius };
  });
  gt = { root, wheels, uniforms }; tint(); root.visible = false;
  ctx.scene.add(root);
}

/* ---------- plots under the minimap: the last 10 seconds of driving, recorded by physics.js ---------- */
const TAXI = '255,196,0', GAS = '51,140,237', BRAKE = '231,102,36', INK = '245,243,238', MPH = 2.23694, DEG = 180 / Math.PI;
const WIDE = 384, GUTTER = 40, VALUES = 88, FOOT = 26, HEAD = 26, GAP = 14;      // px: whole column, axis numbers, live numbers, time axis, title, space below a plot
const PLOT = WIDE - GUTTER - VALUES;
let sheet = null, pen = null, drawn = -1, tall = 0;
const range = { speed: 40, steer: 10 };                                 // what the axes show now; they glide to a new range
X.plots = () => {
  sheet = document.createElement('canvas'); sheet.className = 'cab-plots';
  sheet.setAttribute('role', 'img'); sheet.setAttribute('aria-label', 'Last 10 seconds: speed, gas and brake, steering angle, lateral acceleration');
  pen = sheet.getContext('2d'); fitPlots(); addEventListener('resize', fitPlots);
  return sheet;
};
/* as tall as fits below the minimap */
function fitPlots() {
  if (!sheet) return;
  const k = Math.max(1, Math.min(2, devicePixelRatio || 1)), above = (s.minimap ? 250 : 26) + (s.text ? 60 : 0);
  tall = Math.max(340, Math.min(680, innerHeight - above - 22));
  sheet.width = WIDE * k; sheet.height = tall * k; sheet.style.height = tall + 'px'; pen.scale(k, k); drawn = -1;
}
function plot() {
  const t = globalThis.CABPHYS.trace;
  if (!pen || !s.plots || t.count === drawn) return;
  drawn = t.count;
  const n = Math.min(t.count, t.size), at = i => (t.next - n + i + t.size) % t.size, now = a => a[(t.next + t.size - 1) % t.size];
  const end = GUTTER + PLOT, share = (tall - FOOT) / 4.35;
  const text = (words, x, y, { size = 12, alpha = .72, align = 'left', bold = 500 } = {}) => {
    pen.font = `${bold} ${size}px Figtree, sans-serif`; pen.fillStyle = `rgba(${INK},${alpha})`; pen.textAlign = align; pen.fillText(words, x, y); return pen.measureText(words).width;
  };
  /* one plot, from y = top: title, gridlines with numbers, and a function that draws a filled line from zero */
  const axes = (top, room, title, low, high, ticks, name, lane) => {
    const from = top + HEAD, h = room - HEAD - GAP, y = v => from + h * (high - v) / (high - low);
    text(title, GUTTER, top + 16, { size: 13, alpha: .9 });
    pen.fillStyle = `rgba(${INK},.13)`;
    for (let q = 0; q < 5; q++) pen.fillRect(Math.round(GUTTER + PLOT * q / 5), from, 1, h);
    for (const v of ticks) {
      if (v < low || v > high) continue;
      const line = Math.round(y(v));
      if (v === 0) {                                                     // zero: a lane marking where left and right meet, else a plain line
        pen.fillStyle = `rgba(${INK},.5)`;
        if (lane) for (let x = GUTTER; x < end; x += 16) pen.fillRect(x, line, Math.min(9, end - x), 1); else pen.fillRect(GUTTER, line, PLOT, 1);
      } else { pen.fillStyle = `rgba(${INK},.13)`; pen.fillRect(GUTTER, line, PLOT, 1); }
      text(name(v), GUTTER - 8, line + 4, { size: 11, align: 'right' });
    }
    return { y, from, h, draw(values, rgb, change, dot = true) {
      const across = i => GUTTER + PLOT * (t.size - n + i) / (t.size - 1), up = i => y(Math.max(low, Math.min(high, change(values[at(i)]))));
      const fade = (a, b) => { const g = pen.createLinearGradient(GUTTER, 0, end, 0); g.addColorStop(0, `rgba(${rgb},${a})`); g.addColorStop(1, `rgba(${rgb},${b})`); return g; };
      if (!n) return;
      pen.beginPath(); pen.moveTo(across(0), y(0)); for (let i = 0; i < n; i++) pen.lineTo(across(i), up(i)); pen.lineTo(end, y(0));
      pen.fillStyle = fade(.06, .38); pen.fill();
      pen.beginPath(); for (let i = 0; i < n; i++) pen.lineTo(across(i), up(i));
      pen.strokeStyle = fade(.35, 1); pen.lineWidth = 2.25; pen.lineJoin = 'round'; pen.stroke();
      if (!dot) return;
      const last = up(n - 1);
      pen.fillStyle = `rgba(${rgb},.28)`; pen.beginPath(); pen.arc(end, last, 8, 0, 7); pen.fill();
      pen.fillStyle = `rgb(${rgb})`; pen.beginPath(); pen.arc(end, last, 3.75, 0, 7); pen.fill();
    } };
  };
  const value = (words, y, size, under, alpha = 1) => { text(words, WIDE, y, { size, alpha, align: 'right', bold: 700 }); if (under) text(under, WIDE, y + 16, { align: 'right' }); };
  const inside = (words, y) => text(words, GUTTER + 6, y, { size: 11, alpha: .55 });
  let fast = 0, turned = 0;
  for (let i = 0; i < n; i++) { fast = Math.max(fast, Math.abs(t.speed[at(i)]) * MPH); turned = Math.max(turned, Math.abs(t.steer[at(i)]) * DEG); }
  const glide = (key, goal) => { range[key] += (goal - range[key]) * .18; if (Math.abs(goal - range[key]) < .05) range[key] = goal; return range[key]; };
  pen.clearRect(0, 0, WIDE, tall);

  let top = 0, room = share * 1.35;
  const v = Math.abs(now(t.speed)) * MPH, most = glide('speed', fast > 38 ? 80 : 40), step = most > 50 ? 20 : 10;
  const speed = axes(top, room, 'Speed', 0, most, [0, 1, 2, 3, 4].map(k => k * step), x => x % (2 * step) ? '' : String(x));
  speed.draw(t.speed, TAXI, x => Math.abs(x) * MPH);
  value(String(Math.round(v)), speed.from + speed.h / 2 + 10, 46, 'mph');

  top += room; room = share;
  const pedals = axes(top, room, 'Pedals', -100, 100, [-100, -50, 0, 50, 100], x => x % 100 ? '' : Math.abs(x) + '%');
  inside('Gas', pedals.from + 13); inside('Brake', pedals.from + pedals.h - 5);
  pedals.draw(t.brake, BRAKE, x => -x * 100, now(t.brake) > .005); pedals.draw(t.gas, GAS, x => x * 100, now(t.gas) > .005);
  for (const [a, y] of [[now(t.gas), .25], [now(t.brake), .75]]) { const p = Math.round(a * 100); value(p + '%', pedals.from + pedals.h * y + (pedals.h < 60 ? 5 : 7), pedals.h < 60 ? 15 : 20, '', p ? 1 : .45); }

  const sides = (title, values, change, reach, ticks, unit, idle) => {
    top += room;
    const a = axes(top, room, title, -reach, reach, ticks, x => String(Math.abs(x)), true), x = now(values) * change, words = Math.abs(x).toFixed(1);
    inside('Left', a.from + 13); inside('Right', a.from + a.h - 5);
    a.draw(values, INK, x => -x * change);
    value(words + unit, a.from + a.h / 2 + 4, 24, +words ? x > 0 ? 'right' : 'left' : idle);
  };
  const reach = glide('steer', turned > 20 ? 40 : turned > 10 ? 20 : 10), tick = reach > 25 ? 40 : reach > 12 ? 20 : 10;
  sides('Steering angle, degrees', t.steer, DEG, reach, [-tick, 0, tick], '°', 'straight');
  sides('Lateral acceleration, m/s²', t.side, 1, 12, [-10, 0, 10], '', '');
  for (let q = 0; q <= 5; q++) text(q === 5 ? 'now' : `−${10 - 2 * q} s`, GUTTER + PLOT * q / 5, tall - 12, { size: 11, align: 'center' });
}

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
  const paint = make('div', 'row', make('span', '', 'Paint'), colours); redraw.push(() => { paint.hidden = s.vehicle !== 'gt'; });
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
        X.picker(ctx, lib, V, () => s.vehicle, v => X.set('vehicle', v), redraw), paint,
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
