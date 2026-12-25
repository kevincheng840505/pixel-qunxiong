// 把 paint.js 的場景輸出成 img/story/<id>.webp，並更新 js/storyart.js。
// 用法：在專案根目錄開 `python3 -m http.server 8765`，再跑 `node tools/story-art/render.cjs [id ...]`
const { chromium } = require('playwright'); const fs = require('fs'); const path = require('path');
(async () => {
  const root = path.resolve(__dirname, '../..'); const b = await chromium.launch(); const p = await b.newPage();
  p.on('pageerror', e => { console.error('頁面錯誤', e.message); process.exitCode = 1; });
  await p.goto('http://localhost:8765/tools/story-art/paint.html'); await p.waitForFunction('window.ids');
  const ids = process.argv.slice(2).length ? process.argv.slice(2) : await p.evaluate('window.ids');
  for (const id of ids) { const u = await p.evaluate(i => window.render(i), id); fs.writeFileSync(`${root}/img/story/${id}.webp`, Buffer.from(u.split(',')[1], 'base64')); console.log('ok', id); }
  const all = fs.readdirSync(`${root}/img/story`).filter(f => f.endsWith('.webp')).map(f => f.slice(0, -5)).sort();
  const f = `${root}/js/storyart.js`; fs.writeFileSync(f, fs.readFileSync(f, 'utf8').replace(/new Set\(\[[^\]]*\]\)/, `new Set([${all.map(x => `'${x}'`).join(', ')}])`));
  await b.close();
})();
