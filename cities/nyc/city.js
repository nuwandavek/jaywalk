/* New York: what shared/bench.js (a program drives), shared/play.js (a person drives) and the patched game (build.py) need to know.
   The game calls CABX.*; CABX calls CABLIB() and CABSET(), which build.py puts into the game. With ?bike in the address it is the original bike ride. */
(() => {
const B = globalThis.CABBENCH ?? globalThis.CABPLAY, CAB = globalThis.CAB = !!B;
document.documentElement.classList.toggle('cab', CAB);
/* ---------- what is only here ---------- */
/* metres: close = full detail, middle = simple buildings, props = scale of street-object distances (210 is normal) */
const REACH = { near: { close: 120, middle: 280, props: 210 }, medium: { close: 140, middle: 440, props: 230 }, far: { close: 170, middle: 640, props: 250 } };
const ROOM = { near: .7, medium: .8, far: 1 };
const HOME = { x: -386.8, z: -1332.2, yaw: 1.37, street: 'Perry Street', place: 'West Village' };
B?.setup?.({ title: 'New York', home: HOME, traffic: { light: { cars: 30, people: 70 }, normal: { cars: 70, people: 200 }, busy: { cars: 140, people: 400 } }, defaults: { graphics: 'fast' }, hours: [0, 23.75], more: [
  { key: 'distance', label: 'Distance', part: 'speed', first: 'near', of: { near: 'Near', medium: 'Medium', far: 'Far' }, reload: true },
  { key: 'intro', label: 'Opening flight', part: 'speed', first: false, reload: true },
  { key: 'voices', label: 'Dialogue', part: 'screen', first: true }] });
if (globalThis.CABBENCH) B.settings = { vehicle: B.vehicle, distance: 'near', graphics: B.graphics ?? 'fast', intro: false, sound: false, voices: false };
const s = B?.settings ?? {}, booted = { ...s }, query = new URLSearchParams(location.search);
const SEEN = 125, TINY = /^(warm|shop\.steps|litter|falling)/;         // cones, crates, benches... show from at least this far
/* walk-in shop interiors are no use to a driver (about 400 MB); with Near, the distant city (about 250 MB) waits until the big map is first opened */
const unused = () => ['rooms', 'rider.body', 'rider.motion', ...(booted.distance !== 'near' || booted.intro ? [] : ['far'])];
let ctx = null, garage = null, mine = null, rows = null, drawn = null;
const layers = (mesh, casts) => { mesh.layers.disableAll(); mesh.layers.enable(0); if (casts) { mesh.layers.enable(1); mesh.layers.enable(2); } };
/* our car, as the shared garage draws it */
async function choose(name) {
  GARAGE.fit(name); globalThis.CABSET(X.spec());
  garage ??= GARAGE.open(X.kit(ctx.scene), [name]);
  await (await garage).learn(name); if (B.vehicle !== name) return;
  if (mine) ctx.scene.remove(mine.root); mine = (await garage).car(name); mine.root.visible = false; rows ??= (await garage).row();
}
const X = globalThis.CABX = {
  s, get car() { return mine; },
  spec() { const [length, width, height, front, rear] = GARAGE.VEHICLES[B.vehicle].size; GARAGE.fit(B.vehicle); return { front, rear, body: { radius: width * .48, ends: length / 2 - width * .48 }, half: [length / 2, width / 2, height] }; },
  kit: scene => ({ ...globalThis.CABLIB(), scene, layers }),
  stock: async (models, wanted) => (await garage).stock(models, wanted),
  row: () => rows,                                                      // draws the garage's cars in the traffic
  plain: CAB && !s.intro,                                               // go straight to the street, without waiting for the loading picture
  tier: () => query.get('q') ?? { fast: 'low', balanced: 'standard', best: 'high' }[booted.graphics] ?? 'low',
  quality: q => CAB && q.tier !== 'phone' ? Object.assign(q, REACH[s.distance], B.amount) : q,
  /* the game reserves its city memory once, up front: reserve less when less is shown. Shapes and words stay whole: they fill up while driving, and enlarging them on the way costs a hiccup */
  room(full) { if (!CAB) return full; const out = { ...full }; for (const n of ['vertices', 'triangles', 'view', 'shadow']) out[n] = Math.round(full[n] * ROOM[booted.distance]); return out; },
  workers: n => CAB && booted.distance === 'near' ? Math.min(n, 4) : n,
  /* keep the simplest version of a street object until SEEN, instead of dropping it at 25-55 m */
  reach(name, levels) { const last = levels?.at?.(-1); return !CAB || !last || last.to < 20 || last.to >= SEEN || TINY.test(name) ? levels : [...levels.slice(0, -1), { ...last, to: SEEN }]; },
  /* start where you left off, without the flight over the city */
  options(t) { const { x, z, yaw } = B.start ?? HOME; return [s.intro ? null : { x, z, yaw }, { ...t, get: k => k === 'ride' && !s.intro ? 'back' : k === 'no' ? [t.get(k), ...unused()].filter(Boolean).join() : t.get(k) }]; },
  progress: part => B?.progress?.(part),
  start(e) { if (!CAB) return; X.ctx = ctx = e; choose(B.vehicle).catch(e => console.error('the car did not load', e)); },
  /* once a picture, with the place of the car between two steps */
  frame(Q, on) {
    drawn = Q;
    mine?.set({ at: Q.at, turn: Q.turn, steer: Q.steer, rolled: Q.wheelFront * X.rolls, brake: +(ctx.rider.braking > .1), night: ctx.sky.night ?? 0, paint: B.paint ?? GARAGE.PAINTS.silver, seen: on && B.outside !== false });
  },
};
if (!CAB) return;

/* ---------- a person drives ---------- */
if (B.live) {
  const STREETS = () => globalThis.CABBENCH_STREETS, NONE = new Set(), P = globalThis.CABPHYS; let flying = false, ready = false;
  globalThis.__director = { frame(dt) { if (!ready || flying) return ready && B.frame(dt); B.camera(ctx.camera, dt); B.frame(dt); } };
  const words = () => document.documentElement.classList.toggle('no-voices', !s.voices);
  words();
  B.city = {
    veil: true, choose,
    async open() {
      for (let i = 0; !(mine && P.car && B.brain && (s.intro || ctx.rider.state === 'riding') && document.querySelector('#loading.gone, #cover.gone') || i > 60 && mine && P.car && B.brain && !document.getElementById('cover')); i++) { if (i > 2400) throw Error('the city did not finish loading'); await B.wait(50); }
      ctx.canvas = document.getElementById('view'); flying = ctx.rider.state !== 'riding'; ctx.bus.on('map.fly', ({ phase }) => { flying = phase !== 'street'; }); ready = true;
      return { ctx, P };
    },
    pose: () => drawn, away: () => flying,
    pause(on) { ctx.clock.paused = on; },
    hour(h) { ctx.sky.hour = h; ctx.bus.send('hour', h); },
    there() { const block = STREETS()?.missing(35, NONE); return !block || block === 'news'; },
    road: (x, z, yaw) => B.brain.road(x, z, yaw),
    jumped: to => ctx.bus.send('jump', to),
    sound(on) { ctx.bus.send('mute', !on); if (on) ctx.bus.send('gesture', undefined); },
    horn: () => ctx.bus.send('bell', undefined),
    changed(key, value) { if (key === 'distance') Object.assign(ctx.quality, REACH[value]); if (key === 'voices') words(); },
    extras: [{ name: 'City map', open: () => ctx.bus.send('map.open', undefined) }, { name: 'Credits', open: () => globalThis.CABCREDITS() }],
    places: {
      'Perry Street': HOME,
      'Times Square': { x: 1073.0, z: -3626.3, yaw: -2.631 },
      'Flatiron': { x: 614.5, z: -1549.4, yaw: -2.646 },
      '5th Avenue, Midtown': { x: 1858.2, z: -3845.9, yaw: -2.658 },
      'Central Park West': { x: 1582.6, z: -5137.8, yaw: .507 },
      'Park Avenue': { x: 1550.0, z: -2599.2, yaw: .497 },
      'Harlem, 125th Street': { x: 3302.2, z: -10483.8, yaw: -.628 },
      'Broadway, SoHo': { x: 26.3, z: 185.3, yaw: -2.574 },
      'Canal Street': { x: -887.1, z: -190.1, yaw: 1.696 },
      'Brooklyn Bridge': { x: -294.8, z: 1268.8, yaw: -1.945 },
      'The Battery': { x: -1332.2, z: 2006.2, yaw: .27 },
      'FDR Drive': { x: -1344.8, z: 2016.5, yaw: .275 },
    },
  };
  return;
}

/* ---------- a program drives ---------- */
const wantsPeople = B.people > 0, wait = B.wait;

/* the game's random numbers, by name, so that a stream can start again */
const streams = {};
B.random = (name, make) => { streams[name] = { make, next: make() }; return () => streams[name].next(); };

/* ---------- the browser's clock is held between ticks, so nothing moves unless told to ---------- */
const raf = window.requestAnimationFrame.bind(window), clock = performance.now.bind(performance);
let stepping = false, held = false;
function hold() {
  held = true;
  /* a step waits for the next frame of the screen; there is no screen here, so it may go on at once */
  const soon = new MessageChannel(), next = []; soon.port1.onmessage = () => next.shift()();
  window.requestAnimationFrame = f => { if (stepping) { next.push(() => f(clock())); soon.port2.postMessage(0); } return 0; };
}
async function draw(dt) {
  /* time stands still while a step is worked out: jobs that stop "after 2 ms" would end differently each run */
  const t = clock(); stepping = true; performance.now = () => t;
  try { await globalThis.__fw.step(dt); } finally { stepping = false; delete performance.now; }
}

/* ---------- drawing ---------- */
let eye = null;
B.eye = real => eye ??= new real.constructor();
globalThis.__director = { frame() { if (ctx) B.follow(eye ? [ctx.camera, eye] : [ctx.camera]); } };
/* what was seen last, for smoothing edges, for telling what moves, and for the exposure */
function remember() {
  const p = ctx.picture, { gather: g, meter: m } = p, a = B.motion, near = g.near;
  return { pictures: g.pictures, turn: g.turn, known: g.sizes.known.value, squares: near?.squares, nturn: near?.turn, cells: m.cells, mturn: m.turn, settle: m.settle, clock: p.clock,
    now: a.now, was: a.was, past: a.past, frame: a.frame, view: B.mirror.view.value };
}
function recall(o) {
  const p = ctx.picture, { gather: g, meter: m } = p, a = B.motion, near = g.near;
  g.pictures = o.pictures; g.turn = o.turn; g.sizes.known.value = o.known; if (near) { near.squares = o.squares; near.turn = o.nturn; }
  m.cells = o.cells; m.turn = o.mturn; m.settle = o.settle; m.now.value = o.cells[o.mturn].texture; p.clock = o.clock;
  a.now = o.now; a.was = o.was; a.past = o.past; a.frame = o.frame; B.mirror.view.value = o.view;
}
function blank() {
  const o = remember(), M = o.now.constructor, twin = t => t.clone();
  return { ...o, pictures: o.pictures.map(twin), turn: 0, known: 0, squares: o.squares?.map(twin), nturn: 0, cells: o.cells.map(twin), mturn: 0, settle: 5, clock: -1,
    now: new M(), was: new M(), past: new WeakMap(), frame: 0, view: new M(), fresh: true };
}
/* mirrors show parts of the last picture: keep that picture too */
function mirrors(o, back) {
  if (!ctx.quality.reflections) return;
  const { device } = ctx.renderer.backend, real = ctx.renderer.backend.get(B.mirrored.texture).texture; if (!real) return;
  const size = [real.width, real.height];
  if (back && !o.mirror) return;
  o.mirror ??= device.createTexture({ size, format: real.format, usage: GPUTextureUsage.COPY_SRC | GPUTextureUsage.COPY_DST });
  const work = device.createCommandEncoder(); work.copyTextureToTexture({ texture: back ? o.mirror : real }, { texture: back ? real : o.mirror }, size); device.queue.submit([work.finish()]);
}
let frame = 0;
function paint(v, draw, views) {
  const p = ctx.picture, { clock } = ctx, dark = p.finish?.vignette, shade = dark?.value;
  if (v === views[0]) frame = clock.frame; else clock.frame = frame;               // one moment, however many pictures
  B.trees?.(ctx.camera); B.blocks?.ready();
  v.memory ??= blank(); recall(v.memory); mirrors(v.memory, true);
  /* the parts of one fisheye picture: the first one sets the exposure for all, and the corners are not darkened */
  const lead = views.find(o => o.n === v.n);
  if (v !== lead) { p.meter.cells = lead.memory.cells; p.meter.turn = lead.memory.mturn; p.meter.now.value = p.meter.cells[p.meter.turn].texture; p.meter.draw = () => {}; }
  if (dark && v.camera.lens === 'fisheye') dark.value = 0;
  if (v.memory.fresh) p.cutting = true;
  try { draw(); } finally { delete p.meter.draw; if (dark) dark.value = shade; }
  v.memory = { ...remember(), mirror: v.memory.mirror }; mirrors(v.memory, false);
}

/* streets still on their way: wait, or the car could drive into an empty block */
B.sure = 105;                      // up to here streets are always in full detail; beyond, that depends on how fast they load and fade
const NEAR = 200;                 // nobody further away than this has a say
const gaveUp = new Set();
async function ready(full) {
  const near = globalThis.CABBENCH_STREETS;
  for (let i = 0; i < 900; i++) {
    if ((full ? near.settled(NEAR) : !near.missing(NEAR, gaveUp)) && (!B.crowd || !wantsPeople || B.crowd.idle())) return i;      // and the crowd knows about them
    if (i > 700 && near.arrived(130) || i > 850) {                        // a block that will not come: go on without it, and say so
      const key = near.missing(NEAR, gaveUp); gaveUp.add(key); B.tell({ type: 'missing_street', block: key, t: B.time }); return i;
    }
    await draw(0); await wait(3);
  }
  throw Error('the streets around the car did not load');
}
/* loading takes a different course each time: place the crowd once more, from the same numbers */
async function fresh() {
  const crowd = B.crowd; if (crowd) { crowd.again(); crowd.sorted(); streams.crowd.next = streams.crowd.make(); }
  for (let i = 0; i < 60 && !(i > 3 && (!crowd || crowd.ready())); i++) { await draw(0); await wait(3); }
  B.smooth?.forget?.();                                                  // and forget what was seen while loading
}
/* parked cars belong to the streets: seven numbers each */
function parked(x, z, far) {
  const out = [];
  for (const { cars: c } of CABPHYS.tiles.values()) if (c) for (let i = 0; i < c.length; i += 7) if (Math.abs(c[i] - x) + Math.abs(c[i + 1] - z) <= far)
    out.push({ key: `${c[i]},${c[i + 1]}`, x: c[i], z: c[i + 1], yaw: Math.atan2(c[i + 2], -c[i + 3]), length: 2 * c[i + 5], width: 2 * c[i + 4], height: c[i + 6] });
  return out;
}
async function open() {
  for (let i = 0; ; i++) {
    const w = globalThis.__fw;
    if (w?.ready !== undefined && mine && globalThis.CABPHYS?.car && B.traffic?.graph && w.ctx.rider.state === 'riding' && (!B.cars || B.traffic.runners().some(r => r.live)) && CABPHYS.tiles.size && !w.waiting().length) break;
    if (i > 1200) throw Error('the city did not finish loading');
    await wait(50);
  }
  /* the crowd comes last: wait until everybody has a place */
  const crowd = () => globalThis.__fw.ctx.movers.all.filter(m => m.kind === 'person' && m.x < 1e5).length;
  for (let i = 0, last = -1, same = 0; wantsPeople && i < 400 && same < 12; i++) { const n = crowd(); same = n && n === last ? same + 1 : 0; last = n; await wait(50); }
  ctx = globalThis.__fw.ctx;
  await wait(300); hold(); await wait(50);
  return { ctx, P: CABPHYS };
}
B.city = {
  open, fresh, paint, parked, step: draw,
  async ready(full) { await ready(full); if (!full) B.crowd?.sorted(); },
  cut() { ctx.picture.cut(); },
  depth() { const { x, y } = ctx.picture.gather.sizes.jitter.value; return { texture: ctx.renderer.backend.get(B.depth).texture, jitter: [x, y] }; },
  start() { ctx.clock.paused = false; },
  hour(h) { ctx.sky.hour = h; ctx.bus.send('hour', h); },
};
})();
