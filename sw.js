// 離線快取：程式與頁面「先連網、失敗才用快取」，確保一上線就拿到最新版；
// 圖片「先用快取、背景更新」，第二次開啟不必重新下載大地圖與畫像。
const CACHE = 'sgz-v18';
// 啟動所需的整個模組圖都要預先快取，第一次上線後就能離線開啟（新增 js 檔時記得加進來，tests/unit.mjs 會檢查）
const CORE = ['./', 'index.html', 'css/style.css', 'manifest.webmanifest', 'img/icon/icon-192.png',
  'js/achieve.js',
  'js/ai.js',
  'js/army.js',
  'js/art.js',
  'js/audio.js',
  'js/balance.js',
  'js/battle.js',
  'js/battleui.js',
  'js/rtbattle.js',
  'js/rtbattleui.js',
  'js/rtart.js',
  'js/rt3d.js',
  'js/challenge.js',
  'js/court.js',
  'js/data.js',
  'js/debate.js',
  'js/difficulty.js',
  'js/elite.js',
  'js/facility.js',
  'js/geo.js',
  'js/hero.js',
  'js/history.js',
  'js/items.js',
  'js/signature.js',
  'js/storyart.js',
  'js/gameart.js',
  'js/fog.js',
  'js/reform.js',
  'js/family.js',
  'js/codex.js',
  'js/bios.js',
  'js/security.js',
  'js/supply.js',
  'js/corps.js',
  'js/inkart.js',
  'js/inkmap.js',
  'js/intrigue.js',
  'js/main.js',
  'js/portrait.js',
  'js/portraitlist.js',
  'js/region.js',
  'js/report.js',
  'js/rules.js',
  'js/save.js',
  'js/scenario.js',
  'js/story.js',
  'js/tactics.js',
  'js/terrain.js',
  'js/tutorial.js',
  'js/terramap.js',
  'js/ui.js',
];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(CORE)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== location.origin) return;
  const put = res => { if (res && res.ok) { const copy = res.clone(); caches.open(CACHE).then(c => c.put(req, copy)); } return res; };
  if (/\.(webp|png|jpg|jpeg|gif)$/i.test(url.pathname)) {
    e.respondWith(caches.match(req).then(hit => {
      const net = fetch(req).then(put).catch(() => hit);
      return hit || net;
    }));
    return;
  }
  e.respondWith(fetch(req).then(put).catch(() => caches.match(req, { ignoreSearch: true }).then(hit => hit || caches.match('index.html'))));
});
