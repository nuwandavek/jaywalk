/* The common sense of every city: lanes, traffic lights, cars that drive themselves and people on foot.
   A city only says what its streets are and draws what is decided here. Everything follows from the seed and the clock,
   never from how fast something loads or is drawn, so the same drive always goes the same way.

   BRAIN({ streets, footing, seed, cars, bikes, people, models, movers, reach, seen }) -> { traffic, movers, walkers, lights, start(x, z), step(dt) }
     streets   { edges, nodes }: edges = [{ a, b, name, bridge, pts: [x, z, ...], left, right, walk, trim: [at a, at b], speed, rank, y, line,
                 strips: [{ kind, dir, at, width }] }], nodes = [{ x, z, control: 'signal' | 'stop' | null, edges: [...] }]
                 left, right: metres from the middle line to the kerb; line: metres from the stop line to the end of the lane; walk: width of the pavements (0: none); strips: what lies across the
                 street, at = metres to the right of the middle line, kind = 0 pavement, 1 parking, 2 bikes, 3 buffer, 4 traffic, 5 bus
     footing   (x, z, y, out) -> fills out.y with the height of the ground there
     models    [{ name, kind, length, width, height, front, rear, often }]: front, rear = axles, metres ahead of the middle

     movers    everything that can be bumped into, when the city keeps that list itself
     reach     how far around us there is traffic, 1 = 175 m; seen(x, y, z): can we see that place? No car appears there

   Lanes and corners are "pieces": { length, path: { at(s, beside, out) }, ... }; a corner (bend) leads into the lane `after` it. */
