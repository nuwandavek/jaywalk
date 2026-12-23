/* All the physics of the driving game: numbers and equations. each city connects it to the game.

   Units: metres, seconds, kilograms, newtons, radians.
   Axes:  x and z on the ground, y up. yaw 0 looks along -z; yaw grows when turning right.
          forward f = (sin yaw, -cos yaw)     right r = (cos yaw, sin yaw)
   A moving thing ("body") has a place x, z, yaw; a velocity vx, vz; a turning speed w; mass m; turning inertia I.
          velocity of a point d away from the centre = (vx - w dz, vz + w dx)
          turning force of F applied there           = dx Fz - dz Fx

   1 numbers   2 tyres   3 driving   4 crashes   5 everything else that moves   6 parked cars */
(() => {
const G = 9.81;

/* ================= 1 numbers ================= */
/* Set so that the cars do what real ones did on the test track: tests/physics.py has the measurements and compares.
   mass kg; grip = tyre friction coefficient on dry asphalt; cg = height of the centre of gravity;
   shove = strongest push m/s2; power = engine power per kg (W/kg); top = m/s; turn = tightest radius m */
const CARS = {
  gt:        { mass: 1450,  grip: 1.17, cg: .45, shove: 6.2, power: 90, top: 33.5, turn: 5.8 },
  cab:       { mass: 1700,  grip: .85,  cg: .56, shove: 4.2, power: 55, top: 29,   turn: 5.6 },
  sedan:     { mass: 1545,  grip: .95,  cg: .55, shove: 4.4, power: 65, top: 29,   turn: 5.6 },
  suv:       { mass: 2050,  grip: .92,  cg: .68, shove: 4.2, power: 62, top: 29,   turn: 5.6 },
  coupe:     { mass: 1450,  grip: 1.04, cg: .5,  shove: 5,   power: 80, top: 30,   turn: 5.6 },
  pickup:    { mass: 2250,  grip: .9,   cg: .7,  shove: 4.2, power: 62, top: 29,   turn: 6.6 },
  ambulance: { mass: 5000,  grip: .76,  cg: 1,   shove: 2.8, power: 34, top: 22.3, turn: 7.5 },
  fire:      { mass: 17000, grip: .7,   cg: 1.2, shove: 2.2, power: 34, top: 22.3, turn: 8.5 },
  bus:       { mass: 13000, grip: .68,  cg: 1.1, shove: 1.7, power: 34, top: 20,   turn: 11 },
};
/* other vehicles: kg per cubic metre of their outer box (a 4.8 m sedan comes to 1500 kg) */
const DENSITY = { car: 122, parked: 122, taxi: 122, van: 130, truck: 170, bus: 144, emergency: 125 };
const PERSON = 75, CYCLIST = 90;

/* what each surface does to tyres: share of the grip left, and extra rolling drag in m/s2 */
const SURFACE = {
  asphalt: [1, 0], asphaltOld: [.98, .02], asphaltPatch: [.97, .03], concrete: [.96, .03], flags: [.96, .03], bluestone: [.96, .03], granite: [.96, .03],
  hex: [.93, .04], brick: [.9, .08], timber: [.9, .06], rock: [.85, .3], steelDeck: [.82, .05], setts: [.8, .3], dirt: [.7, .5], leaves: [.65, .35],
  gravel: [.6, .9], grass: [.6, 1], mulch: [.6, 1.1], sand: [.5, 2],
};
const surface = name => SURFACE[name.slice(name.indexOf('.') + 1)] ?? SURFACE.asphalt;

const ROLLING = .013;           // rolling resistance: share of the weight
const ENGINE_BRAKE = .85;       // m/s2 when you let go of the gas
const AIR = 1.2;                // kg/m3
const PEAK = 1.5, STIFF = 10;   // tyre curve: grip x sin(PEAK atan(STIFF x slip angle)); strongest at about 10 degrees
const SLOWEST = 3;              // m/s below which slip angles are measured as if at this speed (keeps a parked car still)
const ABS = .97;                // brakes use at most this share of the grip, so the wheels keep rolling and steering
const BRAKES = 14;              // m/s2 the brakes could do if the tyres held
const across = cg => 1 - .2 * cg;       // in a corner the weight moves to the outer wheels, which grip a little less per kg: more so in tall cars
const LOCKED = .8;              // a wheel that slides has this share of its grip
const REAR_GRIP = 1.08;         // a little more at the back, as real cars are set up: pushes wide instead of spinning
const MOST_STEER = .62;         // front wheel angle at full lock
const SLOWLY = 7;               // m/s while the street ahead is still loading
const BACKWARDS = 4.5;          // m/s in reverse

const BOUNCE = .3, BOUNCE_FADES = 7;       // crashes: speed given back = .3 at a touch, less the harder (bent metal)
const SCRAPE = .35;             // friction between two vehicles, or a vehicle and a wall
const SLIDE = { person: .65, bike: .5 };   // friction of someone sliding along the ground
const WAKE = .3;                // m/s: softer touches than this do not move a parked or waiting car

const clamp = (x, a, b) => x < a ? a : x > b ? b : x;
const wrap = a => a - 2 * Math.PI * Math.round(a / (2 * Math.PI));
const toward = (now, goal, step) => now + clamp(goal - now, -step, step);
const ease = (time, dt) => 1 - Math.exp(-dt / time);
/* a solid box turning about its middle; cars carry their weight a little nearer the middle than a box */
const inertia = (m, length, width) => .8 * m * (length * length + width * width) / 12;

/* ================= 2 tyres =================
   Two-axle ("bicycle") model with real sideways slip. For each axle:
     load      N  = share of the weight, shifted by speeding up or braking: m g b/L -+ m a h/L
     slip      s  = angle between where the wheel points and where it goes
     sideways  Fy = -mu N sin(PEAK atan(STIFF s))       grows with slip, then lets go
     circle    Fx2 + (Fy / across)2 <= (mu N)2          braking and turning share the same grip
   b = body (needs front, rear = axle distances, cg, grip); c = { steer, drive N, brake N, hand } */
function tyres(b, c, share, dt) {
  const sin = Math.sin(b.yaw), cos = Math.cos(b.yaw), L = b.front + b.rear;
  const u = b.vx * sin - b.vz * cos, v = b.vx * cos + b.vz * sin;      // forward and sideways speed
  const shift = b.m * (b.push ?? 0) * b.cg / L, weight = b.m * G;
  const nose = clamp(weight * b.rear / L - shift, .1 * weight, .9 * weight);
  let along = 0, across = 0, turn = 0;
  for (let axle = 0; axle < 2; axle++) {
    const at = axle ? -b.rear : b.front, load = axle ? weight - nose : nose;
    const most = b.grip * share * load * (axle ? REAR_GRIP : 1), angle = axle ? 0 : c.steer;
    const sa = Math.sin(angle), ca = Math.cos(angle), side = v + b.w * at;
    const roll = u * ca + side * sa, slide = side * ca - u * sa;       // in the direction of the wheel, and across it
    const feels = 1 / (1 / b.m + at * at / b.I);                       // mass this axle has to move sideways
    let fx, fy;
    if (axle && c.hand) {                                              // handbrake: back wheels locked, friction against the slide
      const s = Math.hypot(roll, slide), f = Math.min(most * LOCKED, feels * s / dt * .5);
      fx = s ? -f * roll / s : 0; fy = s ? -f * slide / s : 0;
    } else {
      const part = load / weight, stop = Math.min(c.brake * part, most * ABS, Math.abs(roll) * b.m * part / dt);
      fx = clamp(c.drive * part, -most * ABS, most * ABS) - Math.sign(roll) * stop;
      fy = -(b.across ?? .86) * Math.sqrt(Math.max(0, most * most - fx * fx)) * Math.sin(PEAK * Math.atan(STIFF * Math.atan(slide / Math.max(Math.abs(roll), SLOWEST))));
    }
    along += fx * ca - fy * sa; const f = fx * sa + fy * ca; across += f; turn += at * f;
  }
  return { along, across, turn, u, v };
}
/* everything that slows a rolling car: tyres, soft ground, engine, air. Never more than it takes to stop */
function resistance(b, u, extra, coasting, dt) {
  const s = Math.abs(u), a = ROLLING * G + extra + (coasting ? ENGINE_BRAKE : 0) + .5 * AIR * b.drag * s * s / b.m;
  return -Math.sign(u) * b.m * Math.min(a, s / dt);
}
/* F = m a, turning force = I x turning acceleration; then move */
function apply(b, along, across, turn, dt) {
  const sin = Math.sin(b.yaw), cos = Math.cos(b.yaw);
  b.vx += (along * sin + across * cos) / b.m * dt; b.vz += (across * sin - along * cos) / b.m * dt; b.w += turn / b.I * dt;
  b.push = (b.push ?? 0) + (along / b.m - (b.push ?? 0)) * ease(.1, dt);
}
function move(b, dt) { b.x += b.vx * dt; b.z += b.vz * dt; b.yaw = wrap(b.yaw + b.w * dt); }

/* ================= 3 driving ================= */
/* our own car as a body; the game keeps it as `car` with at, yaw and speed */
const me = { x: 0, z: 0, yaw: 0, vx: 0, vz: 0, w: 0, u: 0, v: 0, own: true };
function fit(name, size) {                                             // size = [length, width, height, front axle, rear axle]
  const [length, width, height, front, rear] = size, k = CARS[name], big = length > 6;
  Object.assign(me, { front, rear, m: k.mass, I: inertia(k.mass, length, width), grip: k.grip, cg: k.cg, across: across(k.cg), hl: length / 2, hw: width / 2, tall: height,
    drag: (big ? .7 : .32) * .85 * width * height, spec: k });
  me.im = 1 / me.m; me.iI = 1 / me.I;
}
/* front wheel angle for a wanted turn: tan(angle) = wheelbase / radius, and no tighter than the grip allows: v2 / radius <= mu g */
function steering(want, u, share) {
  const s = Math.abs(u), most = 1.02 * me.grip * me.across * share * G;
  const bend = Math.min(1 / me.spec.turn, most / Math.max(s * s, .01));
  return want * (Math.atan((me.front + me.rear) * bend) + .035 * clamp((s - 6) / 8, 0, 1));
}
const pedals = { steer: 0, drive: 0, brake: 0, hand: false };
/* one step of our car. car = the game's vehicle, t = keys { go, brake, stand (handbrake), steer } */
function drive(car, dt, t) {
  if (P.pilot) t = P.pilot;                                             // a program drives (bench.js): wheel = -1..1 of full lock, no driving aids
  const program = t.wheel !== undefined, { at, moves } = car, before = car.speed;
  if (!program && globalThis.CABX?.late?.(dt) && Math.abs(car.speed) > SLOWLY) t = { ...t, go: 0, brake: Math.max(t.brake, .5) };
  moves.before(dt, t);
  if (car.speed !== me.u) { me.u = car.speed; me.v = me.w = 0; }         // the game put us somewhere else
  me.x = at.x; me.z = at.z; me.yaw = car.yaw;
  let sin = Math.sin(me.yaw), cos = Math.cos(me.yaw);
  me.vx = me.u * sin + me.v * cos; me.vz = me.v * sin - me.u * cos;
  const [share, soft] = surface(car.rear.under.surface), ground = !car.away && (car.rear.clear < .04 || car.front.clear < .04);
  const k = me.spec, s = Math.abs(me.u), hand = !!t.stand, brake = hand ? 0 : t.brake;

  let side = 0;                                                        // sideways push of the tyres, m/s2
  // pedals move quickly but not instantly
  car.effort += ((t.brake > .05 ? 0 : t.go) - car.effort) * ease(.12, dt);
  if (car.effort < .003) car.effort = 0;
  car.standstill = brake > .3 && (s < .12 || me.u < 0) ? car.standstill + dt : 0;
  const back = program ? t.go : brake, reverse = program ? t.reverse && me.u < .5 && !hand : car.standstill > .2;
  car.braking += ((reverse && !program ? 0 : t.brake) - car.braking) * ease(.08, dt);
  const gas = car.effort > .01 && !(program && reverse);

  // steering wheel, then a driver's reflex: when the car slides, turn the wheels toward where it is going
  const over = t.steer * car.steer < 0 || Math.abs(t.steer) < Math.abs(car.steer) ? 5 : 2.6;
  car.steer = toward(car.steer, t.steer, over * dt);
  const slip = me.u > 3 ? Math.atan2(me.v, me.u) : 0, sliding = Math.sign(slip) * Math.max(0, Math.abs(slip) - .1);
  if (program) { pedals.steer = toward(pedals.steer, t.wheel * MOST_STEER, 1.3 * dt); car.steer = pedals.steer / MOST_STEER; }
  else pedals.steer = clamp(steering(car.steer, me.u, share) + .8 * sliding, -MOST_STEER, MOST_STEER);

  if (ground) {
    // engine: constant push at low speed, constant power above: a = min(shove, power / speed); eased off at top speed
    const slope = -G * Math.sin(clamp(car.slope, -.3, .3)), roll = resistance(me, me.u, soft, !gas && !reverse && t.brake < .05, dt);
    let a = 0;
    if (reverse) a = program && back < .02 ? 0 : clamp((-BACKWARDS * back - me.u) * 3, -2.2, 2.2);
    else if (gas) a = car.effort * Math.max(0, Math.min(k.shove, k.power / Math.max(s, 1), (k.top - me.u) / .6 - roll / me.m - slope));
    pedals.drive = a * me.m;
    // brakes; on their own when changing from reverse to forward, and to hold the car once it has stopped
    const hold = !gas && !reverse && s < .4 ? 3 : 0;
    pedals.brake = me.m * Math.max(hand ? 0 : car.braking * BRAKES, gas && me.u < -.3 ? 6 : 0, hold);
    pedals.hand = hand;
    const f = tyres(me, pedals, share, dt);
    side = f.across / me.m;
    apply(me, f.along + roll + (hold || (hand && s < .4) ? 0 : slope * me.m), f.across, f.turn, dt);
    if (!gas && !reverse && Math.hypot(me.vx, me.vz) < .03 && Math.abs(me.w) < .02) me.vx = me.vz = me.w = 0;
    if (gas || reverse || t.brake > .1) me.still = 0;
  }
  Object.assign(car.safe, { x: at.x, z: at.z, yaw: car.yaw });
  move(me, dt);
  if (globalThis.CABBENCH) CABBENCH.before = me.u;
  crash(car, dt);
  at.x = me.x; at.z = me.z; car.yaw = me.yaw;
  settle(car);
  const u = me.u, y = at.y;
  car.height(dt);                                                       // wheels follow the ground, kerbs and ramps (the game's own)
  me.u += car.speed - u; car.speed = me.u;

  // what is drawn: wheels, body leaning out of the turn and dipping under the brakes
  const gone = me.u * dt;
  car.turned.front += gone / WHEEL; if (!hand) car.turned.rear += gone / WHEEL;
  car.bars += (pedals.steer - car.bars) * ease(.03, dt); car.yawRate = me.w;
  const pull = ground ? clamp(me.w * me.u, -10, 10) : 0;
  car.lean += (clamp(-pull * .0045, -.05, .05) - car.lean) * ease(.18, dt);
  car.dive = (car.dive ?? 0) + (clamp((ground ? me.push : 0) * .0035, -.035, .02) - (car.dive ?? 0)) * ease(.15, dt);
  car.accel += ((car.speed - before) / dt - car.accel) * ease(.09, dt);
  car.skid = hand && s > 1 ? 1 : 0;
  record(reverse ? back : car.effort, hand ? 1 : car.braking, side, dt);
}
/* the last 10 seconds of driving, 30 times a second, for the plots on screen: gas and brake 0..1,
   front wheel angle in radians and sideways acceleration in m/s2 (both + = right), speed in m/s */
const trace = { size: 300, next: 0, count: 0, gas: new Float32Array(300), brake: new Float32Array(300), steer: new Float32Array(300), side: new Float32Array(300), speed: new Float32Array(300) };
let sideNow = 0, waited = 0;
function record(gas, brake, side, dt) {
  sideNow += (side - sideNow) * ease(.05, dt); waited += dt;
  if (waited < 1 / 30 - 1e-6) return;
  waited = 0;
  const i = trace.next;
  trace.gas[i] = gas; trace.brake[i] = brake; trace.steer[i] = pedals.steer; trace.side[i] = sideNow; trace.speed[i] = me.u;
  trace.next = (i + 1) % trace.size; trace.count++;
}
const WHEEL = .34;
function settle(car) {                                                  // back from world velocity to forward / sideways
  const sin = Math.sin(me.yaw), cos = Math.cos(me.yaw);
  me.u = me.vx * sin - me.vz * cos; me.v = me.vx * cos + me.vz * sin; car.speed = me.u;
}

/* ================= 4 crashes ================= */
/* two bodies touch at a point, n points from b to a (b = null: a wall, which never moves).
     closing speed    vn = (velocity of a there - velocity of b there) . n
     impulse          J  = -(1 + bounce) vn / (1/ma + 1/mb + (ra x n)2/Ia + (rb x n)2/Ib)
     a gets +J n, b gets -J n: what one loses the other gains, so total momentum stays the same.
     Along the surface: friction up to SCRAPE x J. Off-centre hits turn the cars, through (r x n). */
function collide(a, b, nx, nz, px, pz) {
  const ax = px - a.x, az = pz - a.z, bx = b ? px - b.x : 0, bz = b ? pz - b.z : 0;
  let rx = a.vx - a.w * az, rz = a.vz + a.w * ax;
  if (b) { rx -= b.vx - b.w * bz; rz -= b.vz + b.w * bx; }
  const vn = rx * nx + rz * nz;
  if (vn >= 0) return 0;
  const heavy = (x, z) => a.im + a.iI * (ax * z - az * x) ** 2 + (b ? b.im + b.iI * (bx * z - bz * x) ** 2 : 0);
  const bounce = vn > -.5 ? 0 : BOUNCE * Math.exp(vn / BOUNCE_FADES), J = -(1 + bounce) * vn / heavy(nx, nz);
  let tx = rx - vn * nx, tz = rz - vn * nz; const vt = Math.hypot(tx, tz);
  let ix = J * nx, iz = J * nz;
  if (vt > 1e-6) { tx /= vt; tz /= vt; const f = Math.min(SCRAPE * J, vt / heavy(tx, tz)); ix -= f * tx; iz -= f * tz; }
  a.vx += ix * a.im; a.vz += iz * a.im; a.w += (ax * iz - az * ix) * a.iI;
  if (b) { b.vx -= ix * b.im; b.vz -= iz * b.im; b.w -= (bx * iz - bz * ix) * b.iI; }
  return -vn;
}
/* do two boxes overlap? direction of least overlap, its depth, and the touching point (null when apart) */
const hit = { nx: 0, nz: 0, depth: 0, x: 0, z: 0 };
function overlap(a, b) {
  const dx = a.x - b.x, dz = a.z - b.z, reach = Math.hypot(a.hl, a.hw) + Math.hypot(b.hl, b.hw);
  if (dx * dx + dz * dz > reach * reach) return null;
  const as = Math.sin(a.yaw), ac = Math.cos(a.yaw), bs = Math.sin(b.yaw), bc = Math.cos(b.yaw);
  hit.depth = 1e9;
  for (const [x, z] of [[as, -ac], [ac, as], [bs, -bc], [bc, bs]]) {
    const span = a.hl * Math.abs(as * x - ac * z) + a.hw * Math.abs(ac * x + as * z) + b.hl * Math.abs(bs * x - bc * z) + b.hw * Math.abs(bc * x + bs * z);
    const d = dx * x + dz * z, deep = span - Math.abs(d);
    if (deep <= 0) return null;
    if (deep < hit.depth) { const way = d < 0 ? -1 : 1; hit.depth = deep; hit.nx = x * way; hit.nz = z * way; }
  }
  let n = 0, x = 0, z = 0;
  const corners = (p, ps, pc, q, qs, qc) => {
    for (let i = -1; i < 2; i += 2) for (let j = -1; j < 2; j += 2) {
      const cx = p.x + ps * p.hl * i + pc * p.hw * j, cz = p.z - pc * p.hl * i + ps * p.hw * j, ex = cx - q.x, ez = cz - q.z;
      if (Math.abs(ex * qs - ez * qc) <= q.hl + .01 && Math.abs(ex * qc + ez * qs) <= q.hw + .01) { n++; x += cx; z += cz; }
    }
  };
  corners(a, as, ac, b, bs, bc); corners(b, bs, bc, a, as, ac);
  hit.x = n ? x / n : (a.x + b.x) / 2; hit.z = n ? z / n : (a.z + b.z) / 2;
  return hit;
}

let ctx = null, posts = null, probe = null;
const reach = { reach: 0, still: true }, near = [];
/* walls, poles, trees, hydrants: the body is felt out with circles, small ones at the corners */
function circles(b) {
  if (b.round?.hl === b.hl) return b.round;
  const list = [], r = b.hw / 2, n = Math.max(1, Math.ceil((b.hl - b.hw) / b.hw));
  if (b.kind === 'person' || b.kind === 'bike') list.push([0, 0, .28]);
  else {
    for (const i of [-1, 1]) for (const j of [-1, 1]) list.push([i * (b.hl - r), j * r, r]);
    for (let i = 0; i < n; i++) list.push([n > 1 ? (b.hl - b.hw) * (2 * i / (n - 1) - 1) : 0, 0, b.hw]);
  }
  return b.round = Object.assign(list, { hl: b.hl });
}
/* touch the unmoving world: moves b out of it, takes away the speed into it. Returns the hardest hit in m/s (-1 = nothing touched) */
function walls(b, y) {
  let worst = -1;
  for (let turn = 0; turn < 2; turn++) {
    let touched = false;
    for (const [a, c, r] of circles(b)) {
      const sin = Math.sin(b.yaw), cos = Math.cos(b.yaw), x = b.x + sin * a + cos * c, z = b.z - cos * a + sin * c;
      probe.set(x, y, z);
      ctx.world.push(probe, r, reach); if (b.own) posts(probe, r);
      const dx = probe.x - x, dz = probe.z - z, d = Math.hypot(dx, dz);
      if (d < 1e-4) continue;
      touched = true;
      const nx = dx / d, nz = dz / d;
      worst = Math.max(worst, collide(b, null, nx, nz, x - nx * r, z - nz * r));
      b.x += dx; b.z += dz;
    }
    if (!touched) break;
  }
  return worst;
}
/* touch other vehicles and people around b; they are set moving by the hit. Returns [hardest hit, what] */
const result = [-1, null];
function others(b, y, tall) {
  result[0] = -1; result[1] = null;
  const n = ctx.movers.near(b.x, b.z, b.hl + 8, near), list = near.slice(0, n);
  for (const mover of list) {
    if (mover === b.mover || mover.kind === 'rider' || !mover.solid || mover.height <= 0 || mover.y > y + tall || mover.y + mover.height < y) continue;
    const other = mover.hit ?? as(mover), c = overlap(b, other);
    if (!c) continue;
    const { nx, nz, depth, x, z } = c, someone = other.kind === 'person' || other.kind === 'bike';
    if (someone && other.down) continue;                               // nobody is hit twice
    const closing = -((b.vx - b.w * (z - b.z) - other.vx + other.w * (z - other.z)) * nx + (b.vz + b.w * (x - b.x) - other.vz - other.w * (x - other.x)) * nz);
    let share = 0;                                                     // who steps aside: the lighter one
    if (mover.hit || closing > WAKE) { if (!mover.hit) add(mover, other); other.still = 0; other.asleep = false; share = other.im / (b.im + other.im); }
    const speed = collide(b, mover.hit ? other : null, nx, nz, x, z);
    b.x += nx * depth * (1 - share); b.z += nz * depth * (1 - share); other.x -= nx * depth * share; other.z -= nz * depth * share;
    if (mover.hit) struck(other, speed);
    if (speed > result[0]) { result[0] = speed; result[1] = mover; }
  }
  for (const [key, tile] of tiles) {
    const { cars } = tile; if (!cars || b.x < tile.x0 - 9 || b.z < tile.z0 - 9 || b.x > tile.x0 + 137 || b.z > tile.z0 + 137) continue;
    for (let i = 0; i < cars.length; i += 7) {
      if (Math.abs(cars[i] - b.x) + Math.abs(cars[i + 1] - b.z) > b.hl + 8) continue;
      still.x = cars[i]; still.z = cars[i + 1]; still.yaw = Math.atan2(cars[i + 2], -cars[i + 3]); still.hw = cars[i + 4]; still.hl = cars[i + 5];
      const c = overlap(b, still);
      if (!c) continue;
      const closing = -((b.vx - b.w * (c.z - b.z)) * c.nx + (b.vz + b.w * (c.x - b.x)) * c.nz);
      if (closing > WAKE) free(key, tile, i);                          // now a body of its own: hit in the next pass
    }
  }
  return result;
}
const still = { x: 0, z: 0, yaw: 0, hw: 0, hl: 0 };

/* everything our own car can hit this step */
function crash(car, dt) {
  const y = car.at.y, count = tiles.freed;
  let [speed, what] = others(me, y, me.tall);
  if (tiles.freed !== count) { ctx.movers.index?.(); [speed, what] = others(me, y, me.tall); }
  let touch = speed >= 0;
  const wall = walls(me, y);
  if (wall > speed) { speed = wall; what = null; }
  touch ||= wall >= 0;
  // a step too high for the wheels is a wall too
  const step = me.u >= 0 ? car.front.shut > 0 : car.rear.shut < 0;
  if (step && !car.away) {
    const way = me.u >= 0 ? -1 : 1, sin = Math.sin(me.yaw) * way, cos = -Math.cos(me.yaw) * way;
    speed = Math.max(speed, collide(me, null, sin, cos, me.x - sin * me.hl, me.z - cos * me.hl));
    me.x = car.safe.x; me.z = car.safe.z; me.yaw = car.safe.yaw; me.w = 0; touch = true;
  }
  car.since += dt;
  if (!touch) { car.touched += dt; car.stuck = 0; return; }
  car.touched = 0;
  // wedged between two things: stay where there was room
  const squeeze = wall >= 0 ? wedged(y) : 0, worse = squeeze > .06 && squeeze > squeezed - .001;      // on the way out: let it go
  squeezed = squeeze;
  if (worse) { me.x = car.safe.x; me.z = car.safe.z; me.yaw = car.safe.yaw; me.vx *= .5; me.vz *= .5; me.w = 0; }
  if (car.since > .35 && speed > .9) {
    car.since = 0; car.giving -= Math.min(.5, speed * .05); car.bumped(speed, what);
    if (speed > 4.5 && what?.kind !== 'person') car.moves.knock(speed);
  }
}
let squeezed = 0;
function wedged(y) {                                                    // how deep in something, in metres
  let deep = 0;
  for (const [a, c, r] of circles(me)) {
    const sin = Math.sin(me.yaw), cos = Math.cos(me.yaw), x = me.x + sin * a + cos * c, z = me.z - cos * a + sin * c;
    probe.set(x, y, z); ctx.world.push(probe, r, reach);
    deep = Math.max(deep, Math.hypot(probe.x - x, probe.z - z));
  }
  return deep;
}

/* ================= 5 everything else that moves =================
   Traffic, cyclists and people follow the game's own routes until something hits them. Then they are a
   body here, with mass and friction, until they come to rest; after that they go back to their route. */
const bodies = [], MOST_BODIES = 48;
function as(mover) {                                                    // a mover as a body, not yet disturbed
  const { kind, halfLength: hl, halfWidth: hw, height } = mover, person = kind === 'person', bike = kind === 'cyclist';
  const m = person ? PERSON : bike ? CYCLIST : 8 * hl * hw * height * (DENSITY[kind] ?? 122);
  const I = person ? 4 : bike ? 12 : inertia(m, 2 * hl, 2 * hw), sin = Math.sin(mover.yaw), cos = Math.cos(mover.yaw);
  return { mover, kind: person ? 'person' : bike ? 'bike' : 'car', x: mover.x, y: mover.y, z: mover.z, yaw: mover.yaw, vx: sin * mover.speed, vz: -cos * mover.speed, w: 0,
    m, I, im: 1 / m, iI: person || bike ? 0 : 1 / I, hl, hw, front: hl * .6, rear: hl * .6, cg: Math.min(1.1, height * .38), grip: hl > 3 ? .7 : .88, drag: hw * height,
    parked: kind === 'parked', up: 0, high: 0, tilt: 0, still: 0, age: 0, worst: 0, down: false };
}
function add(mover, body) {
  if (bodies.length >= MOST_BODIES) { const i = bodies.findIndex(b => b.asleep && !b.parked); if (i >= 0) drop(bodies[i]); }
  mover.hit = body; bodies.push(body);
}
function drop(b) { const i = bodies.indexOf(b); if (i >= 0) bodies.splice(i, 1); b.mover.hit = null; }
/* what a hit does beyond the push: people and cyclists lose their feet */
function struck(b, speed) {
  b.worst = Math.max(b.worst, speed); b.age = 0;
  if (b.kind === 'car' || speed < 1.2) return;
  b.down = speed > 2.2 || b.kind === 'bike';
  b.up = b.down ? Math.min(4, .28 * speed) : 0;                         // a bonnet scoops you up a little
  b.falls = Math.atan2(b.vx, -b.vz);                                    // falls the way it is thrown
  if (b.kind === 'bike') b.side = Math.sin(b.falls - b.yaw) < 0 ? -1 : 1;
}
const free_wheel = { steer: 0, drive: 0, brake: 0, hand: false };
/* called once per step of the game, for all bodies but our own */
function step(dt) {
  if (!ctx) return;
  globalThis.CABBENCH?.step(dt);
  for (let i = bodies.length - 1; i >= 0; i--) {
    const b = bodies[i], { mover } = b;
    if (mover.row < 0) { bodies.splice(i, 1); mover.hit = null; continue; }      // taken away by the game
    b.age += dt;
    if (!b.asleep) {
      const ground = ctx.world.footing(b.x, b.z, b.y + .1, under), [share, soft] = surface(under.surface);
      if (b.kind === 'car') {
        // the driver brakes after a moment of shock; a parked car is in gear with its handbrake on
        const f = tyres(b, Object.assign(free_wheel, { brake: b.m * (b.parked ? 5.5 : b.age > .35 ? 7 : 0) }), share, dt);
        apply(b, f.along + resistance(b, f.u, soft, true, dt), f.across, f.turn, dt);
        b.steer = 0;
      } else {
        // thrown: falls with gravity; on the ground: slides, slowed by friction mu g
        b.up -= G * dt; b.high = Math.max(0, b.high + b.up * dt);
        if (b.high <= 0) { b.up = 0; const s = Math.hypot(b.vx, b.vz), k = s ? Math.max(0, 1 - SLIDE[b.kind] * G * dt / s) : 0; b.vx *= k; b.vz *= k; }
        const goal = b.down && b.still < 1.6 ? 1.45 : 0;
        b.tilt = toward(b.tilt, goal, (goal ? 6 : 1.7) * dt);
      }
      move(b, dt);
      const speed = Math.hypot(b.vx, b.vz);
      if (speed > .02 || Math.abs(b.w) > .02) {
        walls(b, b.y);
        if (b.kind === 'car' && speed > .3) others(b, b.y, mover.height);
      }
      if (speed < .06 && Math.abs(b.w) < .04 && b.high <= 0) { b.still += dt; if (b.kind === 'car') b.vx = b.vz = b.w = 0; } else b.still = 0;
      if (b.kind === 'car') {
        b.goes = (b.vx * Math.sin(b.yaw) - b.vz * Math.cos(b.yaw));
        if (b.parked && b.still > .5) b.asleep = true;
      }
      const goal = ground.y; b.y = b.high > 0 ? Math.max(goal, b.y) : toward(b.y, goal, 2.5 * dt);
    }
    mover.x = b.x; mover.z = b.z; mover.y = b.y; mover.yaw = b.yaw; mover.speed = b.kind === 'car' && !b.asleep ? b.goes ?? 0 : 0;
    if (b.parked) mover.speed = Math.abs(mover.speed) < .05 ? 0 : mover.speed;
  }
  forget();
}
const under = { y: 0, surface: 'ground.asphalt', kind: 'road', nx: 0, ny: 1, nz: 0 };

/* a car or cyclist of the traffic that was hit: e = the game's vehicle, feel = its own ground and tilt.
   After standing still for a moment the driver carries on: back onto the route from wherever it was pushed,
   or, if it is badly turned or off the road, it stays with its hazard lights on */
function runner(e, dt, feel) {
  const b = e.mover.hit, bike = b.kind === 'bike', sin = Math.sin(b.yaw), cos = Math.cos(b.yaw);
  e.x = b.x; e.z = b.z; e.yaw = b.yaw; e.speed = Math.abs(b.goes ?? 0); e.accel = e.accelTo = 0; e.offSpeed = 0;
  e.fx = b.x + sin * e.front; e.fz = b.z - cos * e.front; e.bx = b.x + sin * e.rear; e.bz = b.z - cos * e.rear;
  e.rolled += (b.goes ?? 0) * dt; e.steer *= 1 - ease(.3, dt); e.braking = !bike && b.age > .35; e.signal = b.worst > 1.5 ? 2 : 0;
  if (bike) { e.lean = b.tilt * (b.side ?? 1); e.speed = 0; }
  feel(); if (bike) e.y += b.high;
  if (b.wreck) {
    b.wreck += dt; e.parked = b.wreck > 20 ? 0 : 1; e.waited = b.wreck > 20 ? 60 : 0;      // removed by the game once out of sight
    return;
  }
  if (b.still < 1 + Math.min(3, b.worst * .4) || b.tilt > .02) return;
  const path = e.route[0].path, p = { ...e.at, piece: 0 }, q = { ...e.at, piece: 0 }, end = e.route[0].length - .05;
  let s = clamp(e.s, .05, end);
  for (let i = 0; i < 8; i++) { p.piece = 0; path.at(s, 0, p); s = clamp(s + (e.fx - p.x) * Math.sin(p.yaw) - (e.fz - p.z) * Math.cos(p.yaw), .05, end); }
  p.piece = q.piece = 0; path.at(s, 0, p); path.at(s, 1, q);
  const off = (e.fx - p.x) * (q.x - p.x) + (e.fz - p.z) * (q.z - p.z), miss = Math.hypot(e.fx - p.x - off * (q.x - p.x), e.fz - p.z - off * (q.z - p.z));
  if (miss > .5 || Math.abs(off) > 5 || Math.abs(wrap(p.yaw - b.yaw)) > 1 || b.worst > 9) { b.wreck = dt; return; }
  e.s = s; e.off = off; e.speed = 0; e.waited = 0; e.signal = 0; e.lean = 0; e.at.piece = 0; e.changed = Math.max(e.changed, 4);
  drop(b);
}
/* people on foot who were hit; walkers = the game's list */
function people(walkers) {
  globalThis.CABBENCH?.people(walkers);
  for (const b of [...bodies]) {
    if (b.kind !== 'person') continue;
    const r = b.walker ??= walkers.find(r => r.mover === b.mover);
    if (!r?.here) { if (r) r.fall = null; drop(b); continue; }
    const way = (b.falls ?? b.yaw) - b.yaw;
    if (r.seat) { r.seat = 0; b.sat = true; }
    r.x = r.px = b.x; r.z = r.pz = b.z; r.y = r.py = b.y + b.high + .12 * Math.sin(b.tilt); r.yaw = r.pyaw = b.yaw; r.pace = r.gait = r.pgait = 0;
    r.fall = { pitch: -b.tilt * Math.cos(way), lean: b.tilt * Math.sin(way) };
    b.mover.x = b.x; b.mover.z = b.z; b.mover.speed = 0;
    if (b.still > (b.down ? 1.6 : .25) && b.tilt < .02) { r.fall = null; r.leaving ||= !!b.sat; drop(b); }      // up again, and on their way
  }
}

/* ================= 6 parked cars =================
   They are part of the street: a drawing, a wall and a shadow. The first hit takes one out of the street
   and makes it a body; it goes back to its place when we are far away. */
const tiles = Object.assign(new Map(), { freed: 0 }), loose = [];
const tileOf = key => { let t = tiles.get(key); if (!t) tiles.set(key, t = { cars: null }); return t; };
const gone = (x, z) => loose.some(c => Math.abs(c.x - x) < .06 && Math.abs(c.z - z) < .06);
function sift(list, width, xz) {                                         // a list of numbers without the freed cars
  if (!list?.length || !loose.length) return list;
  const keep = []; for (let i = 0; i < list.length; i += width) if (!gone(...xz(list, i))) for (let j = 0; j < width; j++) keep.push(list[i + j]);
  return keep.length === list.length ? list : new list.constructor(keep);
}
const place = (a, i) => [a[i], a[i + 2]], middle = (a, i) => [(a[i] + a[i + 2]) / 2, (a[i + 1] + a[i + 3]) / 2];
function siftStood(groups) {
  if (!groups || !loose.length) return groups;
  return groups.map(g => {
    if (!g.prop.startsWith('car.')) return g;
    const keep = [...g.tint.keys()].filter(i => !gone(...place(g.at, i * 5)));
    if (keep.length === g.tint.length) return g;
    const at = new Float32Array(keep.length * 5); keep.forEach((i, k) => at.set(g.at.subarray(i * 5, i * 5 + 5), k * 5));
    return { ...g, at, tint: Uint32Array.from(keep, i => g.tint[i]) };
  });
}
function street(tile, now) { tile.stand?.(siftStood(tile.stood), now); if (tile.cars) tile.wall?.(sift(tile.solid, 7, middle)); }
function free(key, tile, i) {
  const { cars } = tile, [x, z, fx, fz, hw, hl, height] = cars.subarray(i, i + 7);
  let name, tint, y = 0;
  for (const g of tile.stood ?? []) if (g.prop.startsWith('car.')) for (let k = 0; k < g.tint.length; k++)
    if (Math.abs(g.at[k * 5] - x) < .06 && Math.abs(g.at[k * 5 + 2] - z) < .06) { name = g.prop.slice(4); tint = g.tint[k]; y = g.at[k * 5 + 1]; }
  const slot = name && P.picture?.take(name);
  if (!slot) return;                                                     // cannot be drawn on its own: stays a wall
  const mover = ctx.movers.add('parked');
  Object.assign(mover, { x, y, z, yaw: Math.atan2(fx, -fz), speed: 0, halfWidth: hw, halfLength: hl, height, solid: true });
  const body = as(mover), c = { key, x, z, tint, slot, body, i, cars };
  loose.push(c); add(mover, body); cars[i] = 1e7; tiles.freed++;
  c.was = { x, y, z, yaw: body.yaw }; street(tile, true);
}
function forget() {
  for (let i = loose.length - 1; i >= 0; i--) {
    const c = loose[i], b = c.body, far = Math.hypot(b.x - me.x, b.z - me.z);
    if (far < 260 && !c.lost) continue;
    loose.splice(i, 1); drop(b); ctx.movers.remove(b.mover); P.picture.give(c.slot);
    if (c.cars[c.i] === 1e7) c.cars[c.i] = c.x;
    const tile = tiles.get(c.key); if (tile) street(tile, false);
  }
}
/* draw them, with their own height and tilt over kerbs and slopes */
const feet = { y: 0, surface: '', kind: 'road', nx: 0, ny: 1, nz: 0 };
function frame() {
  for (const c of loose) {
    const b = c.body;
    if (b.asleep && c.drawn > 60) continue;
    const sin = Math.sin(b.yaw), cos = Math.cos(b.yaw), l = b.front;
    const f = ctx.world.footing(b.x + sin * l, b.z - cos * l, b.y + .1, feet).y, r = ctx.world.footing(b.x - sin * l, b.z + cos * l, b.y + .1, feet).y;
    c.f = c.drawn ? c.f + (f - c.f) * .3 : f; c.r = c.drawn ? c.r + (r - c.r) * .3 : r; c.drawn = b.asleep ? (c.drawn ?? 0) + 1 : 1;
    P.picture.put(c.slot, b.x, (c.f + c.r) / 2 + .01, b.z, Math.atan2(c.f - c.r, 2 * l), b.yaw, c.tint);
  }
}

const P = globalThis.CABPHYS = {
  CARS, me, trace, bodies, loose, tiles, fit, drive, step, runner, people, frame,
  /* for tests */ tyres, resistance, apply, move, collide, overlap, steering, inertia, surface, as,
  start(c, bikes, vector) { ctx = c; posts = bikes; probe = vector; },
  MOST_STEER, steering_angle: () => pedals.steer, side: () => sideNow,
  velocity: v => v.set(me.vx, v.y, me.vz),
  /* the street arrives, piece by piece: its walls, its drawings, its list of parked cars */
  walls(key, list, put) { const t = tileOf(key); t.solid = list; t.wall = put; put(sift(list, 7, middle)); },
  stood(key, list, put) { const t = tileOf(key); t.stood = list; t.stand = put; put(siftStood(list)); },
  tile(e, how) {
    const key = e.tx + ',' + e.tz, t = tileOf(key);
    if (how === 'out') { for (const c of loose) if (c.key === key) c.lost = true; tiles.delete(key); return; }
    const list = e.kept.cars?.[0];
    t.cars = list instanceof Float32Array ? list : null; t.x0 = e.x0; t.z0 = e.z0;
    if (t.cars) for (let i = 0; i < t.cars.length; i += 7) { const c = loose.find(c => Math.abs(c.x - t.cars[i]) < .06 && Math.abs(c.z - t.cars[i + 1]) < .06); if (c) { c.cars = t.cars; c.i = i; t.cars[i] = 1e7; } }
  },
};
})();
