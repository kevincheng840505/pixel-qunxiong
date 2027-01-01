// 即時會戰畫面：手繪立繪士卒站在 three.js 地形上，遠景是手繪背景，加上塵土箭雨火光與旗海。
// 規則在 rtbattle.js；這裡只負責畫面、鏡頭與操作。第一次開戰時才載入（three.js 約 670 KB）。
// 立繪都畫成朝右、略為俯視；鏡頭固定從側面看，往左走的兵左右翻面。
// 3D 兵是無雙風（js/rt3d.js 的 toon）：衣甲換成陣營色、分階明暗加輪廓光、主將放大並掛盔纓披風、陣亡者倒地後淡出。
import * as THREE from './vendor/three.module.min.js';
import { mergeGeometries } from './vendor/BufferGeometryUtils.js';
import { RT_ART } from './rtart.js';
import * as RT from './rtbattle.js';
import * as AU from './audio.js';
import { loadUnit, Crowd, clipSec, heroGear } from './rt3d.js';

const $ = id => document.getElementById(id);
const T_KIND = { P: '平原', H: '丘陵', F: '林地', M: '山地', G: '山道', S: '沼澤', R: '渡口' };
const TYPE_NAME = { spear: '步兵', cav: '騎兵', bow: '弓弩', siege: '衝車' };
const COARSE = typeof matchMedia !== 'undefined' && matchMedia('(pointer: coarse)').matches;
const BUDGET = COARSE ? 420 : 900;       // 全場士卒立繪上限
const YAW_RANGE = 0.35;                   // 鏡頭左右可轉的幅度（立繪只有側面，不能轉太多）
const SPEEDS = [1, 2, 3];
const hash = (a, b = 0, c = 0) => { let h = (a * 374761393 + b * 668265263 + c * 2147483647) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };

// ---------- 立繪 ----------
// 所有兵的立繪拼進一張圖集；背景與地面各自一張
const FRAMES = Object.keys(RT_ART).filter(k => RT_ART[k].h);
// 戰場地形 → 遠景與地面
const SCENE = { 攻城: ['siege', 'dirt'], 水戰: ['water', 'grass'], 平原: ['plain', 'dirt'], 丘陵: ['hill', 'grass'], 林地: ['hill', 'grass'], 山地: ['pass', 'dirt'], 山道: ['pass', 'dirt'], 沼澤: ['river', 'grass'], 渡口: ['river', 'grass'] };
let ART = null;
const loadImg = src => new Promise((ok, no) => { const im = new Image(); im.onload = () => ok(im); im.onerror = () => no(new Error('載入失敗 ' + src)); im.src = src; });
function loadArt() {
  if (ART) return ART;
  ART = Promise.all(FRAMES.map(n => loadImg(`img/rt/${n}.webp`))).then(ims => {
    // 動畫是一條橫排（n 格一樣寬）：拆成一格格，和靜態圖一起由高到矮排進圖集
    const cells = [];
    ims.forEach((im, i) => { const n = RT_ART[FRAMES[i]].n || 1, fw = im.width / n; for (let j = 0; j < n; j++) cells.push({ im, i, j, sx: j * fw, w: Math.ceil(fw), h: im.height }); });
    cells.sort((a, b) => b.h - a.h);
    const W = 2048, pad = 4;
    let x = pad, y = pad, rowH = 0;
    for (const c2 of cells) { if (x + c2.w + pad > W) { x = pad; y += rowH + pad; rowH = 0; } c2.x = x; c2.y = y; x += c2.w + pad; rowH = Math.max(rowH, c2.h); }
    let H = 256; while (H < y + rowH + pad) H *= 2;
    const c = document.createElement('canvas'); c.width = W; c.height = H;
    const g = c.getContext('2d');
    const uv = {};
    for (const c2 of cells) {
      const name = FRAMES[c2.i], fw = c2.im.width / (RT_ART[name].n || 1);
      g.drawImage(c2.im, c2.sx, 0, fw, c2.h, c2.x, c2.y, fw, c2.h);
      (uv[name] = uv[name] || [])[c2.j] = [c2.x / W, 1 - (c2.y + c2.h) / H, fw / W, c2.h / H];
    }
    return { atlas: c, uv };
  });
  return ART;
}
// 3D 兵：立繪種類 → 模型；載入失敗的種類退回手繪立繪。用無雙風貼圖（每兵種一張色塊圖，不載寫實的三張 PBR 貼圖）
const U3D_KINDS = { ji: 'ji', dao: 'dao', nu: 'nu', cav: 'cav', siege: 'ram', gen: 'gen' };
let U3D = null;
async function load3D() {
  if (typeof localStorage !== 'undefined' && localStorage.getItem('pxqx.rt3d') === 'off') return null;
  if (!U3D) U3D = Promise.all(Object.entries(U3D_KINDS).map(([k, n]) => loadUnit(n, COARSE, 'toon').then(u => [k, u]).catch(e => { console.warn('3D 士兵載入失敗，改用立繪', n, e); return null; })))
    .then(l => { const o = Object.fromEntries(l.filter(Boolean)); if (!Object.keys(o).length) U3D = null; return Object.keys(o).length ? o : null; });
  return U3D;
}
// 這一仗的遠景與地面（依地形挑，每場重新載入）
async function loadScene(kind) {
  const [bgN, gN] = SCENE[kind] || SCENE.平原;
  const fb = n => (RT_ART[`rt-bg-${n}`] ? n : n === 'siege' ? 'plain' : 'river');
  const extra = kind === '攻城' && RT_ART['rt-wall-face'] ? 'rt-wall-face' : kind === '水戰' && RT_ART['rt-water'] ? 'rt-water' : null;
  const [bg, gnd, ex] = await Promise.all([loadImg(`img/rt/rt-bg-${fb(bgN)}.webp`), loadImg(`img/rt/rt-ground-${gN}.webp`), extra ? loadImg(`img/rt/${extra}.webp`) : null]);
  return { bg, gnd, wallIm: kind === '攻城' ? ex : null, waterIm: kind === '水戰' ? ex : null };
}
function makeTex(src, o = {}) {
  const t = src instanceof HTMLCanvasElement ? new THREE.CanvasTexture(src) : new THREE.Texture(src);
  t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; Object.assign(t, o); t.needsUpdate = true; return t;
}

// 調高飽和度與對比（手繪背景、地面）：讓陣營色的士兵從土黃的戰場裡跳出來
const SAT_GLSL = (sat, con, mid = 0.5) => `{ float l = dot(diffuseColor.rgb, vec3(0.299, 0.587, 0.114)); diffuseColor.rgb = max(vec3(0.0), (mix(vec3(l), diffuseColor.rgb, ${sat.toFixed(2)}) - ${mid.toFixed(2)}) * ${con.toFixed(2)} + ${mid.toFixed(2)}); }`;
function punch(m, sat, con, mid, after = '#include <map_fragment>') {
  m.onBeforeCompile = sh => { sh.fragmentShader = sh.fragmentShader.replace(after, after + '\n' + SAT_GLSL(sat, con, mid)); };
  m.customProgramCacheKey = () => `punch${sat}${con}${mid}${after}`;
  return m;
}
// 兩軍的陣營色：我軍用本國色（調鮮豔），敵軍色相太接近、或是灰白色系時，改用色相差得夠遠的一色（優先紅、金）
const TEAM_PAL = ['#d23a2a', '#e0a526', '#2f5fd6', '#3a9a4a', '#8a44c0', '#1f9c9c'];
function teamColors(mine, foe) {
  const vivid = hex => { const c = new THREE.Color(hex), h = {}; c.getHSL(h); return { h: h.h, s: h.s, c: new THREE.Color().setHSL(h.h, clampN(h.s * 1.25, 0.62, 0.85), clampN(h.l, 0.4, 0.5)) }; };
  const hd = (a, b) => { const d = Math.abs(a - b) % 1; return Math.min(d, 1 - d) * 360; };
  const M = vivid(mine), F = vivid(foe);
  if (M.s < 0.25) { M.c.set('#2f5fd6'); M.c.getHSL(M); }
  if (F.s < 0.25 || hd(M.h, F.h) < 70) {
    const cand = TEAM_PAL.map(x => vivid(x)).filter(x => hd(x.h, M.h) >= 100);
    cand.sort((a, b) => hd(a.h, F.h) - hd(b.h, F.h));
    F.c.copy((cand[0] || vivid('#d23a2a')).c);
  }
  return { mine: M.c, foe: F.c };
}

// ---------- 狀態 ----------
let E = null, V = null;

let loading = false;
export async function runRT(env, plan, mySide, opts = {}) {
  // 同一時間只能有一場：載入中或已在打就拒絕
  if (V || loading) throw new Error('即時會戰已在進行');
  loading = true;
  E = env;
  let models;
  try {
    const [art, sc, u3d] = await Promise.all([loadArt(), loadScene(plan.water ? '水戰' : plan.field ? T_KIND[plan.terrain] || '平原' : '攻城'), load3D()]);
    models = { ...art, ...sc, u3d };
  } catch (e) { ART = null; throw e; } finally { loading = false; }
  return new Promise((resolve, reject) => {
    try { start(models, plan, mySide, opts, resolve); } catch (e) { abort(); reject(e); }
  });
}
function start(models, plan, mySide, opts, resolve) {
  {
    const rb = RT.createRT(E.S, plan);
    rb.auto[mySide] = false; rb.auto[mySide === 'A' ? 'D' : 'A'] = true; rb.free[mySide] = true;
    V = { cardK: {}, cardEl: {}, rb, mySide, resolve, opts, sel: null, mode: null, paused: true, speed: 1, slow: 1, slowT: 0, acc: 0, raf: 0, started: false, ended: false, lastLog: 0, clashT: 0, numT: 0, focus: null, shake: 0 };
    build(models, plan);
    hud(plan);
    E.show('screen-rt');
    AU.music('battle'); AU.sfx('horn');
    onResize();
    if (rb.over) { V.paused = false; }
    V.raf = requestAnimationFrame(frame);
  }
}
// 開戰前初始化失敗（例如暫時拿不到 WebGL）：清掉半成品，下次還能再開
function abort() {
  if (!V) return;
  try { if (V.three) dispose(); } catch (e) { /* 盡力清理 */ }
  if (V) { if (V.key) removeEventListener('keydown', V.key); if (V.ro) V.ro.disconnect(); V = null; }
  const scr = $('screen-rt'); if (scr) scr.innerHTML = '';
}

// ---------- 建場景 ----------
function build(models, plan) {
  const scr = $('screen-rt');
  scr.innerHTML = `<div id="rt-wrap"><canvas id="rtc"></canvas><div id="rt-plq"></div><div id="rt-ov"></div></div>
    <div id="rt-top"></div><div id="rt-ctl"></div><div id="rt-log"></div><div id="rt-bottom"><div id="rt-cmd"></div><div id="rt-cards"></div></div>`;
  const cv = $('rtc');
  const renderer = new THREE.WebGLRenderer({ canvas: cv, antialias: !COARSE, powerPreference: 'high-performance' });
  // 解析度分級：跑不動就自動降一級（記在 localStorage，下一場直接從那一級開始）
  V.prs = COARSE ? [2, 1.5, 1.2, 1, 0.8] : [Math.min(devicePixelRatio || 1, 2), 1.5, 1.2, 1];
  // 手機從 1.5 倍起跳，夠順就升到 2 倍（畫面才不糊）
  let q0 = null; try { q0 = localStorage.getItem('pxqx.rtq'); } catch (e) { /* 無痕模式等 */ }
  V.q = clampN(q0 == null ? (COARSE ? 1 : 0) : +q0 || 0, 0, V.prs.length - 1); V.q0 = V.q; V.qN = 0; V.qSum = 0; V.qWarm = 2.5;
  renderer.setPixelRatio(Math.min(devicePixelRatio || 1, V.prs[V.q]));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  const scene = new THREE.Scene();
  // 霧色取背景圖地平線附近的顏色，地面遠處才會融進畫裡
  // 攻城、水戰的背景圖地平線較低（城中屋舍、江面），霧色取畫面下方的地面或水面
  const hz = sampleRow(models.bg, V.rb.siege ? 0.82 : V.rb.water ? 0.8 : 0.47).lerp(new THREE.Color(1, 1, 1), 0.12), sky = sampleRow(models.bg, 0.04);
  scene.fog = new THREE.Fog(hz, innerHeight > innerWidth ? 120 : 70, innerHeight > innerWidth ? 330 : 240);
  scene.background = sky;
  const cam = new THREE.PerspectiveCamera(38, 1, 0.5, 1200);
  // 無雙風的光：環境光降低、太陽加強偏暖，明暗分得開（3D 兵是分階明暗）；手繪立繪版維持原本的光
  const toon = !!models.u3d;
  scene.add(new THREE.HemisphereLight(toon ? '#e8eef8' : '#f2efe6', toon ? '#8a6a48' : '#8a7a60', toon ? 1.25 : 1.7));
  const sun = new THREE.DirectionalLight(toon ? '#ffe9c4' : '#fff0d8', toon ? 2.3 : 1.6);
  sun.position.set(-60, 90, 50);
  scene.add(sun); scene.add(sun.target);
  V.three = { renderer, scene, cam, sun };
  // 兩軍陣營色（3D 兵的衣甲、旗、腳下的圈都用這兩色）
  { const fc = side => E.A.facColor(side === 'A' ? V.rb.b.atk : V.rb.b.def), T = teamColors(fc(V.mySide), fc(V.mySide === 'A' ? 'D' : 'A'));
    V.team = V.mySide === 'A' ? { A: T.mine, D: T.foe } : { A: T.foe, D: T.mine }; }
  V.H = heightField(V.rb.b);
  scene.add(ground(V.rb.b, models.gnd, toon));
  V.bgMesh = backdrop(models.bg, toon); scene.add(V.bgMesh);
  const rv = V.rb.water ? null : rivers(V.rb.b); if (rv) scene.add(rv);
  if (V.rb.siege) V.city = cityWalls(scene, models.gnd, models.wallIm);
  if (V.rb.water) V.water = waterSurface(scene, hz, models.waterIm);
  V.yaw0 = V.rb.units.filter(u => u.side === V.mySide).reduce((a, u) => a + u.x, 0) <= 0 ? 0 : Math.PI;
  soldiers(models);
  V.fx = { dust: new Particles(scene, COARSE ? 700 : 1400, false), fire: new Particles(scene, 500, true), arrows: arrows(scene), scorch: [] };
  V.ring = selRing(scene, '#7fb4ff'); V.tring = selRing(scene, '#ff6a4a');
  V.marker = selRing(scene, '#cfe3ff'); V.marker.visible = false;
  V.line = orderLine(scene);
  V.fireLights = (COARSE ? [] : [0, 1, 2]).map(() => { const l = new THREE.PointLight('#ff8a3a', 0, 40, 1.6); scene.add(l); return l; });
  // 鏡頭：從側面略高處看，我軍在畫面左邊；開場由高處降下
  const tall = innerHeight > innerWidth;
  const myX = V.rb.units.filter(u => u.side === V.mySide).reduce((a, u, i, l) => a + u.x / l.length, 0);
  // 攻城：斜著看城牆，看得到牆面、牆頭與城內
  // 直式手機（3D 兵）：改從我軍背後往敵陣看，我軍在畫面下方、敵軍與城牆在上方，兩軍都進得了窄畫面
  V.axial = tall && !!models.u3d && !V.rb.water;
  const yaw = V.axial ? (myX <= 0 ? -Math.PI / 2 : Math.PI / 2) + (V.rb.siege ? (myX <= 0 ? 0.22 : -0.22) : 0)
    : (myX <= 0 ? 0 : Math.PI) + (V.rb.siege ? (myX <= 0 ? -0.38 : 0.38) : 0);
  V.yaw0 = yaw;
  const cx = V.rb.siege ? (myX <= 0 ? 0 : 30) : myX * 0.45;
  V.camS = { tx: myX * 0.4, tz: 0, yaw, pitch: 0.75, dist: 150 };
  const foeX = V.rb.units.filter(u => u.side !== V.mySide).reduce((a, u, i, l) => a + u.x / l.length, 0);
  // 直式畫面左右很窄：鏡頭拉到看得到我軍最左到最右的部隊
  const myU = V.rb.units.filter(u => u.side === V.mySide), z0 = Math.min(...myU.map(u => u.z - u.width / 2)), z1 = Math.max(...myU.map(u => u.z + u.width / 2));
  const hfov = 2 * Math.atan(Math.tan(38 * Math.PI / 360) * innerWidth / Math.max(1, innerHeight)), fit = (z1 - z0 + 6) / 2 / Math.tan(hfov / 2) + 30;
  V.camT = V.axial ? { tx: V.rb.siege ? myX * 0.3 + (myX <= 0 ? RT.WALL.x0 : RT.WALL.x1) * 0.7 : (myX * 0.55 + foeX * 0.45), tz: (z0 + z1) / 2, yaw, pitch: 0.5, dist: clampN(fit, V.rb.siege ? 88 : 92, 160) }
    : tall ? { tx: V.rb.siege ? cx : myX * 0.6, tz: 0, yaw, pitch: V.rb.siege ? 0.42 : 0.3, dist: V.rb.water ? 125 : 96 } : { tx: cx, tz: 0, yaw, pitch: V.rb.siege ? 0.29 : 0.27, dist: V.rb.siege ? 76 : 66 };
  input(cv);
  V.ro = new ResizeObserver(onResize); V.ro.observe($('rt-wrap'));
}

