
import{t as e}from"./rolldown-runtime-7wO0g93q.js";import{r as t,t as n}from"./places-Bhh5RJYu.js";import{a as r,c as i,i as a,l as o,n as s,o as c,r as l}from"./places-B9bQ03ka.js";function u(){let e=new OffscreenCanvas(1,1).getContext(`webgl2`,{alpha:!1,antialias:!1,depth:!1});if(!e)throw Error(`no WebGL in a worker`);let t=t=>{let n=e.createProgram();for(let[r,i]of[[e.VERTEX_SHADER,p],[e.FRAGMENT_SHADER,t]]){let t=e.createShader(r);e.shaderSource(t,i),e.compileShader(t),e.attachShader(n,t)}if(e.linkProgram(n),!e.getProgramParameter(n,e.LINK_STATUS))throw Error(`the packer: `+e.getAttachedShaders(n).map(t=>e.getShaderInfoLog(t)).join(` `)+e.getProgramInfoLog(n));return e.useProgram(n),e.uniform1i(e.getUniformLocation(n,`src`),0),e.uniform1i(e.getUniformLocation(n,`table`),1),{p:n,part:e.getUniformLocation(n,`part`),light:e.getUniformLocation(n,`light`),at:e.getUniformLocation(n,`at`)}},r=()=>{let t=e.createTexture();e.bindTexture(e.TEXTURE_2D,t);for(let t of[e.TEXTURE_MIN_FILTER,e.TEXTURE_MAG_FILTER])e.texParameteri(e.TEXTURE_2D,t,e.NEAREST);return t};for(let t of[e.UNPACK_ALIGNMENT,e.PACK_ALIGNMENT])e.pixelStorei(t,1);e.pixelStorei(e.UNPACK_COLORSPACE_CONVERSION_WEBGL,e.NONE),e.activeTexture(e.TEXTURE1),r();let i=e=>[...e,...Array(256-e.length).fill(0)];e.texImage2D(e.TEXTURE_2D,0,e.R8UI,256,10,0,e.RED_INTEGER,e.UNSIGNED_BYTE,new Uint8Array([...l.flatMap(c),...l.flatMap(i),...i(o()),...i(a())])),e.activeTexture(e.TEXTURE0);let s=r(),u=r(),d=e.createFramebuffer(),y=new Map,b=e=>{let n=y.get(e);return n||y.set(e,n=t(f(e))),n},x=new Map,S=null,C=0,w=0;e.bindFramebuffer(e.FRAMEBUFFER,d);let T=t=>e.framebufferTexture2D(e.FRAMEBUFFER,e.COLOR_ATTACHMENT0,e.TEXTURE_2D,t,0),E=0,D=0,O=0,k=[];function A(){if(!k.length)return;let t=D+O,r=new Uint8Array(C*t*16);T(u),e.readPixels(0,0,C,t,e.RGBA_INTEGER,e.UNSIGNED_INT,new Uint32Array(r.buffer));let{x:i,y:a}=k[0],o=(a*C+i)*16;if(e.isContextLost()||!r.subarray(o,o+8).some(e=>e>0))throw Error(`the card packs no pictures`);for(let e of k)for(let t=0;t<e.rows;t++)e.to.set(r.subarray(((e.y+t)*C+e.x)*16,((e.y+t)*C+e.x+e.cols)*16),t*e.cols*16);k=[],E=D=O=0,n(r)}function j(t,n,r,i,a,o,s){let c=v(i,o),l=v(a,o),d=b(o);for(let o=0;o<l;){let f=Math.min(_,l-o);E+c>C&&(E=0,D+=O,O=0),(c>C||D+f>w)&&(A(),(c>C||f>w)&&(C=Math.max(g,C,c),w=_,e.bindTexture(e.TEXTURE_2D,u),e.texImage2D(e.TEXTURE_2D,0,e.RGBA32UI,C,w,0,e.RGBA_INTEGER,e.UNSIGNED_INT,null))),T(u),e.bindTexture(e.TEXTURE_2D,t),e.useProgram(d.p),e.uniform4i(d.part,n,r,i,a),e.uniform2i(d.at,E,D-o);for(let t=0;t<f;t+=h)e.viewport(E,D+t,c,Math.min(h,f-t)),e.drawArrays(e.TRIANGLES,0,3);k.push({x:E,y:D,cols:c,rows:f,to:s.subarray(o*c*16,(o+f)*c*16)}),E+=c,O=Math.max(O,f),o+=f}}return{ready(){for(let e of[6,4])b(e);S??=t(m)},squares(t){let r=[],i=t.map(({levels:t,size:n,side:i,light:a})=>{let o=M(n,n,1,i).map(e=>e.data);return t.forEach((c,l)=>{let u=Math.max(1,n>>l);e.bindTexture(e.TEXTURE_2D,s),e.texImage2D(e.TEXTURE_2D,0,e.RGBA8,u,u,0,e.RGBA,e.UNSIGNED_BYTE,c),r.push(c),t.length>1?j(s,0,0,u,u,i,o[l]):N(0,n,n,i,a,o)}),o});return A(),P(),n(...r),i},picture(t,n,r,i){let a=t.width,o=t.height/n,c=M(a,o,n,r);e.bindTexture(e.TEXTURE_2D,s),t instanceof ImageBitmap?e.texImage2D(e.TEXTURE_2D,0,e.RGBA8,e.RGBA,e.UNSIGNED_BYTE,t):e.texImage2D(e.TEXTURE_2D,0,e.RGBA8,a,t.height,0,e.RGBA,e.UNSIGNED_BYTE,t.data);for(let e=0;e<n;e++)N(e*o,a,o,r,i,c.map(({data:t})=>{let r=t.length/n;return t.subarray(e*r,(e+1)*r)}));return A(),P(),c}};function M(e,t,n,r){return Array.from({length:Math.floor(Math.log2(Math.max(e,t)))+1},(i,a)=>{let o=Math.max(1,e>>a),s=Math.max(1,t>>a);return{width:o,height:s,data:new Uint8Array(v(o,r)*v(s,r)*16*n)}})}function N(n,i,a,o,c,l){let u=s,d=n;l.forEach((n,s)=>{let f=Math.max(1,i>>s),p=Math.max(1,a>>s);if(j(u,0,d,f,p,o,n),s===l.length-1)return;let h=Math.max(1,f>>1),g=Math.max(1,p>>1),_=h+`x`+g,v=x.get(_);v||(x.set(_,v=r()),e.texImage2D(e.TEXTURE_2D,0,e.RGBA8,h,g,0,e.RGBA,e.UNSIGNED_BYTE,null)),S??=t(m),e.useProgram(S.p),e.uniform4i(S.part,0,d,f,p),e.uniform1i(S.light,+!!c),e.bindTexture(e.TEXTURE_2D,u),T(v),e.viewport(0,0,h,g),e.drawArrays(e.TRIANGLES,0,3),u=v,d=0})}function P(){for(let t of x.values())e.deleteTexture(t);x.clear(),e.bindTexture(e.TEXTURE_2D,s),e.texImage2D(e.TEXTURE_2D,0,e.RGBA8,1,1,0,e.RGBA,e.UNSIGNED_BYTE,null)}}function d(e){for(let t=0;;t++)try{return e(y??=u())}catch(e){if(y=null,t===2)throw e}}var f,p,m,h,g,_,v,y,b,x,S;function C(){return(C=e((()=>{t(),i(),r(),f=e=>`#version 300 es
precision highp float; precision highp int; precision highp sampler2D; precision highp usampler2D;
const int S = ${e}, N = S * S;
uniform sampler2D src; uniform usampler2D table;
/** The picture's part and its size. */
uniform ivec4 part;
/** Where in the target its blocks begin. */
uniform ivec2 at;
out uvec4 made;
const float FOUR[4] = float[4](0.0, 21.0, 43.0, 64.0);
const float SIX[6] = float[6](0.0, 12.0, 25.0, 39.0, 52.0, 64.0);
${e===6?`const float BACK[54] = float[54](`+s.flatMap(e=>e.back.flat()).map(e=>e.toFixed(5)).join(`, `)+`);`:``}
vec4 px[N];
uint word[4];
uint pen;
int scale, side, steps;
bool split;
uvec2 point[36];
vec2 share[N];
struct Ends { vec4 a; vec4 b; };
Ends best; float least; int won; uvec2 bestPoint[36];

uint code(uint v) { return texelFetch(table, ivec2(int(v), scale), 0).r; }
float value(uint c) { return float(texelFetch(table, ivec2(int(c), 4 + scale), 0).r); }
vec4 snap(vec4 v) { uvec4 u = uvec4(clamp(floor(v + 0.5), 0.0, 255.0)); return vec4(value(code(u.x)), value(code(u.y)), value(code(u.z)), value(code(u.w))); }
void put(uint v, uint n) {
  uint at = pen >> 5, by = pen & 31u;
  word[at] |= v << by;
  if (by + n > 32u) word[at + 1u] |= v >> (32u - by);
  pen += n;
}
void putThrees(uint c[5], int n, uint bits) {
  uint low = (1u << bits) - 1u, all = 0u, k = 1u;
  for (int j = 0; j < n; j++) { all += (c[j] >> bits) * k; k *= 3u; }
  uint t = texelFetch(table, ivec2(int(all), 8), 0).r;
  for (int j = 0; j < n; j++) { uint most = j == 2 || j == 4 ? 1u : 2u; put(c[j] & low, bits); put(t & ((1u << most) - 1u), most); t >>= most; }
}
void putEnds(vec4 a, vec4 b, bool bare) {
  uvec4 u = uvec4(a + 0.5), v = uvec4(b + 0.5);
  uint c[8] = uint[8](code(u.x), code(v.x), code(u.y), code(v.y), code(u.z), code(v.z), code(u.w), code(v.w));
  if (scale == 3) {
    for (int i = 0; i < 6; i += 3) {
      uint q = texelFetch(table, ivec2(int((c[i] >> 4) + 5u * (c[i + 1] >> 4) + 25u * (c[i + 2] >> 4)), 9), 0).r;
      put(c[i] & 15u, 4u); put(q & 7u, 3u); put(c[i + 1] & 15u, 4u); put((q >> 3) & 3u, 2u); put(c[i + 2] & 15u, 4u); put(q >> 5, 2u);
    }
    return;
  }
  uint bits = scale == 0 ? 3u : scale == 1 ? 4u : 6u;
  putThrees(uint[5](c[0], c[1], c[2], c[3], c[4]), 5, bits);
  putThrees(uint[5](c[5], c[6], c[7], 0u, 0u), bare ? 1 : 3, bits);
}
Ends spread(vec4 mask) {
  vec4 mean = vec4(0.0), low = vec4(255.0), high = vec4(0.0);
  for (int i = 0; i < N; i++) { vec4 c = px[i] * mask; mean += c / float(N); low = min(low, c); high = max(high, c); }
  mat4 m = mat4(0.0);
  for (int i = 0; i < N; i++) { vec4 d = px[i] * mask - mean; m += outerProduct(d, d); }
  vec4 spans = high - low, way = m[0];
  if (spans.y >= max(spans.x, max(spans.z, spans.w))) way = m[1]; else if (spans.z >= max(spans.x, spans.w)) way = m[2]; else if (spans.w > spans.x) way = m[3];
  for (int i = 0; i < 6; i++) { vec4 w = m * way; float l = max(max(abs(w.x), abs(w.y)), max(abs(w.z), abs(w.w))); if (l < 1e-3) break; way = w / l; }
  way /= max(length(way), 1e-6);
  float near = 1e6, far = -1e6;
  for (int i = 0; i < N; i++) { float t = dot(px[i] * mask - mean, way); near = min(near, t); far = max(far, t); }
  return Ends(mean + way * near, mean + way * far);
}
float one(uint s) { if (steps == 8) return float(s) * 9.0 + (s > 3u ? 1.0 : 0.0); return steps == 6 ? SIX[s] : FOUR[s]; }
vec2 worth(uvec2 p) { return vec2(one(p.x), one(p.y)); }
uvec2 nearest(vec2 v) { float most = float(steps - 1); return uvec2(clamp(floor(v * most + 0.5), 0.0, most)); }
void choose(Ends e) {
  vec4 d = e.b - e.a; vec2 k = split ? vec2(dot(d.rgb, d.rgb), d.a * d.a) : vec2(dot(d, d));
  k = 1.0 / max(k, vec2(1e-6));
  vec2 ideal[N];
  for (int i = 0; i < N; i++) { vec4 c = (px[i] - e.a) * d; float s = c.r + c.g + c.b; ideal[i] = clamp((split ? vec2(s, c.a) : vec2(s + c.a)) * k, 0.0, 1.0); }
  if (side == S) { for (int i = 0; i < N; i++) { point[i] = nearest(ideal[i]); share[i] = worth(point[i]) / 64.0; } return; }
${e===6?`  int o = side == 4 ? 0 : 4; vec2 rows[30];
  for (int y = 0; y < 6; y++) for (int x = 0; x < side; x++) { vec2 s = vec2(0.0); for (int i = 0; i < 6; i++) s += ideal[y * 6 + i] * BACK[(o + x) * 6 + i]; rows[y * side + x] = s; }
  for (int y = 0; y < side; y++) for (int x = 0; x < side; x++) { vec2 s = vec2(0.0); for (int i = 0; i < 6; i++) s += rows[i * side + x] * BACK[(o + y) * 6 + i]; point[y * side + x] = nearest(s); }
  for (int y = 0; y < 6; y++) for (int x = 0; x < 6; x++) {
    int gx = (205 * x * (side - 1) + 32) >> 6, gy = (205 * y * (side - 1) + 32) >> 6, fx = gx & 15, fy = gy & 15, p = (gy >> 4) * side + (gx >> 4), both = (fx * fy + 8) >> 4;
    vec2 s = vec2(8.0) + worth(point[p]) * float(16 + both - fx - fy);
    if (fx > both) s += worth(point[p + 1]) * float(fx - both);
    if (fy > both) s += worth(point[p + side]) * float(fy - both);
    if (both > 0) s += worth(point[p + side + 1]) * float(both);
    share[y * 6 + x] = floor(s / 16.0) / 64.0;
  }`:``}
}
float miss(Ends e) {
  vec4 d = e.b - e.a; float sum = 0.0;
  for (int i = 0; i < N; i++) { vec2 s = share[i]; vec4 c = px[i] - e.a - d * (split ? s.xxxy : s.xxxx); sum += dot(c, c); }
  return sum;
}
Ends suited(Ends old) {
  vec2 aa = vec2(0.0), ab = vec2(0.0), bb = vec2(0.0); vec4 ta = vec4(0.0), tb = vec4(0.0);
  for (int i = 0; i < N; i++) { vec2 s = split ? share[i] : share[i].xx, r = 1.0 - s; aa += r * r; ab += r * s; bb += s * s; ta += px[i] * r.xxxy; tb += px[i] * s.xxxy; }
  vec2 det = aa * bb - ab * ab; bvec2 known = greaterThan(abs(det), vec2(1e-2)); vec2 by = mix(vec2(1.0), det, known);
  return Ends(mix(old.a, (ta * bb.xxxy - tb * ab.xxxy) / by.xxxy, known.xxxy), mix(old.b, (tb * aa.xxxy - ta * ab.xxxy) / by.xxxy, known.xxxy));
}
void take(int way, bool bare) {
${e===6?`  side = 6 - way; steps = way == 1 ? 6 : 4; split = way == 2;
  scale = bare ? (way == 0 ? 3 : way == 1 ? 2 : 1) : (way == 0 ? 0 : 1);`:`  side = 4; split = way == 2; steps = split ? 4 : 8; scale = split ? 1 : 2;`}
}
void main() {
  ivec2 block = (ivec2(gl_FragCoord.xy) - at) * S;
  float low = 255.0, high = 0.0;
  for (int i = 0; i < N; i++) {
    px[i] = floor(texelFetch(src, part.xy + min(block + ivec2(i % S, i / S), part.zw - 1), 0) * 255.0 + 0.5); low = min(low, px[i].a); high = max(high, px[i].a);
  }
  bool bare = ${e===6?`low > 254.5`:`false`}, cut = high - low > 4.0;
  // The line of all four values, and that of colour alone.
  Ends line[2];
  for (int k = 0; k < 2; k++) if (k == 0 || cut) line[k] = spread(k == 0 ? vec4(1.0) : vec4(1.0, 1.0, 1.0, 0.0));
  line[1] = Ends(vec4(line[1].a.rgb, low), vec4(line[1].b.rgb, high));
  least = 1e12;
  // All in one loop, three rounds for each way: said once, or browsers take seconds to make a shader of it.
  Ends e; bool over = false;
  for (int t = 0; t < 9; t++) {
    int way = t / 3;
    if (t == way * 3) { over = ${e===6?`way == 2 && !cut`:`way == 1 || (way == 2 && !cut)`}; take(way, bare); e = line[way == 2 ? 1 : 0]; }
    if (over) continue;
    choose(e);
    e = suited(e);
    Ends s = Ends(snap(e.a), snap(e.b)); float m = miss(s);
    if (m < least) { best = s; least = m; won = way; bestPoint = point; } else if (t > way * 3) over = true;
  }
  int way = won; take(way, bare);
  vec4 a = best.a, b = best.b; bool turned = dot(b.rgb, vec3(1.0)) < dot(a.rgb, vec3(1.0));
  if (turned) { a = best.b; b = best.a; }
  word = uint[4](0u, 0u, 0u, 0u); pen = 0u;
  put(way == 2 ? 0x442u : ${e===6?`way == 1 ? 0xe3u : 0x108u`:`0x53u`}, 11u); put(0u, 2u); put(bare ? 8u : 12u, 4u);
  putEnds(a, b, bare);
  if (split) word[1] |= 3u << 30;
  uint first[4] = word; uint last = uint(steps - 1);
  word = uint[4](0u, 0u, 0u, 0u); pen = 0u;
  if (way == 1) {
    for (int i = 0; i < 25; i += 5) {
      uint c[5];
      for (int j = 0; j < 5; j++) { uint s = bestPoint[i + j].x; c[j] = (0x135420u >> ((turned ? last - s : s) * 4u)) & 15u; }
      putThrees(c, 5, 1u);
    }
  } else for (int i = 0; i < side * side; i++) { uvec2 s = bestPoint[i]; if (turned) s = uvec2(last) - s; put(s.x, steps == 8 ? 3u : 2u); if (split) put(s.y, 2u); }
  // The steps lie in the block from its other end, the last bit first.
  uvec4 all;
  for (int i = 0; i < 4; i++) {
    uint v = word[3 - i];
    v = ((v >> 1) & 0x55555555u) | ((v & 0x55555555u) << 1); v = ((v >> 2) & 0x33333333u) | ((v & 0x33333333u) << 2); v = ((v >> 4) & 0x0f0f0f0fu) | ((v & 0x0f0f0f0fu) << 4); v = ((v >> 8) & 0x00ff00ffu) | ((v & 0x00ff00ffu) << 8);
    all[i] = first[i] | (v >> 16) | (v << 16);
  }
  made = all;
}`,p=`#version 300 es
void main() { gl_Position = vec4(vec2(gl_VertexID & 1, gl_VertexID >> 1) * 4.0 - 1.0, 0.0, 1.0); }`,m=`#version 300 es
precision highp float; precision highp sampler2D;
uniform sampler2D src; uniform ivec4 part; uniform bool light; out vec4 made;
void main() {
  ivec2 p = ivec2(gl_FragCoord.xy) * 2, last = part.zw - 1;
  vec4 a = texelFetch(src, part.xy + min(p, last), 0), b = texelFetch(src, part.xy + min(p + ivec2(1, 0), last), 0), c = texelFetch(src, part.xy + min(p + ivec2(0, 1), last), 0), d = texelFetch(src, part.xy + min(p + ivec2(1, 1), last), 0);
  made = (a + b + c + d) * 0.25;
  if (light) made.rgb = sqrt((a.rgb * a.rgb + b.rgb * b.rgb + c.rgb * c.rgb + d.rgb * d.rgb) * 0.25);
}`,h=64,g=256,_=1024,v=(e,t)=>Math.ceil(e/t),y=null,b=e=>d(t=>t.squares(e)),x=()=>d(e=>e.ready()),S=(...e)=>d(t=>t.picture(...e))})))()}var w;function T(){return(T=e((()=>{C(),w=self.postMessage,self.onmessage=({data:e})=>{let{id:t}=e;try{if(`ready`in e){x(),w({id:t});return}if(`squares`in e){let n=b(e.squares);w({id:t,blocks:n},n.flat().map(e=>e.buffer));return}let n=S(e.picture,e.layers,e.side,e.light);e.picture instanceof ImageBitmap&&e.picture.close(),w({id:t,levels:n},n.map(e=>e.data.buffer))}catch(e){w({id:t,error:String(e)})}},typeof WorkerGlobalScope<`u`&&self.name.startsWith(`~`)&&self.postMessage(`\0here`)})))()}T();