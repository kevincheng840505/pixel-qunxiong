// 劇情插圖：全部用程式繪製（剪影式場景），不用任何外部繪圖服務。
// 在瀏覽器執行；tools/story-art/render.cjs 會把每張輸出成 img/story/<id>.webp。
export const W = 960, H = 540;
let c, seed = 1;
const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
const R = (a, b) => a + (b - a) * rnd();
const h1 = (i, s) => { let x = Math.sin(i * 127.1 + s * 311.7) * 43758.5453; return x - Math.floor(x); };
const n1 = (x, s) => { const i = Math.floor(x), f = x - i, u = f * f * (3 - 2 * f); return h1(i, s) * (1 - u) + h1(i + 1, s) * u; };
const fbm = (x, s, o = 5) => { let v = 0, a = .5, t = 0; for (let k = 0; k < o; k++) { v += a * n1(x, s + k * 17); t += a; x *= 2.03; a *= .5; } return v / t; };
const lg = (x0, y0, x1, y1, stops) => { const g = c.createLinearGradient(x0, y0, x1, y1); stops.forEach(([p, col]) => g.addColorStop(p, col)); return g; };
const rg = (x, y, r, stops) => { const g = c.createRadialGradient(x, y, 0, x, y, r); stops.forEach(([p, col]) => g.addColorStop(p, col)); return g; };