// 背景圖某一高度的平均色（0 = 頂端）
function sampleRow(im, f) {
  const c = document.createElement('canvas'); c.width = 64; c.height = 1;
  const g = c.getContext('2d'); g.drawImage(im, 0, Math.floor(im.height * f), im.width, Math.max(1, im.height * 0.04), 0, 0, 64, 1);
  const d = g.getImageData(0, 0, 64, 1).data; let r = 0, gg = 0, b = 0;
  for (let i = 0; i < 64; i++) { r += d[i * 4]; gg += d[i * 4 + 1]; b += d[i * 4 + 2]; }
  return new THREE.Color().setRGB(r / 64 / 255, gg / 64 / 255, b / 64 / 255, THREE.SRGBColorSpace);
}
// 手繪遠景：一段圓弧幕，跟著鏡頭走，畫裡的地平線永遠對齊視線高度
const BG_R = 900, BG_SPAN = 1.9;
function backdrop(im, toon) {
  const hgt = BG_R * BG_SPAN * im.height / im.width;
  const geo = new THREE.CylinderGeometry(BG_R, BG_R, hgt, 48, 1, true, Math.PI - BG_SPAN / 2, BG_SPAN);
  const bm = new THREE.MeshBasicMaterial({ map: makeTex(im, { wrapS: THREE.RepeatWrapping }), side: THREE.BackSide, fog: false, depthWrite: false });
  if (toon) punch(bm, 1.35, 1.12, 0.45);
  const m = new THREE.Mesh(geo, bm);
  // 從圓弧內側看，左右會反過來，貼圖翻回來
  m.material.map.repeat.x = -1; m.material.map.offset.x = 1;
  m.renderOrder = -10; m.frustumCulled = false;
  m.userData.h = hgt;
  return m;
}

// 地形高度：丘陵隆起、山岳高聳、河道下陷，加一點起伏
function heightField(b) {
  const W = 400, D = 400, S = 2, nx = W / S + 1, nz = D / S + 1, h = new Float32Array(nx * nz);
  const bumps = [];
  for (const t of b.tiles) {
    const p = RT.hexXZ(t.q, t.r);
    if (t.t === 'hill') bumps.push([p.x, p.z, 2.4, 4.6]);
    else if (t.t === 'mountain') bumps.push([p.x, p.z, 7, 5]);
    else if (t.t === 'river') bumps.push([p.x, p.z, -1.2, 3.4]);
  }
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
    const x = -W / 2 + i * S, z = -D / 2 + j * S;
    let v = Math.sin(x * 0.045 + 1.3) * Math.cos(z * 0.06) * 0.45 + Math.sin(x * 0.13 + z * 0.09) * 0.18;
    if (b.water) {
      // 水戰：整條江沿 z 方向流過，兩岸緩坡
      const e = Math.min(x - (RT.RIVER.x0 - 4), (RT.RIVER.x1 + 4) - x);
      v = v * 0.4 - 2.4 * clampN(e / 6 + 0.5, 0, 1) + (e < -6 ? Math.min(3, (-6 - e) * 0.12) : 0);
    } else
    for (const [bx, bz, a, s] of bumps) { const d2 = (x - bx) ** 2 + (z - bz) ** 2; if (d2 < s * s * 9) v += a * Math.exp(-d2 / (2 * s * s)); }
    h[j * nx + i] = v;
  }
  const at = (x, z) => {
    const fx = clampN((x + W / 2) / S, 0, nx - 1.001), fz = clampN((z + D / 2) / S, 0, nz - 1.001);
    const i = fx | 0, j = fz | 0, u = fx - i, w = fz - j;
    const a = h[j * nx + i], b2 = h[j * nx + i + 1], c = h[(j + 1) * nx + i], d = h[(j + 1) * nx + i + 1];
    return (a * (1 - u) + b2 * u) * (1 - w) + (c * (1 - u) + d * u) * w;
  };
  return { W, D, at };
}
const clampN = (v, a, b) => (v < a ? a : v > b ? b : v);

function ground(b, gndIm, toon) {
  const { W, D, at } = V.H;
  const seg = COARSE ? 4 : 2, geo = new THREE.PlaneGeometry(W, D, W / seg, D / seg); geo.rotateX(-Math.PI / 2);
  const pos = geo.attributes.position, col = new Float32Array(pos.count * 3);
  const cGrass = new THREE.Color('#7d8a4e'), cGrass2 = new THREE.Color('#9a9358'), cDirt = new THREE.Color('#a48a5e'), cHill = new THREE.Color('#8c7a4c'), cSand = new THREE.Color('#b9a57a'), cForest = new THREE.Color('#556a3a'), tmp = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), z = pos.getZ(i), y = at(x, z);
    pos.setY(i, y);
    const t = RT.tileXZ(b, x, z).t, n = hash(Math.round(x * 0.35), Math.round(z * 0.35), 3), n2 = Math.sin(x * 0.07) * Math.cos(z * 0.05);
    tmp.copy(cGrass).lerp(cGrass2, clampN(0.5 + n2 * 0.5 + (n - 0.5) * 0.3, 0, 1)).lerp(WHITE, 0.7);
    if (Math.abs(x) <= 68 && Math.abs(z) <= 42) {
      if (t === 'forest') tmp.lerp(cForest, 0.6);
      if (t === 'hill' || t === 'mountain') tmp.lerp(cHill, clampN(y / 4, 0, 0.8));
      if (t === 'river') tmp.lerp(cSand, 0.7);
      // 兩軍之間：踩踏出的黃土
      tmp.lerp(cDirt, clampN(0.25 - Math.abs(z) / 220 + (n - 0.5) * 0.2, 0, 0.35));
    }
    tmp.lerp(WHITE, 0.25);
    col[i * 3] = tmp.r; col[i * 3 + 1] = tmp.g; col[i * 3 + 2] = tmp.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  geo.computeVertexNormals();
  // 手繪地面圖：鏡像重複鋪滿，接縫不明顯
  const tex = makeTex(gndIm, { wrapS: THREE.MirroredRepeatWrapping, wrapT: THREE.MirroredRepeatWrapping });
  tex.repeat.set(W / (24 * gndIm.width / gndIm.height), D / 24);
  const m = new THREE.MeshLambertMaterial({ vertexColors: true, map: tex });
  // 無雙風：地面略鮮、明暗對比更大（飽和不能拉太高，土黃會變成橘），但整體略暗一點，讓亮色的兵浮出來
  if (toon) punch(m, 1.2, 1.15, 0.42, '#include <color_fragment>');
  return new THREE.Mesh(geo, m);
}
// ---------- 城牆 ----------
// 漢代城牆是夯土牆：黃褐土色、牆頭有女牆垛口；城門上有門樓。手繪城牆圖到之前先用這組模型代替。
const WALL_EXT = 160;
let WATER_Y = -0.35;
function surf(x, z) {
  if (V.rb.water && x > RT.RIVER.x0 - 3 && x < RT.RIVER.x1 + 3) return WATER_Y;
  const y = V.H.at(x, z);
  if (!V.rb.siege || x < RT.WALL.x0 - 0.1 || x > RT.WALL.x1 + 0.1) return y;
  const g = V.rb.gates.find(g2 => Math.abs(z - g2.z) < RT.WALL.gate / 2);
  return g && RT.gateOpen(V.rb, g) ? y : WALL_TOP + 0.05;
}
let WALL_TOP = 5;
// 以世界座標重算牆面貼圖座標：牆面沿 z 一直重複，磚縫大小一致
function wallUV(geo, h) {
  const p = geo.attributes.position, n = geo.attributes.normal, uv = geo.attributes.uv, k = 1 / (h * 2.56);
  for (let i = 0; i < p.count; i++) {
    const side = Math.abs(n.getX(i)) > 0.5, top = n.getY(i) > 0.5;
    const lx = p.getX(i) - RT.WALL.x0;
    uv.setXY(i, (side || top ? p.getZ(i) : lx) * k, top ? lx * k : (p.getY(i) - WALL_BASE) / h);
  }
  uv.needsUpdate = true;
  return geo;
}
let WALL_BASE = 0;
function cityWalls(scene, gndIm, wallIm) {
  const W = RT.WALL, dep = W.x1 - W.x0, base = Math.min(...[-WALL_EXT, 0, WALL_EXT].map(z => V.H.at(W.xc, z))) - 1;
  WALL_TOP = W.h + V.H.at(W.xc, 0); WALL_BASE = base;
  // 有 Kevin 的城牆圖：用畫裡拉正的牆面；沒有就用地面圖代替
  const tex = wallIm ? makeTex(wallIm, { wrapS: THREE.MirroredRepeatWrapping, wrapT: THREE.ClampToEdgeWrapping }) : makeTex(gndIm, { wrapS: THREE.MirroredRepeatWrapping, wrapT: THREE.MirroredRepeatWrapping });
  if (!wallIm) tex.repeat.set(10, 0.6);
  const earth = new THREE.MeshLambertMaterial({ color: wallIm ? '#ffffff' : '#c9b08a', map: tex });
  const dark = new THREE.MeshLambertMaterial({ color: '#4a3424' }), roof = new THREE.MeshLambertMaterial({ color: '#3b3a3c' }), red = new THREE.MeshLambertMaterial({ color: '#7a3428' });
  const g = new THREE.Group(), segs = [], merl = [];
  const gates = V.rb.gates.map(x => x.z).sort((a, b) => a - b);
  // 牆段（城門處留空）
  let z0 = -WALL_EXT;
  for (const gz of [...gates, WALL_EXT + RT.WALL.gate]) {
    const z1 = gz - W.gate / 2;
    if (z1 > z0) {
      const h = WALL_TOP - base;
      // 牆身略有收分：底寬頂窄
      const bx = new THREE.BoxGeometry(dep, h, z1 - z0, 1, 1, 1); const pos = bx.attributes.position;
      for (let i = 0; i < pos.count; i++) if (pos.getY(i) > 0) pos.setX(i, pos.getX(i) * 0.82);
      segs.push(bx.translate(W.xc, base + h / 2, (z0 + z1) / 2));
      // 外緣女牆垛口
      for (let z = z0 + 0.6; z < z1 - 0.6; z += 1.6) merl.push(new THREE.BoxGeometry(0.5, 0.9, 0.9).translate(W.xc - dep * 0.41 + 0.25, WALL_TOP + 0.45, z));
      merl.push(new THREE.BoxGeometry(0.4, 0.45, z1 - z0).translate(W.xc - dep * 0.41 + 0.2, WALL_TOP + 0.22, (z0 + z1) / 2));
    }
    z0 = gz + W.gate / 2;
  }
  const sg = mergeGeometries(segs), mg = mergeGeometries(merl);
  if (wallIm) { wallUV(sg, WALL_TOP - base); wallUV(mg, WALL_TOP - base); }
  g.add(new THREE.Mesh(sg, earth));
  g.add(new THREE.Mesh(mg, earth));
  V.paintedCity = !!RT_ART['rt-gate'];
  // 城門：兩側門墩＋門扇＋門樓
  V.gateVis = [];
  for (const gt of V.rb.gates) {
    const gg = new THREE.Group(); gg.position.set(W.xc, 0, gt.z);
    const door = new THREE.Mesh(new THREE.BoxGeometry(0.6, WALL_TOP - base - 0.4, W.gate - 0.2), dark); door.position.set(-dep * 0.25, base + (WALL_TOP - base - 0.4) / 2, 0);
    const lintel = new THREE.Mesh(new THREE.BoxGeometry(dep * 0.9, 1.1, W.gate + 0.4), earth); lintel.position.y = WALL_TOP - 0.55;
    const hall = new THREE.Group();
    const body = new THREE.Mesh(new THREE.BoxGeometry(dep * 0.7, 2.6, W.gate + 2), red); body.position.y = WALL_TOP + 1.3;
    const rf = new THREE.Mesh(new THREE.ConeGeometry(1, 1, 4, 1).rotateY(Math.PI / 4).scale(dep * 0.72, 1.8, (W.gate + 4) * 0.72), roof); rf.position.y = WALL_TOP + 3.5;
    hall.add(body, rf);
    gg.add(door, lintel, hall);
    // 有手繪城門圖：模型只留門洞上方的過樑，門樓與門扇改用立繪
    if (V.paintedCity) { door.visible = false; hall.visible = false; }
    g.add(gg);
    V.gateVis.push({ gt, door, hall, broken: false });
  }
  // 本陣：城中大纛
  const k = V.rb.keep;
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.14, 11, 6), dark); pole.position.set(k.x, V.H.at(k.x, k.z) + 5.5, k.z);
  const keepHall = new THREE.Group();
  const kb = new THREE.Mesh(new THREE.BoxGeometry(9, 3.4, 12), red); kb.position.y = 1.7;
  const kr = new THREE.Mesh(new THREE.ConeGeometry(1, 1, 4, 1).rotateY(Math.PI / 4).scale(8.4, 2.6, 11), roof); kr.position.y = 4.6;
  const kp = new THREE.Mesh(new THREE.BoxGeometry(11, 0.8, 14), earth); kp.position.y = 0.2;
  keepHall.add(kp, kb, kr); keepHall.position.set(k.x + 9, V.H.at(k.x + 9, k.z), k.z);
  if (V.paintedCity) keepHall.visible = false;
  g.add(pole, keepHall);
  scene.add(g);
  // 雲梯：每隊最多三架，攀城時出現
  const lg = [];
  for (const sx of [-0.35, 0.35]) lg.push(new THREE.BoxGeometry(0.12, 1, 0.12).translate(0, 0.5, sx));
  for (let i = 1; i < 10; i++) lg.push(new THREE.BoxGeometry(0.08, 0.06, 0.7).translate(0, i / 10, 0));
  const lgeo = mergeGeometries(lg), lmat = new THREE.MeshLambertMaterial({ color: '#6b4c2e' });
  V.ladders = Array.from({ length: 12 }, () => { const m = new THREE.Mesh(lgeo, lmat); m.visible = false; if (!RT_ART['rt-ladder']) scene.add(m); return m; });
  return g;
}
function animCity(dt) {
  if (!V.city) return;
  for (const gv of V.gateVis) {
    if (!gv.broken && RT.gateOpen(V.rb, gv.gt)) {
      gv.broken = true; gv.door.rotation.z = 1.35; gv.door.position.x -= 2; gv.door.position.y = V.H.at(RT.WALL.x0, gv.gt.z) + 0.3; gv.door.scale.y = 0.6;
      gv.hall.rotation.z = -0.12; gv.hall.position.y = -0.6;
    }
  }
  for (const gs of V.gateSpr || []) gs.pose = RT.gateOpen(V.rb, gs.gt) ? 1 : 0;
  // 手繪雲梯車：停在牆腳，梯頂搭上城頭
  if (V.ladSpr) {
    let li = 0;
    for (const ru of V.rb.units) {
      if (!(ru.climb > 0)) continue;
      const n = Math.min(2, Math.max(1, Math.round(ru.width / 9)));
      for (let j = 0; j < n && li < V.ladSpr.length; j++, li++) {
        const sp = V.ladSpr[li], f = RT_ART['rt-ladder'];
        sp.sc = (WALL_TOP + 2.2 - V.H.at(RT.WALL.x0, ru.z)) / f.h; sp.x = RT.WALL.x0 - f.w * sp.sc * 0.45; sp.z = ru.z + (j - (n - 1) / 2) * ru.width / n; sp.yaw = 0;
      }
    }
    for (; li < V.ladSpr.length; li++) V.ladSpr[li].sc = 0;
    return;
  }
  // 雲梯斜靠在牆外，隨攀爬進度慢慢立起
  let li = 0;
  for (const ru of V.rb.units) {
    if (!(ru.climb > 0) || li >= V.ladders.length) continue;
    const n = Math.min(3, Math.max(1, Math.round(ru.width / 6)));
    for (let j = 0; j < n && li < V.ladders.length; j++, li++) {
      const m = V.ladders[li], z = ru.z + (j - (n - 1) / 2) * ru.width / n;
      const y0 = V.H.at(RT.WALL.x0 - 2.4, z), len = Math.hypot(WALL_TOP + 1 - y0, 2.4);
      m.visible = true; m.position.set(RT.WALL.x0 - 2.4, y0, z); m.scale.y = len;
      m.rotation.z = -Math.atan2(2.4, WALL_TOP + 1 - y0);
    }
  }
  for (; li < V.ladders.length; li++) V.ladders[li].visible = false;
}

