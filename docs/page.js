const $ = (q, r = document) => r.querySelector(q), $$ = (q, r = document) => [...r.querySelectorAll(q)];
const calm = matchMedia('(prefers-reduced-motion: reduce)'), mix = (a, b, t) => a + (b - a) * t;

/* ---------- where the code lives: worked out from the address when hosted on GitHub Pages ---------- */
const who = location.hostname.match(/^([\w-]+)\.github\.io$/)?.[1];
if (who) {
  const repo = `https://github.com/${who}/${location.pathname.split('/')[1] || location.hostname}`;
  $$('[data-repo]').forEach(a => { a.href = repo + a.dataset.repo; a.hidden = false; });
  $('#clone').textContent = `git clone ${repo} jaywalk && cd jaywalk`;
}

/* ---------- the name: painted on the road, then peeled off it into the bar as you scroll ---------- */
const mark = $('.mark'), bar = $('.bar'), top_ = $('.top'), say = $('.say');
let wide = 0, tall = 0;
function measure() { wide = mark.offsetWidth; tall = mark.offsetHeight; peel(); }
function peel() {
  const W = document.documentElement.clientWidth, H = top_.offsetHeight, side = parseFloat(getComputedStyle(bar.firstElementChild).paddingLeft);
  let t = Math.min(1, Math.max(0, scrollY / (H * .78))); if (calm.matches) t = t > .5 ? 1 : 0;
  const e = t * t * (3 - 2 * t), small = 30 / 200;
  // on the road: its foot near the bottom edge, lying nearly flat, stretched as road lettering is, so that a driver reads it
  const big = Math.min(W * .78, H * 1.4) / wide, foot = H - H * .035;
  const s = Math.exp(mix(Math.log(big), Math.log(small), e)), x = mix(W * .455, side + wide * small / 2, e), y = mix(foot, 47, e ** .8);
  mark.style.transform = `translate(${x - wide / 2}px, ${y - tall}px) scale(${s}) perspective(${mix(420, 4000, e)}px) rotateX(${mix(58, 0, Math.min(1, e * 1.25))}deg) scaleY(${mix(W < H ? 4 : 2.1, 1, e)})`;
  const c = Math.min(1, Math.max(0, (t - .6) / .3)); mark.style.color = `rgb(${[27, 32, 38].map(v => Math.round(mix(255, v, c)))})`; mark.style.opacity = mix(.93, 1, e);
  mark.classList.toggle('painted', t < .4); say.style.opacity = Math.max(0, 1 - t * 1.9); say.inert = t > .5; bar.style.setProperty('--arrived', Math.min(1, Math.max(0, (t - .7) / .3)));
}
document.documentElement.classList.add('js');
document.fonts.load('900 200px Overpass').finally(measure); measure();
addEventListener('scroll', () => requestAnimationFrame(peel), { passive: true }); addEventListener('resize', measure);

/* ---------- films play while you can see them ---------- */
let still = calm.matches; const seen = new Set(), films = $$('video[data-auto]');
const roll = v => { if (still || !seen.has(v)) v.pause(); else v.play().catch(() => {}); };
const watch = new IntersectionObserver(list => { for (const { target: v, isIntersecting: on } of list) { on ? seen.add(v) : seen.delete(v); if (on && v.dataset.src) { v.src = v.dataset.src; delete v.dataset.src; } roll(v); } }, { rootMargin: '120px 0px' });
films.forEach(v => watch.observe(v));
const motion = $('.motion'), tell = () => motion.textContent = still ? 'Play videos' : 'Pause videos'; tell();
motion.onclick = () => { still = !still; tell(); films.forEach(roll); drive.play(!still); };
const loud = $('#loud'), trailer = $('#trailer');
loud.onclick = () => { trailer.muted = !trailer.muted; if (!trailer.muted) { trailer.currentTime = 0; trailer.play(); } loud.textContent = trailer.muted ? 'Sound on' : 'Sound off'; };

