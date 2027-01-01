// 主角：沿用即時會戰的寫實 3D 戟兵（img/rt3d/ji-*），只讀不改。
// 從頂點動畫算出兩件事，讓腳貼地、步速對得上動作：
//   1. 每一格最低點（著地的腳）→ 把整個人往下放，最低點剛好在地面
//   2. 著地腳在相鄰兩格往後滑多少 → 主角就往前走多少（腳不打滑）
import * as THREE from '../vendor/three.module.min.js';
import { loadUnit, Crowd } from '../rt3d.js';
import { CONTACT } from './mats.js';

export async function makeHero(scene, L) {
  const U = await loadUnit(L.hero.unit);
  // vat.bin：每格一列、每頂點 RGBA16UI，RGB 是量化到包圍盒的位置
  const raw = U.tv.image.data, m = U.meta, c = m.clips[L.hero.clip], nv = m.nv, lo = m.lo, sp = m.hi.map((h, i) => h - lo[i]);
  const P = f => { const o = new Float32Array(nv * 3), base = f * m.w * 4;
    for (let v = 0; v < nv; v++) { const k = base + v * 4; for (let j = 0; j < 3; j++) o[v * 3 + j] = lo[j] + raw[k + j] / 65535 * sp[j]; } return o; };
  const fr = []; for (let i = 0; i < c.n; i++) fr.push(P(c.row + i));
  const minY = fr.map(p => { let mn = 1e9; for (let v = 0; v < nv; v++) mn = Math.min(mn, p[v * 3 + 1]); return mn; });
  const adv = fr.map((p, i) => { const q = fr[(i + 1) % c.n]; let s = 0, n = 0;
    for (let v = 0; v < nv; v++) if (p[v * 3 + 1] < minY[i] + 0.03 && q[v * 3 + 1] < minY[(i + 1) % c.n] + 0.03) { s += q[v * 3 + 2] - p[v * 3 + 2]; n++; }
    return n ? Math.max(0, -s / n) : 0; });
  const cyc = adv.reduce((a, b) => a + b, 0), sc = L.hero.scale;
  // 兩隻腳每一格的位置與離地高度（給地面畫接觸陰影）：腳底附近的頂點，依左右分開
  const feet = fr.map((p, i) => [-1, 1].map(sd => {
    let mn = 1e9; for (let v = 0; v < nv; v++) if (p[v * 3 + 1] < 0.3 && (p[v * 3] - 0.015) * sd > 0) mn = Math.min(mn, p[v * 3 + 1]);
    let x = 0, z = 0, n = 0; for (let v = 0; v < nv; v++) if (p[v * 3 + 1] < mn + 0.05 && (p[v * 3] - 0.015) * sd > 0) { x += p[v * 3]; z += p[v * 3 + 2]; n++; }
    return [x / n, z / n, mn - minY[i]];
  }));
  const crowd = new Crowd(scene, U, 1);
  crowd.mesh.castShadow = false;
  // t 秒時的根位置與動作格
  const at = t => {
    const F = t * c.fps, cy = Math.floor(F / c.n), r = F - cy * c.n, a = Math.floor(r), fa = r - a, b = (a + 1) % c.n;
    let z = cy * cyc; for (let i = 0; i < a; i++) z += adv[i]; z += fa * adv[a];
    const y = -(minY[a] + (minY[b] - minY[a]) * fa);
    const ft = [0, 1].map(k => { const A = feet[a][k], B = feet[b][k]; return [0, 1, 2].map(j => (A[j] + (B[j] - A[j]) * fa) * sc); });
    const rz = L.hero.z0 + z * sc;
    return { z: rz, y: y * sc, ph: F / c.n, feet: ft.map(f => [L.hero.x + f[0], rz + f[1], f[2]]) };
  };
  const speed = cyc / c.n * c.fps * sc; // 公尺／秒（平均）
  return {
    U, speed, at,
    update(t) {
      const s = at(t);
      crowd.begin(); crowd.add(L.hero.x, s.y, s.z, Math.PI / 2, sc, L.hero.clip, s.ph, 1); crowd.end();
      CONTACT.body.value.set(L.hero.x, s.z + 0.05, 0, 0);
      CONTACT.f0.value.set(...s.feet[0], 0); CONTACT.f1.value.set(...s.feet[1], 0);
      return s;
    },
  };
}