// ---------- 江面與戰船 ----------
// 江水：一大片緩緩起伏的水面。手繪水面圖到之前先用單色。
function waterSurface(scene, hz, waterIm) {
  const W = RT.RIVER.x1 - RT.RIVER.x0 + 14, L = 520;
  const geo = new THREE.PlaneGeometry(W, L, Math.round(W / 2.5), 130); geo.rotateX(-Math.PI / 2); geo.translate((RT.RIVER.x0 + RT.RIVER.x1) / 2, WATER_Y, 0);
  const col = waterIm ? new THREE.Color('#ffffff').lerp(hz, 0.12) : new THREE.Color('#3d6470').lerp(hz, 0.18);
  // 手繪水面圖：鏡像重複鋪滿，隨風慢慢流動
  const map = waterIm ? makeTex(waterIm, { wrapS: THREE.MirroredRepeatWrapping, wrapT: THREE.MirroredRepeatWrapping }) : null;
  if (map) map.repeat.set(W / 30, L / 30);
  const m = new THREE.Mesh(geo, new THREE.MeshPhongMaterial({ color: col, map, specular: '#c8d4d0', shininess: waterIm ? 18 : 40, transparent: true, opacity: 0.96, flatShading: !waterIm }));
  m.userData.base = Float32Array.from(geo.attributes.position.array);
  scene.add(m);
  return m;
}
function animWater(t) {
  const m = V.water; if (!m) return;
  const p = m.geometry.attributes.position, b = m.userData.base, w = V.rb.wind, dir = w ? w.dir : 1;
  for (let i = 0; i < p.count; i++) { const x = b[i * 3], z = b[i * 3 + 2]; p.array[i * 3 + 1] = WATER_Y + Math.sin(x * 0.35 - t * 1.6 * dir) * 0.09 + Math.sin(z * 0.22 + x * 0.1 + t * 1.1) * 0.08; }
  p.needsUpdate = true; m.geometry.computeVertexNormals();
  const map = m.material.map; if (map) { map.offset.x = -t * 0.004 * dir; map.offset.y = t * 0.002; }
}
const waveY = (x, z, t) => Math.sin(x * 0.35 - t * 1.6 * (V.rb.wind ? V.rb.wind.dir : 1)) * 0.09 + Math.sin(z * 0.22 + x * 0.1 + t * 1.1) * 0.08;
// 漢代戰船（代用模型）：艨艟蒙牛皮的封閉衝撞船、走舸輕快小舟、樓船多層高樓、火船堆滿乾草油脂
const SHIP = {
  spear: { L: 10, B: 3.2, n: 3, deck: 0.9, crewY: 0.9 },
  cav: { L: 7, B: 2.2, n: 4, deck: 0.6, crewY: 0.6 },
  bow: { L: 15, B: 4.8, n: 2, deck: 1.1, crewY: 3.9 },
  siege: { L: 7.5, B: 2.6, n: 3, deck: 0.7, crewY: 0.7 },
};
let SHIP_GEO = null;
function shipGeo() {
  if (SHIP_GEO) return SHIP_GEO;
  const hull = (L, B, H) => {
    const g = new THREE.BoxGeometry(L, H, B, 4, 1, 1), p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i) / (L / 2), y = p.getY(i);
      // 船首收尖上翹、船底收窄
      if (x > 0.4) p.setZ(i, p.getZ(i) * (1 - (x - 0.4) / 0.6 * 0.85));
      if (y < 0) p.setZ(i, p.getZ(i) * 0.6);
      p.setY(i, y + Math.abs(x) ** 3 * 0.5);
    }
    g.computeVertexNormals();
    return g.translate(0, H / 2 - 0.35, 0);
  };
  const box = (w, h, d, x, y, z) => new THREE.BoxGeometry(w, h, d).translate(x, y, z);
  const roof = (w, h, d, x, y, z) => new THREE.ConeGeometry(1, 1, 4, 1).rotateY(Math.PI / 4).scale(w * 0.72, h, d * 0.72).translate(x, y, z);
  const mast = (h, x) => new THREE.CylinderGeometry(0.08, 0.1, h, 5).translate(x, h / 2, 0);
  SHIP_GEO = {
    spear: { wood: hull(10, 3.2, 1.3), hide: mergeGeometries([box(5.6, 0.9, 2.6, -0.4, 1.35, 0), roof(5.8, 0.6, 2.8, -0.4, 2.05, 0)]) },
    cav: { wood: mergeGeometries([hull(7, 2.2, 0.9), mast(4.2, 0.6)]) },
    bow: { wood: mergeGeometries([hull(15, 4.8, 1.6), box(9, 2.6, 3.8, -0.6, 2.3, 0), box(6, 0.25, 4.3, -0.6, 3.75, 0)]), red: mergeGeometries([box(9.2, 0.5, 4, -0.6, 3.4, 0), box(3.4, 1.6, 2.4, -2.6, 4.7, 0)]), roof: roof(4.2, 1.1, 3.2, -2.6, 6.0, 0) },
    siege: { wood: mergeGeometries([hull(7.5, 2.6, 1.0), mast(3.4, 1.4)]), straw: mergeGeometries([0, 1, 2, 3].map(i => new THREE.CylinderGeometry(0.55, 0.55, 2, 7).rotateX(Math.PI / 2).translate(-2 + i * 1.2, 1.2, 0))) },
  };
  return SHIP_GEO;
}
function makeShip(type, col) {
  const G = shipGeo()[type] || shipGeo().spear, g = new THREE.Group();
  const M = {
    wood: new THREE.MeshLambertMaterial({ color: '#5a3e26' }), hide: new THREE.MeshLambertMaterial({ color: '#8a6a48' }),
    red: new THREE.MeshLambertMaterial({ color: '#7a3428' }), roof: new THREE.MeshLambertMaterial({ color: '#3b3a3c' }), straw: new THREE.MeshLambertMaterial({ color: '#b49a5a' }),
  };
  for (const k in G) g.add(new THREE.Mesh(G[k], M[k]));
  // 船尾陣營旗
  const fl = new THREE.Mesh(new THREE.PlaneGeometry(1.4, 0.9), new THREE.MeshLambertMaterial({ color: col, side: THREE.DoubleSide }));
  const S = SHIP[type] || SHIP.spear; fl.position.set(-S.L / 2 + 0.6, (type === 'bow' ? 5.2 : 2.6), 0.75);
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, type === 'bow' ? 5.6 : 3, 4), M.wood); pole.position.set(-S.L / 2 + 0.6, (type === 'bow' ? 2.8 : 1.5), 0);
  g.add(fl, pole);
  g.userData.flag = fl;
  return g;
}
// 每隊幾條船排成橫隊；兵力減少就一條條沉下去
function shipLocal(vis, j) {
  const S = SHIP[vis.ru.type] || SHIP.spear, n = vis.ships.length, cols = Math.min(n, 3), row = Math.floor(j / cols), col = j % cols;
  const inRow = Math.min(cols, n - row * cols);
  return { fwd: -row * (S.L * 0.75), lat: (col - (inRow - 1) / 2) * Math.max(S.B + 2.2, vis.ru.width / cols) };
}
function animShips(dt, t) {
  for (const vis of V.vis) {
    if (!vis.ships) continue;
    const ru = vis.ru, fx = Math.cos(ru.face), fz = Math.sin(ru.face), S = SHIP[ru.type] || SHIP.spear;
    const alive = ru.state === 'dead' ? 0 : Math.ceil(vis.aliveN / vis.perShip);
    vis.ships.forEach((sh, j) => {
      const m = sh.mesh;
      if (sh.spr) {
        const sp = sh.spr, f = RT_ART[SPR[sp.kind][0]];
        if (j >= alive) {
          // 沉船：換成殘骸圖，慢慢沒入江中
          if (!sp.dead) { sp.dead = true; sp.dieT = 1; }
          sh.sink = Math.min(1, (sh.sink || 0) + dt * 0.18);
          sp.y = -f.h * 0.2 - sh.sink * f.h * 0.9; sp.rot = sh.sink * 0.15;
          if (sh.sink >= 1) sp.sc = 0;
          return;
        }
        const l = shipLocal(vis, j);
        const tx = ru.x + fx * l.fwd - fz * l.lat, tz = ru.z + fz * l.fwd + fx * l.lat;
        sh.x += (tx - sh.x) * Math.min(1, dt * 2); sh.z += (tz - sh.z) * Math.min(1, dt * 2);
        sh.yaw += angD(sh.yaw, ru.face) * Math.min(1, dt * 1.5);
        sp.x = sh.x; sp.z = sh.z; sp.yaw = sh.yaw;
        // 吃水：船身下緣沉在水面下一點，隨波上下、微微搖晃
        sp.y = -f.h * 0.16 + waveY(sh.x, sh.z, t) * 1.5; sp.rot = Math.sin(t * 1.1 + j + ru.id) * 0.025;
        return;
      }
      if (j >= alive) {
        // 沉船：傾倒、慢慢沒入江中
        sh.sink = Math.min(1, (sh.sink || 0) + dt * 0.25);
        m.position.y = WATER_Y - sh.sink * 3.2; m.rotation.x = sh.sink * 0.6 * (j % 2 ? 1 : -1);
        m.visible = sh.sink < 1;
        return;
      }
      const l = shipLocal(vis, j);
      const tx = ru.x + fx * l.fwd - fz * l.lat, tz = ru.z + fz * l.fwd + fx * l.lat;
      sh.x += (tx - sh.x) * Math.min(1, dt * 2); sh.z += (tz - sh.z) * Math.min(1, dt * 2);
      sh.yaw += angD(sh.yaw, ru.face) * Math.min(1, dt * 1.5);
      m.position.set(sh.x, WATER_Y + waveY(sh.x, sh.z, t) - 0.05, sh.z);
      m.rotation.set(Math.sin(t * 1.3 + j + ru.id) * 0.03, -sh.yaw, Math.sin(t * 0.9 + j) * 0.02);
      const f = m.userData.flag; f.rotation.y = Math.sin(t * 3 + j) * 0.3;
    });
  }
}
// 船上的兵：站在甲板（樓船站在樓上）
function crewPos(vis, s, t) {
  const sh = vis.ships[Math.min(vis.ships.length - 1, Math.floor(s.slot / vis.perShip))], S = SHIP[vis.ru.type] || SHIP.spear;
  const k = s.slot % vis.perShip, per = vis.perShip, cols = vis.ru.type === 'bow' ? 3 : 2, rows = Math.ceil(per / cols);
  const r = Math.floor(k / cols), c = k % cols;
  const len = vis.ru.type === 'bow' ? 7.5 : S.L * 0.62, wid = vis.ru.type === 'bow' ? 3.2 : S.B * 0.55;
  const fwd = (rows > 1 ? (r / (rows - 1) - 0.5) * len : 0) + (vis.ru.type === 'bow' ? -0.6 : 0), lat = (cols > 1 ? (c / (cols - 1) - 0.5) * wid : 0);
  const cy = Math.cos(sh.yaw), sy = Math.sin(sh.yaw);
  return { x: sh.x + cy * fwd - sy * lat, z: sh.z + sy * fwd + cy * lat, y: S.crewY + waveY(sh.x, sh.z, t), sunk: sh.sink > 0 };
}

// 林地與遠處零星的樹：也是立繪（松、闊葉），不會動
function treeSprites(b) {
  const out = [], add = (x, z, k, i) => out.push({ kind: 'tree', pose: hash(i, 91) < 0.55 ? 0 : 1, x, z, yaw: 0, sc: k, y: 0, rot: 0, fi: 0, dead: false, still: true, flip: hash(i, 92) < 0.5 });
  let i = 0;
  for (const t of b.tiles) {
    if (t.t !== 'forest') continue;
    const p = RT.hexXZ(t.q, t.r);
    for (let j = 0; j < 3; j++) add(p.x + (hash(t.q, t.r, j) - 0.5) * 7, p.z + (hash(t.r, t.q, j + 40) - 0.5) * 6, 0.55 + hash(j, t.q, t.r) * 0.3, i++);
  }
  // 戰場遠側（背對鏡頭那一邊）的樹叢，增加景深
  const far = V.yaw0 === 0 ? -1 : 1;
  for (let j = 0; j < 46; j++) add((hash(j, 71) - 0.5) * 260, far * (50 + hash(j, 73) * 70), 0.6 + hash(j, 74) * 0.5, i++);
  // 水戰：江面上不長樹；兩岸多種一些
  if (V.rb.water) {
    for (let j = 0; j < 40; j++) { const side = j % 2 ? 1 : -1; add(side > 0 ? RT.RIVER.x1 + 8 + hash(j, 81) * 40 : RT.RIVER.x0 - 8 - hash(j, 81) * 40, (hash(j, 82) - 0.5) * 240, 0.6 + hash(j, 83) * 0.5, i++); }
    return out.filter(t => t.x < RT.RIVER.x0 - 5 || t.x > RT.RIVER.x1 + 5);
  }
  return out;
}
function rivers(b) {
  const geos = [];
  // 每格一塊圓形水面，相鄰的連成彎曲的河道（不要一格格六角形）
  for (const t of b.tiles) if (t.t === 'river') { const p = RT.hexXZ(t.q, t.r); geos.push(new THREE.CircleGeometry(4.7, 18).rotateX(-Math.PI / 2).translate(p.x, -0.35, p.z)); }
  if (!geos.length) return null;
  return new THREE.Mesh(mergeGeometries(geos), new THREE.MeshLambertMaterial({ color: '#557079' }));
}

// ---------- 士卒 ----------
// 全場士卒是同一批面向鏡頭的立繪（一次畫完），腳下各有一塊淡影。死者換成倒地圖，躺一下就淡出消失（不堆成屍山）。
const SPRITE_VS = `
  attribute vec3 iPos; attribute vec2 iSize; attribute vec4 iUV; attribute vec4 iCol; attribute float iRot;
  varying vec2 vUv; varying vec4 vCol; varying float vFog;
  uniform float uFogNear, uFogFar;
  void main(){
    vec3 right = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
    vec3 up = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
    // 腳底為原點，可在畫面平面內小幅傾斜（步伐搖擺、衝刺前傾）
    vec2 q = vec2(position.x * abs(iSize.x), position.y * iSize.y);
    float c = cos(iRot), s = sin(iRot);
    q = vec2(q.x * c - q.y * s, q.x * s + q.y * c);
    vec3 wp = iPos + right * q.x + up * q.y;
    vec2 uv0 = vec2(iSize.x < 0.0 ? 1.0 - uv.x : uv.x, uv.y);
    vUv = iUV.xy + uv0 * iUV.zw;
    vCol = iCol;
    vec4 mv = viewMatrix * vec4(wp, 1.0);
    vFog = smoothstep(uFogNear, uFogFar, -mv.z);
    gl_Position = projectionMatrix * mv;
  }`;
const SPRITE_FS = `
  uniform sampler2D uMap; uniform vec3 uFogColor;
  varying vec2 vUv; varying vec4 vCol; varying float vFog;
  void main(){
    vec4 t = texture2D(uMap, vUv);
    if (t.a < 0.42) discard;
    vec3 c = t.rgb * vCol.rgb;
    gl_FragColor = vec4(mix(c, uFogColor, vFog), 1.0);
    #include <colorspace_fragment>
  }`;
// 腳下淡影帶一點陣營色，遠看分得出敵我（3D 兵：中心一塊較深的接觸影，外圈陣營色）
const SHADOW_VS = `
  attribute vec3 iPos; attribute vec2 iSize; attribute vec4 iTint; varying vec2 vP; varying vec4 vT;
  void main(){ vP = position.xy * 2.0; vT = iTint; vec3 wp = iPos + vec3(position.x * iSize.x, 0.06, -position.y * iSize.y); gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0); }`;
const SHADOW_FS = `varying vec2 vP; varying vec4 vT; void main(){ float d = dot(vP, vP); if (d > 1.0) discard; float e = 1.0 - d;
  float core = 1.0 - smoothstep(0.0, 0.35, d);
  gl_FragColor = vec4(mix(vec3(0.1, 0.07, 0.05), vT.rgb, vT.a * smoothstep(0.2, 0.6, d)), e * (0.42 + vT.a * 0.25) + core * 0.22); }`;