/* ---------- play, simulate, replay ---------- */
const verbs = $$('.verbs a'), parts = $$('.what');
const light = () => { const mid = innerHeight / 2; let best = 0, far = 1e9; parts.forEach((p, i) => { const b = p.getBoundingClientRect(), d = Math.abs((b.top + b.bottom) / 2 - mid); if (d < far) { far = d; best = i; } }); verbs.forEach((a, i) => a.classList.toggle('on', i === best)); };
addEventListener('scroll', light, { passive: true }); light();

/* ---------- copy ---------- */
$$('.run').forEach(r => { const b = document.createElement('button'); b.textContent = 'Copy'; b.onclick = async () => { try { await navigator.clipboard.writeText($('pre', r).textContent.trim()); b.textContent = 'Copied'; } catch { b.textContent = 'Not allowed'; } setTimeout(() => b.textContent = 'Copy', 1500); }; r.append(b); });

/* ---------- where we are in the docs ---------- */
const links = $$('.toc a'), places = links.map(a => $(a.hash));
const spy = () => { let k = 0; places.forEach((p, i) => { if (p.getBoundingClientRect().top < innerHeight * .35) k = i; }); links.forEach((a, i) => i === k ? a.setAttribute('aria-current', 'true') : a.removeAttribute('aria-current')); };
addEventListener('scroll', spy, { passive: true }); spy();

