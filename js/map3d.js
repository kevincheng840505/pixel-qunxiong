// 3D 地圖：立體地形、城池關港模型、樹林、部隊。座標：X = 邏輯 x，Z = 邏輯 y，Y = 高度。
import * as T from './vendor/three.module.min.js';
import { GLTFLoader } from './vendor/GLTFLoader.js';
import { MeshoptDecoder } from './vendor/meshopt_decoder.module.js';
import { mergeGeometries } from './vendor/BufferGeometryUtils.js';
import { CITIES, EDGES, MAP_W, MAP_H } from './data.js';
import { elevation, isSea, riverPaths, LAKES, hash } from './geo.js';
import { biomeAt } from './region.js';
import { worldTint, SEASON_WASH } from './terramap.js';
import { facColor } from './art.js';

const LOW = typeof matchMedia !== 'undefined' && matchMedia('(max-width: 760px), (pointer: coarse)').matches;
// 畫質分級：手機預設「中」，桌機預設「高」；玩家可在選單切換，太慢時自動往下調
// step、tex、trees 只在載入時生效；其餘可即時切換
export const QUALITY = {
  high: { n: '高', step: 1.2, shadow: true, dpr: 1.75, trees: 1, hiZoom: 12, tex: 4096 },
  mid: { n: '中', step: 1.5, shadow: true, dpr: 1.25, trees: 0.6, hiZoom: 20, tex: 2880 },
  low: { n: '低', step: 2.0, shadow: false, dpr: 1, trees: 0.35, hiZoom: Infinity, tex: 2048 },
};
const store = typeof localStorage !== 'undefined' ? localStorage : { getItem: () => null, setItem() {} };
let qName = QUALITY[store.getItem('pxqx.q')] ? store.getItem('pxqx.q') : LOW ? 'mid' : 'high';
let Q = QUALITY[qName];
const LOADQ = Q;                 // 載入時的設定（地形網格、貼圖、樹木密度）
export const quality = () => qName;
const STEP = LOADQ.step;   // 地形網格間距（邏輯單位）

const GW = Math.round(MAP_W / STEP) + 1, GH = Math.round(MAP_H / STEP) + 1;
const SEA_Y = -0.12, FLOOR_Y = -1.3;
const FOV = 30, RAD = Math.PI / 180;

let renderer, scene, cam, sun, hemi, terrain, water, texCv, tex, texKey = '';
let HGT = null, RIV = null;
let CW = 1, CH = 1, pitch = 58 * RAD, dist = 100, vz = 3;
let trees = [], treeJob = null;
const nodes = new Map(), armies = new Map(), facMats = new Map();
let ringCity, ringArmy, ringHover;
const v3 = new T.Vector3();
const HEXU = { value: 0 };
// 地表冷色調：白天把宣紙色的山水壓暗、偏藍灰，配合深色介面（0＝原色）
const GRADEU = { value: 1 };

export const active = () => !!renderer;

// ---------- 烘焙素材（tools/bake_shanshui.py 產出）：高度圖與設色山水底色 ----------
const HN = 2;                       // 高度圖每單位格數
let BAKED = null;                   // { h: Float32Array, w, h }
let PAINT = null;                   // 設色底圖
const loadImg = src => new Promise((ok, no) => { const im = new Image(); im.onload = () => ok(im); im.onerror = no; im.src = src; });
const ASSETS = typeof document === 'undefined' ? Promise.resolve() : Promise.all([
  fetch('img/map/height.png').then(r => r.blob()).then(b => createImageBitmap(b, { colorSpaceConversion: 'none', premultiplyAlpha: 'none' })).then(bm => {
    const cv = document.createElement('canvas'); cv.width = bm.width; cv.height = bm.height;
    const c = cv.getContext('2d', { willReadFrequently: true }); c.drawImage(bm, 0, 0);
    const d = c.getImageData(0, 0, bm.width, bm.height).data, a = new Float32Array(bm.width * bm.height);
    for (let k = 0; k < a.length; k++) a[k] = (d[k * 4] * 256 + d[k * 4 + 1]) / 65535 * 14 - 2;
    BAKED = { a, w: bm.width, h: bm.height };
  }),
  loadImg('img/map/shanshui.webp').then(im => { PAINT = im; }),
]).catch(e => { console.warn('3D 地形素材讀取失敗，改用即時計算', e); BAKED = null; PAINT = null; });
const bakedAt = (x, y) => {
  const { a, w, h } = BAKED;
  const fx = Math.max(0, Math.min(w - 1.001, x * HN)), fy = Math.max(0, Math.min(h - 1.001, y * HN));
  const i = fx | 0, j = fy | 0, u = fx - i, v = fy - j, k = j * w + i;
  return (a[k] * (1 - u) + a[k + 1] * u) * (1 - v) + (a[k + w] * (1 - u) + a[k + w + 1] * u) * v;
};
export const pitchSin = () => Math.sin(pitch);