function sky(stops) { c.fillStyle = lg(0, 0, 0, H, stops); c.fillRect(0, 0, W, H); }
function stars(n, yMax = H * .6) { for (let i = 0; i < n; i++) { const a = R(.15, .9), r = R(.4, 1.3); c.fillStyle = `rgba(235,240,255,${a})`; c.beginPath(); c.arc(R(0, W), R(0, yMax) ** 1 , r, 0, 7); c.fill(); } }
function glow(x, y, r, col, a = 1) { c.save(); c.globalCompositeOperation = 'lighter'; c.globalAlpha = a; c.fillStyle = rg(x, y, r, [[0, col], [1, 'rgba(0,0,0,0)']]); c.fillRect(x - r, y - r, r * 2, r * 2); c.restore(); }
function moon(x, y, r, col = '#f3ead2') { glow(x, y, r * 6, 'rgba(240,230,200,.28)'); c.fillStyle = col; c.beginPath(); c.arc(x, y, r, 0, 7); c.fill(); c.fillStyle = 'rgba(120,110,90,.18)'; for (let i = 0; i < 5; i++) { c.beginPath(); c.arc(x + R(-r, r) * .6, y + R(-r, r) * .6, R(r * .1, r * .28), 0, 7); c.fill(); } }
function ridge(base, amp, fill, s, freq = .006, oct = 5) {
  c.beginPath(); c.moveTo(0, H);
  for (let x = 0; x <= W; x += 2) c.lineTo(x, base - amp * (fbm(x * freq, s, oct) - .25) * 1.6);
  c.lineTo(W, H); c.closePath(); c.fillStyle = fill; c.fill();
}
function mist(y, h, col, a = .5) { c.save(); c.globalAlpha = a; c.fillStyle = lg(0, y - h, 0, y + h, [[0, 'rgba(0,0,0,0)'], [.5, col], [1, 'rgba(0,0,0,0)']]); c.fillRect(0, y - h, W, h * 2); c.restore(); }
function puffs(n, x0, x1, y0, y1, r0, r1, col, a = .12) { c.save(); for (let i = 0; i < n; i++) { const x = R(x0, x1), y = R(y0, y1), r = R(r0, r1); c.globalAlpha = a * R(.4, 1); c.fillStyle = rg(x, y, r, [[0, col], [1, 'rgba(0,0,0,0)']]); c.fillRect(x - r, y - r, r * 2, r * 2); } c.restore(); }
function ground(y, stops) { c.fillStyle = lg(0, y, 0, H, stops); c.fillRect(0, y, W, H - y); }
function water(y, stops, streak = 'rgba(255,255,255,.06)', n = 260) {
  ground(y, stops);
  for (let i = 0; i < n; i++) { const yy = y + (R(0, 1) ** 1.6) * (H - y), w = R(10, 90) * (.3 + (yy - y) / (H - y)); c.fillStyle = streak; c.fillRect(R(-20, W), yy, w, R(.6, 1.8)); }
}
function reflect(x, y0, w, col, a = .5) { c.save(); c.globalCompositeOperation = 'lighter'; for (let i = 0; i < 46; i++) { const yy = y0 + i * R(2.5, 4.5) + R(0, 3), ww = w * R(.25, 1) * (1 + i * .02); c.globalAlpha = a * (1 - i / 50) * R(.3, 1); c.fillStyle = col; c.fillRect(x - ww / 2 + R(-8, 8), yy, ww, R(1, 2.6)); } c.restore(); }
function fire(x, y, w, h, n = 26) {
  c.save(); c.globalCompositeOperation = 'lighter';
  glow(x, y - h * .3, Math.max(w, h) * 1.9, 'rgba(255,110,20,.33)');
  for (let i = 0; i < n; i++) {
    const t = i / n, fx = x + R(-w, w) * .5 * (1 - t * .6), fy = y - t * h * R(.5, 1), r = R(.25, .5) * w * (1 - t * .65) + 3;
    c.fillStyle = rg(fx, fy, r, [[0, t < .35 ? 'rgba(255,236,170,.55)' : 'rgba(255,150,40,.4)'], [.5, 'rgba(240,80,10,.22)'], [1, 'rgba(120,10,0,0)']]);
    c.beginPath(); c.ellipse(fx, fy, r * .7, r * 1.25, 0, 0, 7); c.fill();
  }
  for (let i = 0; i < n / 3; i++) { // 火舌
    const fx = x + R(-w, w) * .4, th = h * R(.5, 1.1), tw = w * R(.08, .2);
    c.fillStyle = lg(0, y, 0, y - th, [[0, 'rgba(255,225,140,.5)'], [.6, 'rgba(250,110,20,.3)'], [1, 'rgba(160,20,0,0)']]);
    c.beginPath(); c.moveTo(fx - tw, y); c.quadraticCurveTo(fx - tw * R(.4, 1.6), y - th * .5, fx + R(-tw, tw) * 1.5, y - th); c.quadraticCurveTo(fx + tw * R(.4, 1.6), y - th * .5, fx + tw, y); c.fill();
  }
  c.restore();
}
function embers(n, x0, x1, y0, y1) { c.save(); c.globalCompositeOperation = 'lighter'; for (let i = 0; i < n; i++) { const x = R(x0, x1), y = R(y0, y1), l = R(1, 7); c.strokeStyle = `rgba(255,${R(120, 210) | 0},60,${R(.25, .9)})`; c.lineWidth = R(.6, 1.6); c.beginPath(); c.moveTo(x, y); c.lineTo(x + l * .8, y - l); c.stroke(); } c.restore(); }
function smoke(x, y, w, h, col = 'rgba(20,14,12,1)', a = .16) { for (let i = 0; i < 26; i++) { const t = i / 26, px = x + t * w + R(-20, 20), py = y - t * h + R(-14, 14), r = 22 + t * 70 * R(.6, 1.2); c.save(); c.globalAlpha = a * (1 - t * .7); c.fillStyle = rg(px, py, r, [[0, col], [1, 'rgba(0,0,0,0)']]); c.fillRect(px - r, py - r, r * 2, r * 2); c.restore(); } }
function snow(n) { for (let i = 0; i < n; i++) { const r = R(.6, 2.6); c.fillStyle = `rgba(255,255,255,${R(.25, .9)})`; c.beginPath(); c.arc(R(0, W), R(0, H), r, 0, 7); c.fill(); } }
function seg(pts, w, col) { c.strokeStyle = col; c.lineWidth = w; c.lineCap = 'round'; c.lineJoin = 'round'; c.beginPath(); pts.forEach(([x, y], i) => i ? c.lineTo(x, y) : c.moveTo(x, y)); c.stroke(); }
function pine(x, y, h, col, snowCol) {
  seg([[x, y], [x, y - h]], Math.max(1.5, h * .035), col);
  for (let i = 0; i < 7; i++) { const t = i / 7, yy = y - h * (.22 + t * .78), w = h * .3 * (1 - t * .85) + 2; c.fillStyle = col; c.beginPath(); c.moveTo(x - w, yy + h * .1); c.quadraticCurveTo(x, yy + h * .03, x + w, yy + h * .1); c.lineTo(x, yy - h * .08); c.closePath(); c.fill();
    if (snowCol) { c.fillStyle = snowCol; c.beginPath(); c.moveTo(x - w * .8, yy + h * .07); c.quadraticCurveTo(x, yy - h * .01, x + w * .8, yy + h * .07); c.lineTo(x, yy - h * .08); c.closePath(); c.fill(); } }
}
function bareTree(x, y, h, col, d = 0, ang = -Math.PI / 2, w = h * .05) { const x2 = x + Math.cos(ang) * h * .38, y2 = y + Math.sin(ang) * h * .38; seg([[x, y], [x2, y2]], Math.max(.7, w), col); if (d < 5) for (let i = 0; i < 2 + (rnd() > .5); i++) bareTree(x2, y2, h * R(.6, .78), col, d + 1, ang + R(-.75, .75), w * .62); }
function bamboo(x, y, h, col) { const lean = R(-.12, .12); for (let i = 0; i < 8; i++) { const y0 = y - h * i / 8, y1 = y - h * (i + 1) / 8 + 1.5; seg([[x + lean * (y - y0), y0], [x + lean * (y - y1), y1]], 2.2, col); } for (let i = 0; i < 9; i++) { const yy = y - h * R(.45, 1), xx = x + lean * (y - yy), a = R(-.5, .5) + (rnd() > .5 ? 0 : Math.PI), l = R(12, 24); c.fillStyle = col; c.beginPath(); c.moveTo(xx, yy); c.quadraticCurveTo(xx + Math.cos(a) * l * .5, yy + Math.sin(a) * l * .5 - 4, xx + Math.cos(a) * l, yy + Math.sin(a) * l + 5); c.quadraticCurveTo(xx + Math.cos(a) * l * .5, yy + Math.sin(a) * l * .5 + 3, xx, yy); c.fill(); } }
function roof(x, y, w, h, col, e = .16) { c.fillStyle = col; c.beginPath(); c.moveTo(x - w / 2 - w * e, y - h * .12); c.quadraticCurveTo(x - w / 2, y, x - w * .3, y - h); c.lineTo(x + w * .3, y - h); c.quadraticCurveTo(x + w / 2, y, x + w / 2 + w * e, y - h * .12); c.quadraticCurveTo(x + w / 2, y + h * .16, x + w * .4, y + h * .12); c.lineTo(x - w * .4, y + h * .12); c.quadraticCurveTo(x - w / 2, y + h * .16, x - w / 2 - w * e, y - h * .12); c.fill(); }
function tower(x, y, w, h, col, win) { c.fillStyle = col; c.fillRect(x - w * .42, y - h * .5, w * .84, h * .5); roof(x, y - h * .45, w * 1.15, h * .2, col); c.fillRect(x - w * .3, y - h * .82, w * .6, h * .3); roof(x, y - h * .8, w * .85, h * .2, col); if (win) { c.fillStyle = win; for (let i = -1; i <= 1; i++) c.fillRect(x + i * w * .24 - w * .05, y - h * .36, w * .1, h * .14); } }
function passGate(x, y, w, h, col, door = '#0b0806') {
  c.fillStyle = col; c.fillRect(0, y - h, W, h);
  for (let i = 0; i < W; i += 16) c.fillRect(i, y - h - 7, 9, 8);
  c.fillRect(x - w / 2, y - h * 1.25, w, h * 1.25); for (let i = x - w / 2; i < x + w / 2; i += 14) c.fillRect(i, y - h * 1.25 - 7, 8, 8);
  tower(x, y - h * 1.25, w * .8, h * 1.1, col);
  c.fillStyle = door; c.beginPath(); c.moveTo(x - w * .13, y); c.lineTo(x - w * .13, y - h * .5); c.arc(x, y - h * .5, w * .13, Math.PI, 0); c.lineTo(x + w * .13, y); c.fill();
}
function flag(x, y, h, col, fc, dir = 1, fw = h * .42) { seg([[x, y], [x, y - h]], Math.max(1, h * .03), col); c.fillStyle = fc; c.beginPath(); c.moveTo(x, y - h); for (let i = 0; i <= 8; i++) c.lineTo(x + dir * fw * i / 8, y - h + Math.sin(i * .9 + x) * h * .03 + i * h * .006); for (let i = 8; i >= 0; i--) c.lineTo(x + dir * fw * i / 8, y - h * .62 + Math.sin(i * .9 + x + 1) * h * .035); c.fill(); }
function soldier(x, y, s, col, spear = true, lean = 0) { seg([[x, y], [x + lean * s * .3, y - s * .62]], s * .26, col); seg([[x - s * .1, y], [x - s * .14, y - s * .3]], s * .13, col); c.fillStyle = col; c.beginPath(); c.arc(x + lean * s * .36, y - s * .83, s * .13, 0, 7); c.fill(); c.beginPath(); c.moveTo(x + lean * s * .36 - s * .16, y - s * .86); c.lineTo(x + lean * s * .36, y - s * 1.06); c.lineTo(x + lean * s * .36 + s * .16, y - s * .86); c.fill(); if (spear) { const a = R(-.12, .12) + lean * .5; seg([[x + s * .2, y - s * .2], [x + s * .2 + a * s * 1.6, y - s * 1.75]], Math.max(.8, s * .035), col); } }
function crowd(x0, x1, y, n, s, col, flags = 3, fc = 'rgba(120,30,24,.9)', dir = 1, lean = 0) { for (let i = 0; i < n; i++) soldier(x0 + (x1 - x0) * (i + R(-.3, .3)) / n, y + R(-s * .15, s * .15), s * R(.9, 1.08), col, true, lean); for (let i = 0; i < flags; i++) flag(x0 + (x1 - x0) * (i + .5 + R(-.2, .2)) / flags, y, s * R(2.3, 2.9), col, fc, dir); }
// 騎馬武將剪影。s = 馬腿高（像素），dir = 1 向右；weapon: spear / halberd / glaive / twin / torch / none
function rider(x, y, s, dir, col, o = {}) {
  c.save(); c.translate(x, y); c.scale(dir * s, s);
  const rear = o.rear ? -.28 : 0; c.rotate(rear);
  const hc = o.horse || col;
  c.fillStyle = hc; c.beginPath(); c.ellipse(0, -1.02, .64, .29, 0, 0, 7); c.fill();
  c.beginPath(); c.ellipse(.5, -1.06, .3, .33, 0, 0, 7); c.fill(); c.beginPath(); c.ellipse(-.5, -1.04, .3, .31, 0, 0, 7); c.fill();
  seg([[.56, -1.14], [.9, -1.62]], .3, hc); seg([[.9, -1.66], [1.16, -1.48]], .17, hc);
  c.fillStyle = hc; c.beginPath(); c.moveTo(.84, -1.74); c.lineTo(.9, -1.92); c.lineTo(.97, -1.74); c.fill();
  seg([[.5, -1.5], [.3, -1.35], [.62, -1.2]], .07, hc); // 鬃
  const g = o.gait || 0; // 0 奔馳 1 站立
  if (g === 0) { seg([[.52, -.9], [.84, -.6], [1.12, -.52]], .11, hc); seg([[.46, -.86], [.7, -.42], [.6, -.08]], .11, hc); seg([[-.52, -.9], [-.8, -.5], [-1.14, -.4]], .12, hc); seg([[-.46, -.86], [-.5, -.4], [-.8, -.08]], .12, hc); }
  else { seg([[.5, -.9], [.52, -.45], [.5, 0]], .11, hc); seg([[.38, -.9], [.34, -.45], [.36, 0]], .11, hc); seg([[-.5, -.9], [-.56, -.45], [-.5, 0]], .12, hc); seg([[-.4, -.9], [-.38, -.45], [-.42, 0]], .12, hc); }
  c.strokeStyle = hc; c.lineWidth = .13; c.lineCap = 'round'; c.beginPath(); c.moveTo(-.62, -1.14); c.quadraticCurveTo(-1.0, -1.2, -1.2, -.72); c.stroke();
  c.rotate(-rear * .6);
  if (o.cape) { c.fillStyle = o.cape; c.beginPath(); c.moveTo(-.02, -1.86); c.quadraticCurveTo(-.7, -1.8, -1.05, -1.38); c.quadraticCurveTo(-.5, -1.42, -.1, -1.25); c.fill(); }
  seg([[-.02, -1.2], [.06, -1.84]], .3, col); seg([[.06, -1.28], [.3, -.86]], .13, col);
  c.fillStyle = col; c.beginPath(); c.arc(.1, -2.03, .135, 0, 7); c.fill(); c.beginPath(); c.moveTo(-.07, -2.06); c.lineTo(.1, -2.3); c.lineTo(.27, -2.06); c.fill();
  if (o.plume) { c.strokeStyle = o.plume; c.lineWidth = .05; for (const k of [-1, 1]) { c.beginPath(); c.moveTo(.1, -2.26); c.quadraticCurveTo(.1 + k * .3 - .3, -2.95, -.55 + k * .22, -3.0 + k * .12); c.stroke(); } }
  const wc = o.wcol || col, ax = .46, ay = -1.62; seg([[.1, -1.74], [ax, ay]], .12, col);
  const w = o.weapon || 'spear', a = o.wang ?? -.5, L = o.wlen || 2.3, dx = Math.cos(a), dy = Math.sin(a), bx = ax - dx * L * .38, by = ay - dy * L * .38, tx = ax + dx * L * .62, ty = ay + dy * L * .62;
  if (w === 'twin') { seg([[ax, ay], [ax + .75, ay - .55]], .05, wc); seg([[-.1, -1.7], [-.5, -2.35]], .05, wc); }
  else if (w === 'torch') { seg([[ax, ay], [ax + .25, ay - .7]], .05, col); }
  else if (w !== 'none') {
    seg([[bx, by], [tx, ty]], .045, wc); c.fillStyle = wc; c.save(); c.translate(tx, ty); c.rotate(a);
    if (w === 'spear') { c.beginPath(); c.moveTo(0, -.06); c.lineTo(.32, 0); c.lineTo(0, .06); c.fill(); c.fillStyle = o.tassel || 'rgba(170,30,24,.9)'; c.beginPath(); c.ellipse(-.06, .02, .07, .11, 0, 0, 7); c.fill(); }
    if (w === 'halberd') { c.beginPath(); c.moveTo(0, -.05); c.lineTo(.4, 0); c.lineTo(0, .05); c.fill(); for (const k of [-1, 1]) { c.beginPath(); c.moveTo(-.02, k * .05); c.quadraticCurveTo(.1, k * .32, .3, k * .2); c.quadraticCurveTo(.16, k * .2, .14, k * .05); c.fill(); } }
    if (w === 'glaive') { c.beginPath(); c.moveTo(-.04, .04); c.quadraticCurveTo(.2, -.34, .62, -.1); c.quadraticCurveTo(.3, .0, .06, .09); c.fill(); }
    c.restore();
  }
  c.restore();
}
function robed(x, y, s, col, o = {}) { // 站立的長袍人物（背影）
  const d = o.dir || 1, bow = o.bow ? .1 : 0;
  c.save(); c.translate(x, y); c.rotate(d * bow); c.fillStyle = col;
  c.beginPath(); c.moveTo(-s * .2, 0); c.quadraticCurveTo(-s * .13, -s * .4, -s * .1, -s * .56); c.quadraticCurveTo(-s * .2, -s * .62, -s * .17, -s * .78); c.quadraticCurveTo(0, -s * .86, s * .17, -s * .78); c.quadraticCurveTo(s * .2, -s * .62, s * .1, -s * .56); c.quadraticCurveTo(s * .14, -s * .4, s * .23, 0); c.closePath(); c.fill();
  for (const k of [-1, 1]) { c.beginPath(); c.moveTo(k * s * .15, -s * .76); c.quadraticCurveTo(k * s * .3, -s * .6, k * s * .25, -s * .36); c.lineTo(k * s * .12, -s * .4); c.closePath(); c.fill(); }
  if (o.cape) { c.fillStyle = o.cape; c.beginPath(); c.moveTo(-s * .16, -s * .78); c.quadraticCurveTo(-s * .3, -s * .3, -s * .22, -s * .06); c.lineTo(s * .22, -s * .06); c.quadraticCurveTo(s * .3, -s * .3, s * .16, -s * .78); c.fill(); c.fillStyle = col; }
  c.beginPath(); c.arc(0, -s * .88, s * .09, 0, 7); c.fill();
  if (o.hat) { c.beginPath(); c.moveTo(-s * .24, -s * .9); c.quadraticCurveTo(0, -s * 1.06, s * .24, -s * .9); c.closePath(); c.fill(); } else { c.fillRect(-s * .035, -s * 1.03, s * .07, s * .08); c.fillRect(-s * .07, -s * 1.0, s * .14, s * .025); }
  if (o.spear) seg([[s * .28, 0], [s * .3, -s * 1.5]], Math.max(1, s * .028), col);
  c.restore();
}
function cottage(x, y, s, wall, roofc, win) {
  c.fillStyle = wall; c.fillRect(x - s * .5, y - s * .42, s, s * .42);
  c.fillStyle = roofc; c.beginPath(); c.moveTo(x - s * .68, y - s * .38); c.quadraticCurveTo(x - s * .3, y - s * .62, x - s * .22, y - s * .86); c.lineTo(x + s * .22, y - s * .86); c.quadraticCurveTo(x + s * .3, y - s * .62, x + s * .68, y - s * .38); c.closePath(); c.fill();
  if (win) { glow(x - s * .05, y - s * .2, s * .6, 'rgba(255,170,70,.35)'); c.fillStyle = win; c.fillRect(x - s * .14, y - s * .34, s * .2, s * .34); c.fillRect(x + s * .2, y - s * .3, s * .14, s * .13); }
}
function fence(x0, x1, y, h, col) { for (let x = x0; x < x1; x += 7) seg([[x, y + R(-1, 1)], [x + R(-1, 1), y - h * R(.8, 1.1)]], 1.4, col); seg([[x0, y - h * .6], [x1, y - h * .62]], 1.2, col); }
function ship(x, y, s, col, o = {}) {
  c.fillStyle = col; c.beginPath(); c.moveTo(x - s * 1.1, y - s * .34); c.quadraticCurveTo(x - s * .9, y + s * .02, x - s * .7, y); c.lineTo(x + s * .75, y); c.quadraticCurveTo(x + s * 1.05, y - s * .05, x + s * 1.25, y - s * .46); c.lineTo(x + s * .8, y - s * .26); c.lineTo(x - s * .75, y - s * .26); c.closePath(); c.fill();
  c.fillRect(x - s * .5, y - s * .48, s * .8, s * .24); roof(x - s * .1, y - s * .46, s * .95, s * .13, col, .08);
  seg([[x + s * .05, y - s * .5], [x + s * .05, y - s * 1.75]], Math.max(1, s * .04), col);
  if (!o.noSail) { c.fillStyle = o.sail || col; c.beginPath(); c.moveTo(x - s * .38, y - s * 1.68); c.lineTo(x + s * .5, y - s * 1.7); c.lineTo(x + s * .56, y - s * .72); c.lineTo(x - s * .44, y - s * .7); c.fill(); c.strokeStyle = 'rgba(0,0,0,.35)'; c.lineWidth = 1; for (let i = 1; i < 6; i++) { c.beginPath(); c.moveTo(x - s * .42, y - s * (.7 + i * .165)); c.lineTo(x + s * .54, y - s * (.72 + i * .165)); c.stroke(); } }
  if (o.flag) flag(x + s * .05, y - s * 1.7, s * .5, col, o.flag, -1, s * .3);
}
function tent(x, y, s, col, lit) { c.fillStyle = col; c.beginPath(); c.moveTo(x - s * .6, y); c.lineTo(x - s * .5, y - s * .3); c.quadraticCurveTo(x - s * .2, y - s * .4, x, y - s * .72); c.quadraticCurveTo(x + s * .2, y - s * .4, x + s * .5, y - s * .3); c.lineTo(x + s * .6, y); c.fill(); seg([[x, y - s * .72], [x, y - s * .9]], 1, col); if (lit) { glow(x, y - s * .12, s * .55, 'rgba(255,170,80,.4)'); c.fillStyle = lit; c.beginPath(); c.moveTo(x - s * .09, y); c.lineTo(x, y - s * .28); c.lineTo(x + s * .09, y); c.fill(); } }
function meteor(x1, y1, x2, y2) { c.save(); c.globalCompositeOperation = 'lighter'; const g = lg(x1, y1, x2, y2, [[0, 'rgba(255,255,255,0)'], [.8, 'rgba(210,225,255,.55)'], [1, 'rgba(255,255,255,1)']]); c.strokeStyle = g; c.lineWidth = 2.4; c.lineCap = 'round'; c.beginPath(); c.moveTo(x1, y1); c.lineTo(x2, y2); c.stroke(); c.lineWidth = 7; c.globalAlpha = .18; c.stroke(); c.restore(); glow(x2, y2, 46, 'rgba(210,225,255,.8)'); glow(x2, y2, 9, 'rgba(255,255,255,1)'); }
function grass(n, y0, y1, col) { for (let i = 0; i < n; i++) { const x = R(0, W), y = R(y0, y1), h = R(5, 16) * (.5 + (y - y0) / (y1 - y0)); c.strokeStyle = col; c.lineWidth = R(.6, 1.4); c.beginPath(); c.moveTo(x, y); c.quadraticCurveTo(x + R(-3, 3), y - h * .6, x + R(-8, 8), y - h); c.stroke(); } }
function cliff(x0, top, col, s, rim) {
  const yAt = x => { const u = Math.min(1, Math.max(0, (x - x0) / 150)); return H * .56 - (H * .56 - top) * u * u * (3 - 2 * u) - (fbm(x * .02, s, 4) - .5) * 46 * u; };
  c.beginPath(); c.moveTo(x0 - 150, H); c.quadraticCurveTo(x0 - 60, H * .7, x0 - 30, yAt(x0 - 30)); for (let x = x0 - 30; x <= W; x += 3) c.lineTo(x, yAt(x)); c.lineTo(W, H); c.closePath(); c.fillStyle = col; c.fill();
  if (rim) { c.save(); c.clip(); for (let i = 0; i < 26; i++) { const x = x0 + R(0, W - x0), y = yAt(x) + R(0, 200); c.strokeStyle = rim; c.globalAlpha = R(.15, .5); c.lineWidth = R(1, 3); c.beginPath(); c.moveTo(x, y); c.lineTo(x + R(-10, 4), y + R(40, 150)); c.stroke(); } c.restore(); }
}
function finish(tint) {
  if (tint) { c.save(); c.globalCompositeOperation = 'soft-light'; c.fillStyle = tint; c.fillRect(0, 0, W, H); c.restore(); }
  c.fillStyle = rg(W / 2, H * .46, W * .72, [[0, 'rgba(0,0,0,0)'], [.62, 'rgba(0,0,0,0)'], [1, 'rgba(0,0,0,.62)']]); c.fillRect(0, 0, W, H);
  const im = c.getImageData(0, 0, W, H), d = im.data; // 顆粒與筆觸
  for (let y = 0, i = 0; y < H; y++) for (let x = 0; x < W; x++, i += 4) { const n = (h1(x * 7.13 + y * 311.7, 3) - .5) * 16 + (fbm(x * .05 + y * .31, 9, 2) - .5) * 9; d[i] += n; d[i + 1] += n; d[i + 2] += n; }
  c.putImageData(im, 0, 0);
}

