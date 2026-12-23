/* San Francisco: what shared/bench.js (a program drives), shared/play.js (a person drives) and shared/brain.js need to know about this game.
   Its own scooter, cars and people stay at home; the streets, hills, houses and light are its own, and it draws our cars and people. */
(() => {
'use strict';
const B = globalThis.CABBENCH ?? globalThis.CABPLAY; if (!B) return;
const P = globalThis.CABPHYS, wait = B.wait, DT = 1 / 120;
const HOUR = 14, NEAR = 260;                                           // metres around the car where everything must be there before the world moves on
let ctx, city, brain, car, cars, people;

/* ask the game for the start, and to leave out what moves on its own or belongs to a visit in the browser */
B.home = { x: 1458.4, z: -3529.4, yaw: 1.41 };                         // the top of the crooked block of Lombard Street
const address = location.pathname + location.search;
{ const { x, z, yaw } = B.start, q = new URLSearchParams({ at: [x, z, yaw * 180 / Math.PI], traffic: 0, q: B.live ? B.graphics : { fast: 'high', low: 'low' }[B.graphics] ?? 'high', hour: HOUR, unseen: 0,
    skip: 'journey,guide,rider,wheels,phone,sound,cab,cablecar,streetcar,life,trail' });
  history.replaceState(null, '', location.pathname + '?' + q); }

/* ---------- the browser's clock is held between ticks ---------- */
const real = performance.now.bind(performance), raf = window.requestAnimationFrame.bind(window); let held = false, now = 0, todo = [];
function hold() { held = true; now = real(); performance.now = () => now; window.requestAnimationFrame = f => todo.push(f); window.cancelAnimationFrame = () => {}; }
let left = 0;                                                          // steps of 1/120 s until the next picture
function step(dt) { left = Math.round(dt / DT); now += dt * 1000; const list = todo; todo = []; for (const f of list) f(now); }

/* ---------- streets: how the width is shared out follows the game's own cars, so lanes match what is painted ---------- */
const RANK = { trunk: 5, primary: 5, secondary: 4, tertiary: 3, motorway_link: 3, motorway: 5, residential: 1.5, unclassified: 1.5 };
const SPEED = { motorway: 24, motorway_link: 15, trunk: 14, primary: 13.4, secondary: 11.2, tertiary: 11.2 };      // m/s; elsewhere 25 mph
function strips(e) {
  const out = [], put = (kind, dir, from, to) => out.push({ kind, dir, at: (from + to) / 2, width: Math.abs(to - from) });
  if (e.walk) { put(0, 0, e.wr, e.wr + e.walk); put(0, 0, -e.wl, -e.wl - e.walk); }
  const spare = e.wl + e.wr - e.lanes * 3 - (e.bike ? 1.7 : 0) - (e.rail === 1 && e.lanes < 3 ? 3 : 0), PARK = 2.2, RIDE = 1.65;
  const pr = spare >= 1.9 && !e.bridge ? PARK : 0, pl = spare >= 3.8 && !e.bridge ? PARK : 0, br = e.bike ? RIDE : 0, bl = e.bike && !e.oneway ? RIDE : 0;
  if (pr) put(1, 1, e.wr - pr, e.wr); if (pl) put(1, -1, -e.wl, -e.wl + pl);
  let hi = e.wr - pr - br - (pr ? 0 : .35), lo = -e.wl + pl + bl + (pl ? 0 : .35); const tight = hi - lo < (e.oneway ? 2.6 : 5.2);
  if (tight) { hi = e.wr - pr; lo = -e.wl + pl; } else { if (br) put(2, 1, e.wr - pr - br, e.wr - pr); if (bl) put(2, -1, -e.wl + pl, -e.wl + pl + bl); }
  let back = e.oneway ? 0 : Math.max(1, e.lanes >> 1), on = Math.max(1, e.lanes - back);
  const middle = e.oneway ? lo : back !== on && Math.min(hi, -lo) > 2.5 ? Math.min(Math.max(lo + (hi - lo) * back / (on + back), lo * .5), hi * .5) : (hi + lo) / 2 * (Math.abs(hi + lo) > 1.5 ? 1 : 0);
  while (on > 1 && (hi - middle) / on < 2.75) on--; while (back > 1 && (middle - lo) / back < 2.75) back--;
  const w = (hi - middle) / on, v = back ? (middle - lo) / back : 0;
  for (let i = 0; i < on; i++) put(4, 1, middle + w * i, middle + w * (i + 1)); for (let i = 0; i < back; i++) put(4, -1, lo + v * i, lo + v * (i + 1));
  return out;
}
function streets(g) {
  const bad = new Set(['steps', 'footway', 'path', 'pedestrian', 'cycleway', 'service', 'track', 'busway']), degree = new Uint8Array(g.nx.length);
  const drives = e => e.ride && !e.tunnel && e.len > 1 && RANK[e.cls] && !bad.has(e.cls); for (const e of g.edges) if (drives(e)) { degree[e.a]++; degree[e.b]++; }
  const trim = (e, n, s) => degree[n] > 2 || g.ctl[n] ? Math.max(s, 3) : Math.max(Math.min(s, 6), 1);
  const edges = g.edges.map(e => {
    let a = trim(e, e.a, e.sa), b = trim(e, e.b, e.sb); const k = Math.min(1, Math.max(.4, e.len - 1) / (a + b));
    return { a: e.a, b: e.b, name: e.name, bridge: e.bridge, pts: Array.from(e.pts), left: e.wl, right: e.wr, walk: e.tunnel || e.bridge ? 0 : e.walk, trim: [a * k, b * k], line: 4.4, speed: SPEED[e.cls] ?? 11.2 * (e.wl + e.wr < 8 ? .8 : 1), rank: RANK[e.cls] ?? 0,
      strips: drives(e) ? strips(e) : [], y: (x, z) => g.level(e, g.on(e, x, z).s) };
  });
  return { edges, nodes: Array.from(g.nx, (x, i) => ({ x, z: g.nz[i], control: [null, 'stop', 'signal'][g.ctl[i]] ?? null, edges: g.out[i] })) };
}

/* the lamps are drawn from a timetable that is read while the streets load: ours, so it must be there before everything else */
const clock = { time: 0 }; let map = null;
B.lights = null; B.timetable = graph => { if (!map) { map = streets(graph); B.lights = LIGHTS(map, clock); } return B.lights; };

/* ---------- ground and walls ---------- */
const GROUND = [['asphalt', 'road'], ['concrete', 'walk'], ['concrete', 'yard'], ['grass', 'park'], ['concrete', 'path'], ['sand', 'park'], ['timber', 'path'], ['grass', 'park'], ['flags', 'walk'], ['asphalt', 'road'], ['sand', 'water']].map(([s, kind]) => ['ground.' + s, kind]);
function footing(x, z, y, out) { const g = ctx.world.ground(x, z, y), [surface, kind] = GROUND[g.cls] ?? GROUND[0]; out.y = g.y; out.surface = surface; out.kind = g.deck ? 'road' : kind; out.nx = out.nz = 0; out.ny = 1; return out; }
const world = {
  footing, groundY: (x, z) => ctx.world.ground(x, z).y,
  push(probe, r) { const c = ctx.world.collide(probe.x, probe.z, r, probe.y); if (c.hit) { probe.x = c.x; probe.z = c.z; } },
  /* how much of the way from one place to another is free of houses and hills, 0 to 1; seen from y */
  sweep(ax, az, bx, bz, y) {
    const w = ctx.world, dx = bx - ax, dz = bz - az, far = Math.hypot(dx, dz), CELL = 8; let last = '';
    for (let d = 0; d < far; d += 4) if (w.height(ax + dx * d / far, az + dz * d / far) > y + .5) return d / far;
    for (let d = 0; d <= far; d += 2) {
      const i = Math.floor((ax + dx * d / far) / CELL), j = Math.floor((az + dz * d / far) / CELL), key = i + ',' + j; if (key === last) continue; last = key;
      for (const near of w.nearSlots(i, j)) for (const s of near.cells.get((i + 4096) * 8192 + j + 4096) ?? []) {
        if (near.who[s] >= 0) continue; const q = near.seg, ex = q[4 * s + 2] - q[4 * s], ez = q[4 * s + 3] - q[4 * s + 1], n = dx * ez - dz * ex; if (!n) continue;
        const ux = q[4 * s] - ax, uz = q[4 * s + 1] - az, t = (ux * ez - uz * ex) / n, u = (ux * dz - uz * dx) / n; if (t > 0 && t < .97 && u >= 0 && u <= 1) return t;
      }
    }
    return 1;
  },
  whereabouts(x, z) { const n = ctx.graph.nearest(x, z, 20, e => e.ride); return { street: n?.edge.name ?? '', place: ctx.graph.hoodAt(x, z) }; },
};

/* ---------- cars, drawn by the game. How many of a hundred are of each kind: ---------- */
const OFTEN = { hatch: 5, hybrid: 8, electric: 8, cuv: 9, suv: 8, wagon: 3, pickup: 5, minivan: 3, van: 3, truck: 2, taxi: 3, sedan: 10, fit: 4, robotaxi: 4, bus: 1, coach: 0 };
/* mass, grip and power of our car: the nearest one in shared/physics.js */
const DRIVES = { hatch: 'sedan', hybrid: 'sedan', electric: 'coupe', cuv: 'suv', suv: 'suv', wagon: 'sedan', pickup: 'pickup', minivan: 'suv', van: 'ambulance', truck: 'ambulance', cab: 'cab', sedan: 'sedan', fit: 'sedan', bus: 'bus', robotaxi: 'suv', coach: 'bus' };
let models = [];
const q = new Float32Array(4);
/* which way is up and ahead: from the heights of the axles and of the two sides */
function turned(yaw, pitch, roll) {
  const s = Math.sin(yaw), c = -Math.cos(yaw), n = Math.hypot(1, pitch), f = [s / n, pitch / n, c / n]; let l = [c, roll, -s]; const d = l[0] * f[0] + l[1] * f[1] + l[2] * f[2]; l = l.map((v, i) => v - d * f[i]); const m = Math.hypot(...l); l = l.map(v => v / m);
  const u = [f[1] * l[2] - f[2] * l[1], f[2] * l[0] - f[0] * l[2], f[0] * l[1] - f[1] * l[0]], t = l[0] + u[1] + f[2];
  if (t > 0) { const k = Math.sqrt(t + 1) * 2; q[3] = k / 4; q[0] = (u[2] - f[1]) / k; q[1] = (f[0] - l[2]) / k; q[2] = (l[1] - u[0]) / k; }
  else if (l[0] > u[1] && l[0] > f[2]) { const k = Math.sqrt(1 + l[0] - u[1] - f[2]) * 2; q[3] = (u[2] - f[1]) / k; q[0] = k / 4; q[1] = (u[0] + l[1]) / k; q[2] = (f[0] + l[2]) / k; }
  else if (u[1] > f[2]) { const k = Math.sqrt(1 + u[1] - l[0] - f[2]) * 2; q[3] = (f[0] - l[2]) / k; q[0] = (u[0] + l[1]) / k; q[1] = k / 4; q[2] = (f[1] + u[2]) / k; }
  else { const k = Math.sqrt(1 + f[2] - l[0] - u[1]) * 2; q[3] = (l[1] - u[0]) / k; q[0] = (f[0] + l[2]) / k; q[1] = (f[1] + u[2]) / k; q[2] = k / 4; }
  return q;
}
const LEFT = 128, RIGHT = 256, HAZARD = 64, BRAKE = 1;
let outside = false;                                                   // does this camera see our own car?
function draw_cars(night, lamps) {
  const { fleet } = cars, blink = brain.clock.time % .8 < .4;
  for (const r of brain.traffic.runners()) {
    const flash = r.signal === 2 ? HAZARD : 0;
    fleet.add(models[r.model].index, r.x, r.y, r.z, turned(r.yaw, (r.fy - r.by) / (r.front - r.rear), 0), 0, r.look, r.steer, r.rolled / .34, lamps | flash | (r.braking ? BRAKE : 0), 1, false, 0);
    if (lamps) fleet.beam(models[r.model].index, r.x, r.y, r.z, q, night, r.braking);
  }
  const own = models[B.own];
  if (outside) fleet.add(own.index, car.at.x, car.at.y, car.at.z, turned(car.yaw, Math.tan(car.pitch), Math.tan(-car.roll)), 0, .62, P.steering_angle(), car.turned.front, lamps | (car.braking > .05 ? BRAKE : 0), 1, false, 0);
  if (lamps) fleet.beam(own.index, car.at.x, car.at.y, car.at.z, turned(car.yaw, Math.tan(car.pitch), 0), night * .3, car.braking > .05);
}
/* parked cars stand in the tiles, ten numbers each: place in the tile, turn (4), look, -, kind */
function parked(x, z, far) {
  const out = [];
  for (const t of cars.fleet.lots.values()) {
    if (x < t.x - far || z < t.z - far || x > t.x + 256 + far || z > t.z + 256 + far) continue;
    const c = t.p.cars; for (let i = 0; i < t.p.n * 10; i += 10) {
      const px = t.x + c[i], pz = t.z + c[i + 2]; if (Math.abs(px - x) + Math.abs(pz - z) > far) continue;
      const [qx, qy, qz, qw] = c.subarray(i + 3, i + 7), m = models.find(m => m.index === c[i + 9]); if (!m) continue;
      out.push({ key: `${t.x},${t.z},${i}`, x: px, z: pz, yaw: Math.atan2(2 * (qx * qz + qw * qy), 2 * (qx * qx + qy * qy) - 1), length: m.length, width: m.width, height: m.height });
    }
  }
  return out;
}

/* ---------- people, drawn by the game ---------- */
let cast = [], shown = [], names = [];
function draw_people() {
  const { walkers } = brain, same = cast.length === walkers.length && walkers.every((w, i) => cast[i] === w);
  if (!same) {
    cast = [...walkers]; shown = cast.map(w => { const f = names[Math.floor(w.kind * names.length)], tall = .97 + w.look * .08; return { f, scale: tall, look: w.look, clip: 'idle', x: 0, y: 0, z: 0, yaw: 0, at: 0, set(row, n) { row[n + 11] = 1; } }; });
    people.line(shown);
  }
  cast.forEach((w, i) => {
    const o = shown[i], { clips } = people.herd.figures[o.f].rig, clip = w.gait > .3 ? 'walk' : 'idle', c = clips[clip];
    o.x = w.x; o.y = w.y; o.z = w.z; o.yaw = Math.PI - w.yaw; o.clip = clip; o.at = c.dist ? w.walked / (c.dist * o.scale) % 1 : (brain.clock.time + w.look * 9) / c.time % 1;
  });
}

/* ---------- once a tick ---------- */
function moved(n, features) {
  if (B.live) {                                                        // a person drives: real time, in steps of at most 1/120 s
    if (B.paused) return;
    const k = Math.max(1, Math.ceil(n * 120 - .01)), dt = n / k, keys = B.keys();
    for (let i = 0; i < k; i++) { brain.follow(car); P.step(dt); brain.step(dt); P.drive(car, dt, keys); features(dt); }
    return ride();
  }
  for (; left > 0; left--) {
    brain.follow(car); P.step(DT); brain.step(DT); P.drive(car, DT, P.pilot); features(DT);
  }
  ride();
}
/* the game loads streets around, and measures detail from, its scooter: that is where our car is */
function ride() { const r = ctx.ride; r.x = car.at.x; r.z = car.at.z; r.y = car.at.y; r.yaw = car.yaw; r.speed = car.speed; }
let shot = null;                                                       // what the city itself was drawn into, for the depth
async function open() {
  for (let i = 0; !globalThis.scoot?.ready; i++) { if (globalThis.scoot?.error > 5 || i > 1500) throw Error('the city did not finish loading'); await wait(50); }
  const { scoot } = globalThis; city = scoot.ctx; ctx = city;
  cars = scoot.features.find(f => f.name === 'cars'); people = scoot.features.find(f => f.name === 'people');
  const sizes = Object.values(await import('/cab/kinds.js')).find(v => Array.isArray(v) && v[0]?.id);
  models = sizes.map((k, index) => { const name = k.id === 'robo' ? 'robotaxi' : k.id; return { name: name === 'taxi' ? 'cab' : name, index, kind: name === 'bus' || name === 'coach' ? 'bus' : name === 'truck' ? 'truck' : name === 'van' ? 'van' : name === 'taxi' ? 'taxi' : 'car', length: k.len, width: k.wide, height: k.high, front: k.front, rear: k.rear, often: OFTEN[name] }; });
  names = Object.keys(people.herd.figures)
    .filter(n => !n.includes('+')).filter(n => { const c = people.herd.figures[n].rig?.clips; return c?.walk && c.idle; });
  for (const m of models) if (B.city.vehicles[m.name]) B.city.vehicles[m.name].size = [m.length, m.width, m.height];
  if (B.live) history.replaceState(null, '', address); else hold();
  brain = BRAIN({ streets: (B.timetable(city.graph), map), lights: B.lights, clock, footing, seed: B.seed, cars: B.amount.cars, people: B.amount.people, models });
  car = P.car = CAR(footing); B.own = models.findIndex(m => m.name === B.vehicle); if (B.own < 0) throw Error(`no vehicle "${B.vehicle}" in this city; there are: ${models.map(m => m.name).join(', ')}`);
  B.city.choose(B.vehicle);
  const rider = { at: car.at, get yaw() { return car.yaw; }, get pitch() { return car.pitch; } }, bench = { camera: city.camera, renderer: city.renderer, rider, world, movers: brain.movers };
  P.start(bench, () => {}, { x: 0, y: 0, z: 0, set(x, y, z) { this.x = x; this.y = y; this.z = z; } });
  car.place(B.start.x, B.start.z, B.start.yaw); brain.start(car); B.traffic = brain.traffic; bench.canvas = city.canvas;
  cars.guests.add(draw_cars);
  city.ride.advance = moved;
  if (B.live) { city.input.enabled = false; city.eyes.frame = n => { draw_people(); outside = B.outside; B.camera(city.camera, n); B.frame(n); }; outside = B.outside; return { ctx: bench, P }; }
  city.eyes.frame = () => { draw_people(); B.follow(); };
  const paint = city.render, { render } = city.renderer;
  city.renderer.render = function (scene, camera) { if (scene === city.scene && camera === city.camera) shot = this.getRenderTarget()?.depthTexture ?? null; return render.call(this, scene, camera); };
  city.render = () => B.look(paint);
  return { ctx: bench, P };
}
/* ---------- for the playable game ---------- */
const NAMES = { sedan: 'Old sedan', hybrid: 'Hybrid', electric: 'Electric', hatch: 'Hatchback', wagon: 'Station wagon', cuv: 'Compact SUV', suv: 'Large SUV', pickup: 'Pickup', minivan: 'Minivan', cab: 'Taxi', robotaxi: 'Robotaxi', van: 'Van', truck: 'Box truck', bus: 'City bus', coach: 'Coach' };
const PLACES = {
  'Lombard Street': B.home,
  'Painted Ladies': { x: 420.0, z: -606.2, yaw: 2.981 },
  'Castro': { x: 255.7, z: 1349.0, yaw: -0.065 },
  'Columbus Avenue': { x: 2217.7, z: -3530.5, yaw: 2.290 },
  'Geary Boulevard': { x: 1115.4, z: -1715.5, yaw: -1.641 },
  'Filbert Street hill': { x: 1453.0, z: -3317.6, yaw: -1.728 },
  'Haight Street': { x: 609.9, z: -232.2, yaw: -1.714 },
  'Market Street': { x: 3524.3, z: -2478.4, yaw: -2.352 },
  'Embarcadero': { x: 4363.1, z: -1323.6, yaw: 0.059 },
  'Great Highway': { x: -6365.6, z: 687.0, yaw: 3.043 },
  'Chinatown': { x: 2803.5, z: -2406.1, yaw: -0.160 },
  'Twin Peaks': { x: -873.3, z: 2276.5, yaw: 1.892 },
};
/* the shared picker draws the game's own models: the near ones, turned to look along -z, with the sheet's paint mask as the picker wants it */
async function picker_models({ mesh, models: out, linear, sheet, gl }, wanted) {
  const image = await createImageBitmap(await (await fetch('cars/atlas.webp')).blob(), { premultiplyAlpha: 'none', colorSpaceConversion: 'none' }), w = Math.min(2048, image.width), h = Math.round(image.height * w / image.width);
  const pen = new OffscreenCanvas(w, h).getContext('2d', { willReadFrequently: true }); pen.drawImage(image, 0, 0, w, h); const pixels = pen.getImageData(0, 0, w, h), d = pixels.data;
  for (let i = 3; i < d.length; i += 4) d[i] = 255 - Math.max(0, d[i] - 128);
  sheet(w, h, 1); gl.texSubImage3D(gl.TEXTURE_2D_ARRAY, 0, 0, 0, 0, w, h, 1, gl.RGBA, gl.UNSIGNED_BYTE, d); gl.generateMipmap(gl.TEXTURE_2D_ARRAY); gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  for (const name of wanted) {
    const m = models.find(m => m.name === name), body = cars.fleet.bodies[m.index], g = body.sets[0].g, of = k => g.attributes[k].array, turned = (a, n) => { const b = a.slice(); for (let i = 0; i < b.length; i += n) { b[i] = -b[i]; b[i + 2] = -b[i + 2]; } return b; };
    const mat = of('mat'), fin = new Uint8Array(mat.length); for (let i = 0; i < mat.length; i += 4) { const k = mat[i] & 15; fin[i + 1] = k === 2 || k === 12 ? 1 : k === 3 || k === 4 ? 2 : 0; fin[i + 2] = mat[i + 3]; }
    const columns = [[turned(of('position'), 3), 3], [turned(of('normal'), 4), 4], [Float32Array.from(of('uv'), v => v / 65535), 2], [fin, 4]], { start: from, count } = body.pane.g.drawRange, all = g.index.array;
    out[name] = { kind: 0, paint: () => [200, 202, 204].map(linear), parts: [mesh(new Uint32Array(all.subarray(0, g.drawRange.count)), ...columns), { ...mesh(new Uint32Array(all.subarray(from, from + count)), ...columns), clear: true }] };
  }
}
B.city = {
  title: 'San Francisco', places: PLACES, vehicles: Object.fromEntries(Object.entries(NAMES).map(([k, label]) => [k, { label, size: [4.8, 1.9, 1.5] }])),
  models: picker_models,
  choose(name) { B.own = models.findIndex(m => m.name === name); const m = models[B.own]; P.fit(DRIVES[m.name], [m.length, m.width, m.height, m.front, -m.rear]); if (car.at.x || car.at.z) car.height(0); },
  there: (x, z, r) => city.world.settled(x, z, r),
  road(x, z, yaw) { const e = ctx.graph.street(x, z); if (!e) return null; const s = e.edge, i = map.edges[s.i ?? ctx.graph.edges.indexOf(s)], own = i.strips.filter(k => k.kind === 4), dx = e.dx, dz = e.dz; let on = own.filter(k => k.dir === (Math.sin(yaw) * dx - Math.cos(yaw) * dz >= 0 ? 1 : -1)); if (!on.length) on = own; if (!on.length) return null; const k = on[0]; return { x: e.x - dz * k.at, z: e.z + dx * k.at, yaw: Math.atan2(dx * k.dir, -dz * k.dir) }; },
  open, parked, step: async dt => step(dt),
  async ready(full) {
    const w = city.world, far = full ? 420 : NEAR;
    for (let i = 0; i < 1500; i++) { if (w.settled(car.at.x, car.at.z, far) && (!full || !w.busy && city.warm.idle && !city.warm.left)) return; step(0); await wait(3); }
    throw Error('the streets around the car did not load');
  },
  fresh() { const { speed } = car; city.time = clock.time; car.place(car.at.x, car.at.z, car.yaw); car.speed = speed; },
  /* one view of several: what is near, far or behind is decided anew for each, and our own car is not drawn from inside */
  paint(v, paint, views) {
    const c = v.camera; outside = Math.abs(c.forward) > P.me.hl || Math.abs(c.right) > P.me.hw || c.up > P.me.tall + .1;
    if (v !== views[0]) city.renderer._nodes.nodeFrame.update();         // it draws a scene once per frame: this is another one
    for (const f of scoot.features) if (f.name !== 'light') f.frame?.(0, city); city.scene.updateMatrixWorld(); paint();
  },
  depth() { return { texture: city.renderer.backend.get(shot).texture, jitter: [0, 0] }; },
  hour(h) { city.emit('daytime', { hour: h, now: true }); },
  somebody: () => brain.somebody(),
  get brain() { return brain; },
};
})();