// ---------- 建築模型（tools/blender_buildings.py → img/models/*.glb） ----------
// 每種模型有 lo、hi 兩級；lo 先載入全部換掉程式化模型，拉近時才下載 hi。
const MODEL = { meta: null, lo: new Map(), hi: new Map(), hiReq: false };
let MMAT = null;
const modelMats = () => MMAT || (MMAT = {
  body: new T.MeshLambertMaterial({ vertexColors: true }),
  ink: new T.MeshBasicMaterial({ color: '#3a3027', side: T.FrontSide }),
});
let gltf = null;
function loadModelSet(lod, names) {
  if (typeof document === 'undefined') return Promise.resolve();
  gltf = gltf || new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  return Promise.all(names.map(n => gltf.loadAsync(`img/models/${n}_${lod}.glb`).then(g => {
    // 取出各網格與其相對模型根的變換（gltfpack 量化後網格節點帶縮放位移）
    g.scene.updateMatrixWorld(true);
    const parts = [];
    g.scene.traverse(o => { if (o.isMesh) parts.push({ geo: o.geometry, ink: /ink/.test(o.material.name), m: o.matrixWorld.clone() }); });
    MODEL[lod].set(n, parts);
  }))).then(() => { dirty = true; });
}
const modelName = c => c.kind === 'pass' ? 'pass0' : c.kind === 'port' ? 'port0' : `city${c.size === '大' ? 'L' : c.size === '中' ? 'M' : 'S'}${c.id % 2}`;
const VILLAGE_N = 4;
// 部隊模型（tools/blender_units.py）：寫實比例的步卒與騎馬主將，未壓縮（體積小，方便合併成小隊網格）
let UNITS = null;
const UNIT_NAMES = ['unit_ji', 'unit_dao', 'unit_nu', 'unit_general'];   // 戟兵、刀盾兵、弩手、主將（漢末裝束）
const UNITS_READY = typeof document === 'undefined' ? Promise.resolve() : Promise.all(UNIT_NAMES.map(n => {
  gltf = gltf || new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  return gltf.loadAsync(`img/models/${n}.glb`).then(g => {
    g.scene.updateMatrixWorld(true);
    const body = [], tab = [];
    g.scene.traverse(o => {
      if (!o.isMesh) return;
      const geo = o.geometry.clone().applyMatrix4(o.matrixWorld);
      for (const k of Object.keys(geo.attributes)) if (!['position', 'normal', 'color'].includes(k)) geo.deleteAttribute(k);
      (/tab/.test(o.material.name) ? tab : body).push(geo.index ? geo.toNonIndexed() : geo);
    });
    return [n, { body: mergeGeometries(body), tab: mergeGeometries(tab) }];
  });
})).then(list => { UNITS = Object.fromEntries(list); ARMY_GEO.clear(); dirty = true; }).catch(e => console.warn('部隊模型讀取失敗，沿用簡易模型', e));
const MODELS_READY = typeof document === 'undefined' ? Promise.resolve(false) : fetch('img/models/models.json').then(r => r.json()).then(meta => {
  MODEL.meta = meta;
  const names = [...new Set(CITIES.map(modelName))];
  for (let v = 0; v < VILLAGE_N; v++) names.push('village' + v);
  return loadModelSet('lo', names).then(() => true);
}).catch(e => { console.warn('建築模型讀取失敗，沿用程式化模型', e); return false; });
// 把一組網格掛到群組下（共用幾何與材質）
function modelGroup(parts, shadow) {
  const g = new T.Group(), M = modelMats();
  for (const p of parts) {
    const o = new T.Mesh(p.geo, p.ink ? M.ink : M.body);
    o.matrixAutoUpdate = false; o.matrix.copy(p.m);
    if (!p.ink) { o.castShadow = shadow; o.receiveShadow = true; }
    g.add(o);
  }
  return g;
}
// 據點朝向：城門朝南；關的城門順著道路；港的碼頭朝水
function nodeYaw(c) {
  if (c.kind === 'pass') {
    const nb = EDGES.filter(e => e[0] === c.id || e[1] === c.id).map(e => CITIES.find(o => o.id === (e[0] === c.id ? e[1] : e[0]))).filter(Boolean);
    if (nb.length >= 2) return Math.atan2(nb[1].x - nb[0].x, nb[1].y - nb[0].y);
    if (nb.length === 1) return Math.atan2(nb[0].x - c.x, nb[0].y - c.y);
    return 0;
  }
  if (c.kind === 'port') {
    let best = 0, bh = 1e9;
    for (let k = 0; k < 16; k++) {
      const a = k / 16 * Math.PI * 2, dx = Math.sin(a), dz = Math.cos(a);
      let h = 0; for (const r of [1.5, 2.5, 3.5]) h += heightAt(c.x + dx * r, c.y + dz * r);
      if (h < bh) { bh = h; best = a; }
    }
    return best;
  }
  return 0;
}
// 村落：城外平地上的小聚落，位置由雜湊決定（每次相同）
let VILLAGES = [];
function placeVillages() {
  VILLAGES = [];
  for (const c of CITIES) {
    if (c.kind !== 'city') continue;
    const n = (c.size === '大' ? 3 : c.size === '中' ? 2 : 1) + (hash(c.id, 5, 301) > 0.5 ? 1 : 0);
    for (let k = 0, got = 0; k < 14 && got < n; k++) {
      const a = hash(c.id, k, 302) * Math.PI * 2, r = (c.size === '大' ? 8.5 : 7) + hash(c.id, k, 303) * 4;
      const x = c.x + Math.sin(a) * r, y = c.y + Math.cos(a) * r;
      if (x < 3 || y < 3 || x > MAP_W - 3 || y > MAP_H - 3) continue;
      const h = heightAt(x, y); if (h < 0.15 || h > 3) continue;
      let flat = true; for (const [dx, dy] of [[2, 0], [-2, 0], [0, 1.6], [0, -1.6], [1.4, 1.2], [-1.4, -1.2]]) if (Math.abs(heightAt(x + dx, y + dy) - h) > 0.35) flat = false;
      if (!flat || RIV[Math.round(y / STEP) * GW + Math.round(x / STEP)] > 0.05) continue;
      if (CITIES.some(o => Math.hypot(o.x - x, o.y - y) < 6) || VILLAGES.some(v => Math.hypot(v.x - x, v.y - y) < 5)) continue;
      VILLAGES.push({ x, y, h, v: Math.floor(hash(c.id, k, 304) * VILLAGE_N), r: hash(c.id, k, 305) * Math.PI * 2 }); got++;
    }
  }
}
// 村落用實例化網格：每種樣式、每級細節、每個材質各一個
let villageMeshes = { lo: [], hi: [] };
function buildVillages(lod) {
  if (!VILLAGES.length || villageMeshes[lod].length) return;
  const M = modelMats(), P = new T.Matrix4(), Q = new T.Quaternion(), S = new T.Vector3(1.7, 1.7, 1.7),   // 村落放大，與樹木比例相稱
    Pv = new T.Vector3(), out = new T.Matrix4();
  for (let v = 0; v < VILLAGE_N; v++) {
    const parts = MODEL[lod].get('village' + v), L = VILLAGES.filter(q => q.v === v);
    if (!parts || !L.length) continue;
    for (const p of parts) {
      const im = new T.InstancedMesh(p.geo, p.ink ? M.ink : M.body, L.length);
      L.forEach((q, i) => { Q.setFromAxisAngle(v3.set(0, 1, 0), q.r); Pv.set(q.x, q.h - 0.03, q.y); P.compose(Pv, Q, S); im.setMatrixAt(i, out.multiplyMatrices(P, p.m)); });
      im.computeBoundingSphere(); im.visible = false; im.receiveShadow = !p.ink;
      scene.add(im); villageMeshes[lod].push(im);
    }
  }
  dirty = true;
}
function attachModels() {
  for (const c of CITIES) {
    const g = nodes.get(c.id), n = modelName(c), lo = MODEL.lo.get(n);
    if (!g || !lo || g.userData.lo) continue;
    const meta = MODEL.meta[n];
    g.remove(g.userData.proc); g.userData.proc = null;
    const o = modelGroup(lo, true); o.rotation.y = g.userData.yaw; g.add(o); g.userData.lo = o;
    g.userData.w = meta.w; g.userData.glb = true;
    const [fx, fy, fz] = meta.flag, cs = Math.cos(g.userData.yaw), sn = Math.sin(g.userData.yaw);
    g.userData.flag.position.set(fx * cs + fz * sn, fy, -fx * sn + fz * cs);
  }
  buildVillages('lo');
  dirty = true; shadowKey = '';   // 陰影快取也要重算，否則留著舊模型的影子
}
function attachHi() {
  for (const c of CITIES) {
    const g = nodes.get(c.id), hi = MODEL.hi.get(modelName(c));
    if (!g || !hi || g.userData.hi) continue;
    const o = modelGroup(hi, true); o.rotation.y = g.userData.yaw; o.visible = false; g.add(o); g.userData.hi = o;
  }
  buildVillages('hi');
  dirty = true; shadowKey = '';
}
function requestHi() {
  if (MODEL.hiReq || !MODEL.meta) return;
  MODEL.hiReq = true;
  const names = [...new Set(CITIES.map(modelName))];
  for (let v = 0; v < VILLAGE_N; v++) names.push('village' + v);
  loadModelSet('hi', names).then(attachHi).catch(e => console.warn('高細節模型讀取失敗', e));
}

// ---------- 高度場 ----------
function buildHeights() {
  const n = GW * GH, sea = new Float32Array(n), riv = new Float32Array(n), h = new Float32Array(n);
  for (let j = 0; j < GH; j++) for (let i = 0; i < GW; i++) sea[j * GW + i] = isSea(i * STEP, j * STEP) ? 1 : 0;
  // 河湖遮罩：畫在小畫布上再讀回
  const cv = document.createElement('canvas'); cv.width = GW; cv.height = GH;
  const c = cv.getContext('2d'); c.scale(1 / STEP, 1 / STEP); c.lineCap = c.lineJoin = 'round'; c.strokeStyle = c.fillStyle = '#fff';
  for (const r of riverPaths) { c.lineWidth = r.w * 0.42 + 0.7; c.beginPath(); r.pts.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y))); c.stroke(); }
  for (const L of LAKES) { c.beginPath(); c.ellipse(L.x[0], L.x[1], L.rx, L.ry, 0, 0, 7); c.fill(); }
  const px = c.getImageData(0, 0, GW, GH).data;
  for (let k = 0; k < n; k++) riv[k] = px[k * 4] / 255;
  const blur = (a, rad) => {
    const t = new Float32Array(n);
    for (let pass = 0; pass < 2; pass++) {
      for (let j = 0; j < GH; j++) for (let i = 0; i < GW; i++) { let s = 0, m = 0; for (let d = -rad; d <= rad; d++) { const x = i + d; if (x >= 0 && x < GW) { s += a[j * GW + x]; m++; } } t[j * GW + i] = s / m; }
      for (let j = 0; j < GH; j++) for (let i = 0; i < GW; i++) { let s = 0, m = 0; for (let d = -rad; d <= rad; d++) { const y = j + d; if (y >= 0 && y < GH) { s += t[y * GW + i]; m++; } } a[j * GW + i] = s / m; }
    }
  };
  blur(sea, 2); blur(riv, 1);
  if (BAKED) {
    for (let j = 0; j < GH; j++) for (let i = 0; i < GW; i++) h[j * GW + i] = bakedAt(i * STEP, j * STEP);
    HGT = h; RIV = riv; return;
  }
  for (let j = 0; j < GH; j++) for (let i = 0; i < GW; i++) {
    const k = j * GW + i, e = elevation(i * STEP, j * STEP);
    let y = 0.28 + 8.5 * Math.pow(Math.max(0, e - 0.12), 1.45);
    const m = Math.min(1, riv[k] * 1.4);
    y += (Math.max(-0.4, y - 2.6) - y) * m;
    const s = sea[k], t = Math.max(0, Math.min(1, (s - 0.25) / 0.5)), ss = t * t * (3 - 2 * t);
    h[k] = y + (FLOOR_Y + 0.1 - y) * ss;
  }
  blur(h, 1);
  // 據點周圍整平，模型才不會懸空或陷入山坡
  for (const ct of CITIES) {
    const ci = Math.round(ct.x / STEP), cj = Math.round(ct.y / STEP), R = 4.6 / STEP | 0;
    const hc = Math.max(0.22, h[cj * GW + ci]);
    for (let j = cj - R; j <= cj + R; j++) for (let i = ci - R; i <= ci + R; i++) {
      if (i < 0 || j < 0 || i >= GW || j >= GH) continue;
      const d = Math.hypot(i * STEP - ct.x, j * STEP - ct.y), w = Math.max(0, Math.min(1, (4.4 - d) / 2));
      const k = j * GW + i; if (ct.kind === 'port' && h[k] < 0) continue;
      h[k] += (hc - h[k]) * w * w * (3 - 2 * w);
    }
  }
  HGT = h; RIV = riv;
}
export function heightAt(x, y) {
  if (!HGT) return 0;
  const fx = Math.max(0, Math.min(GW - 1.001, x / STEP)), fy = Math.max(0, Math.min(GH - 1.001, y / STEP));
  const i = fx | 0, j = fy | 0, u = fx - i, v = fy - j, k = j * GW + i;
  return (HGT[k] * (1 - u) + HGT[k + 1] * u) * (1 - v) + (HGT[k + GW] * (1 - u) + HGT[k + GW + 1] * u) * v;
}
const groundAt = (x, y) => Math.max(SEA_Y, heightAt(x, y));

