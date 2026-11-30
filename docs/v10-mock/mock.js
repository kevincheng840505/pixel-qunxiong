// 改版樣張：天下圖（州）與州郡圖（六角地形）。只用來出設計截圖。
import { CITIES, EDGES, FACTIONS, MAP_W, MAP_H, LON0, LAT0, KX, KY } from '/js/data.js';
import { elevation, smooth, fbm, isSea, riverPaths, LAKES, hash } from '/js/geo.js';
// 畫面用的山脊起伏（只影響陰影，不影響規則）
function relief(x, y, e) { if (e < 0.3) return e; const rn = 1 - Math.abs(fbm(x * 5, y * 5, 61) * 2 - 1); const rn2 = 1 - Math.abs(fbm(x * 11, y * 11, 67) * 2 - 1); return e + (e - 0.3) * (rn * 0.9 + rn2 * 0.45); }

const lonOf = x => x / KX + LON0, latOf = y => LAT0 - y / KY;
const FC = Object.fromEntries(FACTIONS.map(f => [f.id, f]));
const OWN = { // 194 年左右的局勢（樣張用）
  cao: '陳留 濮陽 許昌 譙 白馬津 倉亭津', liu: '平原 小沛 下邳', sun: '長沙 豫章 柴桑 廬江 吳 會稽 秣陵 京口 句章港',
  yuans: '鄴 南皮 晉陽 上黨 井陘關 北海', yuanh: '宛 汝南 壽春 合肥 濡須口 廣陵', dong: '洛陽 長安 弘農 河東 虎牢關 潼關 武關 孟津',
  gong: '薊 北平', biao: '襄陽 江陵 江夏 夏口 江津 巴丘 武陵 零陵 桂陽 上庸 夷陵關',
};
const owner = {};
for (const [f, s] of Object.entries(OWN)) for (const n of s.split(' ')) owner[n] = f;

export const ZHOU = {
  幽州: '薊 北平', 冀州: '南皮 鄴 井陘關', 并州: '晉陽 上黨', 青州: '平原 北海 東萊港', 兗州: '濮陽 陳留 白馬津 倉亭津',
  司隸: '河東 洛陽 弘農 長安 虎牢關 潼關 孟津 武關 散關', 涼州: '安定 天水 武威', 豫州: '許昌 汝南 譙 小沛', 徐州: '下邳 廣陵',
  揚州: '壽春 廬江 柴桑 豫章 秣陵 吳 會稽 合肥 濡須口 京口 句章港', 荊州: '宛 襄陽 江陵 江夏 長沙 武陵 零陵 桂陽 上庸 夷陵關 江津 夏口 巴丘',
  益州: '漢中 成都 梓潼 江州 永安 陽平關 劍閣 越巂 建寧 永昌',
};
const zhouOf = {};
for (const [z, s] of Object.entries(ZHOU)) for (const n of s.split(' ')) zhouOf[n] = z;
const ZN = Object.keys(ZHOU);

// ---------- 地貌 ----------
export const BIOME = {
  sea: { n: '海', c: [38, 70, 88] }, lake: { n: '湖', c: [52, 98, 112] },
  steppe: { n: '草原', c: [150, 152, 88] }, desert: { n: '戈壁', c: [190, 164, 112] }, loess: { n: '黃土', c: [184, 150, 92] },
  plain: { n: '平原', c: [150, 160, 96] }, paddy: { n: '水田', c: [104, 148, 84] }, hill: { n: '丘陵', c: [136, 132, 80] },
  forest: { n: '森林', c: [62, 102, 58] }, jungle: { n: '瘴林', c: [44, 88, 56] }, marsh: { n: '沼澤', c: [84, 116, 96] },
  mountain: { n: '山地', c: [118, 102, 82] }, snow: { n: '雪嶺', c: [196, 196, 190] },
};
function inLake(x, y, pad = 0) {
  for (const L of LAKES) { const [lx, ly] = L.x, dx = (x - lx) / (L.rx + pad), dy = (y - ly) / (L.ry + pad * 0.8); if (dx * dx + dy * dy < 1) return true; }
  return false;
}
export function biomeAt(x, y, e = elevation(x, y)) {
  if (isSea(x, y)) return 'sea';
  if (inLake(x, y)) return 'lake';
  const lon = lonOf(x), lat = latOf(y);
  if (e > 9) return 'snow';
  if (e > 0.56) return 'mountain';
  if (lon < 104 && lat > 36.3) return 'desert';
  if (lat > 40.5 && lon < 119.5) return 'steppe';
  if (lon > 104 && lon < 111.6 && lat > 34.8 && lat < 39.8 && e > 0.24) return 'loess';
  if (inLake(x, y, 5) && e < 0.3) return 'marsh';
  if (e < 0.16 && y > 150 && smooth(x, y, 20, 91) > 0.6) return 'marsh';
  const f = smooth(x * 2, y * 2, 40, 83);
  if (lat < 27.2 && f > 0.42) return 'jungle';
  if (f > 0.7 && e <= 0.6) return 'forest';
  if (e > 0.36) return 'hill';
  return lat < 32.6 ? 'paddy' : 'plain';
}

