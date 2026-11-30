// 地形地圖：寫實地貌浮雕底圖、天下圖（州界、勢力）與州郡圖（六角地形、勢力格）。
// 底圖由 tools/gen_map.cjs 預先算好存成 img/map/relief.webp；讀不到時才在瀏覽器裡現算。
import { ALL_FACTIONS as FACTIONS, CITIES, MAP_W, MAP_H } from './data.js';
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

let relief = null, reliefLoading = false;
function reliefImage() {
  if (relief) return relief;
  if (!reliefLoading) {
    reliefLoading = true;
    const img = new Image();
    img.onload = () => { relief = img; };
    img.onerror = () => { relief = renderRelief(RW / 2, RH / 2, 1); };
    img.src = new URL('../img/map/relief.webp', import.meta.url).href;
  }
  return null;
}
export const reliefReady = () => !!reliefImage();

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
const ownerKey = s => s.cities.map(c => c.owner || '-').join(',');
const nearestCity = (s, x, y, max) => {
  let bd = max * max, bc = null;
  for (const c of s.cities) { if (c.kind === 'port') continue; const d = (c.x - x) ** 2 + (c.y - y) ** 2; if (d < bd) { bd = d; bc = c; } }
  return bc;
};
const wTint = { key: '', cv: null };
export function worldTint(s) {
  const key = ownerKey(s);
  if (wTint.key === key) return wTint.cv;
  const gw = MAP_W, gh = MAP_H, ids = FACTIONS.map(f => f.id);
  const own = new Int8Array(gw * gh).fill(-1);
  for (let y = 0; y < gh; y++) for (let x = 0; x < gw; x++) {
    if (isSea(x + 0.5, y + 0.5)) continue;
    const c = nearestCity(s, x + 0.5, y + 0.5, 30);
    if (c && c.owner) own[y * gw + x] = ids.indexOf(c.owner);
  }
  const fill = document.createElement('canvas'); fill.width = gw; fill.height = gh;
  const fc = fill.getContext('2d'), img = fc.createImageData(gw, gh);
  for (let i = 0; i < gw * gh; i++) {
    const o = own[i]; if (o < 0) continue;
    const col = facColor(ids[o]).match(/\w\w/g).map(h => parseInt(h, 16));
    const edge = [1, -1, gw, -gw].some(d => own[i + d] !== o);
    img.data[i * 4] = col[0]; img.data[i * 4 + 1] = col[1]; img.data[i * 4 + 2] = col[2]; img.data[i * 4 + 3] = edge ? 190 : 52;
  }
  fc.putImageData(img, 0, 0);
  const cv = wTint.cv || document.createElement('canvas'); cv.width = RW; cv.height = RH;
  const c = cv.getContext('2d'); c.clearRect(0, 0, RW, RH);
  c.imageSmoothingEnabled = true; c.filter = 'blur(2px)'; c.drawImage(fill, 0, 0, RW, RH); c.filter = 'none';
  wTint.key = key; wTint.cv = cv;
  return cv;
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
    const run = () => { buildDetail(season); detailPending = false; };
    (window.requestIdleCallback || (f => setTimeout(f, 30)))(run);
  }
  return detail;   // 季節更換時先用舊的
}

