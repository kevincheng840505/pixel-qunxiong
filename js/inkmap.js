// 地圖繪製：地形底圖（terramap.js）之上的道路、據點、部隊、行軍路線、夜色與天候。邏輯座標 480×300，可平移縮放。
import { ALL_FACTIONS as FACTIONS, CITIES, EDGES } from './data.js';
import { MAP_W, MAP_H, hash, smooth, isSea, riverPaths, LAKES, COAST, elevation } from './geo.js';
import { facColor, facDark } from './art.js';
import { drawTerrain, drawZhouNames, ZHOU_LABEL } from './terramap.js';

export const MK = 4;                      // 底圖倍率：1920×1200
const W = MAP_W * MK, H = MAP_H * MK;
const ink = a => `rgba(30,24,18,${a})`;

// ---------- 視角 ----------
// view: { x, y, z }：螢幕像素 = (邏輯座標 - (x,y)) * z
export function clampView(v, cw, ch) {
  const zMin = Math.max(cw / MAP_W, ch / MAP_H);
  v.z = Math.max(zMin, Math.min(zMin * 6, v.z));
  v.x = Math.max(0, Math.min(MAP_W - cw / v.z, v.x));
  v.y = Math.max(0, Math.min(MAP_H - ch / v.z, v.y));
  return v;
}

// ---------- 主繪製 ----------
// opts: { selected, targets:[ids], routes:[[a,b]], armies:[{id,x,y,fid,name,troops,sel,path:[[x,y]...]}], pick:Set(ids) }
export function drawInkMap(ctx, s, view, opts = {}) {
  const cw = ctx.canvas.width, ch = ctx.canvas.height, dpr = opts.dpr || 1;
  const z = view.z * dpr, bl = opts.blend || 0;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.imageSmoothingEnabled = true;
  drawTerrain(ctx, s, view, z, bl);
  ctx.setTransform(z, 0, 0, z, -view.x * z, -view.y * z);
  ctx.lineCap = 'round';
  const px = 1 / z;                       // 一個螢幕像素的邏輯長度
  // 道路與水路：天下圖細虛線，州郡圖為有路肩的土路
  for (const [a, b, type] of EDGES) {
    const A = CITIES[a - 1], B = CITIES[b - 1];
    const hl = opts.routes && opts.routes.some(([p, q]) => (p === a && q === b) || (p === b && q === a));
    const mx = (A.x + B.x) / 2 + (hash(a, b, 1) - 0.5) * 4, my = (A.y + B.y) / 2 + (hash(a, b, 2) - 0.5) * 4;
    const path = () => { ctx.beginPath(); ctx.moveTo(A.x, A.y); if (type === 'water') ctx.lineTo(B.x, B.y); else ctx.quadraticCurveTo(mx, my, B.x, B.y); };
    if (hl) { path(); ctx.setLineDash([]); ctx.strokeStyle = 'rgba(179,38,30,.9)'; ctx.lineWidth = 3 * px; ctx.stroke(); continue; }
    if (type === 'water') {
      path(); ctx.setLineDash([2 * px, 5 * px]); ctx.strokeStyle = `rgba(225,242,250,${0.55 + bl * 0.3})`; ctx.lineWidth = (1.6 + bl * 1.4) * px; ctx.stroke();
      continue;
    }
    ctx.setLineDash(bl > 0.5 ? [] : [5 * px, 4 * px]);
    path(); ctx.strokeStyle = `rgba(40,26,14,${0.35 + bl * 0.25})`; ctx.lineWidth = (1.8 + bl * 3.6) * px; ctx.stroke();
    if (bl > 0.3) { path(); ctx.strokeStyle = `rgba(206,172,112,${bl})`; ctx.lineWidth = (2.2 * bl) * px; ctx.stroke(); }
  }
  ctx.setLineDash([]);
  drawZhouNames(ctx, z, bl, opts.zhou);
  const now = opts.t || 0;
  // 據點
  const sorted = [...s.cities].sort((a, b) => a.y - b.y);
  for (const c of sorted) {
    if (opts.pick && opts.pick.has(c.id)) {
      const pr = 18 * px * dpr; ctx.fillStyle = 'rgba(179,38,30,.18)'; ctx.beginPath(); ctx.arc(c.x, c.y, pr, 0, 7); ctx.fill();
      ctx.strokeStyle = 'rgba(179,38,30,.8)'; ctx.lineWidth = 1.5 * px; ctx.setLineDash([3 * px, 2 * px]); ctx.stroke(); ctx.setLineDash([]);
    }
    if (opts.hover === c.id) {
      const hr = 26 * px * dpr, rg = ctx.createRadialGradient(c.x, c.y, 1 * px, c.x, c.y, hr);
      rg.addColorStop(0, 'rgba(255,226,140,.55)'); rg.addColorStop(1, 'rgba(255,226,140,0)');
      ctx.fillStyle = rg; ctx.beginPath(); ctx.arc(c.x, c.y, hr, 0, 7); ctx.fill();
    }
    if (bl < 0.5 && c.kind !== 'city' && opts.selected !== c.id && !(opts.pick && opts.pick.has(c.id))) continue;
    const k = nodeScale(bl, view.z) * px * dpr;
    ctx.save(); ctx.translate(c.x, c.y); ctx.scale(k, k);
    drawNode(ctx, c, opts.selected === c.id, opts.targets && opts.targets.includes(c.id), now);
    ctx.restore();
  }
  if (opts.night) nightLights(ctx, s, opts, now);
  // 行軍路線：發光、流動
  for (const a of opts.armies || []) if (a.path && a.path.length >= 2) drawRoute(ctx, a, now, opts.night);
  // 戰火與部隊
  const ak = (2.8 + 1.4 * bl) * px * dpr; ABL = bl;
  for (const f of opts.fx || []) { ctx.save(); ctx.translate(f.x, f.y); ctx.scale(ak, ak); ctx.translate(-f.x, -f.y); drawFx(ctx, f, now); ctx.restore(); }
  for (const a of opts.armies || []) { ctx.save(); ctx.translate(a.x, a.y); ctx.scale(ak, ak); ctx.translate(-a.x, -a.y); drawArmy(ctx, a, now, opts.night); ctx.restore(); }
  // 雲霧與天候（螢幕上方飄過）
  WS = Math.min(1, 2.7 * dpr / z);
  drawMist(ctx, view, cw / z, ch / z, now, opts.night);
  drawWeather(ctx, view, cw / z, ch / z, now, s.season, opts.night);
}