function distToRivers(x, y) {
  let best = 1e9, w = 0;
  for (const r of riverPaths) {
    for (let i = 0; i < r.pts.length - 1; i++) {
      const [ax, ay] = r.pts[i], [bx, by] = r.pts[i + 1];
      const vx = bx - ax, vy = by - ay, l2 = vx * vx + vy * vy || 1;
      let t = ((x - ax) * vx + (y - ay) * vy) / l2; t = Math.max(0, Math.min(1, t));
      const d = Math.hypot(x - ax - vx * t, y - ay - vy * t);
      if (d < best) { best = d; w = r.w; }
    }
  }
  return [best, w];
}

// ---------- 共用：畫地形浮雕底圖 ----------
// 把 [x0,y0]-[x1,y1]（邏輯座標）畫到 w×h 的 canvas，回傳 canvas
function reliefLayer(x0, y0, x1, y1, w, h, opts = {}) {
  const gw = Math.ceil(w / (opts.step || 2)), gh = Math.ceil(h / (opts.step || 2));
  const E = new Float32Array((gw + 2) * (gh + 2)), V = new Float32Array((gw + 2) * (gh + 2));
  const sx = (x1 - x0) / gw, sy = (y1 - y0) / gh;
  for (let j = -1; j <= gh; j++) for (let i = -1; i <= gw; i++) { const X = x0 + (i + .5) * sx, Y = y0 + (j + .5) * sy, e = elevation(X, Y); E[(j + 1) * (gw + 2) + i + 1] = e; V[(j + 1) * (gw + 2) + i + 1] = relief(X, Y, e); }
  const cv = document.createElement('canvas'); cv.width = gw; cv.height = gh;
  const c = cv.getContext('2d'), img = c.createImageData(gw, gh);
  for (let j = 0; j < gh; j++) for (let i = 0; i < gw; i++) {
    const x = x0 + (i + .5) * sx, y = y0 + (j + .5) * sy, k = (j + 1) * (gw + 2) + i + 1;
    const e = E[k], b = biomeAt(x, y, e + (V[k] - e) * 0.35);
    let [r, g, bl] = BIOME[b].c;
    // 地勢陰影（西北光）
    const dzx = V[k + 1] - V[k - 1], dzy = V[k + gw + 2] - V[k - gw - 2];
    let sh = (-dzx - dzy) * (opts.shade || 26) / Math.max(sx, 0.3);
    if (b === 'sea') {
      const dd = smooth(x, y, 14, 5);
      const coast = [0, 1, 2, 3].some(q => !isSea(x + [3, -3, 0, 0][q], y + [0, 0, 3, -3][q]));
      r = 30 + dd * 12 + (coast ? 22 : 0); g = 62 + dd * 18 + (coast ? 30 : 0); bl = 80 + dd * 16 + (coast ? 22 : 0); sh = 0;
    } else if (b === 'lake') { sh = 0; }
    else {
      const n = smooth(x * 3, y * 3, 6, 13) - 0.5, n2 = (hash(i, j, 77) - 0.5) * 0.3;
      r += n * 22 + n2 * 6; g += n * 20 + n2 * 6; bl += n * 12 + n2 * 5;
      if (b === 'mountain' || b === 'snow') sh *= 1.6;
      if (b === 'mountain') { const t = Math.max(0, Math.min(1, (V[k] - 0.9) * 1.2)); r -= t * 30; g -= t * 28; bl -= t * 22; }
    }
    sh = Math.max(-80, Math.min(80, sh));
    const o = (j * gw + i) * 4;
    img.data[o] = r + sh; img.data[o + 1] = g + sh; img.data[o + 2] = bl + sh * 0.9; img.data[o + 3] = 255;
  }
  c.putImageData(img, 0, 0);
  const out = document.createElement('canvas'); out.width = w; out.height = h;
  const oc = out.getContext('2d'); oc.imageSmoothingQuality = 'high'; oc.drawImage(cv, 0, 0, w, h);
  return out;
}

