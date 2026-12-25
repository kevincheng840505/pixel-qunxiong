// 寫實戰場：逐像素繪製的地表（地形混合、高度光影、季節）、漢代夯土城垣與六角格棋盤。
import { COLS, ROWS, tileAt, gateOpen, key } from './tactics.js';
import { facColor, facDark } from './art.js';

export const HR = 26;                       // 六角格半徑（邏輯像素）
export const HW = Math.sqrt(3) * HR;        // 六角格寬
export const BW = Math.ceil(HW * (COLS + 0.5)), BH = Math.ceil(HR * 1.5 * (ROWS - 1) + HR * 2);
export const SCALE = 2;

export function hexCenter(q, r) {
  return { x: HW * (q + 0.5 * (r & 1)) + HW / 2, y: HR + HR * 1.5 * r };
}
export function pixelToHex(x, y) {
  let best = null, bd = 1e9;
  const r0 = Math.round((y - HR) / (HR * 1.5));
  for (let r = r0 - 1; r <= r0 + 1; r++) for (let q = -1; q <= COLS; q++) {
    if (r < 0 || r >= ROWS || q < 0 || q >= COLS) continue;
    const c = hexCenter(q, r); const d = (c.x - x) ** 2 + (c.y - y) ** 2;
    if (d < bd) { bd = d; best = { q, r }; }
  }
  return bd < HR * HR * 1.1 ? best : null;
}

function hexPath(ctx, x, y, rad = HR) {
  ctx.beginPath();
  for (let i = 0; i < 6; i++) {
    const a = Math.PI / 180 * (60 * i - 30);
    const px = x + rad * Math.cos(a), py = y + rad * Math.sin(a);
    i ? ctx.lineTo(px, py) : ctx.moveTo(px, py);
  }
  ctx.closePath();
}