const TERRAIN_COLOR = { plain: '#6f8f4e', hill: '#a88a4a', forest: '#3f6b45', marsh: '#5c7c80', mountain: '#6b5440', plank: '#8a2f22', water: '#2f5f8a' };
// 部隊路線：外層光暈＋流動虛線＋終點脈動
function drawRoute(c, a, now, night) {
  const col = a.mine ? [255, 138, 60] : a.threat ? [226, 52, 36] : hexRgb(facColor(a.fid));
  const al = a.sel || a.mine || a.threat ? 1 : 0.45;
  const line = () => { c.beginPath(); a.path.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y))); };
  c.lineJoin = 'round';
  // 選取時路線依地形上色（平原、山地、棧道、渡河……）
  if (a.terr) {
    c.lineCap = 'butt';
    for (const sg of a.terr) {
      if (sg.cross) continue;
      c.beginPath(); c.moveTo(sg.x1, sg.y1); c.lineTo(sg.x2, sg.y2);
      c.strokeStyle = 'rgba(250,244,228,.85)'; c.lineWidth = 2.6; c.stroke();
      c.strokeStyle = TERRAIN_COLOR[sg.t] || '#6f8f4e'; c.lineWidth = 1.8; c.stroke();
    }
    for (const sg of a.terr) if (sg.cross) {
      c.fillStyle = sg.cross.ford ? 'rgba(60,110,160,.95)' : 'rgba(30,60,110,.95)';
      c.strokeStyle = '#f6eed8'; c.lineWidth = 0.35;
      c.beginPath(); c.arc(sg.x1, sg.y1, sg.cross.ford ? 1.1 : 1.5, 0, 7); c.fill(); c.stroke();
    }
    c.lineCap = 'round';
  }
  line(); c.strokeStyle = `rgba(${col},${(night ? 0.32 : 0.2) * al})`; c.lineWidth = a.sel ? 3.2 : 2.2; c.stroke();
  line(); c.strokeStyle = `rgba(${col},${0.85 * al})`; c.lineWidth = a.sel ? 0.9 : 0.6; c.stroke();
  line(); c.setLineDash([1.4, 2.6]); c.lineDashOffset = -now * 0.006;
  c.strokeStyle = `rgba(255,${night ? 240 : 236},${night ? 200 : 190},${0.95 * al})`; c.lineWidth = a.sel ? 0.7 : 0.45; c.stroke();
  c.setLineDash([]); c.lineDashOffset = 0;
  const [ex, ey] = a.path[a.path.length - 1];
  const ph = (now / 1100 + a.id * 0.37) % 1;
  c.strokeStyle = `rgba(${col},${(1 - ph) * al})`; c.lineWidth = 0.5;
  c.beginPath(); c.arc(ex, ey, 2 + ph * 6, 0, 7); c.stroke();
  c.strokeStyle = `rgba(${col},${0.95 * al})`; c.lineWidth = 0.6;
  c.beginPath(); c.moveTo(ex - 1.6, ey - 1.6); c.lineTo(ex + 1.6, ey + 1.6); c.moveTo(ex + 1.6, ey - 1.6); c.lineTo(ex - 1.6, ey + 1.6); c.stroke();
}
const hexRgb = h => (h.match(/\w\w/g) || ['88', '88', '88']).slice(0, 3).map(x => parseInt(x, 16)).join(',');

