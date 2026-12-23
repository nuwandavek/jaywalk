/* The playable game, for any city: keys, cameras, minimap, plots, sound and the settings screen.
   Active when a person opens the page; a program (?bench=...) uses bench.js instead. Loaded before the city's city.js, which is the same for both:
     globalThis.CABPLAY has what city.js reads: live, start { x, z, yaw }, vehicle, graphics, amount { cars, people }, seed, outside
     B.city = { title, home, places, open(), choose(name), hour(h), there(x, z, r), road(x, z) }  given by city.js
   Settings are kept in the browser, for each city on its own. */
(() => {
'use strict';
if (new URLSearchParams(location.search).has('bench')) return;
const P = globalThis.CABPHYS, wait = ms => new Promise(r => setTimeout(r, ms));
const clamp = (x, a, b) => x < a ? a : x > b ? b : x, turn = a => a - 2 * Math.PI * Math.round(a / (2 * Math.PI));

/* ---------- settings ---------- */
const DEFAULTS = { vehicle: 'gt', paint: 'yellow', camera: 'chase', graphics: 'balanced', traffic: 'normal', hour: 14, sound: true, text: true, speed: true, minimap: true, plots: true, zoom: 'medium' };
const TRAFFIC = { light: { cars: 14, people: 30 }, normal: { cars: 34, people: 70 }, busy: { cars: 60, people: 130 } };
const ZOOM = { close: .42, medium: .2, wide: .1 };                      // minimap pixels per metre
const CAMERAS = { chase: 'Behind', far: 'Far behind', driver: "Driver's seat", hood: 'Hood' };
const KEYS = [[['W', '↑'], 'Gas'], [['S', '↓'], 'Brake, then reverse'], [['A', 'D'], 'Steer'], [['Space'], 'Handbrake'], [['C'], 'Next camera'], [['Drag'], 'Look around'], [['R'], 'Back onto the road'], [['H'], 'Horn'], [['Esc'], 'Settings']];
const read = k => { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } };
const write = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* private window */ } };
const s = { ...DEFAULTS, ...read('drive.settings') }, booted = { ...s }, was = read('drive.where');
for (const [k, all] of Object.entries({ camera: CAMERAS, traffic: TRAFFIC, zoom: ZOOM, paint: GARAGE.PAINTS })) if (!all[s[k]]) s[k] = DEFAULTS[k];

let city = null, car, ctx, open = false, ready = false, ui = {}, redraw = [];
const B = globalThis.CABPLAY = { live: true, seed: Date.now() % 1e6 | 0, vehicle: s.vehicle, graphics: { fast: 'low', balanced: 'medium', best: 'high' }[s.graphics] ?? 'medium', amount: TRAFFIC[s.traffic], outside: true, wait, hour: s.hour,
  get start() { return B.at ??= was && [was.x, was.z, was.yaw].every(Number.isFinite) ? was : B.home; }, get paused() { return open || !ready; }, get paint() { return GARAGE.PAINTS[s.paint]; } };