/* ---------- one real drive: all cameras are parts of one film, so they are always in step ---------- */
const drive = (() => {
  const film = Object.assign(document.createElement('video'), { muted: true, loop: true, playsInline: true, preload: 'auto' });
  const main = $('.main'), big = $('.main canvas'), pen = big.getContext('2d'), small = $$('.small canvas'), wipe = $('.wipe'), trace = $('.trace canvas'), clock = $('.tools output'), playing = $('#go');
  const show = { objects: true, lanes: true }, TINT = ['#ff7a1a', '#3ddc84', '#46a6ff', '#dfe5ea']; let asked = false, log = null, cut = .62, near = false, on = !still;
  const now = () => Math.min(log.speed.length - 1, Math.round(film.currentTime * log.hz));
  function draw() {
    if (!log) return; const W = big.width, H = big.height, f = log.frames[now()], x = Math.round(W * cut), k = W / log.size[0], ready = film.readyState > 1;
    if (ready) { pen.drawImage(film, 0, 0, 960, 540, 0, 0, W, H); }
    pen.lineCap = 'round';
    const lines = (a, c, w) => { pen.beginPath(); for (let i = 0; i < a.length; i += 4) { pen.moveTo(a[i] * k, a[i + 1] * k); pen.lineTo(a[i + 2] * k, a[i + 3] * k); } pen.strokeStyle = c; pen.lineWidth = w * k; pen.stroke(); };
    const marks = () => { if (show.lanes) lines(f.l, '#f6b60d', 3); if (show.objects) for (const [kind, , , box] of f.b) lines(box, TINT[kind], kind === 3 ? 1.2 : 2.6); };
    marks();
    if (ready) { pen.save(); pen.beginPath(); pen.rect(x, 0, W - x, H); pen.clip(); pen.drawImage(film, 960, 0, 960, 540, 0, 0, W, H); marks(); pen.restore(); }
    if (ready) small.forEach((c, i) => c.getContext('2d').drawImage(film, i * 480 + (i === 3 ? 90 : 0), 540, i === 3 ? 300 : 480, 300, 0, 0, c.width, c.height));
    plot();
  }
  function plot() {
    const dpr = Math.min(2, devicePixelRatio || 1), w = trace.clientWidth, h = trace.clientHeight, n = log.speed.length, p = trace.getContext('2d'), i = now(), foot = h - 24, X = j => j / (n - 1) * w, Y = v => foot - v / 14 * (foot - 22);
    if (trace.width !== Math.round(w * dpr)) { trace.width = Math.round(w * dpr); trace.height = Math.round(h * dpr); } p.setTransform(dpr, 0, 0, dpr, 0, 0); p.clearRect(0, 0, w, h);
    for (let j = 0; j < n; j++) if (log.brake[j] > .02) { p.fillStyle = `rgba(255, 122, 26, ${.12 + .55 * log.brake[j]})`; const from = Math.round(j / n * w); p.fillRect(from, 22, Math.round((j + 1) / n * w) - from, foot - 22); }
    p.beginPath(); log.speed.forEach((v, j) => p[j ? 'lineTo' : 'moveTo'](X(j), Y(v))); p.strokeStyle = '#fff'; p.lineWidth = 2.5; p.lineJoin = 'round'; p.stroke();
    p.font = '600 14px Overpass'; p.fillStyle = '#d5dbe0'; p.textBaseline = 'top'; p.fillText('Speed', 0, 2);
    p.fillStyle = '#ff9d57'; p.fillText('Brake', 54, 2);
    p.fillStyle = '#aab4bd'; for (let s = 0; s <= 20; s += 5) { const t = s + ' s', q = Math.min(w - p.measureText(t).width, s * log.hz / (n - 1) * w); p.fillText(t, q, foot + 8); }
    p.fillStyle = '#f6b60d'; p.fillRect(X(i) - 1.5, 22, 3, foot - 22); p.beginPath(); p.arc(X(i), Y(log.speed[i]), 6, 0, 7); p.fill();
    clock.textContent = `${(i / log.hz).toFixed(1).padStart(4)} s  ${(log.speed[i] * 3.6).toFixed(0).padStart(2)} km/h  brake ${(log.brake[i] * 100).toFixed(0).padStart(3)}%`;
  }
  const loop = () => { draw(); if (!film.paused && near) requestAnimationFrame(loop); };
  const play = go => { on = go; playing.textContent = go ? 'Pause' : 'Play'; if (go && near && film.src) film.play().then(loop).catch(() => {}); else film.pause(); };
  film.onseeked = film.onloadeddata = draw; playing.onclick = () => play(!on);
  const wiped = c => { cut = Math.min(.98, Math.max(.02, c)); wipe.style.left = cut * 100 + '%'; wipe.setAttribute('aria-valuenow', Math.round(cut * 100)); draw(); };
  main.onpointerdown = e => { main.setPointerCapture(e.pointerId); main.onpointermove(e); };
  main.onpointermove = e => { if (e.buttons || e.type === 'pointerdown') { const b = main.getBoundingClientRect(); wiped((e.clientX - b.left) / b.width); } };
  wipe.onkeydown = e => { const d = { ArrowLeft: -.04, ArrowRight: .04 }[e.key]; if (d) { e.preventDefault(); wiped(cut + d); } };
  const seek = e => { const b = trace.getBoundingClientRect(); film.currentTime = Math.min(.999, Math.max(0, (e.clientX - b.left) / b.width)) * (film.duration || 20); };
  trace.onpointerdown = e => { trace.setPointerCapture(e.pointerId); seek(e); }; trace.onpointermove = e => { if (e.buttons) seek(e); };
  $$('.tools [data-show]').forEach(b => b.onclick = () => { const k = b.dataset.show; show[k] = !show[k]; b.setAttribute('aria-pressed', show[k]); draw(); });
  new IntersectionObserver(async ([{ isIntersecting }]) => {
    near = isIntersecting; if (near && !asked) {             // the whole film at once: then jumping works on every server
      asked = true; const [data, whole] = await Promise.all([fetch('media/drive.json').then(r => r.json()), fetch('media/drive.mp4').then(r => r.blob())]);
      log = data; film.src = URL.createObjectURL(whole); film.currentTime = 3.2;
    }
    if (!film.src) return;
    play(on);
  }, { rootMargin: '200px 0px' }).observe(main);
  addEventListener('resize', draw); playing.textContent = on ? 'Pause' : 'Play';
  return { play, film };
})();