// 夜色：暗藍罩染，城郭燈火與營火
function nightLights(c, s, opts, now) {
  c.save();
  c.setTransform(1, 0, 0, 1, 0, 0);
  c.globalCompositeOperation = 'multiply';
  c.fillStyle = 'rgb(70,84,130)'; c.fillRect(0, 0, c.canvas.width, c.canvas.height);
  c.globalCompositeOperation = 'source-over';
  c.fillStyle = 'rgba(8,12,32,.25)'; c.fillRect(0, 0, c.canvas.width, c.canvas.height);
  c.restore();
  c.save();
  c.globalCompositeOperation = 'lighter';
  for (const n of s.cities) {
    const r = n.kind === 'city' ? (n.size === '大' ? 12 : n.size === '小' ? 7 : 9) : 5;
    const fl = 0.85 + Math.sin(now / 180 + n.id * 1.7) * 0.08 + Math.sin(now / 67 + n.id) * 0.05;
    const rg = c.createRadialGradient(n.x, n.y, 0, n.x, n.y, r);
    rg.addColorStop(0, `rgba(255,190,90,${0.55 * fl})`); rg.addColorStop(0.4, `rgba(220,120,40,${0.22 * fl})`); rg.addColorStop(1, 'rgba(200,90,20,0)');
    c.fillStyle = rg; c.beginPath(); c.arc(n.x, n.y, r, 0, 7); c.fill();
  }
  for (const a of opts.armies || []) {
    const fl = 0.8 + Math.sin(now / 90 + a.id * 2.3) * 0.2;
    const rg = c.createRadialGradient(a.x, a.y + 1, 0, a.x, a.y + 1, 6);
    rg.addColorStop(0, `rgba(255,150,60,${0.6 * fl})`); rg.addColorStop(1, 'rgba(255,100,30,0)');
    c.fillStyle = rg; c.beginPath(); c.arc(a.x, a.y + 1, 6, 0, 7); c.fill();
  }
  c.restore();
  // 窗燈
  for (const n of s.cities) {
    if (n.kind !== 'city') continue;
    const w = n.size === '大' ? 8 : n.size === '小' ? 5.5 : 6.5;
    for (let i = 0; i < 3; i++) {
      const on = Math.sin(now / 900 + n.id * 3 + i * 2.1) > -0.6;
      if (!on) continue;
      c.fillStyle = 'rgba(255,214,120,.95)';
      c.fillRect(n.x - w / 2 + 1 + i * (w - 2.4) / 2, n.y - 0.9, 0.55, 0.55);
    }
  }
}

// 戰火：擴散的赤色圓環與交叉雙刀，停留到月底
function drawFx(c, f, now) {
  const age = (now - f.t0) / 1000;
  if (age < 0) return;
  if (age < 1.6) {
    for (let k = 0; k < 2; k++) {
      const p = Math.min(1, (age - k * 0.3) / 1.2);
      if (p <= 0) continue;
      c.strokeStyle = `rgba(${f.kind === 'capture' ? '201,162,74' : '220,50,30'},${(1 - p) * 0.9})`; c.lineWidth = 0.8 * (1 - p) + 0.2;
      c.beginPath(); c.arc(f.x, f.y, 2 + p * 12, 0, 7); c.stroke();
    }
  }
  const al = Math.min(1, age * 3) * (f.fade ? Math.max(0, 1 - (now - f.fade) / 600) : 1);
  if (al <= 0) return;
  const x = f.x + 4.5, y = f.y - 7;
  c.fillStyle = `rgba(150,24,16,${0.9 * al})`; c.beginPath(); c.arc(x, y, 2.4, 0, 7); c.fill();
  c.strokeStyle = `rgba(255,236,200,${al})`; c.lineWidth = 0.45;
  c.beginPath(); c.moveTo(x - 1.3, y - 1.3); c.lineTo(x + 1.3, y + 1.3); c.moveTo(x + 1.3, y - 1.3); c.lineTo(x - 1.3, y + 1.3); c.stroke();
  c.lineWidth = 0.35; c.beginPath(); c.moveTo(x - 1.5, y + 0.6); c.lineTo(x - 0.6, y + 1.5); c.moveTo(x + 1.5, y + 0.6); c.lineTo(x + 0.6, y + 1.5); c.stroke();
}

// 緩緩飄過的雲霧
function drawMist(c, v, vw, vh, now, night) {
  for (let i = 0; i < 6; i++) {
    const sp = 0.0016 + hash(i, 3, 41) * 0.0014;
    const x = ((hash(i, 1, 41) * (MAP_W + 160) + now * sp) % (MAP_W + 160)) - 80;
    const y = 20 + hash(i, 2, 41) * (MAP_H - 40);
    const r = 34 + hash(i, 4, 41) * 30;
    if (x + r < v.x || x - r > v.x + vw || y + r < v.y || y - r > v.y + vh) continue;
    c.save(); c.translate(x, y); c.scale(1.8, 0.55);
    const rg = c.createRadialGradient(0, 0, 0, 0, 0, r);
    const col = night ? '170,180,210' : '255,252,240';
    rg.addColorStop(0, `rgba(${col},${night ? 0.1 : 0.22})`); rg.addColorStop(1, `rgba(${col},0)`);
    c.fillStyle = rg; c.beginPath(); c.arc(0, 0, r, 0, 7); c.fill();
    c.restore();
  }
}

// 天候粒子：春落花、秋落葉、冬飛雪、夏夜螢火
function drawWeather(c, v, vw, vh, now, season, night) {
  if (season === 1 && !night) return;
  const n = season === 3 ? 90 : season === 1 ? 26 : 34;
  for (let i = 0; i < n; i++) {
    const fx = hash(i, 5, 77), fy = hash(i, 6, 77), sp = 0.6 + hash(i, 7, 77) * 0.8;
    if (season === 1) {
      const x = v.x + fx * vw + Math.sin(now / 1300 + i) * 3, y = v.y + fy * vh + Math.cos(now / 1700 + i * 2) * 2;
      const a = Math.max(0, Math.sin(now / 500 + i * 1.3));
      c.fillStyle = `rgba(220,255,140,${a * 0.9})`; c.beginPath(); c.arc(x, y, 0.45 * WS, 0, 7); c.fill();
      continue;
    }
    const fall = (fy * vh + now * 0.006 * sp * (season === 3 ? 1 : 0.7)) % vh;
    const x = v.x + ((fx * vw + Math.sin(now / 900 * sp + i) * 4 + now * 0.002 * sp) % vw + vw) % vw, y = v.y + fall;
    if (season === 3) { c.fillStyle = `rgba(255,255,255,${0.55 + sp * 0.3})`; c.beginPath(); c.arc(x, y, (0.35 + sp * 0.25) * WS, 0, 7); c.fill(); }
    else {
      c.save(); c.translate(x, y); c.scale(WS, WS); c.rotate(now / 600 * sp + i);
      c.fillStyle = season === 0 ? 'rgba(240,170,190,.85)' : 'rgba(190,96,40,.8)';
      c.beginPath(); c.ellipse(0, 0, 0.9, 0.45, 0, 0, 7); c.fill(); c.restore();
    }
  }
}

