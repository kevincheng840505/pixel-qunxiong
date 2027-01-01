// 場景：漢末城門外的大路。所有位置都從 LOCK.seed 算出來，開關只決定「顯示哪些」與「用哪種材質」，不動位置。
//   base：基準版（平地＋三塊方塊城牆），第一組關掉時才顯示
//   g1  ：第一組程序化場景
// 座標：主角從 (0,0,0) 往 +z 走；城牆正面在 z=34；單位公尺。
import * as THREE from '../vendor/three.module.min.js';
import { Prop, box, cyl, beam, rod, extrudeX, hipRoof, flip, xf, V } from './geo.js';
import { rng, noise2 } from './rng.js';

export const WALL_Z = 34, WALL_H = 9, GATE_HW = 2.8, GATE_H = 5.6;
const DITCH = [21.2, 22.4, 27.6, 28.8], DITCH_D = 2.2, ROAD_HW = 2.6;
const LIN = h => { const c = new THREE.Color(h); return [c.r, c.g, c.b]; };
const C_ROAD = LIN('#a8916f'), C_GRASS = LIN('#6f7546'), C_DITCH = LIN('#8a7356');
const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

export function heightFn(seed) {
  const N = noise2(seed);
  return (x, z) => {
    let d = 0;
    if (z > DITCH[0] && z < DITCH[3]) d = z < 25 ? smooth(DITCH[0], DITCH[1], z) : 1 - smooth(DITCH[2], DITCH[3], z);
    const ax = Math.abs(x);
    const und = (N(x * 0.13, z * 0.13) - 0.5) * 0.5 * smooth(3.4, 7, ax) * (1 - smooth(29, 33, z)) * (z < 42 ? 1 : 0);
    return -DITCH_D * d + und * (1 - d);
  };
}

// 從材質種類 → 幾何 的 Prop，在 list 的每個位置放一個（每個種類一個 InstancedMesh）
function place(reg, group, prop, list, opt = {}) {
  const parts = prop.merged(), m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), c = new THREE.Color();
  for (const [kind, g] of Object.entries(parts)) {
    const im = new THREE.InstancedMesh(g, reg.mat(kind), list.length);
    list.forEach((p, i) => {
      const s = p.s ?? 1, sx = p.sx ?? s, sy = p.sy ?? s, sz = p.sz ?? s;
      m.compose(new THREE.Vector3(p.x, p.y ?? 0, p.z), q.setFromEuler(e.set(p.rx ?? 0, p.ry ?? 0, p.rz ?? 0, 'YXZ')), new THREE.Vector3(sx, sy, sz));
      im.setMatrixAt(i, m);
      im.setColorAt(i, c.set(p.tint ?? '#ffffff'));
    });
    im.castShadow = opt.shadow !== false; im.receiveShadow = true;
    im.frustumCulled = false;
    reg.add(im, kind, group);
  }
}
const tintOf = (R, base, f) => { const c = new THREE.Color(base); const k = 1 + (R() * 2 - 1) * f; return c.multiplyScalar(k).offsetHSL((R() - 0.5) * f * 0.2, 0, 0); };

// 撒點：最小間距、避開禁區、可以用雜訊控制疏密
function scatter(R, n, rect, minD, ok) {
  const out = [], cell = minD, grid = new Map(), key = (x, z) => `${Math.floor(x / cell)},${Math.floor(z / cell)}`;
  for (let tries = 0; out.length < n && tries < n * 40; tries++) {
    const x = R.range(rect[0], rect[1]), z = R.range(rect[2], rect[3]);
    if (!ok(x, z, R)) continue;
    let bad = false;
    const cx = Math.floor(x / cell), cz = Math.floor(z / cell);
    for (let i = -1; i <= 1 && !bad; i++) for (let j = -1; j <= 1 && !bad; j++) for (const p of grid.get(`${cx + i},${cz + j}`) || []) if ((p.x - x) ** 2 + (p.z - z) ** 2 < minD * minD) { bad = true; break; }
    if (bad) continue;
    const p = { x, z }; out.push(p); (grid.get(key(x, z)) || grid.set(key(x, z), []).get(key(x, z))).push(p);
  }
  return out;
}

