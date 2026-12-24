// 《一盞燈》 — every frame is a pure function of time, so frames can be rendered in parallel.
'use strict';
const W = 1920, H = 1080, DUR = 52;
const T0 = 3.6, BAR = 1.8;            // music grid (see music.py)
const T_TOP = T0 + 16 * BAR;          // 32.4s — the star ignites
const TAU = Math.PI * 2;

/* ───────── maths ───────── */
const clamp = (x, a = 0, b = 1) => x < a ? a : x > b ? b : x;
const lerp = (a, b, t) => a + (b - a) * t;
const ss = (a, b, x) => { x = clamp((x - a) / (b - a)); return x * x * (3 - 2 * x); };
const rng = s => () => { s |= 0; s = s + 0x6D2B79F5 | 0; let t = Math.imul(s ^ s >>> 15, 1 | s); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
const hash = (x, y) => { let h = Math.imul(x, 374761393) + Math.imul(y, 668265263) | 0; h = Math.imul(h ^ h >>> 13, 1274126177); return ((h ^ h >>> 16) >>> 0) / 4294967296; };
function noise(x, y = 0) {
  const xi = Math.floor(x), yi = Math.floor(y); let u = x - xi, v = y - yi;
  u = u * u * (3 - 2 * u); v = v * v * (3 - 2 * v);
  const a = hash(xi, yi), b = hash(xi + 1, yi), c = hash(xi, yi + 1), d = hash(xi + 1, yi + 1);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
function fbm(x, y, o = 5) { let s = 0, a = .5; for (let i = 0; i < o; i++) { s += a * noise(x, y); x = x * 2.03 + 17.1; y = y * 2.03 + 9.7; a *= .5; } return s; }
// monotone cubic through keys — smooth, never overshoots
function curve(keys) {
  const n = keys.length, m = [];
  const d = i => (keys[i + 1][1] - keys[i][1]) / (keys[i + 1][0] - keys[i][0]);
  for (let i = 0; i < n; i++) {
    if (i === 0 || i === n - 1) { m.push(0); continue; }
    const a = d(i - 1), b = d(i); m.push(a * b <= 0 ? 0 : 2 * a * b / (a + b));
  }
  return t => {
    if (t <= keys[0][0]) return keys[0][1]; if (t >= keys[n - 1][0]) return keys[n - 1][1];
    let i = 0; while (t > keys[i + 1][0]) i++;
    const h = keys[i + 1][0] - keys[i][0], u = (t - keys[i][0]) / h, u2 = u * u, u3 = u2 * u;
    return (2 * u3 - 3 * u2 + 1) * keys[i][1] + (u3 - 2 * u2 + u) * h * m[i] + (-2 * u3 + 3 * u2) * keys[i + 1][1] + (u3 - u2) * h * m[i + 1];
  };
}
// Catmull-Rom — flowing, for the spark's flight
function flow(keys) {
  const n = keys.length, tan = i => { const a = Math.max(0, i - 1), b = Math.min(n - 1, i + 1); return i === 0 || i === n - 1 ? 0 : (keys[b][1] - keys[a][1]) / (keys[b][0] - keys[a][0]); };
  return t => {
    if (t <= keys[0][0]) return keys[0][1]; if (t >= keys[n - 1][0]) return keys[n - 1][1];
    let i = 0; while (t > keys[i + 1][0]) i++;
    const h = keys[i + 1][0] - keys[i][0], u = (t - keys[i][0]) / h, u2 = u * u, u3 = u2 * u;
    return (2 * u3 - 3 * u2 + 1) * keys[i][1] + (u3 - 2 * u2 + u) * h * tan(i) + (-2 * u3 + 3 * u2) * keys[i + 1][1] + (u3 - u2) * h * tan(i + 1);
  };
}

/* ───────── colour ───────── */
const hex = h => [1, 3, 5].map(i => parseInt(h.substr(i, 2), 16));
const mix = (a, b, t) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
const rgba = (c, a = 1) => `rgba(${c[0] | 0},${c[1] | 0},${c[2] | 0},${a})`;
const canvas = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };
const CARD = !!window.CARD;
const cctx = (c, rf) => c.getContext('2d', { willReadFrequently: !!rf && !CARD });
let LIVE = null, clk = 0, NARROW = false;   // LIVE: the interactive card supplies camera & spark
const VIS = { ox: 0, w: W, k: 1 };           // visible window onto the 1920×1080 stage

/* ───────── camera ───────── */
const TX = 6480, TREE_H = 740, TREE_BASE = 905;
const AX = 960, AY = 850;
const cxC = curve([[0, 0], [9, 0], [12, 330], [18, 1550], [25, 4350], [28.6, 5380], [32.4, 5480], [40.5, 5070], [52, 5010]]);
const cyC = curve([[0, -2620], [2.6, -2600], [6.5, -1500], [11, 0], [28, 0], [32.2, -60], [40, 0], [52, 0]]);
const czC = curve([[0, 1], [26, 1], [31.8, 1.13], [33.4, 1.12], [41, .83], [52, .795]]);
const cam = t => LIVE ? LIVE.cam : filmCam(t);
const filmCam = t => ({ x: cxC(t), y: cyC(t), z: czC(t) });
const scaleAt = (c, p) => lerp(1, c.z, Math.min(p, 1.6));
const proj = (c, p, x, y) => { const s = scaleAt(c, p); return [(x - c.x * p - AX) * s + AX, (y - c.y * p - AY) * s + AY, s]; };
const unproj = (c, p, X, Y) => { const s = scaleAt(c, p); return [(X - AX) / s + AX + c.x * p, (Y - AY) / s + AY + c.y * p]; };

/* ───────── the hero tree & the spark's flight ───────── */
const treeHalf = v => TREE_H * .315 * Math.pow(1 - v, .88);
const treeAt = (v, th, out = 0) => [TX + (treeHalf(v) * .93 + out) * Math.sin(th), TREE_BASE - 70 - v * (TREE_H - 78) + Math.cos(th) * 15 * (1 - v)];
const TURNS = 5.5, TH0 = -Math.PI * .55;
const uAt = t => { const x = clamp((t - 28.7) / (T_TOP - 28.7)); return x * x * (3 - 2 * x) * .6 + x * .4; };
const vOfU = u => Math.pow(u, .92);
const CHILD = [TX - 395, 0], HAND = [TX - 353, 775];
const SX = flow([[0, 690], [3.5, 690], [5, 800], [6.6, 1080], [8.2, 1150], [9.6, 820], [10.8, 400], [12, 540], [13.4, 900], [14.8, 1080], [16.4, 960], [18, 1150], [19.4, 1000], [20.8, 1180], [22.2, 930], [23.6, 1120], [25, 1190], [26.4, 1060]]);
const SY = flow([[0, 300], [3.5, 300], [5, 390], [6.6, 560], [8.2, 470], [9.6, 380], [10.8, 440], [12, 610], [13.4, 520], [14.8, 640], [16.4, 480], [18, 420], [19.4, 640], [20.8, 500], [22.2, 580], [23.6, 660], [25, 500], [26.4, 640]]);
const TOP = [TX, TREE_BASE - TREE_H - 14];
const sparkWorld = t => LIVE ? LIVE.spark : filmSpark(t);
function filmSpark(t) {                        // in p=1 world space
  const c = filmCam(t);
  let a = unproj(c, 1, SX(t), SY(t));
  if (t > 25) { const k = ss(25, 26.9, t), h = [HAND[0], HAND[1] + Math.sin(t * 3) * 4]; a = [lerp(a[0], h[0], k), lerp(a[1], h[1], k) - Math.sin(k * Math.PI) * 30]; }
  if (t > 27.9) {
    const u = uAt(t), th = TH0 + u * TAU * TURNS, q = treeAt(vOfU(u), th, 26 * (1 - u)), k = ss(27.9, 29.1, t);
    a = [lerp(a[0], q[0], k), lerp(a[1], q[1], k)];
    const e = ss(T_TOP - .35, T_TOP, t); a = [lerp(a[0], TOP[0], e), lerp(a[1], TOP[1], e)];
  }
  return a;
}
const sparkBehind = t => !LIVE && t > 28.9 && t < T_TOP - .3 && Math.cos(TH0 + uAt(t) * TAU * TURNS) < -.1;

/* ───────── painting tools ───────── */
function taper(g, pts, rad) {                  // organic limb: a smooth stroke with varying radius
  const n = pts.length, P = [];
  for (let i = 0; i < n - 1; i++) for (let k = 0; k < 12; k++) {
    const u = k / 12, p0 = pts[Math.max(0, i - 1)], p1 = pts[i], p2 = pts[i + 1], p3 = pts[Math.min(n - 1, i + 2)];
    const f = j => .5 * (2 * p1[j] + (p2[j] - p0[j]) * u + (2 * p0[j] - 5 * p1[j] + 4 * p2[j] - p3[j]) * u * u + (3 * p1[j] - p0[j] - 3 * p2[j] + p3[j]) * u * u * u);
    P.push([f(0), f(1), lerp(rad[i], rad[i + 1], u * u * (3 - 2 * u))]);
  }
  P.push([...pts[n - 1], rad[n - 1]]);
  const L = [], R = [];
  P.forEach((p, i) => { const a = P[Math.max(0, i - 1)], b = P[Math.min(P.length - 1, i + 1)]; const dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy) || 1; L.push([p[0] - dy / l * p[2], p[1] + dx / l * p[2]]); R.push([p[0] + dy / l * p[2], p[1] - dx / l * p[2]]); });
  g.beginPath(); L.forEach((q, i) => i ? g.lineTo(q[0], q[1]) : g.moveTo(q[0], q[1])); R.reverse().forEach(q => g.lineTo(q[0], q[1])); g.closePath(); g.fill();
  for (const p of [P[0], P[P.length - 1]]) { g.beginPath(); g.arc(p[0], p[1], p[2], 0, TAU); g.fill(); }
}
// a snow-laden spruce, built bough by bough from the ground up
function pine(g, x, base, h, o) {
  const r = rng(o.seed), hero = o.hero, half = o.half || (v => h * (o.fat || .24) * Math.pow(1 - v, .9));
  const k = hero ? 1 : Math.max(.55, Math.min(1.25, h / 420));
  g.lineCap = 'round';
  g.fillStyle = rgba(o.trunk || mix(o.dark, [20, 14, 30], .5)); g.fillRect(x - h * .013, base - h * .13, h * .026, h * .14);
  g.beginPath(); g.moveTo(x, base - h);         // dark inner mass
  const N = 18; for (let s = 1; s >= -1; s -= 2) for (let i = 0; i <= N; i++) { const v = s > 0 ? 1 - i / N : i / N; g.lineTo(x + s * half(v) * (.72 + (i % 2) * .12), base - h * .09 - v * h * .9); }
  g.closePath(); g.fillStyle = rgba(mix(o.dark, [8, 12, 34], .25)); g.fill();
  const step = hero ? 7.5 : 8.5 * k, levels = Math.round(h * .9 / step);
  for (let i = 0; i < levels; i++) {
    const v = i / levels, y0 = base - h * .09 - v * h * .9, nT = hero ? 11 : 8, fr = (v * nT + .15) % 1, tier = 1.1 - .36 * fr, shade = fr;
    const w = half(v) * tier + 3, n = Math.max(3, Math.round(w / (hero ? 11 : 9.5 * k)) * 2 + 1);
    const order = [...Array(n).keys()].sort((a, b) => Math.abs(b - n / 2) - Math.abs(a - n / 2));
    for (const j of order) {
      const a = clamp((j + .5) / n * 2 - 1 + (r() - .5) * .3, -1, 1), len = w * (.88 + r() * .22);
      const ex = x + a * len, ey = y0 + (1 - a * a * .55) * len * .2 + len * .1 + r() * 5 * k, sx = x + a * len * .45, sy = y0 - len * .08;
      const lit = clamp(.62 + a * .3 * (o.side || 1) + r() * .35 - shade * .75), col = mix(o.dark, o.mid, lit);
      const m = Math.max(3, Math.round(len * (1 - .4 * Math.abs(a)) / (hero ? 9 : 10 * k)));
      g.strokeStyle = rgba(col); g.lineWidth = (hero ? 1.7 : 1.9) * k; g.beginPath();
      for (let q = 0; q < m; q++) {
        const u = (q + r() * .6) / m, bx = lerp(sx, ex, u), by = lerp(sy, ey, u * u), nl = (6 + r() * 7) * k * (1.15 - u * .45);
        g.moveTo(bx, by); g.lineTo(bx + (a * 1.1 + (r() - .5) * 1.1) * nl, by + nl * (.55 + r() * .5));
      }
      g.stroke();
      if (r() < o.snow * (1.45 - shade * 1.25)) {
        const sn = mix(o.snowD, o.snowL, clamp(.25 + a * .45 * (o.side || 1) + r() * .5));
        g.strokeStyle = rgba(sn, .93); g.lineWidth = (2 + r() * 2.6) * k * (hero ? .85 : 1);
        const u0 = .55 + r() * .15, ax = lerp(sx, ex, u0), ay = lerp(sy, ey, u0 * u0);
        g.beginPath(); g.moveTo(ax, ay - 1); g.quadraticCurveTo(lerp(ax, ex, .5), lerp(ay, ey, .35) - 3 * k, ex, ey - 1); g.stroke();
      }
    }
  }
  g.strokeStyle = rgba(o.snowL); g.lineWidth = 2.4 * k; g.beginPath(); g.moveTo(x, base - h - 5 * k); g.lineTo(x, base - h + 12 * k); g.stroke();
}
function snowGround(g, x0, x1, bottom, gy, top, low, seed, tex = 1) {
  const grad = g.createLinearGradient(0, 780, 0, bottom); grad.addColorStop(0, rgba(top)); grad.addColorStop(1, rgba(low));
  g.beginPath(); g.moveTo(x0, bottom); for (let x = x0; x <= x1; x += 6) g.lineTo(x, gy(x)); g.lineTo(x1, bottom); g.closePath(); g.save(); g.fillStyle = grad; g.fill(); g.clip();
  const r = rng(seed);
  for (let i = 0; i < (x1 - x0) * .16 * tex; i++) {   // brushy drifts
    const x = lerp(x0, x1, r()), d = r() * r(), y = gy(x) + 6 + d * (bottom - gy(x)), L = 60 + r() * 220, up = r() < .5;
    g.strokeStyle = up ? rgba(mix(top, [225, 232, 255], .4), .05 + r() * .09) : rgba(mix(low, [20, 28, 80], .5), .05 + r() * .08); g.lineWidth = 2 + r() * 12 * (1 + d);
    g.beginPath(); g.moveTo(x - L, y + 5); g.quadraticCurveTo(x, y - 7 - r() * 8, x + L, y + 6); g.stroke();
  }
  for (let i = 0; i < (x1 - x0) * .22 * tex; i++) { const x = lerp(x0, x1, r()), y = gy(x) + 3 + r() * r() * 260; g.fillStyle = `rgba(235,242,255,${.15 + r() * .5})`; g.fillRect(x, y, 1.4, 1.4); }
  g.restore();
  g.strokeStyle = rgba(mix(top, [235, 240, 255], .55), .8); g.lineWidth = 2.5; g.beginPath(); for (let x = x0; x <= x1; x += 6) g.lineTo(x, gy(x) + 1); g.stroke();
}

