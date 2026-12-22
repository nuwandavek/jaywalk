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
let ctx, P, car, socket, events = [], actors = [], route = null, picture = null, canvas = null, pen = null, walkers = [];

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

/* ---------- the cameras: the world moves once per tick, then it is drawn once for every view.
   A view is one flat picture; a normal camera is one view, a fisheye is put together from up to six. ---------- */
let views = [], alone = true;           // alone: one camera in the usual place, then nothing special is needed
/* the world (which streets, who walks where, where shadows are fine) follows this view, whatever cameras there are */
const DRIVER = { forward: .55, right: 0, up: 1.32, pitch: -.02, fov: 50 };
let eye = null;
const angle = face => Math.round(2 * Math.atan(face.up) * 180 / Math.PI * 1e9) / 1e9;
B.eye = real => eye ??= new real.constructor();
const usual = c => c.lens === 'pinhole' && !c.yaw && !c.roll && c.forward === DRIVER.forward && c.right === DRIVER.right && c.up === DRIVER.up && c.pitch === DRIVER.pitch;
function mount(cameras) {
  views = cameras.flatMap((camera, n) => camera.views.map((face, i) => ({ camera, n, i, last: i === camera.views.length - 1, face, memory: null })));
  alone = views.length === 1 && usual(cameras[0]); B.around = !alone;
  DRIVER.fov = Math.min(...views.map(v => angle(v.face)));      // how fine things in the distance are
}
function place_at(c, { forward, right, up }) {
  const { at, yaw, pitch } = ctx.rider, s = Math.sin(yaw), k = Math.cos(yaw);
  c.position.set(at.x + s * forward + k * right, at.y + up * Math.cos(pitch) + forward * Math.sin(pitch), at.z - k * forward + s * right);
}
function lens(c, fov, aspect) { if (c.fov !== fov || c.aspect !== aspect) { c.fov = fov; c.aspect = aspect; c.updateProjectionMatrix(); } }
globalThis.__director = { frame() {
  if (!views.length || !car) return;
  for (const c of eye ? [ctx.camera, eye] : [ctx.camera]) {
    place_at(c, DRIVER); c.rotation.set(ctx.rider.pitch + DRIVER.pitch, -ctx.rider.yaw, 0, 'YXZ');
    lens(c, DRIVER.fov, canvas.width / canvas.height); c.updateMatrixWorld();
  }
} };
let turn = null;
function aim({ camera, face }) {
  const c = ctx.camera, q = turn ??= [0, 1, 2].map(() => [new c.quaternion.constructor(), new c.rotation.constructor()]);
  place_at(c, camera); lens(c, angle(face), face.side / face.up);
  [[ctx.rider.pitch, -ctx.rider.yaw, 0], [camera.pitch, -camera.yaw, -camera.roll], [face.pitch, -face.yaw, 0]].forEach((a, i) => q[i][0].setFromEuler(q[i][1].set(...a, 'YXZ')));
  c.quaternion.copy(q[0][0]).multiply(q[1][0]).multiply(q[2][0]); c.updateMatrixWorld();
}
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
B.look = paint => {
  const wanted = picture === 'wanted';
  if (alone) { paint(); if (wanted) picture = direct ? (direct.take(views[0]), direct.send()) : createImageBitmap(canvas); return; }
  const p = ctx.picture, { clock } = ctx, frame = clock.frame, dark = p.finish?.vignette, shade = dark?.value, { yaw, pitch } = ctx.rider;
  for (const v of views) {
    aim(v); B.trees?.(ctx.camera); B.city?.ready();
    v.memory ??= blank(); recall(v.memory); mirrors(v.memory, true);
    /* the parts of one fisheye picture: the first one sets the exposure for all, and the corners are not darkened */
    const lead = views.find(o => o.n === v.n);
    if (v !== lead) { p.meter.cells = lead.memory.cells; p.meter.turn = lead.memory.mturn; p.meter.now.value = p.meter.cells[p.meter.turn].texture; p.meter.draw = () => {}; }
    if (dark && v.camera.lens === 'fisheye') dark.value = 0;
    if (v.memory.fresh) p.cutting = true;
    clock.frame = frame;
    try { paint(); } finally { delete p.meter.draw; if (dark) dark.value = shade; }
    v.memory = { ...remember(), mirror: v.memory.mirror }; mirrors(v.memory, false);
    if (wanted) direct.take(v);
  }
  globalThis.__director.frame();
  if (wanted) picture = direct.send();
};

/* ---------- the pictures' way to Python: a small program on the graphics card brings each into the shape of its camera and packs
   it as RGB; they are written into a file that Python reads. The file stays in memory; nothing is squeezed or sent. ---------- */