// ---------- 州郡圖：勢力格 ----------
const hTint = { key: '', cv: null, own: null };
function hexOwners(s) {
  const key = ownerKey(s);
  if (hTint.key === key) return hTint;
  const H = hexes(), own = new Array(H.length).fill(null);
  for (let i = 0; i < H.length; i++) { const h = H[i]; if (h.b === 'sea' || h.b === 'lake') continue; const c = nearestCity(s, h.x, h.y, 26); own[i] = c ? c.owner : null; }
  const cv = hTint.cv || document.createElement('canvas'); cv.width = RW; cv.height = RH;
  const c = cv.getContext('2d'); c.clearRect(0, 0, RW, RH);
  c.save(); c.scale(RK, RK);
  const fills = {}, edges = {};
  for (let i = 0; i < H.length; i++) {
    const o = own[i]; if (!o) continue;
    const h = H[i], f = fills[o] = fills[o] || new Path2D(), e = edges[o] = edges[o] || new Path2D();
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
  Object.assign(hTint, { key, cv, own });
  return hTint;
}
export const hexOwnerAt = (s, q, r) => { const t = hexOwners(s); return t.own[r * HEX_COLS + q] || null; };

// ---------- 季節色調 ----------
export const SEASON_WASH = ['rgba(150,200,120,.06)', 'rgba(60,140,60,.05)', 'rgba(210,150,50,.12)', 'rgba(225,232,240,.22)'];

// 0 = 天下圖，1 = 州郡圖（依縮放平滑切換）
export function regionBlend(z, zMin) {
  const t = (z / zMin - 1.55) / 0.5;
  return Math.max(0, Math.min(1, t));
}

// 主繪製：畫底圖與兩層地圖的疊層；呼叫前 ctx 為螢幕座標
export function drawTerrain(ctx, s, view, z, blend, noBorder = false) {
  const cw = ctx.canvas.width, ch = ctx.canvas.height;
  const sw = cw / z, sh = ch / z;
  ctx.fillStyle = '#1d3644'; ctx.fillRect(0, 0, cw, ch);
  const base = reliefImage();
  if (base) ctx.drawImage(base, view.x * base.width / MAP_W, view.y * base.height / MAP_H, sw * base.width / MAP_W, sh * base.height / MAP_H, 0, 0, cw, ch);
  ctx.fillStyle = SEASON_WASH[s.season] || 'transparent'; ctx.fillRect(0, 0, cw, ch);
  const src = (img, k) => [view.x * k, view.y * k, sw * k, sh * k, 0, 0, cw, ch];
  if (blend < 1) {
    ctx.globalAlpha = 1 - blend;
    ctx.drawImage(worldTint(s), ...src(null, RK));
    if (!noBorder) {
      if (!zhouLayer) buildZhou();
      ctx.drawImage(zhouLayer, ...src(null, RK));
    }
    ctx.globalAlpha = 1;
  }
  if (blend > 0) {
    ctx.globalAlpha = blend;
    const d = detailLayer(s.season);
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

// 小地圖：整張地圖縮圖＋勢力＋目前視窗
export function drawMinimap(ctx, s, view, vw, vh) {
  const w = ctx.canvas.width, h = ctx.canvas.height;
  ctx.fillStyle = '#1d3644'; ctx.fillRect(0, 0, w, h);
  const base = reliefImage();
  if (base) ctx.drawImage(base, 0, 0, w, h);
  ctx.globalAlpha = 0.8; ctx.drawImage(worldTint(s), 0, 0, w, h); ctx.globalAlpha = 1;
  if (zhouLayer) { ctx.globalAlpha = 0.6; ctx.drawImage(zhouLayer, 0, 0, w, h); ctx.globalAlpha = 1; }
  const k = w / MAP_W;
  ctx.strokeStyle = '#ffe2a0'; ctx.lineWidth = 2; ctx.shadowColor = 'rgba(0,0,0,.8)'; ctx.shadowBlur = 3;
  ctx.strokeRect(view.x * k, view.y * k, vw * k, vh * k); ctx.shadowBlur = 0;
}

// 地格資訊（給滑鼠停留卡片）
export function hexHere(s, x, y) {
  const qr = hexAt(x, y); if (!qr) return null;
  const [q, r] = qr; if (q < 0 || r < 0 || q >= HEX_COLS || r >= HEX_ROWS) return null;
  const h = hexes()[r * HEX_COLS + q];
  return { ...h, zhou: zhouAt(h.x, h.y), owner: hexOwnerAt(s, q, r), center: hexCenter(q, r) };
}