(() => {
'use strict';
const TRAVEL = 4, BUS = 5, BIKE = 2, TAU = 2 * Math.PI;
const clamp = (x, a, b) => x < a ? a : x > b ? b : x, wrap = a => a - TAU * Math.round(a / TAU);
const heading = (dx, dz) => Math.atan2(dx, -dz);
const spot = () => ({ x: 0, y: 0, z: 0, yaw: 0, piece: 0 });
/* random numbers that are the same for the same seed */
const dice = seed => () => { seed = seed + 0x6d2b79f5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };

/* ================= paths ================= */
class Path {
  constructor(points, y) {                                              // [x, z, ...], close together
    this.p = points; this.y = y; const n = points.length / 2, s = this.s = new Float64Array(n), w = this.w = new Float64Array(n);
    for (let i = 1; i < n; i++) s[i] = s[i - 1] + Math.hypot(points[2 * i] - points[2 * i - 2], points[2 * i + 1] - points[2 * i - 1]);
    for (let i = 0; i < n; i++) { const a = Math.max(0, i - 1), b = Math.min(n - 1, i + 1); w[i] = heading(points[2 * b] - points[2 * a], points[2 * b + 1] - points[2 * a + 1]); }
    this.length = s[n - 1];
  }
  at(d, off, out) {                                                     // out.piece remembers where we were
    const { p, s, w } = this, last = s.length - 2; let i = clamp(out.piece | 0, 0, last);
    while (i < last && s[i + 1] < d) i++; while (i > 0 && s[i] > d) i--;
    const k = (d - s[i]) / (s[i + 1] - s[i] || 1), yaw = w[i] + wrap(w[i + 1] - w[i]) * clamp(k, 0, 1);
    out.piece = i; out.yaw = wrap(yaw);
    out.x = p[2 * i] + (p[2 * i + 2] - p[2 * i]) * k + Math.cos(yaw) * off; out.z = p[2 * i + 1] + (p[2 * i + 3] - p[2 * i + 1]) * k + Math.sin(yaw) * off;
    if (this.y && out.high) out.y = this.y(out.x, out.z);                 // the height only for those who ask
    return out;
  }
}
/* a line beside a line, from one place on it to another, a point every 2 m */
function beside(pts, off, from, to, y) {
  const line = new Path(pts), n = Math.max(1, Math.ceil(Math.abs(to - from) / 2)), at = spot(), out = [];
  for (let i = 0; i <= n; i++) { line.at(from + (to - from) * i / n, off, at); out.push(at.x, at.z); }
  return new Path(out, y);
}
/* a smooth curve from one lane into another */
function curve(a, b, y) {
  const d = Math.hypot(b.x - a.x, b.z - a.z) * .39, n = Math.max(2, Math.ceil(d * 2.7)), out = [];
  const x1 = a.x + Math.sin(a.yaw) * d, z1 = a.z - Math.cos(a.yaw) * d, x2 = b.x - Math.sin(b.yaw) * d, z2 = b.z + Math.cos(b.yaw) * d;
  for (let i = 0; i <= n; i++) { const t = i / n, u = 1 - t; out.push(u * u * u * a.x + 3 * u * u * t * x1 + 3 * u * t * t * x2 + t * t * t * b.x, u * u * u * a.z + 3 * u * u * t * z1 + 3 * u * t * t * z2 + t * t * t * b.z); }
  return new Path(out, y);
}

/* ================= streets and lanes ================= */
/* what the streets need to know about themselves; the lights need it before the rest is there */
function survey({ edges, nodes }) { if (edges[0]?.path) return; edges.forEach((e, i) => { e.index = i; e.path = new Path(e.pts); e.length = e.path.length; }); for (const n of nodes) n.signal = n.control === 'signal'; }
function network({ edges, nodes }, footing) {
  survey({ edges, nodes });
  const CELL = 64, cells = new Map(), feet = { y: 0 };
  edges.forEach((e, i) => {
    const seen = new Set();
    for (let s = 0; ; s = Math.min(e.length, s + 20)) { const p = e.path.at(s, 0, spot()), key = Math.floor(p.x / CELL) + ',' + Math.floor(p.z / CELL); if (!seen.has(key)) { seen.add(key); if (!cells.has(key)) cells.set(key, []); cells.get(key).push(i); } if (s >= e.length) break; }
  });
  const graph = { edges, nodes, within(x, z, r, out) {
    let n = 0; const found = new Set(), far = r + 20;
    for (let i = Math.floor((x - far) / CELL); i <= Math.floor((x + far) / CELL); i++) for (let j = Math.floor((z - far) / CELL); j <= Math.floor((z + far) / CELL); j++)
      for (const e of cells.get(i + ',' + j) ?? []) {
        if (found.has(e)) continue; found.add(e);
        const p = edges[e].pts; let near = false;
        for (let k = 0; k + 3 < p.length && !near; k += 2) { const dx = p[k + 2] - p[k], dz = p[k + 3] - p[k + 1], t = clamp(((x - p[k]) * dx + (z - p[k + 1]) * dz) / (dx * dx + dz * dz || 1), 0, 1); near = Math.hypot(p[k] + dx * t - x, p[k + 1] + dz * t - z) < r; }
        if (near) out[n++] = e;
      }
    return n;
  } };
  /* a wide junction is often drawn as two or more points with a few metres of street between them, too short to wait in: that is one junction, a knot */
  nodes.forEach((n, i) => { n.knot = i; }); const knot = i => { while (nodes[i].knot !== i) i = nodes[i].knot; return i; };
  for (const e of edges) if (!e.bridge && e.length - e.trim[0] - e.trim[1] < 9) nodes[Math.max(knot(e.a), knot(e.b))].knot = Math.min(knot(e.a), knot(e.b));
  nodes.forEach((n, i) => { n.knot = knot(i); });
  /* the height of a lane: that of the street, not of a bridge above it */
  const high = i => (x, z) => { footing(x, z, (edges[i].y?.(x, z) ?? 1e3) + 1.5, feet); return feet.y; };
  /* how fast a winding street can be driven: no more than 2 m/s2 to the side, in its tightest 6 m */
  function calm(path) { let most = 99; const a = spot(), b = spot(); for (let s = 0; s + 6 <= path.length; s += 2) { const bend = Math.abs(wrap(path.at(s + 6, 0, b).yaw - path.at(s, 0, a).yaw)) / 6; if (bend > .02) most = Math.min(most, Math.sqrt(2 / bend)); } return Math.max(2.2, most); }
  const made = new Map();
  function of(i, bike = false) {
    const key = 2 * i + bike; let list = made.get(key); if (list) return list;
    const e = edges[i]; made.set(key, list = []);
    for (const dir of [1, -1]) {
      let strips = e.strips.filter(s => bike ? s.kind === BIKE && (s.dir === dir || !s.dir) : s.dir === dir && (s.kind === TRAVEL || s.kind === BUS)).sort((a, b) => (b.at - a.at) * dir);
      if (bike && strips.length) strips = [strips[0]];
      else if (bike) { const [s] = e.strips.filter(s => s.dir === dir && s.kind === TRAVEL).sort((a, b) => (b.at - a.at) * dir); if (s && e.rank < 5) strips = [{ ...s, at: s.at + dir * (s.width / 2 - .65), width: 1.3 }]; }      // no bike lane: along the right edge
      const from = dir > 0 ? e.trim[0] : e.length - e.trim[1], to = dir > 0 ? e.length - e.trim[1] : e.trim[0];
      strips.forEach((s, rank) => {
        const path = beside(e.pts, s.at, from, to, high(i)), to_ = dir > 0 ? e.b : e.a;
        if (path.length < .5) return;
        list.push({ use: bike ? 'bike' : s.kind === BUS ? 'bus' : 'car', path, length: path.length, stop: Math.max(.1, path.length - (nodes[to_].control ? e.line ?? .6 : .6)), width: s.width, speed: Math.min(bike ? 5.6 : e.speed, calm(path)), edge: e, dir, rank, of: strips.length, to: to_, from: dir > 0 ? e.a : e.b, leaves: false });
      });
    }
    return list;
  }
  /* where one can go from a lane: right from the right lane, left from the left one, ahead from all */
  function onward(lane) {
    if (lane.ways) return lane.ways;
    const all = [], a = lane.path.at(lane.length, 0, spot()), bike = lane.use === 'bike';
    for (const i of nodes[lane.to].edges) {
      if (i === lane.edge.index) continue;
      const lanes = of(i, bike).filter(l => l.from === lane.to && l.use === (bike ? 'bike' : 'car')); if (!lanes.length) continue;
      const b = lanes[0].path.at(0, 0, spot()), turn = wrap(b.yaw - a.yaw); if (Math.abs(turn) > 2.45) continue;
      const side = Math.abs(turn) > .5 ? Math.sign(turn) : 0, k = side > 0 ? 0 : side ? lanes.length - 1 : Math.min(lane.rank, lanes.length - 1);
      all.push({ after: lanes.find(l => l.rank === k) ?? lanes[0], turn, side });
    }
    const fits = all.filter(w => !w.side || (w.side > 0 ? lane.rank === 0 : lane.rank === lane.of - 1));
    return lane.ways = (fits.length ? fits : all).map(w => {
      const path = curve(a, w.after.path.at(0, 0, spot()), high(Math.min(lane.edge.index, w.after.edge.index)));
      const tight = Math.abs(w.turn) > .15 ? Math.sqrt(2.3 * path.length / Math.abs(w.turn)) : 99;
      return { bend: true, path, length: path.length, from: lane, after: w.after, turn: w.turn, side: w.side, node: lane.to, speed: clamp(tight, 2.8, Math.min(lane.speed, w.after.speed)), width: 3 };
    });
  }
  /* do two ways through a junction touch? */
  const known = new WeakMap(), P1 = spot(), P2 = spot();
  function cross(a, b) {
    if (a.from === b.from) return false; if (a.after === b.after) return true;
    let m = known.get(a); if (!m) known.set(a, m = new Map()); if (m.has(b)) return m.get(b);
    let hit = false; P1.piece = 0;
    for (let s = 0; s <= a.length && !hit; s += 1.2) { a.path.at(s, 0, P1); P2.piece = 0; for (let t = 0; t <= b.length && !hit; t += 1.2) { b.path.at(t, 0, P2); hit = Math.hypot(P1.x - P2.x, P1.z - P2.z) < 2.4; } }
    m.set(b, hit); return hit;
  }
  return { graph, lanes: { of, onward }, cross };
}

/* ================= traffic lights =================
   Signals close together are one junction and share one clock. Its streets are sorted by direction into two or three groups, which get
   green one after the other, the wide ones for longer; then amber, then a moment when all are red. All junctions share one cycle, or the
   green wave along a street would drift apart. */
const AMBER = 3.5, HOLD = 1.5, CYCLE = 90, WAVE = 9;                  // seconds; WAVE in m/s
function signals({ edges, nodes }, clock) {
  survey({ edges, nodes });
  const of = new Map(), half = a => (a % Math.PI + Math.PI) % Math.PI, apart = (a, b) => { const d = Math.abs(half(a) - half(b)); return Math.min(d, Math.PI - d); };
  const short = e => e.length < 34 && !e.bridge && nodes[e.a].control === 'signal' && nodes[e.b].control === 'signal';
  function junction(first) {
    const members = [first], arms = [];
    for (const n of members) for (const i of nodes[n].edges) if (short(edges[i])) for (const o of [edges[i].a, edges[i].b]) if (!members.includes(o) && members.length < 12) members.push(o);
    members.sort((a, b) => a - b);
    for (const n of members) for (const i of nodes[n].edges) {
      const e = edges[i], p = e.path.at(e.a === n ? Math.min(9, e.length) : Math.max(0, e.length - 9), 0, spot()), inner = members.includes(e.a) && members.includes(e.b) && short(e);
      arms.push({ n, i, angle: half(Math.atan2(p.z - nodes[n].z, p.x - nodes[n].x)), wide: e.left + e.right, weight: (e.rank + (e.left + e.right) / 30) * (inner ? .2 : 1), inner });
    }
    const axes = [];
    for (let rest = arms; rest.length && axes.length < 3;) { const top = rest.reduce((a, b) => b.weight > a.weight ? b : a); if (axes.length && top.inner) break; const own = rest.filter(a => apart(a.angle, top.angle) < .56); axes.push({ angle: top.angle, edge: edges[top.i], wide: Math.max(...own.map(a => a.wide)) }); rest = rest.filter(a => !own.includes(a)); }
    const lost = axes.length * (AMBER + HOLD), cycle = CYCLE, sum = axes.reduce((s, a) => s + a.wide, 0);
    /* long enough for those who walk across the others */
    const least = axes.map((a, k) => Math.min((cycle - lost) / axes.length, 6 + Math.max(0, ...axes.filter((_, j) => j !== k).map(o => o.wide)) / 1.15)), more = cycle - lost - least.reduce((a, b) => a + b, 0);
    /* a wave along the main street; when that is one way, the way it is driven */
    const [main] = axes, ways = new Set(main.edge.strips.filter(s => s.dir && s.kind !== BIKE && s.kind !== 1).map(s => s.dir)), p = main.edge.path.at(0, 0, spot()), q = main.edge.path.at(main.edge.length, 0, spot());
    const along = (q.x - p.x) * Math.cos(main.angle) + (q.z - p.z) * Math.sin(main.angle) < 0 ? -1 : 1, way = ways.size === 1 ? along * [...ways][0] : 1;
    let at = way * (nodes[members[0]].x * Math.cos(main.angle) + nodes[members[0]].z * Math.sin(main.angle)) / WAVE;
    axes.forEach((a, k) => { a.green = least[k] + more * a.wide / sum; a.start = at; at += a.green + AMBER + HOLD; });
    const group = new Map(arms.map(a => [a.n + ',' + a.i, axes.reduce((best, x, k) => apart(a.angle, x.angle) < apart(a.angle, axes[best].angle) ? k : best, 0)]));
    const j = { axes, cycle, group }; for (const n of members) of.set(n, j); return j;
  }
  const at = n => of.get(n) ?? junction(n), into = (j, a) => ((clock.time - a.start) % j.cycle + j.cycle) % j.cycle;
  /* the group that walks across `edge` */
  const over = (j, g) => j.axes.reduce((best, a, i) => i !== g && (best < 0 || apart(a.angle, j.axes[g].angle) > apart(j.axes[best].angle, j.axes[g].angle)) ? i : best, -1);
  const plan = (j, k, wide) => { const a = j.axes[k]; return { cycle: j.cycle, start: a.start, green: a.green, cross: wide, clear: Math.min(a.green - 5, wide / 1.15) }; };
  return {
    /* the timetable, for cities that work out the lamps themselves: green from start on, for `green` seconds of every `cycle`; people may start until `clear` before its end */
    turn(node, edge) { if (nodes[node].control !== 'signal') return null; const j = at(node), k = j.group.get(node + ',' + edge); return plan(j, k, Math.max(0, ...j.axes.filter((_, i) => i !== k).map(a => a.wide)) || 8); },
    across(node, edge) { if (nodes[node].control !== 'signal') return null; const j = at(node), g = j.group.get(node + ',' + edge), k = over(j, g); return plan(j, k < 0 ? 0 : k, j.axes[g].wide); },
    /* for cars coming along `edge` to `node` */
    cars(node, edge) { if (nodes[node].control !== 'signal') return 'go'; const j = at(node), a = j.axes[j.group.get(node + ',' + edge)], t = into(j, a); return t < a.green ? 'go' : t < a.green + AMBER ? 'amber' : 'stop'; },
    /* for people who want to walk across `edge`: they go with the traffic beside them */
    walk(node, edge) {
      if (nodes[node].control !== 'signal') return 'go';
      const j = at(node), g = j.group.get(node + ',' + edge); if (j.axes.length < 2) return this.cars(node, edge) === 'stop' ? 'go' : 'stop';
      const a = j.axes[over(j, g)], t = into(j, a), clear = Math.min(a.green - 5, j.axes[g].wide / 1.15);
      return t < a.green - clear ? 'go' : t < a.green ? 'hurry' : 'stop';
    },
  };
}

/* ================= everything that can be bumped into ================= */
function crowd() {
  const all = [];
  return { all, index() {},
    add(kind) { const m = { kind, x: 1e6, y: 0, z: 1e6, yaw: 0, speed: 0, halfLength: .3, halfWidth: .3, height: 1.7, solid: true, hit: null, row: 0 }; all.push(m); return m; },
    remove(m) { const i = all.indexOf(m); if (i >= 0) all.splice(i, 1); m.row = -1; },
    near(x, z, r, out) { let n = 0; for (const m of all) if (Math.abs(m.x - x) <= r + m.halfLength && Math.abs(m.z - z) <= r + m.halfLength) out[n++] = m; return n; } };
}

/* ================= the city's life ================= */
globalThis.LIGHTS = (streets, clock) => signals(streets, clock);
globalThis.BRAIN = ({ streets, footing, seed, cars, people, models, clock = { time: 0 }, lights = signals(streets, clock), movers = crowd(), bikes = 0, reach: wide = 1, seen }) => {
  const P = globalThis.CABPHYS, feet = { y: 0 };
  const { graph, lanes, cross } = network(streets, footing), { nodes, edges } = graph;
  let chance = dice(seed), me = null, count = 0; const near = [], pick = list => list[Math.floor(chance() * list.length)];

  /* ---------- cars. Each knows its way for the next 90 m, and keeps to: its lane, the speed, the distance to whatever is in its way
     (intelligent driver model, Treiber 2000), lights, stop signs, and who comes first at a junction ---------- */
  const PUSH = 1.8, EASY = 2.4, GAP = 2.2, HEADWAY = 1.25, THINK = 6, runners = [], inside = new Map();      // inside: who is in a junction, and which way
  const total = models.reduce((s, m) => s + (m.often ?? 0), 0);
  function model() { let r = chance() * total; return Math.max(0, models.findIndex(m => (r -= m.often ?? 0) < 0)); }
  const CYCLIST = { kind: 'cyclist', length: 1.75, width: .55, height: 1.75, front: .62, rear: -.43 };
  class Runner {
    constructor(piece, s, m) {
      const own = m < 0 ? CYCLIST : models[m];
      Object.assign(this, { model: m, look: chance(), id: ++count, live: true, route: [piece], s, speed: 0, accel: 0, accelTo: 0, off: 0, offTo: 0, offSpeed: 0, front: own.front, rear: own.rear, bike: m < 0, crank: 0, foot: 0, haste: .82 + chance() * .22,
        changed: 5, parked: 0, waited: 0, rolled: 0, steer: 0, lean: 0, braking: false, harsh: false, signal: 0, holds: [], halted: 0, at: spot(), x: 0, y: 0, z: 0, yaw: 0, fx: 0, fz: 0, bx: 0, bz: 0, fy: 0, by: 0 });
      const { kind, length, width, height } = own; this.mover = Object.assign(movers.add(kind), { solid: true, engine: m >= 0, halfLength: length / 2, halfWidth: width / 2, height });
      this.settle(); this.keep();
    }
    /* stand straight in the lane */
    settle() { const { at } = this, long = this.front - this.rear; this.route[0].path.at(this.s, this.off, at); this.fx = at.x; this.fz = at.z; this.bx = at.x - Math.sin(at.yaw) * long; this.bz = at.z + Math.cos(at.yaw) * long; this.place(); this.feel(true); }
    /* the front wheels are on the path, the back ones roll after them */
    place() {
      const long = this.front - this.rear, d = Math.hypot(this.fx - this.bx, this.fz - this.bz) || 1; this.bx = this.fx + (this.bx - this.fx) * long / d; this.bz = this.fz + (this.bz - this.fz) * long / d;
      const yaw = heading(this.fx - this.bx, this.fz - this.bz); this.steer = clamp(wrap(this.at.yaw - yaw), -.6, .6); this.yaw = yaw; this.x = this.fx - Math.sin(yaw) * this.front; this.z = this.fz + Math.cos(yaw) * this.front;
    }
    feel(now) { const y = now ? (this.route[0].path.y?.(this.fx, this.fz) ?? 0) : this.y; footing(this.fx, this.fz, y + 1.5, feet); this.fy = feet.y; footing(this.bx, this.bz, y + 1.5, feet); this.by = feet.y; this.y = (this.fy * -this.rear + this.by * this.front) / (this.front - this.rear); }
    keep() { const { mover } = this; mover.x = this.x; mover.y = this.y; mover.z = this.z; mover.yaw = this.yaw; mover.speed = this.speed; }
    nose() { return this.s + this.mover.halfLength - this.front; }
    think(dt) {
      const { route } = this, v = this.speed, wide = this.mover.halfWidth + .22;
      let known = -this.s; for (const p of route) known += p.length;
      while (known < 90) { const last = route.at(-1), next = last.bend ? last.after : choose(lanes.onward(last)); if (!next) break; route.push(next); known += next.length; }
      let goal = route[0].speed * this.haste, push = PUSH, closed = 0;
      const heed = (gap, u) => { const want = GAP + Math.max(0, v * HEADWAY + v * (v - u) / (2 * Math.sqrt(PUSH * EASY))); push = Math.min(push, PUSH * (1 - (want / Math.max(gap, .1)) ** 2)); };
      /* corners, and lights and signs before them */
      let from = -this.nose();
      for (let i = 0; i < route.length && from < 70; from += route[i].length, i++) {
        const p = route[i]; if (!p.bend) continue;
        if (from > 0) goal = Math.min(goal, Math.sqrt(p.speed * p.speed + 2 * 1.6 * from)); else goal = Math.min(goal, p.speed);
        if (i === 0 || closed) continue;
        const line = from - (p.from.length - p.from.stop);
        /* it may go, but then a queue held it up far from the junction: give the turn back, or everybody waits for a car that does not come */
        const held = this.holds.find(h => h.way === p);
        if (held) { if (held.entry !== p.from || line < 6 + v * v / 3 + v) continue; this.leave(held); }
        closed = 1;
        if (line > 2 + v * v / 3 + v) continue;
        const through = [p]; for (let k = i; route[k + 2]?.bend && nodes[route[k + 2].node].knot === nodes[p.node].knot && route[k + 1].length < 9; k += 2) through.push(route[k + 2]);
        if (this.may(through, line)) this.enter(through);
        else heed(Math.max(line + 1.6, .1), 0);
      }
      if (from < 70 && !route.at(-1).bend) heed(Math.max(.1, from - 1), 0);                 // the street ends
      /* whatever is in the way, now or in a moment */
      const reach = clamp(v * v / 5 + v * 1.6 + 7, 10, 62), n = movers.near(this.x, this.z, reach + 8, near), ahead = [];
      for (let k = 0; k < n; k++) { const m = near[k]; if (m !== this.mover && m.solid && Math.abs(m.y - this.y) < 4) { const dx = m.x - this.x, dz = m.z - this.z; if (dx * Math.sin(this.yaw) - dz * Math.cos(this.yaw) > -2) ahead.push(m); } }
      this.offTo = this.bike || this.script ? this.offTo : 0;
      if (ahead.length) {
        const at = spot(), hl = this.mover.halfLength; let i = 0, s = this.nose(), hit = null, gap = 0;
        for (let d = 0; d < reach && !hit; d += 1.2) {
          let t = s + d, k = i, p = route[0]; k = 0; while (p && t > p.length) { t -= p.length; p = route[++k]; } if (!p) break;
          if (k !== i) { i = k; at.piece = 0; } p.path.at(t, k ? 0 : this.off, at);
          for (const m of ahead) {
            const soon = m.kind === 'person' ? clamp(d / Math.max(v, 2), .8, 1.5) : 0, sin = Math.sin(m.yaw), cos = Math.cos(m.yaw), way = Math.cos(at.yaw - m.yaw);
            const dx = at.x - m.x, dz = at.z - m.z, l = dx * sin - dz * cos, c = dx * cos + dz * sin, extra = wide * Math.sqrt(1 - Math.min(1, way * way));
            /* a cyclist at the edge of the lane: pass with some room */
            if (m.kind === 'cyclist' && !this.bike && !this.script && way > .8 && Math.abs(l) < m.halfLength + 14 && c < -.3 && c > -2.2) { this.offTo = Math.max(-1.1, Math.min(this.offTo, (k ? 0 : this.off) - c - m.halfWidth - wide - .3)); if (d < 12) goal = Math.min(goal, Math.max(3, m.speed + 3.5)); }
            if (Math.abs(c) < m.halfWidth + wide && (Math.abs(l) < m.halfLength + extra || soon && l > 0 && l < m.speed * soon + .5)) { hit = m; gap = d; const u = m.speed * way; heed(gap, m.kind === 'person' ? 0 : Math.max(0, u)); break; }
          }
        }
      }
      push = Math.min(push, PUSH * (1 - (v / Math.max(goal, .5)) ** 4));
      this.accelTo = clamp(push, -7.5, PUSH); this.harsh = this.accelTo < -4; this.braking = this.accelTo < -.7 || v < .15;
      const next = route.find(p => p.bend && p !== route[0]) ?? null, turning = route[0].bend ? route[0] : from < 0 ? null : next; this.signal = turning?.side ?? 0;
      this.waited = v < .2 ? this.waited + dt : 0;
    }
    /* what is claimed is the whole way through a junction, and it is given back when the car is out of it */
    enter(through) { const [{ node, from }] = through, { knot } = nodes[node]; for (const way of through) this.holds.push({ way, knot, entry: from }); if (!inside.has(knot)) inside.set(knot, new Set()); inside.get(knot).add(this); }
    leave({ knot, entry }) { this.holds = this.holds.filter(h => h.knot !== knot || h.entry !== entry); if (!this.holds.some(h => h.knot === knot)) inside.get(knot)?.delete(this); }
    /* may I drive into this junction, and through it? line: metres to where one stops */
    may(through, line) {
      const [way] = through, out = through.at(-1).after, meets = o => through.some(w => cross(w, o)), node = nodes[way.node], v = this.speed, light = lights.cars(way.node, way.from.edge.index), signal = node.control === 'signal';
      if (signal && light === 'stop' || signal && light === 'amber' && line > v * v / 6) return false;
      const tail = runners.find(r => r !== this && r.live && r.route[0] === out && r.s - r.front - r.mover.halfLength < 2 * this.mover.halfLength + 2 && r.speed < 1.5); this.full = !!tail; if (tail) return false;       // keep the junction free
      for (const r of inside.get(node.knot) ?? []) if (r !== this && r.holds.some(h => h.knot === node.knot && h.entry !== way.from && meets(h.way))) return false;
      if (node.control === 'stop') { if (!this.halted) { if (v < .4 && line < 3) this.halted = clock.time; return false; } if (clock.time - this.halted < .8) return false; }
      /* who else is coming, and goes first? */
      for (const r of runners) {
        if (r === this || !r.live || r.route[0].bend || nodes[r.route[0].to].knot !== node.knot || !r.route[1]?.bend || r.holds.some(h => h.way === r.route[1]) || !meets(r.route[1])) continue;
        const o = r.route[1], far = Math.max(0, o.from.length - r.nose()), soon = far / Math.max(r.speed, 1.5) < 3.2 + way.length / 6;
        /* take turns, where two lanes become one or two streams cross with the same green: whoever has stood at the line longest goes first */
        if (o.after === way.after && o.from.edge === way.from.edge || signal && way.side < 0 === o.side < 0) {
          if (r.waited > this.waited + 1 && !r.full && far - (o.from.length - o.from.stop) < 3 && (!signal || lights.cars(o.node, o.from.edge.index) === 'go')) return false;
          continue;
        }
        if (node.control === 'stop') { if (r.halted && (r.halted < this.halted || r.halted === this.halted && r.id < this.id)) return false; }
        else if (signal) { if (way.side < 0 && o.side >= 0 && soon && lights.cars(o.node, o.from.edge.index) !== 'stop' && this.waited < 25) return false; }
        else { const more = o.from.edge.rank - way.from.edge.rank; if (soon && this.waited < 12 && (more > 0 || !more && (way.side < 0 && o.side >= 0 || way.side >= 0 === o.side >= 0 && r.id < this.id && far < line))) return false; }
      }
      /* our own car has no route that the others know: leave it room when it comes from elsewhere */
      if (me && me.speed > 1 && this.waited < 12) {
        const dx = node.x - me.x, dz = node.z - me.z, far = Math.hypot(dx, dz), towards = (dx * Math.sin(me.yaw) - dz * Math.cos(me.yaw)) / (far || 1), yaw = way.from.path.at(way.from.length, 0, spot()).yaw;
        if (towards > .7 && far < 8 + me.speed * 3 && Math.abs(wrap(me.yaw - yaw)) > .5 && (!signal && node.control !== 'stop' || way.side < 0)) return false;
      }
      return true;
    }
    move(dt) {
      if (this.mover.hit) { P.runner(this, dt, () => this.feel()); return; }
      this.accel += (this.accelTo - this.accel) * (1 - Math.exp(-dt / .14)); this.speed = Math.max(0, this.speed + this.accel * dt); if (!this.speed && this.accelTo <= 0) this.accel = 0;
      if (this.parked) this.speed = 0;
      const most = Math.min(1.3, this.speed * .25) * dt, side = clamp(this.offTo - this.off, -most, most); this.off += side; this.changed += dt;
      const gone = this.speed * dt;
      if (this.bike) { this.lean = clamp(this.steer * this.speed * .1, -.25, .25); this.foot += (+(this.speed < .4) - this.foot) * Math.min(1, dt * 5); if (this.accelTo > -.4) this.crank += gone / .9; }
      if (!gone) return;
      this.s += gone; this.rolled += gone;
      while (this.s > this.route[0].length) {
        if (this.route.length < 2) { this.s = this.route[0].length; this.speed = 0; break; }
        this.s -= this.route[0].length; this.route.shift(); this.at.piece = 0;
        if (this.route[0].bend) this.off = this.offTo = this.script ? this.off : 0; else this.halted = 0;
      }
      const [first] = this.holds;
      if (first) { const own = this.holds.filter(h => h.knot === first.knot && h.entry === first.entry), { way } = own.at(-1), at = this.route.indexOf(way); if ((at < 0 || at >= 2 * own.length) && (this.route[0] !== way.after || this.s > this.front + this.mover.halfLength + .5)) this.leave(first); }
      this.route[0].path.at(this.s, this.off, this.at); this.fx = this.at.x; this.fz = this.at.z; this.place(); this.keep();
    }
  }
  function choose(ways) { if (!ways.length) return null; let sum = 0; const w = ways.map(o => { const k = o.side ? 1 : 3; sum += k * (1 + o.after.edge.rank); return k * (1 + o.after.edge.rank); }); let r = chance() * sum; return ways[Math.max(0, w.findIndex(k => (r -= k) < 0))]; }
  const free = (x, z, r) => { const n = movers.near(x, z, r, near); for (let i = 0; i < n; i++) if (near[i].kind !== 'person' && Math.hypot(near[i].x - x, near[i].z - z) < r + near[i].halfLength) return false; return true; };
  function put(piece, s, m) {
    const own = m < 0 ? CYCLIST : models[m], at = piece.path.at(s - own.front, 0, spot()); if (!free(at.x, at.z, own.length / 2 + 1)) return null;
    const r = new Runner(piece, s, m); runners.push(r); movers.index?.(); return r;
  }
  function remove(r) { r.live = false; for (const h of r.holds) inside.get(h.knot)?.delete(r); if (r.mover.hit) { const i = P.bodies.indexOf(r.mover.hit); if (i >= 0) P.bodies.splice(i, 1); r.mover.hit = null; } movers.remove(r.mover); const i = runners.indexOf(r); if (i >= 0) runners.splice(i, 1); }
  const behind = (x, z) => (x - me.x) * Math.sin(me.yaw) - (z - me.z) * Math.cos(me.yaw) < -10;
  const list = [];
  function somewhere(r) { const n = graph.within(me.x, me.z, r, list); return n ? edges[list[Math.floor(chance() * n)]] : null; }
  function fill(first) {
    for (const r of [...runners]) { if (r.script) continue; const d = Math.hypot(r.x - me.x, r.z - me.z); if (d > 190 * wide || r.waited > 45 && d > 60 && behind(r.x, r.z) || r.route.length < 2 && r.speed < .1 && d > 60) remove(r); }
    for (const bike of bikes ? [false, true] : [false]) for (let tries = first ? (bike ? bikes : cars) * 12 : 6; tries > 0 && runners.filter(r => !r.script && r.bike === bike).length < (bike ? bikes : cars); tries--) {
      const e = somewhere(165 * wide); if (!e || chance() * 12 > (1 + e.rank) * Math.min(1, e.length / 60) * 2.4) continue;
      const lane = pick(lanes.of(e.index, bike).filter(l => l.use === (bike ? 'bike' : 'car'))); if (!lane || lane.length < 14 || !lanes.onward(lane).length) continue;
      const m = bike ? -1 : model(), s = 7 + chance() * (lane.length - 12), at = lane.path.at(s, 0, spot()), d = Math.hypot(at.x - me.x, at.z - me.z);
      if (d > 175 * wide || d < (first ? 16 : behind(at.x, at.z) ? 60 : 125) || !first && seen?.(at.x, e.y ? e.y(at.x, at.z) : 0, at.z) || models[m]?.length > 8 && e.rank < 2 || !free(at.x, at.z, 7)) continue;
      const r = put(lane, s, m); if (r) r.speed = Math.min(.8 * lane.speed * r.haste, Math.sqrt(2 * Math.max(0, lane.stop - r.nose() - 1)));
    }
  }

  /* ---------- people. They walk along the pavements, round corners, and across streets when it is their turn ---------- */
  const walkers = [], WALK = { near: 105, far: 135 };
  const arms = n => nodes[n].arms ??= nodes[n].edges.map(i => { const e = edges[i], p = e.path.at(e.a === n ? Math.min(12, e.length) : Math.max(0, e.length - 12), 0, spot()); return { e, n, out: e.a === n, angle: Math.atan2(p.z - nodes[n].z, p.x - nodes[n].x) }; }).sort((a, b) => a.angle - b.angle);
  /* where people can walk along a street: metres from the kerb, from the ground itself; null = no pavement on that side. side: 1 right, -1 left */
  const paved = new Map();
  function pavement(e, side) {
    const key = side * (e.index + 1); if (paved.has(key)) return paved.get(key); if (!(e.walk > 0)) return null;
    let good = 0, sure = true, from = -1, to = 99; const half = side > 0 ? e.right : e.left, N = 6, a = e.trim[0] + 1, b = e.length - e.trim[1] - 1, p = spot();
    for (let i = 0; i < N; i++) {
      const s = a + (b - a) * i / (N - 1), y = e.path.at(s, 0, p) && e.y ? e.y(p.x, p.z) + 1.5 : 1e3; if (Math.hypot(p.x - me.x, p.z - me.z) > 230) sure = false;
      let first = null, last = null; for (let o = -1; o < e.walk + 1.5; o += .3) { e.path.at(s, side * (half + o), p); footing(p.x, p.z, y, feet); if (feet.kind === 'walk') { first ??= o; last = o; } else if (first !== null) break; }
      if (first !== null && last - first > .8) { good++; from = Math.max(from, first); to = Math.min(to, last); }
    }
    const got = good >= N - 1 && to - from > .5 ? { from: from + .25, wide: Math.max(.1, to - from - .5) } : null; if (sure) paved.set(key, got); return got;
  }
  const off = (e, side, lane) => { const w = pavement(e, side) ?? { from: .5, wide: 1.5 }; return side * ((side > 0 ? e.right : e.left) + w.from + w.wide * lane); };
  /* a place on the pavement: side 1 = right hand when leaving the node */
  function kerbside(arm, side, lane, along) { const { e, out } = arm, s = out ? side : -side; return e.path.at(out ? along : e.length - along, off(e, s, lane), spot()); }
  const corner = arm => Math.min(arm.e.length / 2, arm.out ? arm.e.trim[0] : arm.e.trim[1]);
  const blocked = (x, z) => { for (const m of movers.all) { if (m.kind === 'person') continue; const dx = x - m.x, dz = z - m.z; if (Math.abs(dx) + Math.abs(dz) > 9) continue; const s = Math.sin(m.yaw), k = Math.cos(m.yaw), l = dx * s - dz * k; if (Math.abs(dx * k + dz * s) < m.halfWidth + .35 && l > -m.halfLength - .3 && l < m.halfLength + .3 + m.speed * .5) return true; } return false; };
  class Walker {
    constructor(e, s, side, dir) {
      Object.assign(this, { id: ++count, here: true, shown: 1, look: chance(), kind: chance(), lane: .15 + chance() * .7, pace: 0, walk: 1.1 + chance() * .5, walked: chance() * 9, gait: 0, away: 0, seat: 0, side, dir, todo: [], waits: 0, fall: null, x: 0, y: 0, z: 0, yaw: 0 });
      this.mover = movers.add('person'); const p = this.start = e.path.at(s, off(e, side, this.lane), spot()); this.x = p.x; this.z = p.z; this.yaw = wrap(p.yaw + (dir > 0 ? 0 : Math.PI));
      this.along(e, s, side, dir); this.stand(e.y ? e.y(p.x, p.z) + 1.5 : 1e3); this.keep();
    }
    /* points to walk to, until the end of this street */
    along(e, from, side, dir) {
      const end = dir > 0 ? e.length - corner({ e, out: false }) - .5 : corner({ e, out: true }) + .5;
      for (let s = from + dir * 6; (end - s) * dir > 0; s += dir * 6) { const p = e.path.at(s, off(e, side, this.lane), spot()); this.todo.push({ x: p.x, z: p.z }); }
      this.end = { n: dir > 0 ? e.b : e.a, e };
    }
    onward() {
      const { n, e } = this.end, ring = arms(n), i = ring.findIndex(a => a.e === e), arriving = ring[i], right = (this.side > 0) === arriving.out, turn = right ? 1 : -1;
      /* nobody walks across a big street where cars have neither lights nor a stop sign */
      const safe = a => nodes[n].control || a.e.rank < 3, reach = new Set();
      for (let k = 1; k < ring.length; k++) { const a = ring[(i + turn * k + ring.length * 2) % ring.length]; if (pavement(a.e, a.out ? -turn : turn)) reach.add(a); if (!safe(a)) break; }
      const others = [...reach]; if (!others.length) { this.dir *= -1; this.along(e, this.dir > 0 ? 0 : e.length, this.side, this.dir); return; }
      const goal = pick(others);
      for (let k = 1; k <= ring.length; k++) {                                              // round the junction, corner by corner
        const arm = ring[(i + turn * k + ring.length * 2) % ring.length], d = corner(arm) + 1.4, a = kerbside(arm, -turn, this.lane, d), b = kerbside(arm, turn, this.lane, d);
        this.todo.push({ x: a.x, z: a.z });
        if (arm === goal) { this.side = arm.out ? -turn : turn; this.dir = arm.out ? 1 : -1; this.along(arm.e, arm.out ? d : arm.e.length - d, this.side, this.dir); return; }
        this.todo.push({ x: b.x, z: b.z, gate: arm });                                     // across this street
      }
    }
    open({ n, e }, to) {
      if (nodes[n].control === 'signal') return lights.walk(n, e.index) === 'go';
      const x = (this.x + to.x) / 2, z = (this.z + to.z) / 2; for (const m of movers.all) if (m.kind !== 'person' && m.speed > 1) { const dx = x - m.x, dz = z - m.z, d = Math.hypot(dx, dz); if (d < 7 + m.speed * 3.5 && (dx * Math.sin(m.yaw) - dz * Math.cos(m.yaw)) > .8 * d) return false; }
      return true;
    }
    step(dt) {
      if (!this.todo.length) this.onward();
      const to = this.todo[0]; if (!to) return;
      const dx = to.x - this.x, dz = to.z - this.z, d = Math.hypot(dx, dz); if (d < .25) { this.todo.shift(); return; }
      let go = this.walk; if (to.gate) { if (!this.open(to.gate, to)) go = 0; else { to.gate = null; } }
      const yaw = heading(dx, dz); this.yaw = wrap(this.yaw + clamp(wrap(yaw - this.yaw), -4 * dt, 4 * dt));
      if (go && blocked(this.x + Math.sin(yaw) * .9, this.z - Math.cos(yaw) * .9)) go = 0;          // a car is there: let it pass
      this.pace += clamp(go - this.pace, -3 * dt, 3 * dt); const gone = Math.min(d, this.pace * dt); this.x += dx / d * gone; this.z += dz / d * gone; this.walked += gone; this.gait = clamp(this.pace / .8, 0, 1);
    }
    stand(y = this.y + .7) { footing(this.x, this.z, y, feet); this.y = feet.y; }
    keep() { Object.assign(this.mover, { x: this.x, y: this.y, z: this.z, yaw: this.yaw, speed: this.pace }); }
  }
  function somebody(first) {
    const e = somewhere(WALK.near); if (!e || !(e.walk > 0) || e.length < 8 || chance() * 70 > e.length) return null;
    const s = e.trim[0] + 1 + chance() * Math.max(0, e.length - e.trim[0] - e.trim[1] - 2), side = chance() < .5 ? -1 : 1, p = e.path.at(s, side > 0 ? e.right : -e.left, spot()), d = Math.hypot(p.x - me.x, p.z - me.z);
    if (!pavement(e, side)) return null;
    if (d < (first ? 9 : behind(p.x, p.z) ? 35 : 80) || d > WALK.far - 10) return null;
    const w = new Walker(e, s, side, chance() < .5 ? -1 : 1); walkers.push(w); return w;
  }
  function gather(first) {
    for (const w of [...walkers]) if (!w.script && !w.mover.hit && Math.hypot(w.x - me.x, w.z - me.z) > WALK.far) { movers.remove(w.mover); walkers.splice(walkers.indexOf(w), 1); }
    for (let tries = first ? people * 15 : 4; tries > 0 && walkers.length < people; tries--) somebody(first);
  }

  let tick = 0;
  const brain = {
    clock, movers, walkers, lights, graph, lanes,
    /* the nearest place in a lane, driving more or less the way we look */
    road(x, z, yaw) {
      let best = null, least = 1e9; const n = graph.within(x, z, 60, list), at = spot();
      for (let i = 0; i < n; i++) for (const l of lanes.of(list[i])) if (l.use === 'car') for (let s = Math.min(3, l.length / 2); s < l.length; s += 4) { l.path.at(s, 0, at); const far = Math.hypot(at.x - x, at.z - z) + 4 * Math.abs(wrap(at.yaw - yaw)); if (far < least) { least = far; best = { x: at.x, z: at.z, yaw: at.yaw }; } }
      return best;
    },
    traffic: { graph, lanes, signals: lights, models, put, remove, runners: () => runners, ground() {} },
    /* our own car: who the others look out for */
    ego: Object.assign(movers.all.find(m => m.kind === 'rider') ?? movers.add('rider'), { solid: true }),
    follow(car) { Object.assign(this.ego, { x: car.at.x, y: car.at.y, z: car.at.z, yaw: car.yaw, speed: car.speed, halfLength: P.me.hl, halfWidth: P.me.hw, height: P.me.tall }); me = this.ego; },
    somebody() { for (let i = 0; i < 400; i++) { const w = somebody(true); if (w) return w; } return null; },
    /* begin at our car, always the same way */
    start(car) {
      for (const r of [...runners]) remove(r); for (const w of walkers) movers.remove(w.mover); walkers.length = 0; inside.clear(); chance = dice(seed); count = tick = 0; clock.time = 1000 + chance() * 90;
      this.follow(car); fill(true); gather(true);
    },
    step(dt) {
      if (!dt) return; clock.time += dt; const think = tick++ % THINK === 0; if (think && tick % 60 < THINK) { fill(); gather(); }
      if (think) for (const r of runners) { if (!r.mover.hit) r.think(dt * THINK); if (r.script) globalThis.CABBENCH?.think(r, dt * THINK); }
      for (const r of [...runners]) r.move(dt);
      if (think) for (const r of runners) { r.feel(); r.mover.y = r.y; }
      for (const w of walkers) { w.away = Math.hypot(w.x - me.x, w.z - me.z); if (!w.script && !w.mover.hit) { w.step(dt); if (think) w.stand(); w.keep(); } }
      if (people) P.people(walkers);
    },
  };
  return brain;
};
})();
