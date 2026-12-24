/* The first half second: a title over a morning drawn by hand, before anything else has loaded. A plain script on purpose.
   index.html loads it in <head> with <script src="journey/early.js" defer></script>, and the finished build writes it into the page itself (vite.config.ts); without either the journey feature loads it, about a second later.
   window.journeyTitle: progress(0..1) and leave() for the picture; `pressed` (when the start button was pressed, ms) and `ac` (the page's one AudioContext, made inside that press, because browsers allow sound only there);
   `hush()` (ends the wind of the dive);
   `up` (a phone held upright: the game waits), `turned(up)` called when that changes, `allow()` lets it be played upright. `wait(part)`, `got(part, error)`, `clear(all)`, `here()` and `fail(error)` tell how the loading goes (core/begin.ts): if it gets stuck or breaks, a card offers to try again; on a slow line (`alive(bytes, all)`) it says how far it is. No title when the address asks for a picture or a place. Robots start by themselves; `?gate` makes them press like anybody else. */
(function () {
  if (window.journeyTitle) return;
  var q = new URLSearchParams(location.search), base = document.currentScript && document.currentScript.src ? new URL('.', document.currentScript.src).href : 'journey/', calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
  var robot = navigator.webdriver && !q.has('gate'), none = q.has('shot') || q.has('at') || q.has('ll'), D = document, E = D.documentElement, standing = !none, asked = false, was = false;
  // ---- phones are held sideways
  var phone = !robot && matchMedia('(pointer: coarse)').matches && Math.min(screen.width, screen.height) < 600, tall = matchMedia('(orientation: portrait)'), turns = !!(D.fullscreenEnabled && E.requestFullscreen && screen.orientation && screen.orientation.lock);
  /** Fills the screen and turns it, where a page may do that (Android). Only inside a tap. */
  function wide() { var end = function () { setTimeout(function () { asked = true; rule(); }, 700); }; E.requestFullscreen({ navigationUI: 'hide' }).then(function () { return screen.orientation.lock('landscape'); }).then(end, end); }
  function rule() { var up = T.up = phone && tall.matches && !T.upright; if (up !== was) { was = up; if (T.turned) T.turned(up); } var show = up && !(standing && turns && !asked); if (show && !jr) turnPage(); if (jr) { jr.className = (show ? 'on' : '') + (standing ? ' clear' : ''); } E.classList.toggle('jr', show); if (T.el) T.el.classList.toggle('turn', show); }
  var jr = null, T = window.journeyTitle = { progress: function () {}, leave: function () {}, hush: null, none: none, pressed: 0, ac: null, up: false, upright: false, turned: null, rule: rule, allow: function () { T.upright = true; rule(); } };
  function turnPage() {
    var c = D.createElement('style'); c.textContent = '#jr{position:fixed;inset:0;z-index:60;display:none;flex-direction:column;align-items:center;justify-content:center;gap:26px;padding:0 28px;text-align:center;color:#17292c;background:linear-gradient(#8fa9b4 0%,#b9c4c2 34%,#e6d5bd 66%,#f3dcb9 100%);font:500 17px/1.4 Commissioner,system-ui,sans-serif;touch-action:manipulation}#jr.on{display:flex}#jr.clear{background:none;justify-content:flex-start;gap:min(26px,3vh);padding-top:calc(18.5vh + 27vw)}' +
      '#jr i{display:block;width:46px;height:84px;border:4px solid #17292c;border-radius:11px;box-sizing:border-box;position:relative;margin:4px 0;' + (calm ? 'transform:rotate(90deg)' : 'animation:jrt 2.8s cubic-bezier(.6,0,.2,1) infinite') + '}#jr i::after{content:"";position:absolute;left:50%;bottom:5px;width:14px;height:3px;margin-left:-7px;border-radius:2px;background:#17292c}@keyframes jrt{0%,22%{transform:none}58%,92%{transform:rotate(90deg)}100%{transform:none}}' +
      '#jr h2{margin:0;font-weight:800;font-size:clamp(24px,7.2vw,30px);line-height:1.08;letter-spacing:-.025em;text-wrap:balance}#jr p{margin:0;max-width:19em;text-wrap:balance}#jr div{display:flex;flex-direction:column;align-items:center;gap:12px;min-height:104px;opacity:0;visibility:hidden;transition:opacity .6s}#jr button{font:inherit;font-weight:700;color:inherit;background:rgba(255,250,240,.72);border:2px solid rgba(23,41,44,.55);border-radius:10px;padding:11px 20px 10px;touch-action:manipulation}';
    D.head.appendChild(c); jr = D.createElement('div'); jr.id = 'jr'; jr.setAttribute('role', 'dialog'); jr.setAttribute('aria-label', 'Turn your phone sideways'); jr.innerHTML = '<i></i><h2>Turn your phone sideways</h2><div><p>Nothing happens? Switch off the rotation lock.</p><button>Play upright</button></div>'; (D.body || E).appendChild(jr);
    jr.onclick = function (e) { if (e.target.tagName === 'BUTTON') { if (standing) press(); T.allow(); } else if (turns) wide(); };
    setTimeout(function () { jr.querySelector('div').style.opacity = 1; jr.querySelector('div').style.visibility = 'visible'; }, 5000);      // for a locked phone, and for apps that open links in a window of their own which never turns
  }
  // ---- a start that gets stuck or breaks: says so, offers to try again, and tells the owner at once where it stopped. It stands here because this runs before any of the game's code, which may itself be what never comes
  /** Seconds without anything new; the same when all is loaded and only the flight goes on; seconds of loading in all. Only while somebody is looking. */
  var STILL = 20, FLYING = 60, LONG = 90, parts = { code: 1 }, idle = 0, sum = 0, files = 0, beat = performance.now(), told = {}, card = null, broken = null, failed = false, loaded = false, over = false, gone = false;
  /** The line: bytes that have come so far of how many in all, since when, and when the last ones came (the page's own fetcher tells, vite.config.ts). A big file on a slow line is no standstill, and trying again would throw away what has come of it. PATIENT: ms after the press from which one is told how far it is. */
  var had = 0, whole = 0, since = 0, came = -1e9, seen = -1e9, PATIENT = 12000;
  T.alive = function (n, all) { came = performance.now(); since = since || came; had += n; whole = all; };
  function share() { return Math.min(95, Math.round(had / whole * 100)); }
  function open() { return Object.keys(parts).filter(function (n) { return parts[n] > 0; }).sort(); }
  /** To the counter and our own record: through the game's code (core/count.ts) if it is there. */
  function tell(name, facts, last) {
    if (told[name]) return; told[name] = 1; var s = D.querySelector('script[type=module]'), all = open(), f = { parts: all.join(' ').slice(0, 200), after_s: Math.round(performance.now() / 100) / 10, engine: T.engine || (navigator.gpu ? 'webgpu offered' : 'webgl2'), window: innerWidth + 'x' + innerHeight, release: (/\/r\/([0-9a-f]+)\//.exec(s ? s.src : '') || [])[1] || 'none', pressed: !!T.pressed }; if (had) { f.mb = Math.round(had / 1e5) / 10; f.of_mb = Math.round(whole / 1e5) / 10; if (came - since > 500) f.kbit_s = Math.round(had * 8 / (came - since)); } for (var k in facts) f[k] = facts[k];
    if (T.tell) return T.tell(name, f, last); if (!window.oa) return;
    try { var oa = window.oa; if (typeof oa === 'function') oa('track', name, f); else oa.track(name, f); if (oa.flush) oa.flush(); T.visit = T.visit || crypto.randomUUID(); navigator.sendBeacon(location.origin + '/api/log', JSON.stringify({ id: T.visit, age: Math.round(performance.now()), events: [[Math.round(performance.now()), name, f]], about: { device: /Mobi|iPhone/.test(navigator.userAgent) ? 'phone' : 'computer', window: f.window, webgpu: !!navigator.gpu, release: f.release } })); } catch (e) { /* counting must never disturb */ }
  }
  /** still: nothing to press, it is on its way. */
  function say(head, text, still) {
    if (!card) {
      var c = D.createElement('style'); c.textContent = '#ja{position:fixed;z-index:70;left:50%;bottom:max(18px,calc(env(safe-area-inset-bottom) + 10px));transform:translateX(-50%);box-sizing:border-box;width:min(540px,calc(100vw - 28px));display:flex;align-items:center;gap:12px 20px;padding:15px 16px 15px 20px;border-radius:14px;color:#17292c;background:#fffaf0;box-shadow:0 14px 40px -12px rgba(23,41,44,.55);font:500 15px/1.4 Commissioner,system-ui,sans-serif;pointer-events:auto;touch-action:manipulation}#ja p{margin:0;flex:1}#ja b{display:block;font-size:17px;font-weight:800;letter-spacing:-.01em}#ja button{flex:none;margin:0;border:0;border-radius:10px;padding:14px 18px 13px;background:#a83420;color:#fffaf0;font:700 16px/1 Commissioner,system-ui,sans-serif;cursor:pointer;touch-action:manipulation}#ja button:focus-visible{outline:3px solid #17292c;outline-offset:3px}html.ja #jr div{visibility:hidden!important}#ja button[hidden]{display:none}#jt.stop .st,#jt.stop .late{visibility:hidden}'; D.head.appendChild(c);
      card = D.createElement('div'); card.id = 'ja'; card.setAttribute('role', 'alert'); card.innerHTML = '<p><b></b><span></span></p><button type="button">Try again</button>'; card.querySelector('button').onclick = again;
    }
    card.querySelector('b').textContent = head; card.querySelector('span').textContent = text; card.querySelector('button').hidden = !!still; card.setAttribute('role', still ? 'status' : 'alert'); if (!card.parentNode) (D.body || E).appendChild(card); E.classList.add('ja');
  }
  function hush() { if (card && card.parentNode && !failed) { card.parentNode.removeChild(card); E.classList.remove('ja'); } }
  /** From the beginning; what has arrived is in the browser's cache. Where the graphics card was what did not answer, the older way of drawing gets its turn (main.ts). */
  function again() { try { if (parts.card > 0 || broken === 'card') sessionStorage.setItem('ridearoundsf-webgl', '1'); } catch (e) { /* private windows */ } tell('try_again', {}, true); location.reload(); }
  /** The game's very first file did not come, and nobody has pressed yet: the page asks once more by itself. */
  function once() { try { if (T.pressed || sessionStorage.getItem('ridearoundsf-code')) return false; sessionStorage.setItem('ridearoundsf-code', '1'); } catch (e) { return false; } setTimeout(function () { location.reload(); }, 1500); return true; }
  T.wait = function (n) { if (over || loaded && n !== 'landing') return; parts[n] = (parts[n] || 0) + 1; idle = 0; };
  T.got = function (n, e) { if (over) return; if (parts[n] > 0) { parts[n]--; idle = 0; } if (e) { broken = broken || n; setTimeout(function () { if (!gone) tell('problem:failed_loading_' + n, { what: String(e.message || e).replace(/\w+:\/\/\S+/g, '').slice(0, 140) }); }, 500); } }; addEventListener('pagehide', function () { gone = true; });   // whoever leaves breaks off what is still on its way: that is no failure
  T.clear = function (all) { idle = sum = 0; if (all) { loaded = true; parts = { landing: parts.landing || 0 }; } hush(); };
  T.here = function () { over = true; clearInterval(watch); hush(); };
  T.fail = function (e) { if (over || failed) return; if (!broken) T.got('start', e || 'unknown'); say('The city did not load', 'Something broke on the way here. Please try again.'); failed = true; clearInterval(watch); if (T.el) T.el.classList.add('stop'); };
  var watch = robot ? 0 : setInterval(function () {
    var now = performance.now(), dt = Math.min(2, (now - beat) / 1000), all = open(), flying = all.length === 1 && all[0] === 'landing', got = performance.getEntriesByType('resource').filter(function (r) { return !/\/api\/|analytics/.test(r.name); }).length; beat = now;
    if (D.hidden || !all.length || flying && (T.up || window.scoot && window.scoot.ctx.paused)) return; if (got !== files) { files = got; if (!flying) idle = 0; } if (came > seen) { seen = came; if (!flying && !(parts.card > 0)) idle = 0; } idle += dt; sum += dt; var stuck = idle > (flying ? FLYING : STILL), names = flying ? all : all.filter(function (n) { return n !== 'landing'; }), coming = !stuck && !flying && whole > 0 && share() < 95 && now - came < 6000;
    if (coming && T.pressed && now - T.pressed > PATIENT && sum > PATIENT / 1000) { say('Slow connection', 'The city is still on its way: ' + share() + '%', true); tell('slow_line', {}); }
    if (!stuck && (flying || sum < LONG)) return;
    if (!coming) say('This is taking longer than usual', 'It may still arrive. You can also try again.'); tell('problem:' + (stuck ? 'stuck' : 'slow') + '_loading_' + (names.length > 3 ? 'many' : names.join('_')), {});
  }, 1000);
  addEventListener('error', function (e) { var s = e.target; if (s && s.tagName === 'SCRIPT' && s.type === 'module') { if (once()) return; T.got('code', 'the file did not come'); T.fail(); } else if (parts.code > 0 && e.error && !(e.error instanceof SyntaxError) && String(e.filename).indexOf(location.origin) === 0) { T.got('code', e.error); T.fail(); } }, true);
  if (tall.addEventListener) tall.addEventListener('change', rule); if (none) { rule(); return; }
  // ---- the start: the button, Enter or Space. In that very moment the picture dives into the fog, with the wind in one's ears, and stays in it until the city is here: that needs nothing from the net and nothing from the game, and it is moved by the graphics card alone, however busy the page is
  function press() {
    if (T.pressed) return; T.pressed = performance.now(); if (T.el) { T.el.classList.add('dive'); T.el.querySelector('button').disabled = true; } if (!robot) { sound(); try { T.ac.resume().catch(function () { /* nothing to play it with just now */ }); blow(T.ac); } catch (e) { /* no sound here */ } if (phone && turns) wide(); } rule();
  }
  /** Takes a tenth of a second on some machines: so with the mouse already when the button goes down. */
  function sound() { var C = window.AudioContext || window.webkitAudioContext; try { T.ac = T.ac || new C({ latencyHint: 'interactive' }); } catch (e) { /* no sound here */ } }
  /** The wind of the dive, until the flight has its own (air.ts); as loud as the player likes it. */
  function blow(ac) {
    var v = .8; try { var k = JSON.parse(localStorage.getItem('ridearoundsf') || '{}').volume; if (k !== undefined) v = k; } catch (e) { /* private windows */ } if (!(v > 0)) return;
    var t = ac.currentTime, b = ac.createBuffer(1, ac.sampleRate * 2, ac.sampleRate), x = b.getChannelData(0), s = ac.createBufferSource(), f = ac.createBiquadFilter(), g = ac.createGain(); for (var i = 0; i < x.length; i++) x[i] = Math.random() * 2 - 1;
    s.buffer = b; s.loop = true; f.type = 'bandpass'; f.Q.value = .5; f.frequency.setValueAtTime(260, t); f.frequency.exponentialRampToValueAtTime(1500, t + .9); f.frequency.exponentialRampToValueAtTime(620, t + 2.4); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(.3 * v, t + .5); g.gain.linearRampToValueAtTime(.17 * v, t + 2.2); s.connect(f); f.connect(g); g.connect(ac.destination); s.start();
    T.hush = function () { T.hush = null; var n = ac.currentTime; g.gain.cancelScheduledValues(n); g.gain.setTargetAtTime(0, n, .35); s.stop(n + 2.5); };
  }
  addEventListener('keydown', function (e) { if (standing && !e.repeat && !e.metaKey && !e.ctrlKey && !e.altKey && (e.key === 'Enter' || e.key === ' ')) press(); }, true);
  var css = document.createElement('style'); css.textContent =
    '@font-face{font-family:Commissioner;src:url(' + base + 'commissioner.woff2) format("woff2");font-weight:300 800;font-display:block}' +
    '#jt{position:fixed;inset:0;z-index:50;overflow:hidden;color:#17292c;font-family:Commissioner,system-ui,sans-serif;pointer-events:none}' +
    '#jt .sky{position:absolute;inset:0;background:linear-gradient(#8fa9b4 0%,#b9c4c2 30%,#e6d5bd 56%,#f3dcb9 68%,#eee3d2 100%);transition:opacity 1.6s ease}' +
    '#jt .sun{position:absolute;left:64%;top:71%;width:46vmin;height:46vmin;margin:-23vmin;border-radius:50%;background:radial-gradient(circle,#fff6df 0 17%,rgba(255,236,196,.62) 18.5%,rgba(255,226,176,.28) 40%,rgba(255,226,176,0) 70%);transition:transform 2.6s cubic-bezier(.2,.7,.2,1)}' +
    '#jt canvas{position:absolute;left:-10%;top:0;width:120%;height:100%}' +
    '#jt .f1{animation:jtd 60s ease-in-out infinite alternate}#jt .f2{animation:jtd 38s ease-in-out infinite alternate-reverse}' +
    '@keyframes jtd{from{transform:translate3d(-3.5%,0,0)}to{transform:translate3d(3.5%,1.2%,0)}}' +
    '#jt .in{position:absolute;left:max(7vw,calc(env(safe-area-inset-left) + 24px));top:max(11vh,calc(env(safe-area-inset-top) + 28px))}' +
    '#jt h1{margin:0;font-weight:300;font-size:clamp(40px,7.4vw,112px);line-height:.94;letter-spacing:-.025em;transition:opacity 1.4s ease .9s}' +
    '#jt h1 b{display:block;font-weight:800;letter-spacing:-.035em}' +
    '#jt .st{display:flex;flex-wrap:wrap;align-items:center;gap:12px 20px;margin-top:clamp(18px,4.4vh,40px);font-size:clamp(18px,1.5vw,22px);transition:opacity .3s}' +
    '#jt button{pointer-events:auto;cursor:pointer;touch-action:manipulation;-webkit-user-select:none;user-select:none;display:inline-flex;align-items:center;gap:.6em;margin:0;border:0;border-radius:12px;padding:.9em 1.15em .84em 1.35em;background:#a83420;color:#fffaf0;font:700 1em/1 Commissioner,system-ui,sans-serif;letter-spacing:-.005em;box-shadow:0 12px 28px -10px rgba(110,34,18,.6);transition:background .2s,transform .2s}' +
    '#jt button:hover{background:#bd3d27}#jt button:active{transform:translateY(1px)}#jt button:focus-visible{outline:3px solid #17292c;outline-offset:3px}#jt button svg{width:1.1em;height:1.1em;fill:none;stroke:currentColor;stroke-width:3;stroke-linecap:round;stroke-linejoin:round;animation:jtb 1.5s ease-in-out infinite alternate}@keyframes jtb{from{transform:translateY(-.13em)}to{transform:translateY(.13em)}}' +
    '#jt .st span{font-size:.8em;font-weight:500;opacity:.82}' +
    // the dive: everything comes nearer, the near fog first; then only fog, with heaps of it flying past without end
    '#jt.dive .st{opacity:0;transition-duration:.18s}#jt.dive button{pointer-events:none}#jt.dive h1{opacity:0;scale:1.5;transition:opacity .5s ease-in,scale .9s cubic-bezier(.5,0,.9,.6)}#jt h1{transform-origin:0 100%}' +
    '#jt.dive .sun{scale:3.4;transition:scale 1.5s cubic-bezier(.45,0,.8,.6)}#jt.dive .back{scale:7;opacity:0;transition:scale 1.4s cubic-bezier(.45,0,.85,.55),opacity .35s ease .72s}#jt.dive .f1{scale:5;opacity:0;transition:scale 1.25s cubic-bezier(.4,0,.8,.6),opacity .4s ease .7s}#jt.dive .f2{scale:7;opacity:0;transition:scale 1s cubic-bezier(.35,0,.75,.6),opacity .35s ease .5s}' +
    '#jt .fog{position:absolute;inset:0;overflow:hidden;opacity:0;background:radial-gradient(circle at 58% 46%,#fff4de 0%,#f4e6cf 26%,#ddd6c9 62%,#c2c8c8 100%)}#jt.dive .fog{opacity:1;transition:opacity .6s ease .22s}#jt .fog i{position:absolute;width:76vmax;height:60vmax;margin:-30vmax -38vmax;opacity:0;will-change:transform,opacity}#jt.dive .fog i{animation:jtp 1.44s linear infinite}' +
    '@keyframes jtp{0%{transform:translate3d(0,0,0) scale(.2);opacity:0}30%{opacity:.75}45%{transform:translate3d(calc(var(--a)*.2),calc(var(--b)*.2),0) scale(.7)}72%{opacity:.95}100%{transform:translate3d(var(--a),var(--b),0) scale(3.4);opacity:0}}' +
    '#jt .late{position:absolute;left:0;right:0;bottom:13vh;text-align:center;font-weight:700;font-size:clamp(17px,1.4vw,21px);opacity:0;transition:opacity .3s}#jt.dive .late{animation:jtl .8s ease 3.2s both}@keyframes jtl{from{opacity:0}to{opacity:1}}' +
    '@media (max-aspect-ratio:3/4){#jt h1{font-size:14.2vw}#jt .in{top:14vh}#jt .sun{left:78%}}@media (max-height:480px){#jt h1{font-size:15vh}#jt .in{top:max(8vh,env(safe-area-inset-top))}#jt .st{margin-top:3.6vh}#jt button{padding:.82em 1.1em .76em 1.25em}}' +
    '#jt.turn .st{visibility:hidden}#jt.go .sky{opacity:0}#jt.go h1{opacity:0}#jt.go .st{opacity:0}#jt.go button{pointer-events:none}#jt.dive.go .sky{visibility:hidden}#jt.dive.go .fog{opacity:0;transition:opacity 1s cubic-bezier(.3,0,.6,1)}#jt.dive.go .late{visibility:hidden}' + (calm ? '#jt *{animation:none!important}#jt.dive h1,#jt.dive .sun,#jt.dive canvas{scale:none!important}#jt.dive .late{opacity:1}' : '');
  document.head.appendChild(css);
  var el = document.createElement('div'); el.id = 'jt'; el.innerHTML = '<div class="sky"><div class="sun"></div><canvas class="back"></canvas><canvas class="f1"></canvas><canvas class="f2"></canvas></div><div class="fog"></div><div class="in"><h1><b>Ride Around</b> San Francisco</h1><div class="st"><button type="button">Drop me in SF<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 4v15M5.5 12.5 12 19l6.5-6.5"/></svg></button><span>Better with the sound on</span></div></div><div class="late">The fog is lifting</div>'; el.querySelector('button').onclick = press; el.querySelector('button').onpointerdown = function (e) { if (e.pointerType === 'mouse' && !e.button && !robot) sound(); }; T.el = el;
  (document.body || document.documentElement).appendChild(el);
  var sun = el.querySelector('.sun'), cv = el.querySelectorAll('.sky canvas');
  /** Draws the picture for the shape the window has now; again when a phone has been turned. */
  function paint() {
  var W = innerWidth * 1.2, H = innerHeight, seed = 7, rnd = function () { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  function pen(c, s) { c.width = W * s; c.height = H * s; var g = c.getContext('2d'); g.scale(s, s); return g; }
  // the headlands and the bridge, seen from the sea: heights in metres, u metres to the pixel
  var g = pen(cv[0], Math.min(devicePixelRatio || 1, 2)), high = H > W * .9, u = (high ? 1150 : 2100) / W, sea = H * (high ? .8 : .83), mid = high ? W * .64 - 640 / u : W * .56, X = function (m) { return mid + m / u; }, Y = function (m) { return sea - m / u; }; for (var k = 0; k < 3; k++) cv[k].style.transformOrigin = mid / W * 100 + '% ' + Y(110) / H * 100 + '%';
  function ridge(color, pts, rough) { g.fillStyle = color; g.beginPath(); g.moveTo(X(-3000), Y(-600)); for (var m = -3000, k = 0; m <= 3000; m += 6) { while (k < pts.length - 2 && pts[k + 1][0] < m) k++; var a = pts[k], b = pts[k + 1], f = (m - a[0]) / (b[0] - a[0]); f = f * f * (3 - 2 * f) * .55 + f * .45; var h = a[1] + (b[1] - a[1]) * f; h += rough * Math.max(0, Math.min(1, (h + 20) / 200)) * (Math.sin(m * .017 + pts.length) * .5 + Math.sin(m * .041 + 2) * .3 + Math.sin(m * .093) * .16 + Math.sin(m * .21 + 1) * .07); g.lineTo(X(m), Y(h)); } g.lineTo(X(3000), Y(-600)); g.fill(); }
  ridge('rgba(158,170,170,.5)', [[-3000, 420], [-1700, 330], [-1250, 392], [-960, 262], [-700, 150], [-430, 92], [-100, 58], [620, 44], [900, 80], [1500, 96], [3000, 70]], 34);
  ridge('rgba(122,138,141,.82)', [[-3000, 330], [-1500, 268], [-1230, 300], [-1040, 214], [-850, 178], [-740, 84], [-650, 20], [-560, -30], [560, -40], [700, 30], [900, 88], [1150, 96], [1500, 70], [3000, 110]], 26);
  var red = '#b9553c', half = 640; g.strokeStyle = g.fillStyle = red;
  g.fillRect(X(-1000), Y(74), 2000 / u, 7.6 / u);
  g.lineWidth = Math.max(1, 1.4 / u); g.beginPath(); for (var m = -960; m <= 960; m += 15) { var a = Math.abs(m), top = a <= half ? 84 + 143 * (m / half) * (m / half) : 227 - 150 * Math.pow((a - half) / 343, .9); if (top > 74) { g.moveTo(X(m), Y(top)); g.lineTo(X(m), Y(74)); } } g.globalAlpha = .34; g.stroke(); g.globalAlpha = 1;
  g.lineWidth = Math.max(1.4, 3.4 / u); g.beginPath(); for (m = -983; m <= 983; m += 8) { a = Math.abs(m); top = a <= half ? 82 + 145 * (m / half) * (m / half) : 227 - 150 * Math.pow((a - half) / 343, .9); m === -983 ? g.moveTo(X(m), Y(top)) : g.lineTo(X(m), Y(top)); } g.stroke();
  [-half, half].forEach(function (t) { [[0, 74, 15], [74, 121, 13], [121, 162, 11.4], [162, 196, 10], [196, 227, 8.6]].forEach(function (s) { [-1, 1].forEach(function (k) { g.fillRect(X(t + k * 13.5 - s[2] / 2), Y(s[1]), s[2] / u, (s[1] - s[0]) / u + .5); }); g.fillRect(X(t - 14), Y(s[1]), 28 / u, 9 / u); }); });
  // the feet of the towers dissolve in the haze
  g.globalCompositeOperation = 'source-atop'; var hz = g.createLinearGradient(0, Y(190), 0, Y(-10)); hz.addColorStop(0, 'rgba(240,222,196,0)'); hz.addColorStop(1, 'rgba(240,224,200,.72)'); g.fillStyle = hz; g.fillRect(0, 0, W, H); g.globalCompositeOperation = 'source-over';
  // fog: banks of soft puffs that swell and dip, thick below, rolling over the deck
  function fog(c, n, top, swell, big, a, tone, lit) {
    var g = pen(c, .5), len = W * u, crest = function (m) { return top + swell * (Math.sin(m / 310 + top) * .5 + Math.sin(m / 131 + 1.7 * top) * .3 + Math.sin(m / 57) * .2); };
    for (var k = 0; k < n; k++) { var m = (rnd() * 1.1 - .05) * len, d = Math.pow(rnd(), 1.6) * 260, x = m / u, r = big * (.35 + rnd() * .65 + d / 420) / u, y = Y(crest(m) - d) + r * .3, t = d < 60 && rnd() < .5 ? lit : tone, p = g.createRadialGradient(x, y, 0, x, y, r); p.addColorStop(0, 'rgba(' + t + ',' + a + ')'); p.addColorStop(.45, 'rgba(' + t + ',' + a * .55 + ')'); p.addColorStop(1, 'rgba(' + t + ',0)'); g.fillStyle = p; g.save(); g.translate(0, y); g.scale(1, .58); g.translate(0, -y); g.fillRect(x - r, y - r, 2 * r, 2 * r); g.restore(); }
    var q = g.createLinearGradient(0, Y(top - 60), 0, Y(top - 270)); q.addColorStop(0, 'rgba(' + tone + ',0)'); q.addColorStop(1, 'rgba(' + tone + ',1)'); g.fillStyle = q; g.fillRect(0, 0, W, H);
  }
  fog(cv[1], 420, 42, 74, 150, .2, '222,214,203', '251,238,214'); fog(cv[2], 360, -72, 60, 190, .26, '240,233,222', '255,247,230');
  }
  /** The heaps of fog that fly past: [across, up, where to], light ones and ones in shade by turns. Soft lumps drawn by the browser itself: a small picture made this large shows its grain. */
  function heaps() {
    var box = el.querySelector('.fog'), seed = 11, rnd = function () { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
    [[-9, 4, -92, 30], [10, -5, 96, -44], [3, 7, 22, 84], [-6, -7, -76, -66], [11, 6, 100, 52], [-3, -8, -18, -88], [-11, 1, -108, -6], [8, 3, 90, 12], [1, 6, -38, 78]].forEach(function (v, k) {
      var c = D.createElement('i'), q = c.style, l = []; for (var n = 0; n < 9; n++) { var a = rnd() * 6.283, d = Math.sqrt(rnd()), y = 50 + Math.sin(a) * d * 17, r = 11 + (1 - d) * 9 * rnd(), up = y < 50, t = k % 2 ? up ? '222,222,217' : '184,193,196' : up ? '255,250,238' : '238,227,209'; l.push('radial-gradient(circle at ' + (50 + Math.cos(a) * d * 22).toFixed(1) + '% ' + y.toFixed(1) + '%,rgba(' + t + ',.5) 0,rgba(' + t + ',.36) ' + (r * .32).toFixed(1) + 'vmax,rgba(' + t + ',.13) ' + (r * .66).toFixed(1) + 'vmax,rgba(' + t + ',0) ' + r.toFixed(1) + 'vmax)'); }
      q.background = l.join(','); q.left = 58 + v[0] + '%'; q.top = 46 + v[1] + '%'; q.setProperty('--a', v[2] + 'vmax'); q.setProperty('--b', v[3] * .8 + 'vmax'); q.animationDelay = .1 + k * .16 + 's'; box.appendChild(c); });
  }
  paint(); if (!calm) heaps(); var soon = 0; addEventListener('resize', function () { clearTimeout(soon); if (standing) soon = setTimeout(function () { if (standing) paint(); }, 120); });
  var at = 0; T.progress = function (p) { if (p > at) { at = p; sun.style.transform = 'translateY(' + -34 * p + 'vh)'; } };
  T.leave = function (quick) { standing = false; rule(); if (quick) { el.style.transition = 'opacity .5s'; el.style.opacity = 0; } el.classList.add('go'); setTimeout(function () { el.remove(); }, quick ? 600 : 1300); };
  if (robot) press(); rule(); requestAnimationFrame(function () { T.progress(.12); });
})();
