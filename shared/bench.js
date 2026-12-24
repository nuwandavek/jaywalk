/* The test bench: lets a program drive a city step by step. Only active when the page is opened with ?bench=...
   (the Python side does that). Shared by all cities; what is particular to one is in cities/<name>/city.js, as B.city:
     open()             wait until the city stands, hold its clock, return { ctx, P }
     step(dt)           let dt seconds pass and draw once: calls B.step for every 1/120 s, and B.look(paint)
     ready(full)        are the streets around the car there? waits for them
     fresh()            optional: after loading, put everything back to where a drive with this seed starts
     paint(v, paint)    optional: draw one view, with what this city remembers between pictures
     start()            optional: a drive begins
     cut()              optional: the next picture has nothing to do with the last one
     depth()            the depth texture of the last picture: { texture, jitter: [x, y] }; nothing before the first
     hour(h)            set the time of day
     parked(x, z, far)  parked cars near a point: [{ key, x, z, yaw, length, width, height }]
   ctx = { camera, renderer, rider: { at, yaw, pitch }, world: { footing, push, sweep, groundY }, movers }.
   B.traffic = { lanes, graph, signals, models, put, remove, runners, ground }: the game's own, or shared/brain.js.
   In the car's frame: x = metres ahead, y = metres to the right, angles grow to the right (as in CARLA). */