// 立繪名稱：兵種＋動作
const SPR = {
  tree: ['rt-tree-pine', 'rt-tree-broad'],
  ji: ['rt-ji-walk', 'rt-ji-attack', 'rt-ji-down'], dao: ['rt-dao-walk', 'rt-dao-attack', 'rt-dao-down'], nu: ['rt-nu-walk', 'rt-nu-attack', 'rt-nu-down'],
  cav: ['rt-cav-run', 'rt-cav-attack', 'rt-cav-down'], gen: ['rt-gen-walk', 'rt-gen-attack', 'rt-gen-down'], siege: ['rt-siege-walk', 'rt-siege-walk', 'rt-ji-down'],
  gate: ['rt-gate', 'rt-gate-broken', 'rt-gate-broken'], ladder: ['rt-ladder', 'rt-ladder', 'rt-ladder'],
  // 戰船：第三張是沉船殘骸
  shipspear: ['rt-ship-mengchong', 'rt-ship-mengchong', 'rt-ship-wreck'], shipcav: ['rt-ship-zouge', 'rt-ship-zouge', 'rt-ship-wreck'],
  shipbow: ['rt-ship-louchuan', 'rt-ship-louchuan', 'rt-ship-wreck'], shipsiege: ['rt-ship-fire', 'rt-ship-fire', 'rt-ship-wreck'],
};
const PAINTED_SHIPS = () => !!RT_ART['rt-ship-mengchong'];
function soldiers(art) {
  const rb = V.rb, sumN = rb.units.reduce((a, ru) => a + ru.f.n, 0);
  const k = Math.min(1, BUDGET / Math.max(1, sumN));
  V.vis = []; V.sprites = [];
  for (const ru of rb.units) {
    // 衝車一輛就是一張大圖，只放幾輛
    const water = rb.water, S = SHIP[ru.type] || SHIP.spear;
    const n = water ? S.n * Math.max(3, Math.min(ru.type === 'bow' ? 12 : 7, Math.round(ru.f.n * k / S.n))) : ru.type === 'siege' ? (art.u3d && art.u3d.siege ? 3 : Math.max(3, Math.round(ru.f.n * k / 7))) : Math.max(6, Math.round(ru.f.n * k));
    const cols = ru.type === 'siege' ? Math.min(n, 3) : Math.max(2, Math.round(ru.f.cols * Math.sqrt(k))), rows = Math.ceil(n / cols);
    // 間距放大，讓排出來的方陣與規則層的隊形一樣大
    const sx = ru.f.cols * ru.f.sx / cols, sz = ru.f.rows * ru.f.sz / rows;
    const vis = { ru, n, cols, rows, sx, sz, per: ru.max / n, sold: [], slots: [], aliveN: n, flags: [], dmgSec: 0, lastTroops: ru.troops };
    for (let i = 0; i < n; i++) {
      const row = Math.floor(i / cols);
      const kind = water ? (ru.type === 'bow' ? 'nu' : ru.type === 'spear' && i % 3 ? 'ji' : 'dao') : ru.type === 'cav' ? 'cav' : ru.type === 'bow' ? 'nu' : ru.type === 'siege' ? 'siege' : row === 0 ? 'dao' : 'ji';
      const s = { vis, kind, slot: i, side: ru.side, x: 0, z: 0, yaw: 0, ph: hash(ru.id, i) * 6.28, jx: (hash(ru.id, i, 1) - 0.5) * 0.35, jz: (hash(ru.id, i, 2) - 0.5) * 0.35, dead: false, dieT: -1, sc: 0.92 + hash(ru.id, i, 4) * 0.16, rot: 0, y: 0, pose: 0, lunge: hash(ru.id, i, 3) };
      vis.sold.push(s); V.sprites.push(s);
    }
    if (water) {
      // 戰船：每條船載一樣多的兵
      const col = '#' + V.team[ru.side].getHexString();
      vis.perShip = n / S.n;
      vis.ships = Array.from({ length: S.n }, () => {
        if (PAINTED_SHIPS()) {
          // 手繪戰船：一條船一張立繪；船上的兵已畫在圖裡，就不另外畫兵
          const spr = { kind: 'ship' + ru.type, pose: 0, x: ru.x, z: ru.z, yaw: ru.face, sc: 1, y: 0, rot: 0, fi: 0, dead: false, dieT: -1, vis, side: ru.side, noShadow: true };
          V.sprites.push(spr);
          return { spr, x: ru.x, z: ru.z, yaw: ru.face, sink: 0 };
        }
        const mesh = makeShip(ru.type, col); V.three.scene.add(mesh); return { mesh, x: ru.x, z: ru.z, yaw: ru.face, sink: 0 };
      });
      vis.ships.forEach((sh, j) => { const l = shipLocal(vis, j), fx = Math.cos(ru.face), fz = Math.sin(ru.face); sh.x = ru.x + fx * l.fwd - fz * l.lat; sh.z = ru.z + fz * l.fwd + fx * l.lat; });
    }
    // 主將比士兵大一號（無雙風的武將），船上另外設
    vis.gen = ru.genId ? { kind: water ? 'dao' : 'gen', x: 0, z: 0, yaw: 0, ph: 0, sc: art.u3d && !water ? 1.3 : 1, dead: false, dieT: -1, rot: 0, y: 0, pose: 0, lead: true, vis, side: ru.side } : null;
    if (vis.gen) V.sprites.push(vis.gen);
    vis.flags = banners(ru);
    V.vis.push(vis);
    placeInit(vis);
  }
  // 陸上的步兵（戟、刀）改畫 3D 模型
  const n3 = {};
  if (art.u3d) for (const s of V.sprites) if (art.u3d[s.kind] && !(s.vis && s.vis.ships)) { s.is3d = s.kind; n3[s.kind] = (n3[s.kind] || 0) + 1; }
  V.sprites.push(...treeSprites(rb.b));
  // 城門與雲梯車立繪（不動的物件，不畫腳下陰影）
  if (V.paintedCity && V.gateVis) {
    V.gateSpr = V.gateVis.map(gv => ({ kind: 'gate', pose: 0, x: RT.WALL.x0 - 0.4, z: gv.gt.z, yaw: 0, sc: 1, y: -0.3, rot: 0, fi: 0, dead: false, still: true, flip: false, noShadow: true, gt: gv.gt }));
    V.sprites.push(...V.gateSpr);
  }
  if (rb.siege && RT_ART['rt-ladder']) { V.ladSpr = Array.from({ length: 10 }, () => ({ kind: 'ladder', pose: 0, x: 0, z: 0, yaw: 0, sc: 0, y: 0, rot: 0, fi: 0, dead: false, still: false, noShadow: true })); V.sprites.push(...V.ladSpr); }
  const N = V.sprites.length, scene = V.three.scene;
  const quad = new THREE.PlaneGeometry(1, 1).translate(0, 0.5, 0);
  const mk = (base, attrs) => { const g = new THREE.InstancedBufferGeometry(); g.index = base.index; g.setAttribute('position', base.attributes.position); g.setAttribute('uv', base.attributes.uv); for (const [k2, n2] of attrs) { const a = new THREE.InstancedBufferAttribute(new Float32Array(N * n2), n2); a.setUsage(THREE.DynamicDrawUsage); g.setAttribute(k2, a); } g.instanceCount = N; return g; };
  const geo = mk(quad, [['iPos', 3], ['iSize', 2], ['iUV', 4], ['iCol', 4], ['iRot', 1]]);
  const fog = scene.fog;
  const mat = new THREE.ShaderMaterial({
    vertexShader: SPRITE_VS, fragmentShader: SPRITE_FS, alphaToCoverage: !COARSE,
    uniforms: { uMap: { value: makeTex(art.atlas) }, uFogColor: { value: fog.color }, uFogNear: { value: fog.near }, uFogFar: { value: fog.far } },
  });
  const mesh = new THREE.Mesh(geo, mat); mesh.frustumCulled = false; scene.add(mesh);
  const sgeo = mk(new THREE.PlaneGeometry(1, 1), [['iPos', 3], ['iSize', 2], ['iTint', 4]]);
  const tint = V.team;
  V.sprites.forEach((s, i) => { const c = s.side && tint[s.side]; sgeo.attributes.iTint.setXYZW(i, c ? c.r : 0, c ? c.g : 0, c ? c.b : 0, c ? 0.75 : 0); });
  const smesh = new THREE.Mesh(sgeo, new THREE.ShaderMaterial({ vertexShader: SHADOW_VS, fragmentShader: SHADOW_FS, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 }));
  smesh.frustumCulled = false; smesh.renderOrder = -1; scene.add(smesh);
  V.spr = { mesh, geo, sgeo, uv: art.uv };
  // 每種 3D 兵一組：近景模型、遠處的減面模型
  V.crowds = Object.entries(n3).map(([k, n]) => {
    const U = art.u3d[k], c = { k, c0: new Crowd(scene, U, n), c1: U.lod1 ? new Crowd(scene, U.lod1, n) : null };
    // 主將：盔纓、披風
    if (k === 'gen') for (const C of [c.c0, c.c1]) if (C) for (const g of heroGear(C.U)) C.addGear(scene, g);
    return c;
  });
  V.crowdOf = Object.fromEntries(V.crowds.map(c => [c.k, c]));
}
const WHITE = new THREE.Color(1, 1, 1);

// 陣中旗幟：主將大纛（姓氏）與兩面隊旗，布面隨風飄動
function banners(ru) {
  const col = V.team ? '#' + V.team[ru.side].getHexString() : E.A.facColor(ru.side === 'A' ? V.rb.b.atk : V.rb.b.def);
  const mk = (w, h, ch) => {
    const c = document.createElement('canvas'); c.width = 64; c.height = 96;
    const g = c.getContext('2d'); g.fillStyle = col; g.fillRect(0, 0, 64, 96);
    g.fillStyle = 'rgba(0,0,0,.25)'; g.fillRect(0, 0, 64, 7); g.fillRect(0, 89, 64, 7);
    // 旗邊火焰齒
    g.fillStyle = 'rgba(255,255,255,.18)'; for (let y = 0; y < 96; y += 12) { g.beginPath(); g.moveTo(64, y); g.lineTo(56, y + 6); g.lineTo(64, y + 12); g.fill(); }
    if (ch) { g.fillStyle = '#f4efe4'; g.font = '900 44px "Noto Serif TC", "Songti TC", serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(ch, 30, 50); }
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
    const geo = new THREE.PlaneGeometry(w, h, 6, 3); geo.translate(w / 2, 0, 0);
    const cloth = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ map: t, side: THREE.FrontSide }));
    // 背面另貼一張左右翻轉的布，字才不會反過來
    const t2 = t.clone(); t2.wrapS = THREE.RepeatWrapping; t2.repeat.x = -1; t2.needsUpdate = true;
    cloth.add(new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ map: t2, side: THREE.BackSide })));
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.06, h + 3.2, 4), new THREE.MeshLambertMaterial({ color: '#3a2a1c' }));
    const grp = new THREE.Group(); pole.position.y = (h + 3.2) / 2; cloth.position.y = 3.2 + h / 2 - 0.2; grp.add(pole, cloth);
    cloth.castShadow = !COARSE;
    grp.userData = { cloth, base: geo.attributes.position.array.slice(), w };
    V.three.scene.add(grp);
    return grp;
  };
  const out = [];
  if (ru.genId) out.push(mk(1.7, 2.5, ru.name[0]));
  out.push(mk(1.1, 1.5, null)); out.push(mk(1.1, 1.5, null));
  return out;
}

// 方陣槽位（隊形座標：fwd 往前、lat 往右），前排在前；陣亡從後排補位
// 在牆頭上只排兩列，沿著城牆拉長
const colsOf = vis => (vis.ru.zone === 'wall' ? Math.max(1, Math.ceil(vis.aliveN / 2)) : vis.cols);
function slotLocal(vis, i) {
  const alive = vis.aliveN, cols = colsOf(vis), wall = cols !== vis.cols, rows = Math.max(1, Math.ceil(alive / cols));
  const sz = wall ? 1.3 : vis.sz, sx = wall ? Math.min(vis.sx, vis.ru.width / cols) : vis.sx;
  const row = Math.floor(i / cols), col = i % cols;
  const inRow = row === rows - 1 ? alive - row * cols : cols;
  const fwd = (rows - 1) * sz / 2 - row * sz;
  const lat = (col - (Math.max(1, inRow) - 1) / 2) * sx;
  return { fwd, lat, row };
}
function placeInit(vis) {
  const ru = vis.ru, fx = Math.cos(ru.face), fz = Math.sin(ru.face);
  for (const s of vis.sold) { const l = slotLocal(vis, s.slot); s.x = ru.x + fx * l.fwd - fz * l.lat + s.jx; s.z = ru.z + fz * l.fwd + fx * l.lat + s.jz; s.yaw = ru.face; }
  if (vis.gen) { const back = -ru.depth / 2 - 1.6; vis.gen.x = ru.x + fx * back; vis.gen.z = ru.z + fz * back; vis.gen.yaw = ru.face; }
}

// 兵力下降時讓士卒倒下：近戰倒前排，中箭著火隨機
function casualties(vis) {
  const ru = vis.ru;
  const target = ru.state === 'dead' ? 0 : Math.ceil(vis.n * Math.max(0, ru.troops) / ru.max - 0.15);
  let k = 0;
  while (vis.aliveN > target && k < (ru.state === 'dead' ? 4 : 2)) {
    const alive = vis.sold.filter(s => !s.dead);
    if (!alive.length) break;
    alive.sort((a, b) => a.slot - b.slot);
    const front = ru.engaged.length && hash(vis.aliveN, ru.id) < 0.8;
    const v = front ? alive[Math.floor(hash(vis.aliveN, ru.id, 5) * Math.min(vis.cols, alive.length))] : alive[Math.floor(hash(vis.aliveN, ru.id, 6) * alive.length)];
    v.dead = true; v.dieT = 0; v.fallYaw = v.yaw; v.fallDir = hash(v.slot, ru.id) < 0.5 ? 1 : -1;
    // 最後一排的人補上空位
    const last = alive[alive.length - 1];
    if (last !== v && last.slot > v.slot) last.slot = v.slot;
    vis.aliveN--;
    k++;
  }
  if (vis.aliveN <= 0 && vis.gen && !vis.gen.dead && ru.state === 'dead') { vis.gen.dead = true; vis.gen.dieT = 0; vis.gen.fallDir = 1; }
}