/* ───────── houses ───────── */
const SNOW_L = hex('#aebfdf'), SNOW_D = hex('#566f9f');
const WALLS = ['#3b3560', '#4a3558', '#2f3f68', '#54394f', '#33466a', '#443a68'].map(hex);
function windowFrame(g, w, k) { g.fillStyle = '#1a1c3f'; g.fillRect(w.x - w.w / 2 - 3 * k, w.y - w.h / 2 - 3 * k, w.w + 6 * k, w.h + 6 * k); g.fillStyle = '#26305e'; g.fillRect(w.x - w.w / 2, w.y - w.h / 2, w.w, w.h); g.strokeStyle = rgba(SNOW_L); g.lineWidth = 4 * k; g.lineCap = 'round'; g.beginPath(); g.moveTo(w.x - w.w / 2 - 3 * k, w.y + w.h / 2 + 4 * k); g.lineTo(w.x + w.w / 2 + 3 * k, w.y + w.h / 2 + 4 * k); g.stroke(); }
function house(g, x, base, k, type, seed, wins, smokes) {
  const r = rng(seed), wall = WALLS[seed % WALLS.length], add = (dx, dy, w, h) => { const o = { x: x + dx * k, y: base + dy * k, w: w * k, h: h * k, k, seed: r(), }; wins.push(o); windowFrame(g, o, k); };
  const wallGrad = (w, h) => { const gr = g.createLinearGradient(x - w * k / 2, 0, x + w * k / 2, 0); gr.addColorStop(0, rgba(mix(wall, [18, 20, 56], .5))); gr.addColorStop(1, rgba(mix(wall, [120, 135, 195], .16))); return gr; };
  const planks = (w, h) => { g.strokeStyle = 'rgba(14,16,46,.28)'; g.lineWidth = 1.2 * k; for (let y = 10; y < h; y += 9) { g.beginPath(); g.moveTo(x - w / 2 * k, base - y * k); g.lineTo(x + w / 2 * k, base - y * k); g.stroke(); } };
  const chimney = (dx, top, h) => { g.fillStyle = '#2b2850'; g.fillRect(x + dx * k - 9 * k, base - top * k, 18 * k, h * k); g.fillStyle = rgba(SNOW_L); g.beginPath(); g.roundRect(x + dx * k - 12 * k, base - (top + 8) * k, 24 * k, 11 * k, 5 * k); g.fill(); smokes.push({ x: x + dx * k, y: base - (top + 10) * k, k }); };
  const door = dx => { g.fillStyle = '#231c3f'; g.beginPath(); g.roundRect(x + (dx - 13) * k, base - 50 * k, 26 * k, 54 * k, [12 * k, 12 * k, 0, 0]); g.fill(); g.strokeStyle = '#3f6a62'; g.lineWidth = 4 * k; g.beginPath(); g.arc(x + dx * k, base - 31 * k, 6 * k, 0, TAU); g.stroke(); g.fillStyle = '#c4414b'; g.beginPath(); g.arc(x + dx * k, base - 25 * k, 2.6 * k, 0, TAU); g.fill(); };
  const gable = (w, eave, peak) => {
    g.beginPath(); g.moveTo(x - w / 2 * k, base + 8 * k); g.lineTo(x - w / 2 * k, base - eave * k); g.lineTo(x, base - peak * k); g.lineTo(x + w / 2 * k, base - eave * k); g.lineTo(x + w / 2 * k, base + 8 * k); g.closePath(); g.fillStyle = wallGrad(w, peak); g.fill(); g.save(); g.clip(); planks(w, peak); g.restore();
    const sl = (peak - eave) / (w / 2), ov = 15, L = [x - (w / 2 + ov) * k, base - (eave - sl * ov) * k], R = [x + (w / 2 + ov) * k, L[1]], P = [x, base - (peak + 6) * k];
    g.lineJoin = 'round'; g.lineCap = 'round';
    g.strokeStyle = '#1e1d44'; g.lineWidth = 13 * k; g.beginPath(); g.moveTo(L[0], L[1] + 4 * k); g.lineTo(P[0], P[1] + 7 * k); g.lineTo(R[0], R[1] + 4 * k); g.stroke();
    g.strokeStyle = rgba(SNOW_D); g.lineWidth = 15 * k; g.beginPath(); g.moveTo(...L); g.quadraticCurveTo(lerp(L[0], P[0], .5), lerp(L[1], P[1], .5) - 3 * k, ...P); g.quadraticCurveTo(lerp(R[0], P[0], .5), lerp(R[1], P[1], .5) - 3 * k, ...R); g.stroke();
    g.strokeStyle = rgba(SNOW_L); g.lineWidth = 9 * k; g.beginPath(); g.moveTo(L[0], L[1] - 3 * k); g.lineTo(P[0], P[1] - 4 * k); g.lineTo(R[0], R[1] - 3 * k); g.stroke();
  };
  const longRoof = (w, eave, peak) => {
    g.fillStyle = wallGrad(w, eave); g.fillRect(x - w / 2 * k, base - eave * k, w * k, (eave + 8) * k); planks(w, eave);
    const l = x - (w / 2 + 14) * k, rr = x + (w / 2 + 14) * k, yb = base - (eave - 7) * k, yt = base - peak * k, inx = 34 * k;
    g.fillStyle = '#1a1a40'; g.fillRect(l + 8 * k, yb - 2 * k, rr - l - 16 * k, 9 * k);
    const gr = g.createLinearGradient(0, yt, 0, yb); gr.addColorStop(0, rgba(SNOW_L)); gr.addColorStop(1, rgba(mix(SNOW_D, SNOW_L, .25))); g.fillStyle = gr;
    g.beginPath(); g.moveTo(l + inx, yt + 5 * k); g.quadraticCurveTo(l + inx + 4 * k, yt - 4 * k, l + inx + 16 * k, yt - 4 * k); g.lineTo(rr - inx - 16 * k, yt - 5 * k); g.quadraticCurveTo(rr - inx - 4 * k, yt - 4 * k, rr - inx, yt + 5 * k); g.lineTo(rr + 2 * k, yb - 6 * k);
    const n = 7; for (let i = 0; i < n; i++) { const a = lerp(rr, l, i / n), b = lerp(rr, l, (i + 1) / n), d = (6 + r() * 7) * k; g.quadraticCurveTo((a + b) / 2, yb + d, b, yb); }
    g.closePath(); g.fill();
  };
  if (type === 'gable') { chimney(34, 172, 60); gable(124, 84, 158); door(-28); add(26, -40, 30, 32); add(0, -100, 24, 28); }
  if (type === 'tall') { chimney(-28, 226, 70); gable(112, 132, 212); door(0); add(-31, -40, 22, 30); add(31, -40, 22, 30); add(-24, -100, 24, 30); add(24, -100, 24, 30); add(0, -154, 18, 22); }
  if (type === 'long') { chimney(-52, 172, 50); longRoof(196, 78, 146); door(0); add(-60, -42, 34, 32); add(60, -42, 34, 32); add(-27, -42, 14, 30); }
  if (type === 'church') {
    longRoof(170, 92, 168); [-54, 0, 54].forEach(d => add(d, -48, 18, 44));
    const o = x; x = x - 112 * k; const gx = x;
    g.fillStyle = wallGrad(66, 230); g.fillRect(gx - 33 * k, base - 230 * k, 66 * k, 238 * k); planks(66, 230);
    g.beginPath(); g.moveTo(gx - 44 * k, base - 222 * k); g.quadraticCurveTo(gx - 9 * k, base - 262 * k, gx, base - 372 * k); g.quadraticCurveTo(gx + 9 * k, base - 262 * k, gx + 44 * k, base - 222 * k); g.closePath();
    const sg = g.createLinearGradient(gx - 40 * k, 0, gx + 40 * k, 0); sg.addColorStop(0, rgba(SNOW_D)); sg.addColorStop(.55, rgba(SNOW_L)); sg.addColorStop(1, '#e2e8ff'); g.fillStyle = sg; g.fill();
    g.strokeStyle = '#d9c9a4'; g.lineWidth = 2.6 * k; g.beginPath(); g.moveTo(gx, base - 370 * k); g.lineTo(gx, base - 398 * k); g.moveTo(gx - 7 * k, base - 389 * k); g.lineTo(gx + 7 * k, base - 389 * k); g.stroke();
    add(0, -186, 22, 36); add(0, -110, 16, 30); door(0); x = o;
  }
  g.fillStyle = rgba(mix(SNOW_D, SNOW_L, .5)); g.beginPath(); g.ellipse(x, base + 12 * k, 128 * k, 15 * k, 0, 0, TAU); g.fill(); // drift against the wall
}