// ---------- 幾何小工具：合併成單一網格（頂點色） ----------
class Builder {
  constructor() { this.p = []; this.n = []; this.c = []; }
  add(geo, color, m) {
    const g = geo.index ? geo.toNonIndexed() : geo;
    if (m) g.applyMatrix4(m);
    const col = new T.Color(color);
    const P = g.attributes.position.array, N = g.attributes.normal.array;
    for (let i = 0; i < P.length; i += 3) { this.p.push(P[i], P[i + 1], P[i + 2]); this.n.push(N[i], N[i + 1], N[i + 2]); this.c.push(col.r, col.g, col.b); }
    return this;
  }
  box(w, h, d, x, y, z, color, ry = 0) {
    const m = new T.Matrix4().makeRotationY(ry); m.setPosition(x, y + h / 2, z);
    return this.add(new T.BoxGeometry(w, h, d), color, m);
  }
  // 四坡屋頂
  roof(w, h, d, x, y, z, color, ry = 0) {
    const g = new T.ConeGeometry(Math.SQRT1_2, h, 4, 1); g.rotateY(Math.PI / 4); g.scale(w, 1, d);
    const m = new T.Matrix4().makeRotationY(ry); m.setPosition(x, y + h / 2, z);
    return this.add(g, color, m);
  }
  blob(r, x, y, z, color, sy = 1) {
    const g = new T.IcosahedronGeometry(r, 0); g.scale(1, sy, 1);
    return this.add(g, color, new T.Matrix4().makeTranslation(x, y, z));
  }
  cyl(r, h, x, y, z, color, seg = 12) { return this.add(new T.CylinderGeometry(r, r, h, seg), color, new T.Matrix4().makeTranslation(x, y + h / 2, z)); }
  geo() {
    const g = new T.BufferGeometry();
    g.setAttribute('position', new T.Float32BufferAttribute(this.p, 3));
    g.setAttribute('normal', new T.Float32BufferAttribute(this.n, 3));
    g.setAttribute('color', new T.Float32BufferAttribute(this.c, 3));
    return g;
  }
}
const C = { wall: '#b8a688', wallTop: '#d2c3a4', wallDk: '#8d7c62', tile: '#3c4a52', tileLt: '#56656c', red: '#a8402a', redDk: '#7a2e1e', plaster: '#e4dac4', wood: '#7a5838', woodDk: '#54402a', earth: '#a8946e', stone: '#9a9282', stoneDk: '#746c5e', gold: '#c9a35a', sail: '#eee4cc' };