const M4 = new THREE.Matrix4(), Q4 = new THREE.Quaternion(), EU = new THREE.Euler(0, 0, 0, 'YXZ'), P3 = new THREE.Vector3(), S3 = new THREE.Vector3();
function animSoldiers(dt, simDt, t) {
  for (const vis of V.vis) {
    casualties(vis);
    const ru = vis.ru, fx = Math.cos(ru.face), fz = Math.sin(ru.face);
    const rout = ru.state === 'rout' || ru.state === 'gone', fight = ru.engaged.length > 0 && !rout && ru.conf <= 0;
    const spd = (RT.KINDS[ru.type] || RT.KINDS.spear).speed;
    const foe = fight ? RT.unitById(V.rb, ru.engaged[0]) : null;
    for (const s of vis.sold) {
      if (vis.ships) {
        // 船上的兵跟著船走：位置直接取甲板，倒下的落水沉沒
        if (s.dead) { dieStep(s, dt); if (s.dieT >= 1 && !s.gone) { s.gone = true; s.sc = 0; } continue; }
        const c = crewPos(vis, s, t);
        s.x = c.x; s.z = c.z; s.y = c.y; s.yaw = ru.face;
        if (PAINTED_SHIPS()) { s.sc = 0; continue; }
        if (s.slot / vis.perShip >= Math.ceil(vis.aliveN / vis.perShip)) s.y -= 1;
        const row = Math.floor((s.slot % vis.perShip) / 2);
        s.rot = 0;
        s.pose = fight && (row === 0 || ru.type === 'bow') && hash(Math.floor(t * 2 + s.ph), s.slot) > 0.5 ? 1 : 0;
        if (ru.type === 'bow' && vis.shootT > 0) s.pose = 1;
        animFrame(s, t, false);
        continue;
      }
      if (s.dead) { dieStep(s, dt, simDt); continue; }
      const l = slotLocal(vis, s.slot), row = l.row;
      let tx = ru.x + fx * l.fwd - fz * l.lat + s.jx, tz = ru.z + fz * l.fwd + fx * l.lat + s.jz;
      // 牆頭的兵不要掉出牆外
      if (ru.zone === 'wall') tx = clampN(tx, RT.WALL.x0 + 0.6, RT.WALL.x1 - 0.6);
      // 攀城：前排貼到牆腳、沿雲梯往上爬
      const climbing = ru.climb > 0 && row === 0;
      if (climbing) tx = RT.WALL.x0 - 1.2 - hash(s.slot, ru.id, 12) * 1.2;
      if (rout) { tx += (hash(s.slot, ru.id, 9) - 0.5) * 10 - fx * hash(s.slot, 7) * 6; tz += (hash(s.slot, ru.id, 10) - 0.5) * 10; }
      // 前兩排壓上去接戰
      let lunge = 0;
      if (fight && row <= 1) {
        const ph = t * (ru.type === 'cav' ? 3.2 : 4.2) + s.ph;
        lunge = (Math.sin(ph) * 0.5 + 0.5) * (row === 0 ? 0.7 : 0.35);
        const push = row === 0 ? 1.5 : 0.9;
        tx += fx * (push + lunge); tz += fz * (push + lunge);
        if (foe) { tx += (foe.x - ru.x) * 0.012; tz += (foe.z - ru.z) * 0.012; }
      }
      const dx = tx - s.x, dz = tz - s.z, d = Math.hypot(dx, dz);
      const v = (spd * 1.5 + 1.2) * simDt;
      let moving = false;
      if (d > 0.04) { const st = Math.min(d, v + d * 0.05 * (simDt > 0 ? 1 : 0)); s.x += dx / d * st; s.z += dz / d * st; moving = st > 0.004 && simDt > 0; }
      const wantYaw = rout ? Math.atan2(dz, dx) : d > 1.2 && !fight ? Math.atan2(dz, dx) : ru.face;
      s.yaw += angD(s.yaw, wantYaw) * Math.min(1, dt * 6);
      // 步伐起伏
      if (moving) s.ph += simDt * (ru.type === 'cav' ? 11 : 8) * (rout ? 1.4 : 1);
      // 一張圖的動畫：步伐上下、左右輕搖；接戰時前兩排輪流換成攻擊圖
      s.y = moving ? Math.abs(Math.sin(s.ph)) * (ru.type === 'cav' ? 0.22 : 0.1) : 0;
      if (climbing) s.y = Math.max(0, (ru.climb * 1.15 - hash(s.slot, ru.id, 13) * 0.5)) * (WALL_TOP - V.H.at(s.x, s.z));
      s.rot = moving ? Math.sin(s.ph) * (ru.type === 'cav' ? 0.035 : 0.05) : ru.conf > 0 ? Math.sin(t * 2 + s.ph) * 0.12 : 0;
      s.pose = fight && row <= 1 ? (lunge > (row === 0 ? 0.42 : 0.25) ? 1 : 0) : 0;
      if (fight && row <= 1) s.rot = -lunge * 0.12;
      if (ru.type === 'bow' && vis.shootT > 0) s.pose = 1;
      if (ru.type === 'cav' && ru.run >= 1.2) s.pose = 1;
      s.mv = moving; s.fr = (fight && row <= 1) || (ru.type === 'siege' && ru.batterAt != null && V.rb.t - ru.batterAt < 0.5); s.climb = climbing; s.run = rout || ru.run >= 1.2;
      animFrame(s, t, moving);
    }
    if (vis.shootT > 0) vis.shootT -= simDt;
    // 主將在陣後
    const g = vis.gen;
    if (g && vis.ships && PAINTED_SHIPS()) { g.sc = 0; }
    else if (g && !g.dead && vis.ships) {
      const sh = vis.ships.find(x => !(x.sink > 0)) || vis.ships[0], S = SHIP[ru.type] || SHIP.spear, back = -S.L / 2 + 1.8;
      g.x = sh.x + Math.cos(sh.yaw) * back; g.z = sh.z + Math.sin(sh.yaw) * back; g.y = S.crewY + (ru.type === 'bow' ? 1.6 : 0) + waveY(sh.x, sh.z, t); g.yaw = ru.face; g.sc = 1.15; g.rot = 0;
      g.pose = ru.sigT > 0 || (ru.engaged.length && hash(Math.floor(t * 1.5), ru.id) > 0.6) ? 1 : 0;
      animFrame(g, t, false);
    } else if (g && !g.dead) {
      const back = -ru.depth / 2 - 1.6;
      const tx = ru.x + fx * back, tz = ru.z + fz * back, dx = tx - g.x, dz = tz - g.z, d = Math.hypot(dx, dz);
      if (d > 0.05) { const st = Math.min(d, (spd * 1.6 + 1) * simDt); g.x += dx / d * st; g.z += dz / d * st; if (simDt > 0 && st > 0.01) g.ph += simDt * 9; }
      g.yaw += angD(g.yaw, d > 2 && rout ? Math.atan2(dz, dx) : ru.face) * Math.min(1, dt * 4);
      g.y = Math.abs(Math.sin(g.ph)) * 0.18;
      g.rot = d > 0.05 ? Math.sin(g.ph) * 0.03 : 0;
      g.pose = ru.sigT > 0 || (ru.engaged.length && hash(Math.floor(t * 1.5), ru.id) > 0.6) ? 1 : 0;
      animFrame(g, t, d > 0.05);
      g.mv = d > 0.05 && simDt > 0; g.run = rout; g.fr = false;
    } else if (g) dieStep(g, dt, simDt);
    // 旗幟：在陣後一排，跟著隊形走；潰逃時歪倒
    vis.flags.forEach((f, i) => {
      const back = -ru.depth / 2 - (i === 0 ? 2.8 : 0.8), lat = i === 0 ? 0 : (i === 1 ? -1 : 1) * ru.width * 0.38;
      const x = ru.x + fx * back - fz * lat, z = ru.z + fz * back + fx * lat;
      f.position.x += (x - f.position.x) * Math.min(1, dt * 3); f.position.z += (z - f.position.z) * Math.min(1, dt * 3);
      f.position.y = surf(f.position.x, f.position.z) - 0.1 + (vis.ships ? (SHIP[ru.type] || SHIP.spear).deck : 0);
      if (vis.ships && ru.state === 'dead') f.visible = false;
      f.rotation.y = Math.PI - ru.face + Math.PI / 2 + 0.6;
      const tilt = ru.state === 'dead' ? 1.45 : rout ? 0.5 : 0;
      f.rotation.z += (tilt * (i === 2 ? -1 : 1) - f.rotation.z) * Math.min(1, dt * 2);
      wave(f, t + i * 1.7 + ru.id);
    });
  }
  writeSprites(t);
}
// 寫入立繪：位置、大小（負寬＝左右翻面）、圖集位置、明暗、傾斜
const CR = new THREE.Vector3();
function writeSprites(t) {
  const { geo, sgeo, uv } = V.spr, A = geo.attributes, S2 = sgeo.attributes;
  const cam = V.three.cam; cam.updateMatrixWorld(); CR.setFromMatrixColumn(cam.matrixWorld, 0);
  const CP = cam.position, FAR2 = V.lodFar ?? (COARSE ? 24 : 34) ** 2;
  for (const c of V.crowds) { c.c0.begin(); if (c.c1) c.c1.begin(); }
  V.sprites.forEach((s, i) => {
    if (s.is3d) {
      // 3D 兵：立繪縮成 0，只留腳下陰影；動作交給頂點動畫
      const gy = surf(s.x, s.z), y = gy + (s.climb ? s.y : 0);
      const dk = s.dead ? 0.7 : s.vis && s.vis.ru.conf > 0 ? 0.85 : 1;
      const fade = s.dead ? s.fade ?? 1 : 1, tc = s.side ? V.team[s.side] : null;
      if (s.sc > 0 && fade > 0) {
        const G = V.crowdOf[s.is3d], U = G.c0.U, C = G.c1 && (s.x - CP.x) ** 2 + (s.z - CP.z) ** 2 > FAR2 ? G.c1 : G.c0;
        const ss = s.is3d === 'siege' ? s.sc * 0.75 : s.sc;   // 衝車實際約 6 m，略縮小；3D 時一隊只排一列三輛
        // 陣亡：淡出時順便往地下沉一點
        if (s.dead) C.add(s.x, y - (1 - fade) * 0.25, s.z, s.yaw, ss, 'death', Math.max(0, s.dieT), dk, tc, fade);
        else if (s.fr || s.pose === 1) { const ph = t / clipSec(U, 'attack') + (s.lunge || 0); C.add(s.x, y, s.z, s.yaw, ss, 'attack', ph - Math.floor(ph), dk, tc); }
        else if (s.mv) C.add(s.x, y, s.z, s.yaw, ss, s.run ? 'run' : 'walk', s.ph / (Math.PI * 2) * (s.is3d === 'cav' || s.is3d === 'gen' ? (s.run ? 1 : 0.5) : s.is3d === 'siege' ? 0.3 : s.run ? 0.75 : 1), dk, tc);
        else C.add(s.x, y, s.z, s.yaw, ss, 'idle', t / clipSec(U, 'idle') + (s.lunge || 0), dk, tc);
      }
      A.iSize.setXY(i, 0, 0);
      S2.iPos.setXYZ(i, s.x, gy, s.z);
      const hk = s.is3d === 'cav' || s.is3d === 'gen' ? 1.7 : s.is3d === 'siege' ? 2.2 : 1;
      S2.iSize.setXY(i, s.sc > 0 ? (s.dead ? 1.3 : 0.75) * s.sc * hk * fade : 0, (s.dead ? 1.1 : 0.75) * s.sc * hk * fade);
      if (s.dead && !s.untinted && s.dieT >= 1) { s.untinted = true; S2.iTint.setW(i, 0); S2.iTint.needsUpdate = true; }
      return;
    }
    const name = SPR[s.kind][s.dead ? 2 : s.pose], f = RT_ART[name], uu = uv[name], u = uu[(s.fi || 0) % uu.length];
    // 立繪預設朝右；面向與鏡頭右方相反就翻面
    if (!s.still) { const face = Math.cos(s.yaw) * CR.x + Math.sin(s.yaw) * CR.z; if (Math.abs(face) > 0.2 || s.flip == null) s.flip = face < 0; }
    // 陣亡的立繪：淡出時縮小到看不見
    const sc = s.dead && s.vis && !s.vis.ships ? s.sc * (s.fade ?? 1) : s.sc;
    const gy = s.still ? V.H.at(s.x, s.z) : surf(s.x, s.z), y = gy + s.y;
    A.iPos.setXYZ(i, s.x, y, s.z);
    A.iSize.setXY(i, f.w * sc * (s.flip ? -1 : 1), f.h * sc);
    A.iUV.setXYZW(i, u[0], u[1], u[2], u[3]);
    const dk = s.still ? 0.92 : s.dead ? 0.62 + 0.38 * (1 - Math.min(1, Math.max(0, s.dieT))) : s.vis && s.vis.ru.conf > 0 ? 0.85 : 1;
    A.iCol.setXYZW(i, dk, dk, dk, 1);
    A.iRot.setX(i, s.flip ? -s.rot : s.rot);
    S2.iPos.setXYZ(i, s.x, gy, s.z);
    if (s.noShadow || (s.vis && s.vis.ships)) { S2.iSize.setXY(i, 0, 0); return; }
    S2.iSize.setXY(i, f.w * sc * (s.dead ? 0.9 : s.still ? 0.7 : 0.75), (s.still ? 3 : s.kind === 'cav' || s.kind === 'gen' ? 1.3 : 0.9) * sc);
    if (s.dead && !s.untinted && s.dieT >= 1) { s.untinted = true; S2.iTint.setW(i, 0); S2.iTint.needsUpdate = true; }
  });
  for (const a of [A.iPos, A.iSize, A.iUV, A.iCol, A.iRot, S2.iPos, S2.iSize]) a.needsUpdate = true;
  for (const c of V.crowds) { c.c0.end(t); if (c.c1) c.c1.end(t); }
}
// 有影片抽出的動畫時：行進跟著步伐相位播、攻擊照時間播；動作已在畫裡，就不再用程式上下搖
function animFrame(s, t, moving) {
  const n = RT_ART[SPR[s.kind][s.pose]].n || 1;
  if (n === 1) { s.fi = 0; return; }
  s.y = 0; if (s.pose === 0) s.rot = 0;
  const ph = s.pose === 0 ? (moving ? s.ph / (Math.PI * 2) : 0) : t * 12 / n + (s.lunge || 0);
  s.fi = Math.floor((ph - Math.floor(ph)) * n);
}
// 倒地動作（真實時間）→ 躺 CORPSE_HOLD 秒 → CORPSE_FADE 秒內淡出（戰場時間，暫停時不消失）
const CORPSE_HOLD = 1.4, CORPSE_FADE = 1.1;
function dieStep(s, dt, simDt = dt) {
  s.rot = 0; s.y = 0;
  if (s.dieT < 0) return;
  if (s.dieT < 1) { s.dieT = Math.min(1, s.dieT + dt * 1.8); return; }
  s.lieT = (s.lieT || 0) + simDt;
  s.fade = clampN(1 - (s.lieT - CORPSE_HOLD) / CORPSE_FADE, 0, 1);
}
const angD = (a, b) => { let d = b - a; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI; return d; };
function wave(f, t) {
  const { cloth, base, w } = f.userData, a = cloth.geometry.attributes.position;
  for (let i = 0; i < a.count; i++) { const x = base[i * 3], y = base[i * 3 + 1]; a.setZ(i, Math.sin(t * 4.2 + x * 2.4 + y * 0.6) * 0.18 * (x / w)); a.setY(i, y - (x / w) * 0.15); }
  a.needsUpdate = true;
}

// ---------- 特效 ----------
class Particles {
  constructor(scene, max, add) {
    this.max = max; this.n = 0; this.i = 0;
    const g = new THREE.BufferGeometry();
    this.pos = new Float32Array(max * 3); this.col = new Float32Array(max * 3); this.al = new Float32Array(max); this.sz = new Float32Array(max);
    this.vel = new Float32Array(max * 3); this.life = new Float32Array(max); this.age = new Float32Array(max); this.grow = new Float32Array(max); this.a0 = new Float32Array(max);
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3)); g.setAttribute('aCol', new THREE.BufferAttribute(this.col, 3));
    g.setAttribute('aAl', new THREE.BufferAttribute(this.al, 1)); g.setAttribute('aSz', new THREE.BufferAttribute(this.sz, 1));
    const m = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: add ? THREE.AdditiveBlending : THREE.NormalBlending,
      uniforms: { uScale: { value: 400 } },
      vertexShader: `attribute vec3 aCol; attribute float aAl; attribute float aSz; varying vec3 vC; varying float vA; uniform float uScale;
        void main(){ vC=aCol; vA=aAl; vec4 mv=modelViewMatrix*vec4(position,1.0); gl_Position=projectionMatrix*mv; gl_PointSize=aAl>0.002?aSz*uScale/(-mv.z):0.0; }`,
      fragmentShader: `varying vec3 vC; varying float vA; void main(){ vec2 p=gl_PointCoord-.5; float d=dot(p,p)*4.0; if(d>1.0) discard; gl_FragColor=vec4(vC, vA*(1.0-d)*(1.0-d)); }`,
    });
    this.pts = new THREE.Points(g, m); this.pts.frustumCulled = false; scene.add(this.pts); this.mat = m;
  }
  emit(x, y, z, vx, vy, vz, life, size, grow, col, a) {
    const i = this.i; this.i = (this.i + 1) % this.max;
    this.pos.set([x, y, z], i * 3); this.vel.set([vx, vy, vz], i * 3); this.col.set([col.r, col.g, col.b], i * 3);
    this.life[i] = life; this.age[i] = 0; this.sz[i] = size; this.grow[i] = grow; this.a0[i] = a; this.al[i] = a;
  }
  update(dt) {
    for (let i = 0; i < this.max; i++) {
      if (this.age[i] >= this.life[i]) { this.al[i] = 0; continue; }
      this.age[i] += dt;
      const k = this.age[i] / this.life[i];
      this.pos[i * 3] += this.vel[i * 3] * dt; this.pos[i * 3 + 1] += this.vel[i * 3 + 1] * dt; this.pos[i * 3 + 2] += this.vel[i * 3 + 2] * dt;
      this.vel[i * 3] *= 0.98; this.vel[i * 3 + 2] *= 0.98;
      this.sz[i] += this.grow[i] * dt;
      this.al[i] = this.a0[i] * (k < 0.15 ? k / 0.15 : 1 - (k - 0.15) / 0.85);
    }
    const g = this.pts.geometry;
    g.attributes.position.needsUpdate = g.attributes.aAl.needsUpdate = g.attributes.aSz.needsUpdate = g.attributes.aCol.needsUpdate = true;
  }
}
const DUST = new THREE.Color('#b8a27c'), DUST2 = new THREE.Color('#9c8866'), SMOKE = new THREE.Color('#3b3632'), FLAME = new THREE.Color('#ff7a26'), FLAME2 = new THREE.Color('#ffc04a'), GLOW = new THREE.Color('#ffd98a');