/* ---------- keys: what the driver wants, for physics.js ---------- */
const down = new Set(), hand = { go: 0, brake: 0, steer: 0, stand: false };
addEventListener('keydown', e => {
  if (e.metaKey || e.ctrlKey || e.altKey || e.target?.matches?.('input, textarea')) return;
  if (e.code === 'Escape') { if (!e.repeat && ready) show(!open); return; }
  if (open) return;
  if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) e.preventDefault();
  if (!e.repeat && ready) ({ KeyC: next_camera, KeyR: back_on_road, KeyP: () => show(true), KeyH: () => horn(true) })[e.code]?.();
  down.add(e.code);
});
addEventListener('keyup', e => { down.delete(e.code); if (e.code === 'KeyH') horn(false); });
addEventListener('blur', () => { down.clear(); horn(false); });
document.addEventListener('visibilitychange', () => { if (document.hidden && ready) show(true); });
B.keys = () => {
  const on = (...k) => +k.some(c => down.has(c)), pad = navigator.getGamepads?.().find(g => g?.connected && g.mapping === 'standard'), axis = pad ? pad.axes[0] : 0;
  hand.go = Math.max(on('KeyW', 'ArrowUp'), pad?.buttons[7].value ?? 0); hand.brake = Math.max(on('KeyS', 'ArrowDown'), pad?.buttons[6].value ?? 0);
  hand.steer = on('KeyD', 'ArrowRight') - on('KeyA', 'ArrowLeft') || (Math.abs(axis) > .12 ? axis : 0); hand.stand = !!on('Space') || !!pad?.buttons[0].pressed;
  return hand;
};
/* a street close ahead is not there yet: go slowly instead of driving into nothing */
let asked = 0, missing = 0;
P.late = dt => {
  if ((asked += dt) > .1) { const { at, yaw } = car; missing = city.there(at.x + Math.sin(yaw) * 25, at.z - Math.cos(yaw) * 25, 12) ? 0 : missing + asked; asked = 0; }
  return missing > .25;
};
function go_to({ x, z, yaw }) { car.place(x, z, yaw); view.fresh = true; remember(); }
function back_on_road() { const to = city.road(car.at.x, car.at.z, car.yaw); if (to) go_to(to); }

/* ---------- the camera ---------- */
const view = { yaw: 0, high: 0, look: 0, tilt: 0, still: 0, fresh: true };
let held = null;
B.camera = (c, dt) => {
  const { at, yaw, pitch } = car, m = P.me, inside = s.camera === 'driver' || s.camera === 'hood';
  if (!held && (view.still += dt) > 1.2) { const k = 1 - Math.exp(-dt / .25); view.look -= turn(view.look) * k; view.tilt -= view.tilt * k; }
  B.outside = s.camera !== 'driver';
  const lens = f => { if (c.fov !== f) { c.fov = f; c.updateProjectionMatrix(); } };
  if (inside) {
    const long = m.hl > 3, [f, r, u] = s.camera === 'hood' ? [m.front * .3, 0, m.tall * .8 + .12] : long ? [m.hl - .9, -.45, m.tall * .72] : [.12, -.36, m.tall * .8], si = Math.sin(yaw), co = Math.cos(yaw);
    c.position.set(at.x + si * f + co * r, at.y + u * Math.cos(pitch) + f * Math.sin(pitch), at.z - co * f + si * r);
    c.rotation.set(pitch - .045 + (car.dive ?? 0) * .5 + view.tilt, -yaw - view.look, -car.roll * .6 - car.lean * .5, 'YXZ'); lens(58); view.fresh = true;
  } else {
    const far = s.camera === 'far', back = (m.hl * 1.6 + 2.3) * (far ? 1.8 : 1), up = (m.tall + .55) * (far ? 2 : 1), k = view.fresh ? 1 : 1 - Math.exp(-dt / .16);
    view.yaw = view.fresh ? yaw : view.yaw + turn(yaw - view.yaw) * k; view.pitch = view.fresh ? pitch : view.pitch + (pitch - view.pitch) * (1 - Math.exp(-dt / .3)); view.fresh = false;
    const a = view.yaw + view.look, si = Math.sin(a), co = Math.cos(a), target = m.tall * .75 + (far ? .8 : .35);
    let d = back; const free = ctx.world.sweep(at.x, at.z, at.x - si * back, at.z + co * back, at.y + up); if (free < 1) d = Math.max(2.2, back * free - .4);
    const slope = Math.sin(view.pitch) * Math.cos(view.look), x = at.x - si * d, z = at.z + co * d;
    const y = Math.max(at.y + up * (d / back * .6 + .4) - slope * d + Math.sin(view.tilt) * -back, ctx.world.groundY(x, z, at.y + 3) + .7);
    c.position.set(x, y, z); c.up.set(0, 1, 0); c.lookAt(at.x, at.y + target, at.z); lens(far ? 50 : 54 + clamp((Math.abs(car.speed) - 8) / 20, 0, 1) * 7);
  }
  c.updateMatrixWorld();
};
function next_camera() { const all = Object.keys(CAMERAS); set('camera', all[(all.indexOf(s.camera) + 1) % all.length]); }
function looking(canvas) {
  canvas.addEventListener('pointerdown', e => { if (!open && e.isPrimary) { held = [e.clientX, e.clientY]; canvas.setPointerCapture(e.pointerId); } });
  canvas.addEventListener('pointermove', e => { if (!held) return; view.look = turn(view.look + (e.clientX - held[0]) * .005); view.tilt = clamp(view.tilt - (e.clientY - held[1]) * .003, -.5, .35); held = [e.clientX, e.clientY]; view.still = 0; });
  for (const n of ['pointerup', 'pointercancel']) canvas.addEventListener(n, () => { held = null; });
}