export const SCENES = {
  sanying() { // 三英戰呂布
    sky([[0, '#5b4a3c'], [.35, '#a8793f'], [.62, '#e2b25a'], [1, '#c98c3c']]); glow(W * .5, H * .5, 330, 'rgba(255,225,150,.6)');
    ridge(H * .5, 150, '#8a6a44', 3, .004); ridge(H * .56, 110, '#6d5236', 8, .007);
    mist(H * .58, 60, 'rgba(240,205,140,1)', .5);
    passGate(W * .5, H * .66, 190, 92, '#43301f'); mist(H * .68, 44, 'rgba(235,190,120,1)', .65);
    ground(H * .66, [[0, '#b98848'], [1, '#5e4023']]);
    crowd(-10, 300, H * .73, 30, 26, '#2e2014', 4, 'rgba(60,70,110,.9)', 1); crowd(660, W + 10, H * .73, 30, 26, '#2e2014', 4, 'rgba(110,26,20,.92)', -1);
    puffs(40, 150, 820, H * .74, H * .92, 40, 120, 'rgba(240,200,130,1)', .2);
    rider(600, H * .9, 62, -1, '#140c08', { rear: true, weapon: 'halberd', wang: -1.1, wlen: 3.0, plume: '#a3261c', cape: '#5a1410', horse: '#1c0f0a' });
    rider(250, H * .93, 50, 1, '#1b120c', { weapon: 'glaive', wang: -.75, wlen: 2.6, cape: '#1d3a25' });
    rider(385, H * .97, 54, 1, '#120b07', { weapon: 'spear', wang: -.35, wlen: 2.9, tassel: '#111' });
    rider(160, H * .985, 46, 1, '#20150e', { weapon: 'twin', cape: '#6b5a2c' });
    puffs(30, 0, W, H * .86, H, 50, 130, 'rgba(225,180,110,1)', .22); embers(0, 0, 0, 0, 0);
    finish('rgba(255,170,60,.25)');
  },
  wuchao() { // 火燒烏巢
    sky([[0, '#070a14'], [.45, '#1a1420'], [.7, '#5a2412'], [1, '#c0541a']]); stars(120, H * .4);
    ridge(H * .55, 120, '#150f14', 5, .005); glow(W * .55, H * .62, 420, 'rgba(255,110,30,.5)');
    ground(H * .62, [[0, '#6a2c12'], [.4, '#2b130b'], [1, '#090506']]);
    for (let i = 0; i < 9; i++) { const x = 60 + i * 105 + R(-16, 16), y = H * .7 + R(-6, 10), s = R(74, 96); if (i % 4 !== 3) fire(x + R(-8, 8), y - s * .55, s * 1.25, s * R(1.5, 2.2), 30); c.fillStyle = '#0f0806'; c.fillRect(x - s * .42, y - s * .6, s * .84, s * .6); c.beginPath(); c.moveTo(x - s * .56, y - s * .56); c.lineTo(x, y - s * 1.12); c.lineTo(x + s * .56, y - s * .56); c.fill(); if (i % 4 !== 3) fire(x + s * R(-.3, .3), y - s * .9, s * .35, s * .7, 8); }
    smoke(200, H * .3, 700, 190, 'rgba(30,16,12,1)', .22);
    fence(0, W, H * .76, 22, '#0d0706');
    for (let i = 0; i < 4; i++) { c.fillStyle = '#0b0605'; const x = 130 + i * 230, y = H * .84; c.fillRect(x - 34, y - 20, 68, 16); c.beginPath(); c.arc(x - 22, y, 11, 0, 7); c.arc(x + 22, y, 11, 0, 7); c.fill(); c.beginPath(); c.ellipse(x, y - 26, 30, 13, 0, 0, 7); c.fill(); if (i % 2) fire(x, y - 26, 44, 70, 14); }
    const rs = [[150, .93, 46], [330, .975, 56], [560, .94, 50], [760, .99, 60]];
    for (const [x, y, s] of rs) { rider(x, H * y, s, 1, '#060303', { weapon: 'torch', cape: '#160806' }); fire(x + s * .72, H * y - s * 2.45, s * .3, s * .55, 8); }
    embers(380, 0, W, 0, H * .85);
    finish('rgba(255,90,20,.2)');
  },
  sangu() { // 三顧茅廬
    sky([[0, '#7f8c98'], [.5, '#b9c2c8'], [1, '#e2e5e4']]);
    ridge(H * .42, 190, '#a9b4bd', 4, .004); mist(H * .46, 60, 'rgba(235,238,240,1)', .8);
    ridge(H * .55, 150, '#8c99a4', 9, .006); mist(H * .6, 50, 'rgba(240,242,244,1)', .8);
    for (let i = 0; i < 16; i++) pine(R(0, W), H * .66 + R(-12, 10), R(50, 90), '#5f6d76', 'rgba(240,244,246,.8)');
    ground(H * .64, [[0, '#dfe4e6'], [1, '#aeb8c0']]);
    for (let i = 0; i < 22; i++) bamboo(560 + R(0, 380), H * .74 + R(-8, 10), R(110, 190), '#3f4d4a');
    cottage(700, H * .76, 190, '#4a4038', '#e9edee', '#ffcf7a');
    c.fillStyle = '#2a2622'; c.beginPath(); c.arc(688, H * .76 - 48, 7, 0, 7); c.fill(); c.fillRect(680, H * .76 - 42, 16, 26); // 屋內人影
    fence(470, 610, H * .8, 26, '#3a332c'); fence(800, W, H * .8, 26, '#3a332c');
    c.fillStyle = 'rgba(150,160,170,.5)'; c.beginPath(); c.moveTo(250, H); c.quadraticCurveTo(420, H * .86, 640, H * .79); c.lineTo(690, H * .79); c.quadraticCurveTo(500, H * .9, 420, H); c.fill(); // 雪徑
    pine(96, H * .98, 330, '#2c3438', 'rgba(244,247,248,.92)'); bareTree(900, H * .97, 190, '#2f2b28');
    robed(452, H * .89, 100, '#2b2a2e', { bow: true, dir: 1, cape: '#4a4650' }); robed(366, H * .93, 112, '#23201f', { cape: '#28402e' }); robed(286, H * .955, 118, '#1e1b1a', { hat: true, spear: true });
    snow(520);
    finish('rgba(170,200,230,.22)');
  },
  changban() { // 長坂坡
    sky([[0, '#2c2530'], [.4, '#7a4034'], [.66, '#d98a4a'], [1, '#8a4a2c']]); glow(W * .68, H * .56, 260, 'rgba(255,200,130,.6)');
    ridge(H * .56, 110, '#5a3a34', 6, .004); mist(H * .6, 46, 'rgba(230,160,110,1)', .5);
    ground(H * .62, [[0, '#9a6038'], [1, '#2a1711']]);
    seg([[40, H * .63], [120, H * .615], [200, H * .63]], 4, '#35221c'); for (const x of [70, 120, 170]) seg([[x, H * .625], [x, H * .66]], 3, '#35221c'); // 遠處長坂橋
    crowd(260, W + 20, H * .69, 60, 20, '#3a231c', 7, 'rgba(60,70,120,.85)', -1);
    crowd(420, W + 30, H * .77, 44, 30, '#24140f', 5, 'rgba(50,60,110,.9)', -1, -.3);
    puffs(40, 100, W, H * .72, H * .95, 50, 130, 'rgba(240,170,110,1)', .2);
    glow(330, H * .78, 190, 'rgba(255,235,200,.4)');
    rider(330, H * .95, 78, 1, '#e9e6e0', { horse: '#f4f1ea', weapon: 'spear', wang: -.2, wlen: 3.2, wcol: '#f4efe4', cape: '#c9ccd4', tassel: '#c62a20' });
    c.fillStyle = '#b3261c'; c.beginPath(); c.ellipse(342, H * .95 - 122, 11, 9, 0, 0, 7); c.fill(); // 懷中襁褓
    crowd(640, W + 40, H * .99, 12, 62, '#0e0806', 2, 'rgba(40,50,100,.95)', -1, -.5);
    soldier(40, H * 1.0, 70, '#0e0806', true, .5);
    puffs(26, 0, W, H * .9, H, 60, 130, 'rgba(200,130,80,1)', .2); embers(40, 0, W, H * .3, H);
    finish('rgba(255,140,70,.2)');
  },
  chibi() { // 赤壁之戰
    sky([[0, '#05070f'], [.4, '#1b1016'], [.62, '#7a2a10'], [1, '#d0601c']]); stars(140, H * .36); moon(150, 86, 20);
    ridge(H * .5, 90, '#1a0f10', 2, .005); glow(W * .55, H * .52, 460, 'rgba(255,100,20,.5)');
    water(H * .52, [[0, '#a8431a'], [.3, '#4a1c14'], [1, '#07080e']], 'rgba(255,170,90,.1)');
    cliff(690, H * .1, '#4a1a12', 7, 'rgba(255,120,50,1)'); cliff(800, H * .2, '#210c0a', 12, 'rgba(200,70,30,1)');
    smoke(120, H * .36, 640, 190, 'rgba(26,12,10,1)', .25);
    for (let i = 0; i < 7; i++) { const x = 70 + i * 96, y = H * .6 + (i % 2) * 5, s = 54; fire(x, y - s * .3, s * 1.7, s * R(2.2, 3.3), 26); ship(x, y, s, '#0a0505', { sail: '#170908', noSail: i % 3 === 1 }); fire(x + R(-14, 14), y - s * .2, s * .5, s * .8, 8); reflect(x, y + 4, s * 1.8, 'rgba(255,130,40,1)', .5); if (i) seg([[x - 96 + s, y - s * .2], [x - s, y - s * .2]], 1.5, '#0e0707'); }
    for (const [x, y, s] of [[210, .8, 60], [520, .87, 82]]) { ship(x, H * y, s, '#060304', { sail: '#150909', flag: 'rgba(150,30,20,.95)' }); reflect(x, H * y + 4, s * 1.4, 'rgba(255,120,40,1)', .22); }
    for (const [x, y] of [[330, .68], [450, .7], [600, .66]]) { c.fillStyle = '#080404'; c.beginPath(); c.moveTo(x - 30, H * y - 6); c.quadraticCurveTo(x, H * y + 6, x + 34, H * y - 8); c.lineTo(x + 26, H * y); c.lineTo(x - 24, H * y); c.fill(); fire(x, H * y - 6, 34, 46, 10); reflect(x, H * y + 2, 40, 'rgba(255,140,50,1)', .4); }
    embers(520, 0, W, 0, H * .8);
    finish('rgba(255,80,20,.22)');
  },
  wuzhang() { // 星落五丈原
    sky([[0, '#060a1c'], [.5, '#14254a'], [.8, '#3a4a70'], [1, '#6b6a7c']]); stars(420, H * .62);
    c.save(); c.globalAlpha = .16; c.fillStyle = rg(W * .6, H * .1, 420, [[0, '#9fb4ff'], [1, 'rgba(0,0,0,0)']]); c.fillRect(0, 0, W, H); c.restore();
    meteor(300, 40, 700, 250);
    ridge(H * .62, 110, '#121c38', 4, .004); mist(H * .66, 40, 'rgba(120,140,190,1)', .4);
    ridge(H * .7, 60, '#0c142a', 11, .008);
    ground(H * .7, [[0, '#16203c'], [1, '#05070f']]);
    for (let r = 0; r < 3; r++) for (let i = 0; i < 9 - r * 2; i++) { const s = 34 + r * 20, x = 330 + i * (s * 1.9) + R(-10, 10) + r * 20, y = H * (.74 + r * .07); tent(x, y, s, r === 2 ? '#070a14' : '#0b1022', (i + r) % 3 === 0 ? '#ffc978' : null); }
    for (const x of [420, 640, 850]) flag(x, H * .86, 110, '#060810', 'rgba(170,150,90,.6)', 1, 30);
    c.fillStyle = '#04060c'; c.beginPath(); c.moveTo(0, H); c.lineTo(0, H * .8); c.quadraticCurveTo(160, H * .74, 330, H * .84); c.quadraticCurveTo(400, H * .93, 440, H); c.fill(); // 高坡
    const x = 190, y = H * .805; // 四輪車與持扇者
    c.fillStyle = '#04060c'; c.strokeStyle = '#04060c'; c.lineWidth = 3; c.beginPath(); c.arc(x - 16, y, 17, 0, 7); c.stroke(); c.beginPath(); c.arc(x + 30, y + 2, 13, 0, 7); c.stroke(); c.fillRect(x - 32, y - 26, 70, 10); c.fillRect(x - 34, y - 66, 7, 44);
    c.beginPath(); c.moveTo(x - 26, y - 24); c.quadraticCurveTo(x - 30, y - 62, x - 10, y - 74); c.lineTo(x + 8, y - 70); c.quadraticCurveTo(x + 22, y - 44, x + 34, y - 24); c.fill();
    c.beginPath(); c.arc(x - 2, y - 84, 10, 0, 7); c.fill(); c.fillRect(x - 12, y - 100, 20, 8); c.fillRect(x - 6, y - 106, 9, 8);
    seg([[x + 6, y - 58], [x + 30, y - 66]], 5, '#04060c'); c.beginPath(); c.moveTo(x + 28, y - 66); c.quadraticCurveTo(x + 40, y - 96, x + 58, y - 84); c.quadraticCurveTo(x + 52, y - 66, x + 28, y - 62); c.fill();
    grass(260, H * .8, H, 'rgba(6,9,18,.95)');
    finish('rgba(90,120,255,.16)');
  },
};

export function paint(canvas, id) { c = canvas.getContext('2d'); canvas.width = W; canvas.height = H; seed = [...id].reduce((a, ch) => a * 31 + ch.charCodeAt(0) >>> 0, 7); SCENES[id](); }