function arrows(scene) {
  const geo = new THREE.BoxGeometry(0.022, 0.022, 0.7);
  const mesh = new THREE.InstancedMesh(geo, new THREE.MeshBasicMaterial({ color: '#2a2118' }), 420);
  mesh.frustumCulled = false; mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage); scene.add(mesh);
  const list = [];
  for (let i = 0; i < 420; i++) { list.push({ on: false }); mesh.setMatrixAt(i, HIDE); }
  return { mesh, list, i: 0 };
}
const HIDE = new THREE.Matrix4().makeScale(0, 0, 0);
function volley(ev) {
  const a = V.vis.find(v => v.ru.id === ev.id), e = RT.unitById(V.rb, ev.tid);
  if (!a || !e) return;
  a.shootT = 0.6;
  const shooters = a.sold.filter(s => !s.dead);
  const n = Math.min(COARSE ? 10 : 18, shooters.length);
  const fx = Math.cos(e.face), fz = Math.sin(e.face);
  for (let k = 0; k < n; k++) {
    const s = shooters[Math.floor(Math.random() * shooters.length)];
    const fw = (Math.random() - 0.5) * e.depth, lt = (Math.random() - 0.5) * e.width;
    const A = V.fx.arrows, ar = A.list[A.i]; A.i = (A.i + 1) % A.list.length;
    Object.assign(ar, { on: true, x0: s.x, y0: surf(s.x, s.z) + 0.9, z0: s.z, x1: e.x + fx * fw - fz * lt, z1: e.z + fz * fw + fx * lt, t0: V.rb.t + Math.random() * 0.25, dur: ev.flight * (0.9 + Math.random() * 0.15), stick: 0 });
    ar.y1 = surf(ar.x1, ar.z1) + 0.1; ar.h = Math.hypot(ar.x1 - ar.x0, ar.z1 - ar.z0) * 0.16 + 2;
  }
  AU.sfx('arrow');
}
const AQ = new THREE.Quaternion(), AV = new THREE.Vector3(), AF = new THREE.Vector3(0, 0, 1);
function animArrows(dt) {
  const A = V.fx.arrows;
  for (let i = 0; i < A.list.length; i++) {
    const ar = A.list[i];
    if (!ar.on) continue;
    const k = (V.rb.t - ar.t0) / ar.dur;
    if (k < 0) { A.mesh.setMatrixAt(i, HIDE); continue; }
    if (k >= 1) {
      ar.stick += dt;
      if (ar.stick > 1.6) { ar.on = false; A.mesh.setMatrixAt(i, HIDE); continue; }
      if (ar.stick === dt && Math.random() < 0.2) V.fx.dust.emit(ar.x1, ar.y1, ar.z1, 0, 0.4, 0, 0.7, 0.5, 0.6, DUST, 0.35);
      continue;
    }
    const x = ar.x0 + (ar.x1 - ar.x0) * k, z = ar.z0 + (ar.z1 - ar.z0) * k, y = ar.y0 + (ar.y1 - ar.y0) * k + ar.h * 4 * k * (1 - k);
    // 太靠近鏡頭的箭不畫，免得變成一根大黑棍
    if (V.three.cam.position.distanceToSquared(P3.set(x, y, z)) < 100) { A.mesh.setMatrixAt(i, HIDE); continue; }
    AV.set(ar.x1 - ar.x0, (ar.y1 - ar.y0) + ar.h * 4 * (1 - 2 * k), ar.z1 - ar.z0).normalize();
    AQ.setFromUnitVectors(AF, AV);
    M4.compose(P3.set(x, y, z), AQ, S3.set(1, 1, 1));
    A.mesh.setMatrixAt(i, M4);
  }
  A.mesh.instanceMatrix.needsUpdate = true;
}
// 每幀要發幾顆粒子：小數部分用機率補，幀率高低發出的總量都一樣
const nEmit = x => Math.floor(x + Math.random());
function emitFx(simDt, dt) {
  const D = V.fx.dust, F = V.fx.fire, t = performance.now() / 1000;
  if (simDt > 0) for (const vis of V.vis) {
    const ru = vis.ru;
    if (ru.state === 'dead' || ru.state === 'gone') continue;
    // 行軍揚塵：騎兵最多
    if (ru.moving && !V.rb.water) {
      const rate = (ru.type === 'cav' ? 26 : 7) * simDt * (COARSE ? 0.5 : 1);
      for (let k = 0, kn = nEmit(rate); k < kn; k++) {
        const s = vis.sold[Math.floor(Math.random() * vis.sold.length)];
        if (s.dead) continue;
        D.emit(s.x + (Math.random() - 0.5), V.H.at(s.x, s.z) + 0.2, s.z + (Math.random() - 0.5), (Math.random() - 0.5) * 0.6, 0.5 + Math.random() * 0.5, (Math.random() - 0.5) * 0.6, 1.6 + Math.random() * 1.4, ru.type === 'cav' ? 1.6 : 1.0, 1.4, Math.random() < 0.5 ? DUST : DUST2, ru.type === 'cav' ? 0.42 : 0.3);
      }
    }
    // 交鋒處塵煙翻滾
    if (ru.engaged.length && ru.state !== 'rout') {
      const fx = Math.cos(ru.face), fz = Math.sin(ru.face);
      for (let k = 0, kn = nEmit((COARSE ? 2 : 4) * simDt * 10 * 0.6); k < kn; k++) {
        const lt = (Math.random() - 0.5) * ru.width, x = ru.x + fx * ru.depth / 2 - fz * lt, z = ru.z + fz * ru.depth / 2 + fx * lt;
        D.emit(x, surf(x, z) + 0.3, z, (Math.random() - 0.5) * 1.2, 0.7 + Math.random(), (Math.random() - 0.5) * 1.2, 2 + Math.random() * 1.5, 1.4, 1.8, Math.random() < 0.5 ? DUST : DUST2, 0.32);
      }
    }
  }
  // 火計：火舌、火星、黑煙
  const fires = V.rb.fires;
  fires.forEach((f, i) => {
    const rate = (COARSE ? 14 : 30) * Math.max(simDt, dt * 0.2) * 10 * 0.3;
    for (let k = 0, kn = nEmit(rate); k < kn; k++) {
      const a = Math.random() * 6.28, r = Math.sqrt(Math.random()) * f.r, x = f.x + Math.cos(a) * r, z = f.z + Math.sin(a) * r, y = surf(x, z);
      F.emit(x, y + 0.3, z, (Math.random() - 0.5) * 0.5, 2 + Math.random() * 2.5, (Math.random() - 0.5) * 0.5, 0.6 + Math.random() * 0.6, 1.6 + Math.random() * 1.2, -1.2, Math.random() < 0.6 ? FLAME : FLAME2, 0.75);
      if (Math.random() < 0.35) D.emit(x, y + 2.5, z, 0.6, 2.2 + Math.random(), 0.2, 3.5 + Math.random() * 2, 2.2, 2.6, SMOKE, 0.38);
    }
    const L = V.fireLights[i];
    if (L) { L.position.set(f.x, surf(f.x, f.z) + 4, f.z); L.intensity = 60 + Math.sin(t * 17 + i) * 18 + Math.random() * 15; }
    if (!f.scorched) { f.scorched = true; scorch(f); }
  });
  V.fireLights.forEach((L, i) => { if (i >= fires.length) L.intensity = 0; });
}
function scorch(f) {
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const g = c.getContext('2d'), gr = g.createRadialGradient(32, 32, 4, 32, 32, 32);
  gr.addColorStop(0, 'rgba(20,14,10,.75)'); gr.addColorStop(1, 'rgba(20,14,10,0)'); g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
  const m = new THREE.Mesh(new THREE.CircleGeometry(f.r * 1.15, 24).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(c), transparent: true, depthWrite: false }));
  m.position.set(f.x, V.H.at(f.x, f.z) + 0.15, f.z); V.three.scene.add(m);
}
function burst(x, z, n, col = DUST, size = 1.8, a = 0.5) {
  for (let k = 0; k < n; k++) V.fx.dust.emit(x + (Math.random() - 0.5) * 4, V.H.at(x, z) + 0.4, z + (Math.random() - 0.5) * 4, (Math.random() - 0.5) * 4, 1 + Math.random() * 2, (Math.random() - 0.5) * 4, 1.5 + Math.random(), size, 2.2, col, a);
}

function selRing(scene, col) {
  const m = new THREE.Mesh(new THREE.RingGeometry(0.92, 1, 48).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.85, depthWrite: false }));
  m.visible = false; m.renderOrder = 2; scene.add(m); return m;
}
function orderLine(scene) {
  const g = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()]);
  const l = new THREE.Line(g, new THREE.LineDashedMaterial({ color: '#9cc3ff', dashSize: 1.2, gapSize: 0.8, transparent: true, opacity: 0.8 }));
  l.visible = false; scene.add(l); return l;
}
function rings() {
  const ru = V.sel && RT.unitById(V.rb, V.sel);
  const place = (m, u, pad) => { m.visible = true; m.position.set(u.x, surf(u.x, u.z) + 0.25, u.z); const r = Math.hypot(u.width, u.depth) / 2 + pad; m.scale.set(r, 1, r); };
  if (ru && RT.fighting(ru)) {
    place(V.ring, ru, 1.2);
    const o = ru.order, tgt = o.k === 'atk' ? RT.unitById(V.rb, o.id) : null;
    if (tgt && RT.fighting(tgt)) place(V.tring, tgt, 1); else V.tring.visible = false;
    const to = tgt ? tgt : o.k === 'move' ? o : null;
    if (to) {
      const p = V.line.geometry.attributes.position;
      p.setXYZ(0, ru.x, surf(ru.x, ru.z) + 0.5, ru.z); p.setXYZ(1, to.x, surf(to.x, to.z) + 0.5, to.z); p.needsUpdate = true;
      V.line.computeLineDistances(); V.line.visible = true;
    } else V.line.visible = false;
  } else { V.ring.visible = V.tring.visible = V.line.visible = false; }
  if (V.marker.visible) { V.marker.userData.t += 0.016; const k = V.marker.userData.t; V.marker.scale.setScalar(1.5 + k * 6); V.marker.material.opacity = Math.max(0, 0.9 - k * 1.4); if (k > 0.65) V.marker.visible = false; }
}

// ---------- 鏡頭與操作 ----------
function camApply(dt) {
  const c = V.camS, T2 = V.focus || V.camT, k = Math.min(1, dt * (V.focus ? 2.4 : 2.0));
  for (const key of ['tx', 'tz', 'pitch', 'dist']) c[key] += (T2[key] - c[key]) * k;
  c.yaw += angD(c.yaw, T2.yaw) * k;
  c.pitch = clampN(c.pitch, 0.14, 0.9);
  const cam = V.three.cam, ty = V.H.at(c.tx, c.tz);
  const sh = V.shake > 0 ? (Math.random() - 0.5) * V.shake : 0;
  cam.position.set(c.tx + Math.sin(c.yaw) * Math.cos(c.pitch) * c.dist + sh, ty + Math.sin(c.pitch) * c.dist + sh, c.tz + Math.cos(c.yaw) * Math.cos(c.pitch) * c.dist);
  cam.lookAt(c.tx, ty + 1.5, c.tz);
  // 遠景幕跟著鏡頭：圓心在鏡頭底下，畫的地平線（圖高一半）對齊鏡頭高度
  const bg = V.bgMesh; bg.position.set(cam.position.x, cam.position.y - bg.userData.h * 0.06, cam.position.z); bg.rotation.y = c.yaw;
  V.shake = Math.max(0, V.shake - dt * 3);
  const sun = V.three.sun; sun.target.position.set(c.tx * 0.5, 0, c.tz * 0.5); sun.position.set(c.tx * 0.5 - 60, 90, c.tz * 0.5 + 50);
  V.fx.dust.mat.uniforms.uScale.value = V.fx.fire.mat.uniforms.uScale.value = V.three.renderer.domElement.height * 0.6;
}
const RAY = new THREE.Raycaster(), NDC = new THREE.Vector2(), PLANE = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), HIT = new THREE.Vector3();
const clampYaw = y => V.yaw0 + clampN(angD(V.yaw0, y), -YAW_RANGE, YAW_RANGE);
function groundAt(cx, cy) {
  const r = V.three.renderer.domElement.getBoundingClientRect();
  NDC.set((cx - r.left) / r.width * 2 - 1, -((cy - r.top) / r.height) * 2 + 1);
  RAY.setFromCamera(NDC, V.three.cam);
  // 點在城牆上：取牆頭的點（點牆頭＝上城、點牆上的部隊）
  if (V.city) { const h = RAY.intersectObject(V.city, true)[0]; if (h && h.point.x > RT.WALL.x0 - 1 && h.point.x < RT.WALL.x1 + 1) return { x: RT.WALL.xc, z: h.point.z }; }
  PLANE.constant = -V.H.at(V.camS.tx, V.camS.tz);
  return RAY.ray.intersectPlane(PLANE, HIT) ? { x: HIT.x, z: HIT.z } : null;
}
function unitAtPoint(p) {
  let best = null, bd = 1e9;
  for (const ru of V.rb.units) {
    if (ru.state === 'dead' || ru.state === 'gone') continue;
    const dx = p.x - ru.x, dz = p.z - ru.z, fx = Math.cos(ru.face), fz = Math.sin(ru.face);
    const fw = Math.abs(dx * fx + dz * fz), lt = Math.abs(-dx * fz + dz * fx);
    if (fw <= ru.depth / 2 + 2.5 && lt <= ru.width / 2 + 2.5) { const d = Math.hypot(dx, dz); if (d < bd) { bd = d; best = ru; } }
  }
  return best;
}
function input(cv) {
  const P = new Map();
  let drag = null, pinch = null;
  cv.addEventListener('pointerdown', e => {
    cv.setPointerCapture(e.pointerId);
    P.set(e.pointerId, { x: e.clientX, y: e.clientY, x0: e.clientX, y0: e.clientY, b: e.button });
    if (P.size === 1) drag = { moved: false, g: groundAt(e.clientX, e.clientY), rot: e.button === 2 };
    if (P.size === 2) { const [a, b] = [...P.values()]; pinch = { d: Math.hypot(a.x - b.x, a.y - b.y), ang: Math.atan2(b.y - a.y, b.x - a.x), dist: V.camT.dist, yaw: V.camT.yaw }; drag = null; }
  });
  cv.addEventListener('pointermove', e => {
    const p = P.get(e.pointerId); if (!p) return;
    p.x = e.clientX; p.y = e.clientY;
    if (pinch && P.size >= 2) {
      const [a, b] = [...P.values()];
      const d = Math.hypot(a.x - b.x, a.y - b.y), ang = Math.atan2(b.y - a.y, b.x - a.x);
      V.camT.dist = clampN(pinch.dist * pinch.d / Math.max(20, d), 22, 170);
      V.camT.yaw = clampYaw(pinch.yaw - (ang - pinch.ang));
      V.focus = null;
      return;
    }
    if (!drag) return;
    if (Math.hypot(p.x - p.x0, p.y - p.y0) > 8) drag.moved = true;
    if (!drag.moved) return;
    V.focus = null;
    if (drag.rot) { V.camT.yaw = clampYaw(V.camT.yaw - e.movementX * 0.004); V.camT.pitch = clampN(V.camT.pitch + e.movementY * 0.004, 0.14, 0.9); V.camS.yaw = V.camT.yaw; V.camS.pitch = V.camT.pitch; return; }
    const g = groundAt(e.clientX, e.clientY);
    if (g && drag.g) {
      V.camT.tx = clampN(V.camT.tx - (g.x - drag.g.x), -RT.HALF_X - 10, RT.HALF_X + 10); V.camT.tz = clampN(V.camT.tz - (g.z - drag.g.z), -RT.HALF_Z - 10, RT.HALF_Z + 10);
      V.camS.tx = V.camT.tx; V.camS.tz = V.camT.tz; V.panAt = performance.now();
      camApply(0);
    }
  });
  const up = e => {
    const p = P.get(e.pointerId);
    P.delete(e.pointerId);
    if (P.size < 2) pinch = null;
    if (p && drag && !drag.moved && P.size === 0 && e.type === 'pointerup') tap(e.clientX, e.clientY, p.b === 2);
    if (P.size === 0) drag = null;
  };
  cv.addEventListener('pointerup', up); cv.addEventListener('pointercancel', up);
  cv.addEventListener('contextmenu', e => e.preventDefault());
  cv.addEventListener('wheel', e => { e.preventDefault(); V.focus = null; V.camT.dist = clampN(V.camT.dist * (1 + Math.sign(e.deltaY) * 0.12), 22, 170); }, { passive: false });
  V.key = e => {
    if (!V || !$('screen-rt').classList.contains('active')) return;
    if (e.key === ' ') { e.preventDefault(); togglePause(); }
    else if (e.key >= '1' && e.key <= '3') setSpeed(+e.key);
    else if (e.key === 'Escape') { V.mode = null; V.sel = null; drawCmd(); }
  };
  addEventListener('keydown', V.key);
}
function tap(cx, cy, right) {
  if (V.ended) return;
  const p = groundAt(cx, cy);
  if (!p) return;
  const hit = pickUnit(cx, cy) || unitAtPoint(p), me = V.sel && RT.unitById(V.rb, V.sel);
  if (V.mode && me) {
    const mode = V.mode; V.mode = null;
    if (mode === 'confuse') { if (hit && hit.side !== V.mySide) castTac(me, 'confuse', { id: hit.id, x: hit.x, z: hit.z }); else hint('混亂要點選敵隊'); }
    else if (mode === 'fire') castTac(me, 'fire', hit && hit.side !== V.mySide ? { x: hit.x, z: hit.z } : p);
    drawCmd(); return;
  }
  if (hit && hit.side === V.mySide && RT.fighting(hit) && !right) { select(hit.id); return; }
  if (me && RT.fighting(me)) {
    if (hit && hit.side !== V.mySide) { RT.command(V.rb, me.id, { k: 'atk', id: hit.id }); AU.sfx('drum'); flashMarker(hit.x, hit.z, '#ff6a4a'); }
    else { RT.command(V.rb, me.id, { k: 'move', x: p.x, z: p.z }); AU.sfx('click'); flashMarker(p.x, p.z, '#cfe3ff'); }
    drawCmd(); return;
  }
  if (hit && hit.side !== V.mySide) hint(`${hit.name}隊・${TYPE_NAME[hit.type]} ${Math.round(hit.troops)}・士氣 ${Math.round(hit.morale)}`);
  select(null);
}
// 用畫面座標挑部隊：點到名牌、或點在部隊附近（手指粗，手機放寬）都算點到。
// 只用地面交點會漏掉：點在騎兵身上時，射線落到部隊後方的地面
function pickUnit(cx, cy) {
  const r = V.three.renderer.domElement.getBoundingClientRect(), cam = V.three.cam;
  for (const ru of V.rb.units) {
    const el = V.plq[ru.id]; if (!el || el.style.display === 'none' || ru.state === 'dead' || ru.state === 'gone') continue;
    const b = el.getBoundingClientRect(); if (cx >= b.left - 4 && cx <= b.right + 4 && cy >= b.top - 4 && cy <= b.bottom + 4) return ru;
  }
  let best = null, bd = 1e9;
  const pxPerM = r.height / (2 * Math.tan(cam.fov * Math.PI / 360));
  for (const ru of V.rb.units) {
    if (ru.state === 'dead' || ru.state === 'gone') continue;
    PV.set(ru.x, surf(ru.x, ru.z) + 1.2, ru.z).applyMatrix4(cam.matrixWorldInverse);
    const depth = -PV.z; if (depth <= 0) continue;
    PV.applyMatrix4(cam.projectionMatrix);
    const sx = r.left + (PV.x * 0.5 + 0.5) * r.width, sy = r.top + (-PV.y * 0.5 + 0.5) * r.height, d = Math.hypot(sx - cx, sy - cy);
    const reach = Math.max(COARSE ? 34 : 22, Math.max(ru.width, ru.depth) / 2 * pxPerM / depth * 0.85);
    if (d < reach && d < bd) { bd = d; best = ru; }
  }
  return best;
}
function flashMarker(x, z, col) { V.marker.material.color.set(col); V.marker.position.set(x, V.H.at(x, z) + 0.3, z); V.marker.visible = true; V.marker.userData.t = 0; }
function castTac(me, kind, at) {
  if (!RT.canTactic(V.rb, me, kind, at)) { hint(at ? '距離太遠' : '氣力不足'); return; }
  const r = RT.useTactic(V.rb, me.id, kind, at);
  if (!r) hint('無法施放');
}
function select(id) { V.sel = id; V.mode = null; drawCmd(); drawCards(); }
function onResize() {
  if (!V || !V.three) return;
  const w = $('rt-wrap').clientWidth, h = $('rt-wrap').clientHeight;
  if (!w || !h) return;
  V.three.renderer.setSize(w, h, false);
  V.three.cam.aspect = w / h; V.three.cam.updateProjectionMatrix(); V.vw = w; V.vh = h;
  // 直式手機：鏡頭拉遠一點才看得到兩軍
  V.portrait = h > w;
}

