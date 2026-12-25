// 地形地圖：寫實地貌浮雕底圖、天下圖（州界、勢力）與州郡圖（六角地形、勢力格）。
// 底圖由 tools/gen_map.cjs 預先算好存成 img/map/relief.webp；讀不到時才在瀏覽器裡現算。
import { CITIES, MAP_W, MAP_H } from './data.js';
import { elevation, fbm, smooth, hash, isSea, riverPaths, LAKES } from './geo.js';
import { BIOME, biomeAt, zhouAt, ZHOU_NAMES, zhouOfCity, hexes, hexCenter, HEX_R, HEX_W, HEX_H, HEX_COLS, HEX_ROWS, hexAt } from './region.js';
import { facColor } from './art.js';

export const RK = 4;                       // 底圖倍率：1920×1200
const RW = MAP_W * RK, RH = MAP_H * RK;
const DK = 6;                              // 州郡細節層倍率：2880×1800

// ---------- 地貌浮雕（只影響陰影的山脊起伏） ----------
function ridge(x, y, e) {
  const fine = (fbm(x * 9, y * 9, 71) - 0.5) * 0.06;
  if (e < 0.3) return e + fine;
  const a = 1 - Math.abs(fbm(x * 5, y * 5, 61) * 2 - 1), b = 1 - Math.abs(fbm(x * 11, y * 11, 67) * 2 - 1);
  return e + fine + (e - 0.3) * (a * 0.6 + b * 0.15);
}
// 產生 w×h 的地貌浮雕 canvas（step：每幾像素取樣一次）
export function renderRelief(w, h, step = 1) {
  const gw = Math.ceil(w / step), gh = Math.ceil(h / step);
  const sx = MAP_W / gw, sy = MAP_H / gh;
  const E = new Float32Array((gw + 2) * (gh + 2)), V = new Float32Array((gw + 2) * (gh + 2));
  for (let j = -1; j <= gh; j++) for (let i = -1; i <= gw; i++) {
    const x = (i + 0.5) * sx, y = (j + 0.5) * sy, e = elevation(x, y), k = (j + 1) * (gw + 2) + i + 1;
    E[k] = e; V[k] = ridge(x, y, e);
  }
  const cv = document.createElement('canvas'); cv.width = gw; cv.height = gh;
  const c = cv.getContext('2d'), img = c.createImageData(gw, gh), simg = c.createImageData(gw, gh);
  const coast = (x, y) => [[3, 0], [-3, 0], [0, 3], [0, -3]].some(([dx, dy]) => !isSea(x + dx, y + dy));
  for (let j = 0; j < gh; j++) for (let i = 0; i < gw; i++) {
    const x = (i + 0.5) * sx, y = (j + 0.5) * sy, k = (j + 1) * (gw + 2) + i + 1, e = E[k];
    const b = biomeAt(x, y, e);
    let [r, g, bl] = BIOME[b].c;
    let sh = (-(V[k + 1] - V[k - 1]) - (V[k + gw + 2] - V[k - gw - 2])) * 30 / Math.max(sx, 0.3);
    if (b === 'sea') {
      const dd = smooth(x, y, 14, 5), cs = coast(x, y) ? 1 : 0;
      r = 30 + dd * 12 + cs * 22; g = 62 + dd * 18 + cs * 30; bl = 80 + dd * 16 + cs * 22; sh = 0;
    } else if (b === 'lake') sh = 0;
    else {
      const n = smooth(x * 3, y * 3, 6, 13) - 0.5, n2 = (hash(i, j, 77) - 0.5) * 0.3;
      r += n * 22 + n2 * 6; g += n * 20 + n2 * 6; bl += n * 12 + n2 * 5;
      if (b === 'forest' || b === 'jungle') { const cn = smooth(x * 8, y * 8, 3, 29) - 0.5 + (hash(i >> 1, j >> 1, 5) - 0.5) * 0.5; r += cn * 30; g += cn * 40; bl += cn * 20; }
      else if (b === 'paddy' || b === 'plain' || b === 'loess') { const fn = smooth(x * 6, y * 6, 4, 31) - 0.5; r += fn * 18; g += fn * 14; bl += fn * 8; }
      // 高度色帶：越高越偏土褐、山頂偏灰白
      if (b !== 'mountain') { const t = Math.max(0, Math.min(1, (e - 0.22) / 0.34)) * 0.55; r += (150 - r) * t; g += (132 - g) * t; bl += (92 - bl) * t; }
      // 整體降低彩度
      const avg = (r + g + bl) / 3; r += (avg - r) * 0.18; g += (avg - g) * 0.18; bl += (avg - bl) * 0.18;
      if (b === 'mountain') { sh *= 1.25; const t = Math.max(0, Math.min(1, (V[k] - 0.9) * 1.2)); r -= t * 30; g -= t * 28; bl -= t * 22; }
    }
    sh = Math.max(-80, Math.min(80, sh));
    const o = (j * gw + i) * 4;
    img.data[o] = r; img.data[o + 1] = g; img.data[o + 2] = bl; img.data[o + 3] = 255;
    // 陰影另存：亮面白、暗面黑
    simg.data[o] = simg.data[o + 1] = simg.data[o + 2] = sh > 0 ? 255 : 0; simg.data[o + 3] = Math.abs(sh) * 2.2;
  }
  // 色塊柔化後再疊上清晰的陰影
  const col = document.createElement('canvas'); col.width = gw; col.height = gh;
  col.getContext('2d').putImageData(img, 0, 0);
  c.filter = `blur(${Math.max(1, 1.6 / step)}px)`; c.drawImage(col, 0, 0); c.filter = 'none';
  const shc = document.createElement('canvas'); shc.width = gw; shc.height = gh;
  shc.getContext('2d').putImageData(simg, 0, 0);
  c.drawImage(shc, 0, 0);
  // 江河湖泊
  const k = gw / MAP_W;
  c.save(); c.scale(k, k); c.lineCap = 'round'; c.lineJoin = 'round';
  for (const L of LAKES) {
    c.beginPath(); c.ellipse(L.x[0], L.x[1], L.rx, L.ry, 0, 0, 7);
    c.fillStyle = 'rgb(56,104,120)'; c.fill(); c.strokeStyle = 'rgba(30,60,70,.6)'; c.lineWidth = 0.6; c.stroke();
    c.strokeStyle = 'rgba(170,210,210,.35)'; c.lineWidth = 0.25; c.stroke();
  }
  for (const r of riverPaths) {
    for (const [col, m] of [['rgba(30,56,62,.55)', 1.45], ['rgb(70,124,146)', 1], ['rgba(160,206,220,.4)', 0.32]]) {
      c.beginPath(); r.pts.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y)));
      c.strokeStyle = col; c.lineWidth = Math.max(0.35, r.w * 0.36 * m); c.stroke();
    }
  }
  c.restore();
  if (step === 1) return cv;
  const out = document.createElement('canvas'); out.width = w; out.height = h;
  const oc = out.getContext('2d'); oc.imageSmoothingQuality = 'high'; oc.drawImage(cv, 0, 0, w, h);
  return out;
}

