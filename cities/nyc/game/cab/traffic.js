/* New York's streets for shared/brain.js, and the game's own drawing of what drives there. Used when playing and in the test bench alike.
   The game asks CABTRAFFIC(...) for its traffic; from then on its lamps, and the people who wait for them, follow shared/brain.js too. */
(() => {
'use strict';
const RANK = [5, 5, 5, 4, 3, 1.5], SPEED = [17, 14, 11, 10.5, 9, 8], HARD = { TRAVEL: 4, BUS: 5 };      // by class of street: motorway ... residential
/* How many of a hundred are of each kind. Within a kind, the game's own models are shared out as the game does */
const OFTEN = { car: 58, taxi: 20, van: 8, truck: 5, bus: 2, emergency: 1 };
const SHARED = { electric: 4, hybrid: 5, cuv: 4, classic: 1 };          // from the shared garage; everything else in it can be asked for by a scene
const turn = a => a - 2 * Math.PI * Math.round(a / (2 * Math.PI));

/* the game's streets, as brain.js wants them. lanes = the game's own lanes: they know where a street ends and the junction begins */
function streets(graph, lanes) {
  const once = (o, key, make) => Object.defineProperty(o, key, { configurable: true, get() { const v = make(); Object.defineProperty(o, key, { value: v, writable: true }); return v; } });
  const spot = () => ({ x: 0, y: 0, z: 0, yaw: 0, piece: 0 });
  const edges = graph.edges.map(e => {
    const p = e.points, pts = []; for (let i = 0; i < p.length; i += 3) pts.push(p[i], p[i + 2]);
    /* the place along the street next to x, z, and the height there */
    const beside = (x, z) => { let best = 1e9, s = 0, y = 0, gone = 0; for (let i = 0; i + 5 < p.length; i += 3) { const dx = p[i + 3] - p[i], dz = p[i + 5] - p[i + 2], d = Math.hypot(dx, dz) || 1e-6, t = Math.max(0, Math.min(1, ((x - p[i]) * dx + (z - p[i + 2]) * dz) / (d * d))), far = Math.hypot(p[i] + dx * t - x, p[i + 2] + dz * t - z); if (far < best) { best = far; s = gone + t * d; y = p[i + 1] + (p[i + 4] - p[i + 1]) * t; } gone += d; } return { s, y, length: gone }; };
    const walks = e.strips.filter(k => k.kind === 0), right = walks.find(k => k.at > 0), left = walks.find(k => k.at < 0);
    const out = { a: e.from, b: e.to, name: e.name, bridge: e.bridge, pts, left: left ? -left.at - left.width / 2 : e.width / 2, right: right ? right.at - right.width / 2 : e.width / 2, walk: e.bridge || e.tunnel ? 0 : Math.min(e.walkLeft, e.walkRight),
      speed: SPEED[e.cls] ?? 5, rank: RANK[e.cls] ?? 0, y: (x, z) => beside(x, z).y };
    once(out, 'strips', () => { const own = lanes.of(e.index); return e.strips.filter(k => k.kind === HARD.TRAVEL || k.kind === HARD.BUS ? own.some(l => l.dir === k.dir) : !e.tunnel && e.bikes || k.kind !== 2); });
    once(out, 'trim', () => {
      const got = [null, null], full = beside(pts[0], pts[1]).length;
      for (const l of lanes.of(e.index)) { const a = l.path.at(0, 0, spot()), b = beside(a.x, a.z).s, c = l.path.at(l.length, 0, spot()), d = full - beside(c.x, c.z).s; if (l.dir > 0) { got[0] ??= b; got[1] ??= d; } else { got[1] ??= full - b; got[0] ??= full - d; } }
      return got.map(t => Math.max(.1, Math.min(t ?? 4, full * .45)));
    });
    once(out, 'line', () => { const l = lanes.of(e.index)[0]; return l ? Math.max(.6, l.length - l.stop) : 4; });
    return out;
  });
  return { edges, nodes: graph.nodes.map(n => ({ x: n.x, z: n.z, control: n.signal ? 'signal' : null, edges: [...n.edges] })) };
}

/* A third of the people on the pavement look like the shared figures. They live like the others: only the drawing differs.
   Whoever carries something that the game draws in their hands keeps the game's own look, and so do those with a part to play */
const SHARE = .34, CARRIES = 2 | 32 | 64 | 128;                         // a cup, a dog, a case, an umbrella
const DOING = ['idle', 'sit', 'idle2', 'talk', 'text', 'call', 'idle', 'look', 'idle', 'talk', 'talk', 'jog', 'talk', 'photo', 'idle', 'talk', 'look', 'look', 'idle2', 'listen'];
function walkers(ctx) {
  let guests = null; const mix = (a, b, k) => a + (b - a) * k, at = { x: 0, y: 0, z: 0 };
  const load = () => GUESTS.open({ ...CABX.kit(ctx.scene), ...CABPEOPLE() }).then(g => { guests = g; }).catch(e => console.error('the shared people did not load', e));
  return { ready: null, begin() { this.ready ??= load(); guests?.begin(); },
    draw(r, crowd) {                                                    // true: drawn here
      const look = (r.seed * .6180339887 % 1 + 1) % 1; if (!guests || r.with & CARRIES || r.part || r.lent || GUESTS.digit(look, 0) > SHARE || crowd.bodies[r.body]?.best) return false;
      const k = crowd.blend(r), who = r.guest?.look === look ? r.guest : r.guest = { look, figure: GUESTS.pick(look, crowd.bodies[r.body]?.female) }, gait = mix(r.pgait, r.gait, k), eye = ctx.camera.position;
      at.x = mix(r.px, r.x, k); at.y = mix(r.py, r.y, k) + (r.seat ? r.seat - .45 : 0); at.z = mix(r.pz, r.z, k);
      const clip = gait > .3 ? r.pace > 1.95 ? 'jog' : r.pace > 1.5 ? 'brisk' : r.with & 1 && r.doing === 4 ? 'wtext' : r.pace < 1.05 ? 'stroll' : 'walk' : r.seat ? r.doing === 4 ? 'sittext' : look < .5 ? 'sit' : 'sit2' : DOING[r.doing] ?? 'idle', c = guests.clip(who.figure, clip), scale = r.mover.height / (crowd.bodies[r.body]?.female ? 1.74 : 1.81);
      guests.add(who, { at, yaw: r.pyaw + turn(r.yaw - r.pyaw) * k, clip, phase: c.dist ? mix(r.pwalked, r.walked, k) / (c.dist * scale) : ctx.clock.now / c.time + look * 9, scale, pitch: r.fall?.pitch, lean: r.fall?.lean, away: Math.hypot(at.x - eye.x, at.z - eye.z) });
      return true;
    } };
}

globalThis.CABTRAFFIC = ({ game: ctx, lanes, models: own, cars: shown, bikes: riders }) => {
  const P = globalThis.CABPHYS, B = globalThis.CABBENCH, { world, movers, rider, quality } = ctx, clock = { time: 0 }, map = streets(world.graph, lanes), lights = LIGHTS(map, clock);
  /* the lamps, and who else asks for them */
  Object.assign(world.signals, { cars: lights.cars, hold() {}, walk: (n, e) => ({ go: 'go', hurry: 'amber', stop: 'stop' })[lights.walk(n, e)],
    left(n, e) { const t = lights.across(n, e); if (!t) return Infinity; const now = ((clock.time - t.start) % t.cycle + t.cycle) % t.cycle; return Math.max(0, t.green - now); } });

  const whole = {}; for (const m of own) whole[m.kind] = (whole[m.kind] ?? 0) + m.share;
  const models = own.map(m => ({ name: m.name, kind: m.kind, length: m.length, width: m.width, height: m.height, front: m.front, rear: m.rear, often: (OFTEN[m.kind] ?? 0) * m.share / whole[m.kind] }));
  for (const m of GARAGE.traffic(SHARED)) if (!models.some(o => o.name === m.name)) models.push(m);
  /* near us the ground itself, further away the hills; a bridge keeps its height */
  const footing = (x, z, y, out) => { const dx = x - rider.at.x, dz = z - rider.at.z; if (dx * dx + dz * dz < 16900) { const got = world.footing(x, z, y, out); if (out !== got) Object.assign(out, got); return out; } const g = world.groundY(x, z) + .05; out.y = y < 900 && y - 1.5 - g > 3 ? y - 1.5 : g; return out; };
  /* a car must not appear before our eyes */
  const from = { x: 0, y: 0, z: 0 }, to = { x: 0, y: 0, z: 0 };
  const seen = B ? null : (x, y, z) => { const c = ctx.camera, i = c.position, a = c.matrixWorld.elements; if (-(x - i.x) * a[8] - (z - i.z) * a[10] < 0) return false; from.x = i.x; from.y = i.y; from.z = i.z; to.x = x; to.y = y + 1.2; to.z = z; return world.sees(from, to) >= .995; };
  const brain = BRAIN({ streets: map, footing, seed: B?.seed ?? Date.now() % 1e6 | 0, cars: B ? B.cars : Math.round(quality.cars * .8), bikes: B ? Math.round(B.cars * .15) : Math.round(quality.cars * .12), people: 0, models, clock, lights, movers, reach: 1.5, seen });
  if (globalThis.CABPLAY) globalThis.CABPLAY.brain = brain;
  if (B) { B.traffic = brain.traffic; B.stock = wanted => Promise.all([CABX.stock(models, wanted), CABX.walkers.ready]); }
  CABX.walkers = walkers(ctx);

  /* what the game draws: 160 cars and 40 bikes, each a place that belongs to one runner for as long as it is there */
  const seats = new Map(), free = [shown, riders].map(list => list.map((_, i) => i).reverse()), KEYS = ['x', 'y', 'z', 'pitch', 'roll', 'lean', 'steer', 'rolled', 'crank', 'foot'];
  const now = r => ({ x: r.x, y: r.y, z: r.z, yaw: r.yaw, pitch: Math.atan((r.fy - r.by) / (r.front - r.rear)), roll: 0, lean: r.lean, steer: r.steer, rolled: r.rolled, crank: r.crank ?? 0, foot: r.foot ?? 0 });
  let row = null, begun = false;
  function seat() {
    const here = new Set(brain.traffic.runners());
    for (const [r, s] of seats) if (!here.has(r)) { seats.delete(r); if (s.list) { s.list[s.i].mover = null; free[+r.bike].push(s.i); } }
    for (const r of here) {
      let s = seats.get(r);
      if (!s) {
        const native = r.bike || r.model < own.length, i = native ? free[+r.bike].pop() : -1; if (native && i === undefined) continue;
        seats.set(r, s = { i, list: native ? r.bike ? riders : shown : null, was: now(r), is: null });
        if (native) { const o = s.list[i]; o.turn++; o.model = r.model; o.seed = r.look; o.siren = false; o.sort = r.look < .45 ? 'courier' : r.look < .72 ? 'shared' : 'own'; }
      } else s.was = s.is;
      s.is = now(r);
    }
  }
  function begin(x, z, yaw) { const car = P.car; brain.start(car && begun ? car : { at: { x, y: world.groundY(x, z), z }, yaw, speed: 0 }); begun = true; movers.index?.(); seat(); }
  if (B) B.life = { again(first) { brain.start(P.car, first); movers.index?.(); seat(); } };
  const pose = { at: { x: 0, y: 0, z: 0 }, turn: { x: 0, y: 0, z: 0, w: 1 } };
  return {
    runners: brain.traffic.runners(), ground() {}, callSiren() {}, restart: begin,
    /* the game puts us somewhere: near by, the traffic stays */
    land(x, z, yaw) { const me = brain.ego; if (!begun || Math.hypot(x - me.x, z - me.z) > 90) begin(x, z, yaw); },
    stats: () => ({ cars: brain.traffic.runners().filter(r => !r.bike).length, cyclists: brain.traffic.runners().filter(r => r.bike).length }),
    step(dt) { if (!begun || !P.car) return; brain.follow(P.car); brain.step(dt); seat(); },
    frame() {
      const k = ctx.clock.blend; row ??= CABX.row?.() ?? null; row?.begin();
      for (const [r, { list, i, was, is }] of seats) {
        const o = list ? list[i] : pose.now ??= {}, yaw = was.yaw + turn(is.yaw - was.yaw) * k; for (const key of KEYS) o[key] = was[key] + (is[key] - was[key]) * k; o.yaw = yaw;
        if (list) { o.mover = r.mover; o.braking = r.braking; o.signal = r.signal; o.speed = r.speed; continue; }
        if (!row) continue; const y = -yaw / 2, p = o.pitch / 2; pose.at.x = o.x; pose.at.y = o.y; pose.at.z = o.z;      // turned about y, then tipped about x
        pose.turn.x = Math.cos(y) * Math.sin(p); pose.turn.y = Math.sin(y) * Math.cos(p); pose.turn.z = -Math.sin(y) * Math.sin(p); pose.turn.w = Math.cos(y) * Math.cos(p);
        const c = ctx.camera.position; row.add(models[r.model].name, { ...pose, steer: o.steer, rolled: o.rolled, brake: +r.braking, night: ctx.sky.night ?? 0, paint: GARAGE.tint(r.look) }, Math.hypot(o.x - c.x, o.y - c.y, o.z - c.z));
      }
    },
  };
};
})();
