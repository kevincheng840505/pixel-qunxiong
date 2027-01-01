// 示範模式的截圖／影片輸出。用法（在 repo 根目錄）：
//   node tools/demo/capture.mjs stills <輸出資料夾> <組別> [格數…]     → 每格輸出 關/開 兩張與左右並排對照
//   node tools/demo/capture.mjs video  <輸出.mp4>   [g1=1,g2=0] [寬]   → 240 格 30 fps 影片（需要 ffmpeg）
//   node tools/demo/capture.mjs shot   <輸出.png>   <格> [g1=1,g2=0]
// 會自己開一個本機伺服器（port 8765）
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright');
import { spawn, execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const [mode, out, a3, ...rest] = process.argv.slice(2);
const srv = spawn('python3', ['-m', 'http.server', '8765', '--bind', '127.0.0.1'], { stdio: 'ignore' });
await new Promise(r => setTimeout(r, 800));
const parse = s => Object.fromEntries((s || '').split(',').filter(Boolean).map(kv => { const [k, v] = kv.split('='); return [k, v !== '0']; }));
// 影片預設 2 倍超取樣（畫 2 倍大再縮小），細葉、細桿在遠處比較不閃
const OUTW = mode === 'video' ? (+rest[0] || 720) : 1080, SS = mode === 'video' ? (+process.env.DEMO_SS || 2) : 1;
const W = +process.env.DEMO_W || OUTW * SS, H = Math.round(W * 16 / 9);
let browser, page;
try {
browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
page = await browser.newPage({ viewport: { width: W, height: H + 40 }, deviceScaleFactor: 1 });
page.on('console', m => { if ((m.type() === 'error' || m.type() === 'warning') && !/GPU stall/.test(m.text())) console.log('[page]', Date.now() % 100000, m.text()); });
page.on('pageerror', e => console.log('[pageerror]', e.message));
await page.goto(`http://127.0.0.1:8765/demo.html?cap=1&w=${W}${process.env.DEMO_Q ? '&' + process.env.DEMO_Q : ''}`);
await page.waitForFunction(() => window.__demo, null, { timeout: 60000 });
const T0 = Date.now(); await page.evaluate(() => window.__demo.ready); console.log('ready', Date.now() - T0, 'ms');
const save = async (file, S, f, cmp = '') => {
  const url = await page.evaluate(([S, f, cmp]) => { const D = window.__demo; D.set(S); D.setCmp(cmp); D.render(f); return D.shot('image/png'); }, [S, f, cmp]);
  fs.writeFileSync(file, Buffer.from(url.split(',')[1], 'base64'));
};
{
  if (mode === 'shot') { await save(out, parse(rest[0]), +a3); console.log(await page.evaluate(() => window.__demo.stats())); }
  else if (mode === 'stills') {
    const key = a3, frames = rest.length ? rest.map(Number) : [30, 120, 210], all = { g1: true, g2: true };
    // 「關」= 這一組和之後的組都關掉；「開」= 這一組打開、之後的組關掉 → 只看這一組的差別
    const keys = (await page.evaluate(() => window.__demo.GROUPS.map(g => g.key)));
    const i = keys.indexOf(key), off = {}, on = {};
    keys.forEach((k, j) => { off[k] = j < i; on[k] = j <= i; });
    fs.mkdirSync(out, { recursive: true });
    for (const f of frames) {
      const A = path.join(out, `${key}-f${String(f).padStart(3, '0')}-off.png`), B = A.replace('-off', '-on');
      await save(A, off, f); await save(B, on, f);
      console.log('saved', f);
    }
  } else if (mode === 'seq') {   // 連續幾格（閃爍檢查用）：seq <資料夾> <起始格> <格數> [開關]
    fs.mkdirSync(out, { recursive: true });
    for (let k = 0; k < +rest[0]; k++) await save(path.join(out, `f${String(+a3 + k).padStart(3, '0')}.png`), parse(rest[1]), +a3 + k);
  } else if (mode === 'video') {
    const S = parse(a3), dir = fs.mkdtempSync('/tmp/demo-v-');
    const n = await page.evaluate(() => window.__demo.FRAMES);
    for (let f = 0; f < n; f++) {
      const url = await page.evaluate(([S, f]) => { const D = window.__demo; D.set(S); D.render(f); return D.shot('image/jpeg', 0.92); }, [S, f]);
      fs.writeFileSync(path.join(dir, `f${String(f).padStart(4, '0')}.jpg`), Buffer.from(url.split(',')[1], 'base64'));
      if (f % 30 === 0) console.log('frame', f);
    }
    execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-framerate', '30', '-i', path.join(dir, 'f%04d.jpg'), '-vf', `scale=${OUTW}:-2:flags=lanczos`, '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '20', '-movflags', '+faststart', out]);
    console.log('video', out);
  }
}
} finally { if (browser) await browser.close().catch(() => {}); srv.kill(); }