let NOW = 0, WS = 1, ABL = 0;
// 據點圖示的螢幕倍率：州郡圖放大，但不超過據點間距（手機上城池才不會擠成一團）
export const nodeScale = (bl, z) => Math.min(0.62 + 1.1 * bl, Math.max(0.62, 0.17 * z));
// 寫實 2D 圖示（Gemini 繪製、去背）：載入前先用程式畫的舊圖示
const SPR = {}, SPR_LIST = ['city-L1', 'city-L2', 'city-M1', 'city-M2', 'city-S1', 'city-S2', 'pass1', 'pass2', 'port1', 'port2', 'army1', 'fleet1'];
for (const n of SPR_LIST) {
  if (typeof Image === 'undefined') break;
  const im = new Image();
  im.onload = () => { SPR[n] = im; };
  im.src = new URL(`../img/sprites/${n}.webp`, import.meta.url).href;
}
const pickSpr = (base, n, id) => SPR[`${base}${1 + (id % n)}`] || SPR[`${base}1`];
// 以寬度 w（節點座標）畫圖示，底部中心在 (0, by)
function sprite(c, im, w, by, flip = false) {
  const h = w * im.height / im.width;
  c.save(); c.shadowColor = 'rgba(0,0,0,.5)'; c.shadowBlur = 8; c.shadowOffsetY = 3;
  if (flip) c.scale(-1, 1);
  c.drawImage(im, -w / 2, by - h, w, h); c.restore();
  return h;
}
// 據點圖示：以螢幕像素為單位、原點在據點中心（呼叫端已 translate/scale）
function drawNode(c, n, selected, targeted, now = 0) {
  NOW = now;
  if (selected || targeted) {
    const ph = (now / 900) % 1;
    c.strokeStyle = selected ? 'rgba(255,222,140,.95)' : 'rgba(226,60,40,.95)'; c.lineWidth = 2.4;
    c.beginPath(); c.ellipse(0, 2, 24, 16, 0, 0, 7); c.stroke();
    c.strokeStyle = selected ? `rgba(255,222,140,${0.7 * (1 - ph)})` : `rgba(226,60,40,${0.7 * (1 - ph)})`; c.lineWidth = 1.5;
    c.beginPath(); c.ellipse(0, 2, 24 + ph * 10, 16 + ph * 7, 0, 0, 7); c.stroke();
  }
  if (n.kind === 'pass') return drawPass(c, n);
  if (n.kind === 'port') return drawPort(c, n);
  drawTown(c, n);
}

function flag(c, x, y, owner, s = 1) {
  c.save(); c.translate(x, y); c.scale(s, s);
  c.fillStyle = '#2a1d12'; c.fillRect(-1, -26, 2, 26);
  const w = Math.sin(NOW / 260 + x) * 1.2;
  c.beginPath(); c.moveTo(1, -26); c.quadraticCurveTo(8, -26 + w, 15, -24 + w); c.lineTo(12, -19 + w); c.lineTo(15, -14 + w); c.quadraticCurveTo(8, -14 - w, 1, -14); c.closePath();
  c.fillStyle = owner ? facColor(owner) : '#9a9080'; c.fill();
  c.strokeStyle = owner ? facDark(owner) : '#5a5246'; c.lineWidth = 1; c.stroke();
  c.restore();
}

function drawTown(c, city) {
  const { size, owner, id } = city;
  const sp = pickSpr(size === '大' ? 'city-L' : size === '中' ? 'city-M' : 'city-S', 2, id);
  if (sp) {
    const w = size === '大' ? 62 : size === '中' ? 52 : 42, h = sprite(c, sp, w, w * 0.34);
    flag(c, w * 0.36, w * 0.34 - h * 0.78, owner, 0.95);
    return;
  }
  const w = size === '大' ? 30 : size === '中' ? 24 : 19, h = w * 0.62;
  c.save();
  c.shadowColor = 'rgba(0,0,0,.45)'; c.shadowBlur = 6; c.shadowOffsetY = 3;
  c.fillStyle = '#8c7b62'; c.fillRect(-w / 2, -h / 2, w, h);
  c.restore();
  c.fillStyle = '#b9a684'; c.fillRect(-w / 2, -h / 2, w, 3);
  c.fillStyle = '#6a5a44'; c.fillRect(-w / 2, h / 2 - 3, w, 3);
  c.fillStyle = '#d2c19e'; for (let i = -w / 2; i < w / 2; i += 4) c.fillRect(i, -h / 2 - 2, 2, 2);
  for (const [ax, ay] of [[-w / 2, -h / 2], [w / 2, -h / 2], [-w / 2, h / 2], [w / 2, h / 2]]) { c.fillStyle = '#5a4a36'; c.fillRect(ax - 2.5, ay - 3.5, 5, 5); c.fillStyle = '#7a2a1c'; c.fillRect(ax - 3, ay - 5, 6, 2); }
  c.fillStyle = '#3c3a3e';
  for (let k = 0; k < (size === '大' ? 7 : 4); k++) { const hx = (hash(k, id, 3) - 0.5) * (w - 9), hy = (hash(k, id, 4) - 0.5) * (h - 7); c.fillRect(hx - 3, hy - 1.5, 6, 3); }
  c.fillStyle = '#2e2a2a'; c.beginPath(); c.moveTo(-6, -1); c.lineTo(0, -6); c.lineTo(6, -1); c.closePath(); c.fill();
  c.fillStyle = '#8a3a22'; c.fillRect(-4, -1, 8, 4);
  flag(c, w / 2 - 2, -h / 2 - 2, owner, 0.8);
}