function drawRivers(c, T, scale, alpha = 1) {
  c.save(); c.lineCap = 'round'; c.lineJoin = 'round';
  for (const r of riverPaths) {
    for (const [col, k] of [['rgba(30,60,70,.55)', 1.6], ['rgba(70,128,150,' + alpha + ')', 1], ['rgba(150,200,215,.35)', 0.35]]) {
      c.beginPath(); r.pts.forEach(([x, y], i) => { const [px, py] = T(x, y); i ? c.lineTo(px, py) : c.moveTo(px, py); });
      c.strokeStyle = col; c.lineWidth = Math.max(1, r.w * scale * k * 0.5); c.stroke();
    }
  }
  for (const L of LAKES) {
    const [px, py] = T(L.x[0], L.x[1]);
    c.beginPath(); c.ellipse(px, py, L.rx * scale, L.ry * scale, 0, 0, Math.PI * 2);
    c.fillStyle = 'rgba(56,104,120,.95)'; c.fill(); c.strokeStyle = 'rgba(160,200,200,.4)'; c.lineWidth = 2; c.stroke();
  }
  c.restore();
}

function banner(c, x, y, f, s = 1) {
  const col = f ? FC[f].color : '#9a8f7a', dk = f ? FC[f].dark : '#5a5040';
  c.save(); c.translate(x, y); c.scale(s, s);
  c.fillStyle = '#2a1d12'; c.fillRect(-1, -26, 2, 26);
  c.beginPath(); c.moveTo(1, -26); c.lineTo(15, -24); c.lineTo(12, -19); c.lineTo(15, -14); c.lineTo(1, -14); c.closePath();
  c.fillStyle = col; c.fill(); c.strokeStyle = dk; c.lineWidth = 1; c.stroke();
  c.restore();
}

function cityIcon(c, x, y, kind, size, f, s = 1) {
  c.save(); c.translate(x, y); c.scale(s, s);
  c.shadowColor = 'rgba(0,0,0,.45)'; c.shadowBlur = 6; c.shadowOffsetY = 3;
  if (kind === 'city') {
    const w = size === '大' ? 30 : size === '中' ? 24 : 18, h = w * 0.62;
    // 城牆（斜俯視）
    c.fillStyle = '#8c7b62'; c.fillRect(-w / 2, -h / 2, w, h);
    c.shadowColor = 'transparent';
    c.fillStyle = '#b9a684'; c.fillRect(-w / 2, -h / 2, w, 3);
    c.fillStyle = '#6a5a44'; c.fillRect(-w / 2, h / 2 - 3, w, 3);
    for (let i = -w / 2; i < w / 2; i += 4) { c.fillStyle = '#d2c19e'; c.fillRect(i, -h / 2 - 2, 2, 2); }
    // 角樓
    for (const [ax, ay] of [[-w / 2, -h / 2], [w / 2, -h / 2], [-w / 2, h / 2], [w / 2, h / 2]]) { c.fillStyle = '#5a4a36'; c.fillRect(ax - 2.5, ay - 3.5, 5, 5); c.fillStyle = '#7a2a1c'; c.fillRect(ax - 3, ay - 5, 6, 2); }
    // 城內屋頂
    c.fillStyle = '#3c3a3e';
    for (let k = 0; k < (size === '大' ? 7 : 4); k++) { const hx = (hash(k, w, 3) - .5) * (w - 9), hy = (hash(k, w, 4) - .5) * (h - 7); c.fillRect(hx - 3, hy - 1.5, 6, 3); }
    // 正殿
    c.fillStyle = '#2e2a2a'; c.beginPath(); c.moveTo(-6, -1); c.lineTo(0, -6); c.lineTo(6, -1); c.closePath(); c.fill();
    c.fillStyle = '#8a3a22'; c.fillRect(-4, -1, 8, 4);
    banner(c, w / 2 - 2, -h / 2 - 2, f, 0.8);
  } else if (kind === 'pass') {
    c.fillStyle = '#7d6c56'; c.fillRect(-14, -6, 28, 10); c.shadowColor = 'transparent';
    c.fillStyle = '#c0ad88'; c.fillRect(-14, -6, 28, 2);
    c.fillStyle = '#2a2018'; c.fillRect(-3, -1, 6, 5);
    c.fillStyle = '#5a4634'; c.fillRect(-8, -14, 16, 8); c.fillStyle = '#2e2a2a'; c.beginPath(); c.moveTo(-11, -13); c.lineTo(0, -19); c.lineTo(11, -13); c.closePath(); c.fill();
    banner(c, 12, -6, f, 0.7);
  } else {
    c.fillStyle = '#6a5038'; c.fillRect(-12, -2, 24, 5); c.shadowColor = 'transparent';
    for (let i = -10; i <= 10; i += 5) { c.fillStyle = '#3a2a1c'; c.fillRect(i, 3, 1.5, 4); }
    c.fillStyle = '#4a3624'; c.beginPath(); c.moveTo(-10, -4); c.quadraticCurveTo(0, 2, 10, -4); c.lineTo(8, -1); c.lineTo(-8, -1); c.closePath(); c.fill();
    c.fillStyle = '#e8dcc0'; c.beginPath(); c.moveTo(0, -16); c.lineTo(0, -4); c.lineTo(7, -6); c.closePath(); c.fill();
    banner(c, 12, -1, f, 0.6);
  }
  c.restore();
}

