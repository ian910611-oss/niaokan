// node render.js <outDir> [t1,t2,…]   — stills, or every frame when no times are given
const { chromium } = require('playwright'), fs = require('fs'), http = require('http'), path = require('path');
const FPS = 30, DUR = 52, WORKERS = 4, dir = process.argv[2], stills = process.argv[3] && process.argv[3].split(',').map(Number);
(async () => {
  fs.mkdirSync(dir, { recursive: true });
  const srv = http.createServer((q, r) => { const f = path.join(__dirname, path.basename(path.dirname(q.url)) === 'fonts' ? 'fonts' : '', path.basename(q.url)); if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) return r.writeHead(404).end(); r.writeHead(200, { 'content-type': f.endsWith('html') ? 'text/html' : f.endsWith('js') ? 'text/javascript' : 'font/woff2' }); fs.createReadStream(f).pipe(r); }).listen(0, '127.0.0.1');
  await new Promise(r => srv.once('listening', r));
  const url = `http://127.0.0.1:${srv.address().port}/film-preview.html`;
  const jobs = stills ? stills.map(t => [t, `s_${t.toFixed(2)}.jpg`]) : [...Array(FPS * DUR).keys()].map(i => [i / FPS, `f_${String(i).padStart(5, '0')}.jpg`]);
  const todo = jobs.filter(j => stills || !fs.existsSync(path.join(dir, j[1]))); let k = 0;
  await Promise.all([...Array(Math.min(WORKERS, todo.length))].map(async () => {
    const b = await chromium.launch(), p = await b.newPage(); p.setDefaultTimeout(0); p.on('pageerror', e => { console.error(e.stack); process.exit(1); });
    await p.goto(url); const s = Date.now(); await p.evaluate(() => window.ready); console.log('built', Date.now() - s);
    while (k < todo.length) { const [t, n] = todo[k++], a = Date.now(); fs.writeFileSync(path.join(dir, n), Buffer.from(await p.evaluate(t => shot(t), t), 'base64')); if (stills || k % 100 === 0) console.log(n, Date.now() - a, 'ms'); }
    await b.close();
  })); srv.close();
})();
