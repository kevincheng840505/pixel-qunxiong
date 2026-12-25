// 地圖繪製：地形底圖（terramap.js）之上的道路、據點、部隊、行軍路線、夜色與天候。邏輯座標 480×300，可平移縮放。
import { ALL_FACTIONS as FACTIONS, CITIES, EDGES } from './data.js';
import { MAP_W, MAP_H, hash, smooth, isSea, riverPaths, LAKES, COAST, elevation } from './geo.js';
import { facColor, facDark } from './art.js';
import { drawTerrain, drawZhouNames, ownerVersion, terrainVersion } from './terramap.js';
import { SIZE_INFO } from './data.js';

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

// ---------- 靜態層 ----------
// 底圖、季節色、州界、勢力淡染、六角細節、道路、州名：烘焙成一張與畫布同大的離屏 canvas，
// 只有視野、季節、勢力歸屬、聚焦的州或素材改變時才重烘。
// 鏡頭移動中每幀視野都不同，直接畫到主畫布；停下來的下一幀才烘焙，不做白工。
const stat = { cv: null, key: '', last: '' };
let sprVer = 0, fontVer = 0;
if (typeof document !== 'undefined' && document.fonts) document.fonts.addEventListener('loadingdone', () => { fontVer++; });
// 圖片素材版本（給介面層判斷是否需要重畫）
export const mapAssetVersion = () => terrainVersion() + sprVer + fontVer;

function staticKey(ctx, s, view, bl, opts) {
  return [ctx.canvas.width, ctx.canvas.height, view.x, view.y, view.z, bl, s.season, opts.zhou || '', terrainVersion(), fontVer,
    opts.routes ? JSON.stringify(opts.routes) : '', ownerVersion(s)].join('|');
}
function drawStaticLayer(ctx, s, view, z, bl, opts) {
  const key = staticKey(ctx, s, view, bl, opts);
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.imageSmoothingEnabled = true;
  if (key !== stat.key && key === stat.last) {
    const { width, height } = ctx.canvas;
    if (!stat.cv) stat.cv = document.createElement('canvas');
    if (stat.cv.width !== width || stat.cv.height !== height) { stat.cv.width = width; stat.cv.height = height; }
    paintStatic(stat.cv.getContext('2d', { alpha: false }), s, view, z, bl, opts);
    stat.key = key;
  }
  stat.last = key;
  if (key === stat.key) ctx.drawImage(stat.cv, 0, 0);
  else paintStatic(ctx, s, view, z, bl, opts);
  ctx.setTransform(z, 0, 0, z, -view.x * z, -view.y * z);
  ctx.lineCap = 'round';
}
function paintStatic(ctx, s, view, z, bl, opts) {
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
}

