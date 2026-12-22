/* The vehicle picker: nine small 3D models, each can be turned by dragging and picked with a click.
   One canvas lies over the whole grid and draws only while the settings are open. It uses the game's own car models and skins
   (loaded the first time the settings open) and the detailed car from concept.bin. */
(() => {
if (!globalThis.CAB) return;
const VERT = `#version 300 es
layout(location=0) in vec3 at; layout(location=1) in vec4 up; layout(location=2) in vec4 a; layout(location=3) in vec4 b;
uniform mat3 turn; uniform vec3 move, lens; uniform float back;   // lens: x scale, y scale, unused
out vec3 n, p, own; out vec2 uv; out float shade; flat out ivec2 part; out vec4 tone, fin;
void main() {
  own = at + move; p = turn * own; n = turn * up.xyz; uv = a.xy; tone = a; fin = b;
  part = ivec2(b.xy * 255. + .5); shade = b.z;
  vec3 e = p - vec3(0., lens.z, back); float near = 1., far = 200.;
  gl_Position = vec4(e.x * lens.x, e.y * lens.y, (e.z * (far + near) + 2. * far * near) / (near - far), -e.z);
}`;
const FRAG = `#version 300 es
precision highp float; precision highp sampler2DArray;
in vec3 n, p, own; in vec2 uv; in float shade; flat in ivec2 part; in vec4 tone, fin;
uniform sampler2DArray skins; uniform vec3 paint; uniform float back, high; uniform int kind; uniform vec2 foot;
out vec4 c;
vec3 room(vec3 r) {                                          // a plain studio: dark floor, bright ceiling panel, a strip on each side
  float y = r.y; vec3 k = mix(vec3(.05, .052, .056), vec3(.34, .37, .42), smoothstep(-.12, .5, y));
  k += vec3(1.5) * smoothstep(.62, .8, y) * smoothstep(.75, .55, abs(r.x + .1));
  return k + vec3(.8, .84, .9) * smoothstep(.1, .2, y) * smoothstep(.42, .32, y) * smoothstep(.45, .7, abs(r.x));
}
void main() {
  if (kind == 2) { vec2 q = abs(own.xz) / foot; float d = length(max(q - .55, 0.)) / .45; c = vec4(0., 0., 0., .5 * pow(1. - min(d, 1.), 1.6)); return; }
  vec3 N = normalize(n), V = normalize(vec3(0., high, back) - p); if (dot(N, V) < 0.) N = -N;
  vec3 base, glow = vec3(0.); float rough, metal = 0., coat = 0., dark, alpha = 1.;
  if (kind == 1) {
    int k = int(fin.z * 255. / 40. + .5);
    base = k == 1 ? paint : tone.rgb * tone.rgb; rough = fin.x; metal = fin.y; dark = tone.a; coat = k == 1 ? 1. : 0.;
    if (k == 2) glow = vec3(.35, .012, .006); if (k == 3) glow = vec3(.9);
  } else if (kind == 3) { base = vec3(.012); rough = .04; dark = 1.; coat = 1.; alpha = .55; }
  else {
    vec4 t = texture(skins, vec3(uv, float(part.x))); float own_ = clamp((1. - t.a) * 255. / 127., 0., 1.);
    if (part.y == 6 && own_ > .5) discard;
    base = mix(t.rgb, t.rgb * paint / .75, own_); rough = mix(.5, .16, own_); coat = own_; dark = shade;
    metal = own_ > .5 || part.y != 0 ? 0. : smoothstep(.42, .6, max(t.r, t.b)) * .55;
    if (part.y == 1) { base = vec3(.012, .014, .016); rough = .05; coat = 1.; }
    if (part.y == 2) { glow = t.rgb * .5; coat = 1.; } if (part.y == 3 || part.y == 4) { glow = t.rgb * .25; coat = 1.; }
    if (part.y == 5) base = own.x < 0. ? vec3(.45, .01, .01) : vec3(.01, .04, .5); if (part.y == 7) glow = t.rgb * .5;
  }
  vec3 L = normalize(vec3(-.5, .85, .6)), R = reflect(-V, N), H = normalize(L + V);
  float f = pow(1. - max(dot(N, V), 0.), 5.), ao = dark * .6 + .4;
  vec3 soft = mix(vec3(.16, .15, .145), vec3(.75, .8, .88), N.y * .5 + .5) + vec3(1.9, 1.8, 1.65) * max(dot(N, L), 0.);
  vec3 spec = mix(vec3(.04), base, metal), sky = mix(room(R), vec3(.4), rough * .8);
  vec3 o = base * (1. - metal) * soft * .62 + sky * mix(spec, vec3(1.), f * (1. - rough)) + pow(max(dot(N, H), 0.), mix(160., 8., rough)) * spec * 2.;
  float cf = coat * (.045 + .8 * f); vec3 gloss = room(R) * cf + coat * pow(max(dot(N, H), 0.), 240.);
  o = (o * (1. - cf) + gloss) * ao + glow; alpha = min(1., alpha + dot(gloss, vec3(.33)));
  o = (o * (2.51 * o + .03)) / (o * (2.43 * o + .59) + .14);
  c = vec4(pow(clamp(o, 0., 1.), vec3(1. / 2.2)) * alpha, alpha);
}`;
const linear = v => (v /= 255) <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4;
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
const START = 2.5, TILT = .2;                                // front corner towards you, seen a little from above

let canvas, gl, at = {}, skins, ready = null, models = {}, cells = [], running = false, last = 0;

function begin() {
  canvas = document.createElement('canvas'); canvas.setAttribute('aria-hidden', 'true');
  gl = canvas.getContext('webgl2', { alpha: true, antialias: true, premultipliedAlpha: true, powerPreference: 'low-power' });
  if (!gl) throw Error('no WebGL2 for the vehicle models');
  canvas.addEventListener('webglcontextlost', () => { gl = null; ready = null; models = {}; });
  const it = gl.createProgram();
  for (const [type, text] of [[gl.VERTEX_SHADER, VERT], [gl.FRAGMENT_SHADER, FRAG]]) {
    const s = gl.createShader(type); gl.shaderSource(s, text); gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(s));
    gl.attachShader(it, s);
  }
  gl.linkProgram(it); if (!gl.getProgramParameter(it, gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(it));
  gl.useProgram(it);
  for (const k of ['turn', 'move', 'lens', 'back', 'high', 'kind', 'paint', 'foot', 'skins']) at[k] = gl.getUniformLocation(it, k);
  gl.enable(gl.DEPTH_TEST); gl.enable(gl.SCISSOR_TEST); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
}
/* columns: [data, numbers per corner, whole numbers stand for 0..1] */
function mesh(index, ...columns) {
  const vao = gl.createVertexArray(); gl.bindVertexArray(vao);
  columns.forEach(([data, size], i) => {
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
    const type = data instanceof Float32Array ? gl.FLOAT : data instanceof Int8Array ? gl.BYTE : gl.UNSIGNED_BYTE;
    gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, size, type, type !== gl.FLOAT, 0, 0);
  });
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, index, gl.STATIC_DRAW);
  return { vao, count: index.length, move: [0, 0, 0] };
}
async function gameCars(ctx, lib, names) {
  const [cars, sheet] = await Promise.all([lib.cars(ctx), ctx.files.bytes('cars/skins.avif')]);
  const raw = { premultiplyAlpha: 'none', colorSpaceConversion: 'none' };
  const all = await createImageBitmap(new Blob([sheet], { type: 'image/avif' }), raw), side = all.width, high = all.height / 21;
  const used = [...new Set(names.flatMap(n => { const k = cars.get(n)[0].getAttribute('kind').array, s = new Set(); for (let i = 0; i < k.length; i += 4) s.add(k[i]); return [...s]; }))];
  const w = Math.min(512, side), h = Math.min(512, high);
  gl.bindTexture(gl.TEXTURE_2D_ARRAY, skins = gl.createTexture());
  gl.texStorage3D(gl.TEXTURE_2D_ARRAY, 1 + Math.floor(Math.log2(Math.max(w, h))), gl.SRGB8_ALPHA8, w, h, used.length);
  for (const [i, layer] of used.entries()) {
    const one = await createImageBitmap(all, 0, layer * high, side, high, { ...raw, resizeWidth: w, resizeHeight: h, resizeQuality: 'high' });
    gl.texSubImage3D(gl.TEXTURE_2D_ARRAY, 0, 0, 0, i, w, h, 1, gl.RGBA, gl.UNSIGNED_BYTE, one); one.close();
  }
  all.close(); gl.generateMipmap(gl.TEXTURE_2D_ARRAY); gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  for (const n of names) {
    const g = cars.get(n)[0], of = k => g.getAttribute(k).array, kind = of('kind').slice(), look = lib.look(n);
    for (let i = 0; i < kind.length; i += 4) kind[i] = used.indexOf(kind[i]);
    models[n] = { kind: 0, paint: () => [look >> 16 & 255, look >> 8 & 255, look & 255].map(linear), parts: [mesh(g.getIndex().array, [of('position'), 3], [of('normal'), 4], [of('uv'), 2], [kind, 4])] };
  }
}
async function detailedCar(X) {
  const { head, pack } = await X.concept(), parts = [];
  const add = (node, clear, move) => {
    const g = pack(head.chunks.filter(c => c.node === node && (c.mat === 'Glass') === clear)), up = new Int8Array(g.up.length / 3 * 4);
    for (let i = 0; i < g.up.length / 3; i++) for (let j = 0; j < 3; j++) up[i * 4 + j] = Math.round(g.up[i * 3 + j] * 127);
    parts.push({ ...mesh(g.index, [g.at, 3], [up, 4], [g.tone, 4], [g.finish, 4]), move, clear });
  };
  add('body', false, [0, 0, 0]); for (const [k, hub] of Object.entries(head.hubs)) add(k, false, hub.at); add('body', true, [0, 0, 0]);
  models.gt = { kind: 1, paint: () => X.colour(), parts };
}