/* ───────── animals ───────── */
function deer(g, x, base, k, flip, antlers, body) {
  g.save(); g.translate(x, base); g.scale(flip ? -k : k, k);
  const far = mix(body, [22, 24, 60], .45), P = (c, a, b) => { g.fillStyle = rgba(c); taper(g, a, b); };
  P(far, [[-34, -95], [-27, -52], [-31, -2]], [10, 4.6, 3.4]); P(far, [[46, -104], [50, -74], [40, -48], [45, -2]], [16, 9, 4.6, 3.4]);
  P(body, [[72, -122], [83, -116], [84, -102]], [5, 6, 2]);
  P(body, [[-42, -110], [-10, -108], [30, -112], [58, -112]], [25, 22, 21, 21]);
  P(body, [[-44, -118], [-64, -148], [-76, -180]], [22, 13, 9.5]);
  P(body, [[-76, -184], [-94, -179], [-112, -171]], [10.5, 7.5, 4.2]);
  P(body, [[-70, -190], [-60, -199], [-50, -201]], [4, 5, 1]); P(far, [[-78, -193], [-74, -204], [-68, -210]], [3, 4, 1]);
  P(body, [[-50, -96], [-52, -50], [-50, -2]], [11, 5, 3.6]); P(body, [[57, -106], [64, -74], [54, -48], [59, -2]], [19, 10.5, 5, 3.6]);
  g.strokeStyle = 'rgba(205,216,250,.75)'; g.lineWidth = 3; g.lineCap = 'round'; // moon rim
  g.beginPath(); g.moveTo(-50, -140); g.bezierCurveTo(-32, -134, 0, -128, 30, -133); g.bezierCurveTo(50, -135, 66, -134, 76, -122); g.stroke();
  if (antlers) {
    g.strokeStyle = '#b3a3a8';
    const br = (o, s) => { const seg = (w, ...p) => { g.lineWidth = w; g.beginPath(); g.moveTo(p[0][0] * s + o, p[0][1]); g.quadraticCurveTo(p[1][0] * s + o, p[1][1], p[2][0] * s + o, p[2][1]); g.stroke(); };
      seg(4, [0, -192], [22, -216], [16, -240]); seg(3.2, [16, -240], [14, -256], [0, -270]); seg(2.6, [5, -198], [-10, -204], [-16, -218]); seg(2.6, [15, -216], [2, -226], [-4, -242]); seg(2.4, [17, -240], [28, -252], [28, -266]); };
    g.globalAlpha = .6; br(-80, .75); g.globalAlpha = 1; br(-72, 1);
  }
  g.fillStyle = '#0c0d22'; g.beginPath(); g.arc(-86, -185, 1.9, 0, TAU); g.fill(); g.beginPath(); g.arc(-115, -171, 2.6, 0, TAU); g.fill();
  g.restore();
}
function rabbit(g, x, base, k, flip) { g.save(); g.translate(x, base); g.scale(flip ? -k : k, k); g.fillStyle = '#4b5a8a'; taper(g, [[14, -12], [0, -13], [-12, -17]], [12, 13, 8]); taper(g, [[-14, -24], [-20, -23]], [7.5, 4]); taper(g, [[-11, -30], [-5, -46]], [2.6, 2]); taper(g, [[-15, -30], [-13, -47]], [2.6, 2]); g.fillStyle = '#dfe7ff'; g.beginPath(); g.arc(26, -12, 5, 0, TAU); g.fill(); g.fillStyle = '#11132c'; g.beginPath(); g.arc(-17, -25, 1.3, 0, TAU); g.fill(); g.restore(); }