function drawPass(c, n) {
  const sp = pickSpr('pass', 2, n.id);
  if (sp) { const h = sprite(c, sp, 40, 16); flag(c, 14, 16 - h * 0.8, n.owner, 0.8); return; }
  c.save(); c.shadowColor = 'rgba(0,0,0,.45)'; c.shadowBlur = 6; c.shadowOffsetY = 3;
  c.fillStyle = '#5d4c3c'; c.beginPath(); c.moveTo(-22, 5); c.lineTo(-15, -12); c.lineTo(-9, 5); c.fill();
  c.beginPath(); c.moveTo(9, 5); c.lineTo(16, -14); c.lineTo(22, 5); c.fill();
  c.fillStyle = '#7d6c56'; c.fillRect(-14, -6, 28, 10); c.restore();
  c.fillStyle = '#94806a'; c.beginPath(); c.moveTo(-22, 5); c.lineTo(-15, -12); c.lineTo(-16, 5); c.fill();
  c.fillStyle = '#c0ad88'; c.fillRect(-14, -6, 28, 2);
  c.fillStyle = '#2a2018'; c.fillRect(-3, -1, 6, 5);
  c.fillStyle = '#5a4634'; c.fillRect(-8, -14, 16, 8);
  c.fillStyle = '#2e2a2a'; c.beginPath(); c.moveTo(-11, -13); c.lineTo(0, -19); c.lineTo(11, -13); c.closePath(); c.fill();
  flag(c, 12, -6, n.owner, 0.7);
}

function drawPort(c, n) {
  const sp = pickSpr('port', 2, n.id);
  if (sp) { const h = sprite(c, sp, 40, 15); flag(c, 14, 15 - h * 0.8, n.owner, 0.75); return; }
  c.save(); c.shadowColor = 'rgba(0,0,0,.45)'; c.shadowBlur = 5; c.shadowOffsetY = 2;
  c.fillStyle = '#6a5038'; c.fillRect(-12, -2, 24, 5); c.restore();
  c.fillStyle = '#3a2a1c'; for (let i = -10; i <= 10; i += 5) c.fillRect(i, 3, 1.5, 4);
  c.fillStyle = '#4a3624'; c.beginPath(); c.moveTo(-10, -4); c.quadraticCurveTo(0, 2, 10, -4); c.lineTo(8, -1); c.lineTo(-8, -1); c.closePath(); c.fill();
  c.fillStyle = '#e8dcc0'; c.beginPath(); c.moveTo(0, -16); c.lineTo(0, -4); c.lineTo(7, -6); c.closePath(); c.fill();
  c.strokeStyle = '#2a1d12'; c.lineWidth = 1; c.beginPath(); c.moveTo(0, -17); c.lineTo(0, -3); c.stroke();
  flag(c, 12, -1, n.owner, 0.6);
}

