/* Plots of the last 10 seconds of driving, recorded by physics.js: speed, pedals, steering angle, lateral acceleration.
     PLOTS({ shown, room })   shown() are they on screen; room() pixels taken above them
     gives { canvas() to put on the page, fit() after a change of room, draw() every frame } */
globalThis.PLOTS = ({ shown, room }) => {
const TAXI = '255,196,0', GAS = '51,140,237', BRAKE = '231,102,36', INK = '245,243,238', MPH = 2.23694, DEG = 180 / Math.PI;
const WIDE = 384, GUTTER = 40, VALUES = 88, FOOT = 26, HEAD = 26, GAP = 14;      // px: whole column, axis numbers, live numbers, time axis, title, space below a plot
const PLOT = WIDE - GUTTER - VALUES;
let sheet = null, pen = null, drawn = -1, tall = 0;
const range = { speed: 40, steer: 10 };                                 // what the axes show now; they glide to a new range
const canvas = () => {
  sheet = document.createElement('canvas'); sheet.className = 'cab-plots';
  sheet.setAttribute('role', 'img'); sheet.setAttribute('aria-label', 'Last 10 seconds: speed, gas and brake, steering angle, lateral acceleration');
  pen = sheet.getContext('2d'); fit(); addEventListener('resize', fit);
  return sheet;
};
/* as tall as fits below the minimap */
function fit() {
  if (!sheet) return;
  const k = Math.max(1, Math.min(2, devicePixelRatio || 1)), above = room();
  tall = Math.max(340, Math.min(680, innerHeight - above - 22));
  sheet.width = WIDE * k; sheet.height = tall * k; sheet.style.height = tall + 'px'; pen.scale(k, k); drawn = -1;
}
function draw() {
  const t = globalThis.CABPHYS.trace;
  if (!pen || !shown() || t.count === drawn) return;
  drawn = t.count;
  const n = Math.min(t.count, t.size), at = i => (t.next - n + i + t.size) % t.size, now = a => a[(t.next + t.size - 1) % t.size];
  const end = GUTTER + PLOT, share = (tall - FOOT) / 4.35;
  const text = (words, x, y, { size = 12, alpha = .72, align = 'left', bold = 500 } = {}) => {
    pen.font = `${bold} ${size}px Figtree, sans-serif`; pen.fillStyle = `rgba(${INK},${alpha})`; pen.textAlign = align; pen.fillText(words, x, y); return pen.measureText(words).width;
  };
  /* one plot, from y = top: title, gridlines with numbers, and a function that draws a filled line from zero */
  const axes = (top, room, title, low, high, ticks, name, lane) => {
    const from = top + HEAD, h = room - HEAD - GAP, y = v => from + h * (high - v) / (high - low);
    text(title, GUTTER, top + 16, { size: 13, alpha: .9 });
    pen.fillStyle = `rgba(${INK},.13)`;
    for (let q = 0; q < 5; q++) pen.fillRect(Math.round(GUTTER + PLOT * q / 5), from, 1, h);
    for (const v of ticks) {
      if (v < low || v > high) continue;
      const line = Math.round(y(v));
      if (v === 0) {                                                     // zero: a lane marking where left and right meet, else a plain line
        pen.fillStyle = `rgba(${INK},.5)`;
        if (lane) for (let x = GUTTER; x < end; x += 16) pen.fillRect(x, line, Math.min(9, end - x), 1); else pen.fillRect(GUTTER, line, PLOT, 1);
      } else { pen.fillStyle = `rgba(${INK},.13)`; pen.fillRect(GUTTER, line, PLOT, 1); }
      text(name(v), GUTTER - 8, line + 4, { size: 11, align: 'right' });
    }
    return { y, from, h, draw(values, rgb, change, dot = true) {
      const across = i => GUTTER + PLOT * (t.size - n + i) / (t.size - 1), up = i => y(Math.max(low, Math.min(high, change(values[at(i)]))));
      const fade = (a, b) => { const g = pen.createLinearGradient(GUTTER, 0, end, 0); g.addColorStop(0, `rgba(${rgb},${a})`); g.addColorStop(1, `rgba(${rgb},${b})`); return g; };
      if (!n) return;
      pen.beginPath(); pen.moveTo(across(0), y(0)); for (let i = 0; i < n; i++) pen.lineTo(across(i), up(i)); pen.lineTo(end, y(0));
      pen.fillStyle = fade(.06, .38); pen.fill();
      pen.beginPath(); for (let i = 0; i < n; i++) pen.lineTo(across(i), up(i));
      pen.strokeStyle = fade(.35, 1); pen.lineWidth = 2.25; pen.lineJoin = 'round'; pen.stroke();
      if (!dot) return;
      const last = up(n - 1);
      pen.fillStyle = `rgba(${rgb},.28)`; pen.beginPath(); pen.arc(end, last, 8, 0, 7); pen.fill();
      pen.fillStyle = `rgb(${rgb})`; pen.beginPath(); pen.arc(end, last, 3.75, 0, 7); pen.fill();
    } };
  };
  const value = (words, y, size, under, alpha = 1) => { text(words, WIDE, y, { size, alpha, align: 'right', bold: 700 }); if (under) text(under, WIDE, y + 16, { align: 'right' }); };
  const inside = (words, y) => text(words, GUTTER + 6, y, { size: 11, alpha: .55 });
  let fast = 0, turned = 0;
  for (let i = 0; i < n; i++) { fast = Math.max(fast, Math.abs(t.speed[at(i)]) * MPH); turned = Math.max(turned, Math.abs(t.steer[at(i)]) * DEG); }
  const glide = (key, goal) => { range[key] += (goal - range[key]) * .18; if (Math.abs(goal - range[key]) < .05) range[key] = goal; return range[key]; };
  pen.clearRect(0, 0, WIDE, tall);

  let top = 0, high = share * 1.35;
  const v = Math.abs(now(t.speed)) * MPH, most = glide('speed', fast > 38 ? 80 : 40), step = most > 50 ? 20 : 10;
  const speed = axes(top, high, 'Speed', 0, most, [0, 1, 2, 3, 4].map(k => k * step), x => x % (2 * step) ? '' : String(x));
  speed.draw(t.speed, TAXI, x => Math.abs(x) * MPH);
  value(String(Math.round(v)), speed.from + speed.h / 2 + 10, 46, 'mph');

  top += high; high = share;
  const pedals = axes(top, high, 'Pedals', -100, 100, [-100, -50, 0, 50, 100], x => x % 100 ? '' : Math.abs(x) + '%');
  inside('Gas', pedals.from + 13); inside('Brake', pedals.from + pedals.h - 5);
  pedals.draw(t.brake, BRAKE, x => -x * 100, now(t.brake) > .005); pedals.draw(t.gas, GAS, x => x * 100, now(t.gas) > .005);
  for (const [a, y] of [[now(t.gas), .25], [now(t.brake), .75]]) { const p = Math.round(a * 100); value(p + '%', pedals.from + pedals.h * y + (pedals.h < 60 ? 5 : 7), pedals.h < 60 ? 15 : 20, '', p ? 1 : .45); }

  const sides = (title, values, change, reach, ticks, unit, idle) => {
    top += high;
    const a = axes(top, high, title, -reach, reach, ticks, x => String(Math.abs(x)), true), x = now(values) * change, words = Math.abs(x).toFixed(1);
    inside('Left', a.from + 13); inside('Right', a.from + a.h - 5);
    a.draw(values, INK, x => -x * change);
    value(words + unit, a.from + a.h / 2 + 4, 24, +words ? x > 0 ? 'right' : 'left' : idle);
  };
  const reach = glide('steer', turned > 20 ? 40 : turned > 10 ? 20 : 10), tick = reach > 25 ? 40 : reach > 12 ? 20 : 10;
  sides('Steering angle, degrees', t.steer, DEG, reach, [-tick, 0, tick], '°', 'straight');
  sides('Lateral acceleration, m/s²', t.side, 1, 12, [-10, 0, 10], '', '');
  for (let q = 0; q <= 5; q++) text(q === 5 ? 'now' : `−${10 - 2 * q} s`, GUTTER + PLOT * q / 5, tall - 12, { size: 11, align: 'center' });
}
return { canvas, fit, draw };
};