function crenels(b, x0, z0, x1, z1, y, step = 0.42) {
  const len = Math.hypot(x1 - x0, z1 - z0), n = Math.max(2, Math.round(len / step));
  for (let i = 0; i <= n; i += 1) { const t = i / n; b.box(0.2, 0.16, 0.2, x0 + (x1 - x0) * t, y, z0 + (z1 - z0) * t, C.wallTop); }
}
// 兩層樓閣（城門樓、宮殿共用）
function hall(b, x, y, z, w, d, tiers = 1) {
  let yy = y, ww = w, dd = d;
  for (let t = 0; t < tiers; t++) {
    b.box(ww, 0.42, dd, x, yy, z, C.red);
    b.box(ww * 0.86, 0.1, dd * 1.04, x, yy + 0.16, z, C.plaster);
    b.roof(ww * 1.5, 0.16, dd * 1.6, x, yy + 0.42, z, C.tileLt);
    b.roof(ww * 1.22, 0.46, dd * 1.26, x, yy + 0.46, z, C.tile);
    yy += 0.6; ww *= 0.7; dd *= 0.7;
  }
  b.box(0.08, 0.14, 0.08, x, yy + 0.24, z, C.gold);
}
function townGeo(size, id) {
  const b = new Builder();
  const W = size === '大' ? 5.4 : size === '中' ? 4.5 : 3.7, D = W * 0.82, wh = size === '小' ? 0.62 : 0.78, th = 0.3;
  b.box(W + 0.7, 0.1, D + 0.7, 0, -0.04, 0, C.earth);
  b.box(W - 0.2, 0.06, D - 0.2, 0, 0.06, 0, '#a08c68');
  // 城牆
  b.box(W, wh, th, 0, 0, -D / 2, C.wall); b.box(W, wh, th, 0, 0, D / 2, C.wall);
  b.box(th, wh, D, -W / 2, 0, 0, C.wall); b.box(th, wh, D, W / 2, 0, 0, C.wall);
  crenels(b, -W / 2, D / 2 + 0.05, W / 2, D / 2 + 0.05, wh); crenels(b, -W / 2, -D / 2 - 0.05, W / 2, -D / 2 - 0.05, wh);
  crenels(b, -W / 2 - 0.05, -D / 2, -W / 2 - 0.05, D / 2, wh); crenels(b, W / 2 + 0.05, -D / 2, W / 2 + 0.05, D / 2, wh);
  // 角樓
  for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
    const x = sx * W / 2, z = sz * D / 2;
    b.box(0.62, wh + 0.3, 0.62, x, 0, z, C.wallDk);
    b.box(0.5, 0.26, 0.5, x, wh + 0.3, z, C.red);
    b.roof(0.95, 0.36, 0.95, x, wh + 0.56, z, C.tile);
  }
  // 南門樓與門洞
  b.box(1.3, wh + 0.14, th + 0.3, 0, 0, D / 2, C.wallDk);
  b.box(0.44, 0.5, th + 0.34, 0, 0, D / 2, '#1d1712');
  hall(b, 0, wh + 0.14, D / 2, 1.0, 0.42, size === '大' ? 2 : 1);
  if (size !== '小') { b.box(0.9, wh + 0.1, th + 0.2, 0, 0, -D / 2, C.wallDk); hall(b, 0, wh + 0.1, -D / 2, 0.7, 0.36, 1); }
  // 民居
  const nh = size === '大' ? 12 : size === '中' ? 8 : 5;
  for (let k = 0; k < nh; k++) {
    const hx = (hash(k, id, 3) - 0.5) * (W - 1.4), hz = (hash(k, id, 4) - 0.5) * (D - 1.3);
    if (Math.abs(hx) < 1.0 && Math.abs(hz) < 0.8) continue;
    const hw = 0.5 + hash(k, id, 5) * 0.3, ry = hash(k, id, 6) > 0.5 ? 0 : Math.PI / 2;
    b.box(hw, 0.26, 0.36, hx, 0.08, hz, C.plaster, ry);
    b.roof(hw * 1.25, 0.24, 0.5, hx, 0.34, hz, hash(k, id, 7) > 0.5 ? C.tile : C.tileLt, ry);
  }
  // 府衙／宮殿
  b.box(1.7, 0.16, 1.2, 0, 0.08, -0.1, C.stone);
  hall(b, 0, 0.24, -0.1, size === '大' ? 1.25 : 1.0, 0.7, size === '大' ? 3 : size === '中' ? 2 : 1);
  return { geo: b.geo(), flag: [W / 2 - 0.2, wh + 0.9, D / 2], w: W };
}
function passGeo(id) {
  const b = new Builder();
  b.box(5.0, 1.3, 0.6, 0, 0, 0, C.stone);
  crenels(b, -2.5, 0.22, 2.5, 0.22, 1.3, 0.4); crenels(b, -2.5, -0.22, 2.5, -0.22, 1.3, 0.4);
  b.box(0.6, 0.8, 0.66, 0, 0, 0, '#1d1712');
  b.box(1.5, 0.2, 0.9, 0, 1.3, 0, C.stoneDk);
  hall(b, 0, 1.5, 0, 1.15, 0.56, 2);
  for (const sx of [-1, 1]) {
    b.box(0.7, 1.7, 0.8, sx * 2.5, 0, 0, C.stoneDk); b.roof(1.0, 0.36, 1.1, sx * 2.5, 1.7, 0, C.tile);
    // 兩側山崖
    for (let k = 0; k < 4; k++) b.blob(1.0 + hash(k, id, 11) * 0.9, sx * (3.6 + k * 0.9), 0.5 + hash(k, id, 12) * 0.8, (hash(k, id, 13) - 0.5) * 1.6, k % 2 ? '#7b705f' : '#8d826f', 1.5);
  }
  return { geo: b.geo(), flag: [0.9, 2.7, 0], w: 5 };
}
function portGeo(id) {
  const b = new Builder();
  b.box(3.6, 0.16, 1.6, 0, 0, -0.9, C.earth);
  // 棧橋與木樁
  b.box(0.7, 0.1, 2.6, -0.6, 0.12, 0.9, C.wood); b.box(2.2, 0.1, 0.6, 0.2, 0.12, 0.3, C.wood);
  for (let k = 0; k < 6; k++) b.box(0.1, 0.5, 0.1, -0.6 + (k % 2 ? 0.34 : -0.34), -0.2, -0.1 + (k >> 1) * 1.0, C.woodDk);
  // 倉房與望樓
  b.box(1.1, 0.4, 0.7, -1.0, 0.16, -1.0, C.plaster); b.roof(1.4, 0.36, 1.0, -1.0, 0.56, -1.0, C.tile);
  b.box(0.8, 0.36, 0.6, 0.3, 0.16, -1.1, C.plaster); b.roof(1.05, 0.3, 0.85, 0.3, 0.52, -1.1, C.tileLt);
  b.box(0.42, 1.2, 0.42, 1.3, 0.16, -0.9, C.wood); b.box(0.6, 0.24, 0.6, 1.3, 1.36, -0.9, C.red); b.roof(0.9, 0.34, 0.9, 1.3, 1.6, -0.9, C.tile);
  // 船
  for (const [x, z, ry] of [[0.9, 1.3, 0.3], [-1.7, 1.6, -0.5]]) {
    b.box(1.3, 0.2, 0.42, x, -0.02, z, C.woodDk, ry); b.box(0.5, 0.2, 0.34, x, 0.16, z, C.wood, ry);
    b.box(0.05, 1.0, 0.05, x, 0.16, z, C.woodDk); b.box(0.04, 0.62, 0.7, x, 0.5, z, C.sail, ry);
  }
  return { geo: b.geo(), flag: [1.3, 2.1, -0.9], w: 3.8 };
}
let SHARED = null;
function flagMesh(mat) {
  const g = new T.Group();
  // 幾何與旗桿材質全場共用，移除部隊時就沒有需要釋放的 GPU 資源
  if (!SHARED) {
    const cloth = new T.PlaneGeometry(0.95, 0.6, 6, 1); cloth.translate(0.5, 1.2, 0);
    SHARED = { pole: new T.BoxGeometry(0.06, 1.5, 0.06), poleMat: new T.MeshLambertMaterial({ color: '#2a1d12' }), cloth, base: new T.CylinderGeometry(1.0, 1.08, 0.1, 24), body: stdMat() };
  }
  const pole = new T.Mesh(SHARED.pole, SHARED.poleMat); pole.position.y = 0.75; g.add(pole);
  const f = new T.Mesh(SHARED.cloth, mat); g.add(f); g.userData.cloth = f;
  return g;
}
function facMat(fid) {
  const col = fid ? facColor(fid) : '#9a9080';
  if (!facMats.has(col)) facMats.set(col, new T.MeshLambertMaterial({ color: col, side: T.DoubleSide, emissive: col, emissiveIntensity: 0.18 }));
  return facMats.get(col);
}
// 部隊：騎馬主將領頭，步卒列陣在後；人數隨兵力增減（約每 1500 兵一人，2～12 人）。
// 罩袍另成一個網格，用勢力色染。
const squadN = troops => Math.max(2, Math.min(12, Math.round((troops || 0) / 1500)));
const ARMY_GEO = new Map();
function armyGeo(n) {
  if (ARMY_GEO.has(n)) return ARMY_GEO.get(n);
  if (UNITS) { const g = unitSquad(n); ARMY_GEO.set(n, g); return g; }
  const b = new Builder(), tb = new Builder();
  const man = (x, z, s, weapon) => {
    b.box(0.08 * s, 0.2 * s, 0.1 * s, x - 0.05 * s, 0, z, '#2c2a2c'); b.box(0.08 * s, 0.2 * s, 0.1 * s, x + 0.05 * s, 0, z, '#2c2a2c');
    tb.box(0.22 * s, 0.3 * s, 0.15 * s, x, 0.2 * s, z, '#ffffff');
    b.box(0.24 * s, 0.06 * s, 0.16 * s, x, 0.44 * s, z, '#3a3a40');
    b.box(0.13 * s, 0.13 * s, 0.13 * s, x, 0.5 * s, z, '#d8b48e'); b.roof(0.21 * s, 0.11 * s, 0.21 * s, x, 0.62 * s, z, '#2a2a2c');
    if (weapon === 0) { b.box(0.03, 1.0 * s, 0.03, x + 0.14 * s, 0.05, z, '#3a2a1a'); b.roof(0.07, 0.15, 0.07, x + 0.14 * s, 1.05 * s, z, '#c8c8cc'); }
    else if (weapon === 1) { b.box(0.05 * s, 0.4 * s, 0.05 * s, x - 0.15 * s, 0.22 * s, z, '#5a4026'); }
    else { b.box(0.04 * s, 0.26 * s, 0.24 * s, x + 0.14 * s, 0.14 * s, z, '#6a5236'); }
  };
  // 隊形：每列 3～4 人，往後排
  const cols = n > 6 ? 4 : 3;
  for (let i = 0; i < n; i++) {
    const r = Math.floor(i / cols), c = i % cols, w = Math.min(cols, n - r * cols);
    man((c - (w - 1) / 2) * 0.34, -0.25 - r * 0.32, 1, (r + c) % 3 === 0 ? 2 : r === 0 ? 1 : 0);
  }
  // 主將與戰馬
  b.box(0.24, 0.26, 0.66, 0, 0.3, 0.42, '#5a3d28'); b.box(0.16, 0.3, 0.18, 0, 0.5, 0.78, '#5a3d28'); b.box(0.14, 0.14, 0.26, 0, 0.74, 0.88, '#4a3020');
  for (const [x, z] of [[-0.08, 0.68], [0.08, 0.68], [-0.08, 0.16], [0.08, 0.16]]) b.box(0.07, 0.32, 0.07, x, 0, z, '#3e2a1c');
  tb.box(0.24, 0.36, 0.18, 0, 0.56, 0.38, '#ffffff'); b.box(0.14, 0.14, 0.14, 0, 0.92, 0.38, '#d8b48e'); b.roof(0.22, 0.16, 0.22, 0, 1.06, 0.38, '#b8963c');
  b.box(0.03, 0.9, 0.03, 0.17, 0.5, 0.42, '#3a2a1a'); b.roof(0.06, 0.2, 0.06, 0.17, 1.4, 0.42, '#d8d8dc');
  const out = { body: b.geo(), tab: tb.geo(), depth: 0.4 + Math.ceil(n / cols) * 0.32 };
  ARMY_GEO.set(n, out);
  return out;
}
// 寫實小隊：主將騎馬在前，後面依列排刀盾、長矛、弓手；每人略微錯位、轉向，不會像閱兵
function unitSquad(n) {
  const cols = n > 6 ? 4 : 3, rows = Math.ceil(n / cols), body = [], tab = [], M = new T.Matrix4(), Q = new T.Quaternion(), S1 = new T.Vector3(1, 1, 1), P = new T.Vector3();
  const put = (name, x, z, yaw, k) => {
    const u = UNITS[name]; Q.setFromAxisAngle(v3.set(0, 1, 0), yaw); P.set(x, 0, z); M.compose(P, Q, S1.setScalar(k));
    body.push(u.body.clone().applyMatrix4(M)); tab.push(u.tab.clone().applyMatrix4(M));
  };
  put('unit_general', 0, 0.55, 0, 0.82);
  for (let i = 0; i < n; i++) {
    const r = Math.floor(i / cols), c = i % cols, w = Math.min(cols, n - r * cols);
    const kind = r === 0 ? 'unit_dao' : r === rows - 1 && rows >= 3 ? 'unit_nu' : 'unit_ji';
    const jx = (hash(i, n, 61) - 0.5) * 0.06, jz = (hash(i, n, 62) - 0.5) * 0.06;
    put(kind, (c - (w - 1) / 2) * 0.32 + jx, -0.35 - r * 0.34 + jz, (hash(i, n, 63) - 0.5) * 0.25, 0.9);
  }
  return { body: mergeGeometries(body), tab: mergeGeometries(tab), depth: 0.6 + rows * 0.34 };
}
const tabMats = new Map();
function tabMat(fid) {
  const col = fid ? facColor(fid) : '#9a9080';
  if (!tabMats.has(col)) tabMats.set(col, new T.MeshLambertMaterial({ color: col, vertexColors: true }));
  return tabMats.get(col);
}
const stdMat = () => new T.MeshLambertMaterial({ vertexColors: true });