/* ───────── layers ───────── */
const S = {};
const gY = {
  hills: x => 600 + 60 * (noise(x * .0021, 3) - .5) + 34 * noise(x * .006, 8),
  ridge: x => 690 + 56 * (noise(x * .0022 + 5, 1) - .5),
  back: x => 772 + 54 * (noise(x * .0021 + 9, 2) - .5),
  main: x => { const k = ss(5700, 6200, x), n = 884 + 62 * (noise(x * .0017 + 2, 5) - .5) + 12 * Math.sin(x * .006); return lerp(n, 906 - 16 * Math.exp(-(((x - TX) / 420) ** 2)), k); },
  fore: x => 1118 + 40 * (noise(x * .002, 7) - .5),
};
function layer(p, y0, y1, draw, o = {}) {
  const x0 = -700, x1 = 5480 * p + W + 700, c = canvas(Math.ceil(x1 - x0), y1 - y0), g = cctx(c, true); g.translate(-x0, -y0); draw(g, x0, x1);
  let base = c;
  if (o.blur) { base = canvas(c.width, c.height); const b = cctx(base, true); b.filter = `blur(${o.blur}px)`; b.drawImage(c, 0, 0); }
  const L = { p, x0, y0, base };
  if (o.lit) {                                  // same painting, relit by firelight
    L.lit = canvas(c.width, c.height); const l = cctx(L.lit, true), im = cctx(base, true).getImageData(0, 0, c.width, c.height);
    l.putImageData(relit(im), 0, 0);
  }
  return L;
}
function relit(im) {
  const d = im.data;
  for (let i = 0; i < d.length; i += 4) { if (!d[i + 3]) continue; const r = d[i], gg = d[i + 1], b = d[i + 2], y = (r * .4 + gg * .42 + b * .18) / 255, q = Math.pow(y, 1.12); d[i] = Math.min(255, 34 + q * 268 + (r - b) * .35); d[i + 1] = Math.min(255, 12 + q * 205 + (gg - b) * .22); d[i + 2] = Math.min(255, 16 + q * 128); }
  return im;
}
function build() {
  const near = { dark: hex('#101d3f'), mid: hex('#2b4a72'), snowD: hex('#4c659a'), snowL: hex('#aec0e0') };
  const haze = (o, c, t) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, mix(v, c, t)]));
  const AIR = hex('#435b93');
  /* far mountains — ridged noise lit from the moon side */
  S.mount = (() => {
    const p = .1, x0 = -500, w = 3400, y0 = 180, h = 620, c = canvas(w, h), g = cctx(c, true), im = g.createImageData(w, h), d = im.data;
    const peak = x => { let y = 0, a = 1, f = .0019, s = 0; for (let i = 0; i < 6; i++) { y += a * (1 - Math.abs(2 * noise(x * f + i * 31.7, i * 7.3) - 1)); s += a; a *= .47; f *= 2.1; } return y / s; };
    const H2 = (x, y) => { const wx = x + 46 * fbm(x * .008, y * .008, 3); return 1 - Math.abs(2 * fbm(wx * .011 + y * .006, y * .0075, 5) - .97); };
    for (let x = 0; x < w; x++) {
      const top = (1 - peak(x)) * 520 + 20;
      for (let y = Math.max(0, Math.floor(top)); y < h; y++) {
        const dep = y - top, s = (H2(x + 3, y) - H2(x - 3, y)) * 7.5, l = clamp(.46 + s + .12 * (1 - dep / 260)), rock = ss(.62, .4, l) * ss(300, 20, dep) * ss(.38, .6, fbm(x * .03, y * .05, 3));
        let q = mix(hex0, hex1, l); q = mix(q, hex2, rock * .55); q = mix(q, hex3, ss(60, 430, dep) * .92);
        const i = (y * w + x) * 4; d[i] = q[0]; d[i + 1] = q[1]; d[i + 2] = q[2]; d[i + 3] = 255 * clamp(y - top + .5);
      }
    }
    g.putImageData(im, 0, 0); return { p, x0, y0, base: c };
  })();
  S.hills = layer(.22, 480, 1300, (g, a, b) => {
    const o = haze(near, AIR, .56), r = rng(5);
    snowGround(g, a, b, 1300, gY.hills, hex('#6478ab'), hex('#40538a'), 2, .6);
    const xs = []; for (let x = a; x < b; x += 9 + r() * 16) if (noise(x * .006, 40) > .42) xs.push(x);
    xs.map(x => [x, gY.hills(x) + 4 + r() * r() * 70]).sort((m, n) => m[1] - n[1]).forEach(([x, y], i) => pine(g, x, y, 34 + r() * 34, { ...o, seed: i + 1, snow: .45, fat: .26 }));
  });
  S.farWin = [];
  S.ridge = layer(.42, 470, 1300, (g, a, b) => {
    const o = haze(near, AIR, .36), r = rng(8), sm = [];
    snowGround(g, a, b, 1300, gY.ridge, hex('#5b71a6'), hex('#374a80'), 3, .7);
    const vx = 5010 * .42 + 640, xs = []; // the village seen again from afar at the end
    for (let x = a; x < b; x += 16 + r() * 28) if (noise(x * .004, 60) > .33 && Math.abs(x - vx - 20) > 330) xs.push(x);
    xs.map(x => [x, gY.ridge(x) + 6 + r() * r() * 56]).sort((m, n) => m[1] - n[1]).forEach(([x, y], i) => pine(g, x, y, 78 + r() * 74, { ...o, seed: i + 50, snow: .5, fat: .25 }));
    ['gable', 'long', 'tall', 'church', 'gable', 'tall', 'long', 'gable'].forEach((ty, i) => { const x = vx - 290 + i * 82; house(g, x, gY.ridge(x) + 6 + (i % 2) * 26, ty === 'church' ? .33 : .3, ty, 30 + i, S.farWin, sm); });
  });
  S.backWin = []; S.smoke = []; S.backSmoke = [];
  S.back = layer(.68, 330, 1300, (g, a, b) => {
    const o = haze(near, AIR, .17), r = rng(13);
    snowGround(g, a, b, 1300, gY.back, hex('#5f77ad'), hex('#2f4279'), 4, .8);
    const ty = ['tall', 'gable', 'long', 'church', 'gable', 'tall', 'long', 'gable', 'tall', 'long'], sp = [];
    const vEnd = 2060; ty.forEach((k, i) => sp.push([90 + i * 212 + (r() - .5) * 40, k, i]));
    const trees = []; for (let x = a; x < b; x += 40 + r() * 62) { const inV = x > 0 && x < vEnd, open = Math.abs(x - (5300 * .68 + 1060)) < 520; if (open && r() < .9) continue; if (!inV || r() < .55) trees.push([x, inV ? 110 + r() * 70 : 210 + r() * 190]); }
    trees.forEach(([x, h], i) => pine(g, x, gY.back(x) + (h > 200 ? 14 : 2), h, { ...o, seed: 100 + i, snow: .52, fat: .25 }));
    sp.forEach(([x, k, i]) => house(g, x, gY.back(x) + 16, k === 'church' ? .86 : .66, k, 60 + i, S.backWin, S.backSmoke));
  }, { lit: 1 });
  S.win = [];
  S.main = layer(1, 120, 1300, (g, a, b) => {
    const r = rng(21), gy = gY.main;
    const trees = []; // forest
    for (let x = 2900; x < 5700; x += 95 + r() * 150) trees.push([x, 330 + r() * 330]);
    for (let x = a; x < 200; x += 130 + r() * 90) trees.push([x, 260 + r() * 160]);
    [[660, 180], [1290, 220], [1960, 200], [2440, 260], [2760, 330], [7290, 420], [7450, 560], [7640, 480], [7830, 600], [8020, 520], [5820, 300]].forEach(q => trees.push(q));
    const clear = x => Math.abs(x - 3570) > 130 && Math.abs(x - 4420) > 260;
    trees.filter(([x]) => clear(x)).forEach(([x, h], i) => pine(g, x, gy(x) + 10, h, { ...near, seed: 300 + i, snow: .55, fat: .25 }));
    [[330, 'gable', 1.02], [850, 'long', 1.1], [1130, 'tall', 1], [1590, 'gable', 1.12], [1830, 'long', .98], [2240, 'tall', 1.06], [2590, 'gable', .95]].forEach(([x, k, s], i) => house(g, x, gy(x) + 8, s, k, 12 + i * 5, S.win, S.smoke));
    snowGround(g, a, b, 1300, gy, hex('#6b84b8'), hex('#22336a'), 6);
    const fur = hex('#6a5a78');
    deer(g, 4480, gy(4480) + 10, 1.0, false, true, fur); deer(g, 4300, gy(4300) + 12, .74, true, false, mix(fur, hex('#8b7a92'), .3)); deer(g, 4625, gy(4625) + 14, .5, false, false, hex('#80708c'));
    rabbit(g, 3540, gy(3540) + 8, .95, true); rabbit(g, 3600, gy(3600) + 12, .8, true);
    // footprints that lead to the child
    for (let i = 0; i < 34; i++) { const x = TX - 420 - i * 27, y = gy(x) + 22 + (i % 2) * 8 + i * .9; g.fillStyle = 'rgba(48,64,130,.55)'; g.beginPath(); g.ellipse(x, y, 6.5, 3, 0, 0, TAU); g.fill(); g.fillStyle = 'rgba(215,225,255,.35)'; g.beginPath(); g.ellipse(x, y + 3.4, 6, 1.2, 0, 0, TAU); g.fill(); }
    g.fillStyle = 'rgba(38,52,112,.45)'; g.beginPath(); g.ellipse(TX, TREE_BASE - 2, 210, 24, 0, 0, TAU); g.fill();
    pine(g, TX, TREE_BASE, TREE_H, { ...near, dark: hex('#0d1f3a'), mid: hex('#2c5668'), seed: 777, snow: .3, hero: true, half: treeHalf });
    g.fillStyle = rgba(hex('#5b73a8')); g.beginPath(); g.ellipse(TX, TREE_BASE + 8, 60, 6, 0, 0, TAU); g.fill();
  }, { lit: 1 });
  S.fore = layer(1.55, 60, 1420, (g, a, b) => {
    const o = { dark: hex('#070d24'), mid: hex('#15254c'), snowD: hex('#2f4180'), snowL: hex('#6b7fbd') }, r = rng(77);
    [[-150, 900], [2480, 560], [4650, 800], [7300, 940], [10330, 960]].forEach(([x, h], i) => pine(g, x, 1240, h, { ...o, seed: 900 + i, snow: .5, fat: .26 }));
    snowGround(g, a, b, 1420, gY.fore, hex('#3f5196'), hex('#1a2660'), 9, .4);
  }, { blur: 9 });

}
function buildSprites() {
  S.clouds = S.clouds || [1, 2, 3, 4].map(s => {
    const w = 1000, h = 420, c = canvas(w, h), g = cctx(c, true), im = g.createImageData(w, h), d = im.data;
    const den = (x, y) => { const e = 1 - ((x / w - .5) / .5) ** 2 - ((y / h - .58) / .42) ** 2 * (y / h > .58 ? 1.3 : 1); return clamp((fbm(x * .0085 + s * 50, y * .0125 + s * 9, 6) - .5) * 2.3 + e * .95 - .28); };
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const a = den(x, y); if (a <= 0) continue; const l = clamp(.42 + (a - den(x + 12, y - 20)) * 1.5 - (y / h - .45) * .55), q = mix([30, 45, 90], [168, 184, 220], l), i = (y * w + x) * 4; d[i] = q[0]; d[i + 1] = q[1]; d[i + 2] = q[2]; d[i + 3] = 255 * Math.pow(a, 1.25) * .93; }
    g.putImageData(im, 0, 0); return c;
  });
  const r = rng(4); S.cl = [];
  for (let i = 0; i < 46; i++) { const p = lerp(.34, 1.5, Math.pow(i / 45, 1.25)); S.cl.push({ p, x: -200 + r() * 2320, y: -1960 + r() * 1080 + p * 60, s: (.75 + r() * .8) * (.75 + p * .75), k: i % 4, f: r() < .5, a: .55 + r() * .4 }); }
  S.fog = S.fog || (() => { const w = 1024, h = 256, c = canvas(w, h), g = cctx(c, true), im = g.createImageData(w, h); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const u = x / w, a = lerp(fbm(x * .009, y * .018, 5), fbm((x - w) * .009, y * .018, 5), ss(.6, 1, u)), v = Math.sin(Math.PI * y / h), i = (y * w + x) * 4; im.data[i] = 118; im.data[i + 1] = 140; im.data[i + 2] = 186; im.data[i + 3] = 255 * clamp((a - .22) * 1.8) * v * v; } g.putImageData(im, 0, 0); return c; })();
  const glow = (c, pw) => { const n = 256, k = canvas(n, n), g = cctx(k, true), im = g.createImageData(n, n); for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { const q = clamp(1 - Math.hypot(x - 127.5, y - 127.5) / 127.5), i = (y * n + x) * 4; im.data[i] = c[0]; im.data[i + 1] = c[1]; im.data[i + 2] = c[2]; im.data[i + 3] = 255 * Math.pow(q, pw); } g.putImageData(im, 0, 0); return k; };
  S.gWarm = glow([255, 176, 84], 2.6); S.gGold = glow([255, 222, 160], 3.4); S.gWhite = glow([255, 250, 236], 3); S.gMoon = glow([176, 196, 255], 2.4); S.gRed = glow([255, 96, 84], 3); S.gBlue = glow([150, 200, 255], 3); S.mask = glow([255, 255, 255], 1.5); S.puff = glow([176, 188, 228], 1.7);
  S.flake = (() => { const c = canvas(64, 64), g = cctx(c, true), q = g.createRadialGradient(32, 32, 0, 32, 32, 31); q.addColorStop(0, 'rgba(242,246,255,1)'); q.addColorStop(.45, 'rgba(236,242,255,.85)'); q.addColorStop(1, 'rgba(225,234,255,0)'); g.fillStyle = q; g.fillRect(0, 0, 64, 64); return c; })();
  S.bokeh = (() => { const c = canvas(128, 128), g = cctx(c, true), q = g.createRadialGradient(64, 64, 0, 64, 64, 62); q.addColorStop(0, 'rgba(215,226,255,.34)'); q.addColorStop(.8, 'rgba(222,232,255,.42)'); q.addColorStop(1, 'rgba(222,232,255,0)'); g.fillStyle = q; g.fillRect(0, 0, 128, 128); return c; })();
  S.moon = S.moon || (() => { const n = 260, c = canvas(n, n), g = cctx(c, true), im = g.createImageData(n, n); for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { const X = (x - 130) / 118, Y = (y - 130) / 118, q = Math.hypot(X, Y); const m = fbm(X * 2 + 7, Y * 2 + 3, 5), cr = fbm(X * 9, Y * 9, 3), l = clamp(1.06 - ss(.42, .68, m) * .26 - (cr - .45) * .16 - q * q * .1), i = (y * n + x) * 4; im.data[i] = 252 * l; im.data[i + 1] = 246 * l; im.data[i + 2] = 232 * l + 14; im.data[i + 3] = 255 * clamp((1 - q) * 118); } g.putImageData(im, 0, 0); return c; })();
  S.grain = [0, 1, 2].map(s => { const c = canvas(512, 512), g = cctx(c, true), im = g.createImageData(512, 512), q = rng(s + 90); for (let i = 0; i < im.data.length; i += 4) { const v = 128 + (q() + q() + q() - 1.5) * 105; im.data[i] = im.data[i + 1] = im.data[i + 2] = v; im.data[i + 3] = 255; } g.putImageData(im, 0, 0); return c; });

  /* stars */
  const q = rng(31); S.stars = [];
  for (let i = 0; i < 1500; i++) { const x = q() * 2500 - 150, y = q() * 1500 - 60, band = Math.exp(-(((y - 1000 + x * .5) / 210) ** 2)); if (q() > .3 + band * .8) continue; const m = Math.pow(q(), 5); S.stars.push({ x, y, r: .55 + m * 1.9, a: .3 + q() * .5 + m * .3, f: .8 + q() * 2.6, ph: q() * TAU, c: q() < .2 ? '#ffe2bd' : q() < .5 ? '#c8d8ff' : '#ffffff', big: m > .55 }); }

  /* window ignition — each lamp wakes as the spark goes by */
  const wake = (list, p, ext) => list.forEach(w => { w.on = 99; for (let t = 10.6; t < 21; t += .04) { const c = cam(t), sp = sparkWorld(t), a = proj(c, 1, ...sp), b = proj(c, p, w.x, w.y); if (a[0] + ext > b[0]) { w.on = t + w.seed * .55; break; } } });
  if (!CARD) { wake(S.win, 1, 40); wake(S.backWin, .68, 90); }

  /* tree lights */
  const l = rng(55); S.bulbs = [];
  for (let i = 0; i < 300; i++) { const u = (i + .5) / 300, th = TH0 + u * TAU * TURNS, f = Math.cos(th); if (f < -.05) continue; const v = vOfU(u), P = treeAt(v, th); let on = 28.7; while (uAt(on) < u && on < 33) on += .02; S.bulbs.push({ x: P[0] + (l() - .5) * 7, y: P[1] + (l() - .5) * 7, on, r: (1.7 + l() * 1.1) * (.75 + .4 * (1 - v)), ph: l() * TAU, k: 0, f }); }
  S.balls = []; for (let i = 0; i < 64; i++) { const v = .02 + .9 * (i / 64), th = i * 2.39996, f = Math.cos(th); if (f < .08) continue; const P = treeAt(v, th * 1); let on = 28.7; while (vOfU(uAt(on)) < v && on < 33) on += .02; S.balls.push({ x: P[0], y: P[1] + 14, r: lerp(11, 5.5, v) * (.85 + l() * .3), on: on + .12, c: [hex('#d23a45'), hex('#e8b45a'), hex('#dfe6fb'), hex('#a8283a')][i % 4] }); }
  S.dust = []; const e = rng(66); for (let i = 0; i < 420; i++) { const a = e() * TAU, s = 40 + e() * 420; S.dust.push({ vx: Math.cos(a) * s, vy: Math.sin(a) * s * .8 - 40, l: 2.5 + e() * 6, r: .8 + e() * 1.9, ph: e() * TAU, d: e() * .15 }); }
}
const hex0 = hex('#24366b'), hex1 = hex('#93a7cf'), hex2 = hex('#1c2850'), hex3 = hex('#536a9f');