/* ---------- the minimap: streets from cab/map.json, the way we look is up ---------- */
const CELL = 250, KIND = { big: [], small: [] };
let map = null, pen = null;
async function load_map() {
  const m = await (await fetch('cab/map.json')).json(), land = new Path2D(), cells = new Map();
  for (const r of m.land) { for (let i = 0; i < r.length; i += 2) land[i ? 'lineTo' : 'moveTo'](r[i], r[i + 1]); land.closePath(); }
  for (const [, , width, ...d] of m.streets) {
    const p = new Path2D(); let x = 0, z = 0; const seen = new Set();
    for (let i = 0; i < d.length; i += 2) { x += d[i]; z += d[i + 1]; p[i ? 'lineTo' : 'moveTo'](x / 2, z / 2); seen.add(Math.floor(x / 2 / CELL) + ',' + Math.floor(z / 2 / CELL)); }
    const street = { p, width: Math.max(width, 6) }; for (const k of seen) (cells.get(k) ?? cells.set(k, []).get(k)).push(street);
  }
  map = { land, cells };
}
const DIAL = 210;
function draw_map() {
  if (!map || !s.minimap) return;
  const k = Math.min(2, devicePixelRatio || 1), c = pen.canvas, px = ZOOM[s.zoom], { at, yaw } = car; if (c.width !== DIAL * k) c.width = c.height = DIAL * k;
  pen.setTransform(1, 0, 0, 1, 0, 0); pen.fillStyle = '#243640'; pen.fillRect(0, 0, c.width, c.height);
  pen.translate(DIAL * k / 2, DIAL * k * .6); pen.rotate(-yaw); pen.scale(px * k, px * k); pen.translate(-at.x, -at.z);
  pen.fillStyle = '#39444b'; pen.fill(map.land, 'evenodd'); pen.lineCap = pen.lineJoin = 'round'; pen.strokeStyle = '#8d989e';
  const r = DIAL * .65 / px, done = new Set();
  for (let i = Math.floor((at.x - r) / CELL); i <= (at.x + r) / CELL; i++) for (let j = Math.floor((at.z - r) / CELL); j <= (at.z + r) / CELL; j++)
    for (const e of map.cells.get(i + ',' + j) ?? []) if (!done.has(e)) { done.add(e); pen.lineWidth = Math.max(e.width, 1.6 / px); pen.stroke(e.p); }
}

