/* Our car, standing on the ground of any city: the object that shared/physics.js drives.
   Physics decides where it goes; here its two axles follow the ground, and the body tips with them.
     CAR(ground, look)   ground(x, z, y, out) fills { y, surface, kind }; look: called when it has hit something */
globalThis.CAR = (footing, knocked) => {
  const P = globalThis.CABPHYS, STEP = .3;                              // a kerb is .15 m; what is higher than this is a wall
  const axle = () => ({ under: { y: 0, surface: 'ground.asphalt', kind: 'road', nx: 0, ny: 1, nz: 0 }, clear: 0, shut: 0, y: 0 });
  const car = { at: { x: 0, y: 0, z: 0 }, yaw: 0, speed: 0, effort: 0, braking: 0, steer: 0, standstill: 0, slope: 0, pitch: 0, roll: 0, front: axle(), rear: axle(), away: false,
    moves: { before() {}, knock() { knocked?.(); } }, safe: { x: 0, z: 0, yaw: 0 }, turned: { front: 0, rear: 0 }, bars: 0, lean: 0, dive: 0, accel: 0, since: 0, touched: 0, giving: 0, stuck: 0, bumped() {} };
  const test = { y: 0, surface: '', kind: 'road' };
  function wheels(a, reach, dt) {
    const s = Math.sin(car.yaw), k = Math.cos(car.yaw); footing(car.at.x + s * reach, car.at.z - k * reach, a.y + STEP, a.under);
    const rise = a.under.y - a.y;
    a.shut = 0; if (dt && rise > STEP) { a.shut = Math.sign(reach); return; }
    a.y = dt ? a.y + rise * (1 - Math.exp(-dt / .035)) : a.under.y; a.clear = 0;       // tyres and springs take the edge off a kerb
  }
  car.height = dt => {
    const { front, rear } = P.me, s = Math.sin(car.yaw), k = Math.cos(car.yaw), side = P.me.hw * .8;
    wheels(car.front, front, dt); wheels(car.rear, -rear, dt);
    const rise = (car.front.y - car.rear.y) / (front + rear); car.slope = car.pitch = Math.atan(rise);
    car.at.y = car.rear.y + rise * rear;
    footing(car.at.x + k * side, car.at.z + s * side, car.at.y + STEP, test); const right = test.y;
    footing(car.at.x - k * side, car.at.z - s * side, car.at.y + STEP, test);
    const roll = Math.max(-.2, Math.min(.2, Math.atan((right - test.y) / (2 * side)))); car.roll = dt ? car.roll + (roll - car.roll) * (1 - Math.exp(-dt / .08)) : roll;
  };
  car.place = (x, z, yaw, y = 1e3) => {
    Object.assign(car.at, { x, z }); Object.assign(car, { yaw, speed: 0, effort: 0, braking: 0, steer: 0, standstill: 0, accel: 0, since: 0 }); Object.assign(P.me, { x, z, yaw, u: 0, v: 0, w: 0, vx: 0, vz: 0, push: 0 });
    footing(x, z, y, test); car.front.y = car.rear.y = test.y; car.height(0); Object.assign(car.safe, { x, z, yaw });
  };
  return car;
};