function label(c, x, y, txt, f, s = 1, big = false) {
  c.save(); c.font = `${big ? 700 : 600} ${Math.round((big ? 15 : 12) * s)}px "Noto Serif CJK TC","Noto Serif TC",serif`;
  const w = c.measureText(txt).width + 10 * s, h = (big ? 20 : 16) * s;
  c.fillStyle = 'rgba(24,18,12,.78)'; c.fillRect(x - w / 2, y, w, h);
  c.fillStyle = f ? FC[f].color : '#9a8f7a'; c.fillRect(x - w / 2, y, 3 * s, h);
  c.strokeStyle = 'rgba(214,180,110,.55)'; c.lineWidth = 1; c.strokeRect(x - w / 2 + .5, y + .5, w - 1, h - 1);
  c.fillStyle = '#f1e4c4'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(txt, x + 1.5 * s, y + h / 2 + 1);
  c.restore();
}

function army(c, x, y, f, n, gen, s = 1) {
  c.save(); c.translate(x, y); c.scale(s, s);
  c.shadowColor = 'rgba(0,0,0,.5)'; c.shadowBlur = 8; c.shadowOffsetY = 3;
  c.beginPath(); c.arc(0, 0, 15, 0, Math.PI * 2); c.fillStyle = FC[f].dark; c.fill();
  c.shadowColor = 'transparent';
  c.lineWidth = 3; c.strokeStyle = '#d9b46a'; c.stroke();
  c.beginPath(); c.arc(0, 0, 11, 0, Math.PI * 2); c.fillStyle = FC[f].color; c.fill();
  c.fillStyle = '#fff6dc'; c.font = '700 13px "Noto Serif CJK TC",serif'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(gen[0], 0, 1);
  c.fillStyle = 'rgba(20,14,10,.85)'; c.fillRect(-20, 17, 40, 12);
  c.fillStyle = '#f0d9a0'; c.font = '600 10px sans-serif'; c.fillText(n, 0, 23.5);
  c.restore();
}

