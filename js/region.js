// 州郡與地貌：十三州劃分、地貌判定、六角格。規則層可用，不碰畫面。
import { CITIES, MAP_W, MAP_H, LON0, LAT0, KX, KY } from './data.js';
import { elevation, smooth, isSea, riverPaths, LAKES } from './geo.js';

export const lonOf = x => x / KX + LON0, latOf = y => LAT0 - y / KY;

// 東漢州部（交州不在地圖內）
export const ZHOU = {
  幽州: '薊 北平', 冀州: '南皮 鄴 井陘關', 并州: '晉陽 上黨', 青州: '平原 北海 東萊港', 兗州: '濮陽 陳留 白馬津 倉亭津',
  司隸: '河東 洛陽 弘農 長安 虎牢關 潼關 孟津 武關 散關', 涼州: '安定 天水 武威', 豫州: '許昌 汝南 譙 小沛', 徐州: '下邳 廣陵',
  揚州: '壽春 廬江 柴桑 豫章 秣陵 吳 會稽 合肥 濡須口 京口 句章港', 荊州: '宛 襄陽 江陵 江夏 長沙 武陵 零陵 桂陽 上庸 夷陵關 江津 夏口 巴丘 新野',
  益州: '漢中 成都 梓潼 江州 永安 陽平關 劍閣 越巂 建寧 永昌',
};
export const ZHOU_NAMES = Object.keys(ZHOU);
const ZOF = {};
for (const [z, s] of Object.entries(ZHOU)) for (const n of s.split(' ')) ZOF[n] = z;
// 據點所屬的州（未列名者取最近的已列名據點）
export function zhouOfCity(c) {
  if (ZOF[c.name]) return ZOF[c.name];
  let bd = 1e9, bz = null;
  for (const n of CITIES) if (ZOF[n.name]) { const d = (n.x - c.x) ** 2 + (n.y - c.y) ** 2; if (d < bd) { bd = d; bz = ZOF[n.name]; } }
  return bz;
}
// 州內所有「城」（不含關卡、港口）：s 為遊戲狀態
export const zhouCities = (s, z) => s.cities.filter(c => c.kind === 'city' && zhouOfCity(c) === z);
// 邏輯座標所在的州（以最近據點劃分，邊界略加起伏）；海上回傳 null
export function zhouAt(x, y) {
  if (x < 0 || y < 0 || x > MAP_W || y > MAP_H || isSea(x, y)) return null;
  const jx = x + (smooth(x, y, 9, 4) - 0.5) * 14, jy = y + (smooth(x, y, 9, 8) - 0.5) * 14;
  let best = 1e9, bn = null;
  for (const n of CITIES) { const d = (n.x - jx) ** 2 + (n.y - jy) ** 2 * 1.2; if (d < best) { best = d; bn = n; } }
  return bn ? zhouOfCity(bn) : null;
}

// ---------- 地貌 ----------
// move：與 terrain.js 行軍地形的對應
export const BIOME = {
  sea: { n: '海', c: [38, 70, 88], move: 'water' },
  lake: { n: '湖', c: [52, 98, 112], move: 'water' },
  steppe: { n: '草原', c: [150, 152, 88], move: 'plain' },
  desert: { n: '戈壁', c: [190, 164, 112], move: 'plain' },
  loess: { n: '黃土', c: [184, 150, 92], move: 'hill' },
  plain: { n: '平原', c: [150, 160, 96], move: 'plain' },
  paddy: { n: '水田', c: [104, 148, 84], move: 'plain' },
  hill: { n: '丘陵', c: [136, 132, 80], move: 'hill' },
  forest: { n: '森林', c: [62, 102, 58], move: 'forest' },
  jungle: { n: '瘴林', c: [44, 88, 56], move: 'forest' },
  marsh: { n: '沼澤', c: [84, 116, 96], move: 'marsh' },
  mountain: { n: '山地', c: [118, 102, 82], move: 'mountain' },
};
export function inLake(x, y, pad = 0) {
  for (const L of LAKES) { const [lx, ly] = L.x, dx = (x - lx) / (L.rx + pad), dy = (y - ly) / (L.ry + pad * 0.8); if (dx * dx + dy * dy < 1) return true; }
  return false;
}
export function biomeAt(x, y, e = elevation(x, y)) {
  if (isSea(x, y)) return 'sea';
  if (inLake(x, y)) return 'lake';
  // 氣候帶邊界加上起伏，避免一刀切的直線
  const lon = lonOf(x) + (smooth(x, y, 26, 141) - 0.5) * 3, lat = latOf(y) + (smooth(x, y, 26, 143) - 0.5) * 2.4;
  if (e > 0.56) return 'mountain';
  if (lon < 104 && lat > 36.3) return 'desert';
  if (lat > 40.5 && lon < 119.5) return 'steppe';
  if (lon > 104 && lon < 111.6 && lat > 34.8 && lat < 39.8 && e > 0.24) return 'loess';
  if (inLake(x, y, 5) && e < 0.3) return 'marsh';
  if (e < 0.16 && y > 150 && smooth(x, y, 20, 91) > 0.6) return 'marsh';
  const f = smooth(x * 2, y * 2, 40, 83) * 0.72 + smooth(x * 6, y * 6, 10, 87) * 0.28 + 0.06;
  if (lat < 27.2 && f > 0.42) return 'jungle';
  if (f > 0.74 && e <= 0.6) return 'forest';
  if (e > 0.36) return 'hill';
  return lat < 32.6 ? 'paddy' : 'plain';
}