/* ───────── frame ───────── */
let out, G, tmp, TG, msk, MG, sky, SG, skyIm, b1, B1, b2, B2, b3, B3;
function initFrame() {
  out = document.getElementById('c'); out.width = W; out.height = H; G = cctx(out, true);
  tmp = canvas(W, H); TG = cctx(tmp, true); msk = canvas(W / 4, H / 4); MG = cctx(msk, true);
  sky = canvas(384, 216); SG = cctx(sky, true); skyIm = SG.createImageData(384, 216);
  b1 = canvas(W / 4, H / 4); B1 = cctx(b1, true); b2 = CARD ? canvas(W / 16, H / 16) : canvas(W / 4, H / 4); B2 = cctx(b2, true); b3 = canvas(W / 32, H / 32); B3 = cctx(b3, true);
}
const spr = (g, s, x, y, r, a) => { if (a <= .003 || x < -r || y < -r || x > W + r || y > H + r) return; g.globalAlpha = Math.min(1, a); g.drawImage(s, x - r, y - r, r * 2, r * 2); g.globalAlpha = 1; };
const drawL = (g, L, c, lit) => {
  const [X, Y, s] = proj(c, L.p, L.x0, L.y0); if (Y > H) return;
  if (!L.tiles) return void g.drawImage(lit ? L.lit : L.base, X, Y, L.base.width * s, L.base.height * s);
  for (const q of L.tiles) { const x = X + q.x * s, w = q.w * s; if (x < VIS.ox + VIS.w && x + w > VIS.ox) g.drawImage(lit ? q.lit : q.base, x, Y, w + .6, L.h * s); }
};

