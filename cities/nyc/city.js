/* New York for the test bench: what shared/bench.js needs to know about this game. */
(() => {
const B = globalThis.CABBENCH; if (!B) return;
B.settings = { vehicle: B.vehicle, camera: 'chase', distance: 'near', graphics: B.graphics ?? 'fast', traffic: 'normal', paint: 'silver',
  intro: false, sound: false, voices: false, text: false, speed: false, minimap: false, plots: false };
const wantsPeople = B.people > 0, wait = B.wait;
let ctx;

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
  B.life.again();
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
    if (w?.ready !== undefined && globalThis.CABX.car && globalThis.CABPHYS?.car && B.traffic?.graph && w.ctx.rider.state === 'riding' && B.traffic.runners().some(r => r.live) && CABPHYS.tiles.size && !w.waiting().length) break;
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