export function riverDist(x, y) {
  let best = 1e9, w = 0, name = null;
  for (const r of riverPaths) {
    for (let i = 0; i < r.pts.length - 1; i++) {
      const [ax, ay] = r.pts[i], [bx, by] = r.pts[i + 1];
      if (Math.min(ax, bx) - 4 > x || Math.max(ax, bx) + 4 < x || Math.min(ay, by) - 4 > y || Math.max(ay, by) + 4 < y) continue;
      const vx = bx - ax, vy = by - ay, l2 = vx * vx + vy * vy || 1;
      let t = ((x - ax) * vx + (y - ay) * vy) / l2; t = Math.max(0, Math.min(1, t));
      const d = Math.hypot(x - ax - vx * t, y - ay - vy * t);
      if (d < best) { best = d; w = r.w; name = r.name; }
    }
  }
  return { d: best, w, name };
}

// ---------- 六角格（尖頂、奇數列右移） ----------
export const HEX_R = 2;                         // 邏輯單位
export const HEX_W = Math.sqrt(3) * HEX_R, HEX_H = 1.5 * HEX_R;
export const HEX_COLS = Math.ceil(MAP_W / HEX_W) + 1, HEX_ROWS = Math.ceil(MAP_H / HEX_H) + 1;
export const hexCenter = (q, r) => [q * HEX_W + (r & 1 ? HEX_W / 2 : 0), r * HEX_H];
export function hexAt(x, y) {
  // 以最近中心判定
  const r0 = Math.round(y / HEX_H);
  let best = null, bd = 1e9;
  for (let r = r0 - 1; r <= r0 + 1; r++) {
    const q0 = Math.round((x - (r & 1 ? HEX_W / 2 : 0)) / HEX_W);
    for (let q = q0 - 1; q <= q0 + 1; q++) { const [cx, cy] = hexCenter(q, r), d = (cx - x) ** 2 + (cy - y) ** 2; if (d < bd) { bd = d; best = [q, r]; } }
  }
  return best;
}
// 每格：{ b: 地貌, e: 高度, river: 河名或 null }（懶計算）
let HEXES = null;
export function hexes() {
  if (HEXES) return HEXES;
  HEXES = new Array(HEX_COLS * HEX_ROWS);
  for (let r = 0; r < HEX_ROWS; r++) for (let q = 0; q < HEX_COLS; q++) {
    const [x, y] = hexCenter(q, r), e = elevation(x, y), b = biomeAt(x, y, e);
    const rd = b === 'sea' || b === 'lake' ? null : riverDist(x, y);
    HEXES[r * HEX_COLS + q] = { q, r, x, y, e, b, river: rd && rd.d < rd.w * 0.3 + 0.9 ? rd.name : null };
  }
  return HEXES;
}
export const hexInfo = (q, r) => (q < 0 || r < 0 || q >= HEX_COLS || r >= HEX_ROWS ? null : hexes()[r * HEX_COLS + q]);
