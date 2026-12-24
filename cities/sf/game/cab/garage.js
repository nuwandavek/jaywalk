/* The cars of every city: what there is to drive, and how to draw it. The models are in shared/cars/ (who made them: shared/cars/CREDITS.md).
     GARAGE.VEHICLES   name: { label, size: [length, width, height, front axle, rear axle] in metres, drives: its line in physics.js, paint: may be repainted }
     GARAGE.PAINTS     name: colour
     GARAGE.traffic(often)   all of them as models for brain.js; often: { name: how often it is met }, 0 for the rest
     GARAGE.tint(look)       the paint of a car in the traffic; look = 0..1
     GARAGE.fit(name)  tell physics.js which car we drive
     GARAGE.picker(colour)   the loader for picker.js; colour() = the paint chosen
     await GARAGE.open(kit, names)   load models and give { car(name), row(names) }
       kit: the city's own three.js: { Group, Mesh, Geometry, Attribute, Physical, Color, Texture, uniform, attribute, vec3, float, sample, scene, layers? }
       car(name) = { root, set({ at, turn (quaternion), steer, rolled (metres), brake 0..1, night 0..1, paint, seen }) }
       row() = { begin(), add(name, state), end() }   as many cars as are added each picture, in detail near the camera
   All models look along -z and stand on y = 0. */