// ================= 天下圖 =================
export function renderWorld(cv) {
  const W = cv.width, H = cv.height, c = cv.getContext('2d');
  // 視窗：整張 480×300，略為內縮
  const vx0 = 6, vy0 = 0, vx1 = 474, vy1 = 296;
  const sc = Math.min(W / (vx1 - vx0), H / (vy1 - vy0));
  const ox = (W - (vx1 - vx0) * sc) / 2, oy = (H - (vy1 - vy0) * sc) / 2;
  const T = (x, y) => [ox + (x - vx0) * sc, oy + (y - vy0) * sc];
  c.fillStyle = '#1d3644'; c.fillRect(0, 0, W, H);
  c.drawImage(reliefLayer(vx0, vy0, vx1, vy1, (vx1 - vx0) * sc, (vy1 - vy0) * sc, { step: 1.5, shade: 30 }), ox, oy);
  drawRivers(c, T, sc * 0.55);

  // 州界（以最近據點劃分，含雜訊）
  const nodes = CITIES.filter(n => zhouOf[n.name]);
  const gs = 2, gw = Math.ceil(W / gs), gh = Math.ceil(H / gs);
  const Z = new Int8Array(gw * gh).fill(-1), F = new Int8Array(gw * gh).fill(-1);
  const FL = Object.keys(FC);
  for (let j = 0; j < gh; j++) for (let i = 0; i < gw; i++) {
    const x = vx0 + (i * gs - ox) / sc, y = vy0 + (j * gs - oy) / sc;
    if (x < 0 || y < 0 || x > MAP_W || y > MAP_H || isSea(x, y)) continue;
    const jx = x + (smooth(x, y, 9, 4) - .5) * 14, jy = y + (smooth(x, y, 9, 8) - .5) * 14;
    let best = 1e9, bn = null;
    for (const n of nodes) { const d = (n.x - jx) ** 2 + (n.y - jy) ** 2 * 1.2; if (d < best) { best = d; bn = n; } }
    if (best > 70 * 70) continue;
    Z[j * gw + i] = ZN.indexOf(zhouOf[bn.name]);
    F[j * gw + i] = owner[bn.name] ? FL.indexOf(owner[bn.name]) : -1;
  }
  // 勢力淡染
  const tint = document.createElement('canvas'); tint.width = gw; tint.height = gh;
  const tc = tint.getContext('2d'), ti = tc.createImageData(gw, gh);
  const hex2 = h => [1, 3, 5].map(k => parseInt(h.slice(k, k + 2), 16));
  for (let k = 0; k < gw * gh; k++) {
    if (F[k] < 0) continue;
    const [r, g, b] = hex2(FC[FL[F[k]]].color);
    const i = k % gw, j = (k / gw) | 0;
    const edge = [1, -1, gw, -gw].some(d => F[k + d] !== F[k]);
    ti.data[k * 4] = r; ti.data[k * 4 + 1] = g; ti.data[k * 4 + 2] = b; ti.data[k * 4 + 3] = edge ? 200 : 46;
  }
  tc.putImageData(ti, 0, 0);
  c.imageSmoothingEnabled = true; c.drawImage(tint, 0, 0, gw * gs, gh * gs);
  // 州界線
  c.fillStyle = 'rgba(250,232,180,.9)';
  for (let j = 1; j < gh - 1; j++) for (let i = 1; i < gw - 1; i++) {
    const k = j * gw + i; if (Z[k] < 0) continue;
    if ((Z[k + 1] >= 0 && Z[k + 1] !== Z[k]) || (Z[k + gw] >= 0 && Z[k + gw] !== Z[k])) {
      if (((i + j) >> 1) % 3 === 2) continue;
      c.fillRect(i * gs - .5, j * gs - .5, 2.2, 2.2);
    }
  }
  // 選取中的州（荊州）外框發光
  const sel = ZN.indexOf('荊州');
  c.save(); c.shadowColor = 'rgba(255,214,120,.95)'; c.shadowBlur = 10; c.fillStyle = 'rgba(255,220,140,1)';
  for (let j = 1; j < gh - 1; j++) for (let i = 1; i < gw - 1; i++) {
    const k = j * gw + i; if (Z[k] !== sel) continue;
    if ([1, -1, gw, -gw].some(d => Z[k + d] !== sel)) c.fillRect(i * gs - 1, j * gs - 1, 3, 3);
  }
  c.restore();

  // 道路
  c.save(); c.setLineDash([5, 4]); c.strokeStyle = 'rgba(70,46,24,.55)'; c.lineWidth = 1.6;
  for (const [ea, eb, et] of EDGES) { if (et === 'water') continue; const A = CITIES[ea - 1], B = CITIES[eb - 1]; if (!A || !B) continue; const [ax, ay] = T(A.x, A.y), [bx, by] = T(B.x, B.y); c.beginPath(); c.moveTo(ax, ay); c.lineTo(bx, by); c.stroke(); }
  c.restore();

  // 州名
  const zc = {};
  for (const n of nodes) { const z = zhouOf[n.name]; (zc[z] = zc[z] || []).push(n); }
  const ZOFF = { 揚州: [10, 16], 荊州: [-6, 10], 益州: [-16, 6], 司隸: [-8, -14], 冀州: [-6, -6], 涼州: [0, -14], 青州: [8, -6], 幽州: [0, -10] };
  c.save(); c.textAlign = 'center'; c.textBaseline = 'middle';
  for (const [z, ns] of Object.entries(zc)) {
    let [x, y] = [ns.reduce((a, n) => a + n.x, 0) / ns.length, ns.reduce((a, n) => a + n.y, 0) / ns.length];
    const o = ZOFF[z] || [0, 0]; const [px, py] = T(x + o[0], y + o[1]);
    c.font = `700 ${z === '荊州' ? 40 : 32}px "Noto Serif CJK TC",serif`;
    c.lineWidth = 6; c.strokeStyle = 'rgba(30,20,10,.55)'; c.strokeText(z.split('').join(' '), px, py);
    c.fillStyle = z === '荊州' ? '#ffe2a0' : 'rgba(250,238,210,.92)'; c.fillText(z.split('').join(' '), px, py);
  }
  c.restore();

  // 主要城池（天下圖只顯示大城與關隘）
  for (const n of CITIES) {
    if (!(n.kind === 'pass' || n.size === '大' || n.size === '中')) continue;
    const [px, py] = T(n.x, n.y);
    cityIcon(c, px, py, n.kind, n.size, owner[n.name], n.size === '大' ? 1.0 : 0.8);
    if (n.size === '大' || n.kind === 'pass') label(c, px, py + 11, n.name, owner[n.name], 0.95);
  }
  // 行軍中的大軍（天下圖以箭頭顯示）
  const arrow = (from, to, f, n, gen) => {
    const A = CITIES.find(q => q.name === from), B = CITIES.find(q => q.name === to);
    const [ax, ay] = T(A.x, A.y), [bx, by] = T(B.x, B.y);
    const mx = ax + (bx - ax) * .55, my = ay + (by - ay) * .55;
    c.save(); c.strokeStyle = FC[f].color; c.lineWidth = 5; c.lineCap = 'round'; c.shadowColor = FC[f].color; c.shadowBlur = 10;
    c.beginPath(); c.moveTo(ax, ay); c.lineTo(mx, my); c.stroke();
    const an = Math.atan2(by - ay, bx - ax); c.translate(mx, my); c.rotate(an); c.fillStyle = FC[f].color;
    c.beginPath(); c.moveTo(12, 0); c.lineTo(-4, -9); c.lineTo(-4, 9); c.closePath(); c.fill(); c.restore();
    army(c, ax + (bx - ax) * .3, ay + (by - ay) * .3, f, n, gen, 0.85);
  };
  arrow('宛', '襄陽', 'yuanh', '18,000', '紀');
  arrow('長沙', '江夏', 'sun', '12,000', '孫');
  arrow('洛陽', '虎牢關', 'dong', '30,000', '呂');
  return T;
}

