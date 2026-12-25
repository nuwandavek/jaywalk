/* Pictures at a quarter of their graphics memory, just as sharp. For every city that draws with three.js on WebGPU.
   The files are small, but on the graphics card a picture is unpacked: 4 bytes a pixel. Graphics cards can also read squeezed pictures (BC7: 1 byte a pixel),
   so once a picture has arrived, the card squeezes it itself and the big one is let go. A picture that would suffer stays as it is.

 const s = SQUEEZE(renderer, patience);   from now on every picture with smaller copies (mipmaps) that is worth it, once nobody has written to it for so many
                                            milliseconds; also those that are there already, where three.js knows them. The work is done bit by bit
   await s.done()                 finish now, before a drive starts;      s.idle: nothing left to do?      s.report = [{ name, size, was, now, noise }]: megabytes, and decibels (above 40: no eye sees it) */
(() => {
'use strict';
const LEAST = 1.3e6, LATER = 1500, WORK = 5e6, FINE = 36;     // bytes; ms until the big one goes; pixels a frame; decibels
const KIND = { 'rgba8unorm': 'bc7-rgba-unorm', 'rgba8unorm-srgb': 'bc7-rgba-unorm-srgb' };
const clock = performance.now.bind(performance);                          // the real one: a bench may hold the page's
const up = (n, to) => Math.ceil(n / to) * to;

/* A block is 4 x 4 pixels in 16 bytes. Two ways to write one are tried and the better one is taken: "mode 6" puts all four channels on one line with 16 steps;
   "mode 5" gives one channel (alpha, or any other: "turn") a line of its own, with 4 steps each. */
const CODE = `
struct Job { wide: u32, tall: u32, stride: u32, blocks: u32, row: u32, out: u32, rows: u32, at: u32 }
@group(0) @binding(0) var<uniform> job: Job;
@group(0) @binding(1) var<storage, read> from_: array<u32>;
@group(0) @binding(2) var<storage, read_write> to_: array<u32>;
@group(0) @binding(3) var<storage, read_write> sum: array<atomic<u32>>;
var<private> px: array<vec4f, 16>;
var<private> bits: array<u32, 4>;
var<private> pos: u32;
fn put(v: u32, n: u32) {
  let w = pos >> 5u; let s = pos & 31u; bits[w] |= v << s;
  if (s + n > 32u) { bits[w + 1u] |= v >> (32u - s); }
  pos += n;
}
const W4 = array<f32, 16>(0., 4., 9., 13., 17., 21., 26., 30., 34., 38., 43., 47., 51., 55., 60., 64.);
const W2 = array<f32, 4>(0., 21., 43., 64.);
struct Line { a: vec4f, b: vec4f }
/* the line through the colours: the direction in which they differ most. mask: which channels count */
fn line(mask: vec4f) -> Line {
  var mid = vec4f(0.); for (var i = 0; i < 16; i++) { mid += px[i]; } mid /= 16.;
  var c0 = vec4f(0.); var c1 = vec4f(0.); var c2 = vec4f(0.); var c3 = vec4f(0.);
  for (var i = 0; i < 16; i++) { let d = (px[i] - mid) * mask; c0 += d * d.x; c1 += d * d.y; c2 += d * d.z; c3 += d * d.w; }
  let m = mat4x4f(c0, c1, c2, c3); let big = vec4f(c0.x, c1.y, c2.z, c3.w); let most = max(max(big.x, big.y), max(big.z, big.w));
  var v = select(select(select(c3, c2, big.z == most), c1, big.y == most), c0, big.x == most);
  if (most < .001) { return Line(mid, mid); }
  for (var k = 0; k < 6; k++) { v = v / max(length(v), 1e-9); v = m * v; }
  v = v / max(length(v), 1e-9);
  var lo = 1e9; var hi = -1e9; for (var i = 0; i < 16; i++) { let t = dot((px[i] - mid) * mask, v); lo = min(lo, t); hi = max(hi, t); }
  return Line(clamp(mid + v * lo, vec4f(0.), vec4f(255.)), clamp(mid + v * hi, vec4f(0.), vec4f(255.)));
}
var<private> step4: array<u32, 16>;
var<private> best4: array<u32, 16>;
fn mix6(a: vec4f, b: vec4f, w: f32) -> vec4f { return floor(((64. - w) * a + w * b + 32.) / 64.); }
fn choose6(a: vec4f, b: vec4f) -> f32 {
  let d = b - a; let l = max(dot(d, d), 1e-9); var e = 0.;
  for (var i = 0; i < 16; i++) {
    let t = i32(round(clamp(dot(px[i] - a, d) / l, 0., 1.) * 15.)); var least = 1e9;
    for (var k = max(t - 1, 0); k <= min(t + 1, 15); k++) { let q = px[i] - mix6(a, b, W4[k]); let f = dot(q, q); if (f < least) { least = f; step4[i] = u32(k); } }
    e += least;
  }
  return e;
}
/* the ends that fit the chosen steps best */
fn fit6() -> Line {
  var aa = 0.; var ab = 0.; var bb = 0.; var pa = vec4f(0.); var pb = vec4f(0.);
  for (var i = 0; i < 16; i++) { let w = W4[step4[i]] / 64.; let u = 1. - w; aa += u * u; ab += u * w; bb += w * w; pa += px[i] * u; pb += px[i] * w; }
  let det = aa * bb - ab * ab; if (abs(det) < 1e-4) { return Line(px[0], px[0]); }
  return Line(clamp((pa * bb - pb * ab) / det, vec4f(0.), vec4f(255.)), clamp((pb * aa - pa * ab) / det, vec4f(0.), vec4f(255.)));
}
fn odd(v: vec4f, p: f32) -> vec4f { return clamp(round((v - p) / 2.), vec4f(0.), vec4f(127.)) * 2. + p; }
struct Two { a: vec4f, b: vec4f, e: f32 }
fn axis2(v: array<f32, 16>, way: ptr<function, array<u32, 16>>) -> vec3f {       // one channel on its own: 8 bits, 4 steps
  var lo = 255.; var hi = 0.; for (var i = 0; i < 16; i++) { lo = min(lo, v[i]); hi = max(hi, v[i]); }
  var e = 0.; for (var i = 0; i < 16; i++) { var least = 1e9; for (var k = 0; k < 4; k++) { let q = v[i] - floor(((64. - W2[k]) * lo + W2[k] * hi + 32.) / 64.); if (q * q < least) { least = q * q; (*way)[i] = u32(k); } } e += least; }
  return vec3f(lo, hi, e);
}
fn seven(v: vec4f) -> vec4f { let q = clamp(round(v * 127. / 255.), vec4f(0.), vec4f(127.)); return q * 2. + floor(q / 64.); }
@compute @workgroup_size(8, 8) fn main(@builtin(global_invocation_id) id: vec3u) {
  if (id.x >= job.blocks || id.y >= job.rows) { return; }
  for (var i = 0u; i < 16u; i++) { let x = min(id.x * 4u + (i & 3u), job.wide - 1u); let y = min(id.y * 4u + (i >> 2u), job.tall - 1u); px[i] = round(unpack4x8unorm(from_[y * job.stride + x]) * 255.); }
  /* one line for everything */
  var l = line(vec4f(1.)); var best = Two(vec4f(0.), vec4f(0.), 1e18);
  for (var go = 0; go < 3; go++) {
    for (var p = 0; p < 4; p++) {
      let a = odd(l.a, f32(p & 1)); let b = odd(l.b, f32(p >> 1)); let e = choose6(a, b);
      if (e < best.e) { best = Two(a, b, e); best4 = step4; }
    }
    if (best.e < 1.) { break; }
    step4 = best4; l = fit6();
  }
  /* one channel apart */
  var turn = 0u; var five = 1e18; var fa = vec4f(0.); var fb = vec4f(0.); var ways: array<u32, 16>; var alone: array<u32, 16>; var ends = vec2f(0.);
  if (best.e > 24.) {
    let all = px;
    for (var r = 0u; r < 4u; r++) {
      var own: array<f32, 16>; for (var i = 0; i < 16; i++) { var q = all[i]; if (r == 1u) { q = q.wyzx; } else if (r == 2u) { q = q.xwzy; } else if (r == 3u) { q = q.xywz; } own[i] = q.w; px[i] = vec4f(q.xyz, 0.); }
      var w1: array<u32, 16>; let one = axis2(own, &w1); if (one.z >= min(five, best.e)) { continue; }
      var m = line(vec4f(1., 1., 1., 0.));
      for (var go = 0; go < 2; go++) {
        let a = seven(m.a); let b = seven(m.b); var w3: array<u32, 16>; var e = one.z; var aa = 0.; var ab = 0.; var bb = 0.; var pa = vec4f(0.); var pb = vec4f(0.);
        for (var i = 0; i < 16; i++) {
          var least = 1e9; for (var k = 0; k < 4; k++) { let q = (px[i] - mix6(a, b, W2[k])).xyz; let f = dot(q, q); if (f < least) { least = f; w3[i] = u32(k); } } e += least;
          let w = W2[w3[i]] / 64.; let u = 1. - w; aa += u * u; ab += u * w; bb += w * w; pa += px[i] * u; pb += px[i] * w;
        }
        if (e < five) { five = e; turn = r; fa = a; fb = b; ways = w3; alone = w1; ends = one.xy; }
        let det = aa * bb - ab * ab; if (abs(det) < 1e-4) { break; }
        m = Line(clamp((pa * bb - pb * ab) / det, vec4f(0.), vec4f(255.)), clamp((pb * aa - pa * ab) / det, vec4f(0.), vec4f(255.)));
      }
    }
    px = all;
  }
  bits = array<u32, 4>(0u, 0u, 0u, 0u); pos = 0u;
  if (five < best.e) {
    if (ways[0] > 1u) { let t = fa; fa = fb; fb = t; for (var i = 0; i < 16; i++) { ways[i] = 3u - ways[i]; } }
    if (alone[0] > 1u) { ends = ends.yx; for (var i = 0; i < 16; i++) { alone[i] = 3u - alone[i]; } }
    put(32u, 6u); put(turn, 2u);
    for (var c = 0; c < 3; c++) { put(u32(fa[c]) >> 1u, 7u); put(u32(fb[c]) >> 1u, 7u); }
    put(u32(ends.x), 8u); put(u32(ends.y), 8u);
    for (var i = 0; i < 16; i++) { put(ways[i], select(2u, 1u, i == 0)); }
    for (var i = 0; i < 16; i++) { put(alone[i], select(2u, 1u, i == 0)); }
  } else {
    var a = best.a; var b = best.b;
    if (best4[0] > 7u) { let t = a; a = b; b = t; for (var i = 0; i < 16; i++) { best4[i] = 15u - best4[i]; } }
    put(64u, 7u);
    for (var c = 0; c < 4; c++) { put(u32(a[c]) >> 1u, 7u); put(u32(b[c]) >> 1u, 7u); }
    put(u32(a.x) & 1u, 1u); put(u32(b.x) & 1u, 1u);
    for (var i = 0; i < 16; i++) { put(best4[i], select(4u, 3u, i == 0)); }
  }
  let o = job.at + id.y * job.out + id.x * 4u; for (var i = 0u; i < 4u; i++) { to_[o + i] = bits[i]; }
  atomicAdd(&sum[id.x & 63u], u32(min(min(best.e, five) / 16., 6e4)));
}`;

globalThis.SQUEEZE = (renderer, patience = 1200) => {
  const back = renderer.backend, device = back?.isWebGPUBackend && back.device, S = { report: [], idle: true, step() {}, async done() {}, off: !device || !device.features.has('texture-compression-bc') };
  if (S.off || !renderer._textures) return S;
  const wait = new Map(), big = new WeakMap(), whole = new WeakSet(), gone = []; let pipe = null, job = null, work = WORK;
  const fits = t => t && !(t.isRenderTargetTexture || t.isStorageTexture || t.isFramebufferTexture || t.isCubeTexture || t.isCompressedTexture || t.isDepthTexture || t.isVideoTexture || t.isExternalTexture || t.is3DTexture || t.isData3DTexture || whole.has(t));
  const worth = (t, p = back.get(t).texture) => p && KIND[p.format] && p.dimension === '2d' && p.mipLevelCount > 3 && p.width % 4 === 0 && p.height % 4 === 0 && p.width * p.height * p.depthOrArrayLayers * 4 >= LEAST && t.magFilter !== 1003;      // 1003: shown pixel by pixel, so they may be numbers
  const ask = t => { if (fits(t) && worth(t)) { wait.set(t, clock()); S.idle = false; } };
  const forget = (data, texture) => { for (const k in data) if (k.startsWith('view-')) delete data[k]; data.texture = texture; };       // three.js keeps its views of a picture under these names
  const renew = t => { const k = renderer._textures.get(t); t.version++; k.version = k.generation = t.version; renderer.era = (renderer.era | 0) + 1; };
  const { generateMipmaps, updateTexture, destroyTexture } = back;
  back.generateMipmaps = function (t, ...rest) { generateMipmaps.call(this, t, ...rest); ask(t); };
  /* somebody writes to a squeezed picture: give it its big one back first, for good */
  back.updateTexture = function (t, ...rest) {
    if (t.closed) return;
    if (job?.t === t) stop();
    if (big.has(t) && !t.shed) {
      const data = this.get(t); gone.push({ texture: data.texture, at: clock() }); forget(data, device.createTexture(big.get(t))); data.format = big.get(t).format; data.textureDescriptorGPU = big.get(t);
      big.delete(t); whole.add(t); t.clearLayerUpdates?.(); renderer._textures.get(t).generation = -t.version - 1; renderer.era = (renderer.era | 0) + 1;
    }
    return updateTexture.call(this, t, ...rest);
  };
  back.destroyTexture = function (t, ...rest) { wait.delete(t); if (job?.t === t) stop(); return destroyTexture.call(this, t, ...rest); };
  for (const r of renderer._textures._tracked ?? []) { const t = r.deref(); if (t?.isTexture) ask(t); }

  const buffer = (size, usage) => device.createBuffer({ label: 'squeeze', size, usage });
  function begin(t) {
    const data = back.get(t), from = data.texture, kind = KIND[from?.format]; if (!fits(t) || !worth(t) || t.layerUpdates?.size) return null;
    const { width, height, depthOrArrayLayers: layers, mipLevelCount: levels } = from;
    const to = device.createTexture({ label: from.label, size: [width, height, layers], mipLevelCount: levels, format: kind, usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST | GPUTextureUsage.COPY_SRC });
    const parts = []; for (let layer = 0; layer < layers; layer++) for (let mip = 0; mip < levels; mip++) { const w = Math.max(1, width >> mip), h = Math.max(1, height >> mip); for (let y = 0; y < h; y += 512) parts.push({ layer, mip, w, y, h: Math.min(512, h - y) }); }
    const sum = buffer(256, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC), room = up(width * 4, 256) * Math.min(512, height), space = up(width * 4, 256) * Math.min(128, Math.ceil(height / 4));
    return { t, data, from, to, parts, at: 0, sum, a: buffer(room, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST), b: buffer(space, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC) };
  }
  function stop() { const j = job; job = null; if (!j) return; j.to.destroy(); for (const b of [j.sum, j.a, j.b]) b.destroy(); }
  function some(j) {
    const code = device.createCommandEncoder(), small = [];
    for (let left = work; left > 0 && j.at < j.parts.length; j.at++) {
      const { layer, mip, w, y, h } = j.parts[j.at], stride = up(w * 4, 256), blocks = Math.ceil(w / 4), rows = Math.ceil(h / 4), out = up(blocks * 16, 256); left -= w * h + 2e4;
      code.copyTextureToBuffer({ texture: j.from, mipLevel: mip, origin: [0, y, layer] }, { buffer: j.a, bytesPerRow: stride, rowsPerImage: h }, [w, h, 1]);
      const u = device.createBuffer({ size: 32, usage: GPUBufferUsage.UNIFORM, mappedAtCreation: true }); new Uint32Array(u.getMappedRange()).set([w, h, stride / 4, blocks, 0, out / 4, rows, 0]); u.unmap(); small.push(u);
      const pass = code.beginComputePass(); pass.setPipeline(pipe); pass.setBindGroup(0, device.createBindGroup({ layout: pipe.getBindGroupLayout(0), entries: [u, j.a, j.b, j.sum].map((buffer, binding) => ({ binding, resource: { buffer } })) }));
      pass.dispatchWorkgroups(Math.ceil(blocks / 8), Math.ceil(rows / 8)); pass.end();
      code.copyBufferToTexture({ buffer: j.b, bytesPerRow: out, rowsPerImage: rows }, { texture: j.to, mipLevel: mip, origin: [0, y, layer] }, [blocks * 4, rows * 4, 1]);
    }
    device.queue.submit([code.finish()]); for (const u of small) u.destroy();
  }
  /* how far off is it, all in all? */
  async function judge(j) {
    j.judged = true; const read = buffer(256, GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST), code = device.createCommandEncoder(); code.copyBufferToBuffer(j.sum, 0, read, 0, 256); device.queue.submit([code.finish()]);
    await read.mapAsync(GPUMapMode.READ); const off = new Uint32Array(read.getMappedRange()).reduce((a, b) => a + b, 0); read.destroy(); if (job !== j) return;
    const count = j.parts.reduce((n, p) => n + Math.ceil(p.w / 4) * Math.ceil(p.h / 4), 0), noise = 10 * Math.log10(65025 * 4 / Math.max(off / count, .01)), was = j.parts.reduce((n, p) => n + p.w * p.h * 4, 0) / 1e6;
    const good = noise >= FINE; S.report.push({ name: j.t.name || j.t.image?.src || '', size: [j.from.width, j.from.height, j.from.depthOrArrayLayers].join('x'), was: Math.round(was), now: Math.round(good ? was / 4 : was), noise: Math.round(noise * 10) / 10 });
    if (good) { gone.push({ texture: j.from, at: clock() }); big.set(j.t, j.data.textureDescriptorGPU); forget(j.data, j.to); j.to = { destroy() {} };
      const image = j.t.image; if (image instanceof ImageBitmap) { const { width, height } = image; image.close(); j.t.source.data = { width, height }; j.t.closed = true; }      // nor does the page need it any more
      renew(j.t); } else whole.add(j.t);
    stop();
  }
  S.step = () => {
    const now = clock(); while (gone.length && now - gone[0].at > LATER) gone.shift().texture.destroy();
    if (!pipe) { if (pipe === null && wait.size) { pipe = undefined; device.createComputePipelineAsync({ label: 'squeeze', layout: 'auto', compute: { module: device.createShaderModule({ code: CODE }), entryPoint: 'main' } }).then(p => { pipe = p; }, e => { console.error('pictures stay big:', e); wait.clear(); }); } }
    else if (job) { if (job.at < job.parts.length) some(job); else if (!job.judged) judge(job).catch(e => { console.error('a picture stays big:', e); stop(); }); }
    else for (const [t, since] of wait) if (now - since > patience) { wait.delete(t); if (job = begin(t)) break; }
    S.idle = !job && !wait.size;
  };
  setInterval(S.step, 16);
  /* nobody is watching: all of it, now */
  S.done = async () => { work = 6e7; while (!S.idle) { S.step(); await new Promise(f => setTimeout(f, 1)); } work = WORK; };
  return S;
};
})();