// 底圖素材版本：圖片載入或細節層重建時加一，讓靜態層快取知道要重烘
let assetVer = 0;
export const terrainVersion = () => assetVer;
let relief = null, reliefLoading = false;
function reliefImage() {
  if (relief) return relief;
  if (!reliefLoading) {
    reliefLoading = true;
    const img = new Image();
    img.onload = () => { relief = img; assetVer++; };
    img.onerror = () => { relief = renderRelief(RW / 2, RH / 2, 1); assetVer++; };
    img.src = new URL('../img/map/relief.webp', import.meta.url).href;
  }
  return null;
}
export const reliefReady = () => !!reliefImage();
// 寫實 2D 大地圖（Gemini 依 relief.webp 重繪的厚塗地形）
let painted = null, paintedLoading = false, paintedFailed = false;
function paintedImage() {
  if (painted || paintedLoading || typeof Image === 'undefined') return painted;
  paintedLoading = true;
  const img = new Image();
  img.onload = () => { painted = img; assetVer++; };
  img.onerror = () => { paintedFailed = true; assetVer++; };
  img.src = new URL('../img/map/painted.webp', import.meta.url).href;
  return null;
}

// ---------- 天下圖：州界（靜態） ----------
let zhouLayer = null, zhouGrid = null;
function buildZhou() {
  const gs = 0.5, gw = MAP_W / gs, gh = MAP_H / gs;
  const Z = new Int8Array(gw * gh).fill(-1);
  for (let j = 0; j < gh; j++) for (let i = 0; i < gw; i++) {
    const z = zhouAt((i + 0.5) * gs, (j + 0.5) * gs);
    Z[j * gw + i] = z ? ZHOU_NAMES.indexOf(z) : -1;
  }
  zhouGrid = { Z, gw, gh, gs };
  const cv = document.createElement('canvas'); cv.width = RW; cv.height = RH;
  const c = cv.getContext('2d');
  const px = RK * gs;
  for (let j = 1; j < gh - 1; j++) for (let i = 1; i < gw - 1; i++) {
    const k = j * gw + i; if (Z[k] < 0) continue;
    if ((Z[k + 1] >= 0 && Z[k + 1] !== Z[k]) || (Z[k + gw] >= 0 && Z[k + gw] !== Z[k])) {
      c.fillStyle = 'rgba(30,18,8,.45)'; c.fillRect(i * px - 1, j * px - 1, px + 2.5, px + 2.5);
      if (((i + j) >> 1) % 3 !== 2) { c.fillStyle = 'rgba(252,236,190,.95)'; c.fillRect(i * px - .2, j * px - .2, px + .8, px + .8); }
    }
  }
  zhouLayer = cv;
}
// 各州標籤位置（據點重心）
export const ZHOU_LABEL = (() => {
  const acc = {};
  for (const n of CITIES) { const z = zhouOfCity(n); if (!z) continue; const a = acc[z] = acc[z] || [0, 0, 0]; a[0] += n.x; a[1] += n.y; a[2]++; }
  const OFF = { 揚州: [10, 16], 荊州: [-6, 12], 益州: [-16, 8], 司隸: [-8, -12], 冀州: [-6, -6], 涼州: [0, -14], 青州: [8, -6], 幽州: [0, -10], 兗州: [2, 6] };
  const out = {};
  for (const [z, [x, y, n]] of Object.entries(acc)) { const o = OFF[z] || [0, 0]; out[z] = [x / n + o[0], y / n + o[1]]; }
  return out;
})();