// ---------- 物件 ----------
function gateTower(sc = 1) {
  const P = new Prop(), S = v => v * sc;
  const W = S(6.6), D = S(2.7), Hc = S(3.4), y0 = 0;
  // 台基（磚邊夯土）、柱、額枋、斗、白灰牆、勾欄、四坡頂、瓦當、脊
  P.add('earth', box(2 * W + S(0.8), S(0.35), 2 * D + S(0.8), 0, y0, 0));
  const cols = [];
  for (let i = 0; i <= 5; i++) { const x = -W + (2 * W) * i / 5; cols.push([x, -D + S(0.3)], [x, D - S(0.3)]); }
  cols.push([-W, 0], [W, 0]);
  for (const [x, z] of cols) { P.add('lacquer', cyl(S(0.2), S(0.17), Hc, x, S(0.35), z, 12)); P.add('stone', cyl(S(0.32), S(0.3), S(0.18), x, S(0.33), z, 8)); }
  const yt = S(0.35) + Hc;
  P.add('timber', box(2 * W + S(0.5), S(0.36), S(0.32), 0, yt - S(0.36), -D + S(0.3)));
  P.add('timber', box(2 * W + S(0.5), S(0.36), S(0.32), 0, yt - S(0.36), D - S(0.3)));
  P.add('timber', box(S(0.32), S(0.36), 2 * D, -W, yt - S(0.36), 0)); P.add('timber', box(S(0.32), S(0.36), 2 * D, W, yt - S(0.36), 0));
  // 斗栱：柱頭一斗三升（漢代常見）
  for (const [x, z] of cols) {
    P.add('timber', box(S(0.5), S(0.22), S(0.5), x, yt, z));
    P.add('timber', box(S(1.5), S(0.18), S(0.3), x, yt + S(0.22), z));
    for (const dx of [-0.6, 0, 0.6]) P.add('timber', box(S(0.3), S(0.2), S(0.34), x + S(dx), yt + S(0.4), z));
  }
  // 後牆與兩側白灰牆，前面開敞
  P.add('plaster', box(2 * W - S(0.4), Hc - S(0.4), S(0.2), 0, S(0.35), D - S(0.3)));
  P.add('plaster', box(S(0.2), Hc - S(0.4), 2 * D - S(0.6), -W, S(0.35), 0)); P.add('plaster', box(S(0.2), Hc - S(0.4), 2 * D - S(0.6), W, S(0.35), 0));
  // 勾欄
  for (let i = 0; i < 5; i++) {
    const x0 = -W + (2 * W) * i / 5, x1 = -W + (2 * W) * (i + 1) / 5, z = -D + S(0.05);
    P.add('timber', beam([x0, S(1.3), z], [x1, S(1.3), z], S(0.12)));
    P.add('timber', beam([x0, S(0.75), z], [x1, S(0.75), z], S(0.08)));
    for (let k = 1; k < 6; k++) { const x = x0 + (x1 - x0) * k / 6; P.add('timber', box(S(0.07), S(0.9), S(0.07), x, S(0.35), z)); }
  }
  // 屋頂
  const ye = yt + S(0.7), ex = W + S(1.6), ez = D + S(1.6), yr = ye + S(2.9), rx = W - S(1.6);
  const roof = hipRoof(ex, ez, ye, rx, yr);
  P.add('tile', roof);
  P.add('timber', flip(hipRoof(ex, ez, ye - S(0.25), rx, yr - S(0.25))));
  P.add('timber', box(2 * ex, S(0.25), S(0.12), 0, ye - S(0.25), -ez)); P.add('timber', box(2 * ex, S(0.25), S(0.12), 0, ye - S(0.25), ez));
  P.add('timber', box(S(0.12), S(0.25), 2 * ez, -ex, ye - S(0.25), 0)); P.add('timber', box(S(0.12), S(0.25), 2 * ez, ex, ye - S(0.25), 0));
  // 正脊兩端起翹、四條垂脊
  P.add('tileEnd', box(2 * rx + S(0.5), S(0.5), S(0.45), 0, yr - S(0.05), 0));
  for (const sx of [-1, 1]) {
    P.add('tileEnd', box(S(0.45), S(0.75), S(0.5), sx * (rx + S(0.25)), yr, 0, 0, 0, -sx * 0.25));
    for (const sz of [-1, 1]) P.add('tileEnd', beam([sx * ex, ye + S(0.12), sz * ez], [sx * rx, yr + S(0.12), 0], S(0.3), S(0.28)));
  }
  // 瓦當：簷口一圈
  const tileEnds = (x0, z0, x1, z1) => { const L = Math.hypot(x1 - x0, z1 - z0), n = Math.floor(L / S(0.3));
    for (let i = 1; i < n; i++) { const t = i / n, x = x0 + (x1 - x0) * t, z = z0 + (z1 - z0) * t, o = Math.atan2(z1 - z0, x1 - x0);
      P.add('tileEnd', xf(new THREE.CylinderGeometry(S(0.085), S(0.085), S(0.12), 8).rotateX(Math.PI / 2), x, ye + S(0.04), z, -0.4, -o, 0)); } };
  tileEnds(-ex, -ez, ex, -ez); tileEnds(ex, ez, -ex, ez); tileEnds(ex, -ez, ex, ez); tileEnds(-ex, ez, -ex, -ez);
  return P;
}