function hrand(a, b, c = 0) {
  let h = (a * 374761393 + b * 668265263 + c * 2246822519) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
const ink = a => `rgba(28,24,20,${a})`;

// ---------- 寫實地表：逐像素繪製（地形混合、高度光影、季節色調） ----------
function vnoise(x, y, seed) {
  const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
  const a = hrand(xi, yi, seed), b = hrand(xi + 1, yi, seed), c = hrand(xi, yi + 1, seed), d = hrand(xi + 1, yi + 1, seed);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
function fbm(x, y, seed, oct = 3) {
  let s = 0, a = 0.5, f = 1;
  for (let i = 0; i < oct; i++) { s += vnoise(x * f, y * f, seed + i * 17) * a; a *= 0.5; f *= 2.03; }
  return s / (1 - Math.pow(0.5, oct));
}
// 地形底色（夏）與冬色；h 高度，rough 細部起伏
const GROUND = {
  plain:    { c: [104, 116, 70],  c2: [136, 124, 82],  w: [196, 200, 204], h: 0,    rough: 0.08 },
  forest:   { c: [58, 78, 44],    c2: [74, 86, 52],    w: [184, 190, 194], h: 0.1,  rough: 0.12 },
  hill:     { c: [118, 112, 74],  c2: [140, 120, 84],  w: [200, 204, 208], h: 0.7,  rough: 0.3 },
  mountain: { c: [104, 98, 88],   c2: [128, 118, 102], w: [214, 218, 224], h: 1.9,  rough: 0.9 },
  river:    { c: [44, 78, 92],    c2: [52, 90, 104],   w: [70, 96, 112],   h: -0.3, rough: 0 },
  inner:    { c: [128, 112, 88],  c2: [146, 128, 100], w: [186, 186, 188], h: 0.05, rough: 0.02 },
  keep:     { c: [128, 112, 88],  c2: [146, 128, 100], w: [186, 186, 188], h: 0.05, rough: 0.02 },
  wall:     { c: [116, 100, 78],  c2: [130, 112, 88],  w: [180, 180, 184], h: 0.05, rough: 0.02 },
  gate:     { c: [116, 100, 78],  c2: [130, 112, 88],  w: [180, 180, 184], h: 0.05, rough: 0.02 },
};
function nearestHex(x, y) {
  const r0 = Math.round((y - HR) / (HR * 1.5));
  let best = null, bd = 1e9;
  for (let r = r0 - 1; r <= r0 + 1; r++) {
    if (r < 0 || r >= ROWS) continue;
    const q0 = Math.round((x - HW / 2) / HW - 0.5 * (r & 1));
    for (let q = q0 - 1; q <= q0 + 1; q++) {
      if (q < 0 || q >= COLS) continue;
      const c = hexCenter(q, r), d = (c.x - x) ** 2 + (c.y - y) ** 2;
      if (d < bd) { bd = d; best = r * COLS + q; }
    }
  }
  return best;
}
function blur2(arr, W, H, R) {
  const tmp = new Float32Array(arr.length);
  for (let pass = 0; pass < 2; pass++) {
    for (let y = 0; y < H; y++) { const row = y * W; let acc = arr[row] * (2 * R + 1); for (let x = -R; x < W; x++) { acc += arr[row + Math.min(W - 1, x + R)]; acc -= arr[row + Math.max(0, x - R - 1)]; if (x >= 0) tmp[row + x] = acc / (2 * R + 1); } }
    for (let x = 0; x < W; x++) { let acc = tmp[x] * (2 * R + 1); for (let y = -R; y < H; y++) { acc += tmp[Math.min(H - 1, y + R) * W + x]; acc -= tmp[Math.max(0, y - R - 1) * W + x]; if (y >= 0) arr[y * W + x] = acc / (2 * R + 1); } }
  }
}
function groundLayer(b) {
  const GS = 1;   // 地表以 1 倍解析度計算，再平滑放大（手機也快）
  const W = BW * GS, H = BH * GS, N = W * H;
  const seed = (b.cityId || 0) * 13 + (b.tiles.length ? b.tiles[0].q : 0) + 7;
  const winter = !!b.winter;
  const tIdx = new Int16Array(N), hgt = new Float32Array(N);
  // 1) 以扭曲座標找最近的格子，邊界呈自然交錯
  for (let py = 0; py < H; py++) for (let px = 0; px < W; px++) {
    const x = px / GS, y = py / GS;
    const wx = x + (fbm(x / 26, y / 26, 3, 2) - 0.5) * 34 + (vnoise(x / 7, y / 7, 4) - 0.5) * 16, wy = y + (fbm(x / 26, y / 26, 9, 2) - 0.5) * 34 + (vnoise(x / 7, y / 7, 10) - 0.5) * 16;
    const i = py * W + px, ti = nearestHex(Math.max(0, Math.min(BW, wx)), Math.max(0, Math.min(BH, wy)));
    tIdx[i] = ti;
    const t = b.tiles[ti].t;
    // 城牆與城內不扭曲，保持方正
    if (t === 'wall' || t === 'gate' || t === 'inner' || t === 'keep') { const ti2 = nearestHex(x, y), t2 = b.tiles[ti2].t; if (t2 === 'wall' || t2 === 'gate' || t2 === 'inner' || t2 === 'keep') tIdx[i] = ti2; }
    hgt[i] = GROUND[b.tiles[tIdx[i]].t].h;
  }
  // 2) 高度圖與水域平滑（兩次分離式盒狀模糊）
  const wat = new Float32Array(N);
  for (let py = 0; py < H; py++) for (let px = 0; px < W; px++) wat[py * W + px] = b.tiles[nearestHex(px / GS, py / GS)].t === 'river' ? 1 : 0;
  blur2(hgt, W, H, 9 * GS); blur2(wat, W, H, 8 * GS);
  // 3) 加上細部起伏（山地崎嶇）
  for (let py = 0; py < H; py++) for (let px = 0; px < W; px++) {
    const i = py * W + px, x = px / GS, y = py / GS, g = GROUND[b.tiles[tIdx[i]].t];
    const ridge = 1 - Math.abs(fbm(x / 14, y / 14, 21, 3) * 2 - 1);
    hgt[i] += (fbm(x / 14, y / 14, 31, 3) - 0.5) * (0.04 + g.rough * 0.3) + ridge * ridge * Math.max(0, hgt[i]) * 0.9 * (g.rough > 0.5 ? 1 : 0.3);
  }
  // 4) 上色與光影（光源左上）
  const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
  const c = cv.getContext('2d'), img = c.createImageData(W, H), d = img.data;
  for (let py = 0; py < H; py++) for (let px = 0; px < W; px++) {
    const i = py * W + px, x = px / GS, y = py / GS;
    let t = b.tiles[tIdx[i]].t;
    const wv = wat[i] + (vnoise(x / 5, y / 5, 61) - 0.5) * 0.16 + (vnoise(x / 13, y / 13, 62) - 0.5) * 0.3;
    if (wv > 0.5) t = 'river'; else if (t === 'river') t = 'plain';
    const g = GROUND[t];
    const hx = hgt[i + (px < W - 1 ? 1 : 0)] - hgt[i - (px > 0 ? 1 : 0)], hy = hgt[i + (py < H - 1 ? W : 0)] - hgt[i - (py > 0 ? W : 0)];
    let shade = 1 + (hx + hy) * 8 * GS * (t === 'river' ? 0.2 : 1);
    shade = Math.max(0.45, Math.min(1.45, shade));
    const n = fbm(x / 16, y / 16, 41, 3), n2 = fbm(x / 3, y / 3, 51, 2);
    let r = g.c[0] + (g.c2[0] - g.c[0]) * n, gg = g.c[1] + (g.c2[1] - g.c[1]) * n, bb = g.c[2] + (g.c2[2] - g.c[2]) * n;
    if (winter && t !== 'river') { const k = t === 'mountain' ? Math.min(1, 0.4 + hgt[i] * 0.4) : 0.55 + n * 0.3; r += (g.w[0] - r) * k; gg += (g.w[1] - gg) * k; bb += (g.w[2] - bb) * k; }
    else if (t === 'mountain' && hgt[i] > 1.5) { const k = Math.min(0.45, (hgt[i] - 1.5) * 0.6); r += (168 - r) * k; gg += (164 - gg) * k; bb += (156 - bb) * k; }
    if (t === 'river') { const deep = Math.min(1, (wv - 0.5) * 3); r *= 1.25 - deep * 0.3; gg *= 1.2 - deep * 0.25; bb *= 1.15 - deep * 0.2; }
    else if (wv > 0.36) { const k = (wv - 0.36) / 0.14 * 0.6; r += (150 - r) * k; gg += (138 - gg) * k; bb += (104 - bb) * k; }
    const grain = 0.9 + n2 * 0.2;
    d[i * 4] = Math.min(255, r * shade * grain); d[i * 4 + 1] = Math.min(255, gg * shade * grain); d[i * 4 + 2] = Math.min(255, bb * shade * grain); d[i * 4 + 3] = 255;
  }
  c.putImageData(img, 0, 0);
  const out = document.createElement('canvas'); out.width = BW * SCALE; out.height = BH * SCALE;
  const oc = out.getContext('2d'); oc.imageSmoothingEnabled = true; oc.imageSmoothingQuality = 'high';
  oc.drawImage(cv, 0, 0, out.width, out.height);
  return out;
}

// ---------- 地物 ----------
function shadowBlob(c, x, y, rx, ry, a = 0.35) {
  c.fillStyle = `rgba(10,12,8,${a})`; c.beginPath(); c.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2); c.fill();
}
function drawTree(c, x, y, s, seed, winter) {
  shadowBlob(c, x + 3 * s, y + 1.5 * s, 5.5 * s, 2.4 * s, 0.4);
  c.fillStyle = '#3a2a1c'; c.fillRect(x - 0.7 * s, y - 3 * s, 1.4 * s, 4 * s);
  const conifer = hrand(seed, 7) > 0.55;
  const base = winter ? (conifer ? [48, 66, 52] : [92, 84, 70]) : conifer ? [38, 62, 40] : [60, 86, 44];
  const g = c.createRadialGradient(x - 2 * s, y - 8 * s, 0.5, x, y - 5 * s, 7 * s);
  g.addColorStop(0, `rgb(${base[0] + 50},${base[1] + 50},${base[2] + 30})`); g.addColorStop(0.6, `rgb(${base})`); g.addColorStop(1, `rgb(${base.map(v => v * 0.55 | 0)})`);
  c.fillStyle = g;
  if (conifer) {
    c.beginPath(); c.moveTo(x, y - 13 * s); c.lineTo(x + 5 * s, y - 1 * s); c.lineTo(x - 5 * s, y - 1 * s); c.closePath(); c.fill();
  } else {
    for (let i = 0; i < 5; i++) {
      const a = hrand(seed, i) * Math.PI * 2, dd = hrand(seed, i + 30) * 2.6 * s;
      c.beginPath(); c.arc(x + Math.cos(a) * dd, y - 6 * s + Math.sin(a) * dd * 0.7, (3.2 + hrand(seed, i + 9)) * s, 0, Math.PI * 2); c.fill();
    }
  }
  if (winter) { c.fillStyle = 'rgba(236,240,244,.75)'; c.beginPath(); c.ellipse(x - 1 * s, y - (conifer ? 9 : 9) * s, 3 * s, 1.4 * s, -0.3, 0, Math.PI * 2); c.fill(); }
}
function drawForest(c, x, y, q, r, winter) {
  const pts = [[-11, -6], [2, -9], [11, -3], [-5, 1], [7, 5], [-12, 8], [0, 10], [13, 10]];
  pts.forEach(([dx, dy], i) => { if (i < 6 || hrand(q, r, 9 + i) > 0.4) drawTree(c, x + dx + (hrand(q, r, i) - 0.5) * 4, y + dy, 0.85 + hrand(q, r, i + 3) * 0.35, q * 31 + r * 7 + i, winter); });
}
function drawScrub(c, x, y, q, r, winter) {
  if (hrand(q, r, 1) > 0.3) return;
  drawTree(c, x + (hrand(q, r, 2) - 0.5) * HW * 0.6, y + (hrand(q, r, 3) - 0.5) * HR * 0.8, 0.7, q * 13 + r, winter);
}
function drawRocks(c, x, y, q, r) {
  for (let i = 0; i < 3; i++) {
    if (hrand(q, r, i + 40) > 0.6) continue;
    const rx = x + (hrand(q, r, i + 41) - 0.5) * HW * 0.7, ry = y + (hrand(q, r, i + 42) - 0.5) * HR * 0.9, s = 1.5 + hrand(q, r, i + 43) * 2;
    shadowBlob(c, rx + 1.5, ry + 1, s * 1.3, s * 0.6, 0.4);
    c.fillStyle = '#8a8478'; c.beginPath(); c.ellipse(rx, ry, s * 1.2, s * 0.8, 0.3, 0, Math.PI * 2); c.fill();
    c.fillStyle = 'rgba(230,226,214,.35)'; c.beginPath(); c.ellipse(rx - s * 0.3, ry - s * 0.3, s * 0.6, s * 0.35, 0.3, 0, Math.PI * 2); c.fill();
  }
}
function drawRipples(c, x, y, q, r) {
  c.strokeStyle = 'rgba(200,224,232,.28)'; c.lineWidth = 0.7;
  for (let i = 0; i < 3; i++) {
    const yy = y - HR * 0.5 + i * HR * 0.45 + hrand(q, r, i) * 4, xx = x - HW * 0.35 + hrand(q, r, i + 9) * HW * 0.3;
    c.beginPath(); c.moveTo(xx, yy); c.bezierCurveTo(xx + 4, yy - 1.5, xx + 8, yy + 1.5, xx + 13, yy); c.stroke();
  }
}
// 民居：漢代夯土牆、灰瓦懸山頂，斜俯視
function drawHouse(c, hx, hy, s = 1) {
  shadowBlob(c, hx + 4 * s, hy + 5 * s, 11 * s, 3 * s, 0.35);
  c.fillStyle = '#a8906c'; c.fillRect(hx - 8 * s, hy - 1 * s, 16 * s, 7 * s);
  c.fillStyle = '#7c6850'; c.fillRect(hx + 4 * s, hy - 1 * s, 4 * s, 7 * s);
  c.fillStyle = '#3a2c20'; c.fillRect(hx - 2 * s, hy + 2 * s, 3.5 * s, 4 * s);
  const g = c.createLinearGradient(hx, hy - 8 * s, hx, hy);
  g.addColorStop(0, '#6a6e72'); g.addColorStop(1, '#3c4044');
  c.fillStyle = g;
  c.beginPath(); c.moveTo(hx - 11 * s, hy); c.lineTo(hx - 7 * s, hy - 7 * s); c.lineTo(hx + 7 * s, hy - 7 * s); c.lineTo(hx + 11 * s, hy); c.closePath(); c.fill();
  c.strokeStyle = 'rgba(20,22,24,.6)'; c.lineWidth = 0.5;
  for (let k = -9; k <= 9; k += 2.2) { c.beginPath(); c.moveTo(hx + k * s, hy); c.lineTo(hx + k * 0.75 * s, hy - 7 * s); c.stroke(); }
  c.strokeStyle = '#2a2c2e'; c.lineWidth = 1.2; c.beginPath(); c.moveTo(hx - 7.5 * s, hy - 7 * s); c.lineTo(hx + 7.5 * s, hy - 7 * s); c.stroke();
}
function drawInner(c, x, y, q, r) {
  if (hrand(q, r, 3) > 0.4) drawHouse(c, x + (hrand(q, r, 4) - 0.5) * 12, y + (hrand(q, r, 5) - 0.5) * 8, 0.9 + hrand(q, r, 6) * 0.2);
  else if (hrand(q, r, 7) > 0.5) drawTree(c, x + (hrand(q, r, 8) - 0.5) * 14, y + 4, 0.7, q * 5 + r);
}

// 城牆：漢代夯土城垣（版築層紋），頂面受光、正面背光，向東南投影
function drawRampart(c, pts) {
  if (pts.length < 2) return;
  const th = 16, hgt = 7;
  const first = { x: pts[0].x, y: pts[0].y - HR }, last = { x: pts[pts.length - 1].x, y: pts[pts.length - 1].y + HR };
  const P = [first, ...pts, last];
  // 投影
  c.save(); c.strokeStyle = 'rgba(8,10,6,.38)'; c.lineWidth = th + 6; c.lineJoin = 'round';
  c.beginPath(); P.forEach((p, i) => i ? c.lineTo(p.x + 6, p.y + 5) : c.moveTo(p.x + 6, p.y + 5)); c.stroke(); c.restore();
  for (let i = 0; i < P.length - 1; i++) {
    const a = P[i], b = P[i + 1];
    const ang = Math.atan2(b.y - a.y, b.x - a.x), len = Math.hypot(b.x - a.x, b.y - a.y);
    c.save(); c.translate(a.x, a.y); c.rotate(ang);
    // 牆身側面（西側，朝攻方）
    const g = c.createLinearGradient(0, th / 2, 0, th / 2 + hgt);
    g.addColorStop(0, '#8c7454'); g.addColorStop(1, '#5c4a36');
    c.fillStyle = g; c.fillRect(-1, th / 2, len + 2, hgt);
    c.strokeStyle = 'rgba(40,30,20,.35)'; c.lineWidth = 0.6;
    for (let k = 1; k < 4; k++) { const yy = th / 2 + k * hgt / 4; c.beginPath(); c.moveTo(0, yy); c.lineTo(len, yy); c.stroke(); }
    // 牆頂
    const g2 = c.createLinearGradient(0, -th / 2, 0, th / 2);
    g2.addColorStop(0, '#9c8664'); g2.addColorStop(0.5, '#b49a74'); g2.addColorStop(1, '#a08660');
    c.fillStyle = g2; c.fillRect(-1, -th / 2, len + 2, th);
    c.fillStyle = 'rgba(60,44,30,.18)';
    for (let xx = 2; xx < len; xx += 5) c.fillRect(xx, -th / 2 + hrand(i, xx | 0) * th, 2, 0.8);
    // 女牆與垛口（西側）
    c.fillStyle = '#6e5a42';
    c.fillRect(0, th / 2 - 3, len, 3);
    for (let xx = 1; xx < len - 2; xx += 6) { c.fillStyle = '#7e684c'; c.fillRect(xx, th / 2 - 6, 3.5, 3); }
    c.fillStyle = '#5e4c38'; c.fillRect(0, -th / 2, len, 1.5);
    c.restore();
  }
  // 角樓：瓦頂小樓
  for (const p of pts.filter((_, i) => i % 3 === 1)) {
    shadowBlob(c, p.x + 5, p.y + 6, 10, 4, 0.35);
    c.fillStyle = '#7a644a'; c.fillRect(p.x - 7, p.y - 4, 14, 9);
    c.fillStyle = '#3a2a1e'; c.fillRect(p.x - 2, p.y - 1, 4, 3);
    const g = c.createLinearGradient(p.x, p.y - 12, p.x, p.y - 3);
    g.addColorStop(0, '#5e6266'); g.addColorStop(1, '#34383c');
    c.fillStyle = g; c.beginPath(); c.moveTo(p.x - 10, p.y - 3); c.lineTo(p.x - 5, p.y - 11); c.lineTo(p.x + 5, p.y - 11); c.lineTo(p.x + 10, p.y - 3); c.closePath(); c.fill();
  }
}

function drawGate(c, x, y, open, hp) {
  const w = HW * 0.62, h = HR * 1.55;
  shadowBlob(c, x + 6, y + 8, w * 0.7, 6, 0.35);
  // 門闕墩台
  const g0 = c.createLinearGradient(x - w / 2, 0, x + w / 2, 0);
  g0.addColorStop(0, '#8c7454'); g0.addColorStop(1, '#6a5640');
  c.fillStyle = g0; c.fillRect(x - w / 2, y - h / 2, w, h);
  if (!open) {
    c.fillStyle = '#5a2e1c'; c.fillRect(x - w / 2 + 3, y - 10, w - 6, 20);
    c.strokeStyle = '#2a140c'; c.lineWidth = 1; c.strokeRect(x - w / 2 + 3, y - 10, w - 6, 20);
    c.beginPath(); c.moveTo(x, y - 10); c.lineTo(x, y + 10); c.stroke();
    c.fillStyle = '#b89858';
    for (let i = 0; i < 3; i++) for (let j = 0; j < 2; j++) { c.beginPath(); c.arc(x - 6 + j * 12, y - 6 + i * 6, 0.9, 0, 7); c.fill(); }
    if (hp < 0.5) { c.strokeStyle = 'rgba(20,10,6,.85)'; c.lineWidth = 1; c.beginPath(); c.moveTo(x - 6, y - 8); c.lineTo(x - 1, y - 1); c.lineTo(x - 5, y + 6); c.stroke(); }
  } else {
    c.fillStyle = '#1a120c'; c.fillRect(x - w / 2 + 3, y - 10, w - 6, 20);
    c.fillStyle = '#4a2616';
    c.save(); c.translate(x - w / 2 + 2, y + 9); c.rotate(-0.5); c.fillRect(0, -3, 9, 3); c.restore();
    c.save(); c.translate(x + w / 2 - 3, y + 8); c.rotate(0.7); c.fillRect(-8, -3, 8, 3); c.restore();
  }
  // 城樓：灰瓦廡殿頂
  c.fillStyle = '#8a3222'; c.fillRect(x - w / 2 + 1, y - 16, 2.5, 6); c.fillRect(x + w / 2 - 3.5, y - 16, 2.5, 6);
  const g = c.createLinearGradient(x, y - 26, x, y - 12);
  g.addColorStop(0, '#6a6e72'); g.addColorStop(1, '#32363a');
  c.fillStyle = g;
  c.beginPath(); c.moveTo(x - w / 2 - 7, y - 12); c.lineTo(x - w / 2 + 1, y - 24); c.lineTo(x + w / 2 - 1, y - 24); c.lineTo(x + w / 2 + 7, y - 12); c.closePath(); c.fill();
  c.strokeStyle = '#24272a'; c.lineWidth = 1.4; c.beginPath(); c.moveTo(x - w / 2 + 1, y - 24); c.lineTo(x + w / 2 - 1, y - 24); c.stroke();
}

function drawKeep(c, x, y, owner) {
  shadowBlob(c, x + 8, y + 10, 24, 6, 0.38);
  // 夯土台基
  c.fillStyle = '#9a8262'; c.fillRect(x - 18, y + 3, 36, 8);
  c.fillStyle = '#6e5a42'; c.fillRect(x - 18, y + 9, 36, 2);
  // 殿身
  c.fillStyle = '#c8b694'; c.fillRect(x - 13, y - 6, 26, 10);
  c.fillStyle = '#8a3222'; for (let i = 0; i < 4; i++) c.fillRect(x - 12 + i * 8, y - 6, 2, 10);
  // 重簷灰瓦
  for (const [yy, ww] of [[-5, 21], [-14, 15]]) {
    const g = c.createLinearGradient(x, y + yy - 9, x, y + yy);
    g.addColorStop(0, '#6e7276'); g.addColorStop(1, '#30343a');
    c.fillStyle = g;
    c.beginPath(); c.moveTo(x - ww, y + yy); c.lineTo(x - ww + 6, y + yy - 8); c.lineTo(x + ww - 6, y + yy - 8); c.lineTo(x + ww, y + yy); c.closePath(); c.fill();
  }
  c.fillStyle = '#c8b694'; c.fillRect(x - 8, y - 14, 16, 1.5);
  // 旗
  c.strokeStyle = '#2a2018'; c.lineWidth = 1;
  c.beginPath(); c.moveTo(x + 16, y + 4); c.lineTo(x + 16, y - 30); c.stroke();
  c.fillStyle = facColor(owner);
  c.beginPath(); c.moveTo(x + 16, y - 30); c.lineTo(x + 30, y - 27); c.lineTo(x + 27, y - 23); c.lineTo(x + 30, y - 19); c.lineTo(x + 16, y - 21); c.fill();
}

// 城牆取所有牆格的平均 x，畫成一道直牆
function wallX(b) {
  if (b._wx !== undefined) return b._wx;
  const w = b.tiles.filter(t => t.t === 'wall' || t.t === 'gate');
  return (b._wx = w.length ? w.reduce((a, t) => a + hexCenter(t.q, t.r).x, 0) / w.length : null);
}

// 靜態底圖（每場戰鬥快取）
export function baseLayer(b) {
  if (b._base) return b._base;
  const cv = groundLayer(b);
  const c = cv.getContext('2d');
  c.scale(SCALE, SCALE);
  const winter = !!b.winter;
  const order = [];
  for (let r = 0; r < ROWS; r++) for (let q = 0; q < COLS; q++) order.push(tileAt(b, q, r));
  for (const t of order) { const { x, y } = hexCenter(t.q, t.r); if (t.t === 'river') drawRipples(c, x, y, t.q, t.r); }
  // 格線：細亮線 + 暗邊，不搶畫面
  c.lineWidth = 0.7; c.strokeStyle = 'rgba(0,0,0,.16)';
  for (const t of order) { const { x, y } = hexCenter(t.q, t.r); hexPath(c, x + 0.5, y + 0.5); c.stroke(); }
  c.lineWidth = 0.5; c.strokeStyle = 'rgba(255,248,230,.12)';
  for (const t of order) { const { x, y } = hexCenter(t.q, t.r); hexPath(c, x, y); c.stroke(); }
  // 立體地物，由上往下畫以便遮擋
  for (const t of order) {
    const { x, y } = hexCenter(t.q, t.r);
    if (t.t === 'plain') drawScrub(c, x, y, t.q, t.r, winter);
    else if (t.t === 'forest') drawForest(c, x, y, t.q, t.r, winter);
    else if (t.t === 'hill' || t.t === 'mountain') drawRocks(c, x, y, t.q, t.r);
    else if (t.t === 'inner') drawInner(c, x, y, t.q, t.r);
  }
  const wx = wallX(b);
  drawRampart(c, order.filter(t => t.t === 'wall' || t.t === 'gate').sort((a, z) => a.r - z.r).map(t => ({ x: wx, y: hexCenter(t.q, t.r).y })));
  // 光線與暗角
  const lg = c.createLinearGradient(0, 0, BW, BH);
  lg.addColorStop(0, 'rgba(255,236,200,.10)'); lg.addColorStop(1, 'rgba(10,16,30,.18)');
  c.fillStyle = lg; c.fillRect(0, 0, BW, BH);
  const vg = c.createRadialGradient(BW / 2, BH / 2, BH * 0.45, BW / 2, BH / 2, BW * 0.68);
  vg.addColorStop(0, 'rgba(0,0,0,0)'); vg.addColorStop(1, 'rgba(4,8,14,.55)');
  c.fillStyle = vg; c.fillRect(0, 0, BW, BH);
  // 地名牌
  const nm = b.cityName || '戰場';
  c.font = '700 10px "Noto Serif TC", serif'; const tw = c.measureText(nm).width;
  c.fillStyle = 'rgba(14,18,24,.78)'; c.fillRect(6, BH - 22, tw + 14, 16);
  c.strokeStyle = 'rgba(120,150,190,.5)'; c.lineWidth = 0.6; c.strokeRect(6.5, BH - 21.5, tw + 13, 15);
  c.fillStyle = '#dfe6ef'; c.textAlign = 'left'; c.textBaseline = 'middle'; c.fillText(nm, 13, BH - 14);
  b._base = cv;
  return cv;
}

// ---------- 部隊棋子 ----------
const imgCache = new Map();
export function imgOf(src, onload) {
  if (!src) return null;
  let im = imgCache.get(src);
  if (!im) { im = new Image(); im.onload = () => onload && onload(); im.src = src; imgCache.set(src, im); }
  return im.complete && im.naturalWidth ? im : null;
}

const TYPE_GLYPH = { spear: '槍', cav: '騎', bow: '弓', siege: '車' };
const SHIP_GLYPH = { spear: '艨', cav: '舸', bow: '樓', siege: '火' };

// 水戰：棋子下方畫一艘木船（樓船加帆，火船載柴草）
function drawHull(c, u, x, y, rad, fid) {
  const w = rad * 1.35, h = rad * 0.5, yy = y + rad * 0.55;
  c.fillStyle = 'rgba(8,14,22,.35)'; c.beginPath(); c.ellipse(x + 1, yy + h * 0.9, w * 1.05, h * 0.45, 0, 0, Math.PI * 2); c.fill();
  if (u.type === 'bow') {   // 樓船：桅杆與帆
    c.strokeStyle = '#3b2a1c'; c.lineWidth = 1.4; c.beginPath(); c.moveTo(x - w * 0.55, yy); c.lineTo(x - w * 0.55, y - rad * 1.25); c.stroke();
    c.fillStyle = 'rgba(214,200,168,.92)'; c.beginPath(); c.moveTo(x - w * 0.55, y - rad * 1.2); c.lineTo(x - w * 0.05, y - rad * 0.75); c.lineTo(x - w * 0.55, y - rad * 0.2); c.closePath(); c.fill();
    c.fillStyle = facColor(fid); c.fillRect(x - w * 0.55 - 0.5, y - rad * 1.32, 5, 3);
  }
  const g = c.createLinearGradient(0, yy - h, 0, yy + h);
  g.addColorStop(0, u.type === 'siege' ? '#7a4a22' : '#6a4a2e'); g.addColorStop(1, '#2c1d12');
  c.fillStyle = g;
  c.beginPath(); c.moveTo(x - w, yy - h * 0.4); c.lineTo(x + w, yy - h * 0.4); c.quadraticCurveTo(x + w * 0.9, yy + h, x + w * 0.55, yy + h); c.lineTo(x - w * 0.55, yy + h); c.quadraticCurveTo(x - w * 0.9, yy + h, x - w, yy - h * 0.4); c.closePath(); c.fill();
  c.strokeStyle = 'rgba(230,200,150,.55)'; c.lineWidth = 0.7; c.beginPath(); c.moveTo(x - w * 0.92, yy - h * 0.2); c.lineTo(x + w * 0.92, yy - h * 0.2); c.stroke();
  if (u.type === 'siege') {   // 火船：船頭柴草
    c.fillStyle = '#c9a24a'; for (let i = 0; i < 4; i++) { c.beginPath(); c.ellipse(x + w * (0.35 + i * 0.13) - w * 0.2, yy - h * 0.55, 2.2, 1.4, 0.4, 0, Math.PI * 2); c.fill(); }
  }
}

export function drawToken(c, u, fid, x, y, o = {}) {
  const rad = HR * 0.74;
  c.save();
  // 投影
  c.fillStyle = 'rgba(20,14,8,.35)'; c.beginPath(); c.ellipse(x + 1.5, y + rad * 0.85, rad * 0.9, rad * 0.32, 0, 0, Math.PI * 2); c.fill();
  if (o.sel) {
    c.strokeStyle = `rgba(242,218,142,${0.6 + 0.4 * Math.sin(o.t / 160)})`; c.lineWidth = 3;
    c.beginPath(); c.arc(x, y, rad + 4, 0, Math.PI * 2); c.stroke();
  }
  if (o.ship) drawHull(c, u, x, y, rad, fid);
  const GL = o.ship ? SHIP_GLYPH : TYPE_GLYPH;
  // 底盤
  const tg = c.createRadialGradient(x - rad * 0.3, y - rad * 0.4, 1, x, y, rad);
  tg.addColorStop(0, '#3a4656'); tg.addColorStop(1, '#151b23');
  c.fillStyle = tg; c.beginPath(); c.arc(x, y, rad, 0, Math.PI * 2); c.fill();
  if (o.img) {
    c.save(); c.beginPath(); c.arc(x, y, rad - 2.5, 0, Math.PI * 2); c.clip();
    c.drawImage(o.img, x - rad + 2.5, y - rad + 2.5, (rad - 2.5) * 2, (rad - 2.5) * 2);
    c.restore();
  } else {
    c.fillStyle = '#dfe6ef'; c.font = `900 ${rad}px "Noto Serif TC", serif`; c.textAlign = 'center'; c.textBaseline = 'middle';
    c.fillText(GL[u.type], x, y + 1);
  }
  // 勢力環
  c.strokeStyle = facColor(fid); c.lineWidth = 3;
  c.beginPath(); c.arc(x, y, rad - 1, 0, Math.PI * 2); c.stroke();
  c.strokeStyle = 'rgba(200,214,232,.55)'; c.lineWidth = 0.8;
  c.beginPath(); c.arc(x, y, rad + 0.6, 0, Math.PI * 2); c.stroke();
  // 已行動：淡墨罩
  if (o.done) { c.fillStyle = 'rgba(10,14,20,.5)'; c.beginPath(); c.arc(x, y, rad, 0, Math.PI * 2); c.fill(); }
  if (o.flash) { c.fillStyle = 'rgba(200,30,20,.45)'; c.beginPath(); c.arc(x, y, rad, 0, Math.PI * 2); c.fill(); }
  // 兵種印
  const sx = x + rad * 0.55, sy = y + rad * 0.5;
  c.fillStyle = u.side === 'A' ? '#b3261e' : '#2e4a5e';
  c.fillRect(sx - 6, sy - 6, 12, 12);
  c.strokeStyle = '#f4e6c8'; c.lineWidth = 0.6; c.strokeRect(sx - 5, sy - 5, 10, 10);
  c.fillStyle = '#f8eed6'; c.font = '900 8.5px "Noto Serif TC", serif'; c.textAlign = 'center'; c.textBaseline = 'middle';
  c.fillText(GL[u.type], sx, sy + 0.5);
  // 兵力條
  const bw = rad * 1.7, by = y - rad - 6;
  c.fillStyle = 'rgba(20,14,8,.75)'; c.fillRect(x - bw / 2 - 1, by - 1, bw + 2, 5);
  const p = Math.max(0, Math.min(1, u.troops / u.max));
  c.fillStyle = p > 0.5 ? '#c9a24a' : p > 0.25 ? '#d07a2a' : '#c0301e';
  c.fillRect(x - bw / 2, by, bw * p, 3);
  // 混亂
  if (u.conf) {
    c.strokeStyle = '#7a4aa0'; c.lineWidth = 1.4;
    c.beginPath(); for (let i = 0; i < 20; i++) { const a = i / 3 + o.t / 200, rr = i * 0.5; c.lineTo(x - rad * 0.6 + Math.cos(a) * rr, y - rad * 0.5 + Math.sin(a) * rr); } c.stroke();
  }
  c.restore();
}

// ---------- 主繪製 ----------
// v: { sel, reach:Set(keys), attack:Set(keys), tactic:Set(keys), hover, pos:{id:{x,y}}, flash:Set(ids), arrows:[{x1,y1,x2,y2,p}], t, imgFor(u) }
export function drawTactical(ctx, b, v) {
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.drawImage(baseLayer(b), 0, 0);
  ctx.setTransform(SCALE, 0, 0, SCALE, 0, 0);
  // 城門與本陣（會變化）
  for (const k in b.gateHp) {
    const [q, r] = k.split(',').map(Number); const { y } = hexCenter(q, r), x = wallX(b) ?? hexCenter(q, r).x;
    drawGate(ctx, x, y, gateOpen(b, q, r), b.gateHp[k] / b.gateMax);
  }
  if (b.keep) { const { x, y } = hexCenter(b.keep.q, b.keep.r); drawKeep(ctx, x, y, b.def); }
  // 高亮
  const hl = (set, fill, stroke) => {
    if (!set) return;
    for (const k of set) {
      const [q, r] = k.split(',').map(Number); const { x, y } = hexCenter(q, r);
      hexPath(ctx, x, y, HR - 1.5); ctx.fillStyle = fill; ctx.fill();
      ctx.strokeStyle = stroke; ctx.lineWidth = 1.2; ctx.stroke();
    }
  };
  hl(v.reach, 'rgba(120,180,255,.22)', 'rgba(150,200,255,.7)');
  hl(v.attack, 'rgba(179,38,30,.26)', 'rgba(179,38,30,.85)');
  hl(v.tactic, 'rgba(110,60,150,.24)', 'rgba(110,60,150,.85)');
  if (v.target) hl(new Set([v.target]), 'rgba(179,38,30,.45)', '#7a1a12');
  // 火
  for (const t of b.tiles) if (t.fire) drawFlame(ctx, hexCenter(t.q, t.r), v.t, t.q * 7 + t.r);
  // 部隊：由上而下排序
  const units = b.units.filter(u => !u.dead).map(u => ({ u, p: v.pos[u.id] || hexCenter(u.q, u.r) })).sort((a, c) => a.p.y - c.p.y);
  for (const { u, p } of units) {
    const fid = u.side === 'A' ? b.atk : b.def;
    drawToken(ctx, u, fid, p.x, p.y, { ship: b.water && tileAt(b, u.q, u.r).t === 'river', sel: v.sel === u.id, done: u.acted && u.side === v.side && !b.over, flash: v.flash.has(u.id), img: v.imgFor(u), t: v.t });
  }
  for (const a of v.arrows) drawArrow(ctx, a);
}

function drawFlame(c, { x, y }, t, seed) {
  for (let i = 0; i < 5; i++) {
    const ph = t / 120 + i * 1.3 + seed;
    const fx = x - 12 + i * 6, fy = y + 6;
    const h = 12 + Math.sin(ph) * 4 + (i % 2) * 5;
    const g = c.createLinearGradient(fx, fy, fx, fy - h);
    g.addColorStop(0, 'rgba(190,40,20,.85)'); g.addColorStop(0.6, 'rgba(230,120,30,.7)'); g.addColorStop(1, 'rgba(250,210,90,0)');
    c.fillStyle = g;
    c.beginPath(); c.moveTo(fx - 4, fy); c.quadraticCurveTo(fx - 3, fy - h * 0.6, fx + Math.sin(ph) * 2, fy - h); c.quadraticCurveTo(fx + 4, fy - h * 0.5, fx + 4, fy); c.fill();
  }
  c.fillStyle = 'rgba(30,26,24,.35)'; c.beginPath(); c.arc(x, y - 16, 8 + Math.sin(t / 300) * 2, 0, 7); c.fill();
}

function drawArrow(c, a) {
  // 拋物線箭雨
  const n = 5;
  for (let i = 0; i < n; i++) {
    const p = Math.max(0, Math.min(1, a.p - i * 0.06));
    if (p <= 0 || p >= 1) continue;
    const ox = (i - 2) * 3, oy = (i % 2) * 3;
    const x = a.x1 + (a.x2 - a.x1) * p + ox, y = a.y1 + (a.y2 - a.y1) * p - Math.sin(p * Math.PI) * 30 + oy;
    const p2 = Math.max(0, p - 0.05);
    const x0 = a.x1 + (a.x2 - a.x1) * p2 + ox, y0 = a.y1 + (a.y2 - a.y1) * p2 - Math.sin(p2 * Math.PI) * 30 + oy;
    c.strokeStyle = 'rgba(236,228,206,.9)'; c.lineWidth = 1;
    c.beginPath(); c.moveTo(x0, y0); c.lineTo(x, y); c.stroke();
  }
}