// ---------- 天下圖：勢力淡染 ----------
// 勢力歸屬版本：任何據點易主（或換了一局）就加一，供各層快取比對
const owners = { list: [], ver: 0 };
export function ownerVersion(s) {
  let diff = owners.list.length !== s.cities.length;
  owners.list.length = s.cities.length;
  for (let i = 0; i < s.cities.length; i++) { const o = s.cities[i].owner || null; if (owners.list[i] !== o) { owners.list[i] = o; diff = true; } }
  if (diff) owners.ver++;
  return owners.ver;
}
// 每格最近的據點是固定的（港口不算），只算一次；回傳據點索引，-1 表示太遠
const TOWNS = CITIES.map((c, i) => ({ x: c.x, y: c.y, i })).filter(t => CITIES[t.i].kind !== 'port');
function nearestTown(x, y, max) {
  let bd = max * max, bi = -1;
  for (const t of TOWNS) { const d = (t.x - x) ** 2 + (t.y - y) ** 2; if (d < bd) { bd = d; bi = t.i; } }
  return bi;
}
// near：每格的據點索引；cells：每個據點的 Voronoi 區域（格子清單）
function voronoi(n, at) {
  const near = new Int16Array(n).fill(-1), cells = CITIES.map(() => []);
  for (let i = 0; i < n; i++) { const c = at(i); if (c >= 0) { near[i] = c; cells[c].push(i); } }
  return { near, cells };
}
// 與上次相比歸屬改變的據點索引，並更新記錄
function changedTowns(prev, s) {
  const out = [];
  for (let i = 0; i < CITIES.length; i++) { const o = (s.cities[i] && s.cities[i].owner) || null; if (prev[i] !== o) { prev[i] = o; out.push(i); } }
  return out;
}

const wTint = { ver: -1, cv: null, vor: null, own: null, fill: null, img: null, prev: new Array(CITIES.length).fill(null) };
export function worldTint(s) {
  const ver = ownerVersion(s), T = wTint, gw = MAP_W, gh = MAP_H;
  if (T.ver === ver) return T.cv;
  T.ver = ver;
  let x0 = gw, y0 = gh, x1 = -1, y1 = -1;
  if (!T.cv) {
    T.vor = voronoi(gw * gh, i => { const x = i % gw + 0.5, y = (i / gw | 0) + 0.5; return isSea(x, y) ? -1 : nearestTown(x, y, 30); });
    T.own = new Array(gw * gh).fill(null);
    T.fill = document.createElement('canvas'); T.fill.width = gw; T.fill.height = gh;
    T.img = T.fill.getContext('2d').createImageData(gw, gh);
    T.cv = document.createElement('canvas'); T.cv.width = RW; T.cv.height = RH;
  }
  // 只重算易主據點的 Voronoi 區域；邊界顏色受鄰格影響，所以外擴一格
  const towns = changedTowns(T.prev, s), dirty = [];
  for (const c of towns) for (const i of T.vor.cells[c]) {
    T.own[i] = T.prev[c]; dirty.push(i);
    const x = i % gw, y = i / gw | 0;
    if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
  }
  if (!dirty.length) return T.cv;
  const rgb = {}, d = T.img.data, nb = [1, -1, gw, -gw];
  const paint = i => {
    if (i < 0 || i >= gw * gh) return;
    const o = T.own[i], k = i * 4;
    if (!o) { d[k + 3] = 0; return; }
    const col = rgb[o] = rgb[o] || facColor(o).match(/\w\w/g).map(h => parseInt(h, 16));
    d[k] = col[0]; d[k + 1] = col[1]; d[k + 2] = col[2]; d[k + 3] = nb.some(e => T.own[i + e] !== o) ? 190 : 52;
  };
  for (const i of dirty) { paint(i); for (const e of nb) paint(i + e); }
  const fc = T.fill.getContext('2d');
  fc.putImageData(T.img, 0, 0);
  // 放大貼上：只清除並重畫受影響的矩形（模糊半徑需要的來源再多留幾格）
  const box = p => { const a = Math.max(0, x0 - p), b = Math.max(0, y0 - p); return [a, b, Math.min(gw, x1 + 1 + p) - a, Math.min(gh, y1 + 1 + p) - b]; };
  const c = T.cv.getContext('2d'), [cx, cy, cw, ch] = box(4).map(v => v * RK), src = box(10);
  c.save();
  c.beginPath(); c.rect(cx, cy, cw, ch); c.clip();
  c.clearRect(cx, cy, cw, ch);
  c.imageSmoothingEnabled = true; c.filter = 'blur(2px)';
  c.drawImage(T.fill, ...src, ...src.map(v => v * RK));
  c.restore();
  return T.cv;
}

