
import{t as e}from"./rolldown-runtime-7wO0g93q.js";var t,n,r,i,a,o,s,c,l,u,d,f,p,m,h,g,_;function v(){return(v=e((()=>{t=`
struct Spot { rect: vec4f, pick: vec4u }
// how: bottom row first, colour averaged as light, colour weighed by cover, parts that go on at their other side
struct Order { spots: array<Spot, 4>, how: vec4u }
@group(0) @binding(0) var<uniform> order: Order;
@group(0) @binding(1) var first: texture_2d<f32>;
@group(0) @binding(2) var second: texture_2d<f32>;
@group(0) @binding(3) var to: texture_storage_2d<rgba8unorm, write>;

fn texel(s: Spot, p: vec2i) -> vec4f {
  let size = vec2i(s.rect.zw);
  var at = clamp(p, vec2i(0), size - 1);
  if (order.how.w == 1u) { at = (p % size + size) % size; }
  at += vec2i(s.rect.xy);
  if (s.pick.x == 0u) { return textureLoad(first, at, 0); }
  return textureLoad(second, at, 0);
}
fn bent(t: f32) -> vec4f {
  return vec4f(((-0.5 * t + 1.0) * t - 0.5) * t, (1.5 * t - 2.5) * t * t + 1.0, ((-1.5 * t + 2.0) * t + 0.5) * t, (0.5 * t - 0.5) * t * t);
}
/** Between texels, along a curve through them. */
fn smoothed(s: Spot, at: vec2f) -> vec4f {
  let p = at - 0.5; let low = floor(p); let u = bent(p.x - low.x); let v = bent(p.y - low.y);
  var sum = vec4f(0.0);
  for (var j = 0; j < 4; j++) { for (var i = 0; i < 4; i++) { sum += texel(s, vec2i(low) + vec2i(i - 1, j - 1)) * u[i] * v[j]; } }
  return clamp(sum, vec4f(0.0), vec4f(1.0));
}
fn between(s: Spot, at: vec2f) -> vec4f {
  let p = at - 0.5; let low = floor(p); let f = p - low; let q = vec2i(low);
  return mix(mix(texel(s, q), texel(s, q + vec2i(1, 0)), f.x), mix(texel(s, q + vec2i(0, 1)), texel(s, q + vec2i(1, 1)), f.x), f.y);
}
fn taken(s: Spot, p: vec2f, step: vec2f) -> vec4f {
  let ratio = max(step.x, step.y);
  let at = (p + 0.5) * step;
  if (ratio == 1.0) { return texel(s, vec2i(p)); }
  if (ratio < 1.0) { return smoothed(s, at); }
  let n = i32(ceil(ratio - 0.01));
  var sum = vec4f(0.0); var plain = vec3f(0.0);
  for (var j = 0; j < n; j++) { for (var i = 0; i < n; i++) {
    var c = between(s, at + ((vec2f(f32(i), f32(j)) + 0.5) / f32(n) - 0.5) * step);
    if (order.how.y == 1u) { c = vec4f(c.rgb * c.rgb, c.a); }
    plain += c.rgb;
    if (order.how.z == 1u) { c = vec4f(c.rgb * c.a, c.a); }
    sum += c;
  } }
  var rgb = sum.rgb / f32(n * n);
  if (order.how.z == 1u) { rgb = select(plain / f32(n * n), sum.rgb / max(sum.a, 1e-6), sum.a > 0.001); }
  if (order.how.y == 1u) { rgb = sqrt(rgb); }
  return vec4f(rgb, sum.a / f32(n * n));
}
@compute @workgroup_size(8, 8) fn main(@builtin(global_invocation_id) id: vec3u) {
  let size = vec2f(textureDimensions(to));
  var p = vec2f(id.xy);
  if (order.how.x == 1u) { p.y = size.y - 1.0 - p.y; }
  var out = vec4f(1.0); var last = vec4f(0.0);
  for (var c = 0u; c < 4u; c++) {
    let s = order.spots[c];
    if (s.pick.x > 1u) { continue; }
    if (s.pick.z == 1u) { last = taken(s, p, s.rect.zw / size); }
    out[c] = last[s.pick.y];
  }
  textureStore(to, id.xy, out);
}`,n=(e,t)=>`@group(0) @binding(${e}) var<uniform> ${t}: u32;
`,r=n(2,`light`)+`
@group(0) @binding(0) var src: texture_2d<f32>;
@group(0) @binding(1) var to: texture_storage_2d<rgba8unorm, write>;
@compute @workgroup_size(8, 8) fn main(@builtin(global_invocation_id) id: vec3u) {
  if (any(id.xy >= textureDimensions(to))) { return; }
  let p = id.xy * 2u; let last = textureDimensions(src) - 1u;
  let a = textureLoad(src, p, 0); let b = textureLoad(src, min(p + vec2u(1, 0), last), 0); let c = textureLoad(src, min(p + vec2u(0, 1), last), 0); let d = textureLoad(src, min(p + vec2u(1, 1), last), 0);
  var mean = (a + b + c + d) * 0.25;
  if (light == 1u) { mean = vec4f(sqrt((a.rgb * a.rgb + b.rgb * b.rgb + c.rgb * c.rgb + d.rgb * d.rgb) * 0.25), mean.a); }
  textureStore(to, id.xy, mean);
}`,i=n(2,`whole`)+`
@group(0) @binding(0) var src: texture_2d<f32>;
@group(0) @binding(1) var to: texture_storage_2d<rgba16float, write>;
fn read(p: vec2u) -> vec4f { let c = textureLoad(src, p, 0); return select(c, vec4f(c.rgb * c.a, c.a), whole == 1u); }
@compute @workgroup_size(8, 8) fn main(@builtin(global_invocation_id) id: vec3u) {
  if (any(id.xy >= textureDimensions(to))) { return; }
  let p = id.xy * 2u;
  let mean = (read(p) + read(p + vec2u(1, 0)) + read(p + vec2u(0, 1)) + read(p + vec2u(1, 1))) * 0.25;
  // Only their ratio counts, and a lone texel must not be lost in a large square.
  textureStore(to, id.xy, mean * select(1.0, 4.0, mean.a < 0.25));
}`,a=n(4,`top`)+`
@group(0) @binding(0) var own: texture_2d<f32>;
@group(0) @binding(1) var larger: texture_2d<f32>;
@group(0) @binding(2) var soft: sampler;
@group(0) @binding(3) var to: texture_storage_2d<rgba16float, write>;
@compute @workgroup_size(8, 8) fn main(@builtin(global_invocation_id) id: vec3u) {
  let size = textureDimensions(to);
  if (any(id.xy >= size)) { return; }
  let c = textureLoad(own, id.xy, 0);
  let mine = c.rgb / max(c.a, 1e-5);
  if (top == 1u) { textureStore(to, id.xy, vec4f(mine, 1.0)); return; }
  let far = textureSampleLevel(larger, soft, (vec2f(id.xy) + 0.5) / vec2f(size), 0.0).rgb;
  textureStore(to, id.xy, vec4f(mix(far, mine, saturate(c.a * 50.0)), 1.0));
}`,o=`
@group(0) @binding(0) var own: texture_2d<f32>;
@group(0) @binding(1) var larger: texture_2d<f32>;
@group(0) @binding(2) var soft: sampler;
@group(0) @binding(3) var to: texture_storage_2d<rgba8unorm, write>;
@compute @workgroup_size(8, 8) fn main(@builtin(global_invocation_id) id: vec3u) {
  let c = textureLoad(own, id.xy, 0);
  let far = textureSampleLevel(larger, soft, (vec2f(id.xy) + 0.5) / vec2f(textureDimensions(to)), 0.0).rgb;
  textureStore(to, id.xy, vec4f(mix(far, c.rgb, saturate(c.a * 50.0)), c.a));
}`,s=`
struct Level { size: vec2u, row: u32, at: u32, index: u32, start: u32 }
`,c=s+`
@group(0) @binding(0) var<uniform> level: Level;
@group(0) @binding(1) var src: texture_2d<f32>;
@group(0) @binding(2) var<storage, read_write> counts: array<atomic<u32>>;
@compute @workgroup_size(8, 8) fn main(@builtin(global_invocation_id) id: vec3u) {
  if (any(id.xy >= level.size)) { return; }
  atomicAdd(&counts[level.index * 256u + u32(textureLoad(src, id.xy, 0).a * 255.0 + 0.5)], 1u);
}`,l=`
@group(0) @binding(0) var<storage, read> counts: array<u32>;
@group(0) @binding(1) var<storage, read_write> grow: array<f32>;
fn share(level: u32, least: u32) -> f32 {
  var n = 0.0; var all = 0.0;
  for (var i = 0u; i < 256u; i++) { let c = f32(counts[level * 256u + i]); all += c; if (i >= least) { n += c; } }
  return n / max(all, 1.0);
}
@compute @workgroup_size(1) fn main(@builtin(global_invocation_id) id: vec3u) {
  let level = id.x;
  if (level == 0u) { grow[0] = 1.0; return; }
  var texels = 0u;
  for (var i = 0u; i < 256u; i++) { texels += counts[level * 256u + i]; }
  if (texels < 16u) { grow[level] = 1.0; return; }
  let want = share(0u, 128u);
  var low = 32u; var high = 255u;
  while (low < high) { let mid = (low + high + 1u) / 2u; if (share(level, mid) >= want) { low = mid; } else { high = mid - 1u; } }
  grow[level] = clamp(128.0 / f32(low), 0.5, 4.0);
}`,u=s+`
@group(0) @binding(0) var<uniform> level: Level;
@group(0) @binding(1) var src: texture_2d<f32>;
@group(0) @binding(2) var<storage, read_write> out: array<u32>;
@group(0) @binding(3) var<storage, read> grow: array<f32>;
`,d=u+`
const FINE = vec3f(31.0, 63.0, 31.0);
var<private> px: array<vec3f, 16>;
var<private> cover: array<f32, 16>;

fn load(block: vec2u) {
  let last = level.size - 1u;
  for (var i = 0u; i < 16u; i++) {
    let c = textureLoad(src, min(block * 4u + vec2u(i & 3u, i >> 2u), last), 0);
    px[i] = c.rgb; cover[i] = min(1.0, c.a * grow[level.index]) * 255.0;
  }
}
/** Sum of squared misses if the ends are these, in steps of 5, 6 and 5 bits. */
fn miss(a: vec3f, b: vec3f) -> f32 {
  let p = a / FINE; let d = b / FINE - p; let k = 3.0 / max(dot(d, d), 1e-9);
  var sum = 0.0;
  for (var i = 0; i < 16; i++) { let s = clamp(round(dot(px[i] - p, d) * k), 0.0, 3.0) / 3.0; let e = px[i] - p - d * s; sum += dot(e, e); }
  return sum;
}
struct Ends { a: vec3f, b: vec3f, miss: f32 }
fn ends() -> Ends {
  var mean = vec3f(0.0); var low = vec3f(1.0); var high = vec3f(0.0);
  for (var i = 0; i < 16; i++) { mean += px[i] / 16.0; low = min(low, px[i]); high = max(high, px[i]); }
  var x = vec3f(0.0); var y = vec3f(0.0); var z = vec3f(0.0);
  for (var i = 0; i < 16; i++) { let d = px[i] - mean; x += d * d.x; y += d * d.y; z += d * d.z; }
  var way = high - low + 1e-4;
  if (x.y < 0.0) { way.x = -way.x; }
  if (y.z < 0.0) { way.z = -way.z; }
  for (var i = 0; i < 6; i++) {
    let w = vec3f(dot(x, way), dot(y, way), dot(z, way)); let l = max(max(abs(w.x), abs(w.y)), abs(w.z));
    if (l < 1e-8) { break; }
    way = w / l;
  }
  way = normalize(way);
  var near = 9.0; var far = -9.0;
  for (var i = 0; i < 16; i++) { let t = dot(px[i] - mean, way); near = min(near, t); far = max(far, t); }
  let trim = (far - near) / 24.0;
  var best: Ends;
  best.a = round(saturate(mean + way * (far - trim)) * FINE); best.b = round(saturate(mean + way * (near + trim)) * FINE); best.miss = miss(best.a, best.b);
  // The ends that suit the steps the texels have taken, twice.
  for (var n = 0; n < 2; n++) {
    let p = best.a / FINE; let d = best.b / FINE - p; let k = 3.0 / max(dot(d, d), 1e-9);
    var aa = 0.0; var ab = 0.0; var bb = 0.0; var ta = vec3f(0.0); var tb = vec3f(0.0);
    for (var i = 0; i < 16; i++) {
      let s = clamp(round(dot(px[i] - p, d) * k), 0.0, 3.0) / 3.0; let r = 1.0 - s;
      aa += r * r; ab += r * s; bb += s * s; ta += px[i] * r; tb += px[i] * s;
    }
    let det = aa * bb - ab * ab;
    if (abs(det) < 1e-4) { break; }
    let a = round(saturate((ta * bb - tb * ab) / det) * FINE); let b = round(saturate((tb * aa - ta * ab) / det) * FINE); let m = miss(a, b);
    if (m >= best.miss) { break; }
    best = Ends(a, b, m);
  }
  // Then each end a step up and down in each colour.
  for (var c = 0; c < 12; c++) {
    var by = vec3f(0.0); by[(c >> 1u) % 3] = select(-1.0, 1.0, (c & 1) == 1);
    var a = best.a; var b = best.b;
    if (c < 6) { a = clamp(a + by, vec3f(0.0), FINE); } else { b = clamp(b + by, vec3f(0.0), FINE); }
    let m = miss(a, b);
    if (m < best.miss) { best = Ends(a, b, m); }
  }
  return best;
}
fn bits(c: vec3f) -> u32 { let u = vec3u(c); return (u.x << 11u) | (u.y << 5u) | u.z; }
/** Eight bytes: two colours and two bits a texel. */
fn colour() -> vec2u {
  var e = ends();
  if (bits(e.a) < bits(e.b)) { let a = e.a; e.a = e.b; e.b = a; }
  if (bits(e.a) == bits(e.b)) { return vec2u(bits(e.a) | (bits(e.b) << 16u), 0u); }
  let p = e.a / FINE; let d = e.b / FINE - p; let k = 3.0 / dot(d, d);
  var steps = 0u;
  for (var i = 0u; i < 16u; i++) {
    let s = u32(clamp(round(dot(px[i] - p, d) * k), 0.0, 3.0));
    steps |= select(select(s + 1u, 1u, s == 3u), 0u, s == 0u) << (i * 2u);
  }
  return vec2u(bits(e.a) | (bits(e.b) << 16u), steps);
}

/** Misses with eight even steps from a down to b. */
fn missEight(a: f32, b: f32) -> f32 {
  let d = b - a; let k = 7.0 / min(d, -1e-3); var sum = 0.0;
  for (var i = 0; i < 16; i++) { let e = cover[i] - a - d * clamp(round((cover[i] - a) * k), 0.0, 7.0) / 7.0; sum += e * e; }
  return sum;
}
fn stepSix(v: f32, a: f32, b: f32) -> vec2f {
  let s = clamp(round((v - a) * 5.0 / max(b - a, 1e-3)), 0.0, 5.0); let e = abs(v - a - (b - a) * s / 5.0);
  if (v < e) { return vec2f(6.0, v); }
  if (255.0 - v < e) { return vec2f(7.0, 255.0 - v); }
  return vec2f(s, e);
}
/** Eight bytes: two values and three bits a texel. */
fn single() -> vec2u {
  var low = 255.0; var high = 0.0; var inLow = 255.0; var inHigh = 0.0;
  for (var i = 0; i < 16; i++) {
    let v = round(cover[i]); cover[i] = v; low = min(low, v); high = max(high, v);
    if (v > 2.0 && v < 253.0) { inLow = min(inLow, v); inHigh = max(inHigh, v); }
  }
  if (high == low) { return vec2u(u32(high) | (u32(low) << 8u), 0u); }
  var a = high; var b = low; var best = missEight(a, b);
  for (var n = 0; n < 2; n++) {
    let d = b - a; let k = 7.0 / d;
    var aa = 0.0; var ab = 0.0; var bb = 0.0; var ta = 0.0; var tb = 0.0;
    for (var i = 0; i < 16; i++) { let s = clamp(round((cover[i] - a) * k), 0.0, 7.0) / 7.0; let r = 1.0 - s; aa += r * r; ab += r * s; bb += s * s; ta += cover[i] * r; tb += cover[i] * s; }
    let det = aa * bb - ab * ab;
    if (abs(det) < 1e-4) { break; }
    let p = round(clamp((ta * bb - tb * ab) / det, 0.0, 255.0)); let q = round(clamp((tb * aa - ta * ab) / det, 0.0, 255.0));
    if (p <= q) { break; }
    let m = missEight(p, q);
    if (m >= best) { break; }
    a = p; b = q; best = m;
  }
  var code: array<u32, 16>;
  var six = false;
  if (low <= 2.0 || high >= 253.0) {
    if (inLow > inHigh) { inLow = 128.0; inHigh = 128.0; }
    var m = 0.0;
    for (var i = 0; i < 16; i++) { let s = stepSix(cover[i], inLow, inHigh); m += s.y * s.y; }
    six = m < best;
  }
  for (var i = 0; i < 16; i++) {
    if (six) { let s = u32(stepSix(cover[i], inLow, inHigh).x); code[i] = select(select(s + 1u, 1u, s == 5u), s, s == 0u || s > 5u); }
    else { let s = u32(clamp(round((cover[i] - a) * 7.0 / (b - a)), 0.0, 7.0)); code[i] = select(select(s + 1u, 1u, s == 7u), 0u, s == 0u); }
  }
  if (six) { a = inLow; b = inHigh; }
  var one = 0u; var two = 0u;
  for (var i = 0u; i < 8u; i++) { one |= code[i] << (i * 3u); two |= code[i + 8u] << (i * 3u); }
  return vec2u(u32(a) | (u32(b) << 8u) | (one << 16u), (one >> 16u) | (two << 8u));
}
`,f=d+`
@compute @workgroup_size(4, 4) fn main(@builtin(global_invocation_id) id: vec3u) {
  let block = vec2u(id.x, id.y + level.start);
  if (any(block >= (level.size + 3u) / 4u)) { return; }
  load(block);
  let at = level.at + block.y * level.row + block.x * 4u; let a = single(); let c = colour();
  out[at] = a.x; out[at + 1u] = a.y; out[at + 2u] = c.x; out[at + 3u] = c.y;
}`,p=d+`
@compute @workgroup_size(4, 4) fn main(@builtin(global_invocation_id) id: vec3u) {
  let block = vec2u(id.x, id.y + level.start);
  if (any(block >= (level.size + 3u) / 4u)) { return; }
  load(block);
  let at = level.at + block.y * level.row + block.x * 2u; let c = colour();
  out[at] = c.x; out[at + 1u] = c.y;
}`,m=`
// kind: from brightness and colours, and whether there is cover; or four bytes, and whether blue is first and the fourth counts
struct Mix { rows: array<vec4f, 3>, size: vec2u, kind: u32, blue: u32, cover: u32 }
@group(0) @binding(0) var<uniform> how: Mix;
@group(0) @binding(1) var one: texture_2d<f32>; @group(0) @binding(2) var two: texture_2d<f32>; @group(0) @binding(3) var three: texture_2d<f32>; @group(0) @binding(4) var four: texture_2d<f32>;
@group(0) @binding(5) var soft: sampler;
@group(0) @binding(6) var dst: texture_storage_2d<rgba8unorm, write>;
@compute @workgroup_size(8, 8) fn main(@builtin(global_invocation_id) id: vec3u) {
  if (any(id.xy >= how.size)) { return; }
  let first = textureLoad(one, id.xy, 0);
  var c = first;
  if (how.kind == 0u) {
    let at = (vec2f(id.xy) + 0.5) / vec2f(how.size);
    let v = vec4f(first.r, textureSampleLevel(two, soft, at, 0.0).r, textureSampleLevel(three, soft, at, 0.0).r, 1.0);
    c = vec4f(dot(how.rows[0], v), dot(how.rows[1], v), dot(how.rows[2], v), textureLoad(four, id.xy, 0).r);
  } else if (how.blue == 1u) { c = first.bgra; }
  if (how.cover == 0u) { c.a = 1.0; }
  textureStore(dst, id.xy, clamp(c, vec4f(0.0), vec4f(1.0)));
}`,h=d+`
@compute @workgroup_size(4, 4) fn main(@builtin(global_invocation_id) id: vec3u) {
  let block = vec2u(id.x, id.y + level.start);
  if (any(block >= (level.size + 3u) / 4u)) { return; }
  load(block);
  for (var i = 0; i < 16; i++) { cover[i] = px[i].r * 255.0; }
  let at = level.at + block.y * level.row + block.x * 2u; let a = single();
  out[at] = a.x; out[at + 1u] = a.y;
}`,g=u+`
var<private> px: array<vec4f, 16>;
fn weight(s: f32) -> f32 { return floor(s * 64.0 / 15.0 + 0.5) / 64.0; }
/** The ends have seven bits a channel, and a last one that all four share. */
fn snap(v: vec4f, low: f32) -> vec4f { return clamp(round((v - low) * 0.5), vec4f(0.0), vec4f(127.0)) * 2.0 + low; }
fn nearest(i: i32, a: vec4f, d: vec4f, k: f32) -> f32 { return clamp(round(dot(px[i] - a, d) * k), 0.0, 15.0); }
fn miss(a: vec4f, b: vec4f) -> f32 {
  let d = b - a; let k = 15.0 / max(dot(d, d), 1e-6); var sum = 0.0;
  for (var i = 0; i < 16; i++) { let e = px[i] - a - d * weight(nearest(i, a, d, k)); sum += dot(e, e); }
  return sum;
}
struct Ends { a: vec4f, b: vec4f, miss: f32 }
fn better(old: Ends, a: vec4f, b: vec4f) -> Ends {
  var best = old;
  for (var n = 0u; n < 4u; n++) {
    let p = snap(a, f32(n & 1u)); let q = snap(b, f32(n >> 1u)); let m = miss(p, q);
    if (m < best.miss) { best = Ends(p, q, m); }
  }
  return best;
}
@compute @workgroup_size(4, 4) fn main(@builtin(global_invocation_id) id: vec3u) {
  let block = vec2u(id.x, id.y + level.start);
  if (any(block >= (level.size + 3u) / 4u)) { return; }
  var mean = vec4f(0.0); var low = vec4f(255.0); var high = vec4f(0.0);
  for (var i = 0u; i < 16u; i++) {
    var c = textureLoad(src, min(block * 4u + vec2u(i & 3u, i >> 2u), level.size - 1u), 0) * 255.0;
    c.a = min(255.0, c.a * grow[level.index]);
    px[i] = c; mean += c / 16.0; low = min(low, c); high = max(high, c);
  }
  var m = mat4x4f();
  for (var i = 0; i < 16; i++) { let d = px[i] - mean; m += mat4x4f(d * d.x, d * d.y, d * d.z, d * d.w); }
  // Begun with the widest channel's row, so that it is never square to the way sought.
  let spans = high - low; var way = m[0];
  if (spans.y >= max(spans.x, max(spans.z, spans.w))) { way = m[1]; } else if (spans.z >= max(spans.x, spans.w)) { way = m[2]; } else if (spans.w > spans.x) { way = m[3]; }
  for (var i = 0; i < 7; i++) { let w = m * way; let l = max(max(abs(w.x), abs(w.y)), max(abs(w.z), abs(w.w))); if (l < 1e-3) { break; } way = w / l; }
  way = way / max(length(way), 1e-6);
  var near = 1e6; var far = -1e6;
  for (var i = 0; i < 16; i++) { let t = dot(px[i] - mean, way); near = min(near, t); far = max(far, t); }
  var best = better(Ends(mean, mean, 1e12), mean + way * near, mean + way * far);
  // The ends that suit the steps the texels have taken, three times.
  for (var n = 0; n < 3; n++) {
    let d = best.b - best.a; let k = 15.0 / max(dot(d, d), 1e-6);
    var aa = 0.0; var ab = 0.0; var bb = 0.0; var ta = vec4f(0.0); var tb = vec4f(0.0);
    for (var i = 0; i < 16; i++) { let s = weight(nearest(i, best.a, d, k)); let r = 1.0 - s; aa += r * r; ab += r * s; bb += s * s; ta += px[i] * r; tb += px[i] * s; }
    let det = aa * bb - ab * ab;
    if (abs(det) < 1e-3) { break; }
    let next = better(best, (ta * bb - tb * ab) / det, (tb * aa - ta * ab) / det);
    if (next.miss >= best.miss) { break; }
    best = next;
  }
  var d = best.b - best.a; var k = 15.0 / max(dot(d, d), 1e-6);
  // The first texel's step has a bit less, so it lies in the lower half.
  if (nearest(0, best.a, d, k) > 7.0) { let a = best.a; best.a = best.b; best.b = a; d = -d; }
  let a = vec4u(best.a); let b = vec4u(best.b);
  let p = a >> vec4u(1u); let q = b >> vec4u(1u);
  var three = b.x & 1u; var four = 0u;
  three |= min(7u, u32(nearest(0, best.a, d, k))) << 1u;
  for (var i = 1u; i < 8u; i++) { three |= u32(nearest(i32(i), best.a, d, k)) << (i * 4u); }
  for (var i = 0u; i < 8u; i++) { four |= u32(nearest(i32(i + 8u), best.a, d, k)) << (i * 4u); }
  let at = level.at + block.y * level.row + block.x * 4u;
  out[at] = 64u | (p.x << 7u) | (q.x << 14u) | (p.y << 21u) | (q.y << 28u);
  out[at + 1u] = (q.y >> 4u) | (p.z << 3u) | (q.z << 10u) | (p.w << 17u) | (q.w << 24u) | ((a.x & 1u) << 31u);
  out[at + 2u] = three; out[at + 3u] = four;
}`,_=u+`
@compute @workgroup_size(4, 4) fn main(@builtin(global_invocation_id) id: vec3u) {
  let p = vec2u(id.x * 2u, id.y + level.start);
  if (any(p >= level.size)) { return; }
  let a = textureLoad(src, p, 0) * grow[level.index]; let b = textureLoad(src, min(p + vec2u(1, 0), level.size - 1u), 0);
  out[level.at + p.y * level.row + id.x] = pack4x8unorm(vec4f(a.rg, b.rg));
}`})))()}function y(){let e=Array(243).fill(-1);for(let t=255;t>=0;t--){let n=(e,t)=>e>>t&1,r,i,a,o,s,c;(t>>2&7)==7?(r=t>>5<<2|t&3,i=a=2):(r=t&31,(t>>5&3)==3?(a=2,i=n(t,7)):(a=n(t,7),i=t>>5&3)),(r&3)==3?(c=2,s=n(r,4),o=n(r,3)<<1|n(r,2)&~n(r,3)):(r>>2&3)==3?(c=2,s=2,o=r&3):(c=n(r,4),s=r>>2&3,o=n(r,1)<<1|n(r,0)&~n(r,1)),e[o+3*(s+3*(c+3*(i+3*a)))]=t}return e}function b(e){return Array.from({length:3<<e},(t,n)=>{let r=n&(1<<e)-1,i=n>>e,a=r&1,o=r>>1,s=e===4?o<<6|o:o<<4|o>>4,c=a?511:0,l=i*(e===4?22:5)+s^c;return c&128|l>>2})}function x(e){let t=b(e),n=Array.from({length:256},(e,n)=>t.reduce((e,r,i)=>Math.abs(r-n)<Math.abs(t[e]-n)?i:e,0));return`const NEAR${e} = ${S(n)};\nconst VALUE${e} = ${S(t)};\n`}var S,C;function w(){return(w=e((()=>{v(),S=e=>{let t=[];for(let n=0;n<e.length;n+=4)t.push(((e[n]|(e[n+1]??0)<<8|(e[n+2]??0)<<16|(e[n+3]??0)<<24)>>>0)+`u`);return`array<u32, ${t.length}>(${t.join(`, `)})`},C=`${u}${x(4)}${x(6)}const THREES = ${S(y())};
var<private> px: array<vec4f, 16>;
var<private> word: array<u32, 4>;
var<private> pen: u32;
/** Whether the ends have 192 values, and not 48. */
var<private> fine: bool;
fn code(v: u32) -> u32 { let by = (v & 3u) * 8u; if (fine) { return (NEAR6[v >> 2u] >> by) & 255u; } return (NEAR4[v >> 2u] >> by) & 255u; }
fn value(c: u32) -> f32 { let by = (c & 3u) * 8u; if (fine) { return f32((VALUE6[c >> 2u] >> by) & 255u); } return f32((VALUE4[c >> 2u] >> by) & 255u); }
fn snap(v: vec4f) -> vec4f { let u = vec4u(clamp(round(v), vec4f(0.0), vec4f(255.0))); return vec4f(value(code(u.x)), value(code(u.y)), value(code(u.z)), value(code(u.w))); }
fn put(v: u32, n: u32) {
  let at = pen >> 5u; let by = pen & 31u;
  word[at] |= v << by;
  if (by + n > 32u) { word[at + 1u] |= v >> (32u - by); }
  pen += n;
}
/** The codes of both ends, channel by channel: five together and three. */
fn putEnds(a: vec4f, b: vec4f) {
  let u = vec4u(a); let v = vec4u(b);
  var c = array<u32, 8>(code(u.x), code(v.x), code(u.y), code(v.y), code(u.z), code(v.z), code(u.w), code(v.w));
  let bits = select(4u, 6u, fine); let low = (1u << bits) - 1u;
  for (var i = 0u; i < 8u; i += 5u) {
    var all = 0u; var k = 1u;
    for (var j = i; j < min(i + 5u, 8u); j++) { all += (c[j] >> bits) * k; k *= 3u; }
    let t = (THREES[all >> 2u] >> ((all & 3u) * 8u)) & 255u;
    put(c[i] & low, bits); put(t & 3u, 2u); put(c[i + 1u] & low, bits); put((t >> 2u) & 3u, 2u); put(c[i + 2u] & low, bits); put((t >> 4u) & 1u, 1u);
    if (i == 0u) { put(c[3] & low, bits); put((t >> 5u) & 3u, 2u); put(c[4] & low, bits); put(t >> 7u, 1u); }
  }
}
struct Ends { a: vec4f, b: vec4f, miss: f32 }
/** The way along which the texels lie, and how far they go. Only what the mask lets through counts. */
fn spread(mask: vec4f) -> Ends {
  var mean = vec4f(0.0); var low = vec4f(255.0); var high = vec4f(0.0);
  for (var i = 0; i < 16; i++) { let c = px[i] * mask; mean += c / 16.0; low = min(low, c); high = max(high, c); }
  var m = mat4x4f();
  for (var i = 0; i < 16; i++) { let d = px[i] * mask - mean; m += mat4x4f(d * d.x, d * d.y, d * d.z, d * d.w); }
  // Begun with the widest channel's row, so that it is never square to the way sought.
  let spans = high - low; var way = m[0];
  if (spans.y >= max(spans.x, max(spans.z, spans.w))) { way = m[1]; } else if (spans.z >= max(spans.x, spans.w)) { way = m[2]; } else if (spans.w > spans.x) { way = m[3]; }
  for (var i = 0; i < 7; i++) { let w = m * way; let l = max(max(abs(w.x), abs(w.y)), max(abs(w.z), abs(w.w))); if (l < 1e-3) { break; } way = w / l; }
  way = way / max(length(way), 1e-6);
  var near = 1e6; var far = -1e6;
  for (var i = 0; i < 16; i++) { let t = dot(px[i] * mask - mean, way); near = min(near, t); far = max(far, t); }
  return Ends(mean + way * near, mean + way * far, 1e12);
}

// Along one line, in eight steps.
fn weight8(s: f32) -> f32 { return (s * 9.0 + select(0.0, 1.0, s > 3.0)) / 64.0; }
fn step8(i: i32, a: vec4f, d: vec4f, k: f32) -> f32 { return clamp(round(dot(px[i] - a, d) * k), 0.0, 7.0); }
fn miss8(a: vec4f, b: vec4f) -> f32 {
  let d = b - a; let k = 7.0 / max(dot(d, d), 1e-6); var sum = 0.0;
  for (var i = 0; i < 16; i++) { let e = px[i] - a - d * weight8(step8(i, a, d, k)); sum += dot(e, e); }
  return sum;
}
fn together() -> Ends {
  fine = true;
  var best = spread(vec4f(1.0));
  best.a = snap(best.a); best.b = snap(best.b); best.miss = miss8(best.a, best.b);
  // The ends that suit the steps the texels have taken, three times.
  for (var n = 0; n < 3; n++) {
    let d = best.b - best.a; let k = 7.0 / max(dot(d, d), 1e-6);
    var aa = 0.0; var ab = 0.0; var bb = 0.0; var ta = vec4f(0.0); var tb = vec4f(0.0);
    for (var i = 0; i < 16; i++) { let s = weight8(step8(i, best.a, d, k)); let r = 1.0 - s; aa += r * r; ab += r * s; bb += s * s; ta += px[i] * r; tb += px[i] * s; }
    let det = aa * bb - ab * ab;
    if (abs(det) < 1e-3) { break; }
    let a = snap((ta * bb - tb * ab) / det); let b = snap((tb * aa - ta * ab) / det); let m = miss8(a, b);
    if (m >= best.miss) { break; }
    best = Ends(a, b, m);
  }
  return best;
}

// Colour in four steps, and the fourth value in four of its own.
fn weight4(s: vec2f) -> vec2f { return (s * 21.0 + select(vec2f(0.0), vec2f(1.0), s > vec2f(1.0))) / 64.0; }
fn step4(i: i32, a: vec4f, d: vec4f, k: vec2f) -> vec2f { let e = px[i] - a; return clamp(round(vec2f(dot(e.rgb, d.rgb), e.a * d.a) * k), vec2f(0.0), vec2f(3.0)); }
fn scale4(d: vec4f) -> vec2f { return 3.0 / max(vec2f(dot(d.rgb, d.rgb), d.a * d.a), vec2f(1e-6)); }
fn miss4(a: vec4f, b: vec4f) -> vec2f {
  let d = b - a; let k = scale4(d); var sum = vec2f(0.0);
  for (var i = 0; i < 16; i++) { let s = weight4(step4(i, a, d, k)); let e = px[i] - a - d * s.xxxy; sum += vec2f(dot(e.rgb, e.rgb), e.a * e.a); }
  return sum;
}
fn apart() -> Ends {
  fine = false;
  var low = 255.0; var high = 0.0;
  for (var i = 0; i < 16; i++) { low = min(low, px[i].a); high = max(high, px[i].a); }
  let wide = spread(vec4f(1.0, 1.0, 1.0, 0.0));
  var a = snap(vec4f(wide.a.rgb, low)); var b = snap(vec4f(wide.b.rgb, high)); var best = miss4(a, b);
  for (var n = 0; n < 3; n++) {
    let d = b - a; let k = scale4(d);
    var aa = vec2f(0.0); var ab = vec2f(0.0); var bb = vec2f(0.0); var ta = vec4f(0.0); var tb = vec4f(0.0);
    for (var i = 0; i < 16; i++) { let s = weight4(step4(i, a, d, k)); let r = 1.0 - s; aa += r * r; ab += r * s; bb += s * s; ta += px[i] * r.xxxy; tb += px[i] * s.xxxy; }
    let det = aa * bb - ab * ab; let known = abs(det) > vec2f(1e-3); let by = select(vec2f(1.0), det, known);
    let p = snap((ta * bb.xxxy - tb * ab.xxxy) / by.xxxy); let q = snap((tb * aa.xxxy - ta * ab.xxxy) / by.xxxy); let m = miss4(p, q);
    let won = known & (m < best);
    a = select(a, p, won.xxxy); b = select(b, q, won.xxxy); best = select(best, m, won);
    if (!any(won)) { break; }
  }
  return Ends(a, b, best.x + best.y);
}

@compute @workgroup_size(4, 4) fn main(@builtin(global_invocation_id) id: vec3u) {
  let block = vec2u(id.x, id.y + level.start);
  if (any(block >= (level.size + 3u) / 4u)) { return; }
  for (var i = 0u; i < 16u; i++) {
    let c = textureLoad(src, min(block * 4u + vec2u(i & 3u, i >> 2u), level.size - 1u), 0) * 255.0;
    px[i] = vec4f(c.rgb, min(255.0, c.a * grow[level.index]));
  }
  let one = together(); var e = one;
  if (one.miss > 8.0) { e = apart(); }
  fine = one.miss <= e.miss;
  if (fine) { e = one; }
  // The brighter end is the second: the other order means another way of packing.
  if (dot(e.b.rgb, vec3f(1.0)) < dot(e.a.rgb, vec3f(1.0))) { let a = e.a; e.a = e.b; e.b = a; if (!fine) { let w = e.a.a; e.a.a = e.b.a; e.b.a = w; } }
  put(select(0x442u, 0x53u, fine), 11u); put(0u, 2u); put(12u, 4u);
  putEnds(e.a, e.b);
  // The steps lie in the block from its other end, the last bit first.
  let d = e.b - e.a; var low = 0u; var high = 0u;
  if (fine) {
    let k = 7.0 / max(dot(d, d), 1e-6);
    for (var i = 0u; i < 16u; i++) {
      let s = u32(step8(i32(i), e.a, d, k)); let at = i * 3u;
      if (at < 32u) { low |= s << at; }
      if (at == 30u) { high |= s >> 2u; }
      if (at >= 32u) { high |= s << (at - 32u); }
    }
  } else {
    // The fourth value is the one with steps of its own: said just under them.
    word[1] |= 3u << 30u;
    let k = scale4(d);
    for (var i = 0u; i < 16u; i++) { let s = vec2u(step4(i32(i), e.a, d, k)); let both = (s.x | (s.y << 2u)) << ((i & 7u) * 4u); if (i < 8u) { low |= both; } else { high |= both; } }
  }
  word[3] |= reverseBits(low); word[2] |= reverseBits(high);
  let at = level.at + block.y * level.row + block.x * 4u;
  out[at] = word[0]; out[at + 1u] = word[1]; out[at + 2u] = word[2]; out[at + 3u] = word[3];
}`})))()}function T(e){let t=Array.from({length:6},(t,n)=>205*n*(e-1)+32>>6),n=t.map(t=>Array.from({length:e},(e,n)=>(n===t>>4?16-(t&15):n===(t>>4)+1?t&15:0)/16)),r=Array.from({length:e},(t,r)=>[...Array.from({length:e},(e,t)=>n.reduce((e,n)=>e+n[r]*n[t],0)),...n.map(e=>e[r])]);for(let t=0;t<e;t++){let n=r[t][t];r[t]=r[t].map(e=>e/n);for(let n=0;n<e;n++)if(n!==t){let e=r[n][t];r[n]=r[n].map((n,i)=>n-e*r[t][i])}}return{at:t,back:r.map(t=>t.slice(e))}}function E(){let e=Array(125).fill(-1);for(let t=127;t>=0;t--){let n=4,r=4,i,a=t&1,o=t>>5,s=t>>3&3;if((t>>1&3)==3&&o===0)i=a?4:s;else{let e=(t>>1&3)==3,c=e?s<<3|(~o&3)<<1|a:t&31;i=e?4:o,(c&7)==5?n=c>>3:(r=c>>3,n=c&7)}e[n+5*(r+5*i)]=t}return e}var D,O,k,A,j;function M(){return(M=e((()=>{w(),v(),D=[4,5].map(T),O=[[3,3,44,e=>e<<7|e<<2|e],[4,3,22,e=>e<<6|e],[6,3,5,e=>e<<4|e>>4],[4,5,13,e=>e<<6|e>>1]].map(([e,t,n,r])=>Array.from({length:t<<e},(t,i)=>{let a=i&(1<<e)-1,o=a&1?511:0;return o&128|((i>>e)*n+r(a>>1)^o)>>2})),k=e=>Array.from({length:256},(t,n)=>e.reduce((t,r,i)=>Math.abs(r-n)<Math.abs(e[t]-n)?i:t,0)),A=e=>[...e,...Array(192-e.length).fill(0)],j=`${u}const NEAR = ${S(O.flatMap(k))};
const VALUE = ${S(O.flatMap(A))};
const THREES = ${S(y())};
const FIVES = ${S(E())};
const AT = array<array<u32, 6>, 2>(${D.map(e=>`array<u32, 6>(`+e.at.map(e=>e+`u`).join(`, `)+`)`).join(`, `)});
const BACK = array<array<f32, 6>, 9>(${D.flatMap(e=>e.back.map(e=>`array<f32, 6>(`+e.map(e=>e.toFixed(5)).join(`, `)+`)`)).join(`, `)});
const FOUR = array<f32, 4>(0.0, 21.0, 43.0, 64.0);
const SIX = array<f32, 6>(0.0, 12.0, 25.0, 39.0, 52.0, 64.0);

var<private> px: array<vec4f, 36>;
var<private> word: array<u32, 4>;
var<private> pen: u32;
/** Of the way of packing at hand: the scale of its ends, points along a side of its grid, steps, and whether cover has its own. */
var<private> scale: u32;
var<private> side: u32;
var<private> steps: u32;
var<private> split: bool;
/** The steps at the grid's points, and what they come to at the texels. */
var<private> point: array<vec2u, 36>;
var<private> share: array<vec2f, 36>;
struct Ends { a: vec4f, b: vec4f }
struct Best { a: vec4f, b: vec4f, miss: f32, way: u32, point: array<vec2u, 36> }
var<private> best: Best;

fn code(v: u32) -> u32 { return (NEAR[scale * 64u + (v >> 2u)] >> ((v & 3u) * 8u)) & 255u; }
fn value(c: u32) -> f32 { return f32((VALUE[scale * 48u + (c >> 2u)] >> ((c & 3u) * 8u)) & 255u); }
fn snap(v: vec4f) -> vec4f { let u = vec4u(clamp(round(v), vec4f(0.0), vec4f(255.0))); return vec4f(value(code(u.x)), value(code(u.y)), value(code(u.z)), value(code(u.w))); }
fn put(v: u32, n: u32) {
  let at = pen >> 5u; let by = pen & 31u;
  word[at] |= v << by;
  if (by + n > 32u) { word[at + 1u] |= v >> (32u - by); }
  pen += n;
}
/** Up to five numbers of a three and some bits each. */
fn putThrees(c: array<u32, 5>, n: u32, bits: u32) {
  let low = (1u << bits) - 1u; var all = 0u; var k = 1u;
  for (var j = 0u; j < n; j++) { all += (c[j] >> bits) * k; k *= 3u; }
  var t = (THREES[all >> 2u] >> ((all & 3u) * 8u)) & 255u;
  for (var j = 0u; j < n; j++) { let most = select(2u, 1u, j == 2u || j == 4u); put(c[j] & low, bits); put(t & ((1u << most) - 1u), most); t >>= most; }
}
fn putEnds(a: vec4f, b: vec4f, bare: bool) {
  let u = vec4u(a); let v = vec4u(b);
  let c = array<u32, 8>(code(u.x), code(v.x), code(u.y), code(v.y), code(u.z), code(v.z), code(u.w), code(v.w));
  if (scale == 3u) {
    for (var i = 0u; i < 6u; i += 3u) {
      let all = (c[i] >> 4u) + 5u * (c[i + 1u] >> 4u) + 25u * (c[i + 2u] >> 4u); let q = (FIVES[all >> 2u] >> ((all & 3u) * 8u)) & 255u;
      put(c[i] & 15u, 4u); put(q & 7u, 3u); put(c[i + 1u] & 15u, 4u); put((q >> 3u) & 3u, 2u); put(c[i + 2u] & 15u, 4u); put(q >> 5u, 2u);
    }
    return;
  }
  let bits = array<u32, 3>(3u, 4u, 6u)[scale];
  putThrees(array<u32, 5>(c[0], c[1], c[2], c[3], c[4]), 5u, bits);
  putThrees(array<u32, 5>(c[5], c[6], c[7], 0u, 0u), select(3u, 1u, bare), bits);
}
/** The line along which the texels lie. Only what the mask lets through counts. */
fn spread(mask: vec4f) -> Ends {
  var mean = vec4f(0.0); var low = vec4f(255.0); var high = vec4f(0.0);
  for (var i = 0; i < 36; i++) { let c = px[i] * mask; mean += c / 36.0; low = min(low, c); high = max(high, c); }
  var m = mat4x4f();
  for (var i = 0; i < 36; i++) { let d = px[i] * mask - mean; m += mat4x4f(d * d.x, d * d.y, d * d.z, d * d.w); }
  // Begun with the widest channel's row, so that it is never square to the way sought.
  let spans = high - low; var way = m[0];
  if (spans.y >= max(spans.x, max(spans.z, spans.w))) { way = m[1]; } else if (spans.z >= max(spans.x, spans.w)) { way = m[2]; } else if (spans.w > spans.x) { way = m[3]; }
  for (var i = 0; i < 6; i++) { let w = m * way; let l = max(max(abs(w.x), abs(w.y)), max(abs(w.z), abs(w.w))); if (l < 1e-3) { break; } way = w / l; }
  way = way / max(length(way), 1e-6);
  var near = 1e6; var far = -1e6;
  for (var i = 0; i < 36; i++) { let t = dot(px[i] * mask - mean, way); near = min(near, t); far = max(far, t); }
  return Ends(mean + way * near, mean + way * far);
}
fn worth(p: vec2u) -> vec2f { if (steps == 6u) { return vec2f(SIX[p.x], SIX[p.y]); } return vec2f(FOUR[p.x], FOUR[p.y]); }
fn nearestStep(v: vec2f) -> vec2u { let top = f32(steps - 1u); return vec2u(clamp(round(v * top), vec2f(0.0), vec2f(top))); }
/** The steps that bring the texels nearest, if the ends are these. */
fn choose(e: Ends) {
  let d = e.b - e.a; var k = vec2f(dot(d, d)); if (split) { k = vec2f(dot(d.rgb, d.rgb), d.a * d.a); }
  k = 1.0 / max(k, vec2f(1e-6));
  var ideal: array<vec2f, 36>;
  for (var i = 0; i < 36; i++) { let c = (px[i] - e.a) * d; let s = c.r + c.g + c.b; ideal[i] = clamp(select(vec2f(s + c.a), vec2f(s, c.a), split) * k, vec2f(0.0), vec2f(1.0)); }
  if (side == 6u) {
    for (var i = 0; i < 36; i++) { point[i] = nearestStep(ideal[i]); share[i] = worth(point[i]) / 64.0; }
    return;
  }
  let one = side - 4u; var half: array<vec2f, 30>;
  for (var y = 0u; y < 6u; y++) { for (var x = 0u; x < side; x++) {
    var s = vec2f(0.0); for (var i = 0u; i < 6u; i++) { s += ideal[y * 6u + i] * BACK[one * 4u + x][i]; }
    half[y * side + x] = s;
  } }
  for (var y = 0u; y < side; y++) { for (var x = 0u; x < side; x++) {
    var s = vec2f(0.0); for (var i = 0u; i < 6u; i++) { s += half[i * side + x] * BACK[one * 4u + y][i]; }
    point[y * side + x] = nearestStep(s);
  } }
  for (var y = 0u; y < 6u; y++) { for (var x = 0u; x < 6u; x++) {
    let gx = AT[one][x]; let gy = AT[one][y]; let fx = gx & 15u; let fy = gy & 15u; let o = (gy >> 4u) * side + (gx >> 4u); let both = (fx * fy + 8u) >> 4u;
    var s = vec2f(8.0) + worth(point[o]) * f32(16u + both - fx - fy);
    if (fx > both) { s += worth(point[o + 1u]) * f32(fx - both); }
    if (fy > both) { s += worth(point[o + side]) * f32(fy - both); }
    if (both > 0u) { s += worth(point[o + side + 1u]) * f32(both); }
    share[y * 6u + x] = floor(s / 16.0) / 64.0;
  } }
}
fn miss(e: Ends) -> f32 {
  let d = e.b - e.a; var sum = 0.0;
  for (var i = 0; i < 36; i++) { let s = share[i]; let c = px[i] - e.a - d * select(s.xxxx, s.xxxy, split); sum += dot(c, c); }
  return sum;
}
/** The ends that suit the steps taken. */
fn suited(old: Ends) -> Ends {
  var aa = vec2f(0.0); var ab = vec2f(0.0); var bb = vec2f(0.0); var ta = vec4f(0.0); var tb = vec4f(0.0);
  for (var i = 0; i < 36; i++) { let s = select(share[i].xx, share[i], split); let r = 1.0 - s; aa += r * r; ab += r * s; bb += s * s; ta += px[i] * r.xxxy; tb += px[i] * s.xxxy; }
  let det = aa * bb - ab * ab; let known = abs(det) > vec2f(1e-2); let by = select(vec2f(1.0), det, known);
  return Ends(select(old.a, (ta * bb.xxxy - tb * ab.xxxy) / by.xxxy, known.xxxy), select(old.b, (tb * aa.xxxy - ta * ab.xxxy) / by.xxxy, known.xxxy));
}
fn take(way: u32, bare: bool) {
  side = 6u - way; steps = select(4u, 6u, way == 1u); split = way == 2u;
  scale = select(array<u32, 3>(0u, 1u, 1u)[way], array<u32, 3>(3u, 2u, 1u)[way], bare);
}
@compute @workgroup_size(4, 4) fn main(@builtin(global_invocation_id) id: vec3u) {
  let block = vec2u(id.x, id.y + level.start);
  if (any(block >= (level.size + 5u) / 6u)) { return; }
  var low = 255.0; var high = 0.0;
  for (var i = 0u; i < 36u; i++) {
    let c = textureLoad(src, min(block * 6u + vec2u(i % 6u, i / 6u), level.size - 1u), 0) * 255.0;
    px[i] = vec4f(c.rgb, min(255.0, c.a * grow[level.index])); low = min(low, px[i].a); high = max(high, px[i].a);
  }
  let bare = low > 254.5; let cut = high - low > 4.0;
  // The line of all four values, and that of colour alone.
  var line: array<Ends, 2>;
  for (var k = 0u; k < 2u; k++) { if (k == 0u || cut) { line[k] = spread(vec4f(1.0, 1.0, 1.0, f32(1u - k))); } }
  line[1].a.a = low; line[1].b.a = high;
  best.miss = 1e12;
  // All in one loop, three rounds for each way: said once, or browsers take long to make a shader of it.
  var e: Ends; var over = false;
  for (var t = 0u; t < 9u; t++) {
    let way = t / 3u; let first = t == way * 3u;
    if (first) { over = way == 2u && !cut; take(way, bare); e = line[way / 2u]; }
    if (over) { continue; }
    choose(e);
    e = suited(e);
    let s = Ends(snap(e.a), snap(e.b)); let m = miss(s);
    if (m < best.miss) { best = Best(s.a, s.b, m, way, point); } else if (!first) { over = true; }
  }
  let way = best.way; take(way, bare);
  // The brighter end is the second: the other order means another way of packing.
  var a = best.a; var b = best.b; let turned = dot(b.rgb, vec3f(1.0)) < dot(a.rgb, vec3f(1.0));
  if (turned) { a = best.b; b = best.a; }
  put(array<u32, 3>(0x108u, 0xe3u, 0x442u)[way], 11u); put(0u, 2u); put(select(12u, 8u, bare), 4u);
  putEnds(a, b, bare);
  // The fourth value is the one with steps of its own: said just under them.
  if (split) { word[1] |= 3u << 30u; }
  let first = word; let last = steps - 1u;
  // The steps lie in the block from its other end, the last bit first.
  word = array<u32, 4>(); pen = 0u;
  if (way == 1u) {
    for (var i = 0u; i < 25u; i += 5u) {
      var c: array<u32, 5>;
      // Six steps are numbered 0 5 1 4 2 3.
      for (var j = 0u; j < 5u; j++) { let s = best.point[i + j].x; c[j] = (0x135420u >> (select(s, last - s, turned) * 4u)) & 15u; }
      putThrees(c, 5u, 1u);
    }
  } else {
    for (var i = 0u; i < side * side; i++) { let p = best.point[i]; let s = select(p, last - p, turned); put(s.x, 2u); if (split) { put(s.y, 2u); } }
  }
  let at = level.at + block.y * level.row + block.x * 4u;
  for (var i = 0u; i < 4u; i++) { out[at + i] = first[i] | reverseBits(word[3u - i]); }
}`})))()}export{v as C,l as S,t as _,M as a,p as b,w as c,o as d,f,h as g,m as h,E as i,y as l,r as m,D as n,k as o,i as p,O as r,C as s,j as t,c as u,g as v,_ as x,a as y};