// ---------- 建場景 ----------
export function init(canvas) {
  if (renderer) return true;
  try {
    renderer = new T.WebGLRenderer({ canvas, antialias: true, alpha: false, powerPreference: 'high-performance' });
  } catch (e) { renderer = null; return false; }
  renderer.outputColorSpace = T.SRGBColorSpace;
  renderer.toneMapping = T.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.15;
  renderer.shadowMap.enabled = Q.shadow; renderer.shadowMap.type = T.PCFShadowMap; renderer.shadowMap.autoUpdate = false;
  scene = new T.Scene(); scene.background = new T.Color('#0e161c'); scene.fog = new T.Fog('#0e161c', 100, 1000);
  cam = new T.PerspectiveCamera(FOV, 1, 1, 4000);
  hemi = new T.HemisphereLight('#dfe9f2', '#6b5a44', 1.25); scene.add(hemi);
  sun = new T.DirectionalLight('#fff1d6', 2.3); sun.castShadow = Q.shadow;
  sun.shadow.mapSize.set(1024, 1024); sun.shadow.bias = -0.0006; sun.shadow.normalBias = 0.35;
  scene.add(sun); scene.add(sun.target);
  ASSETS.then(build);
  return true;
}
let built = false;
function build() {
  buildHeights();
  // 地形
  const pos = new Float32Array(GW * GH * 3), uv = new Float32Array(GW * GH * 2), idx = new Uint32Array((GW - 1) * (GH - 1) * 6);
  for (let j = 0, k = 0; j < GH; j++) for (let i = 0; i < GW; i++, k++) {
    pos[k * 3] = i * STEP; pos[k * 3 + 1] = HGT[k]; pos[k * 3 + 2] = j * STEP;
    uv[k * 2] = i / (GW - 1); uv[k * 2 + 1] = 1 - j / (GH - 1);
  }
  for (let j = 0, q = 0; j < GH - 1; j++) for (let i = 0; i < GW - 1; i++) {
    const a = j * GW + i, b = a + 1, c = a + GW, d = c + 1;
    idx[q++] = a; idx[q++] = c; idx[q++] = b; idx[q++] = b; idx[q++] = c; idx[q++] = d;
  }
  const tg = new T.BufferGeometry();
  tg.setAttribute('position', new T.BufferAttribute(pos, 3)); tg.setAttribute('uv', new T.BufferAttribute(uv, 2)); tg.setIndex(new T.BufferAttribute(idx, 1));
  tg.computeVertexNormals();
  texCv = document.createElement('canvas'); texCv.width = PAINT ? PAINT.width : 1920; texCv.height = PAINT ? PAINT.height : 1200;
  if (texCv.width > LOADQ.tex) { texCv.height = Math.round(texCv.height * LOADQ.tex / texCv.width); texCv.width = LOADQ.tex; }
  texCv.getContext('2d').fillStyle = '#d6cbb0'; texCv.getContext('2d').fillRect(0, 0, texCv.width, texCv.height);
  tex = new T.CanvasTexture(texCv); tex.colorSpace = T.SRGBColorSpace; tex.anisotropy = renderer.capabilities.getMaxAnisotropy();
  // 細紋：平鋪的雜訊凹凸，拉近時地表才不會糊成一片
  const nc = document.createElement('canvas'); nc.width = nc.height = 256;
  const nx = nc.getContext('2d'), nd = nx.createImageData(256, 256);
  for (let y = 0; y < 256; y++) for (let x = 0; x < 256; x++) {
    const w = (f, sd) => { const fx = x / 256 * f, fy = y / 256 * f, i = Math.floor(fx), j = Math.floor(fy), u = fx - i, v = fy - j, su = u * u * (3 - 2 * u), sv = v * v * (3 - 2 * v);
      const g = (a, b) => hash(((a % f) + f) % f, ((b % f) + f) % f, sd); return (g(i, j) * (1 - su) + g(i + 1, j) * su) * (1 - sv) + (g(i, j + 1) * (1 - su) + g(i + 1, j + 1) * su) * sv; };
    const vv = (w(8, 3) * 0.45 + w(24, 5) * 0.3 + w(64, 9) * 0.25) * 255;
    nd.data.set([vv, vv, vv, 255], (y * 256 + x) * 4);
  }
  nx.putImageData(nd, 0, 0);
  const bump = new T.CanvasTexture(nc); bump.wrapS = bump.wrapT = T.RepeatWrapping; bump.repeat.set(96, 60); bump.anisotropy = 4;
  const tm = new T.MeshLambertMaterial({ map: tex, bumpMap: bump, bumpScale: 0.8 });
  tm.onBeforeCompile = sh => {
    sh.uniforms.uHex = HEXU; sh.uniforms.uGrade = GRADEU;
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vW;')
      .replace('#include <project_vertex>', '#include <project_vertex>\nvW = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
varying vec3 vW; uniform float uHex; uniform float uGrade;
// 與 region.js 相同的六角格（尖頂、奇數列右移，半徑 2）
float hexEdge(vec2 p) {
  const float R = 2.0, HW = 3.4641016, HH = 3.0;
  float r0 = floor(p.y / HH + 0.5), d1 = 1e9, d2 = 1e9;
  for (int dr = -1; dr <= 1; dr++) {
    float r = r0 + float(dr), off = mod(r, 2.0) > 0.5 ? HW * 0.5 : 0.0, q0 = floor((p.x - off) / HW + 0.5);
    for (int dq = -1; dq <= 1; dq++) {
      vec2 c = vec2((q0 + float(dq)) * HW + off, r * HH);
      float d = dot(p - c, p - c);
      if (d < d1) { d2 = d1; d1 = d; } else if (d < d2) d2 = d;
    }
  }
  return (d2 - d1) / (2.0 * HW);
}`).replace('#include <dithering_fragment>', `#include <dithering_fragment>
// 墨線：地形輪廓（視線掠過山稜處）加深
float rim = 1.0 - clamp(dot(normalize(normal), normalize(vViewPosition)), 0.0, 1.0);
gl_FragColor.rgb = mix(gl_FragColor.rgb, vec3(0.16, 0.14, 0.12), smoothstep(0.8, 0.96, rim) * 0.75);
if (uHex > 0.01 && vW.y > -0.05) {
  float e = hexEdge(vW.xz);
  gl_FragColor.rgb = mix(gl_FragColor.rgb, vec3(0.22, 0.18, 0.13), (1.0 - smoothstep(0.03, 0.09, e)) * 0.32 * uHex);
}
// 冷色調：降飽和、壓暗、帶一點鋼藍
if (uGrade > 0.0) {
  vec3 c0 = gl_FragColor.rgb; float lum = dot(c0, vec3(0.299, 0.587, 0.114));
  vec3 g = mix(vec3(lum), c0, 0.62) * vec3(0.74, 0.8, 0.9);
  gl_FragColor.rgb = mix(c0, g, uGrade);
}`);
  };
  terrain = new T.Mesh(tg, tm);
  terrain.receiveShadow = true; terrain.castShadow = false; scene.add(terrain);
  // 沙盤側壁與桌面
  const sk = new Builder();
  const side = (x0, z0, x1, z1, n) => {
    for (let s = 0; s < n; s++) {
      const ax = x0 + (x1 - x0) * s / n, az = z0 + (z1 - z0) * s / n, bx = x0 + (x1 - x0) * (s + 1) / n, bz = z0 + (z1 - z0) * (s + 1) / n;
      const ha = Math.max(heightAt(ax, az), SEA_Y), hb = Math.max(heightAt(bx, bz), SEA_Y), y0 = FLOOR_Y - 1.2;
      sk.p.push(ax, ha, az, ax, y0, az, bx, hb, bz, bx, hb, bz, ax, y0, az, bx, y0, bz);
      const nx = z1 - z0, nz = -(x1 - x0), l = Math.hypot(nx, nz) || 1;
      for (let q = 0; q < 6; q++) { sk.n.push(nx / l, 0, nz / l); sk.c.push(0.13, 0.16, 0.2); }
    }
  };
  side(0, MAP_H, MAP_W, MAP_H, 240); side(MAP_W, MAP_H, MAP_W, 0, 150); side(MAP_W, 0, 0, 0, 240); side(0, 0, 0, MAP_H, 150);
  scene.add(new T.Mesh(sk.geo(), new T.MeshLambertMaterial({ vertexColors: true, side: T.DoubleSide })));
  const table = new T.Mesh(new T.PlaneGeometry(6000, 6000), new T.MeshLambertMaterial({ color: '#141b24' }));
  table.rotation.x = -Math.PI / 2; table.position.set(MAP_W / 2, FLOOR_Y - 1.2, MAP_H / 2); table.receiveShadow = true; scene.add(table);
  // 水面
  const wg = new T.PlaneGeometry(MAP_W, MAP_H); wg.rotateX(-Math.PI / 2);
  water = new T.Mesh(wg, new T.MeshStandardMaterial({ color: '#8eaaa8', transparent: true, opacity: 0.82, roughness: 0.45, metalness: 0.05 }));
  water.position.set(MAP_W / 2, SEA_Y, MAP_H / 2); water.receiveShadow = true; scene.add(water);
  buildRoads();
  // 據點
  for (const c of CITIES) {
    const m = c.kind === 'pass' ? passGeo(c.id) : c.kind === 'port' ? portGeo(c.id) : townGeo(c.size, c.id);
    const g = new T.Group(), mesh = new T.Mesh(m.geo, stdMat());
    mesh.castShadow = mesh.receiveShadow = true; g.add(mesh);
    const yaw = nodeYaw(c);
    const fl = flagMesh(facMat(null)); fl.position.set(...m.flag); fl.scale.setScalar(c.kind === 'city' ? 1.1 : 0.9); g.add(fl);
    g.position.set(c.x, Math.max(heightAt(c.x, c.y), c.kind === 'port' ? 0.1 : 0.2), c.y);
    g.userData = { flag: fl, w: m.w, kind: c.kind, proc: mesh, yaw };
    scene.add(g); nodes.set(c.id, g);
  }
  const ring = (col, op) => {
    const g = new T.RingGeometry(0.9, 1, 64); g.rotateX(-Math.PI / 2);
    const m = new T.Mesh(g, new T.MeshBasicMaterial({ color: col, transparent: true, opacity: op, depthTest: false, side: T.DoubleSide }));
    m.renderOrder = 10; m.visible = false; scene.add(m); return m;
  };
  ringCity = ring('#ffde8c', 0.95); ringArmy = ring('#ffde8c', 0.95); ringHover = ring('#fff2c0', 0.6);
  buildClouds();
  placeVillages();
  scheduleTrees();
  MODELS_READY.then(ok => { if (ok) attachModels(); });
  built = true; dirty = true;
  for (const cb of builtCbs) cb();
}
// 地形建好後通知（例如介面重新投影城名標籤）
const builtCbs = [];
export function whenBuilt(cb) { if (built) cb(); else builtCbs.push(cb); }

// 雲帶：山腰飄著幾片紙白的雲
let clouds = null;
function buildClouds() {
  const cv = document.createElement('canvas'); cv.width = 256; cv.height = 128;
  const c = cv.getContext('2d');
  for (let i = 0; i < 26; i++) {
    const x = 40 + hash(i, 1, 201) * 176, y = 40 + hash(i, 2, 201) * 48, r = 18 + hash(i, 3, 201) * 30;
    const g = c.createRadialGradient(x, y, 0, x, y, r); g.addColorStop(0, 'rgba(255,255,255,.55)'); g.addColorStop(1, 'rgba(255,255,255,0)');
    c.fillStyle = g; c.beginPath(); c.arc(x, y, r, 0, 7); c.fill();
  }
  const t = new T.CanvasTexture(cv); t.colorSpace = T.SRGBColorSpace;
  const mat = new T.MeshBasicMaterial({ map: t, color: '#fbf6ea', transparent: true, opacity: 0.8, depthWrite: false, side: T.DoubleSide });
  const geo = new T.PlaneGeometry(1, 1); geo.rotateX(-Math.PI / 2);
  clouds = new T.Group();
  for (let y = 6; y < MAP_H; y += 13) for (let x = 6; x < MAP_W; x += 17) {
    const jx = x + (hash(x, y, 203) - 0.5) * 12, jy = y + (hash(x, y, 204) - 0.5) * 8, h = heightAt(jx, jy);
    if (h < 3.2 || hash(x, y, 205) > 0.55) continue;
    const m = new T.Mesh(geo, mat); m.position.set(jx, h * 0.72 + 0.8, jy);
    const sc = 16 + hash(x, y, 206) * 14; m.scale.set(sc, 1, sc * 0.45); m.rotation.y = (hash(x, y, 207) - 0.5) * 0.6; m.renderOrder = 5;
    clouds.add(m);
  }
  scene.add(clouds);
}

function buildRoads() {
  const b = { p: [], c: [], i: [] };
  const strip = (pts, hw, col, lift, dash) => {
    for (let k = 0; k < pts.length - 1; k++) {
      if (dash && k % 5 > 2) continue;
      const [ax, az] = pts[k], [bx, bz] = pts[k + 1];
      let nx = -(bz - az), nz = bx - ax; const l = Math.hypot(nx, nz) || 1; nx = nx / l * hw; nz = nz / l * hw;
      const top = (x, z) => Math.max(groundAt(x, z), groundAt(x - nx, z - nz), groundAt(x + nx, z + nz));
      const ya = top(ax, az) + lift, yb = top(bx, bz) + lift, o = b.p.length / 3;
      b.p.push(ax - nx, ya, az - nz, ax + nx, ya, az + nz, bx - nx, yb, bz - nz, bx + nx, yb, bz + nz);
      for (let q = 0; q < 4; q++) b.c.push(...col);
      b.i.push(o, o + 1, o + 2, o + 2, o + 1, o + 3);
    }
  };
  for (const [a, bb, type] of EDGES) {
    const A = CITIES[a - 1], B = CITIES[bb - 1];
    const mx = (A.x + B.x) / 2 + (hash(a, bb, 1) - 0.5) * 4, my = (A.y + B.y) / 2 + (hash(a, bb, 2) - 0.5) * 4;
    const n = Math.max(12, Math.ceil(Math.hypot(B.x - A.x, B.y - A.y) / 0.4)), pts = [];
    for (let k = 0; k <= n; k++) {
      const t = k / n;
      pts.push(type === 'water' ? [A.x + (B.x - A.x) * t, A.y + (B.y - A.y) * t] : [(1 - t) * (1 - t) * A.x + 2 * t * (1 - t) * mx + t * t * B.x, (1 - t) * (1 - t) * A.y + 2 * t * (1 - t) * my + t * t * B.y]);
    }
    if (type === 'water') strip(pts, 0.16, [0.82, 0.93, 0.97], 0.05, true);
    else { strip(pts, 0.3, [0.3, 0.22, 0.14], 0.1); strip(pts, 0.18, [0.7, 0.57, 0.36], 0.14); }
  }
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.Float32BufferAttribute(b.p, 3)); g.setAttribute('color', new T.Float32BufferAttribute(b.c, 3)); g.setIndex(b.i);
  const m = new T.Mesh(g, new T.MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.9, side: T.DoubleSide, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 }));
  scene.add(m);
}

// 樹林：分批取樣地貌，完成後一次建成實例化網格
function scheduleTrees() {
  const list = [[], []];      // 針葉、闊葉
  const P = { forest: 0.95, jungle: 0.8, hill: 0.12, mountain: 0.16, plain: 0.035, paddy: 0.028, steppe: 0.008, marsh: 0.05, loess: 0.025 };
  const dens = LOADQ.trees;
  let row = 0;
  const idle = f => setTimeout(() => { const t0 = performance.now(); f({ timeRemaining: () => 14 - (performance.now() - t0) }); }, 0);
  const work = dl => {
    for (let done = 0; row < MAP_H && (done < 10 || dl.timeRemaining() > 2); done++) {
      const y0 = row + 0.5;
      for (let x0 = 0.5; x0 < MAP_W; x0 += 1) {
        const x = x0 + (hash(x0, y0, 71) - 0.5) * 0.9, y = y0 + (hash(x0, y0, 72) - 0.5) * 0.9;
        const r = hash(x0, y0, 73), b = biomeAt(x, y), p = (P[b] || 0) * dens;
        if (r > p) continue;
        const h = heightAt(x, y); if (h < 0.15 || h > 6.2) continue;
        if (RIV[Math.round(y / STEP) * GW + Math.round(x / STEP)] > 0.25) continue;
        let near = false;
        for (const c of CITIES) { const r = c.size === '大' ? 1.25 : c.size === '中' ? 1.05 : 0.9; if (Math.abs(c.x - x) < 3.6 * r && Math.abs(c.y - y) < 3.2 * r) { near = true; break; } }
        for (const v of VILLAGES) if (Math.abs(v.x - x) < 2.4 && Math.abs(v.y - y) < 2) { near = true; break; }
        if (near) continue;
        const conifer = b === 'mountain' || (b !== 'jungle' && y < 120 + hash(x0, y0, 74) * 40);
        list[conifer ? 0 : 1].push([x, h, y, 0.75 + hash(x0, y0, 75) * 0.7, b === 'jungle' ? 0 : b === 'forest' ? 1 : 2, hash(x0, y0, 76)]);
      }
      row++;
    }
    if (row < MAP_H) { treeJob = idle(work); return; }
    const cone = new T.ConeGeometry(0.5, 1.5, 6, 1, true); cone.translate(0, 0.75, 0);
    const blob = new T.IcosahedronGeometry(0.62, 0); blob.scale(1, 0.85, 1); blob.translate(0, 0.6, 0);
    const TINT = [['#3e5f4c', '#4f7058'], ['#4f7356', '#6a8a62'], ['#6f8a5e', '#8a9c6a']];
    const M = new T.Matrix4(), Q = new T.Quaternion(), S = new T.Vector3(), Pv = new T.Vector3(), col = new T.Color(), c2 = new T.Color();
    // 分區建網格：鏡頭外的區塊整塊略過不畫
    const TILE = 48, mat = new T.MeshLambertMaterial({ flatShading: true });
    [cone, blob].forEach((g, t) => {
      const tiles = new Map();
      for (const e of list[t]) { const k = Math.floor(e[0] / TILE) + ',' + Math.floor(e[2] / TILE); if (!tiles.has(k)) tiles.set(k, []); tiles.get(k).push(e); }
      for (const L of tiles.values()) {
      const im = new T.InstancedMesh(g, mat, L.length);
      L.forEach(([x, h, y, s, kind, r], i) => {
        Q.setFromAxisAngle(v3.set(0, 1, 0), r * 6.28); S.set(s, s * (t ? 1 : 0.9 + r * 0.5), s); Pv.set(x, h - 0.05, y);
        M.compose(Pv, Q, S); im.setMatrixAt(i, M);
        col.set(TINT[kind][0]).lerp(c2.set(TINT[kind][1]), r); if (!t) col.multiplyScalar(0.82);
        im.setColorAt(i, col);
      });
      im.castShadow = false; im.receiveShadow = false; im.userData.base = im.instanceColor.array.slice();
      im.userData.conifer = !t; im.computeBoundingSphere();
      scene.add(im); trees.push(im);
      }
    });
    dirty = true;
    treeSeason = -1;
  };
  treeJob = idle(work);
}
let treeSeason = -1;
const SEASON_TREE = [[1.05, 1.1, 0.95], [1, 1, 1], [1.5, 0.95, 0.55], [1.25, 1.3, 1.4]];
function seasonTrees(season) {
  if (season === treeSeason || !trees.length) return;
  treeSeason = season;
  const k = SEASON_TREE[season] || [1, 1, 1];
  trees.forEach(im => {
    const a = im.instanceColor.array, b = im.userData.base, w = im.userData.conifer ? 0.3 : 1;      // 針葉林四季變化小
    for (let i = 0; i < a.length; i += 3) for (let q = 0; q < 3; q++) a[i + q] = b[i + q] * (1 + (k[q] - 1) * w);
    im.instanceColor.needsUpdate = true;
  });
}

// 地表貼圖：底圖＋勢力淡染＋州界，雪線另外補上
function syncTexture(s) {
  const key = `${s.season}|${s.cities.map(c => c.owner || '-').join(',')}`;
  if (key === texKey) return;
  texKey = key;
  const c = texCv.getContext('2d'), W = texCv.width, H = texCv.height;
  c.setTransform(1, 0, 0, 1, 0, 0);
  // 每次都從不透明底色重畫，季節與勢力的疊色才不會累積
  c.globalAlpha = 1; c.globalCompositeOperation = 'source-over';
  c.fillStyle = '#d6cbb0'; c.fillRect(0, 0, W, H);
  if (PAINT) c.drawImage(PAINT, 0, 0, W, H);
  c.fillStyle = SEASON_WASH[s.season] || 'transparent'; c.fillRect(0, 0, W, H);
  // 勢力淡染：以「色彩」混合只染色不蓋掉山水筆觸
  c.globalAlpha = 0.5; c.globalCompositeOperation = 'multiply'; c.drawImage(worldTint(s), 0, 0, W, H);
  c.globalAlpha = 1; c.globalCompositeOperation = 'source-over';
  const k = W / MAP_W, snow = s.season === 3 ? 4.6 : 7.4;
  for (let j = 0; j < GH; j++) for (let i = 0; i < GW; i++) {
    const h = HGT[j * GW + i]; if (h < snow) continue;
    c.fillStyle = `rgba(244,246,250,${Math.min(0.85, (h - snow) / 3.5)})`;
    c.fillRect((i - 0.5) * STEP * k, (j - 0.5) * STEP * k, STEP * k + 0.5, STEP * k + 0.5);
  }
  tex.needsUpdate = true; dirty = true;
}

// ---------- 視角與投影 ----------
let lastDpr = 1;
// 切換畫質：回傳是否有部分設定要重新開啟遊戲才生效
export function setQuality(name) {
  if (!QUALITY[name]) return false;
  qName = name; Q = QUALITY[name]; store.setItem('pxqx.q', name);
  if (renderer) {
    renderer.setPixelRatio(Math.min(lastDpr, Q.dpr)); renderer.setSize(CW, CH, false);
    if (renderer.shadowMap.enabled !== Q.shadow) {
      renderer.shadowMap.enabled = Q.shadow; sun.castShadow = Q.shadow;
      scene.traverse(o => { if (o.material) (Array.isArray(o.material) ? o.material : [o.material]).forEach(m => { m.needsUpdate = true; }); });
      shadowKey = '';
    }
    dirty = true;
  }
  return Q.step !== LOADQ.step || Q.trees !== LOADQ.trees || Q.tex !== LOADQ.tex;
}
export function resize(cw, ch, dpr) {
  if (!renderer) return;
  lastDpr = dpr; renderer.setPixelRatio(Math.min(dpr, Q.dpr)); renderer.setSize(cw, ch, false); dirty = true;
}
export function setView(V, cw, ch, bl) {
  if (!renderer) return;
  CW = cw; CH = ch; vz = V.z;
  const cx = V.x + cw / 2 / V.z, cy = V.y + ch / 2 / V.z;
  pitch = (60 - 16 * bl) * RAD;
  HEXU.value = Math.max(0, Math.min(1, (bl - 0.4) / 0.5));
  dist = (ch / 2) / (Math.tan(FOV / 2 * RAD) * V.z);
  cam.aspect = cw / ch; cam.near = Math.max(0.5, dist * 0.05); cam.far = dist * 8 + 400;
  cam.position.set(cx, dist * Math.sin(pitch), cy + dist * Math.cos(pitch));
  cam.lookAt(cx, 0, cy);
  cam.updateProjectionMatrix(); cam.updateMatrixWorld(true);
  scene.fog.near = dist * 1.3; scene.fog.far = dist * 4.5 + 200;
  // 光從西北來；陰影範圍跟著鏡頭
  const r = Math.min(420, dist * 1.25 + 20);
  sun.target.position.set(cx, 0, cy - r * 0.15); sun.position.set(cx - r * 0.9, r * 1.15, cy - r * 0.75);
  const sc = sun.shadow.camera; sc.left = -r; sc.right = r; sc.top = r; sc.bottom = -r; sc.near = 1; sc.far = r * 4; sc.updateProjectionMatrix();
}
export function project(x, y, up = 0) {
  v3.set(x, groundAt(x, y) + up, y).project(cam);
  return [(v3.x + 1) / 2 * CW, (1 - v3.y) / 2 * CH];
}
export function unproject(sx, sy) {
  v3.set(sx / CW * 2 - 1, 1 - sy / CH * 2, 0.5).unproject(cam);
  const o = cam.position, dx = v3.x - o.x, dy = v3.y - o.y, dz = v3.z - o.z;
  let h = 0, x = 0, z = 0;
  for (let i = 0; i < 6; i++) {
    const t = dy < -1e-6 ? (h - o.y) / dy : 1e5;
    x = o.x + dx * t; z = o.z + dz * t;
    h = groundAt(x, z);
  }
  return [x, z];
}
// 不含地形起伏的落點（平移、縮放用，才不會因山勢抖動）
export function unprojectFlat(sx, sy) {
  v3.set(sx / CW * 2 - 1, 1 - sy / CH * 2, 0.5).unproject(cam);
  const o = cam.position, dy = v3.y - o.y, t = dy < -1e-6 ? -o.y / dy : 1e5;
  return [o.x + (v3.x - o.x) * t, o.z + (v3.z - o.z) * t];
}
// 據點、部隊模型在目前縮放下的放大倍率（遠看時放大，保持可辨識）
export const nodeScale = (w = 4.5) => Math.max(1.35, 22 / (w * vz));
export const armyScale = () => Math.max(1.9, 30 / (2 * vz));

// ---------- 每幀 ----------
let dirty = true, lastKey = '', shadowKey = '';
// 只有畫面內容變了才重畫；部隊行進中則持續重畫
export function render(s, opts = {}) {
  if (!renderer || !built) return false;
  const now = opts.t || 0;
  const av = opts.armies || [];
  const anim = av.some(a => a.moving);
  const key = [cam.position.x.toFixed(2), cam.position.y.toFixed(2), cam.position.z.toFixed(2), CW, CH, opts.selected, opts.hover, opts.night ? 1 : 0, s.season, texKey,
    av.map(a => `${a.id}:${a.x.toFixed(2)},${a.y.toFixed(2)},${a.sel ? 1 : 0}${a.hover ? 1 : 0}${a.fid}${squadN(a.troops)}`).join(';'), s.cities.map(c => c.owner || '-').join('')].join('|');
  syncTexture(s);
  if (!dirty && !anim && key === lastKey) return false;
  dirty = false; lastKey = key;
  // 樹在遠景時太小，乾脆不畫
  const showTrees = vz * pitchSin() > 2.4;
  for (const im of trees) im.visible = showTrees;
  // 建築細節分級：拉近才換高細節模型
  const hiOn = vz >= Q.hiZoom;
  if (hiOn) requestHi();
  for (const im of villageMeshes.lo) im.visible = showTrees && !(hiOn && villageMeshes.hi.length);
  for (const im of villageMeshes.hi) im.visible = showTrees && hiOn;
  for (const g of nodes.values()) {
    const u = g.userData; if (!u.lo) continue;
    const h = hiOn && !!u.hi; u.lo.visible = !h; if (u.hi) u.hi.visible = h;
  }
  seasonTrees(s.season);
  const night = !!opts.night;
  // 白天也用偏冷、稍暗的光，配合深色介面；遠景融進深藍灰
  hemi.intensity = night ? 0.5 : 1.3; hemi.color.set(night ? '#6f86b8' : '#d8e2ee');
  sun.intensity = night ? 0.5 : 1.25; sun.color.set(night ? '#9db4e6' : '#eef2f8');
  scene.background.set(night ? '#0d1118' : '#16202b'); scene.fog.color.copy(scene.background);
  GRADEU.value = night ? 0 : 1;
  for (const c of s.cities) {
    const g = nodes.get(c.id); if (!g) continue;
    const k = nodeScale(g.userData.w) * (g.userData.kind === 'city' ? (g.userData.glb ? 0.8 : 1) : (g.userData.glb ? 0.9 : 0.7));
    g.scale.setScalar(k);
    const fl = g.userData.flag; fl.userData.cloth.material = facMat(c.owner);
    fl.rotation.y = Math.sin(now / 420 + c.id) * 0.22 - 0.2;
  }
  const place = (ring, x, y, r, pulse) => {
    ring.visible = true; ring.position.set(x, groundAt(x, y) + 0.25, y);
    ring.scale.setScalar(r * (1 + (pulse ? Math.sin(now / 260) * 0.05 : 0)));
  };
  ringCity.visible = ringArmy.visible = ringHover.visible = false;
  const sc = opts.selected && s.cities.find(c => c.id === opts.selected);
  if (sc) place(ringCity, sc.x, sc.y, nodes.get(sc.id).userData.w * 0.78 * nodeScale(nodes.get(sc.id).userData.w), true);
  const hc = opts.hover && opts.hover !== opts.selected && s.cities.find(c => c.id === opts.hover);
  if (hc) place(ringHover, hc.x, hc.y, nodes.get(hc.id).userData.w * 0.72 * nodeScale(nodes.get(hc.id).userData.w));
  // 部隊
  const alive = new Set(), ak = armyScale();
  for (const a of opts.armies || []) {
    alive.add(a.id);
    let g = armies.get(a.id);
    if (!g) {
      g = new T.Group();
      const fl = flagMesh(facMat(a.fid));
      const ag = armyGeo(squadN(a.troops));
      UNITS_READY.then(() => { dirty = true; });
      const body = new T.Mesh(ag.body, SHARED.body); body.castShadow = true; g.add(body);
      const tab = new T.Mesh(ag.tab, tabMat(a.fid)); tab.castShadow = true; g.add(tab);
      const base = new T.Mesh(SHARED.base, facMat(a.fid)); base.position.y = 0.02; base.scale.set(0.85, 1, 0.85); base.receiveShadow = true; g.add(base); fl.position.set(-0.32, 0, 0.15); fl.scale.set(0.6, 1.0, 0.6); g.add(fl);
      g.userData = { base, fl, face: 0, body, tab, n: squadN(a.troops) };
      scene.add(g); armies.set(a.id, g);
    }
    const u = g.userData, m = facMat(a.fid);
    u.base.material = m; u.fl.userData.cloth.material = m; u.tab.material = tabMat(a.fid);
    const n = squadN(a.troops);
    const ag = armyGeo(n);
    if (u.body.geometry !== ag.body) { u.body.geometry = ag.body; u.tab.geometry = ag.tab; u.n = n; }
    g.position.set(a.x, groundAt(a.x, a.y) + 0.05 + (a.moving ? Math.abs(Math.sin(now / 150 + a.id)) * 0.06 * ak : 0), a.y);
    g.scale.setScalar(ak);
    if (a.path && a.path.length >= 2) { const [nx, ny] = a.path[1]; if (Math.hypot(nx - a.x, ny - a.y) > 0.3) u.face = Math.atan2(nx - a.x, ny - a.y); }
    g.rotation.y += (((u.face - g.rotation.y + Math.PI * 3) % (Math.PI * 2)) - Math.PI) * 0.2;
    u.fl.rotation.y = -g.rotation.y + Math.sin(now / 300 + a.id) * 0.25 - 0.2;
    if (a.sel) place(ringArmy, a.x, a.y, 1.5 * ak, true);
    else if (a.hover) place(ringHover, a.x, a.y, 1.4 * ak);
  }
  for (const [id, g] of armies) if (!alive.has(id)) { scene.remove(g); armies.delete(id); }
  // 陰影只在鏡頭或部隊位置改變時重算
  const sk = key.split('|').slice(0, 5).join('|') + av.length + (anim ? now : '');
  if (sk !== shadowKey) { shadowKey = sk; renderer.shadowMap.needsUpdate = true; }
  renderer.render(scene, cam);
  return true;
}
export const stats = () => ({ job: treeJob, trees: trees.map(t => t.count), tri: renderer ? renderer.info.render.triangles : 0, calls: renderer ? renderer.info.render.calls : 0 });