(() => {
'use strict';
const VEHICLES = {
  gt:       { label: 'Sports car', size: [4.36, 1.98, 1.15, 1.25, 1.55], drives: 'gt', paint: true, eye: [0, .95, -.2], hood: [0, .98, -1.5], back: 6.1, up: 1.35 },
  cab:      { label: 'Yellow cab', size: [5.017, 1.917, 1.5, 1.495, 1.236], drives: 'cab' },
  robotaxi: { label: 'Robotaxi', size: [4.7, 1.9, 2.018, 1.503, 1.491], drives: 'suv' },
  sedan:    { label: 'Sedan', size: [4.803, 1.757, 1.45, 1.461, 1.426], drives: 'sedan', paint: true },
  coupe:    { label: 'Coupe', size: [4.612, 1.693, 1.37, 1.292, 1.326], drives: 'coupe', paint: true },
  electric: { label: 'Electric', size: [4.72, 1.86, 1.434, 1.481, 1.46], drives: 'coupe', paint: true },
  hybrid:   { label: 'Hybrid', size: [4.58, 1.78, 1.508, 1.49, 1.342], drives: 'sedan', paint: true },
  hatch:    { label: 'Hatchback', size: [4.04, 1.74, 1.517, 1.153, 1.387], drives: 'sedan', paint: true },
  classic:  { label: 'Old sedan', size: [4.44, 1.68, 1.35, 1.364, 1.169], drives: 'sedan', paint: true },
  wagon:    { label: 'Station wagon', size: [5.01, 1.86, 1.415, 1.435, 1.224], drives: 'sedan', paint: true },
  cuv:      { label: 'Compact SUV', size: [4.49, 1.83, 1.566, 1.415, 1.331], drives: 'suv', paint: true },
  suv:      { label: 'SUV', size: [4.86, 1.846, 1.8, 1.506, 1.366], drives: 'suv', paint: true },
  minivan:  { label: 'Minivan', size: [5.11, 1.95, 1.931, 1.629, 1.483], drives: 'suv', paint: true },
  pickup:   { label: 'Pickup', size: [5.76, 1.889, 1.9, 1.905, 1.641], drives: 'pickup', paint: true },
  van:      { label: 'Van', size: [5.61, 2.02, 2.073, 1.772, 1.618], drives: 'ambulance', paint: true },
  truck:    { label: 'Box truck', size: [6.78, 2.25, 2.966, 2.214, 1.645], drives: 'ambulance', paint: true },
  police:   { label: 'Police car', size: [5.11, 1.846, 1.86, 1.281, 1.461], drives: 'suv' },
  ambulance:{ label: 'Ambulance', size: [6.8, 2.411, 2.75, 2.524, 1.422], drives: 'ambulance' },
  fire:     { label: 'Fire truck', size: [8.9, 2.345, 3.2, 2.351, 2.035], drives: 'fire' },
  bus:      { label: 'City bus', size: [12.1, 2.408, 3.1, 3.719, 3.627], drives: 'bus' },
  coach:    { label: 'Coach', size: [12.92, 2.59, 3.605, 4.45, 2.85], drives: 'bus' },
};
const PAINTS = { yellow: [.86, .47, .012], red: [.55, .006, .008], blue: [.012, .07, .42], white: [.78, .78, .76], silver: [.36, .37, .39], black: [.012, .012, .014] };
const linear = v => (v /= 255) <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4;
const NEAR = 28;                                                        // metres: up to here a car of a row is drawn in detail

/* ---------- the files ---------- */
const get = async name => { const r = await fetch('cab/' + name); if (!r.ok) throw Error(`${name}: ${r.status}`); return r; };
const once = make => { let it; return () => it ??= make().catch(e => { it = null; throw e; }); };
const picture = name => async (w, h) => createImageBitmap(await (await get(name)).blob(), { premultiplyAlpha: 'none', colorSpaceConversion: 'none', ...(w && { resizeWidth: w, resizeHeight: h, resizeQuality: 'high' }) });
const SHEETS = { a: picture('sheet_a.webp'), b: picture('sheet_b.webp') };
/* cars.bin, as shared/cars/make.py writes it */
const cars = once(async () => {
  const raw = await new Response((await get('cars.bin')).body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer(), size = new DataView(raw).getUint32(0, true);
  const head = JSON.parse(new TextDecoder().decode(new Uint8Array(raw, 4, size))), base = 4 + size;
  return { of: name => head.cars[name], part(p) {
    const n = p.corners, at = new Float32Array(n * 3), spot = new Int16Array(raw, base + p.at, n * 4); let o = base + p.at + n * 8;
    for (let i = 0; i < n; i++) for (let j = 0; j < 3; j++) at[i * 3 + j] = spot[i * 4 + j] / 4000;
    const up = new Int8Array(raw, o, n * 4); o += n * 4; const place = new Uint16Array(raw, o, n * 2); o += n * 4; const finish = new Uint8Array(raw, o, n * 4); o += n * 4;
    return { at, up, uv: Float32Array.from(place, v => v / 65535), finish, index: new Uint32Array(raw, o, p.count) };
  } };
});
/* sports.bin, as shared/cars/sports.py writes it: colour, finish and light are stored per corner */
const sports = once(async () => {
  const raw = await (await get('sports.bin')).arrayBuffer(), size = new DataView(raw).getUint32(0, true), head = JSON.parse(new TextDecoder().decode(new Uint8Array(raw, 4, size))), base = 4 + size;
  return { hubs: head.hubs, part(node, clear) {
    const chunks = head.chunks.filter(c => c.node === node && (c.mat === 'Glass') === clear), n = chunks.reduce((a, c) => a + c.verts, 0);
    const at = new Float32Array(n * 3), up = new Int8Array(n * 4), tone = new Uint8Array(n * 4), finish = new Uint8Array(n * 4), index = new Uint32Array(chunks.reduce((a, c) => a + c.corners, 0));
    let v = 0, i = 0;
    for (const c of chunks) {
      const m = head.mats[c.mat], p = base + c.at, kind = m.paint ? 1 : m.brake ? 2 : c.mat === 'Headlight' ? 3 : c.mat === 'Dashboard' ? 4 : 0;
      at.set(new Float32Array(raw, p, c.verts * 3), v * 3); up.set(new Int8Array(raw, p + c.verts * 12, c.verts * 4), v * 4);
      const dark = new Uint8Array(raw, p + c.verts * 16, c.verts * 4), ix = new Uint32Array(raw, p + c.verts * 20, c.corners);
      for (let k = 0; k < c.verts; k++) { const q = (v + k) * 4; for (let j = 0; j < 3; j++) tone[q + j] = Math.sqrt(m.c[j]) * 255; tone[q + 3] = dark[k * 4]; finish.set([m.r * 255, m.m * 255, kind * 40, 255], q); }
      for (let k = 0; k < c.corners; k++) index[i + k] = ix[k] + v;
      v += c.verts; i += c.corners;
    }
    return { at, up, tone, finish, index };
  } };
});

/* ---------- drawing them in a city ---------- */
async function open(kit, names) {
  const { Group, Mesh, Geometry, Attribute, Physical, Color, Texture, uniform, attribute, vec3, float, sample, scene } = kit, grey = [.36, .37, .39];
  /* one material for all cars: what differs from car to car is asked for as each is drawn */
  const own = (start, key) => uniform(start).onObjectUpdate(({ object }) => object.userData.state[key]);
  const looks = () => ({ paint: own(new Color(1, 1, 1), 'colour'), brake: own(0, 'brake'), night: own(0, 'night') });
  const materials = {};
  function sports_look() {
    const m = new Physical(), { paint, brake, night } = looks(), tone = attribute('tone', 'vec4'), finish = attribute('finish', 'vec4'), is = k => float(1).sub(finish.z.mul(255 / 40).sub(k).abs().mul(2).clamp(0, 1)), painted = is(1), shade = tone.w;
    m.colorNode = tone.xyz.mul(tone.xyz).mul(float(1).sub(painted)).add(paint.mul(painted)).mul(shade.mul(.45).add(.55));
    m.roughnessNode = finish.x; m.metalnessNode = finish.y; m.aoNode = shade; m.clearcoatNode = painted; m.clearcoatRoughnessNode = float(.04);
    m.emissiveNode = vec3(1, .03, .015).mul(is(2)).mul(brake.mul(5).add(night.mul(.7)).add(.08)).add(vec3(1, .97, .9).mul(is(3)).mul(night.mul(6).add(1.2))).add(vec3(.05, .3, .45).mul(is(4)).mul(.012));
    return m;
  }
  async function sheet_look(sheet) {
    const image = new Texture(await SHEETS[sheet]()); Object.assign(image, { colorSpace: 'srgb', flipY: false, premultiplyAlpha: false, anisotropy: 8, needsUpdate: true });
    const m = new Physical(), { paint, brake, night } = looks(), t = sample(image, attribute('uv', 'vec2')), finish = attribute('finish', 'vec4').mul(255), is = k => float(1).sub(finish.x.sub(k).abs().mul(2).clamp(0, 1));
    const painted = t.w.oneMinus().mul(255 / 127).clamp(0, 1), shade = finish.y.div(255), glass = is(1), bright = t.x.max(t.z).sub(.35).mul(5).clamp(0, 1);
    m.colorNode = t.xyz.mul(painted.oneMinus()).add(t.xyz.mul(paint).div(.75).mul(painted)).mul(glass.oneMinus()).add(vec3(.012, .014, .016).mul(glass)).mul(shade.mul(.55).add(.45));
    m.roughnessNode = float(.55).sub(bright.mul(.2)).mul(painted.oneMinus()).add(painted.mul(.2)).mul(glass.oneMinus()).add(glass.mul(.05));
    m.metalnessNode = bright.mul(.45).mul(painted.oneMinus()).mul(is(0)); m.aoNode = shade; m.clearcoatNode = painted.max(glass); m.clearcoatRoughnessNode = float(.05);
    m.emissiveNode = t.xyz.mul(is(2).mul(night.mul(5).add(.15)).add(is(3).mul(brake.mul(4).add(night.mul(.8)).add(.05))).add(is(6).mul(night.mul(.8).add(.35))));
    m.opacityNode = is(5).mul(painted).oneMinus(); m.alphaTest = .5;           // holes are cut out
    return m;
  }
  const pane = new Physical(); pane.name = 'garage.glass'; pane.color.setRGB(.012, .015, .017); Object.assign(pane, { roughness: .04, metalness: 0, transparent: true, opacity: .34, depthWrite: false });

  /* shapes are shared by all cars of a kind */
  function shape(d) {
    const g = new Geometry(); g.setAttribute('position', new Attribute(d.at, 3)); g.setAttribute('normal', new Attribute(d.up, 4, true)); g.setAttribute('finish', new Attribute(d.finish, 4, true));
    if (d.tone) g.setAttribute('tone', new Attribute(d.tone, 4, true)); if (d.uv) g.setAttribute('uv', new Attribute(d.uv, 2));
    g.setIndex(new Attribute(d.index, 1)); g.computeBoundingSphere(); return g;
  }
  const kinds = {};
  async function learn(name) {
    if (kinds[name]) return;
    if (name === 'gt') {
      const file = await sports(); materials.gt ??= sports_look(); const parts = [{ g: shape(file.part('body', false)) }, { g: shape(file.part('body', true)), clear: true }];
      for (const [k, hub] of Object.entries(file.hubs)) parts.push({ g: shape(file.part(k, false)), hub: hub.at, front: k[0] === 'F', radius: hub.radius });
      kinds.gt = { look: materials.gt, parts, far: parts, colour: grey }; return;
    }
    const file = await cars(), c = file.of(name); if (!c) throw Error(`no car called "${name}"; there are: ${Object.keys(VEHICLES).join(', ')}`);
    const look = await (materials[c.sheet] ??= sheet_look(c.sheet)), ready = p => { const hub = c.hubs[p.wheel - 1]; return { g: shape(file.part(p)), clear: p.clear, hub, front: hub?.[2] < 0, radius: hub?.[1] }; };
    kinds[name] = { look, parts: c.parts.map(ready), far: c.far.map(ready), colour: c.paint.map(linear) };
  }
  await Promise.all(names.map(learn));

  function build(name, far) {
    const kind = kinds[name], root = new Group(), state = { colour: new Color(...kind.colour), brake: 0, night: 0 }, wheels = []; root.name = 'garage.' + name;
    for (const p of far ? kind.far : kind.parts) {
      const mesh = new Mesh(p.g, p.clear ? pane : kind.look); mesh.userData.state = state; mesh.receiveShadow = true; mesh.castShadow = !p.clear; if (p.clear) mesh.renderOrder = 4;
      kit.layers?.(mesh, !p.clear); mesh.frustumCulled = !!kit.cull; root.add(mesh);
      if (p.hub) { mesh.position.set(...p.hub); mesh.rotation.order = 'YXZ'; wheels.push({ mesh, front: p.front, radius: p.radius }); }
    }
    scene.add(root);
    return { root, name, far, set({ at, turn, steer = 0, rolled = 0, brake = 0, night = 0, paint, seen = true }) {
      root.visible = seen; if (!seen) return;
      root.position.set(at.x, at.y, at.z); root.quaternion.set(turn.x, turn.y, turn.z, turn.w); state.colour.setRGB(...paint && VEHICLES[name].paint ? paint : kind.colour); state.brake = brake; state.night = night;
      for (const w of wheels) w.mesh.rotation.set(-(rolled / w.radius) % (2 * Math.PI), w.front ? -steer : 0, 0);
    } };
  }
  function row() {
    const spare = {}; let out = [];
    return { begin() { for (const c of out) { c.root.visible = false; (spare[c.name + c.far] ??= []).push(c); } out = []; },
      add(name, state, away) { if (!kinds[name]) { learn(name).catch(e => console.error(e)); return; } const far = away > NEAR && name !== 'gt', c = spare[name + far]?.pop() ?? build(name, far); c.set(state); out.push(c); } };
  }
  /* everything a traffic mix can bring, and what a scene asks for: the test bench waits for it, so that no picture misses a car */
  const stock = (models, wanted) => Promise.all(models.filter(m => m.shared && (m.often || wanted.includes(m.name))).map(m => learn(m.name)));
  return { learn, stock, car: name => build(name, false), row };
}

/* ---------- the 3D pictures in the settings ---------- */
const picker = colour => async ({ gl, mesh, models, sheet }, names) => {
  const failed = e => console.error('a vehicle model did not load', e), SIDE = 2048;
  const paint = name => () => VEHICLES[name].paint ? colour() : models[name].colour;
  await Promise.all([
    names.includes('gt') && sports().then(file => {
      const part = (node, clear, move) => { const d = file.part(node, clear); return { ...mesh(d.index, [d.at, 3], [d.up, 4], [d.tone, 4], [d.finish, 4]), move, clear }; };
      models.gt = { kind: 1, paint: paint('gt'), parts: [part('body', false, [0, 0, 0]), ...Object.entries(file.hubs).map(([k, hub]) => part(k, false, hub.at)), part('body', true, [0, 0, 0])] };
    }).catch(failed),
    (async () => {
      const file = await cars(), images = await Promise.all([SHEETS.a(SIDE, SIDE), SHEETS.b(SIDE, SIDE)]);
      sheet(SIDE, SIDE, 2); images.forEach((image, i) => { gl.texSubImage3D(gl.TEXTURE_2D_ARRAY, 0, 0, 0, i, SIDE, SIDE, 1, gl.RGBA, gl.UNSIGNED_BYTE, image); image.close(); });
      gl.generateMipmap(gl.TEXTURE_2D_ARRAY); gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
      for (const name of names) {
        const c = file.of(name); if (!c) continue;
        const parts = c.parts.map(p => {
          const d = file.part(p), fin = new Uint8Array(d.finish.length); for (let i = 0; i < fin.length; i += 4) { fin[i] = c.sheet === 'a' ? 0 : 1; fin[i + 1] = d.finish[i]; fin[i + 2] = d.finish[i + 1]; }
          return { ...mesh(d.index, [d.at, 3], [d.up, 4], [d.uv, 2], [fin, 4]), move: c.hubs[p.wheel - 1] ?? [0, 0, 0], clear: p.clear };
        });
        models[name] = { kind: 0, paint: paint(name), colour: c.paint.map(linear), parts: [...parts.filter(p => !p.clear), ...parts.filter(p => p.clear)] };
      }
    })().catch(failed),
  ]);
};
/* what people paint their cars, the commonest first */
const COMMON = [[.8, .8, .79], [.8, .8, .79], [.02, .02, .022], [.02, .02, .022], [.13, .135, .14], [.13, .135, .14], [.4, .41, .42], [.4, .41, .42], [.03, .07, .2], [.3, .012, .014], [.05, .1, .07], [.28, .22, .15]];
const KIND = { cab: 'taxi', bus: 'bus', coach: 'bus', truck: 'truck', van: 'van', police: 'emergency', ambulance: 'emergency', fire: 'emergency' };
const traffic = (often = {}) => Object.entries(VEHICLES).map(([name, { size: [length, width, height, front, rear] }]) => ({ name, kind: KIND[name] ?? 'car', length, width, height, front, rear: -rear, often: often[name] ?? 0, shared: true }));
globalThis.GARAGE = { VEHICLES, PAINTS, open, picker, traffic, tint: look => COMMON[Math.floor(look * 997) % COMMON.length], fit(name) { const v = VEHICLES[name]; if (!v) throw Error(`no vehicle "${name}"; there are: ${Object.keys(VEHICLES).join(', ')}`); globalThis.CABPHYS.fit(v.drives, v.size); } };
})();