// ================= 州郡圖（荊州） =================
export function renderRegion(cv, opts = {}) {
  const W = cv.width, H = cv.height, c = cv.getContext('2d');
  // 視窗中心：襄陽與江陵之間
  const cx = opts.cx ?? 213, cy = opts.cy ?? 182, sc = opts.scale ?? 10.5;
  const vx0 = cx - W / 2 / sc, vy0 = cy - H / 2 / sc, vx1 = cx + W / 2 / sc, vy1 = cy + H / 2 / sc;
  const T = (x, y) => [(x - vx0) * sc, (y - vy0) * sc];
  c.drawImage(reliefLayer(vx0, vy0, vx1, vy1, W, H, { step: 2, shade: 3.2 }), 0, 0);
  drawRivers(c, T, sc * 0.55);

  // 六角格
  const R = opts.hex ?? 22, hw = Math.sqrt(3) * R, rh = 1.5 * R;
  const hexes = [];
  for (let r = -1; r * rh < H + R; r++) for (let q = -1; q * hw < W + hw; q++) {
    const px = q * hw + (r & 1 ? hw / 2 : 0), py = r * rh;
    const x = vx0 + px / sc, y = vy0 + py / sc;
    const e0 = elevation(x, y); let b = biomeAt(x, y, e0 + (relief(x, y, e0) - e0) * 0.35);
    const [dr, rw] = distToRivers(x, y);
    const river = dr < rw * 0.5 + 0.5 && b !== 'lake' && b !== 'sea';
    hexes.push({ q, r, px, py, x, y, b, river });
  }
  const hexPath = (px, py, rr = R) => { c.beginPath(); for (let k = 0; k < 6; k++) { const a = Math.PI / 6 + k * Math.PI / 3; c.lineTo(px + rr * Math.cos(a), py + rr * Math.sin(a)); } c.closePath(); };

  // 地形裝飾（樹、山、蘆葦、稻田）
  for (const h of hexes) {
    const { px, py, b } = h, rnd = k => hash(h.q, h.r, k);
    if (b === 'forest' || b === 'jungle') {
      for (let k = 0; k < 6; k++) {
        const tx = px + (rnd(k) - .5) * R * 1.3, ty = py + (rnd(k + 9) - .5) * R * 1.1, s = 4 + rnd(k + 20) * 3;
        c.fillStyle = 'rgba(10,20,10,.35)'; c.beginPath(); c.ellipse(tx + 2, ty + s * .9, s * .9, s * .35, 0, 0, 7); c.fill();
        c.fillStyle = b === 'jungle' ? '#21452c' : '#2c4c2a'; c.beginPath(); c.arc(tx, ty, s, 0, 7); c.fill();
        c.fillStyle = b === 'jungle' ? '#3a6e40' : '#4f7a3c'; c.beginPath(); c.arc(tx - s * .3, ty - s * .3, s * .6, 0, 7); c.fill();
      }
    } else if (b === 'mountain' || b === 'snow') {
      const n = 1 + (rnd(1) > .5);
      for (let k = 0; k < n; k++) {
        const tx = px + (rnd(k + 3) - .5) * R * .9, ty = py + 6 + (rnd(k + 5) - .5) * R * .5, s = 13 + rnd(k + 7) * 7;
        c.fillStyle = 'rgba(0,0,0,.25)'; c.beginPath(); c.ellipse(tx + 3, ty + 1, s * .9, s * .25, 0, 0, 7); c.fill();
        c.fillStyle = '#5d4c3c'; c.beginPath(); c.moveTo(tx - s, ty); c.lineTo(tx, ty - s * 1.1); c.lineTo(tx + s, ty); c.closePath(); c.fill();
        c.fillStyle = '#94806a'; c.beginPath(); c.moveTo(tx - s, ty); c.lineTo(tx, ty - s * 1.1); c.lineTo(tx - s * .1, ty); c.closePath(); c.fill();
        c.fillStyle = '#e6e2d6'; c.beginPath(); c.moveTo(tx - s * .28, ty - s * .8); c.lineTo(tx, ty - s * 1.1); c.lineTo(tx + s * .28, ty - s * .8); c.lineTo(tx + s * .05, ty - s * .72); c.closePath(); c.fill();
      }
    } else if (b === 'hill') {
      for (let k = 0; k < 2; k++) {
        const tx = px + (rnd(k + 3) - .5) * R, ty = py + (rnd(k + 5) - .3) * R * .6, s = 8 + rnd(k) * 4;
        c.fillStyle = '#6e6a40'; c.beginPath(); c.ellipse(tx, ty, s, s * .55, 0, Math.PI, 0); c.fill();
        c.fillStyle = '#9a9356'; c.beginPath(); c.ellipse(tx - s * .25, ty - 1, s * .55, s * .38, 0, Math.PI, 0); c.fill();
      }
    } else if (b === 'marsh') {
      c.strokeStyle = 'rgba(40,60,40,.7)'; c.lineWidth = 1.2;
      for (let k = 0; k < 9; k++) { const tx = px + (rnd(k) - .5) * R * 1.4, ty = py + (rnd(k + 11) - .5) * R * 1.1; c.beginPath(); c.moveTo(tx, ty); c.lineTo(tx - 1.5, ty - 6); c.moveTo(tx, ty); c.lineTo(tx + 2, ty - 5); c.stroke(); }
      c.fillStyle = 'rgba(90,140,150,.45)'; c.beginPath(); c.ellipse(px + 3, py + 5, 7, 3, 0, 0, 7); c.fill();
    } else if (b === 'paddy' || b === 'plain') {
      c.save(); hexPath(px, py, R * .8); c.clip();
      c.strokeStyle = b === 'paddy' ? 'rgba(170,210,190,.22)' : 'rgba(80,60,30,.16)'; c.lineWidth = 1;
      const a = rnd(2) * Math.PI;
      for (let k = -4; k <= 4; k++) { c.beginPath(); c.moveTo(px + Math.cos(a) * -R + Math.cos(a + 1.57) * k * 5, py + Math.sin(a) * -R + Math.sin(a + 1.57) * k * 5); c.lineTo(px + Math.cos(a) * R + Math.cos(a + 1.57) * k * 5, py + Math.sin(a) * R + Math.sin(a + 1.57) * k * 5); c.stroke(); }
      c.restore();
    }
  }
  // 六角格線
  c.strokeStyle = 'rgba(255,245,215,.13)'; c.lineWidth = 1;
  for (const h of hexes) { hexPath(h.px, h.py); c.stroke(); }

  // 勢力範圍：每格歸最近據點
  const byKey = new Map(hexes.map(h => [h.q + ',' + h.r, h]));
  for (const h of hexes) {
    if (h.b === 'lake' || h.b === 'sea') continue;
    let bd = 1e9, bn = null; for (const n of CITIES) { const d = (n.x - h.x) ** 2 + (n.y - h.y) ** 2; if (d < bd) { bd = d; bn = n; } }
    h.own = bd < 26 * 26 ? owner[bn.name] || null : null;
    if (h.own) { hexPath(h.px, h.py); c.fillStyle = FC[h.own].color + '22'; c.fill(); }
  }
  c.lineCap = 'round';
  for (const h of hexes) {
    if (!h.own) continue;
    for (let k = 0; k < 6; k++) {
      const a = (60 + 60 * k) * Math.PI / 180, nx = h.px + hw * Math.cos(a), ny = h.py + hw * Math.sin(a);
      const rr = Math.round(ny / rh), qq = Math.round((nx - (rr & 1 ? hw / 2 : 0)) / hw), nb = byKey.get(qq + ',' + rr);
      if (nb && nb.own === h.own) continue;
      const a0 = Math.PI / 6 + k * Math.PI / 3, a1 = a0 + Math.PI / 3, ins = R - 2.5;
      c.strokeStyle = FC[h.own].color; c.lineWidth = 3; c.globalAlpha = .9;
      c.beginPath(); c.moveTo(h.px + ins * Math.cos(a0), h.py + ins * Math.sin(a0)); c.lineTo(h.px + ins * Math.cos(a1), h.py + ins * Math.sin(a1)); c.stroke(); c.globalAlpha = 1;
    }
  }
  // 道路（依地形著色）
  const RC = { plain: '#c9a66a', paddy: '#c9a66a', hill: '#c09050', forest: '#b08a50', jungle: '#b08a50', marsh: '#9aa8a0', mountain: '#b05a3a', snow: '#b05a3a', loess: '#c9a66a', lake: '#8ab' };
  for (const [ea, eb, et] of EDGES) {
    const e = { a: ea, b: eb, water: et === 'water' };
    const A = CITIES[ea - 1], B = CITIES[eb - 1]; if (!A || !B) continue;
    const [ax, ay] = T(A.x, A.y), [bx, by] = T(B.x, B.y);
    if (Math.max(ax, bx) < -50 || Math.min(ax, bx) > W + 50 || Math.max(ay, by) < -50 || Math.min(ay, by) > H + 50) continue;
    if (e.water) {
      c.save(); c.setLineDash([2, 7]); c.lineCap = 'round'; c.strokeStyle = 'rgba(220,240,250,.7)'; c.lineWidth = 3; c.beginPath(); c.moveTo(ax, ay); c.lineTo(bx, by); c.stroke(); c.restore();
      continue;
    }
    const n = Math.ceil(Math.hypot(bx - ax, by - ay) / 10);
    c.lineCap = 'round';
    for (let i = 0; i < n; i++) {
      const t0 = i / n, t1 = (i + 1) / n, wob = t => Math.sin(t * Math.PI) * 10 * (hash(e.a, e.b, 1) - .5);
      const nx = -(by - ay), ny = bx - ax, nl = Math.hypot(nx, ny);
      const P = t => [ax + (bx - ax) * t + nx / nl * wob(t), ay + (by - ay) * t + ny / nl * wob(t)];
      const [x0, y0] = P(t0), [x1, y1] = P(t1);
      const b = biomeAt(vx0 + (x0 + x1) / 2 / sc, vy0 + (y0 + y1) / 2 / sc);
      c.strokeStyle = 'rgba(40,26,14,.55)'; c.lineWidth = 6; c.beginPath(); c.moveTo(x0, y0); c.lineTo(x1, y1); c.stroke();
      c.strokeStyle = RC[b] || '#c9a66a'; c.lineWidth = 3; c.beginPath(); c.moveTo(x0, y0); c.lineTo(x1, y1); c.stroke();
    }
  }

  // 行軍預覽：宛 → 襄陽（逐格顯示花費）
  const path = opts.path;
  if (path) {
    c.save();
    for (const [i, [q, r]] of path.entries()) {
      const h = hexes.find(o => o.q === q && o.r === r); if (!h) continue;
      hexPath(h.px, h.py, R - 2); c.fillStyle = 'rgba(255,214,120,.18)'; c.fill(); c.strokeStyle = 'rgba(255,214,120,.9)'; c.lineWidth = 2; c.stroke();
    }
    c.restore();
  }
  // 據點
  for (const n of CITIES) {
    const [px, py] = T(n.x, n.y); if (px < -40 || py < -40 || px > W + 40 || py > H + 40) continue;
    // 城池佔據的格子加底
    hexPath(px, py, R * 1.05); c.fillStyle = 'rgba(30,20,12,.35)'; c.fill();
    if (owner[n.name]) { c.strokeStyle = FC[owner[n.name]].color; c.lineWidth = 3; c.stroke(); }
    cityIcon(c, px, py, n.kind, n.size, owner[n.name], n.kind === 'city' ? (n.size === '大' ? 1.7 : 1.4) : 1.3);
    label(c, px, py + (n.kind === 'city' ? 18 : 14), n.name, owner[n.name], 1.05, n.size === '大');
  }
  // 部隊
  for (const a of opts.armies || []) { const [px, py] = T(a.x, a.y); army(c, px, py, a.f, a.n, a.g, a.s || 1.05); }
  return { T, hexes, R, hexPath, sc, vx0, vy0 };
}