(() => {
const asked = new URLSearchParams(location.search).get('bench');
if (!asked) return;
const B = globalThis.CABBENCH = JSON.parse(asked); B.frame = 0;      // { socket, seed, start: {x, z, yaw}, vehicle, cars, people, hour }

const wantsPeople = B.people > 0, amount = { cars: B.cars, people: B.people };
B.amount = amount;
const clamp = (x, a, b) => x < a ? a : x > b ? b : x, wrap = a => a - 2 * Math.PI * Math.round(a / (2 * Math.PI));
const wait = B.wait = ms => new Promise(r => setTimeout(r, ms));
let ctx, P, car, socket, events = [], actors = [], route = null, picture = null, canvas = null, pen = null;

/* ---------- the cameras: the world moves once per tick, then it is drawn once for every view.
   A view is one flat picture; a normal camera is one view, a fisheye is put together from up to six. ---------- */
let views = [], alone = true;           // alone: one camera in the usual place, then nothing special is needed
/* the world (which streets, who walks where, where shadows are fine) follows this view, whatever cameras there are */
const DRIVER = { forward: .55, right: 0, up: 1.32, pitch: -.02, fov: 50 };
const angle = face => Math.round(2 * Math.atan(face.up) * 180 / Math.PI * 1e9) / 1e9;
const usual = c => c.lens === 'pinhole' && !c.yaw && !c.roll && c.forward === DRIVER.forward && c.right === DRIVER.right && c.up === DRIVER.up && c.pitch === DRIVER.pitch;
function mount(cameras) {
  views = cameras.flatMap((camera, n) => camera.views.map((face, i) => ({ camera, n, i, last: i === camera.views.length - 1, face, memory: null })));
  alone = !B.city.each && views.length === 1 && usual(cameras[0]) && cameras[0].size[0] === canvas.width && cameras[0].size[1] === canvas.height; B.around = !alone;
  DRIVER.fov = Math.min(...views.map(v => angle(v.face)));      // how fine things in the distance are
}
function place_at(c, { forward, right, up }) {
  const { at, yaw, pitch } = ctx.rider, s = Math.sin(yaw), k = Math.cos(yaw);
  c.position.set(at.x + s * forward + k * right, at.y + up * Math.cos(pitch) + forward * Math.sin(pitch), at.z - k * forward + s * right);
}
function lens(c, fov, aspect) { if (c.fov !== fov || c.aspect !== aspect) { c.fov = fov; c.aspect = aspect; c.updateProjectionMatrix(); } }
/* the camera in its usual place, for everything that asks where we look */
B.follow = (cameras = [ctx.camera]) => {
  if (!views.length || !car) return;
  for (const c of cameras) {
    place_at(c, DRIVER); c.rotation.set(ctx.rider.pitch + DRIVER.pitch, -ctx.rider.yaw, 0, 'YXZ');
    lens(c, DRIVER.fov, canvas.width / canvas.height); c.updateMatrixWorld();
  }
};
let turn = null;
function aim({ camera, face }) {
  const c = ctx.camera, q = turn ??= [0, 1, 2].map(() => [new c.quaternion.constructor(), new c.rotation.constructor()]);
  place_at(c, camera); lens(c, angle(face), face.side / face.up);
  [[ctx.rider.pitch, -ctx.rider.yaw, 0], [camera.pitch, -camera.yaw, -camera.roll], [face.pitch, -face.yaw, 0]].forEach((a, i) => q[i][0].setFromEuler(q[i][1].set(...a, 'YXZ')));
  c.quaternion.copy(q[0][0]).multiply(q[1][0]).multiply(q[2][0]); c.updateMatrixWorld();
}
B.tell = event => events.push(event);
B.look = paint => {
  const wanted = picture === 'wanted';
  if (B.unseen && !wanted) { B.skipped = true; return; }             // nobody will ever look: the world moves on without being drawn
  if (B.skipped) { B.skipped = false; for (const v of views) v.memory = null; B.city.cut?.(); }      // the last picture is too old to smooth with
  if (alone) { paint(); if (wanted) picture = direct ? (direct.take(views[0]), direct.send()) : createImageBitmap(canvas); return; }
  for (const v of views) {
    aim(v); B.city.paint ? B.city.paint(v, paint, views) : paint();
    if (wanted) direct.take(v);
  }
  B.follow();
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
/* how far away things are: straight out of what the picture was drawn with, in centimetres; 0 is nothing (sky, or beyond 655 m).
   A normal camera: along its axis. Fisheye: along the ray; every flat part fills in the points it sees best */
function distance(camera, i) {
  const [w, h] = camera.size, fish = camera.lens === 'fisheye', count = camera.views.length;
  const from = `let d = textureLoad(seen, clamp(vec2i(floor(at * size - lens.zw)), vec2i(0), vec2i(size) - 1), 0); if (d <= 0) { return 0; } let far = lens.y / (d + lens.x);`;
  return `${fish ? reading(camera, 1, 1).split('fn colour')[0] : ''}
    fn metres(p: vec2f) -> f32 {
      let size = vec2f(textureDimensions(seen));
      ${fish ? `let v = ray(p); if (dot(v, v) < .5) { return ${i ? '-1' : '0'}.; }
      let mine = dot(v, F[${i}]); for (var n = 0u; n < ${count}u; n++) { let z = dot(v, F[n]); if (z > mine || (z == mine && n < ${i}u)) { return -1; } }
      let at = .5 + vec2f(.5, -.5) * vec2f(dot(v, R[${i}]), dot(v, U[${i}])) / mine / ${camera.views[0].side.toFixed(9)}; ${from} return far / mine;`
    : `let at = p / vec2f(${w}, ${h}); ${from} return far;`}
    }`;
}
async function sounder(device, cameras, packed, starts) {
  const lens = device.createBuffer({ size: 16, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
  const lines = new Map(await Promise.all(views.filter(v => v.camera.depth).map(async v => {
    const [w, h] = v.camera.size, pairs = Math.ceil(w * h / 2), row = Math.ceil(w / 2);
    const module = device.createShaderModule({ code: `
    @group(0) @binding(0) var seen: texture_depth_${B.city.depth().texture.sampleCount > 1 ? 'multisampled_' : ''}2d;
    @group(0) @binding(1) var<storage, read_write> packed: array<u32>;
    @group(0) @binding(2) var<uniform> lens: vec4f;
    ${distance(v.camera, v.i)}
    @compute @workgroup_size(8, 8) fn main(@builtin(global_invocation_id) id: vec3u) {
      let i = id.y * ${row}u + id.x; if (id.x >= ${row}u || i >= ${pairs}u) { return; }
      let o = ${starts[v.n] / 4}u + i; var word = packed[o];
      for (var k = 0u; k < 2u; k++) {
        let j = i * 2u + k; let m = metres(vec2f(f32(j % ${w}u), f32(j / ${w}u)) + .5); if (m < 0) { continue; }
        let cm = select(u32(m * 100 + .5), 0u, m > 655); word = (word & ~(0xffffu << (16u * k))) | (cm << (16u * k));
      }
      packed[o] = word;
    }` });
    const wrong = (await module.getCompilationInfo()).messages.find(m => m.type === 'error'); if (wrong) throw Error(`depth, line ${wrong.lineNum}: ${wrong.message}`);
    return [v, { pipeline: await device.createComputePipelineAsync({ layout: 'auto', compute: { module, entryPoint: 'main' } }), groups: [Math.ceil(row / 8), Math.ceil(Math.ceil(pairs / row) / 8)] }];
  })));
  return v => {
    const line = lines.get(v), P = ctx.camera.projectionMatrix.elements; if (!line) return; const { texture, jitter } = B.city.depth();
    device.queue.writeBuffer(lens, 0, new Float32Array([P[10], P[14], ...jitter]));
    const work = device.createCommandEncoder(), pass = work.beginComputePass(), seen = texture.createView({ aspect: 'depth-only' });
    pass.setPipeline(line.pipeline);
    pass.setBindGroup(0, device.createBindGroup({ layout: line.pipeline.getBindGroupLayout(0), entries: [{ binding: 0, resource: seen }, { binding: 1, resource: { buffer: packed } }, { binding: 2, resource: { buffer: lens } }] }));
    pass.dispatchWorkgroups(...line.groups); pass.end(); device.queue.submit([work.finish()]);
  };
}
async function shortcut(cameras) {
  const device = ctx.renderer.backend?.device, gpu = device && canvas.getContext('webgpu');
  if (!gpu || !navigator.storage?.getDirectory) return null;
  const { width: W, height: H } = canvas, STORE = GPUBufferUsage.STORAGE;
  let room = 0; const starts = cameras.map(({ size: [w, h] }) => { const at = room; room += Math.ceil(w * h / 4) * 12; return at; });
  const depths = cameras.map(({ size: [w, h], depth }) => { const at = room; if (depth) room += Math.ceil(w * h / 2) * 4; return at; });
  const packed = device.createBuffer({ size: room, usage: STORE | GPUBufferUsage.COPY_SRC });
  const sound = await sounder(device, cameras, packed, depths);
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
      device.queue.submit([work.finish()]); sound(v);
    },
    async send() {
      const work = device.createCommandEncoder(); work.copyBufferToBuffer(packed, 0, near, 0, room); device.queue.submit([work.finish()]);
      await near.mapAsync(GPUMapMode.READ); new Uint8Array(sheet).set(new Uint8Array(near.getMappedRange())); near.unmap();
      sheet = await ask(sheet, [sheet]); return 'file';
    },
  };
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
/* the light the drive begins with: the first one on the route, as `after` seconds since it turned green */
function first(after) {
  if (after === undefined || after === null) return;
  const light = route.pieces.map(p => p.light).find(l => l && l.at > 0 && l.at < route.length);
  if (!light) throw Error('light_start: there is no traffic light on this route');
  return { node: light.node, edge: light.edge, after };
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
  const way = a.side === 'left' ? -1 : 1, parked = B.city.parked(car.at.x, car.at.z, a.ahead + 120).map(p => [p.x, p.z]);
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
  for (const a of actors) {
    if (a.type !== 'person' || a.mover?.hit) { if (a.mover?.hit) a.down = true; continue; }
    if (a.down) continue;
    if (!a.walker) {
      if (Math.hypot(a.x - car.at.x, a.z - car.at.z) > 140) continue;
      a.walker = list.findLast(r => r.here && !r.part && !r.lent && !r.leader && !r.seat && !r.script && r.away > 45) ?? B.city.somebody?.() ?? null;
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

/* ---------- the lanes: the game knows every street's cross-section, and paints the road from it. Told once per street, in city coordinates ---------- */
const told = new Set(), PARKING = 1, BIKE = 2, TRAVEL = 4, BUS = 5;
function roads() {
  const { graph, lanes } = B.traffic, near = [], out = [], at = { x: 0, y: 0, z: 0, yaw: 0, piece: 0, high: true }, cm = x => Math.round(x * 100) / 100;
  for (let i = 0, n = graph.within(car.at.x, car.at.z, 100, near); i < n; i++) {
    const e = near[i], edge = graph.edges[e]; if (told.has(e)) continue; told.add(e);
    for (const dir of [1, -1]) for (const bike of [false, true]) {
      const strips = edge.strips.filter(s => bike ? s.kind === BIKE && (s.dir === dir || !s.dir) : s.dir === dir && (s.kind === TRAVEL || s.kind === BUS)).sort((a, b) => (b.at - a.at) * dir);
      if (!strips.length) continue;
      lanes.of(e, bike).filter(l => l.dir === dir).forEach((lane, k) => {
        const strip = strips[k]; if (!strip) return;
        const beside = side => {
          const o = edge.strips.filter(s => (s.at - strip.at) * dir * side > .01).sort((a, b) => (a.at - b.at) * dir * side)[0];
          return !o || !o.kind ? 'kerb' : o.kind === PARKING ? 'parking' : o.kind === BIKE ? 'bike' : o.kind !== TRAVEL && o.kind !== BUS ? 'edge' : bike ? 'edge' : o.dir === dir ? o.kind === strip.kind ? 'lane' : 'bus' : 'centre';
        };
        const line = off => { const l = []; for (let s = 0, last = lane.length; ; s = Math.min(last, s + 2)) { at.piece = 0; lane.path.at(s, off, at); l.push([cm(at.x), cm(at.y), cm(at.z)]); if (s >= last) return l; } };
        const half = lane.width / 2; out.push({ id: `${e}${dir > 0 ? 'a' : 'b'}${bike ? 'c' : ''}${k}`, street: edge.name, use: lane.use, width: lane.width, centre: line(0), left: line(-half), right: line(half), left_type: beside(-1), right_type: beside(1) });
      });
    }
  }
  return out;
}

/* ---------- what the driver gets to know ---------- */
const round = x => Math.round(x * 1000) / 1000;
/* a number for everybody; who is taken away and comes back elsewhere is somebody new */
let numbers = new WeakMap(), count = 0; const stood = new Map();
function number(m) {
  let n = numbers.get(m); if (!n || Math.hypot(m.x - n.x, m.z - n.z) > 12) numbers.set(m, n = { id: ++count }); n.x = m.x; n.z = m.z; return n.id;
}
/* is there a building in between? Looked at above the roofs of cars, so they do not count */
const open = (x, z, y) => ctx.world.sweep(car.at.x, car.at.z, x, z, Math.max(y, car.at.y) + 2.6) >= .97;
function look() {
  const { at, yaw } = car, me = P.me, s = Math.sin(yaw), k = Math.cos(yaw);
  const mine = (x, z) => { const dx = x - at.x, dz = z - at.z; return [round(dx * s - dz * k), round(dx * k + dz * s)]; };
  const objects = [], id = m => actors.find(a => a.mover === m)?.id ?? null;
  for (const m of ctx.movers.all) {
    if (m.kind === 'rider' || !m.solid || Math.abs(m.x - at.x) + Math.abs(m.z - at.z) > 130) continue;
    const [x, y] = mine(m.x, m.z); if (x * x + y * y > 6400) continue;
    objects.push({ id: number(m), kind: m.kind, x, y, up: round(m.y - at.y), yaw: round(wrap(m.yaw - yaw)), speed: round(m.speed), length: round(2 * m.halfLength), width: round(2 * m.halfWidth), height: round(m.height), seen: open(m.x, m.z, m.y), actor: id(m) });
  }
  for (const p of [...B.city.parked(at.x, at.z, 60)].sort((a, b) => a.x - b.x || a.z - b.z)) {               // not in the order they loaded
    const [x, y] = mine(p.x, p.z); let known = stood.get(p.key); if (!known) stood.set(p.key, known = { id: ++count, y: ctx.world.groundY(p.x, p.z) });
    objects.push({ id: known.id, kind: 'parked', x, y, up: round(known.y - at.y), yaw: round(wrap(p.yaw - yaw)), speed: 0, length: round(p.length), width: round(p.width), height: round(p.height), seen: open(p.x, p.z, known.y), actor: null });
  }
  const ahead = [], from = Math.floor(route.done);
  for (let i = from + 1; i <= from + 60 && i < route.points.length; i++) ahead.push(mine(route.points[i][0], route.points[i][1]));
  const light = route.pieces.map(p => p.light).find(l => l && !l.passed && l.at > route.done - 2 && l.at - route.done < 90);
  const out = {
    time: round(B.time), speed: round(me.u), accel: round(car.accel), lateral_accel: round(P.trace.side[(P.trace.next + P.trace.size - 1) % P.trace.size]), yaw_rate: round(me.w),
    steering_angle: round(P.steering_angle()), pose: { x: round(at.x), y: round(at.y), z: round(at.z), yaw: round(yaw), pitch: fix(ctx.rider.pitch) },
    route: ahead, speed_limit: route.points[Math.min(from, route.points.length - 1)][3], route_offset: round(route.side),
    light: light ? { colour: colour(light), distance: round(light.at - route.done - me.hl) } : null,
    progress: round(route.best), route_length: route.length, off_road: round(route.off), driven: round(route.driven), objects, events,
  };
  events = []; return out;
}

/* ---------- what Python can ask for ---------- */
const orders = {
  async begin(o) {
    route = null; actors = []; events = []; told.clear(); B.time = 0; rode = null;
    P.pilot = { go: 0, brake: 1, stand: false, steer: 0, wheel: 0, reverse: false };
    canvas = [...document.querySelectorAll('canvas')].reduce((a, b) => b.width * b.height > a.width * a.height ? b : a);
    mount(o.cameras); B.unseen = !!o.unseen;
    if (canvas.width !== o.size[0] || canvas.height !== o.size[1]) throw Error(`the picture is ${canvas.width} x ${canvas.height}, not ${o.size.join(' x ')}`);
    let why = '';
    if (o.cameras.some(c => c.depth) && !B.city.depth()) await B.city.step(0);        // the depth is there once something was drawn
    if (!B.slow) direct ??= await shortcut(o.cameras).catch(e => (why = `: ${e?.message ?? e}`, null));
    if (!direct && (!alone || o.cameras[0].depth || String(o.cameras[0].size) !== String(o.size))) throw Error('several cameras, another lens, or depth need WebGPU' + why);
    pen = direct ? null : new OffscreenCanvas(...o.size).getContext('2d', { willReadFrequently: true });
    B.city.start?.(); if (o.hour !== undefined && o.hour !== null) B.city.hour(o.hour);
    plan(o.route);
    const [x, z, yaw] = route.points[0]; car.place(x, z, yaw); car.speed = o.speed ?? 0; B.life?.again(first(o.light_start)); remove(16, x, z);      // while the page loaded the traffic already drove: begin again, always the same way
    const ids = (o.actors ?? []).map(spawn);
    await B.stock?.(actors.map(a => a.type));
    await B.city.ready(true);
    for (let i = 0; i < 4; i++) await B.city.step(0);
    await B.city.fresh?.();
    for (const a of actors) if (a.type !== 'person' && !B.traffic.runners().some(r => r.script === a && r.live)) throw Error(`the ${a.type} of this scene is gone before it began`);
    for (const v of views) v.memory = null; B.frame = 0;
    for (let i = 0; i < 16; i++) { if (o.image && i === 15) picture = 'wanted'; await B.city.step(0); B.frame++; }
    return { actors: ids, vehicle: { length: 2 * P.me.hl, width: 2 * P.me.hw, height: P.me.tall, wheelbase: P.me.front + P.me.rear, mass: P.me.m, max_steer: P.MOST_STEER, max_speed: P.me.spec.top } };
  },
  async tick({ dt, control, image }) {
    if (control) Object.assign(P.pilot, { go: clamp(control.gas, 0, 1), brake: clamp(control.brake, 0, 1), stand: !!control.handbrake, wheel: clamp(control.steer, -1, 1), reverse: !!control.reverse });
    await B.city.ready();
    if (image) picture = 'wanted';                                       // of this moment, not of one while streets were still on their way
    await B.city.step(dt); B.frame++;
    return {};
  },
  async spawn({ actor }) { const id = spawn(actor); await B.stock?.([actor.type]); return { id }; },
  /* every street with a good place to start: made once, for cities/<name>/streets.json */
  async streets() {
    const out = {}, at = { x: 0, y: 0, z: 0, yaw: 0, piece: 0 };
    B.traffic.graph.edges.forEach((e, i) => { for (const lane of B.traffic.lanes.of(i)) {
      if (lane.use !== 'car' || lane.length < 55 || lane.edge.bridge || lane.leaves || lane.rank && lane.rank !== lane.of - 1) continue;
      at.piece = 0; lane.path.at(12, 0, at); const { street, place } = ctx.world.whereabouts(at.x, at.z); if (!street) continue;
      (out[street] ??= []).push({ x: round(at.x), z: round(at.z), yaw: round(at.yaw), place: place ?? '', lane: lane.of < 2 ? 'only' : lane.rank ? 'left' : 'right', metres: Math.round(lane.length) });
    } });
    return { streets: out };
  },
  async order({ id, set }) { const a = actors[id - 1]; Object.assign(a, set, { active: 0 }); if (!('when' in set)) a.when = null; return {}; },
};
async function answer(message) {
  const o = JSON.parse(message.data); let head, pixels = null;
  try {
    head = await orders[o.op](o);
    if (o.op === 'tick' || o.op === 'begin') { head.state = look(); head.roads = roads(); head.fine = fine; fine = []; }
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
    for (let i = 0; !B.city; i++) { if (i > 3000) throw Error('city.js did not load'); await B.wait(10); }      // its script comes after this one
    ({ ctx, P } = await B.city.open()); car = P.car;
    const before = car.bumped; car.bumped = (speed, what) => { hit(speed, what); before?.call(car, speed, what); };
    socket.send(JSON.stringify({ ready: true }));
  } catch (e) { socket.send(JSON.stringify({ trouble: String(e?.stack ?? e).slice(0, 600), fatal: true })); }
})();
})();