// ---------- 介面 ----------
function hud(plan) {
  const b = V.rb.b;
  $('rt-top').innerHTML = `<div class="rt-title">${E.esc(V.rb.siege ? `攻城・${b.cityName}` : V.rb.water ? `水戰・${b.cityName}・${V.rb.wind.name}${V.rb.wind.str > 1 ? '急' : ''}` : `${b.ambush ? '伏擊' : '野戰'}・${b.kind}・${b.cityName}`)}</div>
    <div class="rt-bal"><span class="rt-fa" id="rt-fa"></span><div class="rt-barw"><i id="rt-ba"></i><i id="rt-bd"></i></div><span class="rt-fd" id="rt-fd"></span></div>
    <div class="rt-clock" id="rt-clock"></div>`;
  $('rt-ctl').innerHTML = `<button class="btn rt-play red" data-a="play">▶ 開戰</button>
    <span class="seg rt-spd">${SPEEDS.map(s => `<button class="btn small" data-a="spd" data-v="${s}">${s}×</button>`).join('')}</span>
    <button class="btn small" data-a="rush" title="全軍向最近的敵隊進攻">全軍突擊</button>
    <button class="btn small" data-a="auto" title="交給 AI 指揮我軍">委任</button>
    <button class="btn small danger" data-a="flee">撤退</button>`;
  $('rt-ctl').addEventListener('click', e => {
    const el = e.target.closest('[data-a]'); if (!el || V.ended) return;
    const a = el.dataset.a;
    if (a === 'play') togglePause();
    if (a === 'spd') setSpeed(+el.dataset.v);
    if (a === 'rush') { for (const ru of RT.live(V.rb, V.mySide)) { const t = RT.live(V.rb, V.mySide === 'A' ? 'D' : 'A').sort((x, y) => Math.hypot(x.x - ru.x, x.z - ru.z) - Math.hypot(y.x - ru.x, y.z - ru.z))[0]; if (t) RT.order(V.rb, ru.id, { k: 'atk', id: t.id }); } AU.sfx('march'); if (V.paused) togglePause(); }
    if (a === 'auto') { V.rb.auto[V.mySide] = !V.rb.auto[V.mySide]; el.classList.toggle('sel', V.rb.auto[V.mySide]); hint(V.rb.auto[V.mySide] ? '我軍交給 AI 指揮，再按一次收回' : '收回指揮權'); if (V.paused && V.rb.auto[V.mySide]) togglePause(); }
    if (a === 'flee') E.choose('全軍撤退？', '<p>撤退即判定敗北，各隊依目前兵力退回。</p>', [{ label: '撤退', cls: 'danger' }], { closable: true }).then(k => { if (k === 0) RT.retreat(V.rb, V.mySide); });
  });
  $('rt-cmd').addEventListener('click', e => {
    const el = e.target.closest('[data-a]'); if (!el || V.ended || el.disabled) return;
    const me = V.sel && RT.unitById(V.rb, V.sel); if (!me) return;
    const a = el.dataset.a;
    if (a === 'sig') { RT.useSig(V.rb, me.id); }
    else if (a === 'rouse' || a === 'rocks') castTac(me, a);
    else if (a === 'fire' || a === 'confuse') { V.mode = V.mode === a ? null : a; hint(V.mode ? (a === 'fire' ? '點選要放火的地點或敵隊' : '點選要擾亂的敵隊') : ''); }
    else if (a === 'free') { RT.release(V.rb, me.id); hint(`${me.name}隊自由作戰，會自己找敵人打`); }
    else if (a === 'hold') { RT.command(V.rb, me.id, { k: 'hold' }); hint(`${me.name}隊原地固守，不會自己出擊`); }
    else if (a === 'desel') select(null);
    drawCmd();
  });
  $('rt-cards').addEventListener('click', e => {
    const el = e.target.closest('[data-id]'); if (!el) return;
    const id = +el.dataset.id, ru = RT.unitById(V.rb, id);
    if (!ru || !RT.fighting(ru)) return;
    if (V.sel === id) { V.camT.tx = ru.x; V.camT.tz = ru.z; V.focus = null; V.panAt = performance.now(); }
    select(id);
  });
  // 頭像牌
  const plq = $('rt-plq');
  plq.innerHTML = V.rb.units.map(ru => {
    const g = ru.genId ? E.R.gen(E.S, ru.genId) : null;
    return `<div class="rtp ${ru.side === V.mySide ? 'me' : 'foe'}" id="rtp-${ru.id}" data-id="${ru.id}" style="--fc:${E.A.facColor(ru.side === 'A' ? b.atk : b.def)}">
      ${g ? `<img src="${E.portraitSrc(g)}" alt="">` : ''}<div class="rtp-t"><b>${E.esc(ru.name)}</b><span class="rtp-s"></span></div><div class="rtp-bars"><i class="tb"></i><i class="mb"></i></div></div>`;
  }).join('');
  plq.addEventListener('click', e => {
    const el = e.target.closest('.rtp'); if (!el || V.ended) return;
    const ru = RT.unitById(V.rb, +el.dataset.id); if (!ru || !RT.fighting(ru)) return;
    const me = V.sel && RT.unitById(V.rb, V.sel);
    if (ru.side === V.mySide) { if (V.mode) { tap0(ru); return; } select(ru.id); }
    else if (me && V.mode) tap0(ru);
    else if (me) { RT.command(V.rb, me.id, { k: 'atk', id: ru.id }); AU.sfx('drum'); flashMarker(ru.x, ru.z, '#ff6a4a'); drawCmd(); }
  });
  V.plq = Object.fromEntries(V.rb.units.map(ru => [ru.id, $('rtp-' + ru.id)]));
  drawCards(); drawCmd(); drawSpeed();
  hint('佈陣：點選我軍部隊，再點地面移動、點敵隊進攻。準備好就按「開戰」');
}
function tap0(ru) { const me = RT.unitById(V.rb, V.sel); const mode = V.mode; V.mode = null; if (mode === 'confuse' && ru.side !== V.mySide) castTac(me, 'confuse', { id: ru.id, x: ru.x, z: ru.z }); else if (mode === 'fire') castTac(me, 'fire', { x: ru.x, z: ru.z }); drawCmd(); }
function togglePause() {
  if (V.ended) return;
  V.paused = !V.paused;
  if (!V.started && !V.paused) { V.started = true; AU.sfx('march'); banner('進軍！'); }
  const el = document.querySelector('#rt-ctl .rt-play');
  if (el) { el.textContent = V.paused ? '▶ 繼續' : '⏸ 暫停'; el.classList.toggle('red', V.paused); }
  $('screen-rt').classList.toggle('paused', V.paused);
}
function setSpeed(s) { V.speed = s; drawSpeed(); }
function drawSpeed() { document.querySelectorAll('#rt-ctl [data-a="spd"]').forEach(b => b.classList.toggle('sel', +b.dataset.v === V.speed)); }
function stateTag(ru) {
  if (ru.state === 'dead') return '<em class="x">覆沒</em>';
  if (ru.state === 'gone') return '<em class="x">退走</em>';
  if (ru.state === 'rout') return '<em class="r">潰逃</em>';
  if (ru.conf > 0) return '<em class="c">混亂</em>';
  if (ru.sigT > 0) return '<em class="s">必殺</em>';
  if (ru.engaged.length) return '<em class="f">交戰</em>';
  if (ru.moving) return RT.isFree(ru) ? '<em>自主進擊</em>' : '<em>行軍</em>';
  if (ru.hold && ru.order.manual) return '<em>固守</em>';
  return RT.isFree(ru) ? '<em>自主</em>' : '<em>待命</em>';
}
function drawCards() {
  const mine = V.rb.units.filter(x => x.side === V.mySide);
  $('rt-cards').innerHTML = mine.map(ru => {
    const g = ru.genId ? E.R.gen(E.S, ru.genId) : null;
    return `<button class="rtc ${V.sel === ru.id ? 'on' : ''} ${RT.fighting(ru) ? '' : 'out'}" data-id="${ru.id}">
      ${g ? `<img src="${E.portraitSrc(g)}" alt="">` : '<span class="ph"></span>'}
      <span class="rtc-t"><b>${E.esc(ru.name)}</b><small>${TYPE_NAME[ru.type]}${ru.u.elite ? '・精' : ''}</small></span>
      <span class="rtc-n" data-n="${ru.id}"></span>
      <span class="rtc-bars"><i class="tb" data-tb="${ru.id}"></i><i class="mb" data-mb="${ru.id}"></i></span>
      ${RT.canSig(V.rb, ru) ? '<span class="rtc-sig">必</span>' : ''}</button>`;
  }).join('');
  V.cardsKey = cardsKey();
}
const cardsKey = () => V.rb.units.filter(x => x.side === V.mySide).map(ru => `${ru.state}${V.sel === ru.id ? 1 : 0}${RT.canSig(V.rb, ru) ? 1 : 0}`).join('|');
function drawCmd() {
  const me = V.sel && RT.unitById(V.rb, V.sel), el = $('rt-cmd');
  if (!me || !RT.fighting(me)) { el.innerHTML = ''; el.classList.remove('on'); V.cmdKey = ''; return; }
  const sigBtn = me.sig ? (me.sig.k === 'atk'
    ? `<button class="btn small ${RT.canSig(V.rb, me) ? 'gold glow' : ''}" data-a="sig" ${RT.canSig(V.rb, me) ? '' : 'disabled'} title="${E.esc(me.sig.line)}">必殺・${E.esc(me.sig.n)}${me.sigUsed ? '（已用）' : RT.canSig(V.rb, me) ? '' : '（接敵後）'}</button>`
    : `<span class="rt-note">謀略必殺「${E.esc(me.sig.n)}」：${me.sigUsed ? '已發動' : '第一次火計或混亂成功率 +20'}</span>`) : '';
  const tb = k => { const t = RT.RT_TACTICS[k]; const ok = me.energy >= t.cost && me.conf <= 0; return `<button class="btn small ${V.mode === k ? 'sel' : ''}" data-a="${k}" ${ok ? '' : 'disabled'} title="${t.desc}">${t.name} ${t.cost}</button>`; };
  el.innerHTML = `<div class="rt-cmdh"><b>${E.esc(me.name)}隊</b><span>${TYPE_NAME[me.type]}・兵 ${Math.round(me.troops)}・士氣 ${Math.round(me.morale)}・氣力 ${Math.floor(me.energy)}</span><button class="btn small close-x" data-a="desel">✕</button></div>
    <div class="rt-cmdb">${sigBtn}${V.rb.siege && me.zone === 'wall' ? tb('rocks') : ''}${tb('fire')}${tb('confuse')}${tb('rouse')}<button class="btn small ${me.hold ? 'sel' : ''}" data-a="hold" title="停下結陣，受到的傷害 -15%">固守</button><button class="btn small ${RT.isFree(me) ? 'sel' : ''}" data-a="free" title="不再聽你的單獨命令，自己找敵人打">自由作戰</button></div>`;
  el.classList.add('on');
  V.cmdKey = cmdKey();
}
const cmdKey = () => { const me = V.sel && RT.unitById(V.rb, V.sel); return me ? `${me.zone}|${me.id}|${Math.round(me.troops / 50)}|${Math.round(me.morale)}|${Math.floor(me.energy)}|${RT.canSig(V.rb, me)}|${me.sigUsed}|${me.hold}|${V.mode}|${me.state}|${me.conf > 0}` : ''; };
let hintT = 0;
function hint(text) {
  let h = $('rt-hint');
  if (!h) { h = document.createElement('div'); h.id = 'rt-hint'; $('rt-ov').appendChild(h); }
  h.textContent = text; h.classList.toggle('on', !!text);
  clearTimeout(hintT); if (text) hintT = setTimeout(() => h.classList.remove('on'), 4200);
}
function banner(text, cls = '') {
  const d = document.createElement('div'); d.className = 'rt-banner ' + cls; d.textContent = text;
  $('rt-ov').appendChild(d); setTimeout(() => d.remove(), 1800);
}
function cutin(ru, title, sub) {
  const g = ru.genId ? E.R.gen(E.S, ru.genId) : null;
  const d = document.createElement('div');
  d.className = `cutin k-sig${ru.side !== V.mySide ? ' right' : ''}${innerWidth < 560 ? ' narrow' : ''}`;
  d.style.setProperty('--fc', E.A.facColor(ru.side === 'A' ? V.rb.b.atk : V.rb.b.def)); d.style.setProperty('--ms', '1500ms');
  d.innerHTML = `<div class="ci-band"></div>${g ? `<img class="ci-face" src="${E.portraitSrc(g)}" alt="">` : ''}<div class="ci-text"><b>${E.esc(title)}</b>${sub ? `<span>${E.esc(sub)}</span>` : ''}<small>${E.esc(ru.name)}</small></div>`;
  $('rt-ov').appendChild(d); setTimeout(() => d.remove(), 1500);
}
function floatNum(ru, n, cls) {
  const el = V.plq[ru.id]; if (!el || el.style.display === 'none') return;
  const d = document.createElement('div'); d.className = 'rt-num ' + cls; d.textContent = n;
  d.style.left = el.style.left; d.style.top = el.style.top;
  $('rt-plq').appendChild(d); setTimeout(() => d.remove(), 1100);
}
const PV = new THREE.Vector3();
function hudFrame(t) {
  const rb = V.rb, cam = V.three.cam, w = V.vw || 1, h = V.vh || 1, placed = [];
  for (const ru of rb.units) {
    const el = V.plq[ru.id];
    if (!el) continue;
    if (ru.state === 'dead' || ru.state === 'gone') { el.style.display = 'none'; continue; }
    PV.set(ru.x, surf(ru.x, ru.z) + 6.5, ru.z).project(cam);
    if (PV.z > 1 || Math.abs(PV.x) > 1.1 || Math.abs(PV.y) > 1.1) { el.style.display = 'none'; continue; }
    el.style.display = '';
    let px = Math.round((PV.x * 0.5 + 0.5) * w), py = Math.round((-PV.y * 0.5 + 0.5) * h);
    // 兩隊站得很近時名牌會疊在一起：往上錯開一格
    const pw = el._w || (el._w = el.offsetWidth || 120), ph = el._h || (el._h = el.offsetHeight || 26);
    for (let k = 0; k < placed.length; k++) { const q = placed[k]; if (Math.abs(q.x - px) < (q.w + pw) / 2 && Math.abs(q.y - py) < ph) { py = q.y - ph - 2; k = -1; } }
    placed.push({ x: px, y: py, w: pw });
    if (el._x !== px || el._y !== py) { el._x = px; el._y = py; el.style.left = `${px}px`; el.style.top = `${py}px`; }
    const k = `${Math.round(ru.troops / ru.max * 50)}|${Math.round(ru.morale / 2)}|${ru.state}|${ru.conf > 0}|${ru.sigT > 0}|${ru.engaged.length > 0}|${ru.moving}|${V.sel === ru.id}`;
    if (el._k !== k) {
      el._k = k;
      el.querySelector('.tb').style.width = `${ru.troops / ru.max * 100}%`;
      const mb = el.querySelector('.mb'); mb.style.width = `${ru.morale}%`; mb.classList.toggle('low', ru.morale < 30);
      el.querySelector('.rtp-s').innerHTML = `${Math.round(ru.troops)}${stateTag(ru)}`;
      el.classList.toggle('sel', V.sel === ru.id); el.classList.toggle('rout', ru.state === 'rout');
    }
  }
  const tot = RT.totals(rb), a = tot.A, d = tot.D, my = V.mySide === 'A' ? a : d, en = V.mySide === 'A' ? d : a;
  const left = Math.max(0, rb.limit - rb.t), topK = `${Math.round(my)}|${Math.round(en)}|${V.paused}|${Math.floor(left)}`;
  if (V.topK !== topK) {
    V.topK = topK;
    $('rt-fa').textContent = `我軍 ${E.fmt(Math.round(my))}`; $('rt-fd').textContent = `${E.fmt(Math.round(en))} 敵軍`;
    $('rt-ba').style.width = `${my / Math.max(1, my + en) * 100}%`; $('rt-bd').style.width = `${en / Math.max(1, my + en) * 100}%`;
    $('rt-clock').textContent = `${V.paused ? '⏸ ' : ''}${Math.floor(left / 60)}:${String(Math.floor(left % 60)).padStart(2, '0')}`;
  }
  // 卡片數字
  for (const ru of rb.units) {
    if (ru.side !== V.mySide) continue;
    // 數字有變才改 DOM（每幀改字會讓手機每幀重排版面）
    const ck = `${Math.round(ru.troops)}|${stateTag(ru)}|${Math.round(ru.morale)}`;
    if (V.cardK[ru.id] === ck && V.cardEl[ru.id] && V.cardEl[ru.id].isConnected) continue;
    V.cardK[ru.id] = ck; V.cardEl[ru.id] = document.querySelector(`[data-n="${ru.id}"]`);
    const n = V.cardEl[ru.id]; if (n) n.innerHTML = `${Math.round(ru.troops)}${stateTag(ru)}`;
    const tb = document.querySelector(`[data-tb="${ru.id}"]`); if (tb) tb.style.width = `${ru.troops / ru.max * 100}%`;
    const mb = document.querySelector(`[data-mb="${ru.id}"]`); if (mb) { mb.style.width = `${ru.morale}%`; mb.classList.toggle('low', ru.morale < 30); }
  }
  if (cardsKey() !== V.cardsKey) drawCards();
  if (cmdKey() !== V.cmdKey) drawCmd();
  // 戰況紀錄
  const log = rb.log;
  if (log.length > V.lastLog) {
    const box = $('rt-log');
    for (let i = V.lastLog; i < log.length; i++) { const d2 = document.createElement('div'); d2.className = 'rtl ' + (log[i].kind || ''); d2.textContent = log[i].text; box.appendChild(d2); setTimeout(() => d2.classList.add('old'), 5000); }
    while (box.children.length > (V.vh > V.vw ? 3 : 5)) box.firstChild.remove();
    V.lastLog = log.length;
  }
}