function drawArmy(c, a, now = 0, night = false) {
  const { x, y } = a;
  if (a.threat) { const ph = (now / 700) % 1; c.strokeStyle = `rgba(226,52,36,${0.9 * (1 - ph)})`; c.lineWidth = 0.6; c.beginPath(); c.arc(x, y - 1, 4 + ph * 4, 0, 7); c.stroke(); }
  if (a.hover && !a.sel) { c.strokeStyle = 'rgba(255,226,140,.9)'; c.lineWidth = 0.6; c.beginPath(); c.arc(x, y - 1, 5, 0, 7); c.stroke(); }
  const col = facColor(a.fid), dk = facDark(a.fid);
  if (a.sel) { c.strokeStyle = 'rgba(242,218,142,.95)'; c.lineWidth = 0.8; c.beginPath(); c.arc(x, y - 1, 5, 0, 7); c.stroke(); }
  const sp = SPR[a.water ? 'fleet1' : 'army1'];
  if (sp) return drawArmySprite(c, a, sp, now, col, dk);
  c.fillStyle = 'rgba(20,14,8,.35)'; c.beginPath(); c.ellipse(x + 0.4, y + 2.6, 3.2, 0.9, 0, 0, 7); c.fill();
  // 旗桿與大旗
  c.strokeStyle = ink(0.95); c.lineWidth = 0.35;
  c.beginPath(); c.moveTo(x - 2.2, y + 2.6); c.lineTo(x - 2.2, y - 5.5); c.stroke();
  c.fillStyle = col;
  const wv = a.moving ? Math.sin(now / 160 + a.id) * 0.4 : Math.sin(now / 400 + a.id) * 0.15;
  c.beginPath(); c.moveTo(x - 2.2, y - 5.5); c.lineTo(x + 3.6, y - 5.5 + wv); c.lineTo(x + 3.0, y - 2.6 + wv); c.lineTo(x + 3.6, y + 0.4 + wv); c.lineTo(x - 2.2, y + 0.4); c.closePath(); c.fill();
  c.strokeStyle = dk; c.lineWidth = 0.3; c.stroke();
  c.fillStyle = a.fid === 'gong' ? '#2b2118' : '#fbf3df'; c.font = '900 3.6px "Noto Serif TC", serif'; c.textAlign = 'center'; c.textBaseline = 'middle';
  c.fillText((a.name || '')[0] || '軍', x + 0.6, y - 2.5);
  // 兵力條
  const p = Math.max(0.05, Math.min(1, a.troops / 20000));
  c.fillStyle = 'rgba(20,14,8,.8)'; c.fillRect(x - 3, y + 1.2, 6.4, 1.1);
  c.fillStyle = '#c9a24a'; c.fillRect(x - 2.8, y + 1.4, 6 * p, 0.7);
  if (a.water) { c.strokeStyle = 'rgba(30,70,110,.9)'; c.lineWidth = 0.35; c.beginPath(); c.moveTo(x - 3.5, y + 3); c.quadraticCurveTo(x, y + 4.2, x + 3.5, y + 3); c.stroke(); }
}
// 寫實部隊：士卒（或艦隊）圖＋勢力大旗（主將姓氏）＋兵力條；朝行軍方向
function drawArmySprite(c, a, sp, now, col, dk) {
  const { x, y } = a;
  const s = 0.65 + 0.35 * ABL;     // 天下圖上縮小，避免蓋住城池
  c.save(); c.translate(x, y); c.scale(s, s); c.translate(-x, -y);
  const nx = a.path && a.path.length >= 2 ? a.path[1][0] - a.path[0][0] : 0;
  const faceRight = a.water ? nx >= 0 : nx > 0;   // 部隊圖朝左，艦隊圖朝右
  const flip = a.water ? !faceRight : faceRight;
  const bob = a.moving ? Math.abs(Math.sin(now / 180 + a.id)) * 0.25 : 0;
  c.save(); c.translate(x, y + 2.4 - bob);
  sprite(c, sp, 20, 0, flip);
  c.restore();
  // 大旗插在部隊中央後方
  const fx = x + (faceRight ? -2.2 : 2.2), top = y - 16;
  c.strokeStyle = '#2a1d12'; c.lineWidth = 0.35;
  c.beginPath(); c.moveTo(fx, y - 2); c.lineTo(fx, top); c.stroke();
  const d = faceRight ? -1 : 1;   // 旗面飄向行軍反方向
  const wv = a.moving ? Math.sin(now / 160 + a.id) * 0.4 : Math.sin(now / 400 + a.id) * 0.15;
  c.fillStyle = col;
  c.beginPath(); c.moveTo(fx, top); c.lineTo(fx + d * 5.2, top + wv); c.lineTo(fx + d * 4.5, top + 2.4 + wv); c.lineTo(fx + d * 5.2, top + 4.8 + wv); c.lineTo(fx, top + 4.8); c.closePath(); c.fill();
  c.strokeStyle = dk; c.lineWidth = 0.3; c.stroke();
  c.fillStyle = a.fid === 'gong' ? '#2b2118' : '#fbf3df'; c.font = '900 3.4px "Noto Serif TC", serif'; c.textAlign = 'center'; c.textBaseline = 'middle';
  c.fillText((a.name || '')[0] || '軍', fx + d * 2.5, top + 2.5 + wv * 0.5);
  const p = Math.max(0.05, Math.min(1, a.troops / 20000));
  c.fillStyle = 'rgba(20,14,8,.8)'; c.fillRect(x - 4, y + 3.3, 8, 1.2);
  c.fillStyle = '#e0b84e'; c.fillRect(x - 3.8, y + 3.5, 7.6 * p, 0.8);
  c.restore();
}
// ---------- 標題畫：遠山、雲霧、朱日、雁行 ----------
let titleBase = null;
export function drawInkTitle(ctx, t = 0) {
  const W2 = ctx.canvas.width, H2 = ctx.canvas.height;
  if (!titleBase) {
    const cv = document.createElement('canvas'); cv.width = W2; cv.height = H2;
    const c = cv.getContext('2d');
    const pg = c.createLinearGradient(0, 0, 0, H2);
    pg.addColorStop(0, '#0a0f16'); pg.addColorStop(0.6, '#142233'); pg.addColorStop(1, '#1d3045');
    c.fillStyle = pg; c.fillRect(0, 0, W2, H2);
    for (let i = 0; i < 1500; i++) {
      const x = hash(i, 1, 7) * W2, y = hash(i, 2, 7) * H2, l = 3 + hash(i, 3, 7) * 9, a = hash(i, 4, 7) * Math.PI;
      c.strokeStyle = 'rgba(140,180,230,.035)'; c.lineWidth = 0.7;
      c.beginPath(); c.moveTo(x, y); c.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l); c.stroke();
    }
    // 冷月
    const mg0 = c.createRadialGradient(W2 * 0.74, H2 * 0.3, 0, W2 * 0.74, H2 * 0.3, H2 * 0.4);
    mg0.addColorStop(0, 'rgba(150,190,240,.28)'); mg0.addColorStop(1, 'rgba(150,190,240,0)');
    c.fillStyle = mg0; c.fillRect(0, 0, W2, H2);
    c.fillStyle = 'rgba(214,228,245,.92)'; c.beginPath(); c.arc(W2 * 0.74, H2 * 0.3, H2 * 0.1, 0, 7); c.fill();
    // 三層山
    const layers = [[0.55, 0.18, 'rgba(70,96,128,.55)', 11], [0.68, 0.24, 'rgba(34,50,70,.85)', 23], [0.84, 0.3, 'rgba(8,12,18,.96)', 37]];
    for (const [base, amp, col, seed] of layers) {
      c.fillStyle = col;
      c.beginPath(); c.moveTo(0, H2);
      for (let x = 0; x <= W2; x += 4) {
        const n = smooth(x, seed * 10, 120, seed) * 0.6 + smooth(x, seed * 10, 40, seed + 1) * 0.3 + smooth(x, seed, 12, seed + 2) * 0.1;
        c.lineTo(x, H2 * (base - amp * (n - 0.3) * 1.6));
      }
      c.lineTo(W2, H2); c.closePath(); c.fill();
      // 山腳霧
      const mg = c.createLinearGradient(0, H2 * (base + 0.02), 0, H2 * (base + 0.14));
      mg.addColorStop(0, 'rgba(40,62,88,0)'); mg.addColorStop(1, 'rgba(40,62,88,.55)');
      c.fillStyle = mg; c.fillRect(0, H2 * (base + 0.02), W2, H2 * 0.12);
    }
    // 近景松
    for (const [x0, s] of [[0.1, 1], [0.16, 0.7], [0.9, 0.85]]) {
      const x = W2 * x0, y = H2 * 0.95, h = H2 * 0.35 * s;
      c.strokeStyle = 'rgba(4,6,10,.98)'; c.lineWidth = 3 * s;
      c.beginPath(); c.moveTo(x, y); c.quadraticCurveTo(x + 10 * s, y - h * 0.5, x - 4 * s, y - h); c.stroke();
      for (let i = 0; i < 4; i++) {
        const yy = y - h * (0.45 + i * 0.16), ww = (40 - i * 7) * s;
        c.fillStyle = 'rgba(4,8,12,.92)';
        c.beginPath(); c.ellipse(x + (i % 2 ? 8 : -6) * s, yy, ww, 6 * s, (i % 2 ? 0.08 : -0.08), 0, 7); c.fill();
      }
    }
    titleBase = cv;
  }
  ctx.drawImage(titleBase, 0, 0);
  // 流雲
  for (let i = 0; i < 3; i++) {
    const x = ((t / (60 + i * 25) + i * 330) % (W2 + 400)) - 200, y = H2 * (0.45 + i * 0.12);
    const g = ctx.createRadialGradient(x, y, 0, x, y, 160);
    g.addColorStop(0, 'rgba(120,150,190,.22)'); g.addColorStop(1, 'rgba(120,150,190,0)');
    ctx.save(); ctx.translate(x, y); ctx.scale(1, 0.22); ctx.translate(-x, -y);
    ctx.fillStyle = g; ctx.fillRect(x - 160, y - 160, 320, 320); ctx.restore();
  }
  // 雁行
  ctx.strokeStyle = 'rgba(190,210,235,.6)'; ctx.lineWidth = 1.6;
  const bx = W2 * 0.3 + ((t / 40) % (W2 * 0.8)) * 0.3, by = H2 * 0.22;
  for (let i = 0; i < 5; i++) {
    const x = bx + i * 18, y = by + Math.abs(i - 2) * 8, f = Math.sin(t / 180 + i) * 3;
    ctx.beginPath(); ctx.moveTo(x - 6, y - 2 + f); ctx.quadraticCurveTo(x - 2, y - 3, x, y); ctx.quadraticCurveTo(x + 2, y - 3, x + 6, y - 2 + f); ctx.stroke();
  }
}