// ---------- 州郡圖：六角地形細節（樹、山、丘、蘆葦、格線） ----------
let detail = null, detailSeason = -1;
function buildDetail(season) {
  const cv = detail || document.createElement('canvas'); cv.width = MAP_W * DK; cv.height = MAP_H * DK;
  const c = cv.getContext('2d'); c.clearRect(0, 0, cv.width, cv.height);
  c.save(); c.scale(DK, DK);
  const H = hexes(), R = HEX_R;
  const leaf = [['#2c4c2a', '#4f7a3c'], ['#24482a', '#3f7a3a'], ['#5a4a22', '#9a6a2a'], ['#33402e', '#56604a']][season];
  const P = () => new Path2D();
  const L = { sh: P(), td: P(), tl: P(), jd: P(), jl: P(), md: P(), ml: P(), sn: P(), hd: P(), hl: P(), reed: P(), pool: P(), dune: P() };
  for (const h of H) {
    const { x, y, b, q, r } = h, rnd = k => hash(q, r, k);
    if (b === 'forest' || b === 'jungle') {
      for (let k = 0; k < 6; k++) {
        const tx = x + (rnd(k) - 0.5) * R * 1.3, ty = y + (rnd(k + 9) - 0.5) * R * 1.1, s = 0.34 + rnd(k + 20) * 0.22;
        L.sh.ellipse(tx + 0.12, ty + s * 0.9, s * 0.9, s * 0.35, 0, 0, 7); L.sh.closePath();
        const [d, l] = b === 'jungle' ? [L.jd, L.jl] : [L.td, L.tl];
        d.moveTo(tx + s, ty); d.arc(tx, ty, s, 0, 7);
        l.moveTo(tx - s * 0.3 + s * 0.6, ty - s * 0.3); l.arc(tx - s * 0.3, ty - s * 0.3, s * 0.6, 0, 7);
      }
    } else if (b === 'mountain') {
      const n = 1 + (rnd(1) > 0.5);
      for (let k = 0; k < n; k++) {
        const tx = x + (rnd(k + 3) - 0.5) * R * 0.9, ty = y + 0.5 + (rnd(k + 5) - 0.5) * R * 0.5, s = (1.0 + rnd(k + 7) * 0.5) * (0.8 + Math.min(0.5, h.e - 0.56));
        L.sh.ellipse(tx + 0.25, ty + 0.05, s * 0.9, s * 0.25, 0, 0, 7); L.sh.closePath();
        L.md.moveTo(tx - s, ty); L.md.lineTo(tx, ty - s * 1.1); L.md.lineTo(tx + s, ty); L.md.closePath();
        L.ml.moveTo(tx - s, ty); L.ml.lineTo(tx, ty - s * 1.1); L.ml.lineTo(tx - s * 0.1, ty); L.ml.closePath();
        if (h.e > 0.75 || season === 3) { L.sn.moveTo(tx - s * 0.28, ty - s * 0.8); L.sn.lineTo(tx, ty - s * 1.1); L.sn.lineTo(tx + s * 0.28, ty - s * 0.8); L.sn.lineTo(tx + s * 0.05, ty - s * 0.72); L.sn.closePath(); }
      }
    } else if (b === 'hill' || b === 'loess') {
      for (let k = 0; k < 2; k++) {
        const tx = x + (rnd(k + 3) - 0.5) * R, ty = y + (rnd(k + 5) - 0.3) * R * 0.6, s = 0.6 + rnd(k) * 0.3;
        L.hd.moveTo(tx + s, ty); L.hd.ellipse(tx, ty, s, s * 0.55, 0, 0, Math.PI, true); L.hd.closePath();
        L.hl.moveTo(tx - s * 0.25 + s * 0.55, ty - 0.08); L.hl.ellipse(tx - s * 0.25, ty - 0.08, s * 0.55, s * 0.38, 0, 0, Math.PI, true); L.hl.closePath();
      }
    } else if (b === 'marsh') {
      for (let k = 0; k < 8; k++) { const tx = x + (rnd(k) - 0.5) * R * 1.4, ty = y + (rnd(k + 11) - 0.5) * R * 1.1; L.reed.moveTo(tx, ty); L.reed.lineTo(tx - 0.12, ty - 0.5); L.reed.moveTo(tx, ty); L.reed.lineTo(tx + 0.16, ty - 0.42); }
      L.pool.ellipse(x + 0.25, y + 0.4, 0.6, 0.25, 0, 0, 7); L.pool.closePath();
    } else if (b === 'desert' || b === 'steppe') {
      if (rnd(3) > 0.5) { const tx = x + (rnd(4) - 0.5) * R, ty = y + (rnd(5) - 0.5) * R; L.dune.moveTo(tx - 0.7, ty); L.dune.quadraticCurveTo(tx, ty - 0.4, tx + 0.7, ty); }
    }
  }
  c.fillStyle = 'rgba(10,20,10,.3)'; c.fill(L.sh);
  c.fillStyle = leaf[0]; c.fill(L.td); c.fillStyle = leaf[1]; c.fill(L.tl);
  c.fillStyle = '#21452c'; c.fill(L.jd); c.fillStyle = '#3a6e40'; c.fill(L.jl);
  c.fillStyle = '#5d4c3c'; c.fill(L.md); c.fillStyle = '#94806a'; c.fill(L.ml); c.fillStyle = '#ecebe4'; c.fill(L.sn);
  c.fillStyle = 'rgba(96,92,50,.75)'; c.fill(L.hd); c.fillStyle = 'rgba(160,152,92,.7)'; c.fill(L.hl);
  c.fillStyle = 'rgba(90,140,150,.45)'; c.fill(L.pool);
  c.strokeStyle = 'rgba(40,60,40,.7)'; c.lineWidth = 0.08; c.stroke(L.reed);
  c.strokeStyle = 'rgba(120,90,50,.45)'; c.lineWidth = 0.1; c.stroke(L.dune);
  // 格線
  const grid = new Path2D();
  for (const h of H) {
    if (h.b === 'sea') continue;
    for (let k = 0; k < 3; k++) {
      const a0 = Math.PI / 6 + k * Math.PI / 3, a1 = a0 + Math.PI / 3;
      grid.moveTo(h.x + R * Math.cos(a0), h.y + R * Math.sin(a0)); grid.lineTo(h.x + R * Math.cos(a1), h.y + R * Math.sin(a1));
    }
  }
  c.strokeStyle = 'rgba(255,245,215,.16)'; c.lineWidth = 0.09; c.stroke(grid);
  c.restore();
  detail = cv; detailSeason = season;
}
let detailPending = false;
function detailLayer(season) {
  if (detail && detailSeason === season) return detail;
  if (!detailPending) {
    detailPending = true;
    const run = () => { buildDetail(season); detailPending = false; assetVer++; };
    (window.requestIdleCallback || (f => setTimeout(f, 30)))(run);
  }
  return detail;   // 季節更換時先用舊的
}

