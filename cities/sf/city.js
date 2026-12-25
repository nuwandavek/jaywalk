/* San Francisco: what shared/bench.js (a program drives), shared/play.js (a person drives) and shared/brain.js need to know about this game.
   Its own scooter, cars and people stay at home; the streets, hills, houses and light are its own, and it draws our cars and people. */
(() => {
'use strict';
const B = globalThis.CABBENCH ?? globalThis.CABPLAY; if (!B) return;
const P = globalThis.CABPHYS, wait = B.wait, DT = 1 / 120;
const HOUR = 14, NEAR = 260;                                           // metres around the car where everything must be there before the world moves on
let ctx, city, brain, car, cars, people;

/* ask the game for the start, and to leave out what moves on its own or belongs to a visit in the browser */
const HOME = { x: 1458.4, z: -3529.4, yaw: 1.41, street: 'Lombard Street', place: 'Russian Hill' };      // the top of the crooked block
B.setup?.({ title: 'San Francisco', home: HOME, traffic: { light: { cars: 14, people: 60 }, normal: { cars: 34, people: 150 }, busy: { cars: 60, people: 250 } } });
const address = location.pathname + location.search;
{ const { x, z, yaw } = B.start, q = new URLSearchParams({ at: [x, z, yaw * 180 / Math.PI], traffic: 0, q: B.live ? { fast: 'low', best: 'high' }[B.graphics] ?? 'medium' : { fast: 'high', low: 'low' }[B.graphics] ?? 'high', hour: HOUR, unseen: 0,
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
/* the Golden Gate Bridge: the game closes it to its bikes, but cars may use it, and people walk beside the road. In metres right of the middle of the
   three lanes: the railing at 5.5, the footpath from 6.4 to 8.9 */
const GATE = { name: 'Golden Gate Bridge', rail: 5.4, from: 6.4, to: 8.9, lines: [] };
function gate(x, z) {
  if (x < -3850 || x > -3390 || z < -6960 || z > -4180) return null; let least = 100, got = null;
  for (const p of GATE.lines) for (let i = 0; i + 3 < p.length; i += 2) {
    const dx = p[i + 2] - p[i], dz = p[i + 3] - p[i + 1], l = Math.hypot(dx, dz) || 1, s = Math.min(l, Math.max(0, ((x - p[i]) * dx + (z - p[i + 1]) * dz) / l)), d = Math.hypot(x - p[i] - dx / l * s, z - p[i + 1] - dz / l * s);
    if (d < least) { least = d; got = { off: ((z - p[i + 1]) * dx - (x - p[i]) * dz) / l, nx: -dz / l, nz: dx / l }; }
  }
  return got;
}
function streets(g) {
  GATE.lines = g.edges.filter(e => e.name === GATE.name && e.wr === 5.5).map(e => Array.from(e.pts));
  const bad = new Set(['steps', 'footway', 'path', 'pedestrian', 'cycleway', 'service', 'track', 'busway']), degree = new Uint8Array(g.nx.length);
  const drives = e => (e.ride || e.name === GATE.name) && !e.tunnel && e.len > 1 && RANK[e.cls] && !bad.has(e.cls); for (const e of g.edges) if (drives(e)) { degree[e.a]++; degree[e.b]++; }
  const trim = (e, n, s) => degree[n] > 2 || g.ctl[n] ? Math.max(s, 3) : Math.max(Math.min(s, 6), 1);
  const edges = g.edges.map(e => {
    let a = trim(e, e.a, e.sa), b = trim(e, e.b, e.sb); const k = Math.min(1, Math.max(.4, e.len - 1) / (a + b));
    return { a: e.a, b: e.b, name: e.name, bridge: e.bridge, pts: Array.from(e.pts), left: e.wl, right: e.wr, walk: e.tunnel || e.bridge && e.name !== GATE.name ? 0 : e.walk, trim: [a * k, b * k], line: 4.4, speed: SPEED[e.cls] ?? 11.2 * (e.wl + e.wr < 8 ? .8 : 1), rank: RANK[e.cls] ?? 0,
      strips: drives(e) ? strips(e) : [], y: (x, z) => g.level(e, g.on(e, x, z).s) };
  });
  return { edges, nodes: Array.from(g.nx, (x, i) => ({ x, z: g.nz[i], control: [null, 'stop', 'signal'][g.ctl[i]] ?? null, edges: g.out[i] })) };
}

/* the lamps are drawn from a timetable that is read while the streets load: ours, so it must be there before everything else */
const clock = { time: 0 }; let map = null;
B.lights = null; B.timetable = graph => { if (!map) { map = streets(graph); B.lights = LIGHTS(map, clock); } return B.lights; };

/* ---------- ground and walls ---------- */
const GROUND = [['asphalt', 'road'], ['concrete', 'walk'], ['concrete', 'yard'], ['grass', 'park'], ['concrete', 'path'], ['sand', 'park'], ['timber', 'path'], ['grass', 'park'], ['flags', 'walk'], ['asphalt', 'road'], ['sand', 'water']].map(([s, kind]) => ['ground.' + s, kind]);
function footing(x, z, y, out) { const g = ctx.world.ground(x, z, y), [surface, kind] = GROUND[g.cls] ?? GROUND[0]; out.y = g.y; out.surface = surface; out.kind = !g.deck ? kind : gate(x, z)?.off > GATE.from ? 'walk' : 'road'; out.nx = out.nz = 0; out.ny = 1; return out; }
/* Walls, parked cars, trees and stairs come with their street. Cafe tables, fences of building sites and tents are put there some pictures later, sooner or later
   depending on the computer: a run that must repeat leaves them out. So we note, as the obstacles of a tile are made, what is there from the start. */
{ let game; Object.defineProperty(window, 'scoot', { configurable: true, get: () => game, set(v) {
  game = v; const w = v.ctx.world, { obstacles, solid } = w;
  w.obstacles = function (d) { const near = obstacles.call(this, d); near.first = near.round.length; near.late = new Set(); return near; };
  w.solid = function (t, name, list) { const at = () => this.slots.get(`${t.i}_${t.j}`)?.near, from = at()?.fat.length; solid.call(this, t, name, list); const near = at(); if (near && name !== 'stairs') for (let i = from; i < near.fat.length; i++) near.late.add(i); };
} }); }
/* push a round thing out of whatever stands there; true = it touched something */
function bump(at, r) {
  const w = ctx.world, CELL = 8; let touched = false; if (at.y > w.height(at.x, at.z) + 2.2 && w.ground(at.x, at.z, at.y).deck) {
    const g = gate(at.x, at.z); if (!g) return false; const on = g.off > GATE.from - .4, to = on ? Math.min(GATE.to - r, Math.max(GATE.from + r, g.off)) : Math.min(GATE.rail - r, Math.max(r - GATE.rail, g.off));
    if (Math.abs(to - g.off) < 1e-6) return false; at.x += g.nx * (to - g.off); at.z += g.nz * (to - g.off); return true;
  }
  for (let turn = 0; turn < 3; turn++) {
    let moved = false; const out = (x, z, far) => { const dx = at.x - x, dz = at.z - z, d = Math.hypot(dx, dz); if (d < far && d > 1e-6) { at.x += dx / d * (far - d); at.z += dz / d * (far - d); moved = touched = true; } };
    for (let i = Math.floor((at.x - r - 1) / CELL), i1 = Math.floor((at.x + r + 1) / CELL); i <= i1; i++) for (let j = Math.floor((at.z - r - 1) / CELL), j1 = Math.floor((at.z + r + 1) / CELL); j <= j1; j++) for (const near of w.nearSlots(i, j)) {
      const key = (i + 4096) * 8192 + j + 4096, q = near.seg;
      for (const s of near.cells.get(key) ?? []) { if (!B.live && near.late.has(s)) continue; const x = q[4 * s], z = q[4 * s + 1], dx = q[4 * s + 2] - x, dz = q[4 * s + 3] - z, t = Math.min(1, Math.max(0, ((at.x - x) * dx + (at.z - z) * dz) / (dx * dx + dz * dz || 1))); out(x + dx * t, z + dz * t, r + near.fat[s]); }
      for (const s of near.rcell.get(key) ?? []) { if (!B.live && s >= near.first) continue; const o = near.round[s]; out(o.x, o.z, r + o.r); }
    }
    if (!moved) break;
  }
  return touched;
}
const world = {
  footing, groundY: (x, z) => ctx.world.ground(x, z).y,
  push(probe, r) { return bump(probe, r); },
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
  whereabouts(x, z) { if (gate(x, z)) return { street: GATE.name, place: '' }; const n = ctx.graph.nearest(x, z, 20, e => e.ride); return { street: n?.edge.name ?? '', place: ctx.graph.hoodAt(x, z) }; },
};

/* ---------- cars, drawn by the game. How many of a hundred are of each kind: ---------- */
const OFTEN = { hatch: 5, hybrid: 8, electric: 8, cuv: 9, suv: 8, wagon: 3, pickup: 5, minivan: 3, van: 3, truck: 2, taxi: 3, sedan: 10, fit: 4, robotaxi: 4, bus: 1, coach: 0 };
const SHARED = { coupe: 4, classic: 1, police: .6, ambulance: .4, fire: .3 };      // from the shared garage; everything else in it can be asked for by a scene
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
let garage = null, mine = null, rows = null, chosen = '', lit = 0;                  // our own car comes from the shared garage; lit: the car whose headlight beams it borrows
async function choose(name) {
  chosen = name; GARAGE.fit(name); if (car.at.x || car.at.z) car.height(0);
  const { THREE } = globalThis.scoot, { TSL } = THREE;
  garage ??= GARAGE.open({ Group: THREE.Group, Mesh: THREE.Mesh, Geometry: THREE.BufferGeometry, Attribute: THREE.BufferAttribute, Physical: THREE.MeshPhysicalNodeMaterial, Color: THREE.Color, Texture: THREE.Texture,
    uniform: TSL.uniform, attribute: TSL.attribute, vec3: TSL.vec3, float: TSL.float, sample: TSL.texture, scene: ctx.scene }, [name]);
  await (await garage).learn(name); if (chosen !== name) return;
  if (mine) ctx.scene.remove(mine.root); mine = (await garage).car(name); lit = beams(P.me.hl * 2, P.me.tall);
  rows ??= (await garage).row(); B.stock = async wanted => (await garage).stock(models, wanted);
}
const beams = (length, height) => models.findIndex(m => m.name === (length > 10 ? 'bus' : height > 1.7 ? 'suv' : 'sedan'));
let outside = false;                                                   // does this camera see our own car?
/* at night the lamps of our cars shine from far away too, white in front and red behind, as those of the city's own cars do: a small bright picture for each car */
let shine;
function glow() {
  const { THREE } = globalThis.scoot, { TSL: T } = THREE, MOST = 128;
  if (!shine) {
    const g = new THREE.InstancedBufferGeometry(), four = n => { const a = new THREE.InstancedBufferAttribute(new Float32Array(MOST * 4), 4); a.setUsage(THREE.DynamicDrawUsage); g.setAttribute(n, a); return a; };
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3)); g.setIndex([0, 1, 2, 0, 2, 3]);
    shine = { at: four('at'), to: four('to'), night: T.uniform(0), g };
    const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide }); m.fog = false; m.toneMapped = false;
    const colour = T.varying(T.vec3(0)), shape = T.varying(T.vec3(0)), at = T.attribute('at', 'vec4'), to = T.attribute('to', 'vec4'), corner = T.positionGeometry;
    m.vertexNode = T.Fn(() => {
      const f = T.vec3(to.x, to.y, to.z), eye = T.cameraPosition.sub(at.xyz), far = T.max(T.length(eye), 1).toVar(), face = T.dot(f, eye).div(far).toVar(), front = T.step(0, face);
      const p = T.cameraViewMatrix.mul(T.vec4(at.xyz.add(f.mul(at.w).mul(front.mul(2).sub(1))).add(T.vec3(0, .72, 0)), 1)), least = T.mix(T.float(.28), T.float(.4), front);
      const size = T.max(least, far.mul(.0012)).toVar(), strong = T.pow(T.min(least.div(size), 1), .62).mul(T.clamp(far.sub(12).div(90), 0, 1)).mul(shine.night).toVar(), apart = T.abs(face).mul(to.w).toVar();
      colour.assign(T.mix(T.vec3(1, .035, .012).mul(T.abs(face).mul(4.2).add(1.4)), T.vec3(1, .9, .74).mul(T.abs(face).pow(2).mul(9).add(1.1)), front).mul(strong));
      const o = T.vec2(corner.x.mul(size.add(apart)), corner.y.mul(size)).toVar(); shape.assign(T.vec3(o.div(size), apart.div(size)));
      return T.cameraProjectionMatrix.mul(T.vec4(p.xy.add(o), p.z.add(.3), 1));
    })();
    const spot = side => T.exp(shape.x.sub(side).mul(shape.x.sub(side)).add(shape.y.mul(shape.y)).mul(-5)).sub(.0067).max(0);
    m.colorNode = colour.mul(spot(shape.z).add(spot(shape.z.negate()))).mul(.6);
    const mesh = new THREE.Mesh(g, m); mesh.frustumCulled = false; mesh.renderOrder = 8; ctx.scene.add(mesh); shine.mesh = mesh;
  }
  return { begin(night) { this.n = 0; shine.night.value = night; },
    add(r, m) { if (this.n >= MOST) return; const i = this.n++ * 4, tilt = Math.atan((r.fy - r.by) / (r.front - r.rear)), c = Math.cos(tilt); shine.at.array.set([r.x, r.y, r.z, m.length / 2 + .1], i); shine.to.array.set([Math.sin(r.yaw) * c, Math.sin(tilt), -Math.cos(r.yaw) * c, m.width * .36], i); },
    end() { shine.g.instanceCount = this.n; shine.mesh.visible = this.n > 0; shine.at.needsUpdate = shine.to.needsUpdate = true; } };
}
let glows;
function draw_cars(night, lamps) {
  if (lamps) glows ??= glow(); glows?.begin(lamps ? night : 0);
  const { fleet } = cars, eye = city.camera.position; rows?.begin();
  const patch = (at, [x, y, z, w], hw, hl) => { const { blob, o } = fleet, i = blob.next(); blob.data.set([at.x - o.x, at.y, at.z - o.z, 1, x, y, z, w, hw + .22, hl + .2], i); };      // the dark patch under a car of the garage
  for (const r of brain.traffic.runners()) {
    const flash = r.signal === 2 ? HAZARD : 0, m = models[r.model];
    if (lamps) glows.add(r, m);
    if (m.shared) {
      const t = turned(r.yaw, (r.fy - r.by) / (r.front - r.rear), 0), [x, y, z, w] = t;
      rows?.add(m.name, { at: r, turn: { x: -z, y: w, z: x, w: -y }, steer: r.steer, rolled: r.rolled, brake: +r.braking, night, paint: GARAGE.tint(r.look) }, Math.hypot(r.x - eye.x, r.y - eye.y, r.z - eye.z));
      patch(r, t, m.width / 2, m.length / 2); if (lamps) fleet.beam(beams(m.length, m.height), r.x, r.y, r.z, t, night * .3, r.braking);
      continue;
    }
    fleet.add(models[r.model].index, r.x, r.y, r.z, turned(r.yaw, (r.fy - r.by) / (r.front - r.rear), 0), 0, r.look, r.steer, r.rolled / .34, lamps | flash | (r.braking ? BRAKE : 0), 1, false, 0);
    if (lamps) fleet.beam(models[r.model].index, r.x, r.y, r.z, q, night, r.braking);
  }
  glows?.end();
  const [x, y, z, w] = turned(car.yaw, Math.tan(car.pitch), Math.tan(-car.roll));      // the garage's cars look the other way: half a turn
  mine?.set({ at: car.at, turn: { x: -z, y: w, z: x, w: -y }, steer: P.steering_angle(), rolled: car.turned.front * P.WHEEL, brake: +(car.braking > .05), night, paint: B.paint, seen: outside });
  if (outside) patch(car.at, [x, y, z, w], P.me.hw, P.me.hl);
  if (lamps) fleet.beam(lit, car.at.x, car.at.y, car.at.z, turned(car.yaw, Math.tan(car.pitch), 0), night * .3, car.braking > .05);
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

/* ---------- where people like to be: benches, bus stops, before the shops, on squares. From the game's own tiles ---------- */
const kept = new WeakMap(); let hour = HOUR;
function sights(d) {
  let got = kept.get(d); if (got) return got; got = { spots: [], shops: [] }; kept.set(d, got); const { a, x0, z0 } = d, seed = d.i * 7919 + d.j * 104729;
  a.p_kind?.forEach((k, i) => { if (k === 4 || k === 7) got.spots.push(...(k === 4 ? CROWD.bench : CROWD.stop)(x0 + a.p_pos[2 * i] / 50, z0 + a.p_pos[2 * i + 1] / 50, Math.PI - a.p_yaw[i] / 32768 * Math.PI, seed + i)); });
  let ring = 0, first = 0;
  a.b_h?.forEach((_, b) => {
    for (let r = 0; r < a.b_rings[b]; r++) {
      const n = a.b_ring[ring++], at = i => [x0 + a.b_pts[2 * (first + i % n)] / 50, z0 + a.b_pts[2 * (first + i % n) + 1] / 50];
      if (!r && a.b_trade[b] && !a.b_min[b]) {
        let area = 0; for (let i = 0; i < n; i++) { const [x, z] = at(i), [u, v] = at(i + 1); area += x * v - u * z; }
        for (let i = 0; i < n; i++) {
          const [x, z] = at(i), [u, v] = at(i + 1), l = Math.hypot(u - x, v - z), side = area > 0 ? 1 : -1, nx = (v - z) / l * side, nz = -(u - x) / l * side; if (l < 3) continue;
          for (let k = 0, m = Math.max(1, Math.floor(l / 7)); k < m; k++) { const t = (k + .5) / m, px = x + (u - x) * t, pz = z + (v - z) * t; if (GROUND[d.surface(px + nx * 1.2, pz + nz * 1.2)]?.[1] !== 'walk') continue; got.shops.push([px, pz]); got.spots.push(...CROWD.front(px, pz, Math.atan2(nx, -nz), seed + (first + i) * 16 + k)); }
        }
      }
      first += n;
    }
  });
  for (let i = 0; i < 20; i++) for (let j = 0; j < 20; j++) { const h = k => CROWD.hash(seed + i * 20 + j, k), x = x0 + (i + h(0)) * 12.8, z = z0 + (j + h(1)) * 12.8; if (h(2) < .5 && d.surface(x, z) === 8) got.spots.push(...CROWD.square(x, z, seed + i * 20 + j)); }
  return got;
}
/* the tiles around a place that are there in full, always in the same order */
function tiles(x, z, r) { const out = []; for (let i = Math.floor((x - r) / 256); i <= Math.floor((x + r) / 256); i++) for (let j = Math.floor((z - r) / 256); j <= Math.floor((z + r) / 256); j++) { const t = ctx.world.slots.get(`${i}_${j}`); if (t?.lod === 0 && t.data) out.push(t.data); } return out; }
const town = { ...world,
  loaded(x, z) { if (gate(x, z)) return true; const t = ctx.world.slot(x, z); return t?.lod === 0 && !!t.near; }, hour: () => hour,
  spots: (x, z, r) => tiles(x, z, r).flatMap(d => sights(d).spots.filter(s => Math.hypot(s.x - x, s.z - z) < r)),
  busy(x, z, rank) { let n = 0; for (const d of tiles(x, z, 35)) for (const [u, v] of sights(d).shops) if (Math.hypot(u - x, v - z) < 35) n++; return Math.min(1, .1 + rank * .05 + n * .06); } };

/* ---------- people: shared/crowd.js says what they do, the game draws its own figures doing it ---------- */
const STANDS = ['idle', 'sit', 'lean', 'listen', 'text', 'call', 'idle', 'look', 'idle', 'cheer', 'wave', 'jog', 'argue', 'photo', 'idle', 'cheer', 'talk', 'wave', 'idle2', 'listen'];
function clip(p, gait) {
  const { DOING: D, HAS } = CROWD, still = p.seed % 100 / 100;
  if (gait > .3) return p.pace > 1.95 ? 'jog' : p.doing === D.Phone ? 'wtext' : p.doing === D.Call ? 'wcall' : p.with & HAS.Dog ? 'wdog' : p.pace > 1.5 ? 'brisk' : p.with & (HAS.Tote | HAS.PaperBag) ? 'wbag' : p.pace < 1.05 ? 'stroll' : 'walk';
  if (p.seat) return p.doing === D.Phone ? 'sittext' : still < .5 ? 'sit' : 'sit2';
  if (p.doing === D.Talk || p.doing === D.Stand && p.gesture > .4) return p.gesture < .5 ? 'listen' : still < .2 ? 'laugh' : 'talk';
  return p.doing === D.Stand && still < .4 ? 'idle2' : STANDS[p.doing] ?? 'idle';
}
const drawn = new Map(), owners = [];                                    // who is on the stage: person -> { who, guest }
function draw_people() {
  const { guests } = people, eye = city.camera.position, mix = (a, b, k) => a + (b - a) * k; owners.length = 0;
  for (const p of brain.walkers) {
    let has = drawn.get(p); const near = p.here && Math.hypot(p.x - eye.x, p.z - eye.z) < 140;
    if (has && (!near || has.who !== p.who)) { guests.drop(has.guest); drawn.delete(p); has = null; } if (!near) continue;
    const k = brain.blend(p), x = mix(p.px, p.x, k), y = mix(p.py, p.y, k), z = mix(p.pz, p.z, k), yaw = Math.PI - (p.pyaw + Math.atan2(Math.sin(p.yaw - p.pyaw), Math.cos(p.yaw - p.pyaw)) * k), does = clip(p, mix(p.pgait, p.gait, k));
    if (!has) { const guest = guests.take({ x, y, z, yaw, clip: does, seed: p.seed }); if (!guest) continue; drawn.set(p, has = { who: p.who, guest, dog: 0 }); }
    const g = has.guest; guests.play(g, does); Object.assign(g, { x, y, z, yaw, fade: p.shown, look: -mix(p.plook, p.look, k), pitch: p.fall?.pitch, roll: p.fall?.lean });
    if (p.with & CROWD.HAS.Dog) owners.push(Object.assign(has.owner ??= { dog: 0, pram: -1 }, { on: true, x, y, z, yaw, v: p.pace, vx: 0, vz: 0, at: 0, fade: p.shown, f: g.f, clip: g.now, ph: g.ph, rate: 0, scale: g.scale }));
  }
  for (const d of people.zoo.dogs) if (d.owner && !owners.includes(d.owner)) d.owner.on = false;
}
/* the game's own crowd stays at home; its dogs go with our people */
function hire() {
  const own = people.crowd, { zoo, ways } = people; own.ready = false; own.clear(); own.step = () => ways.refresh(); own.fill = () => {};
  people.guests.solid = () => {};                                       // figures are only pictures: nobody bumps into their own
  zoo.crowd = { people: owners, clock: 0, density: 1, get eyeX() { return own.eyeX; }, get eyeZ() { return own.eyeZ; }, get fwdX() { return own.fwdX; }, get fwdZ() { return own.fwdZ; } };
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
let slim = null, shot = null;                                                       // what the city itself was drawn into, for the depth
async function open() {
  for (let i = 0; !globalThis.scoot?.ready; i++) { if (globalThis.scoot?.error > 5 || i > 1500) throw Error('the city did not finish loading'); await wait(50); }
  const { scoot } = globalThis; city = scoot.ctx; ctx = city;
  cars = scoot.features.find(f => f.name === 'cars'); people = scoot.features.find(f => f.name === 'people'); slim = SQUEEZE(city.renderer, B.live ? 1200 : 250);
  const sizes = Object.values(await import('/cab/kinds.js')).find(v => Array.isArray(v) && v[0]?.id);
  models = sizes.map((k, index) => { const name = k.id === 'robo' ? 'robotaxi' : k.id; return { name: name === 'taxi' ? 'cab' : name, index, kind: name === 'bus' || name === 'coach' ? 'bus' : name === 'truck' ? 'truck' : name === 'van' ? 'van' : name === 'taxi' ? 'taxi' : 'car', length: k.len, width: k.wide, height: k.high, front: k.front, rear: k.rear, often: OFTEN[name] }; });
  for (const m of GARAGE.traffic(SHARED)) if (!models.some(o => o.name === m.name)) models.push(m);
  hire();
  if (B.live) history.replaceState(null, '', address); else hold();
  brain = BRAIN({ streets: (B.timetable(city.graph), map), lights: B.lights, clock, footing, seed: B.seed, cars: B.amount.cars, people: Math.min(B.amount.people, people.guests.left - 4), models, town });
  car = P.car = CAR(footing);
  await B.city.choose(B.vehicle);
  const rider = { at: car.at, get yaw() { return car.yaw; }, get pitch() { return car.pitch; } }, bench = { camera: city.camera, renderer: city.renderer, rider, world, movers: brain.movers };
  P.start(bench, () => {}, { x: 0, y: 0, z: 0, set(x, y, z) { this.x = x; this.y = y; this.z = z; } });
  car.place(B.start.x, B.start.z, B.start.yaw); brain.start(car); B.traffic = brain.traffic; B.life = { again(first) { if (first) brain.start(car, first); } }; bench.canvas = city.canvas;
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
const PLACES = {
  'Lombard Street': HOME,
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
  'Golden Gate Bridge': { x: -3587.7, z: -5380, yaw: -.093 },
  'Twin Peaks': { x: -873.3, z: 2276.5, yaw: 1.892 },
};
B.city = {
  places: PLACES,
  choose,
  there: (x, z, r) => city.world.settled(x, z, r),
  road: (x, z, yaw) => brain.road(x, z, yaw),
  open, parked, step: async dt => step(dt),
  async ready(full) {
    const w = city.world, far = full ? 420 : NEAR;
    for (let i = 0; i < 1500; i++) { if (w.settled(car.at.x, car.at.z, far) && (!full || !w.busy && city.warm.idle && !city.warm.left)) return slim.done(); step(0); await wait(3); }
    throw Error('the streets around the car did not load');
  },
  fresh() { const { speed } = car; city.time = clock.time; car.place(car.at.x, car.at.z, car.yaw); car.speed = speed; },
  /* one view of several: what is near, far or behind is decided anew for each, and our own car is not drawn from inside */
  paint(v, paint, views) {
    const c = v.camera; outside = Math.abs(c.forward) > P.me.hl || Math.abs(c.right) > P.me.hw || c.up > P.me.tall + .1;
    if (v !== views[0]) city.renderer._nodes.nodeFrame.update();         // it draws a scene once per frame: this is another one
    for (const f of scoot.features) if (f.name !== 'light') f.frame?.(0, city); city.scene.updateMatrixWorld(); paint();
  },
  depth() { return shot && { texture: city.renderer.backend.get(shot).texture, jitter: [0, 0] }; },
  hour(h) { hour = h; city.emit('daytime', { hour: h, now: true }); },
  somebody: () => brain.somebody(),
  get brain() { return brain; },
};
})();