/* ---------- sound: made here, from noise and tones ---------- */
let audio = null;
function sound() {
  if (audio || !s.sound) return; const Audio = globalThis.AudioContext; if (!Audio) return;
  const a = new Audio(), out = a.createGain(); out.gain.value = 0; out.connect(a.destination);
  const noise = a.createBuffer(1, a.sampleRate * 2, a.sampleRate), d = noise.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  const band = (type, f, q) => { const n = a.createBufferSource(), b = a.createBiquadFilter(), g = a.createGain(); n.buffer = noise; n.loop = true; b.type = type; b.frequency.value = f; b.Q.value = q; g.gain.value = 0; n.connect(b).connect(g).connect(out); n.start(); return { b, g }; };
  const engine = a.createGain(), soft = a.createBiquadFilter(); engine.gain.value = 0; soft.type = 'lowpass'; soft.frequency.value = 300; engine.connect(soft).connect(out);
  const tones = [1, 2, 3.01, .5].map((k, i) => { const o = a.createOscillator(), g = a.createGain(); o.type = i ? 'triangle' : 'sawtooth'; g.gain.value = [.5, .35, .16, .5][i]; o.connect(g).connect(engine); o.start(); return [o, k]; });
  const beep = a.createGain(); beep.gain.value = 0; beep.connect(out); for (const f of [392, 494]) { const o = a.createOscillator(); o.type = 'square'; o.frequency.value = f; const g = a.createBiquadFilter(); g.type = 'lowpass'; g.frequency.value = 1500; o.connect(g).connect(beep); o.start(); }
  audio = { a, out, engine, soft, tones, beep, road: band('lowpass', 420, .4), air: band('bandpass', 900, .5), tyres: band('bandpass', 1900, 6), thud: band('lowpass', 160, .7), gear: 1, revs: 0 };
}
addEventListener('pointerdown', sound); addEventListener('keydown', sound);
function horn(on) { if (audio) audio.beep.gain.setTargetAtTime(on ? .09 : 0, audio.a.currentTime, .012); }
let before = 0;
function hear(dt) {
  if (!audio) return; const t = audio.a.currentTime, to = (p, v, k = .06) => p.setTargetAtTime(v, t, k), v = Math.abs(car.speed), quiet = open || !s.sound || document.hidden;
  if (audio.a.state === 'suspended' && !quiet) audio.a.resume(); to(audio.out.gain, quiet ? 0 : .8, .05);
  const TOP = [0, 6.5, 12, 19, 28, 60]; if (v > TOP[audio.gear] && audio.gear < 5) audio.gear++; else if (audio.gear > 1 && v < TOP[audio.gear - 1] * .72) audio.gear--;
  const goal = clamp(.18 + .82 * v / TOP[audio.gear] + car.effort * .12, .18, 1.1); audio.revs += (goal - audio.revs) * (1 - Math.exp(-dt / .12));
  const f = 26 + audio.revs * 82; for (const [o, k] of audio.tones) to(o.frequency, f * k, .03);
  to(audio.engine.gain, .035 + car.effort * .09); to(audio.soft.frequency, 160 + audio.revs * 420 + car.effort * 500);
  to(audio.road.g.gain, Math.min(.3, v * .013)); to(audio.air.g.gain, Math.min(.06, v * v * .00009));
  const slip = Math.abs(P.me.v) > 1.2 || car.skid || car.braking > .85 && v > 6 ? clamp(v / 12, 0, 1) * .05 : 0; to(audio.tyres.g.gain, slip, .03);
  const jolt = Math.abs(car.speed - before) / Math.max(dt, .004); before = car.speed; if (jolt > 45) { audio.thud.g.gain.setValueAtTime(Math.min(1.6, jolt / 120), t); audio.thud.g.gain.setTargetAtTime(0, t + .02, .09); }
}

