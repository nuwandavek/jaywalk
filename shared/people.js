/* People every city can use: 26 figures (shared/people/, Microsoft Rocketbox, MIT) that walk, stand, sit, talk and look at their phone.
     GUESTS.open(kit) -> { begin(), add(who, state) }     all of them, once per picture
     who     { figure, look }: GUESTS.pick(look, woman) chooses one; look = 0..1, the same number is always the same person
     state   { at, yaw, clip, phase, scale, pitch, lean, away }     clip: one of `clips`; phase 0..1 within it
     kit     the garage's kit, and { DataTexture, vec4, view (camera view matrix), face (front or back), colours, light (what a surface sends out) }
   They look along +z in the file and are turned to look along -z here, like everything else in shared/. */
(() => {
'use strict';
const NEAR = 14, FAR = 125;                                             // metres: in detail up to NEAR, nobody beyond FAR
const TOPS = [0x2b2b2f, 0x4c5a6b, 0x6e2c2c, 0x37503f, 0x8a7a5c, 0x23324d, 0x9a9a96, 0x5b4636, 0xb9b2a4, 0x31424a], BOTTOMS = [0x2b3950, 0x3d4d68, 0x1f2126, 0x55514b, 0x222a3a, 0x3a3a3a];
const linear = v => (v /= 255) <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4, rgb = h => [linear(h >> 16 & 255), linear(h >> 8 & 255), linear(h & 255)];
const WOMEN = ['Female_Adult_04', 'Female_Adult_05', 'Female_Adult_07', 'Female_Adult_09', 'Female_Adult_14', 'Business_Female_01', 'Business_Female_02', 'Sports_Female_02', 'Female_Adult_13', 'Female_Adult_06'];
const MEN = ['Male_Adult_03', 'Male_Adult_04', 'Male_Adult_05', 'Male_Adult_07', 'Male_Adult_10', 'Male_Adult_12', 'Male_Adult_18', 'Male_Adult_20', 'Delivery_Male_01', 'Wood_Male_01', 'Male_Adult_14', 'Business_Male_07'];
const digit = (look, n) => (look * 7919 * (n + 1) + n * .37) % 1;
const pick = (look, woman) => { const list = woman ? WOMEN : MEN; return list[Math.floor(digit(look, 1) * list.length)]; };
const half = v => { const s = v < 0 ? 0x8000 : 0; v = Math.abs(v); if (v < 6.1e-5) return s | Math.round(v * 16777216); let e = Math.floor(Math.log2(v)), m = Math.round((v / 2 ** e - 1) * 1024); if (m === 1024) { m = 0; e++; } return s | e + 15 << 10 | m; };

async function open(kit) {
  const { Group, Mesh, Geometry, Attribute, Physical, Color, Texture, DataTexture, uniform, attribute, vec3, vec4, float, sample, view, face, scene } = kit;
  const get = async name => { const r = await fetch('cab/' + name); if (!r.ok) throw Error(`${name}: ${r.status}`); return r; };
  const picture = async (name, colour) => { const t = new Texture(await createImageBitmap(await (await get(name)).blob(), { premultiplyAlpha: 'none', colorSpaceConversion: 'none' })); Object.assign(t, { colorSpace: colour ? 'srgb' : '', flipY: false, premultiplyAlpha: false, anisotropy: 4, needsUpdate: true }); return t; };
  const [raw, colours, mask] = await Promise.all([get('people.bin').then(r => new Response(r.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer()), picture('people_colour.webp', true), picture('people_mask.webp')]);
  const size = new DataView(raw).getUint32(0, true), head = JSON.parse(new TextDecoder().decode(new Uint8Array(raw, 4, size))), base = 4 + size;

  /* the movements, as a picture: a column for each moment, three lines (a matrix) for each bone; the graphics card reads between the columns */
  const rigs = Object.values(head.rigs), wide = Math.max(...rigs.map(r => r.cols)), tall = rigs.reduce((n, r) => n + r.bones * 3, 0), cells = new Uint16Array(wide * tall * 4); let line = 0;
  for (const rig of rigs) {
    const { bones, cols } = rig, move = new Int16Array(raw, base + rig.move, bones * 7 * cols); rig.line = line;
    for (let b = 0; b < bones; b++) for (let c = 0; c < cols; c++) {
      const v = k => move[(b * 7 + k) * cols + c] / 32767, n = Math.hypot(v(0), v(1), v(2), v(3)) || 1, x = v(0) / n, y = v(1) / n, z = v(2) / n, w = v(3) / n;
      [[1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w), v(4) * 4], [2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w), v(5) * 4], [2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y), v(6) * 4]]
        .forEach((row, k) => row.forEach((q, i) => { cells[((line + b * 3 + k) * wide + c) * 4 + i] = half(q); }));
    }
    line += bones * 3;
  }
  const moves = new DataTexture(cells, wide, tall, 1023, 1016); Object.assign(moves, { minFilter: 1006, magFilter: 1006, wrapS: 1001, wrapT: 1001, generateMipmaps: false, flipY: false, needsUpdate: true });      // rgba, half floats, linear

  const of = (key, first) => uniform(first).onObjectUpdate(({ object }) => object.userData.state[key]);
  const look = (() => {
    const m = new Physical(), bone = attribute('bone', 'vec4'), weight = attribute('weight', 'vec4'), column = of('column', 0).add(.5).div(wide), first = of('line', 0);
    const row = k => ['x', 'y', 'z', 'w'].map(i => sample(moves, vec3(column, first.add(bone[i].mul(3)).add(k + .5).div(tall), 0).xy).level(float(0)).mul(weight[i])).reduce((a, b) => a.add(b));
    const rows = [0, 1, 2].map(row), p = attribute('position', 'vec3'), n = attribute('normal', 'vec3'), cos = of('cos', 1), sin = of('sin', 0);
    m.positionNode = vec3(...rows.map(r => r.xyz.dot(p).add(r.w)));
    const turned = vec3(...rows.map(r => r.xyz.dot(n))).toVarying();
    m.normalNode = view.mul(vec4(turned.x.mul(cos).add(turned.z.mul(sin)), turned.y, turned.z.mul(cos).sub(turned.x.mul(sin)), 0)).xyz.normalize().mul(face);
    const at = attribute('uv', 'vec2'), t = sample(colours, at), k = sample(mask, at), dye = (a, tint) => a.mul(k[tint].oneMinus().add(of(tint, new Color()).mul(k[tint].div(.4))));      // what can be dyed is grey in the picture, .4 bright
    m.colorNode = dye(dye(dye(t.xyz, 'x'), 'y'), 'z'); m.opacityNode = t.w; m.alphaTest = .42; m.side = 2; m.roughnessNode = float(.88); m.metalnessNode = float(0);
    m.name = 'guests'; return m;
  })();

  const shapes = {};
  function shape(name, level) {
    const key = name + level; if (shapes[key]) return shapes[key];
    const d = head.figures[name].levels[level], g = new Geometry(), { n } = d, pos = new Int16Array(raw, base + d.pos, n * 3), nor = new Int8Array(raw, base + d.nor, n * 2), normal = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { let x = nor[i * 2] / 127, y = nor[i * 2 + 1] / 127; const z = 1 - Math.abs(x) - Math.abs(y); if (z < 0) [x, y] = [(1 - Math.abs(y)) * (x >= 0 ? 1 : -1), (1 - Math.abs(x)) * (y >= 0 ? 1 : -1)]; const l = Math.hypot(x, y, z) || 1; normal.set([x / l, y / l, z / l], i * 3); }
    g.setAttribute('position', new Attribute(Float32Array.from(pos, v => v / 8000), 3)); g.setAttribute('normal', new Attribute(normal, 3)); g.setAttribute('uv', new Attribute(Float32Array.from(new Uint16Array(raw, base + d.uv, n * 2), v => v / 65535), 2));
    g.setAttribute('bone', new Attribute(Float32Array.from(new Uint8Array(raw, base + d.bone, n * 4)), 4)); g.setAttribute('weight', new Attribute(Float32Array.from(new Uint8Array(raw, base + d.wgt, n * 4), v => v / 255), 4));
    g.setIndex(new Attribute(new Uint16Array(raw, base + d.idx, d.corners), 1)); g.computeBoundingSphere(); return shapes[key] = g;
  }
  const spare = {}; let out = [];
  function build(name, level) {
    const mesh = new Mesh(shape(name, level), look), root = new Group(), state = { column: 0, line: 0, cos: 1, sin: 0, x: new Color(), y: new Color(), z: new Color() };
    root.name = 'guest.' + name; root.rotation.order = 'YXZ'; mesh.userData.state = state; mesh.castShadow = mesh.receiveShadow = true; mesh.frustumCulled = false; kit.layers?.(mesh, true); root.add(mesh); scene.add(root);
    return { root, state, key: name + level };
  }
  const dyes = {};
  const dye = ({ figure, look }) => dyes[figure + look] ??= (own => [digit(look, 2) < .35 ? own.top : rgb(TOPS[Math.floor(digit(look, 3) * TOPS.length)]), digit(look, 4) < .45 ? own.bottom : rgb(BOTTOMS[Math.floor(digit(look, 5) * BOTTOMS.length)]), own.hair].map(c => c ?? [.4, .4, .4]))(head.figures[figure].own);
  return {
    begin() { for (const p of out) { p.root.visible = false; (spare[p.key] ??= []).push(p); } out = []; },
    add(who, { at, yaw, clip = 'idle', phase = 0, scale = 1, pitch = 0, lean = 0, away = 0 }) {
      if (away > FAR) return;
      const rig = head.rigs[head.figures[who.figure].rig], [start, frames] = rig.clips[clip] ?? rig.clips.idle, level = away < NEAR ? 0 : 1, p = spare[who.figure + level]?.pop() ?? build(who.figure, level), s = p.state;
      s.column = start + (phase % 1 + 1) % 1 * frames; s.line = rig.line; s.cos = Math.cos(Math.PI - yaw); s.sin = Math.sin(Math.PI - yaw); const tints = dye(who); s.x.setRGB(...tints[0]); s.y.setRGB(...tints[1]); s.z.setRGB(...tints[2]);
      p.root.position.set(at.x, at.y, at.z); p.root.rotation.set(-pitch, Math.PI - yaw, lean); p.root.scale.set(scale, scale, scale); p.root.visible = true; out.push(p);
    },
    clip: (figure, name) => { const [, frames, dist, time] = head.rigs[head.figures[figure].rig].clips[name]; return { frames, dist, time }; },
  };
}
globalThis.GUESTS = { open, pick, digit };
})();
