const $ = (q, r = document) => r.querySelector(q), $$ = (q, r = document) => [...r.querySelectorAll(q)];
const calm = matchMedia('(prefers-reduced-motion: reduce)');

/* ---------- where the code lives: set once, at the top of index.html ---------- */
const { repo } = document.documentElement.dataset;
$$('[data-repo]').forEach(a => { if (a.tagName === 'A') a.href = repo; });
$$('[data-clone]').forEach(p => p.textContent = `git clone ${repo} ${p.dataset.clone}`.trim());

/* ---------- the bar is clear over the film at the top, white after it ---------- */
const bar = $('.bar'); new IntersectionObserver(([e]) => bar.classList.toggle('past', !e.isIntersecting), { rootMargin: '-30% 0px 0px' }).observe($('.top'));

/* ---------- films play while you can see them ---------- */
const still = calm.matches, seen = new Set(), films = $$('video[data-auto]');
const roll = v => { if (still || !seen.has(v)) v.pause(); else v.play().catch(() => {}); };
const watch = new IntersectionObserver(list => { for (const { target: v, isIntersecting: on } of list) { on ? seen.add(v) : seen.delete(v); if (on && v.dataset.src) { v.src = v.dataset.src; delete v.dataset.src; } roll(v); } }, { rootMargin: '120px 0px' });
films.forEach(v => watch.observe(v));

/* ---------- the trailer waits for a click, so it can start with its sound ---------- */
const trailer = $('#trailer'), film = trailer.parentElement, hold = $('#hold'), loud = $('#loud'), seek = $('#seek'), clock = t => `0:${String(Math.floor(t)).padStart(2, '0')}`;
let dragging = false, idle;
const place = () => { const all = trailer.duration || 30; if (!dragging) seek.value = trailer.currentTime; seek.max = all; seek.style.setProperty('--at', seek.value / all * 100 + '%'); seek.setAttribute('aria-valuetext', clock(seek.value)); seek.nextElementSibling.textContent = `${clock(seek.value)} / ${clock(all)}`; if (!trailer.paused) requestAnimationFrame(place); };
const near = () => { film.classList.remove('idle'); clearTimeout(idle); idle = setTimeout(() => film.classList.toggle('idle', !trailer.paused && !dragging), 2500); };      // the controls step aside while it plays
const flip = () => { trailer.paused ? trailer.play().catch(() => {}) : trailer.pause(); };
for (const e of ['play', 'pause', 'seeked', 'loadedmetadata']) trailer.addEventListener(e, () => { const on = !trailer.paused; film.classList.toggle('playing', on); hold.setAttribute('aria-label', on ? 'Pause' : 'Play'); place(); near(); });
trailer.addEventListener('volumechange', () => { film.classList.toggle('mute', trailer.muted); loud.setAttribute('aria-label', trailer.muted ? 'Unmute' : 'Mute'); });
trailer.addEventListener('ended', () => { const back = film.contains(document.activeElement); film.classList.add('fresh'); trailer.load(); if (back) $('#begin').focus({ preventScroll: true }); });      // back to the picture and the big button
$('#begin').onclick = () => { film.classList.remove('fresh'); flip(); hold.focus({ preventScroll: true }); };
hold.onclick = flip; trailer.onclick = () => { if (!film.classList.contains('fresh')) flip(); }; loud.onclick = () => { trailer.muted = !trailer.muted; };
for (const e of ['pointermove', 'pointerdown', 'focusin', 'keydown']) film.addEventListener(e, near);
seek.oninput = () => { dragging = true; trailer.currentTime = +seek.value; place(); }; seek.onchange = () => { dragging = false; near(); };

/* ---------- the opening film goes from night to day to evening; the buttons show which it is, and jump to the second it begins ---------- */
const sky = $('#sky'), skies = $$('[data-sky]');
const lit = () => { const t = (sky.currentTime + .6) % (sky.duration || 20), now = skies.findLast(b => t >= +b.dataset.sky); skies.forEach(b => b.setAttribute('aria-pressed', b === now)); };
sky.addEventListener('timeupdate', lit); sky.addEventListener('seeked', lit);
skies.forEach(b => b.onclick = () => { sky.currentTime = +b.dataset.sky; });

/* ---------- what drives between the sections: as far as you scroll, and backwards when you scroll back ---------- */
const roads = $$('.road').map(el => ({ el, all: [...el.children], at: null }));
const bend = (x, y, u, v, l) => { const d = Math.min(Math.hypot(u - x, v - y), 2 * l - .1), a = Math.atan2(v - y, u - x) - Math.acos(d / 2 / l); return `M${x} ${y}L${(x + l * Math.cos(a)).toFixed(1)} ${(y + l * Math.sin(a)).toFixed(1)} ${u.toFixed(1)} ${v.toFixed(1)}`; };      // a leg with a knee
function steer(r, k) {
  const wide = r.el.clientWidth, last = r.el.classList.contains('last'), scale = innerWidth <= 560 ? .72 : 1, room = wide / scale;
  r.all.forEach((v, i) => {
    const own = v.viewBox.baseVal.width, x = !last ? k * (room - own) : i === 2 ? room * (.66 + .1 * k) : -380 + k * (room * .64) - (i ? 0 : 74);
    v.style.setProperty('--x', x.toFixed(1) + 'px'); v.style.setProperty('--d', x.toFixed(1)); v.style.setProperty('--turn', Math.cos(x / 14).toFixed(3));
    if (v.classList.contains('bike')) [['.near', 0], ['.far', Math.PI]].forEach(([n, o]) => { const a = x / 22 + o; $(n, v).setAttribute('d', bend(20, -30, 26 + 5.5 * Math.cos(a), -10.5 + 5.5 * Math.sin(a), 13)); });
    $$('.leg', v).forEach(l => { const { x: hip, k: o, d } = l.dataset, a = x / (d ? 4 : 8) + o * Math.PI, h = d ? 11 : 25, u = +hip + Math.cos(a) * (d ? 4 : 8), up = Math.max(0, Math.sin(a)) * (d ? 2 : 4); l.setAttribute('d', bend(+hip, -h, u, -up, h / 2 + .4) + (d ? '' : 'h4')); });
  });
}
const goal = r => { const top = r.el.getBoundingClientRect().top, end = document.documentElement.scrollHeight - innerHeight - scrollY, stop = Math.max(60, top - end); return Math.min(1, Math.max(0, (innerHeight - top) / (innerHeight - stop))); };
let rolling = false;
const roll_on = () => { let more = false; for (const r of roads) { const k = still ? .5 : goal(r), d = k - (r.at ?? k); if (r.at === k) continue; r.at = Math.abs(d) < .0004 || r.at === null ? k : r.at + d * .14; steer(r, r.at); more ||= r.at !== k; } rolling = more; if (more) requestAnimationFrame(roll_on); };
const wake = () => { if (!rolling) { rolling = true; requestAnimationFrame(roll_on); } };
addEventListener('scroll', wake, { passive: true }); addEventListener('resize', () => { roads.forEach(r => r.at = null); wake(); }); wake();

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
