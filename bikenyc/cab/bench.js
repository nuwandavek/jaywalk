/* The test bench: lets a program drive the game step by step. Only active when the page is opened with ?bench=...
   (the Python side, nyc/, does that). It is the same city, traffic and physics as the playable game; what differs:
   the clock waits for tick(), the car is steered by the program, a camera on the car takes the picture,
   and scripted cars and people can be added.
   In the car's frame: x = metres ahead, y = metres to the right, angles grow to the right (as in CARLA). */
(() => {
const asked = new URLSearchParams(location.search).get('bench');
if (!asked) return;
const B = globalThis.CABBENCH = JSON.parse(asked); B.frame = 0;      // { socket, seed, start: {x, z, yaw}, vehicle, cars, people, hour }
B.settings = { vehicle: B.vehicle, camera: 'chase', distance: 'near', graphics: B.graphics ?? 'fast', traffic: 'normal', paint: 'silver',
  intro: false, sound: false, voices: false, text: false, speed: false, minimap: false, plots: false };

const wantsPeople = B.people > 0, amount = { cars: B.cars, people: B.people };
B.amount = amount;
/* the game's random numbers, by name, so that a stream can start again */
const streams = {};
B.random = (name, make) => { streams[name] = { make, next: make() }; return () => streams[name].next(); };
const clamp = (x, a, b) => x < a ? a : x > b ? b : x, wrap = a => a - 2 * Math.PI * Math.round(a / (2 * Math.PI));
const wait = ms => new Promise(r => setTimeout(r, ms));
let ctx, P, car, socket, events = [], actors = [], route = null, camera = null, picture = null, canvas = null, pen = null, walkers = [];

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
/* the picture has to be copied right after it is drawn, before the browser shows it */
B.drawn = () => { if (picture === 'wanted') picture = direct ? direct() : createImageBitmap(canvas); };

/* ---------- the picture's way to Python: a small program on the graphics card packs it as RGB, and it is written
   into a file that Python reads. The file stays in memory; nothing is squeezed or sent through a connection. ---------- */
let direct = null;
const configure = globalThis.GPUCanvasContext?.prototype.configure;
if (configure) GPUCanvasContext.prototype.configure = function (o) { return configure.call(this, { ...o, usage: (o.usage ?? GPUTextureUsage.RENDER_ATTACHMENT) | GPUTextureUsage.TEXTURE_BINDING }); };
async function shortcut([w, h]) {
  const device = ctx.renderer.backend?.device, gpu = device && canvas.getContext('webgpu');
  if (!gpu || !navigator.storage?.getDirectory) return null;
  const bytes = w * h * 3, room = Math.ceil(w * h / 4) * 12;
  const packed = device.createBuffer({ size: room, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC });
  const near = device.createBuffer({ size: room, usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST });
  const module = device.createShaderModule({ code: `
    @group(0) @binding(0) var seen: texture_2d<f32>;
    @group(0) @binding(1) var<storage, read_write> packed: array<u32>;
    fn rgb(i: u32) -> u32 { return pack4x8unorm(vec4f(textureLoad(seen, vec2u(i % ${w}u, min(i / ${w}u, ${h - 1}u)), 0).rgb, 0)); }
    @compute @workgroup_size(64) fn main(@builtin(global_invocation_id) id: vec3u) {
      let i = id.x; if (i >= ${room / 12}u) { return; }
      let a = rgb(i * 4u); let b = rgb(i * 4u + 1u); let c = rgb(i * 4u + 2u); let d = rgb(i * 4u + 3u);
      packed[i * 3u] = a | (b << 24u); packed[i * 3u + 1u] = (b >> 8u) | (c << 16u); packed[i * 3u + 2u] = (c >> 16u) | (d << 8u);
    }` });
  const pipeline = await device.createComputePipelineAsync({ layout: 'auto', compute: { module, entryPoint: 'main' } });
  const clerk = new Worker(URL.createObjectURL(new Blob([`let file;
    onmessage = async ({ data }) => {
      try {
        if (data.open) { file = await (await (await navigator.storage.getDirectory()).getFileHandle('picture', { create: true })).createSyncAccessHandle(); file.truncate(data.open); file.flush(); postMessage(null); }
        else { if (file.write(data, { at: 0 }) !== data.byteLength) throw Error('the picture could not be written'); postMessage(data, [data]); }
      } catch (e) { postMessage({ error: String(e) }); }
    }`])));
  const ask = (what, move = []) => new Promise((yes, no) => {
    clerk.onmessage = ({ data }) => data?.error ? no(Error(data.error)) : yes(data);
    clerk.onerror = e => no(Error(e.message)); clerk.postMessage(what, move);
  });
  await ask({ open: bytes });
  let sheet = new ArrayBuffer(bytes);
  return () => {
    const work = device.createCommandEncoder(), pass = work.beginComputePass();
    pass.setPipeline(pipeline);
    pass.setBindGroup(0, device.createBindGroup({ layout: pipeline.getBindGroupLayout(0), entries: [{ binding: 0, resource: gpu.getCurrentTexture().createView() }, { binding: 1, resource: { buffer: packed } }] }));
    pass.dispatchWorkgroups(Math.ceil(room / 12 / 64)); pass.end();
    work.copyBufferToBuffer(packed, 0, near, 0, room); device.queue.submit([work.finish()]);
    return (async () => {
      await near.mapAsync(GPUMapMode.READ); new Uint8Array(sheet).set(new Uint8Array(near.getMappedRange(), 0, bytes)); near.unmap();
      sheet = await ask(sheet, [sheet]); return 'file';
    })();
  };
}
/* streets still on their way: wait, or the car could drive into an empty block */
B.sure = 105;                      // up to here streets are always in full detail; beyond, that depends on how fast they load and fade
const NEAR = 200;                 // nobody further away than this has a say
const gaveUp = new Set();
async function streets(full) {
  const near = globalThis.CABBENCH_STREETS;
  for (let i = 0; i < 900; i++) {
    if ((full ? near.settled(NEAR) : !near.missing(NEAR, gaveUp)) && (!B.crowd || !wantsPeople || B.crowd.idle())) return i;      // and the crowd knows about them
    if (i > 700 && near.arrived(130) || i > 850) {                        // a block that will not come: go on without it, and say so
      const key = near.missing(NEAR, gaveUp); gaveUp.add(key); events.push({ type: 'missing_street', block: key, t: B.time }); return i;
    }
    await draw(0); await wait(3);
  }
  throw Error('the streets around the car did not load');
}

/* ---------- the camera on the car ---------- */
globalThis.__director = { frame() {
  if (!camera || !car) return;
  const { at, yaw, pitch } = ctx.rider, c = ctx.camera, { forward, right, up } = camera;
  const s = Math.sin(yaw), k = Math.cos(yaw), y = at.y + up * Math.cos(pitch) + forward * Math.sin(pitch);
  c.position.set(at.x + s * forward + k * right, y, at.z - k * forward + s * right);
  c.rotation.set(pitch + camera.pitch, -(yaw + camera.yaw), 0, 'YXZ');
  if (c.fov !== camera.fov) { c.fov = camera.fov; c.updateProjectionMatrix(); }
  c.updateMatrixWorld();
} };

/* ---------- the route: a line of points, one per metre, through the game's own traffic lanes ---------- */
function plan({ metres, turns = [] }) {
  const { lanes, graph } = B.traffic, near = [], at = { x: 0, y: 0, z: 0, yaw: 0, piece: 0 };
  let first = null, best = 1e9, s0 = 0;
  for (let i = 0, n = graph.within(car.at.x, car.at.z, 25, near); i < n; i++) for (const lane of lanes.of(near[i])) {
    if (lane.use !== 'car') continue;
    for (let s = 0; s <= lane.length; s += 1) {
      at.piece = 0; lane.path.at(s, 0, at);
      const d = Math.hypot(at.x - car.at.x, at.z - car.at.z) + 20 * Math.abs(wrap(at.yaw - car.yaw));
      if (d < best) { best = d; first = lane; s0 = s; }
    }
  }
  if (!first) throw Error('no traffic lane at the start');
  const pieces = [], points = [], wanted = [...turns];
  let piece = first, s = s0, total = 0;
  while (piece && total < metres + 90) {
    pieces.push({ piece, from: total - s });
    for (; s < piece.length; s++) { at.piece = 0; piece.path.at(s, 0, at); points.push([at.x, at.z, at.yaw, piece.bend ? 5 : piece.speed]); total = points.length; }
    s -= piece.length;
    if (piece.bend) { piece = piece.after; continue; }
    const ways = lanes.onward(piece);
    if (!ways.length) break;
    const side = { left: -1, right: 1 }[wanted[0]] ?? 0, corner = w => Math.abs(w.turn) > .5 ? Math.sign(w.turn) : 0;
    const choice = ways.filter(w => corner(w) === side), any = ways.some(w => corner(w));
    if (wanted.length && choice.length && (side || any)) wanted.shift();
    piece = (choice.length ? choice : ways).reduce((a, b) => Math.abs(b.turn) < Math.abs(a.turn) ? b : a);
  }
  if (wanted.length) throw Error(`the route cannot turn ${wanted.join(', ')} within ${metres} m of the start`);
  for (const p of pieces) if (!p.piece.bend) {                          // where to stop for a red light
    const { piece } = p, node = graph.nodes[piece.to];
    if (node.signal) p.light = { at: p.from + piece.stop, end: p.from + piece.length, node: piece.to, edge: piece.edge.index };
  }
  route = { pieces, points, length: Math.min(metres, points.length - 2), done: 0, best: 0, side: 0, off: 0, driven: 0 };
}
/* metres along the route, from the last known place; and how far beside it */
function along(x, z, from) {
  let best = 1e9, s = from, side = 0;
  for (let i = Math.max(0, Math.floor(from) - 12); i < Math.min(route.points.length, from + 25); i++) {
    const [px, pz, yaw] = route.points[i], dx = x - px, dz = z - pz, d = dx * dx + dz * dz;
    if (d < best) { best = d; s = i + dx * Math.sin(yaw) - dz * Math.cos(yaw); side = dx * Math.cos(yaw) + dz * Math.sin(yaw); }
  }
  return [Math.max(0, s), side];
}
const colour = l => ({ go: 'green', amber: 'yellow', stop: 'red' })[B.traffic.signals.cars(l.node, l.edge)];

/* ---------- scripted cars: ordinary cars of the traffic, with their pedals and lane under our control ---------- */
function remove(near, x, z) { for (const r of B.traffic.runners()) if (r.live && !r.script && Math.hypot(r.x - x, r.z - z) < near) B.traffic.remove(r); }
function place(a) {
  const model = B.traffic.models.findIndex(m => m.name === (a.type === 'taxi' ? 'cab' : a.type));
  if (model < 0) throw Error(`no vehicle called "${a.type}"; there are: ${B.traffic.models.map(m => m.name).join(', ')}, person`);
  const s = route.done + a.ahead, i = route.pieces.findIndex((p, i) => (route.pieces[i + 1]?.from ?? 1e9) > s);
  /* not on a corner, and with some room to the end of the lane: try nearby places */
  for (const shift of [0, 3, -3, 6, -6, 10, -10, 15, -15, 22, 30, 40]) {
    for (let k = Math.max(0, i - 1); k <= Math.min(route.pieces.length - 1, i + 2); k++) {
      const { piece, from } = route.pieces[k], here = s + shift - from;
      if (piece.bend || here < 7 || here > piece.length - 4 || Math.abs(s + shift - route.done) < 9) continue;
      const [x, z] = route.points[Math.min(route.points.length - 1, Math.max(0, Math.round(s + shift)))];
      remove(14, x, z); ctx.movers.index();
      const runner = B.traffic.put(piece, here + B.traffic.models[model].front, model, false);
      if (!runner) continue;
      for (const p of route.pieces.slice(k + 1)) runner.route.push(p.piece);
      const speed = a.speed ?? 8;
      runner.haste = clamp(speed / piece.speed, .1, 2.2); runner.speed = a.do === 'parked' ? 0 : speed;
      runner.off = runner.offTo = { left: -3.2, right: 3.2 }[a.lane] ?? 0; runner.settle(); runner.keep(); runner.script = a; runner.changed = 5;
      B.traffic.ground(x - 1, z - 1, 2);
      a.keep = runner.off; a.mover = runner.mover; a.runner = runner;
      return;
    }
  }
  throw Error(`no room for a ${a.type} ${a.ahead} m ahead`);
}
/* called after the game's own driver has thought about its next move */
B.think = (runner, dt) => {
  const a = runner.script; runner.waited = 0; runner.offTo = a.keep; runner.changed = 5;       // changed: no lane changes of its own
  if (runner.speed > (a.speed ?? 8) && !a.active) runner.accelTo = Math.min(runner.accelTo, ((a.speed ?? 8) - runner.speed) * 1.5);
  if (a.do === 'parked') { runner.parked = 1e6; runner.accelTo = -3; return; }
  if (!a.active) return;
  if (a.do === 'brake_hard' || a.do === 'stop') {
    if (a.hold !== undefined && a.active > a.hold) { a.do = 'drive'; return; }
    runner.harsh = a.do === 'brake_hard'; runner.accelTo = runner.harsh ? -7.5 : -2.5; runner.braking = true;
  }
  if (a.do === 'cut_in') { a.keep = runner.offTo = 0; runner.signal = runner.off > .3 ? -1 : runner.off < -.3 ? 1 : 0; }
};

/* ---------- scripted people: somebody from the crowd is asked to walk here ---------- */
const spot = { y: 0, surface: '', kind: 'road', nx: 0, ny: 1, nz: 0 };
const kind = (x, z) => ctx.world.footing(x, z, car.at.y + .5, spot).kind;
function stand(a) {
  const way = a.side === 'left' ? -1 : 1, parked = [];
  for (const t of P.tiles.values()) if (t.cars) for (let i = 0; i < t.cars.length; i += 7) parked.push([t.cars[i], t.cars[i + 1]]);
  for (let shift = 0; shift < 30; shift = shift > 0 ? -shift : 1 - shift) {
    const s = Math.round(route.done + a.ahead + shift), p = route.points[s];
    if (!p || p[3] === 5) continue;
    const [x, z, yaw] = p, to = side => [x + Math.cos(yaw) * side, z + Math.sin(yaw) * side];
    const kerb = dir => { for (let d = 1.5; d < 20; d += .25) if (kind(...to(d * dir)) === 'walk') return d * dir + .7 * dir; return null; };
    const from = kerb(way), over = kerb(-way);
    if (from === null || over === null) continue;
    /* step out between parked cars, not through one */
    const clear = parked.every(([px, pz]) => { const dx = px - x, dz = pz - z; return Math.abs(dx * Math.sin(yaw) - dz * Math.cos(yaw)) > 3.2 || Math.abs(dx * Math.cos(yaw) + dz * Math.sin(yaw)) > 20; });
    if (!clear && Math.abs(shift) < 25) continue;
    const [ax, az] = to(from), [bx, bz] = to(over);
    Object.assign(a, { x: ax, z: az, tox: bx, toz: bz, facing: Math.atan2(bx - ax, -(bz - az)), walked: 0, far: Math.hypot(bx - ax, bz - az) });
    return;
  }
  throw Error(`no pavement on both sides ${a.ahead} m ahead`);
}
B.people = list => {
  walkers = list;
  for (const a of actors) {
    if (a.type !== 'person' || a.mover?.hit) { if (a.mover?.hit) a.down = true; continue; }
    if (a.down) continue;
    if (!a.walker) {
      if (Math.hypot(a.x - car.at.x, a.z - car.at.z) > 140) continue;
      a.walker = list.findLast(r => r.here && !r.part && !r.lent && !r.leader && !r.seat && !r.script && r.away > 45) ?? null;
      if (!a.walker) continue;
      a.walker.script = a; a.mover = a.walker.mover; for (const r of list) if (r.leader === a.walker) r.leader = null;
    }
    const r = a.walker, going = a.do === 'cross' && a.active && a.walked < a.far, speed = a.speed ?? 1.5;
    if (going) a.walked += speed * B.dt;
    const k = a.walked / a.far, x = a.x + (a.tox - a.x) * k, z = a.z + (a.toz - a.z) * k, y = ctx.world.footing(x, z, car.at.y + .5, spot).y;
    r.here = true; r.shown = 1; r.leaving = false; r.leader = null; r.seat = 0; r.doing = 0; r.look = r.plook = 0;
    r.pwalked = r.walked; if (going) r.walked += speed * B.dt;
    r.gait = r.pgait = +going; r.pace = going ? speed : 0;
    r.x = r.px = x; r.y = r.py = y; r.z = r.pz = z; r.yaw = r.pyaw = a.facing;
    Object.assign(a.mover, { x, y, z, yaw: a.facing, speed: r.pace });
  }
};

function spawn(a) {
  a = { do: 'drive', ahead: 30, ...a, id: actors.length + 1, active: 0 };
  if (a.type === 'person') { if (a.do === 'drive') a.do = 'cross'; stand(a); } else place(a);
  actors.push(a); return a.id;
}
/* has the moment come? when: { ego_within: metres } or { after: seconds }; nothing = straight away */
function triggers(dt) {
  for (const a of actors) {
    if (a.active) { a.active += dt; continue; }
    const w = a.when, at = a.mover ?? a;
    const gap = Math.hypot(at.x - car.at.x, at.z - car.at.z) - P.me.hl - (a.mover?.halfLength ?? .3);
    if (!w || gap < (w.ego_within ?? -1) || B.time >= (w.after ?? 1e9)) { a.active = 1e-6; if (w) events.push({ type: 'actor', id: a.id, do: a.do, t: B.time }); }
  }
}

/* ---------- every 1/120 s: rules of the road, and how the drive went ---------- */
let rode = null, fine = [];
const fix = x => Math.round(x * 1e5) / 1e5;
B.step = dt => {
  if (!route) return;
  B.dt = dt; B.time += dt; triggers(dt);
  const { at } = car, moved = rode ? Math.hypot(at.x - rode.x, at.z - rode.z) : 0; rode = { x: at.x, z: at.z };
  [route.done, route.side] = along(at.x, at.z, route.done); route.best = Math.max(route.best, route.done);
  const me = P.me; fine.push([round(B.time), round(at.x), round(at.y), round(at.z), fix(car.yaw), fix(me.u), fix(car.accel), fix(P.side()), fix(me.w), fix(P.steering_angle())]);
  route.driven += moved; if (car.rear.under.kind !== 'road' && car.front.under.kind !== 'road') route.off += moved;
  const nose = route.done + P.me.hl;
  for (const { light } of route.pieces) {
    if (!light || light.passed || nose < light.at + 1) continue;
    light.passed = true;
    if (nose < light.at + 6 && colour(light) === 'red') events.push({ type: 'red_light', t: B.time, speed: car.speed });
  }
};
function hit(speed, what) {
  const kind = !what ? 'object' : what.kind === 'person' ? 'person' : what.kind === 'cyclist' ? 'cyclist' : 'vehicle';
  events.push({ type: 'collision', with: kind, impact: speed, speed: B.before, t: B.time, actor: actors.find(a => a.mover === what)?.id ?? null });
}

/* ---------- what the driver gets to know ---------- */
const round = x => Math.round(x * 1000) / 1000;
function look() {
  const { at, yaw } = car, me = P.me, s = Math.sin(yaw), k = Math.cos(yaw);
  const mine = (x, z) => { const dx = x - at.x, dz = z - at.z; return [round(dx * s - dz * k), round(dx * k + dz * s)]; };
  const objects = [], id = m => actors.find(a => a.mover === m)?.id ?? null;
  for (const m of ctx.movers.all) {
    if (m.kind === 'rider' || !m.solid || Math.abs(m.x - at.x) + Math.abs(m.z - at.z) > 130) continue;
    const [x, y] = mine(m.x, m.z); if (x * x + y * y > 6400) continue;
    objects.push({ kind: m.kind, x, y, yaw: round(wrap(m.yaw - yaw)), speed: round(m.speed), length: 2 * m.halfLength, width: 2 * m.halfWidth, actor: id(m) });
  }
  for (const t of P.tiles.values()) if (t.cars) for (let i = 0; i < t.cars.length; i += 7) {
    if (Math.abs(t.cars[i] - at.x) + Math.abs(t.cars[i + 1] - at.z) > 60) continue;
    const [x, y] = mine(t.cars[i], t.cars[i + 1]); objects.push({ kind: 'parked', x, y, yaw: round(wrap(Math.atan2(t.cars[i + 2], -t.cars[i + 3]) - yaw)), speed: 0, length: 2 * t.cars[i + 5], width: 2 * t.cars[i + 4], actor: null });
  }
  const ahead = [], from = Math.floor(route.done);
  for (let i = from + 1; i <= from + 60 && i < route.points.length; i++) ahead.push(mine(route.points[i][0], route.points[i][1]));
  const light = route.pieces.map(p => p.light).find(l => l && !l.passed && l.at > route.done - 2 && l.at - route.done < 90);
  const out = {
    time: round(B.time), speed: round(me.u), accel: round(car.accel), lateral_accel: round(P.trace.side[(P.trace.next + P.trace.size - 1) % P.trace.size]), yaw_rate: round(me.w),
    steering_angle: round(P.steering_angle()), pose: { x: round(at.x), y: round(at.y), z: round(at.z), yaw: round(yaw) },
    route: ahead, speed_limit: route.points[Math.min(from, route.points.length - 1)][3], route_offset: round(route.side),
    light: light ? { colour: colour(light), distance: round(light.at - route.done - me.hl) } : null,
    progress: round(route.best), route_length: route.length, off_road: round(route.off), driven: round(route.driven), objects, events,
  };
  events = []; return out;
}

/* ---------- what Python can ask for ---------- */
const orders = {
  async begin(o) {
    route = null; camera = { forward: .55, right: 0, up: 1.32, yaw: 0, pitch: -.02, fov: 50, ...o.camera }; actors = []; events = []; B.time = 0; rode = null;
    ctx.clock.paused = false; P.pilot = { go: 0, brake: 1, stand: false, steer: 0, wheel: 0, reverse: false };
    canvas = [...document.querySelectorAll('canvas')].reduce((a, b) => b.width * b.height > a.width * a.height ? b : a);
    if (canvas.width !== o.size[0] || canvas.height !== o.size[1]) throw Error(`the picture is ${canvas.width} x ${canvas.height}, not ${o.size.join(' x ')}`);
    if (!B.slow) direct ??= await shortcut(o.size).catch(e => (console.warn(e), null));
    pen = direct ? null : new OffscreenCanvas(...o.size).getContext('2d', { willReadFrequently: true });
    if (o.hour !== undefined && o.hour !== null) { ctx.sky.hour = o.hour; ctx.bus.send('hour', o.hour); }
    plan(o.route);
    const [x, z, yaw] = route.points[0]; car.place(x, z, yaw); car.speed = o.speed ?? 0; remove(16, x, z);
    const ids = (o.actors ?? []).map(spawn);
    await streets(true);
    for (let i = 0; i < 4; i++) await draw(0);
    /* loading takes a different course each time: place the crowd once more, from the same numbers */
    const crowd = B.crowd; if (crowd) { crowd.again(); crowd.sorted(); streams.crowd.next = streams.crowd.make(); }
    for (let i = 0; i < 60 && !(i > 3 && (!crowd || crowd.ready())); i++) { await draw(0); await wait(3); }
    /* and the picture: forget what was seen while loading, then look at the same view for a while */
    B.smooth?.forget?.(); B.frame = 0;
    for (let i = 0; i < 16; i++) { if (o.image && i < 15) picture = null; if (o.image && i === 15) picture = 'wanted'; await draw(0); B.frame++; }
    return { actors: ids, vehicle: { length: 2 * P.me.hl, width: 2 * P.me.hw, height: P.me.tall, wheelbase: P.me.front + P.me.rear, mass: P.me.m, max_steer: P.MOST_STEER, max_speed: P.me.spec.top }, camera };
  },
  async tick({ dt, control }) {
    if (control) Object.assign(P.pilot, { go: clamp(control.gas, 0, 1), brake: clamp(control.brake, 0, 1), stand: !!control.handbrake, wheel: clamp(control.steer, -1, 1), reverse: !!control.reverse });
    await streets(); B.crowd?.sorted();
    await draw(dt); B.frame++;
    return {};
  },
  async spawn({ actor }) { return { id: spawn(actor) }; },
  async order({ id, set }) { const a = actors[id - 1]; Object.assign(a, set, { active: 0 }); if (!('when' in set)) a.when = null; return {}; },
  /* every street with a good place to start: made once, for nyc/streets.json */
  async streets() {
    const out = {}, at = { x: 0, y: 0, z: 0, yaw: 0, piece: 0 };
    B.traffic.graph.edges.forEach((e, i) => { for (const lane of B.traffic.lanes.of(i)) {
      if (lane.use !== 'car' || lane.length < 55 || lane.edge.bridge || lane.leaves || lane.rank && lane.rank !== lane.of - 1) continue;
      at.piece = 0; lane.path.at(12, 0, at); const { street, place } = ctx.world.whereabouts(at.x, at.z); if (!street) continue;
      (out[street] ??= []).push({ x: round(at.x), z: round(at.z), yaw: round(at.yaw), place: place ?? '', lane: lane.of < 2 ? 'only' : lane.rank ? 'left' : 'right', metres: Math.round(lane.length) });
    } });
    return { streets: out };
  },
};
async function answer(message) {
  const o = JSON.parse(message.data); let head, pixels = null;
  try {
    if (o.image) picture = 'wanted';
    head = await orders[o.op](o);
    if (o.op === 'tick' || o.op === 'begin') { head.state = look(); head.fine = fine; fine = []; }
    if (o.image && direct) { await picture; head.picture = true; }
    else if (o.image) { const shot = await picture; pen.drawImage(shot, 0, 0); shot.close(); pixels = pen.getImageData(0, 0, canvas.width, canvas.height).data; }
  } catch (e) { head = { error: String(e?.message ?? e), stack: e?.stack }; }
  picture = null;
  const text = new TextEncoder().encode(JSON.stringify(head)), size = new Uint32Array([text.length]);
  socket.send(new Blob(pixels ? [size, text, pixels] : [size, text]));
}
/* once the city stands, report to Python */
(async () => {
  socket = new WebSocket(B.socket); socket.onmessage = answer;
  addEventListener('error', e => socket.readyState === 1 && socket.send(JSON.stringify({ trouble: e.message })));
  await new Promise(r => { socket.onopen = r; });
  try {
    for (let i = 0; ; i++) {
      const w = globalThis.__fw;
      if (w?.ready !== undefined && globalThis.CABPHYS?.car && B.traffic?.graph && w.ctx.rider.state === 'riding' && B.traffic.runners().some(r => r.live) && P0().size && !w.waiting().length) break;
      if (i > 1200) throw Error('the city did not finish loading');
      await wait(50);
    }
    /* the crowd comes last: wait until everybody has a place */
    const crowd = () => globalThis.__fw.ctx.movers.all.filter(m => m.kind === 'person' && m.x < 1e5).length;
    for (let i = 0, last = -1, same = 0; wantsPeople && i < 400 && same < 12; i++) { const n = crowd(); same = n && n === last ? same + 1 : 0; last = n; await wait(50); }
    ctx = globalThis.__fw.ctx; P = globalThis.CABPHYS; car = P.car;
    const before = car.bumped; car.bumped = (speed, what) => { hit(speed, what); before.call(car, speed, what); };
    await wait(300); hold(); await wait(50);
    socket.send(JSON.stringify({ ready: true }));
  } catch (e) { socket.send(JSON.stringify({ trouble: String(e) })); }
})();
const P0 = () => globalThis.CABPHYS.tiles;
})();