/* ---------- on screen ---------- */
const make = (tag, cls, ...kids) => { const n = document.createElement(tag); if (cls) n.className = cls; n.append(...kids); return n; };
const plots = globalThis.PLOTS({ shown: () => s.plots, room: () => (s.minimap ? 250 : 26) + (s.text ? 60 : 0) });
function build() {
  const root = ui.root = make('div', 'drive'), dial = make('div', 'dial'), canvas = make('canvas'); pen = canvas.getContext('2d'); dial.append(canvas);
  dial.insertAdjacentHTML('beforeend', '<svg viewBox="0 0 18 20"><path d="M9 0 18 20 9 15.5 0 20Z"/></svg>');
  ui.street = make('strong'); ui.place = make('span'); ui.line = make('div', 'line', ui.street, ui.place); ui.speed = make('b', '', '0');
  ui.tell = make('div', 'tell'); ui.tell.setAttribute('role', 'status');
  const menu = make('button', 'menu', 'Settings'); menu.type = 'button'; menu.onclick = () => show(true);
  root.append(make('div', 'here', dial, ui.line, plots.canvas()), make('div', 'pace', ui.speed, make('span', '', 'mph')), menu, ui.tell);
  ui.pause = make('div', 'pause'); ui.pause.setAttribute('role', 'dialog'); ui.pause.setAttribute('aria-label', 'Settings'); root.append(ui.pause); document.body.append(root); dress();
}
let said = 0;
function tell(words) { ui.tell.textContent = words; ui.tell.classList.add('on'); clearTimeout(said); said = setTimeout(() => ui.tell.classList.remove('on'), 3500); }
function dress() { const c = ui.root.classList; for (const k of ['text', 'speed', 'minimap', 'plots']) c.toggle('no-' + k, !s[k]); plots.fit(); }
function set(key, value) {
  s[key] = value; write('drive.settings', s);
  if (key === 'vehicle') { city.choose(value).catch(e => console.error('the car did not load', e)); view.fresh = true; } if (key === 'camera') view.fresh = true; if (key === 'hour') city.hour(value); if (key === 'sound') sound();
  dress(); draw();
}
function remember() { const { at, yaw } = car, { street, place } = ctx.world.whereabouts(at.x, at.z); write('drive.where', { x: at.x, z: at.z, yaw, street, place }); }

/* ---------- the settings screen ---------- */
const draw = () => { for (const f of redraw) f(); };
function pick(label, options, get, put) {
  const group = make('div', 'picks'); group.setAttribute('role', 'radiogroup'); group.setAttribute('aria-label', label);
  for (const [value, text] of options) { const b = make('button', '', text); b.type = 'button'; b.setAttribute('role', 'radio'); b.onclick = () => put(value); group.append(b); redraw.push(() => b.setAttribute('aria-checked', String(get() === value))); }
  return make('div', 'row', make('span', '', label), group);
}
const choice = (label, key, options) => pick(label, Object.entries(options), () => s[key], v => set(key, v)), ONOFF = [[true, 'On'], [false, 'Off']];
const toggle = (label, key) => pick(label, ONOFF, () => !!s[key], v => set(key, v));
let picker = null;
function fill() {
  redraw = [];
  const part = (title, ...rows) => make('section', '', make('h3', '', title), ...rows), clock = h => `${Math.floor(h) % 12 || 12}:${String(Math.round(h % 1 * 60)).padStart(2, '0')} ${h < 12 ? 'am' : 'pm'}`;
  const time = make('input'), says = make('output'); Object.assign(time, { type: 'range', min: 5, max: 23, step: .25, value: s.hour, id: 'hour' }); time.oninput = () => { says.textContent = clock(+time.value); }; time.onchange = () => set('hour', +time.value); says.textContent = clock(s.hour);
  const label = make('label', '', 'Time of day'); label.htmlFor = 'hour';
  const again = make('button', 'go', 'Reload to apply'); again.type = 'button'; again.onclick = () => { remember(); location.reload(); }; redraw.push(() => { again.hidden = !['graphics', 'traffic'].some(k => s[k] !== booted[k]); });
  const pots = make('div', 'cab-paint', ...Object.entries(GARAGE.PAINTS).map(([k, c]) => { const b = make('button'); b.type = 'button'; b.title = k; b.setAttribute('aria-label', 'Paint: ' + k); b.style.background = `rgb(${c.map(x => Math.round(255 * x ** (1 / 2.2))).join()})`; b.onclick = () => set('paint', k); redraw.push(() => b.setAttribute('aria-pressed', String(s.paint === k))); return b; }));
  const paint = make('div', 'row', make('span', '', 'Paint'), pots); redraw.push(() => { paint.hidden = !GARAGE.VEHICLES[s.vehicle].paint; });
  const places = make('div', 'places', ...Object.entries(city.places).map(([name, to]) => { const b = make('button', '', name); b.type = 'button'; b.onclick = () => { go_to(to); show(false); tell(name); }; return b; }));
  const keys = make('dl', 'deeds', ...KEYS.flatMap(([k, what]) => [make('dt', '', ...k.map(x => make('kbd', '', x))), make('dd', '', what)]));
  const full = document.fullscreenEnabled ? [pick('Full screen', ONOFF, () => !!document.fullscreenElement, v => (v ? document.documentElement.requestFullscreen() : document.exitFullscreen()).catch(() => {}))] : [];
  const resume = make('button', 'at', 'Resume', make('small', '', 'Esc')); resume.type = 'button'; resume.onclick = () => show(false); ui.resume = resume;
  picker ??= globalThis.PICKER(GARAGE.picker(() => GARAGE.PAINTS[s.paint]));
  ui.pause.replaceChildren(make('nav', '', make('h2', '', city.title), resume), make('div', 'cab-page',
    make('div', '', part('Drive', picker(GARAGE.VEHICLES, () => s.vehicle, v => set('vehicle', v), redraw), paint, choice('Camera', 'camera', CAMERAS), make('div', 'row', label, make('div', 'time', time, says)))),
    make('div', '', part('Go to', places), part('Speed and memory', choice('Graphics', 'graphics', { fast: 'Fast', balanced: 'Balanced', best: 'Best' }), choice('Traffic', 'traffic', { light: 'Light', normal: 'Normal', busy: 'Busy' }), again),
      part('Sound and screen', toggle('Sound', 'sound'), toggle('Street names', 'text'), toggle('Speedometer', 'speed'), toggle('Minimap', 'minimap'), toggle('Driving plots', 'plots'), choice('Minimap zoom', 'zoom', { close: 'Close', medium: 'Medium', wide: 'Wide' }), ...full)),
    make('div', '', part('Controls', keys))));
  draw();
}
function show(on) {
  if (open === on) return; open = on; down.clear(); if (on) fill(); ui.root.classList.toggle('open', on); ui.pause.classList.toggle('open', on);
  if (on) ui.resume.focus({ preventScroll: true }); else { ui.pause.replaceChildren(); document.activeElement?.blur?.(); }
}
document.addEventListener('fullscreenchange', draw);