let ground;
function draw(cell, box, dpr) {
  const m = models[cell.name], r = cell.button.getBoundingClientRect(), [length, width, height] = cell.size;
  if (!m || !r.width) return;
  const x = Math.round((r.left - box.left) * dpr), w = Math.round(r.width * dpr), h = Math.round((r.height - 20) * dpr), y = Math.round((box.bottom - r.bottom + 20) * dpr);
  gl.viewport(x, y, w, h); gl.scissor(x, y, w, h);
  const reach = Math.hypot(length, width) / 2, fit = Math.max(reach / (w / h), height * .66), lens = 4.6, back = fit * lens + width / 2;
  const cy = Math.cos(cell.yaw), sy = Math.sin(cell.yaw), cp = Math.cos(cell.tilt), sp = Math.sin(cell.tilt);
  gl.uniformMatrix3fv(at.turn, false, [cy, sy * sp, -sy * cp, 0, cp, sp, sy, -cy * sp, cy * cp]);
  gl.uniform1f(at.back, back); gl.uniform1f(at.high, height * .46); gl.uniform3f(at.lens, lens * h / w, lens, height * .46 * cp);
  gl.uniform3fv(at.paint, m.paint());
  gl.depthMask(false); gl.uniform1i(at.kind, 2); gl.uniform2f(at.foot, width * .72, length * .58);
  gl.uniform3f(at.move, 0, 0, 0); gl.bindVertexArray(ground.vao); gl.drawElements(gl.TRIANGLES, 6, gl.UNSIGNED_INT, 0);
  for (const p of m.parts) {
    gl.depthMask(!p.clear); gl.uniform1i(at.kind, p.clear ? 3 : m.kind); gl.uniform3fv(at.move, p.move);
    gl.bindVertexArray(p.vao); gl.drawElements(gl.TRIANGLES, p.count, gl.UNSIGNED_INT, 0);
  }
  gl.depthMask(true);
}
function frame(now) {
  if (!gl || !canvas.isConnected || !canvas.offsetParent) { running = false; return; }
  requestAnimationFrame(frame);
  const past = Math.min(.05, (now - last) / 1000), box = canvas.getBoundingClientRect(), dpr = Math.min(2, devicePixelRatio || 1); last = now;
  const w = Math.round(box.width * dpr), h = Math.round(box.height * dpr);
  let changed = canvas.width !== w || canvas.height !== h;
  if (changed) { canvas.width = w; canvas.height = h; }
  for (const c of cells) {
    if (!c.held) {
      if (Math.abs(c.spin) > .02) { c.yaw += c.spin * past; c.spin *= Math.exp(-3 * past); }        // a flick keeps turning for a moment
      else if (c.chosen() && !calm) c.yaw += .45 * past;
    }
    const seen = [c.yaw, c.tilt, !!models[c.name], models[c.name]?.paint()].join(); if (seen !== c.seen) { c.seen = seen; changed = true; }
  }
  if (!changed) return;
  gl.disable(gl.SCISSOR_TEST); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT); gl.enable(gl.SCISSOR_TEST);
  for (const c of cells) draw(c, box, dpr);
}