function paintSky(t, c) {
  const alt = clamp(-c.y / 2600), d = skyIm.data, au = .3 * ss(0, 3, t) * (1 - .5 * ss(11, 14, t)) + ss(T_TOP, T_TOP + 4.5, t) * .92, spread = ss(T_TOP - .2, T_TOP + 5, t);
  const top = mix(hex('#071029'), hex('#040a1e'), alt), mid = mix(hex('#142a57'), hex('#0c1c42'), alt), low = mix(hex('#45609a'), hex('#1f3a6e'), alt), hor = mix(hex('#c39ba6'), hex('#3d5b94'), alt);
  if (!LIVE || LIVE.sky) {
  const B = [];
  for (let k = 0; k < 3; k++) for (let x = 0; x < 384; x++) { const X = x + c.x * .004 + k * 90; (B[k] || (B[k] = []))[x] = [(66 + k * 19 + (noise(X * .012 + clk * .05, k * 9) - .5) * 88 + Math.sin(X * .021 + clk * .16 + k) * 11), (.3 + .9 * Math.pow(noise(X * .075 + clk * .22, 20 + k), 1.7) + .35 * noise(X * .3 - clk * .3, 30 + k)) * ss(.22, .62, noise(X * .009 - clk * .035, 50 + k)) * (1 - k * .22), 36 + 46 * noise(X * .03, 70 + k)]; }
  for (let y = 0; y < 216; y++) {
    const v = y / 216, q = v < .32 ? mix(top, mid, v / .32) : v < .58 ? mix(mid, low, (v - .32) / .26) : mix(low, hor, clamp((v - .58) / .16));
    for (let x = 0; x < 384; x++) {
      let r = q[0], g = q[1], b = q[2];
      if (au > .01) for (let k = 0; k < 3; k++) { const [yb, I, h] = B[k][x], z = yb - y; if (z < -9) continue; const f = (z < 0 ? Math.exp(-z * z / 14) : Math.exp(-z / h)) * I * au * (1 - .35 * (1 - spread) * Math.abs(x - 230) / 200), m = clamp(z / h * .75); r += f * lerp(34, 128, m); g += f * lerp(176, 62, m); b += f * lerp(118, 158, m); }
      const i = (y * 384 + x) * 4; d[i] = r; d[i + 1] = g; d[i + 2] = b; d[i + 3] = 255;
    }
  }
  SG.putImageData(skyIm, 0, 0); } G.imageSmoothingQuality = 'high'; G.drawImage(sky, 0, 0, W, H);
  G.globalCompositeOperation = 'lighter';
  for (const s of S.stars) { const x = s.x - c.x * .02, y = s.y - (c.y + 2600) * .07, a = s.a * (.68 + .32 * Math.sin(clk * s.f + s.ph)) * ss(760, 380, y) * (1 - .3 * ss(T_TOP, T_TOP + 5, t)); if (a < .02 || y < -5) continue; G.globalAlpha = a; G.fillStyle = s.c; G.beginPath(); G.arc(x, y, s.r, 0, TAU); G.fill(); if (s.big) spr(G, S.gBlue, x, y, s.r * 8, a * .35); }
  G.globalAlpha = 1;
  const my = 350 - (c.y + 2620) * .3; if (my > -500) { spr(G, S.gMoon, 1400, my, 620, .5); spr(G, S.gMoon, 1400, my, 230, .28); G.globalCompositeOperation = 'source-over'; G.drawImage(S.moon, 1400 - 104, my - 104, 208, 208); }
  G.globalCompositeOperation = 'source-over';
}
const fogBand = (c, p, y, h, a, t, sp) => { const [, Y, s] = proj(c, p, 0, y); if (Y > H + h) return; const w = 2600, off = ((c.x * p + t * sp) % w + w) % w; G.globalAlpha = a; for (let x = -off; x < W; x += w) G.drawImage(S.fog, x, Y - h / 2 * s, w + 1, h * s); G.globalAlpha = 1; };
function relight(L, c, lights) {                // lights: [X, Y, radius, strength] in screen px
  if (!lights.length) return;
  MG.globalCompositeOperation = 'source-over'; MG.clearRect(0, 0, W, H); MG.globalCompositeOperation = 'lighter';
  for (const [x, y, r, a] of lights) { if (x < -r || x > W + r || y < -r || y > H + r) continue; MG.globalAlpha = Math.min(1, a); MG.drawImage(S.mask, (x - r) / 4, (y - r * .8) / 4, r / 2, r * .4); } MG.globalAlpha = 1;
  TG.globalCompositeOperation = 'source-over'; TG.clearRect(0, 0, W, H); drawL(TG, L, c, true); TG.globalCompositeOperation = 'destination-in'; TG.drawImage(msk, 0, 0, W, H); G.drawImage(tmp, 0, 0);
}
const winLevel = (w, t) => { const a = t - w.on; if (a < 0) return 0; return ss(0, .5, a) * (1 + .5 * Math.exp(-a * 3)) * (.94 + .06 * Math.sin(t * 5 + w.seed * 40)); };
function paintWindows(list, p, c, t, far) {
  for (const w of list) {
    const a = far ? .92 + .08 * Math.sin(t * 3 + w.seed * 60) : winLevel(w, t); if (a <= 0) continue;
    const [x, y, s] = proj(c, p, w.x, w.y); if (x < -200 || x > W + 200 || y > H + 200) continue; const ww = w.w * s, hh = w.h * s;
    G.globalAlpha = Math.min(1, a); const gr = G.createLinearGradient(0, y - hh / 2, 0, y + hh / 2); gr.addColorStop(0, '#f79a3e'); gr.addColorStop(.55, '#ffc566'); gr.addColorStop(1, '#ffe6a6'); G.fillStyle = gr; G.fillRect(x - ww / 2, y - hh / 2, ww, hh);
    G.strokeStyle = '#6b3a34'; G.lineWidth = Math.max(.8, 2.2 * w.k * s); G.beginPath(); G.moveTo(x, y - hh / 2); G.lineTo(x, y + hh / 2); G.moveTo(x - ww / 2, y - hh * .08); G.lineTo(x + ww / 2, y - hh * .08); G.stroke();
    G.globalCompositeOperation = 'lighter'; spr(G, S.gWarm, x, y, (far ? 62 : 118) * (w.k + .1) * s, a * (far ? .6 : .42)); G.globalCompositeOperation = 'source-over'; G.globalAlpha = 1;
  }
}
function paintSmoke(list, p, c, t) { list.forEach((m, j) => { for (let i = 0; i < 16; i++) { const a = ((t * .11 + i / 16 + j * .37) % 1), q = proj(c, p, m.x + a * 70 * m.k + Math.sin(a * 7 + j + t * .4) * 12 * a, m.y - a * 190 * m.k); spr(G, S.puff, q[0], q[1], (9 + a * 40) * m.k * q[2], .3 * Math.sin(Math.PI * Math.pow(a, .6)) ); } }); }

function paintChild(c, t, glow) {
  const x = CHILD[0], gy = gY.main(x) + (NARROW ? 46 : 24), [X, Y, s] = proj(c, 1, x, gy); if (X < -200 || X > W + 200) return;
  const sp = sparkWorld(t), near = Math.exp(-Math.hypot(sp[0] - x - 40, sp[1] - 780) / 170) * (t < T_TOP ? 1 : 0), L = clamp(near + glow * .85), M = (a, b) => rgba(mix(hex(a), hex(b), L));
  const reach = ss(26, 26.8, t) * (1 - ss(28.1, 29.2, t)), up = ss(T_TOP + .2, T_TOP + 1.2, t), look = ss(28.4, 31, t), wind = Math.sin(clk * 2.1) * 3;
  G.save(); G.translate(X, Y); G.scale(s * 1.08, s * 1.08);
  G.fillStyle = `rgba(28,38,92,${.45})`; G.beginPath(); G.ellipse(-8 - glow * 30, 1, 34 + glow * 26, 6, 0, 0, TAU); G.fill();
  // fox friend
  G.save(); G.translate(-62, 4); const F = M('#7d4350', '#e0813c'), FD = M('#543046', '#a9502c');
  const tw = Math.sin(clk * 1.7) * 5; G.fillStyle = F; taper(G, [[-14, -8], [-34, -8 + tw * .2], [-46, -24 + tw]], [6, 9, 5]); G.fillStyle = M('#aeb6df', '#fff0d6'); taper(G, [[-43, -19 + tw], [-48, -31 + tw]], [5.5, 1.5]);
  G.fillStyle = F; taper(G, [[-2, -10], [0, -26], [5, -40]], [14, 11, 8]); taper(G, [[8, -26], [10, -2]], [5, 3]); taper(G, [[7, -48], [8, -50]], [10, 9]); taper(G, [[12, -49 - look * 3], [23, -49 - look * 7]], [6, 2]);
  taper(G, [[1, -55], [-1, -68]], [4.6, .8]); taper(G, [[10, -56], [12, -69]], [4.6, .8]); G.fillStyle = M('#aeb6df', '#fff0d6'); taper(G, [[9, -34], [9, -24]], [4, 2]); G.fillStyle = FD; taper(G, [[9, -6], [10, -1]], [3, 3.4]); G.fillStyle = '#15132a'; G.beginPath(); G.arc(23.5, -49.5 - look * 7, 1.9, 0, TAU); G.fill(); G.beginPath(); G.arc(13, -52 - look * 2, 1.3, 0, TAU); G.fill();
  G.restore();
  // boots, coat, hood
  G.fillStyle = M('#23234a', '#5a3a36'); taper(G, [[-8, -16], [-8, -3]], [6, 6.6]); taper(G, [[9, -16], [10, -3]], [6, 6.6]);
  const coat = G.createLinearGradient(-26, 0, 26, 0); coat.addColorStop(0, M('#6e2346', '#8e2434')); coat.addColorStop(.6, M('#a5304f', '#d8433f')); coat.addColorStop(1, M('#b64460', '#ff9a63')); G.fillStyle = coat;
  G.beginPath(); G.moveTo(-10, -74); G.bezierCurveTo(-20, -56, -24, -34, -27, -14); G.quadraticCurveTo(0, -6, 27, -14); G.bezierCurveTo(24, -36, 19, -58, 10, -74); G.closePath(); G.fill();
  G.strokeStyle = M('#b9c2e8', '#ffe9cc'); G.lineWidth = 6.5; G.lineCap = 'round'; G.beginPath(); G.moveTo(-25, -13); G.quadraticCurveTo(0, -5, 25, -13); G.stroke();
  G.fillStyle = M('#8a2a4a', '#b8343a'); taper(G, [[-14, -64], [-21, -46], [-19, -32]], [6.5, 6, 5]); G.fillStyle = M('#c9d0ee', '#ffeed4'); G.beginPath(); G.arc(-19, -28, 5.4, 0, TAU); G.fill();
  const e = [lerp(lerp(26, 34, reach), 32, up), lerp(lerp(-44, -66, reach), -80, up)], h = [lerp(lerp(22, 44, reach), 42, up), lerp(lerp(-30, -74, reach), -104, up)]; G.fillStyle = M('#a5304f', '#e0503f'); taper(G, [[13, -64], e, h], [6.5, 6, 5]); G.fillStyle = M('#c9d0ee', '#ffeed4'); G.beginPath(); G.arc(h[0], h[1], 5.4, 0, TAU); G.fill();
  G.save(); G.translate(0, -78); G.rotate(-.05 - look * .16); G.fillStyle = coat; G.beginPath(); G.moveTo(-15, 4); G.bezierCurveTo(-25, -20, -12, -38, -7, -45); G.bezierCurveTo(8, -38, 22, -24, 17, 2); G.quadraticCurveTo(0, 12, -15, 4); G.fill();
  G.strokeStyle = M('#b9c2e8', '#ffe9cc'); G.lineWidth = 5; G.beginPath(); G.moveTo(-2 + 8, -35); G.quadraticCurveTo(24, -20, 17, 3); G.stroke(); G.fillStyle = M('#c9d0ee', '#ffeed4'); G.beginPath(); G.arc(-8, -46, 5.6, 0, TAU); G.fill(); G.restore();
  // scarf — the wind made visible
  G.fillStyle = M('#c69b62', '#ffd27a'); taper(G, [[-13, -73], [0, -69], [14, -73]], [5, 6, 5]); taper(G, [[-11, -72], [-28, -70 + wind], [-44, -76 - wind], [-62, -70 + wind * 1.6]], [5, 5.5, 5, 3]);
  G.restore();
}
function starShape(g, x, y, R, rot, col) { g.save(); g.translate(x, y); g.rotate(rot); g.fillStyle = col; for (const [n, k, o] of [[4, 1, 0], [4, .58, Math.PI / 4]]) { g.beginPath(); for (let i = 0; i < n * 2; i++) { const a = o + i * Math.PI / n - Math.PI / 2, r = R * k * (i % 2 ? .17 : 1); g.lineTo(Math.cos(a) * r, Math.sin(a) * r); } g.closePath(); g.fill(); } g.restore(); }