/* ---------- the loading screen: where you are going, and how far along it is ---------- */
function cover() {
  const at = was ?? {}, title = at.street || at.place || B.city.title, under = title === at.place || title === B.city.title ? '' : at.place ?? '', bar = make('b'), box = make('div', 'cover', make('div', '', make('strong', '', title), make('span', '', under), make('i', '', bar)));
  document.body.append(box); return { box, part: x => { bar.style.transform = `scaleX(${clamp(x, 0, 1)})`; } };
}

/* ---------- once a picture ---------- */
let named = 0, saved = 0;
B.frame = dt => {
  if (!ready) return; hear(dt); if (open) return;
  draw_map(); plots.draw(); ui.speed.textContent = Math.round(Math.abs(car.speed) * 2.237);
  if ((named += dt) > .3) { named = 0; const { street, place } = ctx.world.whereabouts(car.at.x, car.at.z); if (street) ui.street.textContent = street; ui.place.textContent = place ?? ''; }
  if ((saved += dt) > 2) { saved = 0; remember(); }
};
addEventListener('DOMContentLoaded', async () => {
  city = B.city; document.title = city.title; if (!GARAGE.VEHICLES[s.vehicle]) s.vehicle = B.vehicle = DEFAULTS.vehicle;
  const c = cover(), begun = performance.now(); const tick = setInterval(() => c.part(1 - Math.exp(-(performance.now() - begun) / 5000)), 200);
  try {
    ({ ctx } = await city.open()); car = P.car; build(); looking(ctx.canvas); load_map().catch(e => console.error('no minimap', e));
    if (s.hour !== DEFAULTS.hour) city.hour(s.hour);
    ready = true; c.part(1); await wait(150); c.box.classList.add('gone'); setTimeout(() => c.box.remove(), 700); if (!was) tell('W to drive, Esc for settings');
  } catch (e) { console.error(e); c.box.querySelector('span').textContent = 'The city did not load: ' + e.message + '. Reload the page to try again.'; }
  clearInterval(tick);
});
B.set = set; B.settings = s;
})();
