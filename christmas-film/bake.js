// Bakes the painted layers from film.js into art/ so the interactive card loads instantly.
const { chromium } = require('playwright'), fs = require('fs'), path = require('path');
(async () => {
  const b = await chromium.launch(), p = await b.newPage(); p.setDefaultTimeout(0); const font = n => fs.readFileSync(path.join(__dirname, 'fonts', n)).toString('base64');
  await p.setContent(`<style>@font-face{font-family:FilmTitle;src:url(data:font/woff2;base64,${font('title.woff2')})}@font-face{font-family:FilmText;src:url(data:font/woff2;base64,${font('text.woff2')})}</style><canvas id=c></canvas>`);
  await p.addScriptTag({ path: path.join(__dirname, 'film.js') }); await p.evaluate(() => window.ready);
  const r = await p.evaluate(() => {
    const files = {}, meta = { layers: {} }, put = (n, c, q) => files[n + '.webp'] = c.toDataURL('image/webp', q).split(',')[1], N = 2048;
    for (const [n, k, q] of [['mount', 1, .82], ['hills', 1, .8], ['ridge', 1, .82], ['back', 1, .84], ['main', 1, .86], ['fore', .3, .8]]) {
      const L = S[n], w = L.base.width, h = L.base.height, T = N / k, m = meta.layers[n] = { p: L.p, x0: L.x0, y0: L.y0, h, tiles: [] };
      for (let x = 0, i = 0; x < w; x += T, i++) { const tw = Math.min(T, w - x), c = canvas(Math.ceil(tw * k), Math.ceil(h * k)); cctx(c).drawImage(L.base, x, 0, tw, h, 0, 0, c.width, c.height); put(n + i, c, q); m.tiles.push({ x, w: tw, src: n + i + '.webp' }); }
    }
    S.clouds.forEach((c, i) => put('cloud' + i, c, .75)); put('fog', S.fog, .7); put('moon', S.moon, .88);
    const R = v => Math.round(v * 100) / 100, wn = l => l.map(w => ({ x: R(w.x), y: R(w.y), w: R(w.w), h: R(w.h), k: R(w.k), seed: R(w.seed) })), sm = l => l.map(w => ({ x: R(w.x), y: R(w.y), k: R(w.k) }));
    Object.assign(meta, { win: wn(S.win), backWin: wn(S.backWin), farWin: wn(S.farWin), smoke: sm(S.smoke), backSmoke: sm(S.backSmoke) });
    return { files, meta, events: [...S.win, ...S.backWin].map(w => w.on).filter(t => t < 90).sort((a, b) => a - b) };
  });
  const d = path.join(__dirname, 'art'); fs.rmSync(d, { recursive: true, force: true }); fs.mkdirSync(d);
  for (const [n, v] of Object.entries(r.files)) fs.writeFileSync(path.join(d, n), Buffer.from(v, 'base64'));
  fs.writeFileSync(path.join(d, 'art.json'), JSON.stringify(r.meta)); fs.writeFileSync(path.join(__dirname, 'events.json'), JSON.stringify(r.events.map(x => +x.toFixed(2))));
  await b.close();
})();
