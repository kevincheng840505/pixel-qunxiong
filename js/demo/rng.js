// 固定種子的亂數：同一個種子、同一個名字，永遠得到同一串數字（和呼叫順序無關，各物件各用一條）
export function rng(seed, name = '') {
  let h = seed >>> 0;
  for (let i = 0; i < name.length; i++) h = Math.imul(h ^ name.charCodeAt(i), 2654435761) >>> 0;
  let a = h || 1;
  const r = () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  r.range = (lo, hi) => lo + (hi - lo) * r();
  r.pick = arr => arr[Math.floor(r() * arr.length)];
  r.jit = (v, f) => v * (1 + (r() * 2 - 1) * f);
  return r;
}
// 平滑的值雜訊（2D），給地面、草叢疏密用
export function noise2(seed) {
  const R = rng(seed, 'noise'), P = new Float32Array(512);
  for (let i = 0; i < 512; i++) P[i] = R();
  const h = (x, y) => P[((x * 73856093) ^ (y * 19349663)) & 511];
  const s = t => t * t * (3 - 2 * t);
  return (x, y) => {
    const xi = Math.floor(x), yi = Math.floor(y), fx = s(x - xi), fy = s(y - yi);
    const a = h(xi, yi), b = h(xi + 1, yi), c = h(xi, yi + 1), d = h(xi + 1, yi + 1);
    return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy;
  };
}