// ---------- 州郡圖：勢力格 ----------
const hTint = { ver: -1, cv: null, own: null, prev: new Array(CITIES.length).fill(null) };
let hexVor = null;
const hexTowns = () => hexVor || (hexVor = voronoi(hexes().length, i => { const h = hexes()[i]; return h.b === 'sea' || h.b === 'lake' ? -1 : nearestTown(h.x, h.y, 26); }));
function hexOwners(s) {
  const ver = ownerVersion(s), T = hTint;
  if (T.ver === ver) return T;
  T.ver = ver;
  const H = hexes(), { cells } = hexTowns();
  if (!T.cv) {
    T.own = new Array(H.length).fill(null);
    T.cv = document.createElement('canvas'); T.cv.width = RW; T.cv.height = RH;
  }
  const own = T.own;
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const t of changedTowns(T.prev, s)) for (const i of cells[t]) {
    own[i] = T.prev[t];
    const h = H[i];
    if (h.x < x0) x0 = h.x; if (h.x > x1) x1 = h.x; if (h.y < y0) y0 = h.y; if (h.y > y1) y1 = h.y;
  }
  if (x1 < x0) return T;
  // 只重畫受影響的矩形：外擴兩格（鄰格的邊線會跟著變），對齊整數像素後裁切
  const pad = HEX_R * 4;
  x0 = Math.max(0, Math.floor(x0 - pad)); y0 = Math.max(0, Math.floor(y0 - pad)); x1 = Math.ceil(x1 + pad); y1 = Math.ceil(y1 + pad);
  const c = T.cv.getContext('2d');
  c.save(); c.scale(RK, RK);
  c.beginPath(); c.rect(x0, y0, x1 - x0, y1 - y0); c.clip();
  c.clearRect(x0, y0, x1 - x0, y1 - y0);
  const fills = {}, edges = {};
  for (let i = 0; i < H.length; i++) {
    const o = own[i]; if (!o) continue;
    const h = H[i];
    if (h.x < x0 - pad || h.x > x1 + pad || h.y < y0 - pad || h.y > y1 + pad) continue;
    const f = fills[o] = fills[o] || new Path2D(), e = edges[o] = edges[o] || new Path2D();
    f.moveTo(h.x + HEX_R * Math.cos(Math.PI / 6), h.y + HEX_R * Math.sin(Math.PI / 6));
    for (let k = 1; k < 6; k++) f.lineTo(h.x + HEX_R * Math.cos(Math.PI / 6 + k * Math.PI / 3), h.y + HEX_R * Math.sin(Math.PI / 6 + k * Math.PI / 3));
    f.closePath();
    for (let k = 0; k < 6; k++) {
      const a = (60 + 60 * k) * Math.PI / 180, nb = hexAt(h.x + HEX_W * Math.cos(a), h.y + HEX_W * Math.sin(a));
      const ni = nb && nb[0] >= 0 && nb[1] >= 0 && nb[0] < HEX_COLS && nb[1] < HEX_ROWS ? nb[1] * HEX_COLS + nb[0] : -1;
      if (ni >= 0 && own[ni] === o) continue;
      const a0 = Math.PI / 6 + k * Math.PI / 3, a1 = a0 + Math.PI / 3, ins = HEX_R - 0.22;
      e.moveTo(h.x + ins * Math.cos(a0), h.y + ins * Math.sin(a0)); e.lineTo(h.x + ins * Math.cos(a1), h.y + ins * Math.sin(a1));
    }
  }
  c.lineCap = 'round';
  for (const o of Object.keys(fills)) {
    c.fillStyle = facColor(o) + '26'; c.fill(fills[o]);
    c.strokeStyle = facColor(o); c.globalAlpha = 0.9; c.lineWidth = 0.32; c.stroke(edges[o]); c.globalAlpha = 1;
  }
  c.restore();
  return T;
}
// 直接由最近據點查現任歸屬，不必重建圖層
export const hexOwnerAt = (s, q, r) => { const i = hexTowns().near[r * HEX_COLS + q]; return (i >= 0 && s.cities[i] && s.cities[i].owner) || null; };