function paintSpark(c, t) {
  const w = sparkWorld(t), [x, y, s] = proj(c, 1, ...w), born = ss(1.2, 3.4, t), after = ss(T_TOP - .3, T_TOP, t), beh = sparkBehind(t), k = (beh ? .3 : 1) * (.93 + .07 * Math.sin(clk * 9));
  G.globalCompositeOperation = 'lighter';
  if (LIVE) LIVE.trail(c);
  else if (t > 3.5) {                          // stardust, left hanging in the air
    const r0 = Math.floor((t - 3.1) * 75), r1 = Math.floor(t * 75);
    for (let i = Math.max(r0, 265); i <= r1; i++) { const te = i / 75, a = t - te; if (a < 0 || te > T_TOP) continue; const q = rng(i * 7919), life = .7 + q() * 2.4; if (a > life) continue; const p = sparkWorld(te), dx = (q() - .5) * 46 * Math.sqrt(a) + Math.sin(a * 3 + i) * 5, dy = (q() - .5) * 26 * a + 17 * a * a, P = proj(c, 1, p[0] + dx + (q() - .5) * 9, p[1] + dy + (q() - .5) * 9), f = 1 - a / life, tw = .55 + .45 * Math.sin(a * 17 + i * 2.3); if (sparkBehind(te)) continue; spr(G, S.gGold, P[0], P[1], (3 + q() * 8) * s * (.4 + f * .6), f * f * tw * 1.0); }
    G.lineCap = 'round'; for (let i = 0; i < 26; i++) { const ta = t - i * .013, tb = ta - .013; if (tb < 3.5 || ta > T_TOP) continue; if (sparkBehind(ta)) continue; const a = proj(c, 1, ...sparkWorld(ta)), b = proj(c, 1, ...sparkWorld(tb)), f = 1 - i / 26; G.strokeStyle = `rgba(255,206,128,${.42 * f * f})`; G.lineWidth = 8.5 * f * s; G.beginPath(); G.moveTo(a[0], a[1]); G.lineTo(b[0], b[1]); G.stroke(); }
  }
  if (after < 1) { const m = 1 - after; spr(G, S.gWarm, x, y, lerp(60, 300, born), born * .34 * k * m); spr(G, S.gGold, x, y, lerp(26, 66, born), (.35 + .4 * born) * k * m); spr(G, S.gWhite, x, y, lerp(9, 26, born), k * m); G.globalAlpha = k * m * born; starShape(G, x, y, 34 + 7 * Math.sin(clk * 7), clk * .3, 'rgba(255,238,200,.75)'); G.globalAlpha = 1; }
  G.globalCompositeOperation = 'source-over';
}
function paintTreeLights(c, t) {
  if (t < 28.5) return; const s = scaleAt(c, 1);
  for (const b of S.balls) { const P = proj(c, 1, b.x, b.y), a = ss(0, .5, clk - b.on), r = b.r * s, col = mix(mix(b.c, [24, 34, 84], .72), b.c, a), g = G.createRadialGradient(P[0] - r * .35, P[1] - r * .4, r * .1, P[0], P[1], r); g.addColorStop(0, rgba(mix(col, [255, 244, 222], .3 + a * .5))); g.addColorStop(.45, rgba(col)); g.addColorStop(1, rgba(mix(col, [30, 12, 40], .5))); G.globalAlpha = ss(28.5, 29.2, t); G.fillStyle = g; G.beginPath(); G.arc(P[0], P[1], r, 0, TAU); G.fill(); }
  G.globalAlpha = 1; G.globalCompositeOperation = 'lighter';
  for (const b of S.bulbs) { const e = clk - b.on; if (e < 0) continue; const P = proj(c, 1, b.x, b.y), a = ss(0, .18, e) * (.76 + .24 * Math.sin(clk * 2.3 + b.ph)) + 1.1 * Math.exp(-e * 4), k = .45 + .55 * clamp(b.f + .25); spr(G, S.gWarm, P[0], P[1], b.r * 9.5 * s, a * .5 * k); spr(G, S.gGold, P[0], P[1], b.r * 3.6 * s, a * k); spr(G, S.gWhite, P[0], P[1], b.r * 1.9 * s, a * k); }
  const e = t - T_TOP + .1;
  if (e > 0) {
    const [x, y] = proj(c, 1, ...TOP), a = ss(0, .25, e), fl = Math.exp(-e * 1.5), br = .95 + .05 * Math.sin(clk * 2.2);
    spr(G, S.gWarm, x, y, (400 + 900 * fl) * s, a * (.34 + .5 * fl) * br); spr(G, S.gGold, x, y, (90 + 260 * fl) * s, a * .6 * br);
    if (e < 3.2) { const R = 1500 * (1 - Math.exp(-e * 1.05)), al = Math.pow(1 - e / 3.2, 2) * .34, g = G.createRadialGradient(x, y, R * .72, x, y, R + 1); g.addColorStop(0, 'rgba(255,205,130,0)'); g.addColorStop(.85, `rgba(255,214,150,${al})`); g.addColorStop(1, 'rgba(255,214,150,0)'); G.fillStyle = g; G.fillRect(0, 0, W, H); }
    G.globalAlpha = a; const ray = (L, w, o) => { const g = G.createRadialGradient(x, y, 0, x, y, L); g.addColorStop(0, `rgba(255,236,196,${o})`); g.addColorStop(1, 'rgba(255,220,160,0)'); G.fillStyle = g; for (let i = 0; i < 4; i++) { const q = i * Math.PI / 2; G.beginPath(); G.moveTo(x + Math.cos(q) * L, y + Math.sin(q) * L); G.lineTo(x + Math.cos(q + 1.57) * w, y + Math.sin(q + 1.57) * w); G.lineTo(x - Math.cos(q + 1.57) * w, y - Math.sin(q + 1.57) * w); G.fill(); } }; ray((150 + 480 * fl) * s * br, 3.2 * s, .85);
    G.globalAlpha = 1; for (const d of S.dust) { const q = e - d.d; if (q < 0 || q > d.l) continue; const dr = 1 - Math.exp(-q * 1.5), f = 1 - q / d.l; const P = proj(c, 1, TOP[0] + d.vx * dr + Math.sin(q * 1.4 + d.ph) * 14, TOP[1] + d.vy * dr + 13 * q * q); spr(G, S.gGold, P[0], P[1], d.r * 5.2 * s, f * (.55 + .45 * Math.sin(q * 9 + d.ph))); }
    G.globalCompositeOperation = 'source-over'; starShape(G, x, y, 40 * s * (1 + .5 * fl) * a, 0, '#fff3cf'); starShape(G, x, y, 25 * s * a, 0, '#fffdf4');
  }
  G.globalCompositeOperation = 'source-over';
}
function paintSnow(c, t, z0, z1, n, seed) {
  const r = rng(seed), vis = .3 + .7 * ss(5, 9, t), mw = W + 160, mh = H + 160;
  for (let i = 0; i < n; i++) { const z = lerp(z0, z1, r()), X = r() * mw, Y = r() * mh, ph = r() * TAU, v = (38 + r() * 34) * z, sw = 16 + r() * 22, al = .35 + r() * .6;
    let x = X - c.x * z * .95 - clk * 13 * z + Math.sin(clk * .8 + ph) * sw * z, y = Y + clk * v - c.y * z * .8; x = ((x % mw) + mw) % mw - 80; y = ((y % mh) + mh) % mh - 80;
    if (z > 1.9) spr(G, S.bokeh, x, y, 5.5 * z, .3 * al * vis); else spr(G, S.flake, x, y, 2.7 * z, al * vis * .9); }
}
const TO = '親愛的朋友', WISH = '願你今夜，有一盞燈為你亮著', FROM = '美樺';   // new characters also need adding to fonts/text.woff2
// handwriting: the line appears behind a travelling point of light, as if the star were the pen
function write(str, font, x, y, k, col, o = {}) {
  if (k <= 0) return; const a = o.a === undefined ? 1 : o.a, fs = parseFloat(font.split(' ')[1]);
  TG.globalCompositeOperation = 'source-over'; TG.clearRect(0, 0, W, H); TG.save(); TG.font = font; TG.textAlign = 'left'; TG.textBaseline = 'alphabetic';
  const w = TG.measureText(str).width, x0 = o.align === 'center' ? x - w / 2 : o.align === 'right' ? x - w : x, soft = fs * .5, L = x0 - fs * .35, R = x0 + w + fs * .35, e = lerp(L, R + soft, k);
  TG.fillStyle = col; TG.shadowColor = 'rgba(3,9,28,.9)'; TG.shadowBlur = 14; TG.fillText(str, x0, y); TG.shadowColor = `rgba(255,186,98,${o.glow || .25})`; TG.shadowBlur = fs * .22; TG.fillText(str, x0, y); TG.restore();
  if (k < 1) { const g = TG.createLinearGradient(e - soft, y, e, y - soft * .35); g.addColorStop(0, '#000'); g.addColorStop(1, 'rgba(0,0,0,0)'); TG.globalCompositeOperation = 'destination-in'; TG.fillStyle = g; TG.fillRect(0, 0, W, H); TG.globalCompositeOperation = 'source-over'; }
  G.globalAlpha = a; G.drawImage(tmp, 0, 0, W, H); G.globalAlpha = 1;
  if (k < 1) { const px = e - soft * .7, py = y - fs * .22 + Math.sin(k * w / fs * 5) * fs * .16, q = Math.sin(Math.PI * k) ** .4 * a; G.globalCompositeOperation = 'lighter'; spr(G, S.gWarm, px, py, fs * .8 + 20, .4 * q); spr(G, S.gGold, px, py, fs * .2 + 12, .9 * q); spr(G, S.gWhite, px, py, fs * .07 + 6, q); G.globalCompositeOperation = 'source-over'; }
}
const pen = (a, b, t) => { const x = clamp((t - a) / (b - a)); return x * .55 + x * x * (3 - 2 * x) * .45; };
function text(t) {
  const N = NARROW;
  if (t < 5) write(TO, `400 ${N ? 66 : 80}px FilmText`, 690, 482, pen(.5, 2.2, t), '#fff4df', { align: 'center', a: 1 - ss(3.9, 5, t) });
  const a0 = 40.5; if (t < a0) return;
  const fs = N ? 82 : 156, tw = fs * 5.58, x0 = N ? VIS.ox + (VIS.w - tw) / 2 + 4 : Math.max(172, VIS.ox + 60), y = N ? 118 : 236, cx = x0 + tw / 2;
  const sh = ss(a0 - .6, a0 + 2, t) * .55, g = G.createRadialGradient(0, 0, 0, 0, 0, tw * .8); g.addColorStop(0, `rgba(5,12,34,${sh})`); g.addColorStop(.5, `rgba(5,12,34,${sh * .6})`); g.addColorStop(1, 'rgba(5,12,34,0)');
  G.save(); G.translate(cx, y + 20); G.scale(1, .42); G.fillStyle = g; G.fillRect(-tw, -tw, tw * 2, tw * 2); G.restore();
  write('Merry Christmas', `300 ${fs}px FilmTitle`, x0, y, pen(a0, 43.2, t), '#fff2d8', { glow: .45 });
  write(WISH, `400 ${N ? 45 : 72}px FilmText`, cx, y + (N ? 74 : 112), pen(43.3, 45.6, t), '#fbf4e6', { align: 'center' });
  write(FROM, `400 ${N ? 50 : 78}px FilmText`, x0 + tw * (N ? .98 : .93), y + (N ? 134 : 204), pen(45.8, 46.8, t), '#ffd9a0', { align: 'right' });
}