let direct = null;
const configure = globalThis.GPUCanvasContext?.prototype.configure;
if (configure) GPUCanvasContext.prototype.configure = function (o) { return configure.call(this, { ...o, usage: (o.usage ?? GPUTextureUsage.RENDER_ATTACHMENT) | GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_SRC }); };
const triple = v => `vec3f(${v.map(x => x.toFixed(9)).join(', ')})`;
/* where a point of the picture is found in what was drawn: three kinds of camera */
function reading(camera, W, H) {
  const [w, h] = camera.size, count = camera.views.length;
  if (camera.lens === 'pinhole' && w === W && h === H) return `fn colour(p: vec2u) -> vec3f { return textureLoad(seen, p, 0).rgb; }`;
  if (camera.lens === 'pinhole') { const n = Math.min(4, Math.max(1, Math.ceil(Math.max(W / w, H / h) - .01)));
    return `fn colour(p: vec2u) -> vec3f { var sum = vec3f(0); for (var i = 0u; i < ${n * n}u; i++) { sum += textureSampleLevel(seen, smooth_, (vec2f(p) + (vec2f(f32(i % ${n}u), f32(i / ${n}u)) + .5) / ${n}.) / vec2f(${w}, ${h}), 0).rgb; } return sum / ${n * n}.; }`; }
  /* fisheye: the distance from the middle grows with the angle; k1..k4 as in OpenCV */
  const [k1, k2, k3, k4] = camera.distortion, basis = camera.views.map(({ yaw, pitch }) => { const s = Math.sin(yaw), c = Math.cos(yaw), S = Math.sin(pitch), C = Math.cos(pitch); return [[c, 0, s], [-s * S, C, c * S], [s * C, S, -c * C]]; });
  const reach = camera.views[0].side;
  return `
    const R = array<vec3f, ${count}>(${basis.map(b => triple(b[0]))}); const U = array<vec3f, ${count}>(${basis.map(b => triple(b[1]))}); const F = array<vec3f, ${count}>(${basis.map(b => triple(b[2]))});
    fn ray(p: vec2f) -> vec3f {
      let d = (p - vec2f(${w / 2}, ${h / 2})) / ${camera.focal.toFixed(6)}; let r = length(d); if (r < 1e-7) { return vec3f(0, 0, -1); }
      var a = r; for (var i = 0; i < 8; i++) { let q = a * a; a -= (a * (1 + q * (${k1} + q * (${k2} + q * (${k3} + q * ${k4})))) - r) / max(.05, 1 + q * (3 * ${k1} + q * (5 * ${k2} + q * (7 * ${k3} + q * 9 * ${k4})))); }
      if (a > ${camera.edge.toFixed(6)} || a < 0) { return vec3f(0); }
      return vec3f(sin(a) * d.x / r, -sin(a) * d.y / r, -cos(a));
    }
    fn colour(p: vec2u) -> vec3f {
      var sum = vec3f(0);
      for (var i = 0u; i < 4u; i++) {
        let v = ray(vec2f(p) + vec2f(f32(i % 2u), f32(i / 2u)) * .5 + .25); if (dot(v, v) < .5) { continue; }
        var part = vec3f(0); var all = 0.;
        for (var n = 0u; n < ${count}u; n++) {
          let z = dot(v, F[n]); if (z < .05) { continue; }
          let at = vec2f(dot(v, R[n]), dot(v, U[n])) / z / ${reach.toFixed(9)}; let m = max(abs(at.x), abs(at.y)); if (m >= 1) { continue; }
          let weight = ${count > 1 ? `clamp((1 - m) * ${(reach / (2 * (reach - 1))).toFixed(6)}, 1e-4, 1)` : '1.'};       // where two parts meet, one fades into the other
          part += weight * textureSampleLevel(seen, smooth_, vec2f(.5 + .5 * at.x, .5 - .5 * at.y), n, 0).rgb; all += weight;
        }
        sum += part / max(all, 1e-4);
      }
      return sum / 4;
    }`;
}
async function shortcut(cameras) {
  const device = ctx.renderer.backend?.device, gpu = device && canvas.getContext('webgpu');
  if (!gpu || !navigator.storage?.getDirectory) return null;
  const { width: W, height: H } = canvas, STORE = GPUBufferUsage.STORAGE;
  let room = 0; const starts = cameras.map(({ size: [w, h] }) => { const at = room; room += Math.ceil(w * h / 4) * 12; return at; });
  const packed = device.createBuffer({ size: room, usage: STORE | GPUBufferUsage.COPY_SRC });
  const near = device.createBuffer({ size: room, usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST });
  const smooth = device.createSampler({ magFilter: 'linear', minFilter: 'linear' });
  const lines = await Promise.all(cameras.map(async (camera, n) => {
    const [w, h] = camera.size, fish = camera.lens === 'fisheye', code = reading(camera, W, H), quads = Math.ceil(w * h / 4);
    const module = device.createShaderModule({ code: `
    @group(0) @binding(0) var seen: texture_2d${fish ? '_array' : ''}<f32>;
    @group(0) @binding(1) var<storage, read_write> packed: array<u32>;
    ${code.includes('smooth_') ? '@group(0) @binding(2) var smooth_: sampler;' : ''}
    ${code}
    fn rgb(i: u32) -> u32 { return pack4x8unorm(vec4f(colour(vec2u(i % ${w}u, min(i / ${w}u, ${h - 1}u))), 0)); }
    @compute @workgroup_size(8, 8) fn main(@builtin(global_invocation_id) id: vec3u) {
      let i = id.y * ${Math.ceil(w / 4)}u + id.x; if (id.x >= ${Math.ceil(w / 4)}u || i >= ${quads}u) { return; }
      let a = rgb(i * 4u); let b = rgb(i * 4u + 1u); let c = rgb(i * 4u + 2u); let d = rgb(i * 4u + 3u); let o = ${starts[n] / 4}u + i * 3u;
      packed[o] = a | (b << 24u); packed[o + 1u] = (b >> 8u) | (c << 16u); packed[o + 2u] = (c >> 16u) | (d << 8u);
    }` });
    const pipeline = await device.createComputePipelineAsync({ layout: 'auto', compute: { module, entryPoint: 'main' } });
    const sheets = fish ? device.createTexture({ size: [W, H, camera.views.length], format: gpu.getCurrentTexture().format, usage: GPUTextureUsage.COPY_DST | GPUTextureUsage.TEXTURE_BINDING }) : null;
    return { pipeline, sheets, sampled: code.includes('smooth_'), groups: [Math.ceil(Math.ceil(w / 4) / 8), Math.ceil(Math.ceil(quads / Math.ceil(w / 4)) / 8)] };
  }));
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
  await ask({ open: room });
  let sheet = new ArrayBuffer(room);
  return {
    /* straight after a view is drawn, while it is still on the canvas */
    take(v) {
      const line = lines[v.n], work = device.createCommandEncoder(), shown = gpu.getCurrentTexture();
      if (line.sheets) work.copyTextureToTexture({ texture: shown }, { texture: line.sheets, origin: [0, 0, v.i] }, [W, H]);
      if (v.last) {
        const pass = work.beginComputePass(), seen = line.sheets ? line.sheets.createView({ dimension: '2d-array' }) : shown.createView();
        pass.setPipeline(line.pipeline);
        pass.setBindGroup(0, device.createBindGroup({ layout: line.pipeline.getBindGroupLayout(0), entries: [{ binding: 0, resource: seen }, { binding: 1, resource: { buffer: packed } }, ...line.sampled ? [{ binding: 2, resource: smooth }] : []] }));
        pass.dispatchWorkgroups(...line.groups); pass.end();
      }
      device.queue.submit([work.finish()]);
    },
    async send() {
      const work = device.createCommandEncoder(); work.copyBufferToBuffer(packed, 0, near, 0, room); device.queue.submit([work.finish()]);
      await near.mapAsync(GPUMapMode.READ); new Uint8Array(sheet).set(new Uint8Array(near.getMappedRange())); near.unmap();
      sheet = await ask(sheet, [sheet]); return 'file';
    },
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
    route = null; actors = []; events = []; B.time = 0; rode = null;
    ctx.clock.paused = false; P.pilot = { go: 0, brake: 1, stand: false, steer: 0, wheel: 0, reverse: false };
    canvas = [...document.querySelectorAll('canvas')].reduce((a, b) => b.width * b.height > a.width * a.height ? b : a);
    mount(o.cameras);
    if (canvas.width !== o.size[0] || canvas.height !== o.size[1]) throw Error(`the picture is ${canvas.width} x ${canvas.height}, not ${o.size.join(' x ')}`);
    if (!B.slow) direct ??= await shortcut(o.cameras).catch(e => (console.warn(e), null));
    if (!direct && (!alone || String(o.cameras[0].size) !== String(o.size))) throw Error('several cameras, or another lens, need WebGPU');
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
    B.smooth?.forget?.(); for (const v of views) v.memory = null; B.frame = 0;
    for (let i = 0; i < 16; i++) { if (o.image && i < 15) picture = null; if (o.image && i === 15) picture = 'wanted'; await draw(0); B.frame++; }
    return { actors: ids, vehicle: { length: 2 * P.me.hl, width: 2 * P.me.hw, height: P.me.tall, wheelbase: P.me.front + P.me.rear, mass: P.me.m, max_steer: P.MOST_STEER, max_speed: P.me.spec.top } };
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