// ---------- 季節色調 ----------
export const SEASON_WASH = ['rgba(150,200,120,.06)', 'rgba(60,140,60,.05)', 'rgba(210,150,50,.12)', 'rgba(225,232,240,.22)'];

// 0 = 天下圖，1 = 州郡圖（依縮放平滑切換）
export function regionBlend(z, zMin) {
  const t = (z / zMin - 1.55) / 0.5;
  return Math.max(0, Math.min(1, t));
}

// 主繪製：畫底圖與兩層地圖的疊層；呼叫前 ctx 為螢幕座標
export function drawTerrain(ctx, s, view, z, blend) {
  const cw = ctx.canvas.width, ch = ctx.canvas.height;
  const sw = cw / z, sh = ch / z;
  ctx.fillStyle = '#1d3644'; ctx.fillRect(0, 0, cw, ch);
  const base = paintedImage() || reliefImage();
  if (base) ctx.drawImage(base, view.x * base.width / MAP_W, view.y * base.height / MAP_H, sw * base.width / MAP_W, sh * base.height / MAP_H, 0, 0, cw, ch);
  ctx.fillStyle = SEASON_WASH[s.season] || 'transparent'; ctx.fillRect(0, 0, cw, ch);
  const src = (img, k) => [view.x * k, view.y * k, sw * k, sh * k, 0, 0, cw, ch];
  if (blend < 1) {
    ctx.globalAlpha = 1 - blend;
    ctx.drawImage(worldTint(s), ...src(null, RK));
    if (!zhouLayer) buildZhou();
    ctx.drawImage(zhouLayer, ...src(null, RK));
    ctx.globalAlpha = 1;
  }
  if (blend > 0) {
    ctx.globalAlpha = blend;
    // 細節層只在厚塗大地圖載入失敗時才需要（建一次要好幾秒，以前大地圖還在下載時就先建，白白卡住畫面）
    const d = paintedFailed && detailLayer(s.season);
    if (d) ctx.drawImage(d, ...src(null, DK));
    ctx.drawImage(hexOwners(s).cv, ...src(null, RK));
    ctx.globalAlpha = 1;
  }
}
// 州名（天下圖），在邏輯座標變換下呼叫
export function drawZhouNames(ctx, z, blend, focus) {
  if (blend >= 1) return;
  ctx.save();
  ctx.globalAlpha = 1 - blend;
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  const fs = Math.max(7, 26 / z);
  for (const [name, [x, y]] of Object.entries(ZHOU_LABEL)) {
    const on = name === focus;
    ctx.font = `900 ${on ? fs * 1.15 : fs}px "Noto Serif TC", "Songti TC", serif`;
    const t = name.split('').join(' ');
    ctx.lineWidth = fs * 0.2; ctx.strokeStyle = 'rgba(30,20,10,.55)'; ctx.strokeText(t, x, y);
    ctx.fillStyle = on ? '#ffe2a0' : 'rgba(250,238,210,.92)'; ctx.fillText(t, x, y);
  }
  ctx.restore();
}