function willow(R) {
  // 柳：粗短主幹，枝條先往上斜再垂下，柳條沿著枝條一路掛下來，頂上一層葉叢
  const P = new Prop();
  let p = new THREE.Vector3(0, 0, 0), dir = new THREE.Vector3(R.range(-0.15, 0.15), 1, R.range(-0.15, 0.15)).normalize();
  const H = R.range(3.2, 4.0);
  for (let i = 0; i < 3; i++) { const q = p.clone().addScaledVector(dir, H / 3); P.add('bark', rod(p, q, 0.3 - i * 0.06, 0.25 - i * 0.06, 9), 1); p = q; dir.x += R.range(-0.12, 0.12); dir.z += R.range(-0.12, 0.12); dir.normalize(); }
  const top = p.clone(), hang = [];
  for (let b = 0; b < 8; b++) {
    const a = b / 8 * Math.PI * 2 + R.range(-0.3, 0.3), L = R.range(1.8, 2.8), rise = R.range(1.0, 1.8);
    const s0 = top.clone().add(new THREE.Vector3(0, R.range(-0.6, 0), 0));
    const mid = s0.clone().add(new THREE.Vector3(Math.cos(a) * L * 0.55, rise, Math.sin(a) * L * 0.55));
    const end = s0.clone().add(new THREE.Vector3(Math.cos(a) * L, rise * 0.8, Math.sin(a) * L));
    P.add('bark', rod(s0, mid, 0.09, 0.05, 6), 1); P.add('bark', rod(mid, end, 0.05, 0.025, 5), 1);
    for (let k = 0; k < 6; k++) { const t = 0.3 + k / 6 * 0.7, q = t < 0.55 ? s0.clone().lerp(mid, t / 0.55) : mid.clone().lerp(end, (t - 0.55) / 0.45); hang.push(q); }
  }
  for (let i = 0; i < 64; i++) {
    const t = hang[i % hang.length], L = R.range(1.6, 3.8);
    const g = new THREE.PlaneGeometry(R.range(0.3, 0.45), L).translate(0, -L / 2, 0); g.userData.keepUV = true;
    P.add('willow', xf(g, t.x + R.range(-0.25, 0.25), t.y + R.range(-0.1, 0.1), t.z + R.range(-0.25, 0.25), R.range(-0.04, 0.04), R() * Math.PI, 0));
  }
  for (let i = 0; i < 16; i++) { const a = R() * Math.PI * 2, r = R.range(0.4, 1.8), s = R.range(1.0, 1.5);
    const g = new THREE.PlaneGeometry(s, s); g.userData.keepUV = true;
    P.add('leaf', xf(g, top.x + Math.cos(a) * r, top.y + R.range(0.9, 1.8), top.z + Math.sin(a) * r, R.range(-0.6, 0.6), R() * 6.28, R.range(-0.4, 0.4))); }
  return P;
}
function broadleaf(R, kind = 'leaf', barkK = 'bark2', h = 1) {
  const P = new Prop(), H = R.range(3.0, 3.8) * h;
  P.add(barkK, rod([0, 0, 0], [R.range(-0.2, 0.2), H, R.range(-0.2, 0.2)], 0.24 * h, 0.15 * h, 9), 1);
  const cx = 0, cy = H + 1.6 * h;
  for (let b = 0; b < 5; b++) { const a = b / 5 * Math.PI * 2 + R() * 0.5; P.add(barkK, rod([0, H - 0.3, 0], [Math.cos(a) * 1.6 * h, cy + R.range(-0.3, 0.6) * h, Math.sin(a) * 1.6 * h], 0.1 * h, 0.04 * h, 6), 1); }
  // 樹冠：橢球殼上的葉叢卡片，內層一顆暗色球擋住透光
  for (let i = 0; i < 70; i++) {
    const u = R() * 2 - 1, a = R() * Math.PI * 2, r = Math.sqrt(1 - u * u), rr = R.range(0.75, 1.0);
    const x = cx + Math.cos(a) * r * 2.4 * h * rr, y = cy + u * 1.6 * h * rr, z = Math.sin(a) * r * 2.4 * h * rr;
    const s = R.range(1.4, 2.0) * h, g = new THREE.PlaneGeometry(s, s); g.userData.keepUV = true;
    P.add(kind, xf(g, x, y, z, R.range(-0.6, 0.6), R() * Math.PI * 2, R.range(-0.4, 0.4)));
  }
  return P;
}
function fencePost(R) { const P = new Prop(); P.add('timber', cyl(0.07, 0.06, 1.15, 0, -0.15, 0, 7)); return P; }
function rail() { const P = new Prop(); P.add('timber', box(1, 0.06, 0.06, 0, -0.03, 0)); return P; }
function grassCard(kind) {
  const P = new Prop();
  for (let i = 0; i < 3; i++) { const g = new THREE.PlaneGeometry(0.75, 0.6).translate(0, 0.3, 0); g.userData.keepUV = true; P.add(kind, xf(g, 0, 0, 0, 0, i * Math.PI / 3, 0)); }
  return P;
}
function pebble() { const P = new Prop(); P.add('stone', new THREE.IcosahedronGeometry(0.12, 0).scale(1, 0.55, 0.8)); return P; }
function rock() { const P = new Prop(); P.add('stone', new THREE.DodecahedronGeometry(0.45, 0).scale(1.2, 0.6, 1)); return P; }
function haystack(R) {
  const P = new Prop();
  P.add('thatch', xf(new THREE.CylinderGeometry(1.3, 1.45, 1.6, 14, 1), 0, 0.8, 0));
  P.add('thatch', xf(new THREE.ConeGeometry(1.42, 1.5, 14, 1), 0, 2.35, 0));
  P.add('timber', cyl(0.05, 0.04, 0.9, 0, 2.9, 0, 6));
  return P;
}
function jar(R, tall) {
  const P = new Prop(), pts = [];
  const h = tall ? 0.85 : 0.55, r = tall ? 0.3 : 0.32;
  for (let i = 0; i <= 10; i++) { const t = i / 10; pts.push(new THREE.Vector2(Math.max(0.01, r * (0.55 + 0.6 * Math.sin(Math.PI * Math.min(1, t * 1.15)) - (t > 0.88 ? 0.25 : 0))), t * h)); }
  P.add('pottery', new THREE.LatheGeometry(pts, 14));
  return P;
}
function cheval() { // 拒馬：一根橫木穿交叉尖木
  const P = new Prop();
  P.add('timber', rod([-1.6, 0.55, 0], [1.6, 0.55, 0], 0.13, 0.12, 8));
  for (let i = 0; i < 5; i++) { const x = -1.3 + i * 0.65;
    P.add('timber', rod([x, 0, -0.75], [x, 1.25, 0.65], 0.05, 0.03, 6)); P.add('timber', rod([x, 0, 0.75], [x, 1.25, -0.65], 0.05, 0.03, 6)); }
  return P;
}
function well() {
  const P = new Prop();
  // 井欄：四根木框＋石井台；桔槔：立柱、橫桿、墜石、繩、木桶
  P.add('stone', box(1.8, 0.25, 1.8, 0, -0.05, 0));
  for (const [x, z, ry] of [[0, -0.6, 0], [0, 0.6, 0], [-0.6, 0, Math.PI / 2], [0.6, 0, Math.PI / 2]]) P.add('plank', box(1.45, 0.62, 0.16, x, 0.2, z, ry));
  P.add('timber', cyl(0.14, 0.12, 3.3, 1.6, 0, 0.9, 9));
  P.add('timber', box(0.4, 0.2, 0.3, 1.6, 3.15, 0.9));
  const pv = new THREE.Vector3(1.6, 3.2, 0.9), a = pv.clone().add(new THREE.Vector3(-2.1, 1.2, -1.15)), b = pv.clone().add(new THREE.Vector3(1.5, -0.9, 0.8));
  P.add('timber', rod(b, a, 0.08, 0.05, 7));
  P.add('stone', xf(new THREE.DodecahedronGeometry(0.32, 0), b.x, b.y - 0.28, b.z));
  P.add('rope', rod(a, [a.x, 0.9, a.z], 0.015, 0.015, 4));
  P.add('plank', cyl(0.17, 0.2, 0.32, a.x, 0.6, a.z, 10));
  return P;
}
function cart() { // 漢代雙轅大車，停著，車轅搭在地上
  const P = new Prop(), R = 0.72, y = R;
  for (const sx of [-1, 1]) {
    const x = sx * 1.05;
    P.add('timber', xf(new THREE.TorusGeometry(R - 0.05, 0.05, 6, 28), x, y, 0, 0, Math.PI / 2, 0));
    P.add('iron', xf(new THREE.TorusGeometry(R, 0.025, 4, 32), x, y, 0, 0, Math.PI / 2, 0));
    P.add('timber', xf(new THREE.CylinderGeometry(0.13, 0.13, 0.36, 10).rotateZ(Math.PI / 2), x, y, 0));
    for (let i = 0; i < 16; i++) { const a = i / 16 * Math.PI * 2; P.add('timber', beam([x, y, 0], [x, y + Math.sin(a) * (R - 0.06), Math.cos(a) * (R - 0.06)], 0.035)); }
  }
  P.add('timber', rod([-1.25, y, 0], [1.25, y, 0], 0.05, 0.05, 8));
  P.add('plank', box(1.6, 0.06, 2.2, 0, y + 0.08, -0.15));
  for (const sx of [-1, 1]) P.add('plank', box(0.05, 0.42, 2.2, sx * 0.8, y + 0.14, -0.15));
  P.add('plank', box(1.6, 0.42, 0.05, 0, y + 0.14, 0.95));
  for (const sx of [-0.55, 0.55]) P.add('timber', rod([sx, y + 0.06, 0.8], [sx * 0.75, 0.08, -2.9], 0.06, 0.05, 7));
  P.add('timber', rod([-0.6, 0.35, -2.4], [0.6, 0.35, -2.4], 0.05, 0.05, 6)); // 衡
  return P;
}
function shed() { // 路邊草棚
  const P = new Prop();
  for (const [x, z] of [[-1.6, -1.3], [1.6, -1.3], [-1.6, 1.3], [1.6, 1.3]]) P.add('timber', cyl(0.1, 0.09, 2.5, x, 0, z, 8));
  P.add('timber', beam([-1.8, 2.5, -1.3], [1.8, 2.5, -1.3], 0.14)); P.add('timber', beam([-1.8, 2.5, 1.3], [1.8, 2.5, 1.3], 0.14));
  const roofL = (sz) => { const g = new THREE.PlaneGeometry(4.2, 1.95); g.userData.keepUV = true; const uv = g.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 2.6, uv.getY(i) * 1.2); return xf(g, 0, 3.05, sz * 0.82, sz * (Math.PI / 2 - 0.58) * -1 + 0, 0, 0); };
  for (const sz of [-1, 1]) { const g = roofL(sz); g.rotateX(0); P.add('thatch', g); P.add('thatch', flip(g)); }
  P.add('timber', beam([-2.1, 3.62, 0], [2.1, 3.62, 0], 0.16));
  P.add('plank', box(2.2, 0.08, 0.45, 0, 0.45, 0.7)); for (const x of [-0.9, 0.9]) P.add('timber', box(0.08, 0.45, 0.35, x, 0, 0.7));
  return P;
}
function polePlain(h) { const P = new Prop(); P.add('timber', cyl(0.07, 0.05, h, 0, 0, 0, 8)); return P; }

