// The interactive card: the same painting as the film, but the viewer carries the light.
'use strict';
{
const $ = i => document.getElementById(i), touch = matchMedia('(pointer: coarse)').matches, calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
const HINT = { wait: '輕觸那顆星，喚醒它', fly: '帶著星光向右飛，把燈一盞一盞點亮', paint: '揮灑星光，飛到樹頂', end: '輕觸夜空，再許一個願' };
let phase, tau, view, now = 0, s = { x: 0, y: 0 }, aim = { x: 0, y: 0 }, idle, helix, rise, lit, parts = [], par = 0, down = false, moved = false, res = 1, keys = {}, frames = 0, slow = 0, last = 0;

/* ── loading ── */
async function load() {
  const meta = await (await fetch('art/art.json')).json(), list = [], small = touch && Math.min(screen.width, screen.height) < 700 ? .7 : 1;
  for (const [n, L] of Object.entries(meta.layers)) { S[n] = L; for (const q of L.tiles) list.push([q, n]); }
  let done = 0; const total = list.length + 6, tick = () => $('bar').style.transform = `scaleX(${++done / total})`;
  const img = async src => { const i = new Image(); i.src = 'art/' + src; await i.decode(); return i; };
  await Promise.all([...list.map(async ([q, n]) => {
    const i = await img(q.src), k = n === 'fore' ? 1 : small, c = document.createElement('canvas'); c.width = Math.round(i.width * k); c.height = Math.round(i.height * k);
    const g = c.getContext('2d', { willReadFrequently: n === 'main' || n === 'back' }); g.drawImage(i, 0, 0, c.width, c.height);
    q.base = await createImageBitmap(c); if (n === 'main' || n === 'back') q.lit = await createImageBitmap(relit(g.getImageData(0, 0, c.width, c.height))); c.width = 0; tick();
  }), ...['cloud0', 'cloud1', 'cloud2', 'cloud3'].map(async (n, i) => { (S.clouds = S.clouds || [])[i] = await img(n + '.webp'); tick(); }), img('fog.webp').then(i => { S.fog = i; tick(); }), img('moon.webp').then(i => { S.moon = i; tick(); })]);
  Object.assign(S, { win: meta.win, backWin: meta.backWin, farWin: meta.farWin, smoke: meta.smoke, backSmoke: meta.backSmoke });
  await Promise.all([document.fonts.load('300 40px FilmTitle', 'Merry'), document.fonts.load('400 40px FilmText', '願親美'), document.fonts.load('400 20px Hint', '輕')]);
  buildSprites(); initFrame(); resize();
}

/* ── sound ── */
// Music is a plain <audio> element (it survives the iPhone ring switch and in-app browsers); the small bells use Web Audio.
let ac, bus, wet, muted = false, lastDing = 0;
const SCALE = [82, 84, 86, 89, 91, 94, 96, 98], hz = m => 440 * 2 ** ((m - 69) / 12);
const tune = new Audio(); tune.loop = true; tune.preload = 'auto'; tune.setAttribute('playsinline', '');
tune.src = URL.createObjectURL(new Blob([Uint8Array.from(atob(window.MUSIC), ch => ch.charCodeAt(0))], { type: 'audio/mpeg' }));
const icon = () => { const on = !muted && !tune.paused; $('mute').setAttribute('aria-pressed', !on); $('mute').setAttribute('aria-label', on ? '關閉聲音' : '開啟聲音'); };
for (const n of ['play', 'playing', 'pause']) tune.addEventListener(n, icon);
function bells() {
  if (ac) { if (ac.state !== 'running') ac.resume().catch(() => {}); return; }
  const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return;
  try {
    ac = new AC(); ac.resume().catch(() => {}); bus = ac.createGain(); bus.gain.value = muted ? 0 : 1; bus.connect(ac.destination);
    const n = ac.sampleRate * 3, ir = ac.createBuffer(2, n, ac.sampleRate); for (let c = 0; c < 2; c++) { const d = ir.getChannelData(c); let y = 0; for (let i = 0; i < n; i++) { y += (Math.random() * 2 - 1 - y) * .45; d[i] = y * Math.exp(-i / ac.sampleRate / .7); } }
    wet = ac.createConvolver(); wet.buffer = ir; const w = ac.createGain(); w.gain.value = .5; wet.connect(w).connect(bus);
  } catch (e) { console.warn('bells unavailable', e); }
}
function sound() { bells(); if (tune.paused) { const p = tune.play(); if (p) p.catch(() => {}); } }   // refused? the next touch tries again
function ding(m, v = .1, at = 0, pan = 0) {
  if (!ac || !wet) return; const t = ac.currentTime + at, g = ac.createGain(), p = ac.createStereoPanner ? ac.createStereoPanner() : ac.createGain(); if (p.pan) p.pan.value = clamp(pan, -1, 1);
  for (const [k, a, d] of [[1, 1, 1.4], [3.01, .2, .5], [5.42, .08, .18]]) { const o = ac.createOscillator(), e = ac.createGain(); o.frequency.value = hz(m) * k; e.gain.setValueAtTime(0, t); e.gain.linearRampToValueAtTime(a * v, t + .004); e.gain.exponentialRampToValueAtTime(1e-4, t + d); o.connect(e).connect(g); o.start(t); o.stop(t + d + .05); }
  g.connect(p); p.connect(bus); p.connect(wet);
}
const chime = (x, v = .07) => { if (now - lastDing < .07) return; lastDing = now; ding(SCALE[(Math.random() * 8) | 0], v, 0, ((x - VIS.ox) / VIS.w) * 2 - 1); };

/* ── stage ── */
function resize() {
  const vw = innerWidth, vh = innerHeight, asp = clamp(vw / vh, .43, 16 / 9), h = Math.min(vh, vw / asp), w = h * asp, c = $('c');
  VIS.w = Math.min(W, H * asp); NARROW = VIS.w < 1250; CHILD[0] = TX - (NARROW ? 168 : 395); HAND[0] = CHILD[0] + 42; HAND[1] = NARROW ? 797 : 775;
  const k = Math.min(1, h * Math.min(devicePixelRatio || 1, 2) / H) * res; VIS.k = k; c.width = Math.round(VIS.w * k); c.height = Math.round(H * k); c.style.width = w + 'px'; c.style.height = h + 'px';
}
const liveCam = () => { const c = filmCam(view); if (NARROW) c.z = Math.min(c.z, 1.0); c.x += par; return c; };
function place(c) {                             // which slice of the stage a narrower screen sees
  const w = VIS.w, tx = proj(c, 1, TX, 0)[0], d = NARROW ? tx - 30 - w / 2 : tx + 235 - w;
  VIS.ox = clamp(lerp(lerp(690 - w / 2, 960 - w / 2, ss(5, 9.5, view)), d, ss(25, 28.4, view)), 0, W - w);
}
const pathX = t => lerp(SX(t), VIS.ox + SX(t) * VIS.w / W, ss(4, 8, t));
function go(p) { phase = p; $('hint').classList.remove('on'); const h = HINT[p]; if (h) setTimeout(() => { if (phase === p) { $('hint').textContent = h; $('hint').classList.add('on'); } }, p === 'end' ? 13500 : p === 'wait' ? 1800 : 500); document.body.dataset.phase = p; }
function reset() { tau = view = 0; idle = 0; helix = 0; rise = 0; lit = 0; parts = []; par = 0; for (const l of [S.win, S.backWin]) l.forEach(w => w.on = 1e9); for (const l of [S.bulbs, S.balls]) l.forEach(b => b.on = 1e9); s = { x: 690, y: 300 }; aim = { ...s }; go('wait'); }
function wake() { sound(); if (phase === 'wait') { tau = Math.max(tau, 3.35); go('fall'); [86, 91, 98].forEach((m, i) => ding(m, .1, i * .09)); } }

function emit(x, y, n, spread, life) { const c = LIVE.cam, w = unproj(c, 1, x, y); for (let i = 0; i < n; i++) { const a = Math.random() * TAU, v = spread * Math.sqrt(Math.random()); parts.push({ x: w[0], y: w[1], vx: Math.cos(a) * v, vy: Math.sin(a) * v, b: now, l: life * (.4 + Math.random()), r: 3 + Math.random() * 7, p: Math.random() * TAU }); } if (parts.length > 420) parts.splice(0, parts.length - 420); }
function burst(x, y) { emit(x, y, touch ? 46 : 70, 230, 1.9); parts.slice(-6).forEach(p => p.r *= 2.2); const i = (Math.random() * 4) | 0, pan = ((x - VIS.ox) / VIS.w) * 2 - 1; [0, 2, 4].forEach((d, k) => ding(SCALE[i + d], .09, k * .06, pan)); }
function trail(c) { for (const p of parts) { const a = now - p.b; if (a > p.l) continue; const d = (1 - Math.exp(-a * 2.2)) / 2.2, f = 1 - a / p.l, P = proj(c, 1, p.x + p.vx * d + Math.sin(a * 3 + p.p) * 5, p.y + p.vy * d + 16 * a * a); spr(G, S.gGold, P[0], P[1], p.r * (.4 + f * .6), f * f * (.6 + .4 * Math.sin(a * 16 + p.p))); } }

function beacon(c) {                            // a faint star at the treetop, asking to be lit
  if (phase !== 'paint') return; const [x, y] = proj(c, 1, ...TOP), q = .5 + .5 * Math.sin(now * 2.6), r = (now * .55) % 1;
  G.globalCompositeOperation = 'lighter'; spr(G, S.gGold, x, y, 46 + 16 * q, .4 + .3 * q); G.globalAlpha = .4 + .35 * q; starShape(G, x, y, 24 + 5 * q, 0, '#ffe2ab');
  G.globalAlpha = .5 * (1 - r) * (1 - r); G.strokeStyle = '#ffd9a0'; G.lineWidth = 2; G.beginPath(); G.arc(x, y, 18 + 52 * r, 0, TAU); G.stroke(); G.globalAlpha = 1; G.globalCompositeOperation = 'source-over';
}
function light(list, p, R, c, x0, y0) {
  for (const w of list) { if (w.on < 1e8) continue; const P = proj(c, p, w.x, w.y); for (let i = 0; i <= 3; i++) if (Math.hypot(P[0] - lerp(x0, s.x, i / 3), (P[1] - lerp(y0, s.y, i / 3)) * .85) < R) { w.on = now + (w.seed || 0) * .25; chime(P[0]); break; } }
}
function step(dt) {
  now += dt; idle += dt; const auto = !down && idle > (phase === 'paint' ? 25 : 12); let K = 9, tx = aim.x, ty = aim.y;
  if (keys.ArrowLeft || keys.ArrowRight || keys.ArrowUp || keys.ArrowDown) { idle = 0; moved = true; aim.x = clamp(aim.x + ((keys.ArrowRight ? 1 : 0) - (keys.ArrowLeft ? 1 : 0)) * 620 * dt, VIS.ox + 20, VIS.ox + VIS.w - 20); aim.y = clamp(aim.y + ((keys.ArrowDown ? 1 : 0) - (keys.ArrowUp ? 1 : 0)) * 620 * dt, 90, 900); }
  if (phase === 'wait') { tau = Math.min(3.35, tau + dt); tx = 690; ty = 300; K = 30; }
  else if (phase === 'fall') { tau += dt; tx = pathX(tau); ty = SY(tau); K = 30; if (tau >= 10.8) { aim.x = s.x; aim.y = s.y; idle = 0; go('fly'); } }
  else if (phase === 'fly') {
    if (auto) { tau += dt; tx = pathX(tau); ty = SY(tau); K = 4; aim.x = s.x; aim.y = s.y; }
    else { const r = (s.x - VIS.ox) / VIS.w; tau = clamp(tau + dt * (ss(.4, .84, r) * 1.2 - ss(.2, .04, r) * .7), 10.8, 26); }
    if (tau >= 25) go('hand');
  }
  else if (phase === 'hand') { tau += dt; const h = proj(LIVE.cam, 1, ...HAND); tx = h[0]; ty = h[1] + Math.sin(now * 3) * 4; K = 3.6; if (tau >= 28.4) { aim.x = s.x; aim.y = s.y; idle = 0; go('paint'); } }
  else if (phase === 'paint') {
    if (auto) { helix = Math.min(1, helix + dt / 5.5); const q = proj(LIVE.cam, 1, ...treeAt(vOfU(helix), TH0 + helix * TAU * TURNS)); tx = q[0]; ty = q[1]; }
    tau += (28.5 + 3 * lit - tau) * Math.min(1, dt * 1.6);
    // the viewer sets the pace: nothing happens until the light itself touches the top of the tree
    const top = proj(LIVE.cam, 1, ...TOP); if (Math.abs(s.x - top[0]) < 100 && s.y < top[1] + 75) { rise = 0; go('rise'); [...S.bulbs, ...S.balls].forEach(b => { if (b.on > 1e8) b.on = now + (b.y - TOP[1]) / TREE_H * 1.1; }); SCALE.forEach((m, i) => ding(m, .07, i * .05)); }
  }
  else if (phase === 'rise') { rise += dt; const h = proj(LIVE.cam, 1, ...TOP); tx = h[0]; ty = h[1]; K = 16; tau = Math.max(tau, lerp(tau, T_TOP, ss(0, .3, rise))); if (rise > .3) { tau = T_TOP; go('end'); [70, 77, 82, 86, 89, 94, 98].forEach((m, i) => ding(m, .13, i * .05, -.6 + .2 * i)); } }
  else if (phase === 'end') { tau = Math.min(48.8, tau + dt); par += ((moved ? ((aim.x - VIS.ox) / VIS.w - .5) * 46 : 0) * ss(38, 42, tau) - par) * Math.min(1, dt * 2); }

  const x0 = s.x, y0 = s.y, e = 1 - Math.exp(-dt * K); view = phase === 'paint' || phase === 'rise' || phase === 'end' ? view + (tau - view) * Math.min(1, dt * 1.6) : tau;
  LIVE.cam = liveCam(); place(LIVE.cam);
  s.x += (tx - s.x) * e; s.y += (ty - s.y) * e;
  if (phase !== 'end') { LIVE.spark = unproj(LIVE.cam, 1, s.x, s.y); if (phase !== 'wait') emit(s.x, s.y, Math.min(5, (Math.random() + Math.hypot(s.x - x0, s.y - y0) / 14 + (phase === 'fly' || phase === 'fall' ? .5 : 0)) | 0), 24, 1.3); }
  else { LIVE.spark = TOP; if (down) emit(s.x, s.y, 2, 24, 1.2); }
  if (phase === 'fly' || phase === 'hand') { light(S.win, 1, 215, LIVE.cam, x0, y0); light(S.backWin, .68, 150, LIVE.cam, x0, y0); }
  if (phase === 'paint') { light(S.bulbs, 1, 66, LIVE.cam, x0, y0); light(S.balls, 1, 74, LIVE.cam, x0, y0); lit = S.bulbs.filter(b => b.on < 1e8).length / S.bulbs.length; }
}
function tick(ts) {
  requestAnimationFrame(tick); const raw = (ts - last) / 1000; last = ts; if (document.hidden) return; const dt = clamp(raw, .001, .05);
  LIVE.sky = frames++ % 3 === 0; step(dt); frame(tau, now);
  slow = lerp(slow, raw, .04); if (frames > 90 && slow > .027 && res > .7) { res *= .78; LIVE.snow = Math.round(LIVE.snow * .7); frames = 0; slow = .016; resize(); }   // stay fluid on modest devices
}

/* ── input ── */
const at = e => { const r = $('c').getBoundingClientRect(); aim.x = VIS.ox + clamp((e.clientX - r.left) / r.width) * VIS.w; aim.y = clamp((e.clientY - r.top) / r.height * H - (e.pointerType === 'touch' && phase !== 'end' ? 46 : 0), 60, 940); idle = 0; moved = true; };
$('c').addEventListener('pointerdown', e => { down = true; const p = phase; at(e); if (p === 'wait') wake(); else { sound(); if (p === 'end' && tau > T_TOP + 1) { s.x = aim.x; s.y = aim.y; burst(aim.x, aim.y); } } });
addEventListener('pointermove', e => { if (phase && (down || e.pointerType === 'mouse')) at(e); });
$('c').addEventListener('touchmove', e => e.preventDefault(), { passive: false });   // a long upward stroke must never scroll or dismiss the page
for (const n of ['pointerup', 'pointercancel']) addEventListener(n, () => down = false);
addEventListener('keydown', e => { if (e.target.tagName === 'BUTTON' || !phase) return; if (e.key.startsWith('Arrow')) { keys[e.key] = 1; e.preventDefault(); } if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); if (phase === 'wait') wake(); else if (phase === 'end') burst(VIS.ox + VIS.w * (.15 + Math.random() * .7), 120 + Math.random() * 330); } });
addEventListener('keyup', e => delete keys[e.key]); addEventListener('blur', () => { keys = {}; down = false; }); addEventListener('resize', () => out && resize());
// phones only unlock sound when a touch ends, so every touch retries until the music really plays
for (const n of ['pointerup', 'touchend', 'click', 'keydown']) addEventListener(n, e => { if (phase && phase !== 'wait' && !(e.target.closest && e.target.closest('#mute'))) sound(); });
$('mute').onclick = () => { if (tune.paused) { muted = false; sound(); } else muted = !muted; tune.muted = muted; if (bus) bus.gain.setTargetAtTime(muted ? 0 : 1, ac.currentTime, .08); icon(); };
$('again').onclick = () => { reset(); $('c').focus(); };
document.addEventListener('visibilitychange', () => { if (document.hidden) { if (!tune.paused) { tune.pause(); tune.wasOn = true; } if (ac) ac.suspend(); } else if (tune.wasOn) { tune.wasOn = false; sound(); } });

load().then(() => { LIVE = { cam: filmCam(0), spark: [0, 0], sky: true, snow: calm ? 90 : touch ? 260 : 460, trail, over: beacon }; reset(); LIVE.cam = liveCam(); place(LIVE.cam); document.body.classList.add('ready'); requestAnimationFrame(t => { last = t; tick(t); }); window.cardState = () => ({ phase, tau, lit, res, ms: slow * 1000, s, ox: VIS.ox }); })
  .catch(e => { console.error(e); $('fail').hidden = false; });
}