// 小地圖：圓形鏡面內嵌整張地圖（以對角線內切），外圈深色鋼框刻四方與刻度。
// 鏡面座標換算：minimapLayout(w, h) 給出地圖在畫布上的縮放與位移，點擊也用同一套。
let mmPaint = null, mmFrame = null;
if (typeof Image !== 'undefined') { const im = new Image(); im.onload = () => { mmPaint = im; assetVer++; }; im.src = 'img/map/shanshui.webp'; }
export function minimapLayout(w, h) {
  const R = Math.min(w, h) / 2, face = R * 0.8, k = face * 2 * 0.97 / Math.hypot(MAP_W, MAP_H);
  return { cx: w / 2, cy: h / 2, R, face, k, ox: w / 2 - MAP_W * k / 2, oy: h / 2 - MAP_H * k / 2 };
}
// 畫布上的點 → 地圖座標（點在地圖範圍外時夾回邊界）
export function minimapToMap(px, py, w, h) {
  const L = minimapLayout(w, h);
  return [Math.max(0, Math.min(MAP_W, (px - L.ox) / L.k)), Math.max(0, Math.min(MAP_H, (py - L.oy) / L.k))];
}
function mirrorFrame(w, h) {
  if (mmFrame && mmFrame.width === w && mmFrame.height === h) return mmFrame;
  const cv = document.createElement('canvas'); cv.width = w; cv.height = h;
  const c = cv.getContext('2d'), L = minimapLayout(w, h), { cx, cy, R, face } = L;
  // 鋼框：環形漸層＋細微冷光斑
  c.beginPath(); c.arc(cx, cy, R - 1, 0, Math.PI * 2); c.arc(cx, cy, face, 0, Math.PI * 2, true);
  const g = c.createRadialGradient(cx - R * 0.3, cy - R * 0.35, face * 0.6, cx, cy, R);
  g.addColorStop(0, '#4a5a6e'); g.addColorStop(0.55, '#26313e'); g.addColorStop(0.85, '#151c25'); g.addColorStop(1, '#0a0e13');
  c.fillStyle = g; c.fill('evenodd');
  c.save(); c.clip('evenodd');
  let sd = 7; const rnd = () => (sd = (sd * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < 90; i++) {
    const a = rnd() * Math.PI * 2, r = face + (R - face) * rnd();
    c.fillStyle = `rgba(${90 + rnd() * 30},${130 + rnd() * 30},${180 + rnd() * 30},${0.03 + rnd() * 0.05})`;
    c.beginPath(); c.arc(cx + Math.cos(a) * r, cy + Math.sin(a) * r, 1 + rnd() * R * 0.04, 0, Math.PI * 2); c.fill();
  }
  c.restore();
  // 內外細線
  c.lineWidth = Math.max(1, R * 0.018);
  for (const [r, col] of [[R - 1.5, 'rgba(110,150,200,.45)'], [face + R * 0.05, 'rgba(90,140,200,.35)'], [face, 'rgba(4,6,10,.95)']]) { c.strokeStyle = col; c.beginPath(); c.arc(cx, cy, r, 0, Math.PI * 2); c.stroke(); }
  // 刻度與四方字
  const mid = (R + face) / 2;
  c.strokeStyle = 'rgba(140,170,210,.45)'; c.lineWidth = Math.max(1, R * 0.012);
  for (let i = 0; i < 24; i++) {
    if (i % 6 === 0) continue;
    const a = i / 24 * Math.PI * 2 - Math.PI / 2, r0 = mid - (R - face) * (i % 2 ? 0.12 : 0.22), r1 = mid + (R - face) * (i % 2 ? 0.12 : 0.22);
    c.beginPath(); c.moveTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0); c.lineTo(cx + Math.cos(a) * r1, cy + Math.sin(a) * r1); c.stroke();
  }
  c.font = `700 ${Math.round((R - face) * 0.62)}px "Noto Sans TC", "PingFang TC", "Microsoft JhengHei", sans-serif`; c.textAlign = 'center'; c.textBaseline = 'middle';
  ['北', '東', '南', '西'].forEach((t, i) => {
    const a = i / 4 * Math.PI * 2 - Math.PI / 2, x = cx + Math.cos(a) * mid, y = cy + Math.sin(a) * mid;
    c.fillStyle = i === 0 ? '#6fb1ff' : 'rgba(200,215,232,.8)'; c.fillText(t, x, y);
  });
  // 鏡面高光
  c.save(); c.beginPath(); c.arc(cx, cy, face, 0, Math.PI * 2); c.clip();
  const hl = c.createLinearGradient(cx - face, cy - face, cx + face * 0.2, cy + face * 0.2);
  hl.addColorStop(0, 'rgba(200,225,255,.14)'); hl.addColorStop(0.35, 'rgba(200,225,255,.03)'); hl.addColorStop(0.6, 'rgba(200,225,255,0)');
  c.fillStyle = hl; c.fillRect(0, 0, w, h);
  const vg = c.createRadialGradient(cx, cy, face * 0.75, cx, cy, face);
  vg.addColorStop(0, 'rgba(6,10,16,0)'); vg.addColorStop(1, 'rgba(6,10,16,.6)');
  c.fillStyle = vg; c.fillRect(0, 0, w, h);
  c.restore();
  mmFrame = cv;
  return cv;
}
export function drawMinimap(ctx, s, view, vw, vh) {
  const w = ctx.canvas.width, h = ctx.canvas.height, L = minimapLayout(w, h), { cx, cy, face, k, ox, oy } = L;
  ctx.clearRect(0, 0, w, h);
  ctx.save();
  ctx.beginPath(); ctx.arc(cx, cy, face, 0, Math.PI * 2); ctx.clip();
  // 鏡面底色：淡銅白，地圖以外是海
  ctx.fillStyle = '#1a2533'; ctx.fillRect(0, 0, w, h);
  const mw = MAP_W * k, mh = MAP_H * k;
  const base = mmPaint || reliefImage();
  if (base) { ctx.filter = 'saturate(.6) brightness(.78)'; ctx.drawImage(base, ox, oy, mw, mh); ctx.filter = 'none'; }
  ctx.globalAlpha = 0.5; ctx.globalCompositeOperation = 'multiply'; ctx.drawImage(worldTint(s), ox, oy, mw, mh);
  ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
  if (zhouLayer) { ctx.globalAlpha = 0.45; ctx.drawImage(zhouLayer, ox, oy, mw, mh); ctx.globalAlpha = 1; }
  // 地圖四邊淡出，融進鏡面
  const fe = Math.max(4, mh * 0.08);
  for (const [x0, y0, x1, y1, rx, ry, rw, rh] of [[ox, oy, ox, oy + fe, ox, oy, mw, fe], [ox, oy + mh, ox, oy + mh - fe, ox, oy + mh - fe, mw, fe], [ox, oy, ox + fe, oy, ox, oy, fe, mh], [ox + mw, oy, ox + mw - fe, oy, ox + mw - fe, oy, fe, mh]]) {
    const g = ctx.createLinearGradient(x0, y0, x1, y1); g.addColorStop(0, 'rgba(26,37,51,1)'); g.addColorStop(1, 'rgba(26,37,51,0)');
    ctx.fillStyle = g; ctx.fillRect(rx, ry, rw, rh);
  }
  ctx.strokeStyle = '#8cc4ff'; ctx.lineWidth = Math.max(1.5, w / 120); ctx.shadowColor = 'rgba(0,0,0,.8)'; ctx.shadowBlur = 3;
  ctx.strokeRect(ox + view.x * k, oy + view.y * k, vw * k, vh * k); ctx.shadowBlur = 0;
  ctx.restore();
  ctx.drawImage(mirrorFrame(w, h), 0, 0);
}

// 地格資訊（給滑鼠停留卡片）
export function hexHere(s, x, y) {
  const qr = hexAt(x, y); if (!qr) return null;
  const [q, r] = qr; if (q < 0 || r < 0 || q >= HEX_COLS || r >= HEX_ROWS) return null;
  const h = hexes()[r * HEX_COLS + q];
  if (h.zhou === undefined) h.zhou = zhouAt(h.x, h.y);   // 州界固定，算一次就好
  return { ...h, owner: hexOwnerAt(s, q, r), center: hexCenter(q, r) };
}