// ---------- 主繪製 ----------
// opts: { selected, targets:[ids], routes:[[a,b]], armies:[{id,x,y,fid,name,troops,sel,path:[[x,y]...]}], pick:Set(ids) }
export function drawInkMap(ctx, s, view, opts = {}) {
  const cw = ctx.canvas.width, ch = ctx.canvas.height, dpr = opts.dpr || 1;
  const z = view.z * dpr, bl = opts.blend || 0;
  drawStaticLayer(ctx, s, view, z, bl, opts);
  const px = 1 / z;                       // 一個螢幕像素的邏輯長度
  const now = opts.t || 0;
  // 據點
  const sorted = [...s.cities].sort((a, b) => a.y - b.y);
  NK = nodeScale(bl, view.z); RING = Math.max(1, 0.75 / NK);
  SEASON = s.season || 0; NIGHT = !!opts.night; SEEN = opts.fog ? opts.fog.seen : null;
  for (const c of sorted) {
    if (opts.pick && opts.pick.has(c.id)) {
      const pr = Math.max(18, nodeBox(c).hw * NK) * px * dpr; ctx.fillStyle = 'rgba(179,38,30,.18)'; ctx.beginPath(); ctx.arc(c.x, c.y, pr, 0, 7); ctx.fill();
      ctx.strokeStyle = 'rgba(179,38,30,.8)'; ctx.lineWidth = 1.5 * px; ctx.setLineDash([3 * px, 2 * px]); ctx.stroke(); ctx.setLineDash([]);
    }
    if (opts.hover === c.id) {
      const hr = Math.max(26, nodeBox(c).hw * 1.3 * NK) * px * dpr, rg = ctx.createRadialGradient(c.x, c.y, 1 * px, c.x, c.y, hr);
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
  if (opts.fog) drawFog(ctx, opts.fog, view, z, cw, ch);
  // 行軍路線：發光、流動
  for (const a of opts.armies || []) if (a.path && a.path.length >= 2) drawRoute(ctx, a, now, opts.night);
  // 戰火與部隊
  const ak = (2.8 + 1.4 * bl) * px * dpr; ABL = bl;
  for (const f of opts.fx || []) { ctx.save(); ctx.translate(f.x, f.y); ctx.scale(ak, ak); ctx.translate(-f.x, -f.y); drawFx(ctx, f, now); ctx.restore(); }
  // 盜賊（據點旁的黑旗）與運糧隊
  for (const b of opts.bandits || []) { if (bl < 0.5 && b.kind !== 'city') continue; ctx.save(); ctx.translate(b.x, b.y); ctx.scale(ak, ak); drawBandit(ctx, b, now); ctx.restore(); }
  for (const v of opts.convoys || []) { ctx.save(); ctx.translate(v.x, v.y); ctx.scale(ak, ak); drawConvoy(ctx, v, now); ctx.restore(); }
  for (const a of opts.armies || []) { ctx.save(); ctx.translate(a.x, a.y); ctx.scale(ak, ak); ctx.translate(-a.x, -a.y); drawArmy(ctx, a, now, opts.night); ctx.restore(); }
  // 雲霧與天候（螢幕上方飄過）
  WS = Math.min(1, 2.7 * dpr / z);
  drawMist(ctx, view, cw / z, ch / z, now, opts.night);
  drawWeather(ctx, view, cw / z, ch / z, now, s.season, opts.night);
}

// 盜賊：據點左下的破黑旗，人越多旗越大
function drawBandit(c, b, now) {
  const k = 0.8 + Math.min(1, b.troops / 5000) * 0.5, wv = Math.sin(now / 400 + b.x) * 0.5;
  c.save(); c.translate(-6.5, 4); c.scale(k, k);
  c.fillStyle = 'rgba(0,0,0,.35)'; c.beginPath(); c.ellipse(0.5, 0.4, 3, 1, 0, 0, 7); c.fill();
  c.strokeStyle = '#2a1c12'; c.lineWidth = 0.55; c.beginPath(); c.moveTo(0, 0); c.lineTo(0, -8); c.stroke();
  c.fillStyle = '#17120f'; c.strokeStyle = '#c94a32'; c.lineWidth = 0.35;
  c.beginPath(); c.moveTo(0, -8); c.lineTo(5.6, -7.4 + wv); c.lineTo(4.4, -5.6 + wv); c.lineTo(5.8, -3.8 + wv); c.lineTo(0, -3.4); c.closePath(); c.fill(); c.stroke();
  c.fillStyle = '#e9d9b8'; c.font = '700 3.4px serif'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText('賊', 2.7, -5.6 + wv * 0.5);
  c.restore();
}
// 運糧隊：一輛糧車，插著勢力的小旗
function drawConvoy(c, v, now) {
  const col = facColor(v.fid), bob = Math.sin(now / 260 + v.x) * 0.25;
  if (v.sel) { c.strokeStyle = 'rgba(242,218,142,.95)'; c.lineWidth = 0.7; c.beginPath(); c.arc(0, -1.5, 4.6, 0, 7); c.stroke(); }
  if (v.foe) { const ph = (now / 900) % 1; c.strokeStyle = `rgba(240,196,84,${0.8 * (1 - ph)})`; c.lineWidth = 0.5; c.beginPath(); c.arc(0, -1.5, 3.5 + ph * 3, 0, 7); c.stroke(); }
  c.fillStyle = 'rgba(0,0,0,.35)'; c.beginPath(); c.ellipse(0, 0.9, 3.6, 1, 0, 0, 7); c.fill();
  c.save(); c.translate(0, bob);
  c.fillStyle = '#7a5a36'; c.strokeStyle = '#2a1c12'; c.lineWidth = 0.4;
  c.beginPath(); c.rect(-3, -2.6, 6, 2.6); c.fill(); c.stroke();
  c.fillStyle = '#d9c28c'; for (const dx of [-1.8, 0, 1.8]) { c.beginPath(); c.ellipse(dx, -3, 1.05, 0.95, 0, 0, 7); c.fill(); c.stroke(); }
  c.fillStyle = '#2a1c12'; for (const dx of [-1.9, 1.9]) { c.beginPath(); c.arc(dx, 0.2, 1, 0, 7); c.fill(); }
  c.strokeStyle = '#2a1c12'; c.lineWidth = 0.4; c.beginPath(); c.moveTo(2.8, -2.6); c.lineTo(2.8, -7); c.stroke();
  c.fillStyle = col; c.beginPath(); c.moveTo(2.8, -7); c.lineTo(5.6, -6.2); c.lineTo(2.8, -5.2); c.closePath(); c.fill();
  c.restore();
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

let NOW = 0, WS = 1, ABL = 0, SEASON = 0, NIGHT = false, SEEN = null;
// 據點圖示的螢幕倍率（每個圖示單位幾個螢幕像素）：城池是地上的實物，跟地圖一起縮放，
// 在地圖上的實際大小固定（約與州郡圖預設視角下相同），拉近變大、拉遠變小。點選另由介面層放寬判定。
export const NODE_K = 0.17;
export const nodeScale = (bl, z) => NODE_K * z;
// 據點圖示的外框（圖示單位，原點在據點中心）：hw 半寬、top 上緣（含旗）、bot 下緣。點選判定用
export function nodeBox(n) {
  if (n.kind === 'pass') return { hw: 20, top: -24, bot: 16 };
  if (n.kind === 'port') return { hw: 20, top: -24, bot: 15 };
  const w = n.size === '大' ? 62 : n.size === '中' ? 52 : 42;
  return { hw: w / 2, top: -w * 0.62, bot: w * 0.34 };
}
// 選取／目標圈的倍率：拉遠時圖示很小，圈維持至少一定的螢幕大小才看得見
let RING = 1, NK = 1;
// 寫實 2D 圖示（Gemini 繪製、去背）：載入前先用程式畫的舊圖示
const SPR = {}, SPR_LIST = ['city-L1', 'city-L2', 'city-M1', 'city-M2', 'city-S1', 'city-S2', 'pass1', 'pass2', 'port1', 'port2', 'army1', 'fleet1'];
for (const n of SPR_LIST) {
  if (typeof Image === 'undefined') break;
  const im = new Image();
  im.onload = () => { SPR[n] = im; sprVer++; };
  im.src = new URL(`../img/sprites/${n}.webp`, import.meta.url).href;
}
const pickSpr = (base, n, id) => SPR[`${base}${1 + (id % n)}`] || SPR[`${base}1`];
// 帶陰影的圖示快取：shadowBlur 很貴，同一尺寸只算一次
const SH_PAD = 14, shCache = new Map();
function shadowed(im, w, h, flip, tint = '') {
  const key = `${im.src}|${w}|${h}|${flip ? 1 : 0}|${tint}`;
  let e = shCache.get(key);
  if (e) return e;
  if (shCache.size >= 64) shCache.clear();   // 縮放時尺寸一直變，滿了就重來
  const cv = document.createElement('canvas'); cv.width = w + SH_PAD * 2; cv.height = h + SH_PAD * 2;
  const x = cv.getContext('2d');
  x.shadowColor = 'rgba(0,0,0,.5)'; x.shadowBlur = 8; x.shadowOffsetY = 3;
  if (flip) { x.translate(cv.width, 0); x.scale(-1, 1); }
  x.drawImage(im, SH_PAD, SH_PAD, w, h);
  if (tint) {
    // 季節與戰火：只染在圖示本身（source-atop），不動陰影以外的透明處
    x.shadowColor = 'transparent'; x.globalCompositeOperation = 'source-atop';
    if (tint.includes('w')) { const g = x.createLinearGradient(0, SH_PAD, 0, SH_PAD + h); g.addColorStop(0, 'rgba(244,248,252,.78)'); g.addColorStop(0.55, 'rgba(236,242,248,.38)'); g.addColorStop(1, 'rgba(230,238,246,.12)'); x.fillStyle = g; x.fillRect(0, 0, cv.width, cv.height); }
    if (tint.includes('a')) { x.fillStyle = 'rgba(196,120,40,.14)'; x.fillRect(0, 0, cv.width, cv.height); }
    if (tint.includes('b')) { const g = x.createLinearGradient(0, SH_PAD, 0, SH_PAD + h); g.addColorStop(0, 'rgba(18,12,8,.72)'); g.addColorStop(1, 'rgba(40,24,14,.45)'); x.fillStyle = g; x.fillRect(0, 0, cv.width, cv.height); }
    if (tint.includes('f')) { x.fillStyle = 'rgba(28,36,52,.3)'; x.fillRect(0, 0, cv.width, cv.height); }
  }
  e = { cv, w, h };
  shCache.set(key, e);
  return e;
}
// 以寬度 w（節點座標）畫圖示，底部中心在 (0, by)。據點對齊整數像素以保持銳利；部隊會移動（smooth），用小數位置避免跳動
function sprite(c, im, w, by, flip = false, smooth = false, tint = '') {
  const h = w * im.height / im.width;
  const m = c.getTransform(), dw = w * m.a, dh = h * m.d;
  const sc = shadowed(im, Math.max(1, Math.round(dw)), Math.max(1, Math.round(dh)), flip, tint);
  const ox = m.e, oy = m.f + (by - h) * m.d;
  c.save();
  if (smooth) c.setTransform(dw / sc.w, 0, 0, dh / sc.h, ox - dw / 2, oy);
  else c.setTransform(1, 0, 0, 1, Math.round(ox - dw / 2), Math.round(oy));
  c.drawImage(sc.cv, -SH_PAD, -SH_PAD); c.restore();
  return h;
}
// 據點圖示：以螢幕像素為單位、原點在據點中心（呼叫端已 translate/scale）
function drawNode(c, n, selected, targeted, now = 0) {
  NOW = now;
  if (selected || targeted) {
    const ph = (now / 900) % 1;
    const r = RING;   // 線寬固定約 2 個螢幕像素
    c.strokeStyle = selected ? 'rgba(255,222,140,.95)' : 'rgba(226,60,40,.95)'; c.lineWidth = 2.2 / NK;
    c.beginPath(); c.ellipse(0, 2 * r, 24 * r, 16 * r, 0, 0, 7); c.stroke();
    c.strokeStyle = selected ? `rgba(255,222,140,${0.7 * (1 - ph)})` : `rgba(226,60,40,${0.7 * (1 - ph)})`; c.lineWidth = 1.4 / NK;
    c.beginPath(); c.ellipse(0, 2 * r, (24 + ph * 10) * r, (16 + ph * 7) * r, 0, 0, 7); c.stroke();
  }
  const seen = !SEEN || SEEN.has(n.id);
  if (seen && n.burn > 0) scorch(c, n);
  if (n.kind === 'pass') drawPass(c, n);
  else if (n.kind === 'port') drawPort(c, n);
  else drawTown(c, n, seen);
  if (seen) { facilities(c, n); if (n.burn > 0) smoke(c, n); }
}

// ---------- 活的城池：季節、農田市集、設施、戰火餘燼 ----------
const tintOf = n => ((SEEN && !SEEN.has(n.id)) ? 'f' : (n.burn > 0 ? 'b' : '') + (SEASON === 3 ? 'w' : SEASON === 2 ? 'a' : ''));
const FIELD = ['#86b45c', '#5f9a44', '#c9a53f', '#dfe5e8'];
// 城外的田地（農田越多越多塊）與民居（市集越熱鬧越多間）
function outskirts(c, n, w) {
  const cap = (SIZE_INFO[n.size] || { cap: 800 }).cap;
  const nf = Math.min(4, Math.round((n.farm || 0) / cap * 4)), nh = Math.min(4, Math.round((n.market || 0) / cap * 4));
  const by = w * 0.34;
  for (let i = 0; i < nf; i++) {
    const x = -w * 0.5 - 7 - (i % 2) * 11, y = by - 3 - Math.floor(i / 2) * 8;
    c.fillStyle = 'rgba(20,14,8,.28)'; c.beginPath(); c.moveTo(x - 5, y + 3.6); c.lineTo(x + 6.5, y + 3.6); c.lineTo(x + 4.5, y - 2.4); c.lineTo(x - 3, y - 2.4); c.closePath(); c.fill();
    c.fillStyle = FIELD[SEASON]; c.beginPath(); c.moveTo(x - 5, y + 3); c.lineTo(x + 6, y + 3); c.lineTo(x + 4, y - 3); c.lineTo(x - 3, y - 3); c.closePath(); c.fill();
    c.strokeStyle = SEASON === 3 ? 'rgba(120,130,140,.5)' : 'rgba(40,60,24,.45)'; c.lineWidth = 0.5;
    for (let k = -1; k <= 1; k++) { c.beginPath(); c.moveTo(x - 4 + k * 0.4, y + k * 2); c.lineTo(x + 5 + k * 0.4, y + k * 2); c.stroke(); }
  }
  for (let i = 0; i < nh; i++) {
    const x = w * 0.5 + 6 + (i % 2) * 9, y = by - 1 - Math.floor(i / 2) * 7;
    c.fillStyle = 'rgba(20,14,8,.3)'; c.fillRect(x - 3.4, y - 0.4, 7.4, 1.6);
    c.fillStyle = '#b79f7c'; c.fillRect(x - 3, y - 4, 6, 4);
    c.fillStyle = SEASON === 3 ? '#e8edf0' : '#5a4636'; c.beginPath(); c.moveTo(x - 4, y - 4); c.lineTo(x, y - 7.2); c.lineTo(x + 4, y - 4); c.closePath(); c.fill();
    if (NIGHT) { c.fillStyle = 'rgba(255,200,110,.95)'; c.fillRect(x - 0.8, y - 2.8, 1.6, 1.6); }
  }
}
const BLD_GLYPH = {
  barracks(c) { c.fillStyle = '#c9b88a'; c.beginPath(); c.moveTo(-3.5, 0); c.lineTo(0, -5.5); c.lineTo(3.5, 0); c.closePath(); c.fill(); c.fillStyle = '#5a4a36'; c.beginPath(); c.moveTo(-1, 0); c.lineTo(0, -2.6); c.lineTo(1, 0); c.closePath(); c.fill(); },
  granary(c) { c.fillStyle = '#c8a86a'; c.fillRect(-2.6, -4, 5.2, 4); c.fillStyle = '#7a5a30'; c.beginPath(); c.moveTo(-3.4, -4); c.lineTo(0, -7); c.lineTo(3.4, -4); c.closePath(); c.fill(); },
  mint(c) { c.fillStyle = '#9a8a70'; c.fillRect(-3, -4, 6, 4); c.fillStyle = '#4a3a2c'; c.fillRect(-3.6, -5.2, 7.2, 1.4); c.fillStyle = '#f0c040'; c.beginPath(); c.arc(0, -2, 1.2, 0, 7); c.fill(); },
  academy(c) { c.fillStyle = '#d8d0bc'; c.fillRect(-3, -4, 6, 4); c.fillStyle = '#3a5a8a'; c.beginPath(); c.moveTo(-4, -4); c.lineTo(0, -7); c.lineTo(4, -4); c.closePath(); c.fill(); },
  forge(c) { c.fillStyle = '#6a5a4c'; c.fillRect(-3, -4, 6, 4); c.fillStyle = '#2a2420'; c.fillRect(-3.6, -5.2, 7.2, 1.4); c.fillStyle = `rgba(255,${130 + Math.round(Math.sin(NOW / 150) * 40)},40,.95)`; c.fillRect(-1, -2.6, 2, 2.6); },
  tower(c) { c.fillStyle = '#8a7a62'; c.fillRect(-1.6, -7, 3.2, 7); c.fillStyle = '#4a3a2c'; c.fillRect(-2.6, -8.4, 5.2, 1.6); },
  beacon(c) { c.fillStyle = '#7a6a56'; c.beginPath(); c.moveTo(-2.4, 0); c.lineTo(-1.4, -6); c.lineTo(1.4, -6); c.lineTo(2.4, 0); c.closePath(); c.fill(); const f = 1.6 + Math.sin(NOW / 120) * 0.5; c.fillStyle = 'rgba(255,150,50,.95)'; c.beginPath(); c.moveTo(-1.3, -6); c.quadraticCurveTo(0, -6 - f * 2.4, 1.3, -6); c.closePath(); c.fill(); },
};
// 設施：城下一排小建築，二級的畫大一點
function facilities(c, n) {
  const ks = Object.keys(n.bld || {}).filter(k => n.bld[k] > 0 && BLD_GLYPH[k]);
  if (!ks.length) return;
  const by = n.kind === 'city' ? (n.size === '大' ? 62 : n.size === '中' ? 52 : 42) * 0.34 - 1 : 13;   // 畫在城門前（名牌上方）
  const step = 8.5, x0 = -(ks.length - 1) * step / 2;
  ks.forEach((k, i) => {
    c.save(); c.translate(x0 + i * step, by); const sc = n.bld[k] > 1 ? 1.25 : 1; c.scale(sc, sc);
    c.fillStyle = 'rgba(20,14,8,.3)'; c.beginPath(); c.ellipse(0.4, 0.3, 3.8, 1.1, 0, 0, 7); c.fill();
    BLD_GLYPH[k](c); c.restore();
  });
}
// 城破後的焦土與黑煙
function scorch(c, n) {
  const w = n.kind === 'city' ? (n.size === '大' ? 62 : n.size === '中' ? 52 : 42) : 40;
  const g = c.createRadialGradient(0, w * 0.2, 2, 0, w * 0.2, w * 0.8);
  g.addColorStop(0, 'rgba(24,16,10,.6)'); g.addColorStop(0.6, 'rgba(36,24,14,.32)'); g.addColorStop(1, 'rgba(36,24,14,0)');
  c.fillStyle = g; c.beginPath(); c.ellipse(0, w * 0.2, w * 0.8, w * 0.42, 0, 0, 7); c.fill();
}
function smoke(c, n) {
  const w = n.kind === 'city' ? (n.size === '大' ? 62 : n.size === '中' ? 52 : 42) : 40, k = Math.min(1, n.burn / 4);
  for (let i = 0; i < 3; i++) {
    const sx = (hash(i, n.id, 7) - 0.5) * w * 0.6, ph = ((NOW / 2600) + hash(i, n.id, 9)) % 1;
    const y = -w * 0.15 - ph * w * 0.7, r = 2.5 + ph * 6;
    c.fillStyle = `rgba(40,36,34,${0.5 * k * (1 - ph)})`; c.beginPath(); c.arc(sx + Math.sin(ph * 5 + i) * 3, y, r, 0, 7); c.fill();
    if (n.burn >= 3) { c.fillStyle = `rgba(255,${120 + i * 30},40,${0.7 * (0.6 + 0.4 * Math.sin(NOW / 130 + i * 2))})`; c.beginPath(); c.arc(sx, -w * 0.08, 1.6, 0, 7); c.fill(); }
  }
}
// 戰爭迷霧：整張圖蓋一層薄霧，看得到的據點與己方部隊周圍挖開
let fogCv = null;
function drawFog(ctx, fog, view, z, cw, ch) {
  if (typeof document === 'undefined') return;
  const q = 4, fw = Math.ceil(cw / q), fh = Math.ceil(ch / q);
  if (!fogCv) fogCv = document.createElement('canvas');
  if (fogCv.width !== fw || fogCv.height !== fh) { fogCv.width = fw; fogCv.height = fh; }
  const x = fogCv.getContext('2d');
  x.globalCompositeOperation = 'source-over';
  x.clearRect(0, 0, fw, fh);
  x.fillStyle = 'rgba(14,18,30,.5)'; x.fillRect(0, 0, fw, fh);
  x.globalCompositeOperation = 'destination-out';
  const r = 30 * z / q;
  for (const [lx, ly] of fog.pts) {
    const sx = (lx - view.x) * z / q, sy = (ly - view.y) * z / q;
    if (sx < -r || sy < -r || sx > fw + r || sy > fh + r) continue;
    const g = x.createRadialGradient(sx, sy, r * 0.45, sx, sy, r);
    g.addColorStop(0, 'rgba(0,0,0,1)'); g.addColorStop(1, 'rgba(0,0,0,0)');
    x.fillStyle = g; x.beginPath(); x.arc(sx, sy, r, 0, 7); x.fill();
  }
  ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.imageSmoothingEnabled = true; ctx.drawImage(fogCv, 0, 0, cw, ch); ctx.restore();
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

function drawTown(c, city, seen = true) {
  const { size, owner, id } = city;
  if (seen) outskirts(c, city, size === '大' ? 62 : size === '中' ? 52 : 42);
  const sp = pickSpr(size === '大' ? 'city-L' : size === '中' ? 'city-M' : 'city-S', 2, id);
  if (sp) {
    const w = size === '大' ? 62 : size === '中' ? 52 : 42, h = sprite(c, sp, w, w * 0.34, false, false, tintOf(city));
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
  if (sp) { const h = sprite(c, sp, 40, 16, false, false, tintOf(n)); flag(c, 14, 16 - h * 0.8, n.owner, 0.8); return; }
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
  if (sp) { const h = sprite(c, sp, 40, 15, false, false, tintOf(n)); flag(c, 14, 15 - h * 0.8, n.owner, 0.75); return; }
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
  sprite(c, sp, 20, 0, flip, true);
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
