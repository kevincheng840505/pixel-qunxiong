// 即時會戰截圖（固定種子、固定時間點，改美術前後可以拍同一個畫面）。用法（在 repo 根目錄）：
//   node tools/rt3d/shot.mjs <輸出資料夾> [前綴]
// 產出：<前綴>battle-desktop.png（1280×720）、<前綴>battle-desktop-crop.png（交戰處近拍）、
//       <前綴>battle-mobile.png（390×844 直式）、<前綴>siege-desktop.png（攻城，1280×720）
// 需要 playwright（或 playwright-core，可用 PW=<路徑> 指定），會自己開本機伺服器（port 8766）。
// 劇本 190 年曹操；對手與出戰武將同遊戲內的「試玩即時會戰」，只是種子固定、畫面上的隨機（塵土、箭）也固定。
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const req = createRequire(import.meta.url);
const { chromium } = req(process.env.PW || 'playwright');
const [out = '/tmp/rt-shots', pre = ''] = process.argv.slice(2);
fs.mkdirSync(out, { recursive: true });
const PORT = 8766;
const srv = spawn('python3', ['-m', 'http.server', String(PORT), '--bind', '127.0.0.1'], { stdio: 'ignore' });
await new Promise(r => setTimeout(r, 800));

// 每一張：視窗大小、觸控（手機走 COARSE 分支：只載減面模型、手機鏡頭）、攻城與否、推進秒數、鏡頭
const SHOTS = [
  { name: 'battle-desktop', w: 1280, h: 720, siege: false, sec: 38 },
  { name: 'battle-desktop-crop', w: 1280, h: 880, siege: false, sec: 38, close: true },
  { name: 'battle-mobile', w: 390, h: 844, siege: false, sec: 38, mobile: true, close: true },
  { name: 'siege-desktop', w: 1280, h: 720, siege: true, sec: 30 },
];
// ONLY=battle-mobile,siege-desktop 只拍其中幾張
const ONLY = process.env.ONLY ? process.env.ONLY.split(',') : null;
let browser;
const stats = {};
try {
  browser = await chromium.launch({ executablePath: process.env.CHROME || undefined, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  for (const S of SHOTS) {
    if (ONLY && !ONLY.includes(S.name)) continue;
    const ctx = await browser.newContext({ viewport: { width: S.w, height: S.h }, deviceScaleFactor: S.mobile ? 2 : 1, hasTouch: !!S.mobile, isMobile: !!S.mobile });
    const page = await ctx.newPage();
    page.on('pageerror', e => console.log('[pageerror]', e.message));
    page.on('console', m => { if (m.type() === 'error' || m.type() === 'warning') console.log('[page]', m.text()); });
    // 畫面上的隨機（塵土、箭的落點）固定下來；不跳教學、不放劇情
    await page.addInitScript(() => {
      let s = 12345; Math.random = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
      localStorage.setItem('pxqx.opt', JSON.stringify({ story: 'off', fog: 'off' }));
      localStorage.setItem('pxqx.tut', 'dismissed'); localStorage.setItem('pxqx.scn', '190'); localStorage.setItem('pxqx.rtq', '0');
    });
    await page.goto(`http://127.0.0.1:${PORT}/index.html?debug`);
    await page.waitForFunction(() => window.__qx, null, { timeout: 60000 });
    await page.click('[data-act="new"]');
    await page.click('[data-f="cao"]');
    await page.waitForTimeout(600);
    const bytes = [];
    page.on('response', async r => { const u = r.url(); if (u.includes('/img/rt3d/')) { try { bytes.push([u.split('/').pop(), (await r.body()).length]); } catch (e) { /* 略 */ } } });
    // 和 ui.js 的 rtDemoRun 同一套挑人規則，只是種子固定
    await page.evaluate(siege => {
      const Q = window.__qx, S = Q.S, R = Q.R;
      const strongest = fid => S.generals.filter(g => g.faction === fid && g.status === 'active').sort((a, b) => (b.str + b.int / 3) - (a.str + a.int / 3)).slice(0, 5);
      const mine = strongest(S.player);
      const foe = Object.values(S.factions).filter(f => f.id !== S.player && R.citiesOf(S, f.id).length).sort((a, b) => strongest(b.id).reduce((x, g) => x + g.str, 0) - strongest(a.id).reduce((x, g) => x + g.str, 0))[0];
      const T = ['spear', 'spear', 'cav', 'cav', 'bow'];
      const plan = { field: true, terrain: 'P', faction: S.player, defFaction: foe.id, seed: 77, name: '平原',
        units: mine.map((g, i) => ({ genId: g.id, troops: 5000, type: T[i] })), defUnits: strongest(foe.id).map((g, i) => ({ genId: g.id, troops: 5000, type: T[i] })) };
      if (siege) {
        const c = R.citiesOf(S, foe.id).sort((a, b) => S.generals.filter(g => g.city === b.id && g.status === 'active').length - S.generals.filter(g => g.city === a.id && g.status === 'active').length || b.troops - a.troops)[0];
        Object.assign(plan, { field: false, to: c.id, name: c.name }); delete plan.defUnits; delete plan.terrain;
        plan.units.forEach((u, i) => { u.troops = 6000; if (i === 2) u.type = 'siege'; });
      }
      Q.runRealtime(plan, 'A', { demo: true });
    }, S.siege);
    await page.waitForFunction(() => window.__rt && window.__rt.V && window.__rt.V.three, null, { timeout: 120000 });
    await page.waitForTimeout(1500);
    // 推進模擬（不靠畫面更新），再把鏡頭直接放到目標位置
    const info = await page.evaluate(([sec, close]) => {
      const W = window.__rt, V = W.V;
      V.rb.auto.A = true;
      W.advance(sec);
      let cam = { ...V.camT };
      if (close) {
        // 近拍：鏡頭對準交戰最多的地方
        const eng = V.rb.units.filter(u => u.engaged.length && u.state !== 'dead');
        const L = eng.length ? eng : V.rb.units;
        const tx = L.reduce((a, u) => a + u.x, 0) / L.length, tz = L.reduce((a, u) => a + u.z, 0) / L.length;
        cam = { ...cam, tx, tz, dist: innerHeight > innerWidth ? 46 : 34, pitch: innerHeight > innerWidth ? 0.42 : 0.36 };
      }
      V.focus = null;   // 推進時的戰況事件會設鏡頭焦點，蓋掉這裡指定的鏡頭
      W.cam(cam);
      return { t: V.rb.t, units: V.rb.units.map(u => [u.name, u.side, u.type, Math.round(u.troops), u.state]) };
    }, [S.sec, !!S.close]);
    // swiftshader 一幀要好幾秒，page.screenshot 會等不到新畫面：先讓鏡頭就位，再停掉動畫迴圈，
    // 自己畫一幀、把畫布換成同一張圖（HUD 等網頁元素照常），最後才截整頁
    const fr0 = await page.evaluate(() => window.__rt.V.three.renderer.info.render.frame);
    await page.waitForFunction(f0 => window.__rt.V.three.renderer.info.render.frame >= f0 + 4, fr0, { timeout: 240000, polling: 500 });
    await page.evaluate(() => {
      const V = window.__rt.V, { renderer, scene, cam } = V.three;
      cancelAnimationFrame(V.raf); V.raf = 0;
      renderer.render(scene, cam);
      const cv = renderer.domElement, im = new Image();
      im.src = cv.toDataURL('image/png');
      im.style.cssText = `position:absolute;left:${cv.offsetLeft}px;top:${cv.offsetTop}px;width:${cv.clientWidth}px;height:${cv.clientHeight}px;pointer-events:none`;
      cv.parentNode.insertBefore(im, cv.nextSibling);
      return new Promise(r => { im.onload = r; });
    });
    await page.screenshot({ path: path.join(out, `${pre}${S.name}.png`), timeout: 120000 });
    stats[S.name] = { t: info.t, rt3dBytes: bytes.reduce((a, b) => a + b[1], 0), rt3dFiles: bytes.length };
    console.log('saved', S.name, JSON.stringify(stats[S.name]));
    await ctx.close();
  }
} finally {
  if (browser) await browser.close().catch(() => {});
  srv.kill();
}
const sf = path.join(out, `${pre}stats.json`);
fs.writeFileSync(sf, JSON.stringify({ ...(fs.existsSync(sf) ? JSON.parse(fs.readFileSync(sf, 'utf8')) : {}), ...stats }, null, 1));
