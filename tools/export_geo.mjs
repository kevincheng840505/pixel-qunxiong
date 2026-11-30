// 匯出全圖地理取樣給 tools/bake_shanshui.py 烘焙用：node tools/export_geo.mjs <輸出資料夾> [每單位取樣數]
import fs from 'fs';
import { MAP_W, MAP_H, CITIES } from '../js/data.js';
import { elevation, isSea, riverPaths, LAKES } from '../js/geo.js';
import { biomeAt, BIOME } from '../js/region.js';
const out = process.argv[2] || 'build', N = +(process.argv[3] || 4);
fs.mkdirSync(out, { recursive: true });
const nx = MAP_W * N + 1, ny = MAP_H * N + 1, BI = Object.keys(BIOME);
const E = new Float32Array(nx * ny), B = new Uint8Array(nx * ny), S = new Uint8Array(nx * ny);
for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
  const x = i / N, y = j / N, k = j * nx + i, e = elevation(x, y);
  E[k] = e; S[k] = isSea(x, y) ? 1 : 0; B[k] = BI.indexOf(biomeAt(x, y, e));
}
fs.writeFileSync(`${out}/elev.f32`, Buffer.from(E.buffer));
fs.writeFileSync(`${out}/biome.u8`, Buffer.from(B.buffer));
fs.writeFileSync(`${out}/sea.u8`, Buffer.from(S.buffer));
fs.writeFileSync(`${out}/meta.json`, JSON.stringify({
  N, nx, ny, W: MAP_W, H: MAP_H, BI,
  rivers: riverPaths.map(r => ({ name: r.name, w: r.w, pts: r.pts })),
  lakes: LAKES.map(L => ({ x: L.x[0], y: L.x[1], rx: L.rx, ry: L.ry })),
  cities: CITIES.map(c => ({ id: c.id, x: c.x, y: c.y, kind: c.kind, size: c.size })),
}));
console.log('exported', nx, ny);