function frame(t, now = t) {
  clk = now; const c = cam(t); G.setTransform(VIS.k, 0, 0, VIS.k, -VIS.ox * VIS.k, 0); G.globalAlpha = 1; G.globalCompositeOperation = 'source-over'; G.filter = 'none';
  const sp = proj(c, 1, ...sparkWorld(t)), glow = ss(28.7, T_TOP, t) * .5 + ss(T_TOP - .1, T_TOP + .8, t) * .5, ground = c.y > -1500;
  paintSky(t, c);
  if (t < 11.6) for (const k of S.cl) if (k.p < .6) cloud(k, c, t);
  if (ground) {
    const tr = proj(c, 1, TX, 640), inTree = glow > 0;
    drawL(G, S.mount, c); fogBand(c, .16, 640, 250, .75, clk, 5);
    drawL(G, S.hills, c); fogBand(c, .3, 720, 220, .6, clk, 8);
    drawL(G, S.ridge, c); if (t > 24) paintWindows(S.farWin, .42, c, clk, true); fogBand(c, .5, 790, 230, .5, clk, 11);
    drawL(G, S.back, c);
    const bl = [[sp[0], sp[1] + 60, 470, .55 * ss(7, 10, t) * (1 - ss(T_TOP - .3, T_TOP, t))]]; for (const w of S.backWin) { const a = winLevel(w, clk); if (a > 0) { const P = proj(c, .68, w.x, w.y + 34); bl.push([P[0], P[1], 120, a * .4]); } } if (inTree) bl.push([tr[0], tr[1] + 100, 1050, glow * .5]);
    relight(S.back, c, bl); paintWindows(S.backWin, .68, c, clk); if (t < 26) paintSmoke(S.backSmoke, .68, c, clk); fogBand(c, .8, 880, 200, .34, clk, 15);
    if (sparkBehind(t)) paintSpark(c, t);
    drawL(G, S.main, c);
    const ml = [[sp[0], sp[1] + 40, 520, .95 * ss(7, 10, t) * (1 - ss(T_TOP - .3, T_TOP, t))]]; for (const w of S.win) { const a = winLevel(w, clk); if (a > 0) { const P = proj(c, 1, w.x, w.y + 62); ml.push([P[0], P[1], 175, a * .45]); } } if (inTree) { ml.push([tr[0], tr[1] + 190, 760 * scaleAt(c, 1), glow * .62]); ml.push([tr[0], tr[1] - 20, 480 * scaleAt(c, 1), glow * .3]); }
    relight(S.main, c, ml); paintWindows(S.win, 1, c, clk); if (t < 26) paintSmoke(S.smoke, 1, c, clk);
    paintTreeLights(c, t); paintChild(c, t, glow);
  }
  if (!sparkBehind(t)) paintSpark(c, t);
  if (t < 11.6) for (const k of S.cl) if (k.p >= .6) cloud(k, c, t);
  if (t > 4 && t < 11.5) { G.globalCompositeOperation = 'lighter'; const a = ss(4, 5.5, t) * (1 - ss(10, 11.5, t)); spr(G, S.gWarm, sp[0], sp[1], 420, .22 * a); spr(G, S.gWhite, sp[0], sp[1], 20, .7 * a); G.globalCompositeOperation = 'source-over'; }
  paintSnow(c, t, .35, 1.5, LIVE ? LIVE.snow : 620, 1);
  if (ground) drawL(G, S.fore, c);
  paintSnow(c, t, 2, 4.6, 34, 2);
  /* bloom */
  B1.globalCompositeOperation = 'source-over'; B1.drawImage(out, VIS.ox / 4, 0, VIS.w / 4, H / 4); B1.globalCompositeOperation = 'multiply'; for (let i = 0; i < 2; i++) B1.drawImage(b1, 0, 0);
  G.globalCompositeOperation = 'lighter';
  if (!CARD) { B2.globalCompositeOperation = 'copy'; B2.filter = 'blur(4px)'; B2.drawImage(b1, 0, 0); G.globalAlpha = .2; G.drawImage(b2, 0, 0, W, H); B2.filter = 'blur(20px)'; B2.drawImage(b1, 0, 0); G.globalAlpha = .34; G.drawImage(b2, 0, 0, W, H); }
  else { B2.globalCompositeOperation = 'copy'; B2.drawImage(b1, 0, 0, W / 16, H / 16); B3.globalCompositeOperation = 'copy'; B3.drawImage(b2, 0, 0, W / 32, H / 32); G.globalAlpha = .12; for (const [x, y] of [[-14, -6], [6, -14], [14, 6], [-6, 14]]) G.drawImage(b3, x, y, W, H); }
  G.globalAlpha = 1; G.globalCompositeOperation = 'source-over'; if (LIVE && LIVE.over) LIVE.over(c); text(t);
  /* grade */
  const v = G.createRadialGradient(W / 2, H * .5, H * .5, W / 2, H * .5, W * .64); v.addColorStop(0, 'rgba(4,6,28,0)'); v.addColorStop(1, 'rgba(4,6,28,.52)'); G.fillStyle = v; G.fillRect(0, 0, W, H);
  G.globalCompositeOperation = 'soft-light'; G.globalAlpha = .3; const f = Math.round(clk * 30), q = rng(f + 5), gx = -q() * 512, gy = -q() * 512; for (let y = gy; y < H; y += 512) for (let x = gx; x < W; x += 512) G.drawImage(S.grain[f % 3], x | 0, y | 0);
  G.globalAlpha = 1; G.globalCompositeOperation = 'source-over';
  const fade = Math.max(1 - ss(0, 1.8, t), LIVE ? 0 : ss(49.6, 51.8, t)); if (fade > 0) { G.fillStyle = `rgba(3,5,18,${fade})`; G.fillRect(0, 0, W, H); }
}
function cloud(k, c, t) { const y = 540 + (k.y - c.y) * k.p, w = 1000 * k.s, h = 420 * k.s; if (y < -h || y > H + h) return; const x = k.x - c.x * k.p - clk * 7 * k.p; G.save(); G.globalAlpha = k.a * (k.p > 1.2 ? .75 : 1) * (1 - ss(9.4, 11.6, t)); G.translate(x, y); if (k.f) G.scale(-1, 1); G.drawImage(S.clouds[k.k], -w / 2, -h / 2, w, h); G.restore(); }

if (!CARD) window.ready = (async () => { await Promise.all([document.fonts.load('300 40px FilmTitle', 'Merry'), document.fonts.load('400 40px FilmText', '願親美')]); build(); buildSprites(); initFrame(); return true; })();
window.shot = (t, q = .95) => { frame(t); return out.toDataURL('image/jpeg', q).slice(23); };