// ---------- 事件 ----------
function events() {
  const rb = V.rb;
  while (rb.ev.length) {
    const ev = rb.ev.shift();
    const ru = ev.id != null ? RT.unitById(rb, ev.id) : null;
    if (ev.k === 'volley') volley(ev);
    else if (ev.k === 'charge') {
      AU.sfx('clash'); AU.sfx('thud');
      const e = RT.unitById(rb, ev.tid); if (e) burst((ru.x + e.x) / 2, (ru.z + e.z) / 2, COARSE ? 14 : 30, DUST, 2.2, 0.5);
      if (ru.side === V.mySide || (e && e.side === V.mySide)) V.shake = 0.6;
      if (!ev.braced && ev.asp >= 1) banner(ev.asp === 2 ? '背後突襲！' : '側翼衝鋒！', ru.side === V.mySide ? 'good' : 'bad');
    }
    else if (ev.k === 'sig') {
      cutin(ru, ev.name, ev.line);
      AU.sfx('gate');
      V.slow = 0.2; V.slowT = 1.5;
      if (!V.rb.auto[V.mySide] || ru.side === V.mySide) V.focus = { tx: ru.x, tz: ru.z, yaw: V.camT.yaw, pitch: 0.36, dist: 34 };
      V.focusT = 2.2;
      burst(ru.x, ru.z, COARSE ? 20 : 40, GLOW, 1.4, 0.35);
    }
    else if (ev.k === 'rout') { AU.sfx('thud'); if (ru.side === V.mySide) hint(`${ru.name}隊潰逃了！派附近的部隊鼓舞可以收攏`); }
    else if (ev.k === 'dead') AU.sfx('thud');
    else if (ev.k === 'rally') { AU.sfx('buff'); burst(ru.x, ru.z, 16, GLOW, 1.2, 0.3); }
    else if (ev.k === 'tac') {
      if (!ev.ok) { AU.sfx('page'); banner('計策失敗', 'dim'); }
      else if (ev.tac === 'fire') { AU.sfx('fire'); banner('火計！', 'fire'); }
      else if (ev.tac === 'confuse') { AU.sfx('page'); banner('混亂！', 'good'); }
      else if (ev.tac === 'rouse') { AU.sfx('buff'); burst(ru.x, ru.z, COARSE ? 16 : 30, GLOW, 1.3, 0.35); }
      else if (ev.tac === 'rocks') { AU.sfx('thud'); AU.sfx('gate'); for (let i = 0; i < 5; i++) burst(ev.x - Math.random() * 3, ev.z + (Math.random() - 0.5) * ev.w, COARSE ? 6 : 12, DUST, 2, 0.55); V.shake = 0.4; banner('落石！', ru.side === V.mySide ? 'good' : 'bad'); }
    }
    else if (ev.k === 'fireship') { AU.sfx('fire'); AU.sfx('thud'); burst(ev.x, ev.z, COARSE ? 14 : 28, DUST, 2, 0.4); banner('火船！', ru.side === V.mySide ? 'fire' : 'bad'); V.shake = 0.5; }
    else if (ev.k === 'ram') { AU.sfx('thud'); burst(RT.WALL.x0 - 1, ev.z, COARSE ? 5 : 10, DUST, 1.6, 0.45); }
    else if (ev.k === 'gatebreak') { AU.sfx('gate'); AU.sfx('thud'); for (let i = 0; i < 4; i++) burst(RT.WALL.x0 + Math.random() * 4, ev.z + (Math.random() - 0.5) * 6, COARSE ? 12 : 26, DUST, 2.6, 0.6); V.shake = 1; banner('城門被攻破了！', V.mySide === 'A' ? 'good' : 'bad'); }
    else if (ev.k === 'scaled') { AU.sfx('clash'); banner(`${ru.name}隊登上城頭！`, ru.side === V.mySide ? 'good' : 'bad'); }
    else if (ev.k === 'ladder') { if (ru.side !== V.mySide && !ru.ladHint) { ru.ladHint = true; hint('敵軍架雲梯了！選牆上的部隊按「落石」，或調兵堵住'); } }
    else if (ev.k === 'over') over(ev);
  }
}

// ---------- 主迴圈 ----------
// 直式手機（畫面窄、一次看不到全場）的鏡頭自己跟著戰況走：對準我軍與最近的敵軍中間（玩家拖過鏡頭就停 8 秒）
function follow(dt, now) {
  if (!(V.vh > V.vw) || V.paused || V.focus || (V.panAt && now - V.panAt < 8000)) return;
  const mine = V.rb.units.filter(u => u.side === V.mySide && RT.fighting(u));
  if (!mine.length) return;
  const mx = mine.reduce((a, u) => a + u.x, 0) / mine.length, mz = mine.reduce((a, u) => a + u.z, 0) / mine.length;
  let foe = null, bd = 1e9;
  for (const e of V.rb.units) if (e.side !== V.mySide && RT.fighting(e)) { const d = Math.hypot(e.x - mx, e.z - mz); if (d < bd) { bd = d; foe = e; } }
  const tx = foe ? mx * 0.55 + foe.x * 0.45 : mx, tz = foe ? mz * 0.6 + foe.z * 0.4 : mz;
  const k = Math.min(1, dt * 0.35);
  V.camT.tx += (clampN(tx, -RT.HALF_X, RT.HALF_X) - V.camT.tx) * k; V.camT.tz += (clampN(tz, -RT.HALF_Z, RT.HALF_Z) - V.camT.tz) * k;
}
// 每 60 幀看一次平均幀時間：低於約 40fps 就降解析度；很順而且比開場那級低時升回去
function quality(dt) {
  if (V.paused || V.rb.over || dt > 0.2) return;
  if (V.qWarm > 0) { V.qWarm -= dt; return; }   // 開場編譯著色器、載貼圖，不算
  V.qN++; V.qSum += dt;
  if (V.qN < 60) return;
  const avg = V.qSum / V.qN; V.qN = 0; V.qSum = 0;
  let q = V.q;
  if (avg > 0.025 && q < V.prs.length - 1) q++;
  else if (avg < 0.0175 && q > V.q0 - 1 && q > 0 && !V.qDown) q--;
  if (q === V.q) return;
  if (q > V.q) V.qDown = true;      // 降過一次就不再往上試，免得忽高忽低
  V.q = q; try { localStorage.setItem('pxqx.rtq', String(q)); } catch (e) { /* 存不了就算了，只是下一場要重新量 */ }
  V.three.renderer.setPixelRatio(Math.min(devicePixelRatio || 1, V.prs[q])); onResize();
  V.qWarm = 0.5;
}
// 模擬每 0.1 秒一步；畫面在兩步之間內插部隊的位置與朝向，移動才會滑順
function keepPrev(rb) { for (const ru of rb.units) { ru._px = ru.x; ru._pz = ru.z; ru._pf = ru.face; } }
function lerpUnits(rb, a) {
  if (a >= 1) return null;
  const saved = [];
  for (const ru of rb.units) {
    if (ru._px == null) continue;
    // 瞬移（上城頭、出城）不內插
    if (Math.abs(ru.x - ru._px) > 6 || Math.abs(ru.z - ru._pz) > 6) continue;
    saved.push(ru, ru.x, ru.z, ru.face);
    ru.x = ru._px + (ru.x - ru._px) * a; ru.z = ru._pz + (ru.z - ru._pz) * a; ru.face = ru._pf + angD(ru._pf, ru.face) * a;
  }
  return saved;
}
function restoreUnits(saved) { if (saved) for (let i = 0; i < saved.length; i += 4) { const ru = saved[i]; ru.x = saved[i + 1]; ru.z = saved[i + 2]; ru.face = saved[i + 3]; } }
let lastT = 0;
function frame(now) {
  if (!V) return;
  // 掉幀時照樣按真實時間推進模擬（最多補 0.25 秒），戰鬥不會因為手機慢就跟著變慢
  const dt = Math.min(0.25, lastT ? (now - lastT) / 1000 : 0.016); lastT = now;
  if (V.slowT > 0) { V.slowT -= dt; if (V.slowT <= 0) V.slow = 1; }
  if (V.focusT > 0) { V.focusT -= dt; if (V.focusT <= 0) V.focus = null; }
  let simDt = 0;
  if (!V.paused && !V.rb.over) {
    V.acc += dt * V.speed * V.slow;
    while (V.acc >= RT.STEP) { keepPrev(V.rb); RT.step(V.rb); V.acc -= RT.STEP; simDt += RT.STEP; if (V.rb.over) break; }
  } else if (V.ended && V.rb.over) simDt = dt * 0.4;
  events();
  const t = now / 1000;
  // 畫面的時間連續走（模擬一步 0.1 秒，畫面每幀都要動，不然士卒一秒只動十下，看起來一頓一頓）；暫停時士卒停住，只剩旗幟與煙
  const visDt = V.paused ? 0 : Math.min(0.2, V.rb.over ? dt * 0.4 : dt * V.speed * V.slow);
  // 部隊位置：在上一步與這一步之間內插
  const lerpA = V.paused || V.rb.over ? 1 : Math.min(1, V.acc / RT.STEP);
  const saved = lerpUnits(V.rb, lerpA);
  animShips(dt, V.rb.t); animSoldiers(dt, visDt, V.rb.t + (V.paused ? 0 : 0)); animCity(dt); animWater(V.rb.t);
  emitFx(visDt, dt);
  V.fx.dust.update(V.paused ? dt * 0.15 : Math.max(dt * 0.25, visDt)); V.fx.fire.update(V.paused ? dt * 0.15 : Math.max(dt * 0.25, visDt));
  animArrows(visDt);
  // 交戰的鏗鏘聲
  V.clashT -= dt;
  if (V.clashT <= 0 && !V.paused && V.rb.units.some(x => x.engaged.length && RT.fighting(x))) { AU.sfx('clash'); V.clashT = 0.35 + Math.random() * 0.4; }
  // 傷亡數字（每秒一次）
  V.numT -= visDt;
  if (V.numT <= 0) { V.numT = 1; for (const vis of V.vis) { const ru = vis.ru, lost = vis.lastTroops - ru.troops; vis.lastTroops = ru.troops; if (lost >= 40 && ru.state !== 'dead') floatNum(ru, `-${Math.round(lost)}`, ru.side === V.mySide ? 'me' : 'foe'); } }
  rings();
  follow(dt, now);
  camApply(dt);
  V.three.renderer.render(V.three.scene, V.three.cam);
  quality(dt);
  hudFrame(t);
  restoreUnits(saved);
  if (V) V.raf = requestAnimationFrame(frame);
}

// ---------- 結束 ----------
function over(ev) {
  if (V.ended) return;
  V.ended = true; V.sel = null; V.mode = null; drawCmd();
  const won = !ev.draw && ev.winner === V.mySide;
  V.slow = 0.3; V.slowT = 99;
  banner(ev.draw ? '勝負未分' : won ? '大捷！' : '敗北……', ev.draw ? 'dim' : won ? 'good big' : 'bad big');
  AU.sfx(ev.draw ? 'thud' : won ? 'win' : 'lose');
  setTimeout(finish, 2200);
}
// 結算出錯也一定要回到地圖，不能卡在戰場上
function finish() {
  try { finishInner(); } catch (e) {
    console.error('即時會戰結算失敗', e);
    const done = V && V.resolve, rb = V && V.rb;
    let res = V && V.res || null; if (!res) try { res = RT.settle(rb); } catch (e2) { /* 已盡力 */ }
    if (V) dispose();
    if (done) done(res || { winner: rb ? rb.winner : 'D', draw: true, survA: 0, survD: 0, capturedA: [], capturedD: [], units: [] });
  }
}
function finishInner() {
  const rb = V.rb, b = rb.b;
  const res = V.res || (V.res = RT.settle(rb));
  const t = RT.totals(rb);
  const myStart = V.mySide === 'A' ? b.startA : b.startD, enStart = V.mySide === 'A' ? b.startD : b.startA;
  const myNow = V.mySide === 'A' ? t.A : t.D, enNow = V.mySide === 'A' ? t.D : t.A;
  const won = !rb.draw && rb.winner === V.mySide;
  if (won && !V.opts.demo && E.AC && myStart < enStart * 0.5) E.AC.bump(E.S, 'upset');
  // capturedA：攻方被俘的武將
  const lostG = V.mySide === 'A' ? res.capturedA : res.capturedD, cap = V.mySide === 'A' ? res.capturedD : res.capturedA;
  const nm = ids => ids.map(id => E.esc(E.R.gen(E.S, id).name)).join('、');
  // 怎麼贏、怎麼輸的：列出戰局轉折（破門、登城、潰逃、覆沒），最後一句是結果
  const keyLog = rb.log.filter(l => /攻破|登上城頭|潰逃|覆沒|拿下|陷落|擊退|收兵|撤退|大獲全勝|守住|日落/.test(l.text)).slice(-4);
  E.choose(rb.draw ? '勝負未分' : won ? '大捷！' : '敗北……', `<ul class="rt-why">${keyLog.map(l => `<li>${E.esc(l.text)}</li>`).join('')}</ul>
    <table class="dtable"><tr><th></th><th>出戰</th><th>剩餘</th></tr>
    <tr><td>我軍</td><td>${E.fmt(myStart)}</td><td>${E.fmt(Math.round(myNow))}</td></tr><tr><td>敵軍</td><td>${E.fmt(enStart)}</td><td>${E.fmt(Math.round(enNow))}</td></tr></table>
    ${cap.length ? `<p>俘虜敵將：${nm(cap)}</p>` : ''}${lostG.length ? `<p>我方被俘：${nm(lostG)}</p>` : ''}
    <p class="muted">歷時 ${Math.round(rb.t)} 秒${V.opts.demo ? '・試玩戰不影響本局' : ''}</p>`,
  [{ label: '確定', cls: 'red' }]).then(() => {
    const done = V.resolve;
    dispose();
    done(res);
  });
}
function dispose() {
  cancelAnimationFrame(V.raf);
  removeEventListener('keydown', V.key);
  if (V.ro) V.ro.disconnect();
  const { renderer, scene } = V.three;
  scene.traverse(o => { if (o.geometry) o.geometry.dispose(); if (o.material) { const ms = Array.isArray(o.material) ? o.material : [o.material]; for (const m of ms) { if (m.map) m.map.dispose(); m.dispose(); } } });
  if (scene.background && scene.background.dispose) scene.background.dispose();
  if (scene.environment) scene.environment.dispose();
  if (V.spr) V.spr.mesh.material.uniforms.uMap.value.dispose();
  renderer.dispose();
  $('screen-rt').innerHTML = '';
  $('screen-rt').classList.remove('paused');
  V = null; lastT = 0;
}

// 測試用（網址加 ?debug）
// advance(秒)：不靠畫面更新直接推進模擬與動畫（無 GPU 的測試機也能截到戰鬥中段）
function advance(sec) {
  const n = Math.round(sec / RT.STEP);
  for (let i = 0; i < n && !V.rb.over; i++) { RT.step(V.rb); events(); animShips(RT.STEP, V.rb.t); animSoldiers(RT.STEP, RT.STEP, V.rb.t); animCity(RT.STEP); emitFx(RT.STEP, RT.STEP); V.fx.dust.update(RT.STEP); V.fx.fire.update(RT.STEP); animArrows(RT.STEP); }
}
if (typeof location !== 'undefined' && location.search.includes('debug')) window.__rt = { get V() { return V; }, RT, advance, cam: o => Object.assign(V.camT, o) && Object.assign(V.camS, o) };