/* vehicles: { name: { label, size } }; gives the grid to put on the page */
CABX.picker = (ctx, lib, vehicles, chosen, pick, redraw) => {
  const grid = document.createElement('div'); grid.className = 'cab-cars'; grid.setAttribute('role', 'radiogroup'); grid.setAttribute('aria-label', 'Vehicle');
  const before = Object.fromEntries(cells.map(c => [c.name, c]));
  cells = Object.entries(vehicles).map(([name, v]) => {
    const button = document.createElement('button'), text = document.createElement('span');
    text.textContent = v.label; button.type = 'button'; button.setAttribute('role', 'radio'); button.title = 'Drag to turn'; button.append(text); grid.append(button);
    const c = { name, button, size: v.size, yaw: before[name]?.yaw ?? START, tilt: before[name]?.tilt ?? TILT, spin: 0, held: false, chosen: () => chosen() === name };
    let x, y, t, far = 0;
    button.onpointerdown = e => { if (e.button) return; c.held = true; c.spin = 0; far = 0; x = e.clientX; y = e.clientY; t = e.timeStamp; button.setPointerCapture(e.pointerId); };
    button.onpointermove = e => {
      if (!c.held) return;
      const dx = e.clientX - x, dy = e.clientY - y, past = Math.max(.004, (e.timeStamp - t) / 1000); x = e.clientX; y = e.clientY; t = e.timeStamp;
      far += Math.abs(dx) + Math.abs(dy); if (far < 5) return;
      c.yaw += dx * .012; c.tilt = Math.min(1.2, Math.max(-.05, c.tilt + dy * .008)); c.spin = c.spin * .6 + dx * .012 / past * .4;
    };
    button.onpointerup = button.onpointercancel = e => { if (e.timeStamp - t > 80) c.spin = 0; c.held = false; };
    button.onclick = () => { if (far >= 5) { far = 0; return; } pick(name); };       // a drag is not a click
    redraw.push(() => button.setAttribute('aria-checked', String(chosen() === name)));
    return c;
  });
  /* arrow keys walk the grid; at its edges the game's menu takes over */
  grid.onkeydown = e => {
    const i = cells.findIndex(c => c.button === document.activeElement), across = getComputedStyle(grid).gridTemplateColumns.split(' ').length;
    const to = { ArrowLeft: i % across ? i - 1 : -1, ArrowRight: i + 1, ArrowUp: i - across, ArrowDown: i + across }[e.key];
    if (i < 0 || !cells[to]) return;
    e.preventDefault(); e.stopPropagation(); cells[to].button.focus();
  };
  ready ??= (async () => {
    begin(); ground = mesh(new Uint32Array([0, 1, 2, 0, 2, 3]), [new Float32Array([-9, .01, -9, 9, .01, -9, 9, .01, 9, -9, .01, 9]), 3], [new Int8Array([0, 127, 0, 0, 0, 127, 0, 0, 0, 127, 0, 0, 0, 127, 0, 0]), 4], [new Uint8Array(16), 4], [new Uint8Array(16), 4]);
    const failed = e => console.error('a vehicle model did not load', e);
    detailedCar(CABX).catch(failed); gameCars(ctx, lib, Object.keys(vehicles).filter(n => n !== 'gt')).catch(failed);
  })().catch(e => console.error('the vehicle models cannot be drawn here', e));
  if (canvas && gl) grid.append(canvas);
  if (!running && gl) { running = true; last = performance.now(); requestAnimationFrame(frame); }
  return grid;
};
})();