// ---------- 3D 模式的疊層：州名、路線、戰火、天候畫在透明畫布上，位置由 3D 鏡頭投影 ----------
// M：map3d 模組（project、pitchSin）
export function drawOverlay(ctx, s, view, opts, M) {
  const cw = ctx.canvas.width, ch = ctx.canvas.height, dpr = opts.dpr || 1, z = view.z * dpr, bl = opts.blend || 0, now = opts.t || 0;
  ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, cw, ch);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.lineCap = ctx.lineJoin = 'round';
  const ps = M.pitchSin(), W = cw / dpr, H = ch / dpr;
  const P = (x, y, up = 0.15) => M.project(x, y, up);
  // 沿地表取樣的折線
  const trace = pts => {
    ctx.beginPath(); let first = true;
    for (let i = 0; i < pts.length - 1; i++) {
      const [ax, ay] = pts[i], [bx, by] = pts[i + 1], n = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay) / 2));
      for (let k = first ? 0 : 1; k <= n; k++) { const [sx, sy] = P(ax + (bx - ax) * k / n, ay + (by - ay) * k / n); if (first) { ctx.moveTo(sx, sy); first = false; } else ctx.lineTo(sx, sy); }
    }
  };
  if (bl < 1) {
    ctx.save(); ctx.globalAlpha = 1 - bl; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    for (const [name, [x, y]] of Object.entries(ZHOU_LABEL)) {
      const [sx, sy] = P(x, y, 0); if (sx < -80 || sy < -40 || sx > W + 80 || sy > H + 40) continue;
      const on = name === opts.zhou, fs = on ? 30 : 26;
      ctx.font = `900 ${fs}px "Noto Serif TC", "Songti TC", serif`;
      const t = name.split('').join(' ');
      ctx.lineWidth = fs * 0.2; ctx.strokeStyle = 'rgba(20,14,8,.6)'; ctx.strokeText(t, sx, sy);
      ctx.fillStyle = on ? '#ffe2a0' : 'rgba(250,238,210,.92)'; ctx.fillText(t, sx, sy);
    }
    ctx.restore();
  }
  if (opts.night) for (const n of s.cities) {
    const [sx, sy] = P(n.x, n.y, 0.6), r = (n.kind === 'city' ? 26 : 16) * (0.7 + bl * 0.6);
    const fl = 0.85 + Math.sin(now / 180 + n.id * 1.7) * 0.1;
    const rg = ctx.createRadialGradient(sx, sy, 0, sx, sy, r);
    rg.addColorStop(0, `rgba(255,190,90,${0.5 * fl})`); rg.addColorStop(1, 'rgba(200,90,20,0)');
    ctx.fillStyle = rg; ctx.beginPath(); ctx.arc(sx, sy, r, 0, 7); ctx.fill();
  }
  if (opts.pick) for (const c of s.cities) if (opts.pick.has(c.id)) {
    const [sx, sy] = P(c.x, c.y), r = 30 + Math.sin(now / 300 + c.id) * 2;
    ctx.fillStyle = 'rgba(226,60,40,.2)'; ctx.beginPath(); ctx.ellipse(sx, sy, r, r * ps, 0, 0, 7); ctx.fill();
    ctx.strokeStyle = 'rgba(255,120,90,.95)'; ctx.lineWidth = 2; ctx.setLineDash([6, 4]); ctx.stroke(); ctx.setLineDash([]);
  }
  for (const a of opts.armies || []) if (a.path && a.path.length >= 2) {
    const col = a.mine ? [255, 138, 60] : a.threat ? [226, 52, 36] : hexRgb(facColor(a.fid));
    const al = a.sel || a.mine || a.threat ? 1 : 0.5;
    if (a.terr) {
      for (const sg of a.terr) {
        if (sg.cross) continue;
        trace([[sg.x1, sg.y1], [sg.x2, sg.y2]]);
        ctx.strokeStyle = 'rgba(250,244,228,.9)'; ctx.lineWidth = 8; ctx.stroke();
        ctx.strokeStyle = TERRAIN_COLOR[sg.t] || '#6f8f4e'; ctx.lineWidth = 5; ctx.stroke();
      }
      for (const sg of a.terr) if (sg.cross) {
        const [sx, sy] = P(sg.x1, sg.y1);
        ctx.fillStyle = sg.cross.ford ? 'rgba(60,110,160,.95)' : 'rgba(30,60,110,.95)'; ctx.strokeStyle = '#f6eed8'; ctx.lineWidth = 1.2;
        ctx.beginPath(); ctx.arc(sx, sy, sg.cross.ford ? 4 : 5.5, 0, 7); ctx.fill(); ctx.stroke();
      }
    }
    trace(a.path); ctx.strokeStyle = `rgba(${col},${0.28 * al})`; ctx.lineWidth = a.sel ? 9 : 6; ctx.stroke();
    trace(a.path); ctx.strokeStyle = `rgba(${col},${0.9 * al})`; ctx.lineWidth = a.sel ? 2.6 : 1.8; ctx.stroke();
    trace(a.path); ctx.setLineDash([4, 8]); ctx.lineDashOffset = -now * 0.02;
    ctx.strokeStyle = `rgba(255,238,195,${0.95 * al})`; ctx.lineWidth = a.sel ? 2 : 1.3; ctx.stroke(); ctx.setLineDash([]); ctx.lineDashOffset = 0;
    const [ex, ey] = P(...a.path[a.path.length - 1]), ph = (now / 1100 + a.id * 0.37) % 1;
    ctx.strokeStyle = `rgba(${col},${(1 - ph) * al})`; ctx.lineWidth = 1.6;
    ctx.beginPath(); ctx.ellipse(ex, ey, 8 + ph * 20, (8 + ph * 20) * ps, 0, 0, 7); ctx.stroke();
  }
  for (const a of opts.armies || []) if (a.threat) {
    const [sx, sy] = P(a.x, a.y), ph = (now / 700) % 1;
    ctx.strokeStyle = `rgba(226,52,36,${0.9 * (1 - ph)})`; ctx.lineWidth = 2; ctx.beginPath(); ctx.ellipse(sx, sy, 14 + ph * 16, (14 + ph * 16) * ps, 0, 0, 7); ctx.stroke();
  }
  const ak = 2.8 + 1.4 * bl;
  for (const f of opts.fx || []) { const [sx, sy] = P(f.x, f.y, 0.4); ctx.save(); ctx.translate(sx, sy); ctx.scale(ak, ak); ctx.translate(-f.x, -f.y); drawFx(ctx, f, now); ctx.restore(); }
  ctx.setTransform(z, 0, 0, z, -view.x * z, -view.y * z);
  WS = Math.min(1, 2.7 * dpr / z);
  drawMist(ctx, view, cw / z, ch / z, now, opts.night);
  drawWeather(ctx, view, cw / z, ch / z, now, s.season, opts.night);
}
