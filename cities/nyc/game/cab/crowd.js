/* The people on foot of every city: they stroll alone or side by side, wait at the kerb and cross when it is their turn, stop at shop windows,
   sit on benches, talk, eat, phone, film, walk a dog, turn to look, and jump aside. The idea and the numbers come from Bike NYC; the city only gives the place.
     CROWD.ways(graph)                      a net of pavements, corners and crossings, made from brain.js's streets (New York brings its own net)
     CROWD.survey(world, ways, options)     where on each of these one can walk, measured on the ground itself
     CROWD.people(needs, many)              -> { walkers, step(), fill(), set(now, most, hour, riding), cast(part), view, ... }     step(): 120 times a second; everybody thinks every fourth
     CROWD.bench / stop / front / square    spots on a bench, at a bus stop, before a shop, on a square: (x, z, yaw, seed)
     CROWD.DOING, CROWD.HAS                 what somebody does, and carries (added up)
   A person: x y z yaw (px py pz pyaw: a step earlier, draw them `blend` in between), gait 0..1, walked (metres), doing, seat, with, look, nod, gesture, who (changes with every new person), seed, body */
(() => {
'use strict';
const DOING = { Stand: 0, Sit: 1, Lean: 2, Talk: 3, Phone: 4, Call: 5, Eat: 6, Look: 7, Tend: 8, Cheer: 9, Wave: 10, Leap: 11, Shrug: 12, Film: 13, Play: 14, Dance: 15, Point: 16, Hail: 17, Back: 18, Nod: 19 };
const HAS = { Phone: 1, Cup: 2, Backpack: 4, Tote: 8, PaperBag: 16, Dog: 32, Case: 64, Umbrella: 128 };
const MODE = { Walk: 0, Wait: 1, Pause: 2, Spot: 3, Part: 4, Visit: 5 }, KIND = { Pavement: 0, Crossing: 1, Path: 2, Plaza: 3 };
const TURN = Math.PI * 2, STEP = 1 / 120 * 4;
const clamp = (v, a, b) => v < a ? a : v > b ? b : v, wrap = a => a - TURN * Math.round(a / TURN), heading = (dx, dz) => Math.atan2(dx, -dz);
/* always the same number, 0..1, for the same two */
function hash(a, b) { let n = Math.imul(a | 0, 668265263) ^ Math.imul((b | 0) + 374761393, 2246822507); n = Math.imul(n ^ n >>> 15, 739982445); n = Math.imul(n ^ n >>> 12, 695872825); return ((n ^ n >>> 15) >>> 0) / 4294967296; }
const vector = () => ({ x: 0, y: 0, z: 0, set(x, y, z) { this.x = x; this.y = y; this.z = z; return this; } });
/* how much is going on at each hour of the day */
const HOURS = [.2, .12, .08, .06, .07, .14, .28, .5, .78, .8, .78, .86, 1, 1, .96, .94, .97, 1, 1, .92, .78, .62, .48, .34];
const lively = hour => { const h = (hour % 24 + 24) % 24, i = Math.floor(h); return HOURS[i] + (HOURS[(i + 1) % 24] - HOURS[i]) * (h - i); };

/* ================= the net =================
   pavements on both sides of every street in pieces of at most 36 m, round the corners, and across the streets at every junction */
function ways(graph) {
  const X = [], Z = [], rows = [], arms = new Map(), at = { x: 0, y: 0, z: 0, yaw: 0, piece: 0 }, PIECE = 36;
  const node = (e, s, off) => { e.path.at(s, off, at); X.push(at.x); return Z.push(at.z) - 1; };
  for (const e of graph.edges) {
    if (!(e.walk > 0) || e.length < 8) continue;
    const from = Math.min(e.length * .4, e.trim[0] + 1.4), to = Math.max(e.length * .6, e.length - e.trim[1] - 1.4), side = {};
    for (const way of [-1, 1]) {
      const off = way * ((way > 0 ? e.right : e.left) + e.walk / 2), many = Math.max(1, Math.ceil((to - from) / PIECE)); let last = -1;
      for (let i = 0; i <= many; i++) { const n = node(e, from + (to - from) * i / many, off); if (i) rows.push([last, n, e.walk / 2, KIND.Pavement, -1, e.index]); else side[way] = [n, n]; last = n; }
      side[way][1] = last;
    }
    for (const [n, end] of [[e.a, 0], [e.b, 1]]) {
      e.path.at(end ? to : from, 0, at); const out = end ? -1 : 1, c = graph.nodes[n], list = arms.get(n) ?? arms.set(n, []).get(n);
      list.push({ angle: heading(at.x - c.x, at.z - c.z), left: side[-out][end], right: side[out][end], walk: e.walk });
      rows.push([side[-1][end], side[1][end], 1.6, KIND.Crossing, n, e.index]);
    }
  }
  for (const list of arms.values()) { list.sort((a, b) => a.angle - b.angle); if (list.length > 1) list.forEach((a, i) => { const b = list[(i + 1) % list.length]; rows.push([a.right, b.left, Math.min(a.walk, b.walk) / 2, KIND.Pavement, -1, -1]); }); }

  const count = rows.length, from = new Uint32Array(count), to = new Uint32Array(count), length = new Float32Array(count), half = new Float32Array(count), kind = new Uint8Array(count), nodes = new Int32Array(count), edge = new Int32Array(count), first = new Uint32Array(X.length + 1), list = new Uint32Array(count * 2);
  rows.forEach(([a, b, h, k, n, e], i) => { from[i] = a; to[i] = b; length[i] = Math.max(.01, Math.hypot(X[b] - X[a], Z[b] - Z[a])); half[i] = Math.max(.7, h); kind[i] = k; nodes[i] = n; edge[i] = e; first[a + 1]++; first[b + 1]++; });
  for (let i = 1; i < first.length; i++) first[i] += first[i - 1];
  const fill = first.slice(); for (let i = 0; i < count; i++) { list[fill[from[i]]++] = i; list[fill[to[i]]++] = i; }
  const CELL = 64, cells = new Map(), key = (i, j) => (i + 4096) * 8192 + j + 4096, seen = new Uint32Array(count); let turn = 0;
  const box = i => [Math.min(X[from[i]], X[to[i]]), Math.min(Z[from[i]], Z[to[i]]), Math.max(X[from[i]], X[to[i]]), Math.max(Z[from[i]], Z[to[i]])];
  for (let n = 0; n < count; n++) { const [a, b, c, d] = box(n); for (let i = Math.floor(a / CELL); i <= Math.floor(c / CELL); i++) for (let j = Math.floor(b / CELL); j <= Math.floor(d / CELL); j++) { const k = key(i, j); cells.get(k)?.push(n) ?? cells.set(k, [n]); } }
  return { count, from, to, x: X, z: Z, length, half, kind, node: nodes, edge, up: new Float32Array(X.length).fill(NaN), busy: new Map(), first, list,
    near(x, z, r, out) {
      turn++; let n = 0;
      for (let i = Math.floor((x - r) / CELL); i <= Math.floor((x + r) / CELL); i++) for (let j = Math.floor((z - r) / CELL); j <= Math.floor((z + r) / CELL); j++) for (const w of cells.get(key(i, j)) ?? []) {
        if (seen[w] === turn || n === out.length) continue; seen[w] = turn; const [a, b, c, d] = box(w), dx = Math.max(a - x, 0, x - c), dz = Math.max(b - z, 0, z - d); if (dx * dx + dz * dz <= r * r) out[n++] = w;
      }
      return n;
    } };
}

/* ================= the survey =================
   every 1.1 m along a piece: from where to where is there ground to walk on, free of walls and things. Kept until the street changes.
   world     footing(x, z, y, out), groundY(x, z), push(point, radius, { still }) and, for a net without edges, graph { nodes, edges, at, nearest }, liveTile(x, z)
   options   crowd(x, z): how lively this part of town is, 1 = normal;  busy(way): how busy a street is, 0..1;  pits: outlines nobody walks into;  carsOnly(edge): a bridge without pavement;  shut(way): nobody walks here */
function survey(world, ways, { crowd = () => 1, busy: feet, pits = [], carsOnly = null, shut = () => false } = {}) {
  const ACROSS = .42, WIDE = .3, ALONG = 1.1, LANES = 26, EDGE = .16, STILL = { still: true };
  const OPEN = { road: false, bike: false, walk: true, plaza: true, park: true, path: true, grass: false, water: false, deck: true, stairs: true, floor: false };
  const known = Array(ways.count).fill(null), stale = new Uint8Array(ways.count).fill(1), kerbs = new Map(), out = { y: 0, surface: '', kind: 'walk', nx: 0, ny: 1, nz: 0 };
  const probe = vector(), free = new Uint8Array(LANES), high = new Float64Array(512), spot = { edge: 0, s: 0, offset: 0, x: 0, y: 0, z: 0, yaw: 0, distance: 0 };
  const holes = pits.map(({ outline }) => { const xs = outline.map(p => p[0]), zs = outline.map(p => p[1]); return { outline, x0: Math.min(...xs), x1: Math.max(...xs), z0: Math.min(...zs), z1: Math.max(...zs) }; });
  function inPit(x, z) {
    for (const { outline: o, x0, x1, z0, z1 } of holes) {
      if (x < x0 || x > x1 || z < z0 || z > z1) continue; let inside = false;
      for (let i = 0, j = o.length - 1; i < o.length; j = i++) if (o[i][1] > z != o[j][1] > z && x < (o[j][0] - o[i][0]) * (z - o[i][1]) / (o[j][1] - o[i][1]) + o[i][0]) inside = !inside;
      if (inside) return true;
    }
    return false;
  }
  function clear(x, z, y, onRoad) {
    world.footing(x, z, y, out); if (!OPEN[out.kind] && !(onRoad && out.kind !== 'water' && out.kind !== 'grass') || out.y < y - 1 || holes.length && out.kind !== 'deck' && inPit(x, z)) return false;
    probe.set(x, out.y + .25, z); world.push(probe, WIDE, STILL); return Math.abs(probe.x - x) + Math.abs(probe.z - z) < .04;
  }
  const deck = (x, z, y) => world.footing(x, z, y, out).kind === 'deck';
  function lift(n, way, by, y) { if (by < .6 || ways.up[n] === ways.up[n]) return; ways.up[n] = y; for (let i = ways.first[n]; i < ways.first[n + 1]; i++) if (ways.list[i] !== way) stale[ways.list[i]] = 1; }
  /* the street that a crossing leads across; -1: none, walk as you like */
  function across(way, x, z) {
    const n = ways.node[way]; if (n < 0) return -1; if (ways.edge) return ways.edge[way];
    const c = world.graph.nodes[n]; let least = Infinity, best = -1;
    for (const i of c.edges) { const e = world.graph.edges[i], end = e.to === n, d = Math.hypot(x - c.x, z - c.z); world.graph.at(i, end ? Math.max(0, e.length - d) : Math.min(e.length, d), 0, spot); const far = Math.hypot(spot.x - x, spot.z - z); if (far < least) { least = far; best = i; } }
    return best;
  }
  function measure(way) {
    const a = ways.from[way], b = ways.to[way], length = ways.length[way], crossing = ways.kind[way] === KIND.Crossing, x0 = ways.x[a], z0 = ways.z[a], ux = (ways.x[b] - x0) / length, uz = (ways.z[b] - z0) / length, mx = x0 + ux * length / 2, mz = z0 + uz * length / 2;
    world.footing(mx, mz, world.groundY(mx, mz), out); const water = out.kind === 'water', ya = ways.up[a], yb = ways.up[b], raised = ya === ya || yb === yb, y0 = ya === ya ? ya : world.groundY(x0, z0), y1 = yb === yb ? yb : world.groundY(ways.x[b], ways.z[b]);
    const n = Math.max(2, Math.ceil(length / ALONG) + 1), step = length / (n - 1), square = !crossing && out.kind === 'plaza', half = Math.min(ways.half[way] + (crossing ? .3 : square ? 3 : ways.kind[way] === KIND.Pavement && !raised ? .8 : 0), 25 * ACROSS / 2), lanes = Math.max(3, Math.floor(2 * half / ACROSS) + 1), wide = 2 * half / (lanes - 1);
    const lo = new Float32Array(n), hi = new Float32Array(n), y = new Float32Array(n), result = (open, wall = 0, busy = 0, road = -1) => ({ step, n, lo, hi, y, open, wall, busy, road, square });
    if (shut(way)) return result(false);
    if (carsOnly && water && !raised && world.graph.nearest(mx, mz, 30, spot) && carsOnly(world.graph.edges[spot.edge])) return result(false);
    if (ya === ya && yb === yb && ways.busy.has(way) && world.liveTile(mx, mz)?.lod !== 0) { for (let i = 0; i < n; i++) { y[i] = y0 + (y1 - y0) * i / (n - 1); lo[i] = -Math.min(half, 1.8); hi[i] = -lo[i]; } return result(true, 0, ways.busy.get(way)); }
    if (raised && Math.abs(y1 - y0) > .8 + length * .6) return result(false);
    const Y = high;
    for (let i = 0; i < n; i++) {
      const x = x0 + ux * step * i, z = z0 + uz * step * i; Y[i] = raised ? world.footing(x, z, y0 + (y1 - y0) * i / (n - 1) + .15, out).y : water ? world.footing(x, z, 1e4, out).y : world.groundY(x, z);
      if (!raised && !water && deck(x, z, Y[i] + 2.6) && deck(x + 1.3, z, Y[i] + 2.6) && deck(x - 1.3, z, Y[i] + 2.6) && out.y > Y[i] + .5) Y[i] = out.y;
    }
    const even = (i, j) => { if (Y[j] > Y[i] + .5 && world.footing(x0 + ux * step * i, z0 + uz * step * i, Y[j] + .25, out).y > Y[i] + .5) Y[i] = out.y; };
    for (let i = 1; i < n; i++) even(i, i - 1); for (let i = n - 2; i >= 0; i--) even(i, i + 1);
    if (!water && !crossing) { lift(a, way, Y[0] - world.groundY(x0, z0), Y[0]); lift(b, way, Y[n - 1] - world.groundY(ways.x[b], ways.z[b]), Y[n - 1]); }
    let from = -half, to = half, right = 0, left = 0, shutFor = 0;
    for (let i = 0; i < n; i++) {
      const x = x0 + ux * step * i, z = z0 + uz * step * i, h = Y[i] + .1;
      for (let k = 0; k < lanes; k++) { const o = -half + wide * k; free[k] = +!!clear(x - uz * o, z + ux * o, h, crossing || raised); }
      let most = -1, c = -1, d = -1;                                     // the widest free stretch that goes on from the last one
      for (let k = 0; k < lanes; k++) {
        if (!free[k] || k && free[k - 1]) continue; let e = k; for (; e + 1 < lanes && free[e + 1];) e++;
        const p = -half + wide * k, q = -half + wide * e, shared = Math.min(q, to) - Math.max(p, from), worth = (i ? shared * 2 : 0) + (q - p); if ((!i || shared >= 0) && worth > most) { most = worth; c = k; d = e; }
      }
      if (c < 0) { if (++shutFor * step > 2.4) return result(false); lo[i] = hi[i] = i ? (lo[i - 1] + hi[i - 1]) / 2 : 0; y[i] = Y[i]; continue; }
      shutFor = 0; from = -half + wide * c; to = -half + wide * d; lo[i] = from + (c ? EDGE : 0); hi[i] = to - (d < lanes - 1 ? EDGE : 0); if (hi[i] < lo[i]) lo[i] = hi[i] = (from + to) / 2;
      const m = (lo[i] + hi[i]) / 2; world.footing(x - uz * m, z + ux * m, h, out); y[i] = out.y;
      if (!crossing && i % 3 == 1) { world.footing(x + uz * (half + 1), z - ux * (half + 1), h, out); if (out.kind === 'road' || out.kind === 'bike') right++; world.footing(x - uz * (half + 1), z + ux * (half + 1), h, out); if (out.kind === 'road' || out.kind === 'bike') left++; }
    }
    for (let i = 1; i < n; i++) { hi[i] = Math.min(hi[i], hi[i - 1] + step * 1.2); lo[i] = Math.max(lo[i], lo[i - 1] - step * 1.2); }
    for (let i = n - 2; i >= 0; i--) { hi[i] = Math.min(hi[i], hi[i + 1] + step * 1.2); lo[i] = Math.max(lo[i], lo[i + 1] - step * 1.2); }
    for (let i = 0; i < n; i++) if (lo[i] > hi[i]) lo[i] = hi[i] = (lo[i] + hi[i]) / 2;
    const told = ways.busy.get(way), e = !feet && told === undefined && world.graph.nearest(mx, mz, 40, spot) ? world.graph.edges[spot.edge] : null;
    const busy = told ?? (feet ? feet(way) : e ? / Transverse$/.test(e.name) && spot.distance < e.width / 2 + 5 ? .01 : e.feet : .3);
    return result(true, right > left ? 1 : left > right ? -1 : 0, Math.max(.04, busy) * crowd(mx, mz), crossing ? across(way, mx, mz) : -1);
  }
  /* where to wait for this crossing: a loose crowd just before the kerb */
  function kerb(way, forward) {
    const key = way * 2 + +!!forward, had = kerbs.get(key); if (had) return had;
    const a = forward ? ways.from[way] : ways.to[way], b = forward ? ways.to[way] : ways.from[way], length = ways.length[way], ux = (ways.x[b] - ways.x[a]) / length, uz = (ways.z[b] - ways.z[a]) / length, half = ways.half[way] + .5, list = [], h = world.groundY(ways.x[a], ways.z[a]) + .1; let edge = 0;
    for (let s = -2; s <= Math.min(7, length * .45); s += .25) if (world.footing(ways.x[a] + ux * s, ways.z[a] + uz * s, h, out), out.kind === 'road' || out.kind === 'bike') { edge = s; break; }
    for (let row = 0; row < 4; row++) for (let o = -half; o <= half; o += .72) {
      const j = hash(key * 31 + row * 7, Math.round(o * 100)), s = edge - .4 - row * .78 - j * .3, off = o + (hash(key, row * 97 + Math.round(o * 50)) - .5) * .4, x = ways.x[a] + ux * s - uz * off, z = ways.z[a] + uz * s + ux * off;
      if (clear(x, z, h, false)) list.push({ x, z, rank: row + hash(Math.round(o * 100), key * 13 + row) * 1.7 });
    }
    list.sort((p, q) => p.rank - q.rank); list.length = Math.min(list.length, 5 + Math.floor(hash(key, 3) ** 1.6 * 13));
    const made = { at: Float32Array.from(list.flatMap(p => [p.x, p.z])), taken: new Int16Array(list.length).fill(-1) }; kerbs.set(key, made); return made;
  }
  return { inPit, of: way => known[way], now(way) { if (stale[way]) { stale[way] = 0; known[way] = measure(way); } return known[way]; }, stale: way => stale[way] === 1, kerb,
    /* the streets around here have changed */
    changed(x, z, r, list) { for (let i = ways.near(x, z, r, list) - 1; i >= 0; i--) { const way = list[i]; stale[way] = 1; for (let k = 0; k < 2; k++) { const had = kerbs.get(way * 2 + k); had && had.taken.every(t => t < 0) && kerbs.delete(way * 2 + k); } } } };
}

/* ================= places to be ================= */
const spot = (x, z, yaw, ahead, side, turned, doing, seat = 0, leaves = false) => { const s = Math.sin(yaw), c = Math.cos(yaw); return { x: x + s * ahead + c * side, z: z - c * ahead + s * side, yaw: yaw + turned, doing, seat, with: null, leaves, taken: false, live: true }; };
const pair = (a, b) => { a.with = b; b.with = a; return [a, b]; };
function bench(x, z, yaw, seed, wide = 1.8) {
  const out = [], seats = Math.min(3, Math.floor(wide / .62)); for (let i = 0; i < seats; i++) if (hash(seed, i) < .42) out.push(spot(x, z, yaw, .02, (i - (seats - 1) / 2) * .62 + (hash(seed, i + 9) - .5) * .12, (hash(seed, i + 5) - .5) * .3, hash(seed, i + 20) < .4 ? DOING.Phone : DOING.Sit, .45)); return out;
}
const stop = (x, z, yaw, seed) => [0, 1, 2, 3].map(i => spot(x, z, yaw, hash(seed, i) * .9 - .9, (i - 1.5) * 1.15 + hash(seed, i + 9) * .4, (hash(seed, i + 5) - .5) * 1.9, hash(seed, i + 20) < .45 ? DOING.Phone : DOING.Stand, 0, true));
/* one shop: x, z on its wall, yaw = looking out into the street */
function front(x, z, yaw, seed) {
  const h = i => hash(seed, i), s = h(2), put = (...a) => spot(x, z, yaw, ...a), { Look, Talk, Phone, Lean, Call } = DOING;
  if (s < .13) { const a = put(.85, 0, Math.PI + (h(3) - .5) * .8, Look, 0, true); if (h(4) >= .4) return [a]; const b = put(.95, .72, Math.PI - .5, Look, 0, true); b.with = a; return [a, b]; }
  if (s < .2) { const two = pair(put(.75, -.42, Math.PI / 2, Talk), put(.8, .4, -Math.PI / 2, Talk)); if (h(5) < .35) { const c = put(1.45, .05, Math.PI, Talk); c.with = two[0]; two.push(c); } return two; }
  if (s < .235) return [put(.24, 0, (h(3) - .5) * .2, h(4) < .7 ? Phone : Lean)];
  return s < .26 ? [put(.7, 0, (h(3) - .5) * 1.4, Call, 0, true)] : [];
}
/* on a square: somebody taking a picture, on the phone, looking around, or two who talk; they wander from one such place to the next */
function square(x, z, seed) {
  const h = i => hash(seed, i), yaw = h(3) * TURN, f = h(4), at = (ahead, turned, doing) => Object.assign(spot(x, z, yaw, ahead, 0, turned, doing, 0, true), { square: true });
  return f >= .45 && f < .6 ? pair(at(-.45, 0, DOING.Talk), at(.45, Math.PI, DOING.Talk)) : [at(0, 0, f < .25 ? DOING.Film : f < .45 ? DOING.Phone : DOING.Stand)];
}

/* ================= the people ================= */
class Person {
  here = false; who = 0; body = 0; seed = 0; x = 0; y = 0; z = 0; yaw = 0; px = 0; py = 0; pz = 0; pyaw = 0; walked = 0; pwalked = 0; gait = 0; pgait = 0; pace = 0; doing = DOING.Stand; since = 0; look = 0; plook = 0; nod = 0; pnod = 0; gesture = 0; aim = 0;
  with = 0; seat = 0; speaks = 0; shown = 0; mode = MODE.Walk; way = -1; forward = true; s = 0; lane = 0; next = -1; nextForward = true; want = 1.4; habit = DOING.Stand; leader = null; beside = 0; behind = 0; mate = null; until = 0; kerb = null; place = -1; spot = null; door = null;
  part = null; lent = null; steer = 0; leapUntil = 0; leapX = 0; leapZ = 0; watchUntil = 0; watchX = 0; watchZ = 0; cheers = false; away = 0; stuck = 0; crossed = 0; leaving = false; round = 0; roundBy = 1;
  constructor(row, mover) { this.row = row; this.mover = mover; }
}
/* world      footing, groundY, push, sweep (1 = free view), signals.walk(junction, street) === 'go'
   movers     everything that moves: add(kind), near(x, z, r, list);  rider: { at, velocity } who they jump aside for
   random()   0..1;  spots, doors, posts: lists that the city may fill and empty at any time */
function people({ world, movers, rider, random, ways, survey, spots, doors, posts }, many) {
  const all = [], close = [], list = new Int32Array(6000), feet = { y: 0, surface: '', kind: 'walk', nx: 0, ny: 1, nz: 0 }, probe = vector(), view = { x: 0, y: 0, z: 0, fx: 0, fz: -1 }, asked = [], parts = [];
  const FAR = 150, NEAR = 55, SOLID = 42, SHARE = .3, SPREAD = 60, HIDDEN = 85, AHEAD = 1.7, BESIDE = .64, ELBOW = .62, SHY = 2.3, STILL = { still: true };
  let bodies = Array.from({ length: 12 }, (_, i) => ({ female: i % 2 == 0, height: 1.62 + i % 5 * .055, can: 127 })), open = true, quiet = null, tick = 0, now = 0, most = 0, hour = 14, wanted = 0, riding = false, rang = false, bell = -1, sparse = false, best = false;
  const between = (a, b) => a + (b - a) * random(), maybe = p => random() < p;
  for (let i = 0; i < many; i++) { const m = movers.add('person'); m.halfLength = .2; m.halfWidth = .25; m.height = 1.75; m.x = m.z = 1e6; all.push(new Person(i, m)); }

  /* some people do not look: they walk on in front of a car, and against the light, as long as it can just stop: braking at 7.5 m/s2, a quarter of a second after it sees them */
  const CARELESS = (globalThis.CABBENCH ?? globalThis.CABPLAY)?.careless ?? .15, careless = p => hash(p.seed, 33) < CARELESS, stops = v => v * .25 + v * v / 15 + .5;

  /* a place on the net */
  const at = { x: 0, z: 0, y: 0 };
  function locate(way, forward, s, lane) {
    const o = survey.of(way), length = ways.length[way], a = ways.from[way], b = ways.to[way], u = clamp(forward ? s : length - s, 0, length), i = Math.min(o.n - 2, Math.floor(u / o.step)), k = u / o.step - i, lo = o.lo[i] + (o.lo[i + 1] - o.lo[i]) * k, hi = o.hi[i] + (o.hi[i + 1] - o.hi[i]) * k, off = (lo + hi) / 2 + (forward ? lane : -lane) * (hi - lo) / 2;
    const ux = (ways.x[b] - ways.x[a]) / length, uz = (ways.z[b] - ways.z[a]) / length; at.x = ways.x[a] + ux * u - uz * off; at.z = ways.z[a] + uz * u + ux * off; at.y = o.y[i] + (o.y[i + 1] - o.y[i]) * k;
  }
  function along(p, way, forward) { const a = forward ? ways.from[way] : ways.to[way], b = forward ? ways.to[way] : ways.from[way]; return ((p.x - ways.x[a]) * (ways.x[b] - ways.x[a]) + (p.z - ways.z[a]) * (ways.z[b] - ways.z[a])) / ways.length[way]; }
  function keepOn(p, most) {
    const way = p.way, o = survey.of(way), length = ways.length[way], a = ways.from[way], b = ways.to[way], ux = (ways.x[b] - ways.x[a]) / length, uz = (ways.z[b] - ways.z[a]) / length, dx = p.x - ways.x[a], dz = p.z - ways.z[a], s = dx * ux + dz * uz; if (s < .5 || s > length - .5) return;
    const off = dz * ux - dx * uz, i = Math.min(o.n - 2, Math.floor(s / o.step)), k = s / o.step - i, lo = o.lo[i] + (o.lo[i + 1] - o.lo[i]) * k, hi = o.hi[i] + (o.hi[i + 1] - o.hi[i]) * k, by = off < lo ? Math.min(most, lo - off) : off > hi ? Math.max(-most, hi - off) : 0; p.x -= uz * by; p.z += ux * by;
  }
  const isOpen = way => { const o = survey.of(way); return o !== null && o.open; };
  const mayCross = way => { const o = survey.of(way); return o.road < 0 || world.signals.walk(ways.node[way], o.road) === 'go'; };

  /* how many people belong here, and on which pavements */
  let found = 0, total = 0, sums = new Float64Array(256), which = new Int32Array(256);
  function weigh() {
    const n = ways.near(view.x, view.z, FAR, list); if (n > which.length) { which = new Int32Array(n * 2); sums = new Float64Array(n * 2); } found = 0; total = 0; let sum = 0;
    for (let i = 0; i < n; i++) {
      const way = list[i], o = survey.of(way); if (o === null || !o.open) continue; const a = ways.from[way], b = ways.to[way], dx = (ways.x[a] + ways.x[b]) / 2 - view.x, dz = (ways.z[a] + ways.z[b]) / 2 - view.z, d = Math.hypot(dx, dz), w = (ways.kind[way] === KIND.Crossing ? o.road < 0 ? 0 : 9 : ways.length[way]) * o.busy ** 1.4;
      sum += w; total += w / (1 + (d / SPREAD) ** 2); which[found] = way; sums[found++] = total;
    }
    wanted = open ? Math.min(many, most, Math.round(sum * SHARE * lively(hour))) : 0;
  }
  function anywhere() { const r = random() * total; let a = 0, b = found - 1; for (; a < b;) { const m = a + b >> 1; if (sums[m] < r) a = m + 1; else b = m; } return found ? which[a] : -1; }
  /* may somebody appear here without being seen to do so? */
  function unseen(x, z, first) {
    const dx = x - view.x, dz = z - view.z, d = Math.hypot(dx, dz), front = (dx * view.fx + dz * view.fz) / (d + .01);
    return d > FAR || d < 4.5 || d > NEAR && front < .1 || quiet && Math.hypot(x - quiet.x, z - quiet.z) < quiet.r || sparse && (d < 9 || !first && d < HIDDEN) ? false : first ? d > 7 || front < .75 : d > HIDDEN || front < .2 && d > 22;
  }
  function taken(p, x, z, r) { for (let i = 0; i < many; i++) { const o = all[i]; if (o.here && o !== p && Math.abs(o.x - x) < r && Math.abs(o.z - z) < r) return true; } return false; }

  /* somebody new: a body not seen near by, a pace, a habit, something to carry */
  function become(p, female) {
    p.who++; let body = 0, least = Infinity, tried = 0; const start = Math.floor(random() * bodies.length), few = sparse || quiet !== null && Math.hypot(p.x - quiet.x, p.z - quiet.z) < quiet.r + 12;
    for (let i = 0; i < (few ? bodies.length : 40) && (few || tried < 3); i++) {
      const b = few ? (start + i) % bodies.length : Math.floor(random() * bodies.length); if (few && best && !bodies[b].best || female !== undefined && bodies[b].female !== female || !few && random() > (bodies[b].share ?? 1)) continue; tried++;
      let same = 0; for (let k = 0; k < many; k++) { const o = all[k]; if (o.here && o !== p && o.body === b) { const d = Math.abs(o.x - p.x) + Math.abs(o.z - p.z), r = few ? 90 : 30; if (d < r) same += r - d; } } if (same < least) { least = same; body = b; }
    }
    if (least === 1 / 0 && female !== undefined) body = Math.max(0, bodies.findIndex(b => b.female === female));
    p.body = body; p.seed = Math.floor(random() * 2147483647); const { can } = bodies[body], h = random();
    p.want = clamp(between(1.12, 1.62) + (maybe(.12) ? .28 : 0), 1, 1.9); p.habit = h < .15 ? DOING.Phone : h < .2 ? DOING.Call : h < .225 ? DOING.Eat : DOING.Stand; p.with = p.habit === DOING.Phone || p.habit === DOING.Call ? HAS.Phone : 0;
    const bag = random(); if (bag < .2) p.with |= HAS.Backpack; else if (bag < .33) p.with |= HAS.Tote;
    if (p.habit === DOING.Stand) { const c = random(); if (c < .12) p.with |= HAS.Cup; else if (c < .2) p.with |= HAS.PaperBag; else if (c < .245) p.with |= HAS.Dog; else if (c < .28) p.with |= HAS.Case; }
    p.with &= can | HAS.Dog | HAS.Case; if (p.with & HAS.Dog) p.want = between(.95, 1.25); p.mover.height = bodies[body].height;
  }
  function release(p) { if (p.kerb !== null && p.place >= 0) p.kerb.taken[p.place] = -1; if (p.spot !== null) p.spot.taken = false; p.kerb = null; p.place = -1; p.spot = null; }
  function leave(p) {
    release(p); for (let i = 0; i < many; i++) if (all[i].leader === p) all[i].leader = null;
    if (p.part) { p.part.walker = null; p.part.done = true; } if (p.lent) p.lent.walker = null; p.part = p.lent = null; p.leader = null; p.here = false; p.leaving = false; p.mover.x = p.mover.z = 1e6; p.mover.speed = 0;
  }
  function appear(p, x, y, z, yaw, walking, first) {
    p.x = p.px = x; p.y = p.py = y; p.z = p.pz = z; p.yaw = p.pyaw = wrap(yaw); p.pace = walking ? p.want : 0; p.gait = p.pgait = +!!walking; p.walked = p.pwalked = random() * 10; p.look = p.plook = p.nod = p.pnod = p.gesture = p.steer = p.seat = 0; p.stuck = 0; p.aim = 0; p.leapUntil = p.watchUntil = p.speaks = 0; p.cheers = false; p.leaving = false;
    p.next = -1; p.crossed = 0; p.here = true; p.shown = +!!first; p.since = now; p.away = Math.hypot(x - view.x, z - view.z); keep(p);
  }
  function keep(p) { const m = p.mover; m.x = p.x; m.y = p.y; m.z = p.z; m.yaw = p.yaw; m.speed = p.pace; }
  function enter(p, first) {
    if (p.leader = p.mate = null, !first && !sparse && doors.length && maybe(.2)) for (let i = 0; i < 8; i++) {      // out of a shop
      const d = doors[Math.floor(random() * doors.length)], s = Math.sin(d.yaw), c = Math.cos(d.yaw), far = Math.hypot(d.x - view.x, d.z - view.z);
      if (!(far < 25 || far > 80 || taken(p, d.x + s * .5, d.z - c * .5, .9))) { p.x = d.x; p.z = d.z; become(p); p.with &= ~(HAS.Dog | HAS.Case); appear(p, d.x - s * .15, d.y, d.z + c * .15, d.yaw, false, false); if (join(p)) return; leave(p); }
    }
    if (maybe(.34)) for (let i = 0, n = spots.length, k = Math.floor(random() * n); i < n; i++, k = (k + 1) % n) { const s = spots[k]; if (!(s.taken || !s.seat || s.post === void 0 || Math.abs(s.x - view.x) > 70 || Math.abs(s.z - view.z) > 70 || !unseen(s.x, s.z, first)) && settle(p, s, first)) return; }
    if (spots.length && maybe(.17)) for (let i = 0; i < 12; i++) {
      const s = spots[Math.floor(random() * spots.length)];
      if (!s.taken && unseen(s.x, s.z, first) && maybe(1 / (1 + (Math.hypot(s.x - view.x, s.z - view.z) / SPREAD) ** 2)) && settle(p, s, first)) { if (s.with && !s.with.taken) for (let k = many - 1; k >= 0; k--) if (!all[k].here && all[k] !== p) { settle(all[k], s.with, first); break; } return; }
    }
    if (!(maybe(.34) && accompany(p, first))) for (let i = 0; i < 8; i++) {
      const way = anywhere(); if (way < 0) return; const length = ways.length[way], s = random() * length, forward = maybe(.5), lane = clamp(.3 + between(-1, 1) * .8, -1, 1), crossing = ways.kind[way] === KIND.Crossing;
      if (crossing && !mayCross(way)) {
        if (!unseen(ways.x[ways.from[way]], ways.z[ways.from[way]], first) || (p.x = ways.x[ways.from[way]], p.z = ways.z[ways.from[way]], !queue(p, way, forward))) continue;
        become(p); const { at: k } = p.kerb, n = p.place, x = k[2 * n], z = k[2 * n + 1]; appear(p, x, world.footing(x, z, world.groundY(x, z) + .1, feet).y, z, facing(p) + between(-.5, .5), false, first); return;
      }
      if (locate(way, forward, s, lane), !unseen(at.x, at.z, first) || taken(p, at.x, at.z, .75)) continue;
      p.x = at.x; p.z = at.z; become(p); p.way = way; p.forward = forward; p.s = s; p.lane = lane; p.mode = MODE.Walk; const a = forward ? ways.from[way] : ways.to[way], b = forward ? ways.to[way] : ways.from[way]; appear(p, at.x, at.y, at.z, heading(ways.x[b] - ways.x[a], ways.z[b] - ways.z[a]), true, first);
      if (!crossing && maybe(survey.of(way).square ? .28 : .07)) linger(p, true); return;
    }
  }
  const count = () => { let n = 0; for (const p of all) if (p.here) n++; return n; };
  function tend(first) { for (let i = 0; i < posts.length; i++) { const { spot: s } = posts[i], d = Math.hypot(s.x - view.x, s.z - view.z); if (!(s.taken || d > 100 || !first && d < 28)) for (let k = many - 1; k >= 0; k--) if (!all[k].here) { settle(all[k], s, first); break; } } }
  /* sit down, stand, lean at a spot */
  function settle(p, s, first) {
    const h = s.post === void 0 ? world.groundY(s.x, s.z) : s.post - .1;
    if (probe.set(s.x, h + .3, s.z), s.square && (survey.inPit(s.x, s.z) || taken(p, s.x, s.z, .45)) || (world.footing(s.x, s.z, h + (s.square ? 5 : 2.4), feet).kind === 'deck' ? probe.y = feet.y + .3 : world.footing(s.x, s.z, probe.y, feet), s.post === void 0 && (feet.kind === 'road' || feet.kind === 'bike' || feet.kind === 'water'))) return false;
    const y = s.post ?? feet.y;
    if (!s.seat && s.post === void 0 && (world.push(probe, s.doing === DOING.Lean || s.doing === DOING.Phone ? .15 : .22, { still: true }), Math.abs(probe.x - s.x) + Math.abs(probe.z - s.z) > .05 || taken(p, s.x, s.z, .45))) return false;
    p.x = s.x; p.z = s.z; become(p); s.taken = true; p.spot = s; p.mode = MODE.Spot; p.way = -1; if (s.doing !== DOING.Phone && s.doing !== DOING.Call) p.with &= ~HAS.Phone; else p.with = p.with & ~HAS.Cup | HAS.Phone; if (s.seat || s.doing === DOING.Eat) p.with &= ~(HAS.Cup | HAS.PaperBag | HAS.Case | (s.seat ? HAS.Tote : 0));
    appear(p, s.x, y, s.z, s.yaw, false, first); p.seat = s.seat; p.until = s.square ? now + between(0, 50) : s.leaves ? now + between(12, 90) : 1 / 0; p.doing = s.seat ? DOING.Sit : s.doing; return true;
  }
  /* on a square: over to another spot */
  function wander(p) {
    for (let i = 0; i < 30; i++) {
      const s = spots[Math.floor(random() * spots.length)], d = Math.hypot(s.x - p.x, s.z - p.z); if (!s.square || s.taken || s.doing === DOING.Talk || d < 7 || d > 45 || world.sweep(p.x, p.z, s.x, s.z, p.y + .4) < 1) continue; let fine = true;
      for (let k = 3; k < d && fine; k += 3) { const { kind } = world.footing(p.x + (s.x - p.x) * k / d, p.z + (s.z - p.z) * k / d, p.y + .1, feet); fine = kind === 'plaza' || kind === 'walk' || kind === 'path' || kind === 'deck'; }
      if (fine) { release(p); s.taken = true; p.spot = s; p.until = 1 / 0; return; }
    }
    p.until = now + between(3, 9);
  }
  /* go along with somebody who is walking alone, or with two */
  function accompany(p, first) {
    for (let i = 0; i < 5; i++) {
      const o = all[Math.floor(random() * many)]; if (!o.here || o === p || o.mode !== MODE.Walk || o.leader || o.with & (HAS.Case | HAS.Dog) || o.habit !== DOING.Stand || !unseen(o.x, o.z, first)) continue; let n = 0; for (let k = 0; k < many; k++) if (all[k].leader === o) n++; if (n > 1 || n && !maybe(.35)) continue;
      p.x = o.x; p.z = o.z; become(p); p.with &= ~(HAS.Dog | HAS.Case); o.mate = p; p.leader = o; p.beside = n ? -.256 : o.lane > 0 ? -.64 : BESIDE; p.behind = n ? .85 : .05; p.way = o.way; p.forward = o.forward; p.lane = o.lane; p.s = o.s; p.mode = MODE.Walk; p.want = o.want; p.habit = DOING.Stand;
      const c = Math.cos(o.yaw), s = Math.sin(o.yaw); return appear(p, o.x + c * p.beside - s * p.behind, o.y, o.z + s * p.beside + c * p.behind, o.yaw, true, first), true;
    }
    return false;
  }
  function queue(p, way, forward) {
    const k = survey.kerb(way, forward), n = k.taken.length;
    for (let i = 0; i < n; i++) if (!(k.taken[i] >= 0 || i < n - 1 && maybe(.3)) && !(Math.hypot(k.at[2 * i] - view.x, k.at[2 * i + 1] - view.z) < 2.6)) { release(p); k.taken[i] = p.row; p.kerb = k; p.place = i; p.way = way; p.forward = forward; p.s = 0; p.next = -1; p.crossed++; p.mode = MODE.Wait; p.until = 0; return true; }
    return false;
  }
  const facing = p => { const a = p.forward ? ways.from[p.way] : ways.to[p.way], b = p.forward ? ways.to[p.way] : ways.from[p.way]; return heading(ways.x[b] - ways.x[a], ways.z[b] - ways.z[a]); };
  function goesOn(way, n) { for (let i = ways.first[n]; i < ways.first[n + 1]; i++) { const w = ways.list[i]; if (w !== way && (survey.of(w) === null || isOpen(w))) return true; } return false; }
  /* in a net made from streets all corners hang together: who has crossed one street mostly walks on along the next, not around the junction */
  const odds = new Float64Array(32), CIRCLE = ways.edge ? .12 : 1;
  function choose(p, not = -1) {
    const n = p.forward ? ways.to[p.way] : ways.from[p.way], yaw = facing(p), first = ways.first[n], many = Math.min(32, ways.first[n + 1] - first); let sum = 0;
    for (let i = 0; i < many; i++) {
      const w = ways.list[first + i]; if (odds[i] = 0, w === p.way || w === not || !isOpen(w)) continue;
      const to = ways.from[w] === n ? ways.to[w] : ways.from[w], bend = Math.abs(wrap(heading(ways.x[to] - ways.x[n], ways.z[to] - ways.z[n]) - yaw)), o = survey.of(w); if (ways.kind[w] === KIND.Crossing && !goesOn(w, to)) continue;
      const worth = ways.kind[w] === KIND.Crossing ? (o.road < 0 ? .6 : mayCross(w) ? 2.2 : .75) * CIRCLE ** p.crossed : 1; sum += odds[i] = worth * (bend < .6 ? 5 : bend < 1.9 ? 1.2 : .08) * (.15 + o.busy) * (ways.length[w] < .4 ? .3 : 1);
    }
    if (sum <= 0) return false; let r = random() * sum, i = 0; for (; i < many - 1 && (r -= odds[i]) > 0;) i++; p.next = ways.list[first + i]; p.nextForward = ways.from[p.next] === n; return true;
  }
  function turnBack(p) { p.forward = !p.forward; p.s = ways.length[p.way] - p.s; p.lane = -p.lane; p.next = -1; }
  /* stop for a while, mostly at the house side */
  function linger(p, first) {
    const o = survey.of(p.way), side = o.wall * (p.forward ? 1 : -1) || 1; p.lane = o.square ? between(-1, 1) : maybe(.75) ? side : -side; p.mode = MODE.Pause; p.until = now + between(8, 45);
    if (first) { locate(p.way, p.forward, p.s, p.lane); p.x = p.px = at.x; p.z = p.pz = at.z; p.pace = p.gait = p.pgait = 0; p.yaw = p.pyaw = wrap(p.yaw - side * between(.6, 2.2)); keep(p); }
  }
  function visit(p) {
    const s = Math.sin(p.yaw), c = Math.cos(p.yaw);
    for (let i = 0; i < doors.length; i++) { const d = doors[i], dx = d.x - p.x, dz = d.z - p.z, ahead = dx * s - dz * c; if (!(ahead < .8 || ahead > 4.5 || Math.hypot(dx, dz) > 6 || Math.abs(d.y - p.y) > .5)) { p.mode = MODE.Visit; p.door = d; p.next = -1; return; } }
  }
  /* back into the stream of walkers */
  function join(p) {
    const n = ways.near(p.x, p.z, 14, list); let least = 14, best = -1;
    for (let i = 0; i < n; i++) { const w = list[i]; if (!isOpen(w) || ways.kind[w] === KIND.Crossing) continue; const length = ways.length[w], a = ways.from[w], b = ways.to[w], s = clamp(along(p, w, true), 0, length), d = Math.hypot(ways.x[a] + (ways.x[b] - ways.x[a]) * s / length - p.x, ways.z[a] + (ways.z[b] - ways.z[a]) * s / length - p.z); if (d < least) { least = d; best = w; } }
    return best < 0 ? false : (p.way = best, p.forward = maybe(.5), p.s = clamp(along(p, best, p.forward), 0, ways.length[best]), p.lane = clamp(.3 + between(-.8, .8), -1, 1), p.next = -1, p.mode = MODE.Walk, p.seat = 0, p.stuck = 0, true);
  }
  function roadIsClear(way) { const x = (ways.x[ways.from[way]] + ways.x[ways.to[way]]) / 2, z = (ways.z[ways.from[way]] + ways.z[ways.to[way]]) / 2; for (let i = movers.near(x, z, 26, close) - 1; i >= 0; i--) if (close[i].kind !== 'person' && close[i].speed > 1) return false; return true; }

  /* a part to play: { x, z, yaw, how: 'near' | 'keep' | 'bring', ... } gets a walker; done = true lets them go */
  function assign(part) {
    const x = part.fromX ?? part.x, z = part.fromZ ?? part.z, reach = part.reach ?? 8; let best = null, high = -1 / 0, spare = null, far = -1;
    for (let i = 0; i < many; i++) {
      const p = all[i]; if (p.part || p.lent) continue; if (!p.here) { if (far < 1e5) { far = 1e5; spare = p; } continue; } if (p.away > far && p.away > 60) { far = p.away; spare = p; }
      const d = Math.hypot(p.x - x, p.z - z); if (d > reach || part.female !== void 0 && bodies[p.body].female !== part.female || p.leaving || part.how !== 'keep' && (p.mode === MODE.Spot || p.with & HAS.Case)) continue; const worth = part.score ? part.score(p) : -d; if (part.score && worth < 0) continue; if (worth > high) { high = worth; best = p; }
    }
    if (best === null && part.how === 'bring' && spare !== null) {
      const p = spare; if (p.here) leave(p); p.x = part.x; p.z = part.z; become(p, part.female); if (part.seed !== void 0) p.seed = part.seed; if (part.body !== void 0 && part.body < bodies.length) p.body = part.body; p.with = 0; p.habit = DOING.Stand; p.way = -1;
      world.footing(part.x, part.z, (part.y ?? world.groundY(part.x, part.z)) + .1, feet); appear(p, part.x, part.y ?? feet.y, part.z, part.yaw, false, part.whole === true || Math.hypot(part.x - view.x, part.z - view.z) > 30); best = p;
    }
    if (part.walker = best, best !== null) { if (part.how === 'keep') best.lent = part; else { for (let i = 0; i < many; i++) if (all[i].leader === best) all[i].leader = null; release(best); best.leader = null; best.part = part; best.mode = MODE.Part; best.seat = 0; } parts.push(part); }
  }
  function dismiss(part) { const p = part.walker; part.walker = null; if (p) if (p.lent === part) p.lent = null; else { p.part = null; p.gesture = 0; if (!(part.y === void 0 && join(p))) { p.mode = MODE.Spot; p.spot = null; p.until = 1 / 0; p.doing = DOING.Stand; p.leaving = true; } } }

  /* ---------- a thirtieth of a second in somebody's life ---------- */
  function live(p) {
    p.px = p.x; p.py = p.y; p.pz = p.z; p.pyaw = p.yaw; p.pwalked = p.walked; p.pgait = p.gait; p.plook = p.look; p.pnod = p.nod;
    const vx = view.x - p.x, vz = view.z - p.z, away = p.away = Math.hypot(vx, vz), front = -(vx * view.fx + vz * view.fz) / (away + .01); p.shown = clamp(p.shown + (p.leaving ? -STEP : STEP) * 4, 0, 1); const cast = p.part !== null || p.lent !== null;
    if (quiet && !cast && p.mode === MODE.Walk && !p.leader && p.way >= 0) { const dx = p.x - quiet.x, dz = p.z - quiet.z; if (Math.hypot(dx, dz) < quiet.r && dx * Math.sin(p.yaw) - dz * Math.cos(p.yaw) < 0) turnBack(p); }
    if (!cast && (away > 165 || away > 67 && front < 0 || p.leaving && (p.shown <= 0 || front < -.2))) { leave(p); return; }
    let tx = p.x, tz = p.z, ty = p.y, pace = 0, yaw = p.yaw, doing = p.habit, going = false, quick = 3, look = 0, nod = 0; const solid = away < SOLID;      // where to, how fast, looking where, doing what
    if (p.mate !== null && !(p.mate.leader === p && p.mate.here)) p.mate = null; const mate = p.leader ?? p.mate;
    if (p.mode === MODE.Walk && p.way >= 0) {
      going = true; const l = p.leader; if (l !== null && (!l.here || l.mode > MODE.Pause || Math.abs(l.x - p.x) + Math.abs(l.z - p.z) > 7)) p.leader = null;
      if (p.leader !== null) {
        const l = p.leader;
        if (l.mode === MODE.Wait) { if (l.way >= 0 && queue(p, l.way, l.forward)) return; pace = 0; going = false; }
        else if (l.mode === MODE.Pause) {
          const c = Math.cos(l.yaw), s = Math.sin(l.yaw), side = p.beside * 1.15, ahead = .25 - p.behind * .2; tx = l.x + c * side + s * ahead; tz = l.z + s * side - c * ahead; ty = l.y; const d = Math.hypot(tx - p.x, tz - p.z); pace = l.pace > .1 || d > .3 ? Math.min(p.want, .2 + d * 1.3) : 0; going = pace > 0;
          if (!going) { yaw = heading(l.x - p.x, l.z - p.z) + p.beside * .7; doing = DOING.Talk; } p.way = l.way; p.forward = l.forward; p.next = -1;
        } else {
          p.way = l.way; p.forward = l.forward; p.next = l.next; p.nextForward = l.nextForward; p.s = along(p, p.way, p.forward);
          const c = Math.cos(l.yaw), s = Math.sin(l.yaw), o = survey.of(l.way), i = clamp(Math.round((l.forward ? l.s : ways.length[l.way] - l.s) / o.step), 0, o.n - 1), narrow = o.hi[i] - o.lo[i] < 1.5, side = narrow ? 0 : p.beside, back = narrow ? .9 + p.behind : p.behind;
          tx = l.x + c * side - s * back + s * 1.5; tz = l.z + s * side + c * back - c * 1.5; ty = l.y; const lag = (tx - p.x) * s - (tz - p.z) * c - 1.5; pace = Math.max(0, l.pace + clamp(lag * .9, -.5, .7));
        }
      } else {
        const length = ways.length[p.way]; p.s = along(p, p.way, p.forward); if (p.next < 0 && p.s > length - 3.5 && !choose(p) && p.s > length - .8) turnBack(p); const n = p.next;
        if (n >= 0) {
          if (isOpen(n)) { if (ways.kind[n] === KIND.Crossing && ways.kind[p.way] !== KIND.Crossing && p.s > length - 3 && !mayCross(n)) { queue(p, n, p.nextForward) || choose(p, n) && (ways.kind[p.next] !== KIND.Crossing || mayCross(p.next)) || turnBack(p); } else if (p.s > length - .3 || along(p, n, p.nextForward) > .6) { p.way = n; p.forward = p.nextForward; p.next = -1; if (ways.kind[n] === KIND.Crossing) p.crossed++; else if (ways.length[n] > 8) p.crossed = 0; p.s = along(p, p.way, p.forward); } }
          else p.next = -1;
        }
        if (p.mode === MODE.Walk) {
          const length = ways.length[p.way], lane = clamp(p.lane + Math.sin(now * .31 + p.row * 2.4) * .12, -1, 1), s = Math.max(0, p.s) + AHEAD; if (s > length && p.next >= 0) locate(p.next, p.nextForward, Math.min(s - length, ways.length[p.next]), lane); else locate(p.way, p.forward, s, lane);
          tx = at.x; tz = at.z; locate(p.way, p.forward, p.s, lane); ty = at.y; pace = p.want; const o = survey.of(p.way);
          if (ways.kind[p.way] === KIND.Crossing) { if (o.road >= 0 && !mayCross(p.way)) pace = Math.min(2.3, pace * 1.35); }
          else if ((o.wall !== 0 || o.square) && p.next < 0 && !(p.with & HAS.Case) && maybe(STEP / (o.square ? 45 : 110))) linger(p, false); else if (mate === null && !sparse && away > 25 && p.next < 0 && !(p.with & (HAS.Dog | HAS.Case)) && maybe(STEP / 25)) visit(p);
        }
      }
    }
    if (p.mode === MODE.Pause) {
      const o = survey.of(p.way), side = o.wall * (p.forward ? 1 : -1) || 1; locate(p.way, p.forward, p.s, p.lane); tx = at.x; tz = at.z; ty = at.y; const d = Math.hypot(tx - p.x, tz - p.z); pace = d < .25 ? 0 : Math.min(p.want, .3 + d * 1.2); going = pace > 0; const i = hash(p.seed, 77);
      if (!going) {
        const w = p.lane * side > 0 ? side : -side; yaw = facing(p) + w * (i < .45 ? Math.PI / 2 : -Math.PI / 2 + (hash(p.seed, 5) - .5) * 1.6);
        if (o.square) { yaw = hash(p.seed, 5) * TURN; doing = i < .3 ? DOING.Film : i < .55 ? DOING.Phone : mate ? DOING.Talk : DOING.Stand; if (i > .8) nod = .3; } else doing = i < .45 && p.lane * side > 0 ? DOING.Look : p.with & HAS.Phone || i > .7 ? DOING.Phone : DOING.Stand;
        if (doing === DOING.Phone) p.with |= HAS.Phone & bodies[p.body].can;
      }
      if (now > p.until) { p.mode = MODE.Walk; p.lane = clamp(.3 + between(-.8, .8), -1, 1); }
    } else if (p.mode === MODE.Wait) {
      const k = p.kerb, n = p.place; tx = k.at[2 * n]; tz = k.at[2 * n + 1]; const d = Math.hypot(tx - p.x, tz - p.z); pace = d < .18 ? 0 : Math.min(p.want, .25 + d * 1.6); going = pace > 0; ty = solid ? p.y : world.groundY(p.x, p.z) + .12; yaw = facing(p) + (hash(p.seed, 3) - .5) * .9;
      doing = p.habit === DOING.Stand ? hash(p.seed, 9) < .25 && p.with & HAS.Phone ? DOING.Phone : DOING.Stand : p.habit; const l = p.leader !== null && p.leader.here ? p.leader : null; if (l && l.mode === MODE.Walk && l.way === p.way) p.until = Math.min(p.until || 1 / 0, now);
      if (mayCross(p.way)) { if (p.until === 0) p.until = now + between(.1, 1.3) + (n > 5 ? .5 : 0); } else if (p.until > now || !l) p.until = 0;
      if (p.until === 0 && (careless(p) ? maybe(STEP / 3) : hash(p.seed, 21) < .3 && maybe(STEP / 4) && roadIsClear(p.way)) || p.until > 0 && now >= p.until) { release(p); p.mode = MODE.Walk; p.s = 0; p.until = 0; }      // some do not wait for the light when nothing comes
    } else if (p.mode === MODE.Visit) {
      const d = p.door, s = Math.sin(d.yaw), c = Math.cos(d.yaw), out = (p.x - d.x) * s - (p.z - d.z) * c, to = Math.abs((p.x - d.x) * c + (p.z - d.z) * s) > .35 ? .9 : -.4; tx = d.x + s * to; tz = d.z - c * to; ty = d.y; going = true; pace = p.want * .8; quick = 4; if (out < .3) p.leaving = true;
    } else if (p.mode === MODE.Spot) {
      const s = p.spot;
      if (s) {
        const d = s.seat ? 0 : Math.hypot(s.x - p.x, s.z - p.z); yaw = s.yaw; doing = s.seat && s.doing === DOING.Sit ? DOING.Sit : s.doing; if (!s.live) p.leaving = true;
        if (s.square && (d > .22 || p.until === 1 / 0)) { tx = s.x; tz = s.z; if (d > .22) { going = true; pace = Math.min(p.want * .85, .25 + d * 1.5); doing = p.habit; } else p.until = now + (maybe(.3) ? .1 : between(8, 60)); }
        else if (s.square && now > p.until && !p.leaving) wander(p); else if (now > p.until && !p.leaving) { release(p); if (!join(p)) { p.mode = MODE.Spot; p.leaving = true; } }
      } else doing = DOING.Stand;
    } else if (p.mode === MODE.Part) { const a = p.part, d = Math.hypot(a.x - p.x, a.z - p.z); tx = a.x; tz = a.z; ty = a.y ?? p.y; pace = d < .14 ? 0 : Math.min(a.pace ?? 1.4, .3 + d * 2.2); going = pace > 0; yaw = a.yaw; doing = a.doing ?? DOING.Stand; quick = 5; }
    const role = p.part ?? p.lent; if (p.lent && p.lent.doing !== void 0 && p.seat === 0) doing = p.lent.doing;

    /* the rider or car: jump, step aside, stare */
    let dodge = 0; const rx = p.x - rider.at.x, rz = p.z - rider.at.z, near = rx * rx + rz * rz; let leaping = now < p.leapUntil;
    if (near < 900 && riding) {
      const speed = Math.hypot(rider.velocity.x, rider.velocity.z);
      if (speed > 1.6 && Math.abs(rider.at.y - p.y) < 2) {
        const ux = rider.velocity.x / speed, uz = rider.velocity.z / speed, ahead = rx * ux + rz * uz, aside = rz * ux - rx * uz, soon = ahead / speed;
        if (!leaping && !p.seat && ahead > -.4 && soon < 1.15 + .4 / speed && Math.abs(aside) < 1.05) {
          let side = aside >= 0 ? 1 : -1; const h = p.y + .4, room = world.sweep(p.x, p.z, p.x - uz * side * 1.6, p.z + ux * side * 1.6, h); if (room < .6 && world.sweep(p.x, p.z, p.x + uz * side * 1.6, p.z - ux * side * 1.6, h) > room) side = -side;
          p.leapX = -uz * side; p.leapZ = ux * side; p.leapUntil = now + .42 + (1.05 - Math.abs(aside)) * .16; leaping = true; p.leader = null; if (p.mode === MODE.Wait || p.mode === MODE.Spot && !p.spot?.square) { release(p); join(p); } p.watchUntil = now + between(2, 3.5); p.watchX = rider.at.x + ux * 14; p.watchZ = rider.at.z + uz * 14; p.cheers = false;
        } else if (!leaping && soon > 0 && soon < (rang ? 4.5 : 3.2) && Math.abs(aside) < (rang ? 2.4 : 1.9)) { const side = aside >= 0 ? 1 : -1; dodge = (-uz * side * Math.cos(p.yaw) + ux * side * Math.sin(p.yaw) >= 0 ? 1 : -1) * (rang ? .9 : .6); if (now > p.watchUntil && maybe(.1)) { p.watchUntil = now + 1.2; p.watchX = rider.at.x; p.watchZ = rider.at.z; p.cheers = false; } }
      }
    }
    const watching = now < p.watchUntil && !role;
    if (watching && !leaping && p.seat === 0) {
      if (p.cheers && (p.mode !== MODE.Walk || ways.kind[p.way] !== KIND.Crossing)) { pace = 0; going = false; doing = hash(p.seed, Math.floor(p.watchUntil)) < .6 ? DOING.Cheer : DOING.Film; yaw = heading(rider.at.x - p.x, rider.at.z - p.z); quick = 4; p.watchX = rider.at.x; p.watchZ = rider.at.z; }
      else if (p.leapUntil > 0 && now - p.leapUntil < 1.9 && now >= p.leapUntil) { pace = 0; going = false; doing = DOING.Shrug; yaw = heading(p.watchX - p.x, p.watchZ - p.z); }
    }

    /* round everybody and everything */
    let ux = tx - p.x, uz = tz - p.z, slow = 1, halt = false, hurry = false; const d = Math.hypot(ux, uz); if (d > .001) { ux /= d; uz /= d; } else { ux = Math.sin(p.yaw); uz = -Math.cos(p.yaw); }
    if (solid && going && !leaping) {
      const mx = ux * p.pace, mz = uz * p.pace, crossing = p.mode === MODE.Walk && p.way >= 0 && ways.kind[p.way] === KIND.Crossing;
      for (let i = movers.near(p.x, p.z, crossing ? 16 : 3.4, close) - 1; i >= 0; i--) {
        const m = close[i]; if (m === p.mover || !m.solid || Math.abs(m.y - p.y) > 2 || m.kind === 'rider' && !riding) continue; const dx = m.x - p.x, dz = m.z - p.z, d = Math.hypot(dx, dz), person = m.kind === 'person'; if (d < .001 || person && d > 3.4) continue;
        if (m.halfLength > 1) {
          const s = Math.sin(m.yaw), c = -Math.cos(m.yaw), l = -(dx * s + dz * c), w = -(dz * s - dx * c), hl = m.halfLength + .35, hw = m.halfWidth + .35;
          /* on the street: wait for a car that comes (the careless only if it could not stop any more); who is already in its way hurries on */
          if (crossing && m.speed > .5) { const c0 = dx * -c + dz * s, on = 1 + p.pace * .6, c1 = c0 - (ux * -c + uz * s) * on, l1 = l + (ux * s + uz * c) * on, reach = hl + m.speed * 1.4; if (l1 > -hl && l1 < (careless(p) ? hl + stops(m.speed) : reach) && Math.abs(c1) < hw && Math.abs(c0) >= hw) halt = true; else if (l > 0 && l < reach && Math.abs(c0) < hw) hurry = true; }
          if (Math.abs(w) > hw + 1.6 || Math.abs(l) > hl + .3) continue; const end = l >= 0 ? 1 : -1;
          if (dodge += s * end * -uz + c * end * ux > 0 ? 1.2 : -1.2, Math.abs(l) < hl && Math.abs(w) < hw) { const a = hl - Math.abs(l), b = hw - Math.abs(w); if (a < b) { p.x += s * end * Math.min(a, .05); p.z += c * end * Math.min(a, .05); } else { const k = (w >= 0 ? 1 : -1) * Math.min(b, .05); p.x -= c * k; p.z += s * k; } } continue;
        }
        if (mate !== null && m === mate.mover) continue;
        const room = person ? ELBOW : m.kind === 'rider' ? 1.1 : .5 + m.halfWidth, wx = Math.sin(m.yaw) * m.speed - mx, wz = -Math.cos(m.yaw) * m.speed - mz, w2 = wx * wx + wz * wz, soon = w2 > .02 ? clamp(-(dx * wx + dz * wz) / w2, 0, 2.6) : 0, ax = dx + wx * soon, az = dz + wz * soon, miss = Math.hypot(ax, az), side = az * ux - ax * uz, ahead = dx * ux + dz * uz;
        if (ahead > -.1 && miss < room) dodge += (Math.abs(side) < .08 ? 1 : side > 0 ? -1 : 1) * (1 - miss / room) * (1.25 - soon / 2.6) * .9;
        if (person && ahead > 0 && d < 1.25 && Math.abs(dz * ux - dx * uz) < .42) { const same = Math.sin(m.yaw) * ux - Math.cos(m.yaw) * uz; slow = Math.min(slow, same > .3 ? clamp(m.speed * same / Math.max(.3, pace), d < .75 ? .25 : .6, 1) : .7); }
        if (person && d < .52) { const k = Math.min(.016, (.52 - d) * .2); p.x -= dx / d * k; p.z -= dz / d * k; }
      }
      if (away < 5 && !role) { const side = vz * ux - vx * uz; if (vx * ux + vz * uz > -.3 && Math.abs(side) < SHY) dodge += (side > 0 ? -1 : 1) * clamp((SHY - Math.abs(side)) / SHY, 0, 1) * clamp(1.5 - away / 5, 0, 1) * 1.4; }
    }
    if (now < p.round) { const x = ux; ux = -uz * p.roundBy; uz = x * p.roundBy; dodge = 0; }      // a parked car in between: sideways for a while
    if (p.steer += (clamp(dodge, -1, 1) - p.steer) * .22, Math.abs(p.steer) > .01) { const n = Math.sqrt(1 + p.steer * p.steer), x = (ux - uz * p.steer) / n; uz = (uz + ux * p.steer) / n; ux = x; }
    if (hurry) slow = 1.5; else if (halt) slow = 0;
    if (pace *= slow, leaping) { const k = (p.leapUntil - now) / .45, v = 3.9 * clamp(k * 1.6, .25, 1); p.x += p.leapX * v * STEP; p.z += p.leapZ * v * STEP; p.pace = v; doing = DOING.Leap; }
    else {
      p.pace += clamp(pace - p.pace, -2.6 * STEP, 1.7 * STEP); if (pace === 0 && p.pace < .08) p.pace = 0; const to = going ? heading(ux, uz) : yaw, bend = wrap(to - p.yaw), most = (going && p.pace > .6 ? 2.4 : quick) * STEP; p.yaw = wrap(p.yaw + clamp(bend * (going ? .2 : .12), -most, most));
      const v = p.pace * (Math.abs(bend) > 1.1 ? .45 : 1); p.x += Math.sin(p.yaw) * v * STEP; p.z -= Math.cos(p.yaw) * v * STEP;
    }
    const moves = p.pace > .02;
    if (moves && p.way >= 0 && p.mode < MODE.Part) {
      if (p.mode === MODE.Walk && !p.leader && !leaping) keepOn(p, .02);
      if (solid) {
        probe.set(p.x, p.y + .25, p.z); if (world.push(probe, .24, STILL)) { p.x = probe.x; p.z = probe.z; }
        if (going && pace > .3 && Math.hypot(p.x - p.px, p.z - p.pz) < pace * STEP * .25) { p.stuck += STEP; if (p.stuck > 2.5) { p.stuck = 0; if (world.footing(p.x, p.z, p.y + .05, feet).kind === 'road') { p.round = now + 3.5; p.roundBy = -p.roundBy; } else if (p.mode === MODE.Walk && !p.leader) turnBack(p); else if (p.mode === MODE.Wait) { release(p); join(p); } } }
        else p.stuck = Math.max(0, p.stuck - STEP);
      }
    } else if (moves && solid && (p.mode === MODE.Spot || p.mode === MODE.Part && p.part.y === void 0)) { probe.set(p.x, p.y + .25, p.z); if (world.push(probe, .24, STILL)) { p.x = probe.x; p.z = probe.z; } }
    if (moves) { if (solid && p.mode !== MODE.Visit && !(p.part && p.part.y !== void 0)) ty = world.footing(p.x, p.z, p.y + .05, feet).y; p.y += clamp(ty - p.y, -1.4 * STEP, 1.4 * STEP); }
    const gone = Math.hypot(p.x - p.px, p.z - p.pz), turned = p.seat ? 0 : Math.max(0, Math.abs(wrap(p.yaw - p.pyaw)) - .012) * .25, feetMoved = Math.max(gone, turned); p.walked += feetMoved; p.gait += clamp(Math.min(1, feetMoved / STEP / .55) - p.gait, -3.2 * STEP, 3.2 * STEP); if (p.walked > 4096) { p.walked -= 4096; p.pwalked -= 4096; }

    /* where they look, and how much they move their hands */
    const beat = Math.floor(now / 2.3 + p.row * .61), a = hash(p.seed, beat), way = hash(beat, p.seed) < .5 ? 1 : -1, other = p.spot?.with, toward = (x, z) => wrap(heading(x - p.x, z - p.z) - p.yaw);
    if (role && role.lookX !== void 0 && role.lookZ !== void 0) { const t = toward(role.lookX, role.lookZ); p.aim = t; look = clamp(t, -1.35, 1.35); }
    else if (watching) look = clamp(toward(p.watchX, p.watchZ), -1.3, 1.3); else if (doing === DOING.Phone) nod = -.5; else if (nod > 0) look = (a - .5) * .8; else if (mate && mate.here && a < .5) look = clamp(toward(mate.x, mate.z), -1.1, 1.1);
    else if (other) look = clamp(toward(other.x, other.z), -.9, .9) * +(a < .8); else if (p.mode === MODE.Wait) look = a < .4 ? 0 : way * (a < .7 ? .5 : 1.1); else if (doing === DOING.Look) { look = (a - .5) * .5; nod = a < .4 ? -.25 : 0; } else look = a < .55 ? (a - .27) * .4 : a < .9 ? way * .35 : way * .85;
    if (!role && !watching && nod === 0 && hash(beat, p.seed + 1) > .84) nod = -.28; p.look += (look - p.look) * (watching || role ? .2 : .09); p.nod += (nod - p.nod) * .1;
    const hands = role?.gesture ?? (now < p.speaks ? 1 : doing === DOING.Talk ? hash(Math.floor(now / 3.7), p.seed) < .5 ? .9 : .1 : mate && hash(Math.floor(now / 4.3), p.seed) < .4 ? .5 : 0); p.gesture += clamp(hands - p.gesture, -1.8 * STEP, 1.8 * STEP);
    if (p.seat && doing !== DOING.Phone) doing = DOING.Sit; if (p.doing !== doing) { p.doing = doing; p.since = now; } keep(p);
  }

  return { walkers: all, people: all, view, get bodies() { return bodies; }, set bodies(list) { if (list.length) { bodies = list; best = list.some(b => b.best); for (const p of all) p.body %= list.length; } }, get open() { return open; }, set open(v) { open = v; }, get quiet() { return quiet; }, set quiet(v) { quiet = v; },
    cast(part) { part.walker = null; asked.push(part); return part; },
    speaker(x, z, reach, female) { let best = null, least = reach; for (const p of all) { if (!p.here || p.speaks > now || p.part || female !== void 0 && bodies[p.body].female !== female) continue; const d = Math.hypot(p.x - x, p.z - z); if (d < least) { least = d; best = p; } } return best; },
    /* something to look at */
    notice(x, z, reach, time, cheer = 0) { for (const p of all) if (!(!p.here || Math.abs(p.x - x) > reach || Math.abs(p.z - z) > reach)) { p.watchUntil = now + time * between(.7, 1.3); p.watchX = x; p.watchZ = z; p.cheers = maybe(cheer); } },
    set(time, limit, h, rides) { now = time; most = limit; hour = h; riding = rides; rang = time < bell; }, sparse(v) { sparse = v; }, ring() { bell = now + 1.6; },
    fill() { for (const p of all) if (p.here && !p.part && !p.lent) leave(p); weigh(); tend(true); for (let i = 0, n = wanted - count(); i < many && n > 0; i++) if (!all[i].here) { enter(all[i], true); n--; } },
    empty() { for (const p of all) if (p.here) leave(p); },
    /* everybody anew, for a run that must repeat */
    again() { this.empty(); for (const p of all) Object.assign(p, new Person(p.row, p.mover)); },
    step() {
      for (tick % 60 == 0 && (weigh(), tend(false)); asked.length;) { const part = asked.pop(); if (!part.done) assign(part); }
      for (let i = parts.length - 1; i >= 0; i--) if (parts[i].done) { dismiss(parts[i]); parts[i] = parts[parts.length - 1]; parts.pop(); }
      let here = 0, spare = null; for (let i = tick % 4; i < many; i += 4) { const p = all[i]; if (p.here) live(p); if (p.here) here++; else spare ??= p; } if (spare && here * 4 < wanted && total > 0) enter(spare, false); tick++;
    },
    late: row => (tick - 1 - row % 4 + 8) % 4, blend: () => 1, count, chosen: () => wanted, total: () => total };
}
globalThis.CROWD = { ways, survey, people, bench, stop, front, square, hash, DOING, HAS };
})();
