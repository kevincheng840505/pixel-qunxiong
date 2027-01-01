// 幾何小工具：所有尺寸都是公尺。每個物件拆成「材質種類 → 幾何」，同種類合併成一份網格，再用實例化擺很多個。
import * as THREE from '../vendor/three.module.min.js';
import { mergeGeometries } from '../vendor/BufferGeometryUtils.js';

const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _v = new THREE.Vector3(), _s = new THREE.Vector3();
export const ni = g => (g.index ? g.toNonIndexed() : g);

// 依每個三角形的面向，把座標（公尺）投成貼圖座標；s = 每公尺幾個貼圖單位
export function cubeUV(g, s = 1) {
  g = ni(g);
  const p = g.attributes.position, uv = new Float32Array(p.count * 2), a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), n = new THREE.Vector3();
  for (let i = 0; i < p.count; i += 3) {
    a.fromBufferAttribute(p, i); b.fromBufferAttribute(p, i + 1); c.fromBufferAttribute(p, i + 2);
    n.subVectors(c, b).cross(_v.subVectors(a, b));
    const ax = Math.abs(n.x), ay = Math.abs(n.y), az = Math.abs(n.z);
    for (let k = 0; k < 3; k++) {
      const x = p.getX(i + k), y = p.getY(i + k), z = p.getZ(i + k);
      let u, v;
      if (ay >= ax && ay >= az) { u = x; v = z; } else if (ax >= az) { u = z; v = y; } else { u = x; v = y; }
      uv[(i + k) * 2] = u * s; uv[(i + k) * 2 + 1] = v * s;
    }
  }
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  return g;
}
export function xf(g, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = sx, sz = sx) {
  _m.compose(_v.set(x, y, z), _q.setFromEuler(_e.set(rx, ry, rz, 'YXZ')), _s.set(sx, sy, sz));
  return g.applyMatrix4(_m);
}
// 方塊：(x, z) 是底面中心，y 是底面高度
export const box = (w, h, d, x = 0, y = 0, z = 0, ry = 0, rx = 0, rz = 0) => xf(new THREE.BoxGeometry(w, h, d).translate(0, h / 2, 0), x, y, z, rx, ry, rz);
export const cyl = (r0, r1, h, x = 0, y = 0, z = 0, seg = 10, rx = 0, rz = 0) => xf(new THREE.CylinderGeometry(r1, r0, h, seg, 1).translate(0, h / 2, 0), x, y, z, rx, 0, rz);
// 兩點之間的木條／圓棍
function orient(g, a, b) {
  const d = _v.subVectors(b, a), len = d.length(), up = Math.abs(d.y / len) > 0.98 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0);
  g.scale(1, 1, len);
  _m.identity().lookAt(a, b, up); g.applyMatrix4(_m);   // identity：_m 是共用的，不清掉會留著上一次的位移
  const mid = new THREE.Vector3().addVectors(a, b).multiplyScalar(0.5); g.translate(mid.x, mid.y, mid.z);
  return g;
}
export const beam = (a, b, w, h = w) => orient(new THREE.BoxGeometry(w, h, 1), V(a), V(b));
export const rod = (a, b, r0, r1 = r0, seg = 8) => orient(new THREE.CylinderGeometry(r1, r0, 1, seg, 1).rotateX(Math.PI / 2), V(a), V(b));
export const V = p => (p.isVector3 ? p : new THREE.Vector3(p[0], p[1], p[2]));

// 多邊形 (z, y) 沿 x 方向擠出（城牆斷面）
export function extrudeX(poly, x0, x1) {
  const pos = [], push = (...v) => pos.push(...v);
  const n = poly.length;
  for (let i = 0; i < n; i++) {
    const [z0, y0] = poly[i], [z1, y1] = poly[(i + 1) % n];
    push(x0, y0, z0, x1, y0, z0, x1, y1, z1, x0, y0, z0, x1, y1, z1, x0, y1, z1);
  }
  for (let i = 1; i < n - 1; i++) {
    const A = poly[0], B = poly[i], C = poly[i + 1];
    push(x0, A[1], A[0], x0, C[1], C[0], x0, B[1], B[0]);
    push(x1, A[1], A[0], x1, B[1], B[0], x1, C[1], C[0]);
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.computeVertexNormals();
  return g;
}
// 廡殿頂（四坡）：簷口半寬 ex、半深 ez、簷高 y0；正脊半長 rx、脊高 y1。貼圖 u 沿簷口、v 沿坡面（公尺）
export function hipRoof(ex, ez, y0, rx, y1) {
  const pos = [], uv = [];
  const quad = (P, U) => { for (const k of [0, 1, 2, 0, 2, 3]) { pos.push(...P[k]); uv.push(...U[k]); } };
  const tri = (P, U) => { for (const k of [0, 1, 2]) { pos.push(...P[k]); uv.push(...U[k]); } };
  const sf = Math.hypot(ez, y1 - y0), ss = Math.hypot(ex - rx, y1 - y0);
  quad([[-ex, y0, -ez], [ex, y0, -ez], [rx, y1, 0], [-rx, y1, 0]], [[-ex, 0], [ex, 0], [rx, sf], [-rx, sf]]);
  quad([[ex, y0, ez], [-ex, y0, ez], [-rx, y1, 0], [rx, y1, 0]], [[ex, 0], [-ex, 0], [-rx, sf], [rx, sf]]);
  tri([[ex, y0, -ez], [ex, y0, ez], [rx, y1, 0]], [[-ez, 0], [ez, 0], [0, ss]]);
  tri([[-ex, y0, ez], [-ex, y0, -ez], [-rx, y1, 0]], [[-ez, 0], [ez, 0], [0, ss]]);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.computeVertexNormals(); g.userData.keepUV = true;
  return g;
}
// 翻面（屋簷底下從地面看得到）
export function flip(g) {
  g = ni(g).clone(); const p = g.attributes.position, uv = g.attributes.uv;
  for (let i = 0; i < p.count; i += 3) for (const A of [p, uv].filter(Boolean)) {
    const s = A.itemSize; for (let k = 0; k < s; k++) { const t = A.array[(i + 1) * s + k]; A.array[(i + 1) * s + k] = A.array[(i + 2) * s + k]; A.array[(i + 2) * s + k] = t; }
  }
  g.computeVertexNormals(); return g;
}

// 一個物件 = { 種類: [幾何…] }
export class Prop {
  constructor() { this.parts = {}; }
  add(kind, g, uvScale = 1) {
    if (!g.userData.keepUV) g = cubeUV(g, uvScale); else g = ni(g);
    if (!g.attributes.normal) g.computeVertexNormals();
    for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(k)) g.deleteAttribute(k);
    (this.parts[kind] ||= []).push(g); return this;
  }
  merged() { const o = {}; for (const [k, gs] of Object.entries(this.parts)) o[k] = mergeGeometries(gs); return o; }
}
