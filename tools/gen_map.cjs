// 產生地貌浮雕底圖 img/map/relief.webp（地理資料 js/geo.js、js/region.js 有改動時重跑）
// 用法：node tools/gen_map.cjs
const { chromium } = require('playwright');
const fs = require('fs'), path = require('path');
const ROOT = path.join(__dirname, '..');
(async () => {
  const b = await chromium.launch(), p = await b.newPage();
  await p.route('http://gen.local/**', r => {
    const u = decodeURIComponent(new URL(r.request().url()).pathname), f = path.join(ROOT, u);
    if (u === '/gen.html') return r.fulfill({ body: '<!doctype html><meta charset=utf-8><body></body>', contentType: 'text/html' });
    if (!fs.existsSync(f)) return r.fulfill({ status: 404 });
    r.fulfill({ body: fs.readFileSync(f), contentType: f.endsWith('.js') ? 'text/javascript' : 'application/octet-stream' });
  });
  p.on('pageerror', e => console.error(e));
  await p.goto('http://gen.local/gen.html');
  const t0 = Date.now();
  const data = await p.evaluate(async () => {
    const M = await import('/js/terramap.js');
    const cv = M.renderRelief(1920, 1200, 1);
    return cv.toDataURL('image/webp', 0.86);
  });
  const out = path.join(ROOT, 'img/map/relief.webp');
  fs.writeFileSync(out, Buffer.from(data.split(',')[1], 'base64'));
  console.log('wrote', out, fs.statSync(out).size, 'bytes in', Date.now() - t0, 'ms');
  await b.close();
})();