// ---------- 組合 ----------
export function buildScene(reg, L, cards) {
  const seed = L.seed, H = heightFn(seed);
  const R = name => rng(seed, name);
  const base = 'base', g1 = 'g1';

  // 地面：基準版是一整塊平地；第一組是有隍（乾壕溝）的地形
  {
    const g = new THREE.PlaneGeometry(400, 500, 1, 1).rotateX(-Math.PI / 2).translate(0, 0, 200);
    const col = new Float32Array(g.attributes.position.count * 3).map((_, i) => C_GRASS[i % 3]);
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    const flatG = new THREE.Mesh(g, reg.groundFlat); flatG.receiveShadow = true; reg.add(flatG, 'ground', base);
    // 基準版的路：一條淺色長方形
    const rd = new THREE.PlaneGeometry(ROAD_HW * 2, 60).rotateX(-Math.PI / 2).translate(0, 0.005, 10);
    rd.setAttribute('color', new THREE.BufferAttribute(new Float32Array(rd.attributes.position.count * 3).map((_, i) => C_ROAD[i % 3]), 3));
    const road = new THREE.Mesh(rd, reg.groundFlat); road.receiveShadow = true; reg.add(road, 'ground', base);
  }
  {
    const nx = 240, nz = 220, x0 = -60, x1 = 60, z0 = -20, z1 = 90;
    const g = new THREE.PlaneGeometry(x1 - x0, z1 - z0, nx, nz).rotateX(-Math.PI / 2).translate((x0 + x1) / 2, 0, (z0 + z1) / 2);
    const p = g.attributes.position, col = new Float32Array(p.count * 3), N = noise2(seed + 7);
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), z = p.getZ(i), y = H(x, z); p.setY(i, y);
      const road = Math.abs(x) < ROAD_HW + (N(x * 0.4, z * 0.4) - 0.5) * 0.8 && (z < 33.6 || z > 42.5);
      const c = y < -0.4 ? C_DITCH : road ? C_ROAD : C_GRASS;
      col.set(c, i * 3);
    }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3)); g.computeVertexNormals();
    const m = new THREE.Mesh(g, reg.groundFlat); m.receiveShadow = true; reg.add(m, 'ground', g1);
    const far = new THREE.PlaneGeometry(1400, 1400, 1, 1).rotateX(-Math.PI / 2).translate(0, -0.06, 300);
    far.setAttribute('color', new THREE.BufferAttribute(new Float32Array(far.attributes.position.count * 3).map((_, i) => C_GRASS[i % 3]), 3));
    const fm = new THREE.Mesh(far, reg.groundFlat); fm.receiveShadow = true; reg.add(fm, 'ground', g1);
  }

  // 基準版城牆：三塊方塊
  {
    const P2 = new Prop();
    P2.add('earth', box(150 - GATE_HW, WALL_H, 8, -(150 + GATE_HW) / 2, 0, WALL_Z + 4));
    P2.add('earth', box(150 - GATE_HW, WALL_H, 8, (150 + GATE_HW) / 2, 0, WALL_Z + 4));
    P2.add('earth', box(GATE_HW * 2, WALL_H - GATE_H, 8, 0, GATE_H, WALL_Z + 4));
    place(reg, base, P2, [{ x: 0, z: 0 }]);
  }

  // ===== 第一組 =====
  // 城牆：夯土、收分（外牆面每升 9 m 退 1 m）
  {
    const P = new Prop();
    const prof = [[WALL_Z, 0], [WALL_Z + 8, 0], [WALL_Z + 7, WALL_H], [WALL_Z + 1, WALL_H]];
    P.add('earth', extrudeX(prof, -160, -GATE_HW), 1);
    P.add('earth', extrudeX(prof, GATE_HW, 160), 1);
    const zf = y => WALL_Z + y / WALL_H;
    P.add('earth', extrudeX([[zf(GATE_H), GATE_H], [WALL_Z + 8 - GATE_H / WALL_H, GATE_H], [WALL_Z + 7, WALL_H], [WALL_Z + 1, WALL_H]], -GATE_HW, GATE_HW), 1);
    // 城門道：兩側排叉柱、柱頂大樑、過樑、門扇（向內開）、鋪首門環
    for (const sx of [-1, 1]) {
      for (let z = WALL_Z + 0.9; z < WALL_Z + 7.6; z += 1.05) P.add('timber', box(0.28, GATE_H - 0.3, 0.3, sx * (GATE_HW - 0.14), 0, z));
      P.add('timber', box(0.36, 0.4, 7.6, sx * (GATE_HW - 0.18), GATE_H - 0.4, WALL_Z + 4.2));
    }
    for (let z = WALL_Z + 0.9; z < WALL_Z + 7.6; z += 0.7) P.add('timber', box(GATE_HW * 2, 0.26, 0.3, 0, GATE_H - 0.26, z));
    P.add('timber', box(GATE_HW * 2 + 0.9, 0.5, 0.4, 0, GATE_H - 0.5, zf(GATE_H) - 0.1));
    for (const sx of [-1, 1]) {
      const hz = WALL_Z + 2.4, w = GATE_HW - 0.3, a = sx * 1.25;
      const leaf = box(w, GATE_H - 0.55, 0.16, -sx * w / 2, 0.05, 0);
      P.add('plank', xf(leaf, sx * (GATE_HW - 0.3), 0, hz, 0, a, 0));
      for (let k = 0; k < 4; k++) P.add('timber', xf(box(w, 0.14, 0.06, -sx * w / 2, 0.6 + k * 1.3, -0.11), sx * (GATE_HW - 0.3), 0, hz, 0, a, 0));
      P.add('iron', xf(new THREE.TorusGeometry(0.15, 0.025, 6, 16).translate(-sx * (w - 0.5), 1.7, -0.14), sx * (GATE_HW - 0.3), 0, hz, 0, a, 0));
      P.add('iron', xf(new THREE.CylinderGeometry(0.12, 0.12, 0.04, 10).rotateX(Math.PI / 2).translate(-sx * (w - 0.5), 1.88, -0.1), sx * (GATE_HW - 0.3), 0, hz, 0, a, 0));
    }
    // 牆頂後側的宇牆
    P.add('earth', box(320, 0.7, 0.5, 0, WALL_H, WALL_Z + 6.6));
    place(reg, g1, P, [{ x: 0, z: 0 }]);

    // 女牆（雉堞）：寬、高、角度微變，少數殘缺
    const Rm = R('merlon'), M = new Prop(); M.add('earth', box(1.15, 1.25, 0.6, 0, 0, 0));
    const ml = [];
    for (let x = -158; x <= 158; x += 1.9) {
      if (Math.abs(x) < 8.6 || (Math.abs(Math.abs(x) - 48) < 5.2)) continue;
      if (Rm() < 0.04) continue;
      ml.push({ x: x + Rm.range(-0.08, 0.08), y: WALL_H - 0.02, z: WALL_Z + 1.32, ry: Rm.range(-0.03, 0.03), sx: Rm.jit(1, 0.07), sy: Rm.jit(1, 0.09), tint: tintOf(Rm, '#ffffff', 0.08) });
    }
    place(reg, g1, M, ml);
    // 門樓、角樓
    place(reg, g1, gateTower(1), [{ x: 0, y: WALL_H, z: WALL_Z + 4 }]);
    place(reg, g1, gateTower(0.62), [{ x: -48, y: WALL_H, z: WALL_Z + 4, ry: 0.0 }, { x: 48, y: WALL_H, z: WALL_Z + 4, ry: 0.0 }]);
    // 匾
    const plq = new THREE.Mesh(new THREE.PlaneGeometry(3.0, 1.25), reg.mat('plaque'));
    const py = GATE_H + 1.15; plq.position.set(0, py, zf(py) - 0.13);
    plq.lookAt(plq.position.clone().add(new THREE.Vector3(0, 1 / WALL_H, -1)));
    reg.add(plq, 'plaque', g1);
    const fr = new Prop(); fr.add('black', box(3.3, 1.55, 0.12, 0, -0.775, 0));
    place(reg, g1, fr, [{ x: 0, y: GATE_H + 1.15, z: zf(GATE_H + 1.15) - 0.05, rx: Math.atan(1 / WALL_H) }]);
  }
  // 城頭旗：竹竿＋橫桿＋「漢」字幡
  {
    const Rb = R('banner'), pole = new Prop(); pole.add('timber', cyl(0.06, 0.05, 6.2, 0, 0, 0, 8)); pole.add('timber', box(1.4, 0.06, 0.06, 0.55, 6.0, 0));
    const cloth = new Prop(); const g = new THREE.PlaneGeometry(1.15, 2.9).translate(0.55, -1.45, 0); g.userData.keepUV = true; cloth.add('banner', g);
    const pl = [], cl = [];
    for (const x of [-9.5, 9.5, -24, 24, -36, 36, -62, 62, -78, 78, -94, 94]) {
      const ry = Rb.range(-0.15, 0.15);
      pl.push({ x, y: WALL_H, z: WALL_Z + 2.0, ry: ry + Math.PI, sy: Rb.jit(1, 0.05) });
      cl.push({ x, y: WALL_H + 5.98, z: WALL_Z + 2.0, ry: ry + Math.PI, tint: tintOf(Rb, '#ffffff', 0.06) });
    }
    place(reg, g1, pole, pl); place(reg, g1, cloth, cl, { shadow: false });
  }
  // 隍上的木橋：橋面木板寬高微變、三排橋柱、欄杆
  {
    const Rr = R('bridge'), P = new Prop(), D0 = DITCH[0] - 0.6, D1 = DITCH[3] + 0.6;
    for (const sx of [-1.6, 0, 1.6]) P.add('timber', box(0.3, 0.32, D1 - D0, sx, -0.3, (D0 + D1) / 2));
    for (const z of [23.2, 25, 26.8]) for (const sx of [-1.9, -0.6, 0.6, 1.9]) P.add('timber', cyl(0.15, 0.14, DITCH_D + 0.1, sx, -DITCH_D - 0.1, z + Rr.range(-0.05, 0.05), 9));
    for (const z of [23.2, 25, 26.8]) P.add('timber', box(4.4, 0.3, 0.3, 0, -0.58, z));
    for (let z = D0; z < D1; z += 0.27) P.add('plank', box(4.9 + Rr.range(-0.06, 0.06), 0.07 + Rr.range(0, 0.02), 0.25, Rr.range(-0.04, 0.04), 0.0, z + 0.13, Rr.range(-0.012, 0.012)));
    for (const sx of [-1, 1]) {
      for (let z = D0 + 0.3; z <= D1; z += 1.9) P.add('timber', box(0.13, 1.05, 0.13, sx * 2.35, 0.06, z));
      P.add('timber', beam([sx * 2.35, 1.08, D0 + 0.3], [sx * 2.35, 1.08, D1 - 0.1], 0.11));
      P.add('timber', beam([sx * 2.35, 0.6, D0 + 0.3], [sx * 2.35, 0.6, D1 - 0.1], 0.07));
    }
    place(reg, g1, P, [{ x: 0, z: 0 }]);
  }
  // 拒馬：隍與城牆之間
  {
    const Rc = R('cheval'), l = [];
    for (const sx of [-1, 1]) for (let x = 5.2; x < 30; x += 3.7) l.push({ x: sx * (x + Rc.range(-0.3, 0.3)), y: 0, z: 31.2 + Rc.range(-0.4, 0.4), ry: Rc.range(-0.12, 0.12), s: Rc.jit(1, 0.06), tint: tintOf(Rc, '#ffffff', 0.1) });
    place(reg, g1, cheval(), l);
  }
  // 城內：從城門洞看進去的殿堂、遠處望樓（從城外只露出屋頂）
  {
    const hall = new Prop();
    hall.add('plaster', box(16, 4.4, 6, 0, 0, 0)); for (let x = -7.5; x <= 7.5; x += 2.5) hall.add('lacquer', cyl(0.2, 0.18, 4.4, x, 0, -3.1, 10));
    hall.add('tile', hipRoof(9.6, 4.6, 4.6, 5, 7.4)); hall.add('timber', flip(hipRoof(9.6, 4.6, 4.35, 5, 7.15)));
    place(reg, g1, hall, [{ x: 0, z: 58 }]);
    const tw = new Prop();
    tw.add('timber', box(5, 14, 5, 0, 0, 0)); tw.add('plaster', box(5.6, 3, 5.6, 0, 14, 0)); tw.add('tile', hipRoof(4.6, 4.6, 17.2, 0.6, 19.6));
    place(reg, g1, tw, [{ x: -24, z: 86, ry: 0.2 }, { x: 31, z: 98, ry: -0.3, s: 0.9 }]);
  }

  // 柳樹：隍的兩岸；三種樹形輪流，大小、角度、顏色都變
  {
    const Rw = R('willow'), shapes = [0, 1, 2].map(i => willow(rng(seed, 'willowShape' + i))), lists = [[], [], []];
    for (const bz of [19.6, 30.0]) for (const sx of [-1, 1]) for (let x = 6.5; x < 70; x += 5.4) {
      if (Rw() < 0.12) continue;
      lists[Math.floor(Rw() * 3)].push({ x: sx * (x + Rw.range(-1.2, 1.2)), z: bz + Rw.range(-0.6, 0.6), y: H(sx * x, bz) - 0.05, ry: Rw() * Math.PI * 2, s: Rw.range(0.82, 1.18), tint: tintOf(Rw, '#ffffff', 0.1) });
    }
    shapes.forEach((s, i) => lists[i].length && place(reg, g1, s, lists[i]));
  }
  // 槐樹（左邊田邊）、桑樹（右邊成行）、遠處樹林
  const keep = [];   // 已經佔用的地方（給草叢、石頭避開）
  const avoid = (x, z, r) => keep.some(k => (k.x - x) ** 2 + (k.z - z) ** 2 < (k.r + r) ** 2);
  {
    const Rt = R('huai'), shapes = [0, 1].map(i => broadleaf(rng(seed, 'huai' + i))), lists = [[], []];
    for (const p of scatter(Rt, 12, [-44, -8, -12, 17], 7, x => true)) { const s = Rt.range(0.85, 1.25); lists[Math.floor(Rt() * 2)].push({ ...p, y: H(p.x, p.z) - 0.05, ry: Rt() * 6.28, s, tint: tintOf(Rt, '#ffffff', 0.12) }); keep.push({ x: p.x, z: p.z, r: 1.2 }); }
    for (const p of scatter(Rt, 6, [24, 44, -10, 16], 7, x => true)) { lists[Math.floor(Rt() * 2)].push({ ...p, y: H(p.x, p.z) - 0.05, ry: Rt() * 6.28, s: Rt.range(0.9, 1.3), tint: tintOf(Rt, '#ffffff', 0.12) }); }
    shapes.forEach((s, i) => place(reg, g1, s, lists[i]));
    // 桑：成行種植，行距 3.2 m、株距 2.6 m，位置微抖、缺株
    const Rs = R('sang'), mul = broadleaf(rng(seed, 'sang'), 'leaf2', 'bark2', 0.55), ml = [];
    for (let x = 9; x < 22; x += 3.2) for (let z = -8; z < 6; z += 2.6) {
      if (Rs() < 0.14) continue;
      const px = x + Rs.range(-0.3, 0.3), pz = z + Rs.range(-0.4, 0.4);
      ml.push({ x: px, z: pz, y: H(px, pz) - 0.03, ry: Rs() * 6.28, s: Rs.range(0.8, 1.15), tint: tintOf(Rs, '#ffffff', 0.12) }); keep.push({ x: px, z: pz, r: 0.6 });
    }
    place(reg, g1, mul, ml);
    // 遠處樹林：兩側，較大
    const Rf = R('far'), farT = broadleaf(rng(seed, 'farTree'), 'leaf', 'bark2', 1.5), fl = [];
    for (const p of scatter(Rf, 70, [-150, 150, 8, 32], 6, (x) => Math.abs(x) > 46)) fl.push({ ...p, y: H(p.x, p.z) - 0.1, ry: Rf() * 6.28, s: Rf.range(0.8, 1.3), tint: tintOf(Rf, '#ffffff', 0.15) });
    place(reg, g1, farT, fl, { shadow: false });
  }
  // 路邊設施：井與桔槔、牛車、草棚＋酒旗＋陶甕、告示板、草垛、籬笆
  {
    place(reg, g1, well(), [{ x: 4.5, y: H(4.5, 8.6), z: 8.6, ry: 0.2 }]); keep.push({ x: 4.5, z: 8.6, r: 1.4 }, { x: 6.1, z: 9.5, r: 0.5 });
    place(reg, g1, cart(), [{ x: 5.2, y: H(5.2, 17.8), z: 17.8, ry: 0.38 }]); keep.push({ x: 5.2, z: 17.8, r: 1.6 }, { x: 4.2, z: 15.2, r: 0.8 });
    place(reg, g1, shed(), [{ x: -5.0, y: H(-5, 15.5), z: 15.5, ry: Math.PI / 2 + 0.1 }]); keep.push({ x: -5, z: 15.5, r: 2.4 });
    // 酒旗
    place(reg, g1, polePlain(4.6), [{ x: -3.25, y: 0, z: 12.4 }]);
    const arm = new Prop(); arm.add('timber', box(1.3, 0.06, 0.06, 0.62, 0, 0)); place(reg, g1, arm, [{ x: -3.25, y: 4.45, z: 12.4, ry: Math.PI }]);
    const wf = new Prop(); const wg = new THREE.PlaneGeometry(0.95, 1.9).translate(0, -0.95, 0); wg.userData.keepUV = true; wf.add('wineflag', wg);
    place(reg, g1, wf, [{ x: -3.25 - 0.7, y: 4.42, z: 12.4, ry: Math.PI - 0.35 }], { shadow: false }); keep.push({ x: -3.25, z: 12.4, r: 0.3 });
    // 陶甕：大小高矮不同的一群
    const Rj = R('jar'), jl = [[], []];
    for (const p of scatter(Rj, 7, [-4.6, -3.2, 13.2, 14.8], 0.62, () => true)) jl[Rj() < 0.5 ? 0 : 1].push({ ...p, y: H(p.x, p.z), ry: Rj() * 6.28, s: Rj.range(0.8, 1.15), tint: tintOf(Rj, '#ffffff', 0.12) });
    place(reg, g1, jar(Rj, false), jl[0]); place(reg, g1, jar(Rj, true), jl[1]); keep.push({ x: -3.9, z: 14, r: 0.9 });
    // 告示板：兩根立柱、一塊木板，面向來路
    const nb = new Prop(); for (const x of [-0.85, 0.85]) nb.add('timber', cyl(0.09, 0.08, 2.5, x, 0, 0, 8)); nb.add('timber', box(2.0, 0.16, 0.16, 0, 2.35, 0)); nb.add('plank', box(1.6, 2.0, 0.06, 0, 0.45, 0.06));
    const by = H(3.6, 19.4), nry = -0.42;
    place(reg, g1, nb, [{ x: 3.6, y: by, z: 19.4, ry: nry }]); keep.push({ x: 3.6, z: 19.4, r: 1.1 });
    const ntc = new THREE.Mesh(new THREE.PlaneGeometry(1.5, 1.875), reg.mat('notice'));
    ntc.position.set(3.6 + 0.025 * Math.sin(nry), by + 1.45, 19.4 + 0.025 * Math.cos(nry));
    ntc.lookAt(ntc.position.clone().add(new THREE.Vector3(-Math.sin(nry), 0, -Math.cos(nry))));
    reg.add(ntc, 'notice', g1);
    // 草垛
    const Rh = R('hay'), hl = [];
    for (const [x, z] of [[8.6, 13.2], [11.2, 15.8], [13.0, 12.2], [9.8, 18.4], [15.5, 16.6]]) { const s = Rh.range(0.75, 1.15); hl.push({ x: x + Rh.range(-0.3, 0.3), z: z + Rh.range(-0.3, 0.3), y: H(x, z) - 0.05, ry: Rh() * 6.28, s, sy: s * Rh.range(0.85, 1.15), tint: tintOf(Rh, '#ffffff', 0.1) }); keep.push({ x, z, r: 1.6 * s }); }
    place(reg, g1, haystack(Rh), hl);
    // 籬笆：立柱間距、高度、傾斜微變，偶爾缺一段橫木
    const Rf = R('fence'), posts = [], rails = [];
    const line = (x, za, zb) => { let prev = null;
      for (let z = za; z <= zb; z += Rf.range(1.55, 1.85)) {
        const p = { x: x + Rf.range(-0.06, 0.06), z, y: H(x, z), rx: Rf.range(-0.05, 0.05), rz: Rf.range(-0.05, 0.05), sy: Rf.range(0.92, 1.08), tint: tintOf(Rf, '#ffffff', 0.12) };
        posts.push(p); keep.push({ x: p.x, z, r: 0.25 });
        if (prev) for (const hgt of [0.45, 0.85]) { if (Rf() < 0.08) continue;
          const dx = p.x - prev.x, dz = p.z - prev.z, len = Math.hypot(dx, dz);
          rails.push({ x: (p.x + prev.x) / 2, z: (p.z + prev.z) / 2, y: (p.y + prev.y) / 2 + hgt * p.sy + Rf.range(-0.03, 0.03), ry: -Math.atan2(dz, dx), sx: len + 0.12, tint: tintOf(Rf, '#ffffff', 0.12) }); }
        prev = p;
      } };
    line(-3.6, -14, 9.5); line(3.7, -14, 5.6); line(7.6, 10.5, 19.0);
    place(reg, g1, fencePost(Rf), posts); place(reg, g1, rail(), rails);
  }
  // 草叢與石頭：雜訊控制疏密，避開路面、主角路線與所有物件
  {
    const Rg = R('grass'), N = noise2(seed + 3), gl = [[], []], heroClear = (x, z) => Math.abs(x) < 2.75 && z < 33.5;
    const ok = (x, z) => !heroClear(x, z) && !(Math.abs(x) < 2.6 && z > DITCH[0] - 0.8 && z < DITCH[3] + 0.8) && z < 33.2 && !avoid(x, z, 0.3) && N(x * 0.22, z * 0.22) > 0.36;
    for (const p of scatter(Rg, 2600, [-28, 28, -6, 33], 0.42, ok)) {
      const dry = N(p.x * 0.5 + 9, p.z * 0.5) > 0.6 ? 1 : 0;
      gl[dry].push({ ...p, y: H(p.x, p.z) - 0.02, ry: Rg() * 6.28, s: Rg.range(0.7, 1.35), sy: Rg.range(0.75, 1.5), tint: tintOf(Rg, '#ffffff', 0.16) });
    }
    // 近景路肩的高草（畫面左右下角）
    for (const p of scatter(Rg, 40, [-4.2, 4.2, -3, 7], 0.35, (x, z) => Math.abs(x) > 2.85 && !avoid(x, z, 0.25))) gl[0].push({ ...p, y: H(p.x, p.z) - 0.02, ry: Rg() * 6.28, s: Rg.range(1.1, 1.5), sy: Rg.range(1.3, 1.9), tint: tintOf(Rg, '#ffffff', 0.14) });
    place(reg, g1, grassCard('grass'), gl[0], { shadow: false }); place(reg, g1, grassCard('grass2'), gl[1], { shadow: false });
    const Rp = R('pebble'), pl = [];
    for (const p of scatter(Rp, 420, [-6, 6, -5, 33], 0.25, (x, z) => Math.abs(x) > 1.7 && !(z > DITCH[0] && z < DITCH[3] && Math.abs(x) < 2.6) && !avoid(x, z, 0.1)))
      pl.push({ ...p, y: H(p.x, p.z) + 0.01, ry: Rp() * 6.28, rx: Rp.range(-0.3, 0.3), s: Rp.range(0.4, 1.3), tint: tintOf(Rp, '#ffffff', 0.15) });
    place(reg, g1, pebble(), pl, { shadow: false });
    const rl = [];
    for (const p of scatter(Rp, 26, [-14, 14, -4, 31], 2.5, (x, z) => Math.abs(x) > 3.2 && !avoid(x, z, 0.6))) rl.push({ ...p, y: H(p.x, p.z) - 0.08, ry: Rp() * 6.28, s: Rp.range(0.6, 1.4), sy: Rp.range(0.6, 1.2), tint: tintOf(Rp, '#ffffff', 0.12) });
    place(reg, g1, rock(), rl);
  }
  // 遠山：一圈起伏的山脊（只受霧影響）
  {
    const N = noise2(seed + 11), seg = 220, pos = [], idx = [];
    for (let i = 0; i <= seg; i++) {
      const a = Math.PI * (0.05 + 0.9 * i / seg), r = 420 + N(i * 0.05, 1) * 80;
      const h = 30 + N(i * 0.08, 3) * 70 + N(i * 0.3, 5) * 18;
      const x = Math.cos(a) * r, z = Math.sin(a) * r + 60;
      pos.push(x, -2, z, x, h, z);
      if (i < seg) idx.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
    }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals();
    const m = new THREE.Mesh(g, reg.mat('far')); m.material.side = THREE.DoubleSide; reg.add(m, 'far', g1);
  }
  return { H };
}
