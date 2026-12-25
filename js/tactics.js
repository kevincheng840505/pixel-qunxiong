// 戰術戰場：六角格攻城戰。規則層，不碰畫面。
// 座標為 odd-r 位移（尖頂六角），q = 欄、r = 列。
import { TRAITS } from './data.js';
import { rand, chance, clamp, gen, city, defendersIn, pick } from './rules.js';
import { annotateBonds, BOND_ATK, FOE_ATK } from './intrigue.js';
import { ELITES, FORMS, elitesOf } from './elite.js';
import { bl } from './facility.js';
import { sigOf, SIG_ATK, SIG_TAC } from './signature.js';
export { ELITES, FORMS };

export const COLS = 16, ROWS = 11;
export const MAX_TURNS = 20;

export const TYPES = {
  spear: { name: '槍兵', glyph: '槍', mv: 4, atk: 1.0, def: 1.1, range: 1 },
  cav:   { name: '騎兵', glyph: '騎', mv: 6, atk: 1.15, def: 0.9, range: 1 },
  bow:   { name: '弓兵', glyph: '弓', mv: 3, atk: 0.85, def: 0.85, range: 2 },
  siege: { name: '衝車', glyph: '車', mv: 3, atk: 0.45, def: 0.7, range: 1 },
};
const BEATS = { spear: 'cav', cav: 'bow', bow: 'spear' };
// 水戰：同一兵種改乘戰船。艨艟衝撞、走舸輕快、樓船居高射擊、火船（衝車部隊改裝）撞上即放火
export const SHIPS = {
  spear: { name: '艨艟', glyph: '艨', mv: 4, atk: 1.1, def: 1.0, range: 1 },
  cav:   { name: '走舸', glyph: '舸', mv: 5, atk: 0.95, def: 0.85, range: 1 },
  bow:   { name: '樓船', glyph: '樓', mv: 3, atk: 0.9, def: 1.2, range: 2 },
  siege: { name: '火船', glyph: '火', mv: 4, atk: 0.8, def: 0.6, range: 1 },
};
// 地形防禦係數：水戰時江面是常態，不另計
export const tdef = (b, t) => (b && b.water && t === 'river' ? 1 : TERRAIN[t].def);
export const typeOf = (b, u) => (b && b.water ? SHIPS : TYPES)[u.type];
// 野戰地形（依兩軍相遇處的實際地形）：P 平原、H 丘陵、F 林地、M 山地、G 山道、S 沼澤、R 渡口
export const FIELD_KIND = { P: '平原', H: '丘陵', F: '林地', M: '山地', G: '山道', S: '沼澤', R: '渡口' };

export const TERRAIN = {
  plain:    { name: '平原', cost: 1, def: 1.0 },
  forest:   { name: '林地', cost: 2, def: 0.8 },
  hill:     { name: '丘陵', cost: 2, def: 0.85 },
  mountain: { name: '山岳', cost: 99, def: 1 },
  river:    { name: '河川', cost: 3, def: 1.2 },
  wall:     { name: '城牆', cost: 1, def: 0.6 },
  gate:     { name: '城門', cost: 1, def: 0.7 },
  inner:    { name: '城內', cost: 1, def: 0.95 },
  keep:     { name: '本陣', cost: 1, def: 0.85 },
};

export const TACTICS = {
  fire:    { name: '火計', cost: 30, range: 2, desc: '在目標處放火，連續燃燒兩回合' },
  confuse: { name: '混亂', cost: 25, range: 2, desc: '使敵軍混亂，下回合無法行動' },
  rouse:   { name: '鼓舞', cost: 20, range: 0, desc: '解除自身與鄰近友軍混亂，並提振氣力' },
  rocks:   { name: '落石', cost: 30, range: 1, desc: '自丘陵或城牆投下落石，打擊所有相鄰敵軍' },
};

// ---------- 六角格工具 ----------
export const key = (q, r) => q + ',' + r;
export function toCube(q, r) { const x = q - (r - (r & 1)) / 2; return [x, -x - r, r]; }
export function dist(a, b) {
  const [ax, ay, az] = toCube(a.q, a.r), [bx, by, bz] = toCube(b.q, b.r);
  return Math.max(Math.abs(ax - bx), Math.abs(ay - by), Math.abs(az - bz));
}
const DIRS = [[[1, 0], [0, -1], [-1, -1], [-1, 0], [-1, 1], [0, 1]], [[1, 0], [1, -1], [0, -1], [-1, 0], [0, 1], [1, 1]]];
export function neighbors(q, r) {
  return DIRS[r & 1].map(([dq, dr]) => ({ q: q + dq, r: r + dr })).filter(h => h.q >= 0 && h.q < COLS && h.r >= 0 && h.r < ROWS);
}

// ---------- 地圖生成 ----------
function noise(seed, q, r) {
  let h = (q * 374761393 + r * 668265263 + seed * 982451653) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

export function buildMap(c) {
  const seed = c.id * 97 + 13;
  const tiles = [];
  const big = c.size === '大';
  const gates = big ? [3, 7] : [5];
  const wallQ = 11;
  for (let r = 0; r < ROWS; r++) for (let q = 0; q < COLS; q++) {
    let t = 'plain';
    const n = noise(seed, q, r), n2 = noise(seed + 7, q >> 1, r >> 1);
    if (q < wallQ - 1) {
      if (c.terrain === 'M') t = n2 > 0.55 ? (n > 0.8 ? 'mountain' : 'hill') : n > 0.8 ? 'forest' : 'plain';
      else if (c.terrain === 'F') t = n2 > 0.45 ? 'forest' : n > 0.88 ? 'hill' : 'plain';
      else t = n > 0.9 ? 'forest' : n > 0.84 ? 'hill' : 'plain';
      if (q <= 1) t = t === 'mountain' ? 'plain' : t;
    } else if (q === wallQ) t = gates.includes(r) ? 'gate' : 'wall';
    else t = 'inner';
    tiles.push({ q, r, t, fire: 0 });
  }
  // 河川：縱向穿過戰場中段
  if (c.terrain === 'R' || noise(seed, 99, 1) > 0.6) {
    let q = 6 + Math.floor(noise(seed, 5, 5) * 2);
    for (let r = 0; r < ROWS; r++) {
      tiles[r * COLS + q].t = 'river';
      if (noise(seed, r, 77) > 0.6) q = clamp(q + (noise(seed, r, 78) > 0.5 ? 1 : -1), 4, 8);
    }
    // 渡口
    const ford = 2 + Math.floor(noise(seed, 3, 3) * 7);
    for (const r of [ford]) for (let qq = 4; qq <= 9; qq++) if (tiles[r * COLS + qq].t === 'river') tiles[r * COLS + qq].t = 'plain';
  }
  // 護城河前清出空地
  for (let r = 0; r < ROWS; r++) { const t = tiles[r * COLS + wallQ - 1]; if (t.t === 'mountain' || t.t === 'river') t.t = 'plain'; }
  const keepR = 5;
  tiles[keepR * COLS + 14].t = 'keep';
  return { tiles, gates: gates.map(r => ({ q: wallQ, r })), keep: { q: 14, r: keepR } };
}

// 野戰地圖：無城牆，依相遇處的地形生成；水戰時整片江面，兩岸蘆葦灘地
export function buildFieldMap(seed, terrain, water) {
  const tiles = [];
  const gorge = terrain === 'G';
  // 山道：南北兩側是山，中間一條蜿蜒谷道
  let mid = 5;
  const lane = [];
  for (let q = 0; q < COLS; q++) { if (noise(seed, q, 31) > 0.7) mid = clamp(mid + (noise(seed, q, 32) > 0.5 ? 1 : -1), 4, 6); lane.push(mid); }
  for (let r = 0; r < ROWS; r++) for (let q = 0; q < COLS; q++) {
    const n = noise(seed, q, r), n2 = noise(seed + 7, q >> 1, r >> 1);
    let t = 'plain';
    if (water) {
      t = q >= 2 && q <= 13 ? 'river' : n > 0.6 ? 'forest' : 'plain';
      if (t === 'river' && q >= 5 && q <= 10 && noise(seed, q, r + 50) > 0.93) t = 'plain';   // 江心沙洲
    } else if (gorge) {
      const d = Math.abs(r - lane[q]);
      t = d <= 1 ? (n > 0.85 ? 'forest' : 'plain') : d === 2 ? (n > 0.5 ? 'hill' : 'forest') : 'mountain';
    } else if (terrain === 'M') t = n2 > 0.55 ? (n > 0.82 ? 'mountain' : 'hill') : n > 0.8 ? 'forest' : 'plain';
    else if (terrain === 'H') t = n2 > 0.4 ? (n > 0.3 ? 'hill' : 'forest') : n > 0.85 ? 'hill' : 'plain';
    else if (terrain === 'F') t = n2 > 0.45 ? 'forest' : n > 0.88 ? 'hill' : 'plain';
    else if (terrain === 'S') t = n2 > 0.5 && n > 0.35 ? 'river' : n > 0.7 ? 'forest' : 'plain';   // 沼澤：水窪與蘆葦叢
    else t = n > 0.9 ? 'forest' : n > 0.84 ? 'hill' : 'plain';
    if (!water && !gorge && (q <= 1 || q >= COLS - 2)) t = t === 'mountain' || t === 'river' ? 'plain' : t;
    if (gorge && (q <= 1 || q >= COLS - 2) && Math.abs(r - lane[q]) <= 2) t = 'plain';
    tiles.push({ q, r, t, fire: 0 });
  }
  if (!water && terrain === 'R') {
    let q = 7;
    for (let r = 0; r < ROWS; r++) { tiles[r * COLS + q].t = 'river'; if (noise(seed, r, 77) > 0.6) q = clamp(q + (noise(seed, r, 78) > 0.5 ? 1 : -1), 5, 10); }
    const ford = 2 + Math.floor(noise(seed, 3, 3) * 7);
    for (let qq = 4; qq <= 11; qq++) if (tiles[ford * COLS + qq].t === 'river') tiles[ford * COLS + qq].t = 'plain';
  }
  return { tiles, lane: gorge ? lane : null };
}

function createField(s, plan) {
  const map = buildFieldMap(plan.seed || 1, plan.terrain || 'P', plan.water);
  const wseed = noise(plan.seed || 1, 5, 9);
  const b = {
    field: true, water: !!plan.water, kind: plan.water ? '江上' : FIELD_KIND[plan.terrain] || '平原', ambush: !!plan.ambush,
    wind: plan.water ? { dir: wseed > 0.5 ? 1 : -1, str: 1 + Math.floor(noise(plan.seed || 1, 6, 9) * 2), name: wseed > 0.5 ? '西風' : '東風' } : null, cityId: null, cityName: plan.name || '野外', atk: plan.faction, def: plan.defFaction,
    tiles: map.tiles, keep: null, turn: 1, side: 'A', units: [], log: [], maxTurns: 12,
    gateHp: {}, gateMax: 1, over: false, winner: null, capturedA: [], capturedD: [],
    winter: s.season === 3, startA: 0, startD: 0, seq: 0, form: { A: plan.form || 'none', D: plan.defForm || 'none' }, forge: { A: plan.forge || 0, D: plan.defForge || 0 }, tower: 0,
  };
  let slotsA = [[1, 5], [1, 3], [1, 7], [0, 4], [0, 6]], slotsD = [[14, 5], [14, 3], [14, 7], [15, 4], [15, 6]];
  if (plan.water) { slotsA = [[3, 5], [3, 3], [3, 7], [2, 4], [2, 6]]; slotsD = [[12, 5], [12, 3], [12, 7], [13, 4], [13, 6]]; }
  if (plan.ambush) {
    // 伏兵：敵軍行至中段，伏兵自兩側與前方殺出
    slotsD = [[9, 5], [10, 4], [10, 6], [9, 3], [9, 7]];
    slotsA = [[6, 5], [9, 1], [9, 9], [6, 3], [6, 7]];
    if (map.lane) { const L = map.lane; slotsD = [[9, L[9]], [10, L[10]], [10, L[10] - 1], [9, L[9] - 1], [9, L[9] + 1]]; slotsA = [[6, L[6]], [8, L[8] - 2], [8, L[8] + 2], [13, L[13]], [6, L[6] - 1]]; }
  }
  else if (map.lane) {
    // 山道：沿谷道前後排開
    const L = map.lane;
    slotsA = [[1, L[1]], [1, L[1] - 1], [1, L[1] + 1], [0, L[0]], [2, L[2] + 1]];
    slotsD = [[14, L[14]], [14, L[14] - 1], [14, L[14] + 1], [15, L[15]], [13, L[13] + 1]];
  }
  const place = (side, units, slots) => units.forEach((u, i) => {
    const [q, r] = slots[i];
    const t = tileAt(b, q, r); if (t.t === 'mountain' || (t.t === 'river' && !plan.water)) t.t = 'plain';
    addUnit(b, side, u.genId ? gen(s, u.genId) : null, u.troops, u.type, q, r, u.elite);
  });
  place('A', plan.units, slotsA);
  place('D', plan.defUnits, slotsD);
  applyFatigue(b, plan);
  // 伏兵：守方（被伏擊者）第一回合陷入混亂，士卒驚惶
  if (plan.ambush) for (const u of b.units) if (u.side === 'D' && (u === b.units.find(x => x.side === 'D') || rand(s) < 0.5)) { u.conf = 2; u.energy = Math.max(0, u.energy - 15); }
  b.startA = b.units.filter(u => u.side === 'A').reduce((a, u) => a + u.troops, 0);
  b.startD = b.units.filter(u => u.side === 'D').reduce((a, u) => a + u.troops, 0);
  b.log.push(`第 1 回合・${plan.ambush ? '伏兵四起！敵軍猝不及防，陷入混亂' : b.water ? `兩軍船隊在江上相遇，${b.wind.name}${b.wind.str > 1 ? '正急' : '徐來'}` : `兩軍在${b.kind}遭遇`}`);
  return b;
}

// ---------- 建立戰鬥 ----------
// plan.units: [{ genId, troops, type }]
export function createTactical(s, plan) {
  if (plan.field) { const fb = createField(s, plan); annotateBonds(s, fb); return fb; }
  const c = city(s, plan.to);
  const map = buildMap(c);
  const b = {
    cityId: c.id, cityName: c.name, atk: plan.faction, def: c.owner,
    tiles: map.tiles, keep: map.keep, turn: 1, side: 'A', units: [], log: [], maxTurns: MAX_TURNS,
    gateHp: {}, gateMax: 0, over: false, winner: null, capturedA: [], capturedD: [],
    winter: s.season === 3, startA: 0, startD: 0, seq: 0, form: { A: plan.form || 'none', D: 'none' },
    forge: { A: plan.forge || 0, D: bl(c, 'forge') }, tower: bl(c, 'tower'),
  };
  b.gateMax = Math.round(800 + c.wall * 3);
  for (const g of map.gates) b.gateHp[key(g.q, g.r)] = b.gateMax;
  // 攻方佈陣：左側三欄
  const slotsA = [[1, 5], [1, 3], [1, 7], [0, 4], [0, 6], [2, 2], [2, 8]];
  plan.units.forEach((u, i) => {
    const g = gen(s, u.genId);
    const [q, r] = slotsA[i];
    addUnit(b, 'A', g, u.troops, u.type, q, r, u.elite);
  });
  // 守方
  const gens = c.owner ? defendersIn(s, c.id, c.owner).sort((a, b2) => (b2.str + b2.int) - (a.str + a.int)).slice(0, 5) : [];
  const n = gens.length || (c.troops > 0 ? Math.min(3, Math.max(1, Math.round(c.troops / 2500))) : 0);
  if (n && c.troops > 0) {
    const gatePos = map.gates;
    // 守軍佈陣：城門兩側城牆優先，其次城內與本陣
    const slotsD = [];
    const push = (q, r) => { if (r >= 0 && r < ROWS && !slotsD.some(([x, y]) => x === q && y === r)) slotsD.push([q, r]); };
    for (const g of gatePos) { push(11, g.r - 1); push(11, g.r + 1); }
    push(13, gatePos[0].r); push(14, 5); push(11, gatePos[0].r - 3); push(11, gatePos[0].r + 3);
    const weights = gens.length ? gens.map(g => g.str + 50) : Array(n).fill(1);
    const wsum = weights.reduce((a, x) => a + x, 0);
    for (let i = 0; i < n; i++) {
      const g = gens[i] || null;
      let type = g ? (g.int >= 75 && g.str < 80 ? 'bow' : (TRAITS[g.trait] && TRAITS[g.trait].pref === 'cav') ? 'cav' : (TRAITS[g.trait] && TRAITS[g.trait].pref) || 'spear') : (i === 1 ? 'bow' : 'spear');
      if (i > 0 && i < 3 && type === 'cav') type = 'bow'; // 城牆上不放騎兵
      const [q, r] = slotsD[i];
      const el = c.owner && elitesOf(s, c.owner).find(k => ELITES[k].base === type && (ELITES[k].cities || []).includes(c.name));
      addUnit(b, 'D', g, c.troops * weights[i] / wsum, type, q, r, el && !b.units.some(x => x.side === 'D' && x.elite) ? el : null);
    }
  }
  applyFatigue(b, plan);
  b.startA = b.units.filter(u => u.side === 'A').reduce((a, u) => a + u.troops, 0);
  b.startD = b.units.filter(u => u.side === 'D').reduce((a, u) => a + u.troops, 0);
  if (!b.units.some(u => u.side === 'D')) { b.over = true; b.winner = 'A'; b.log.push(`${b.cityName}無人防守，不戰而下！`); }
  else b.log.push(`第 1 回合・${b.winter ? '寒冬行軍，士卒疲憊' : '兩軍對陣'}`);
  annotateBonds(s, b);
  return b;
}

// 行軍疲勞：攻擊減弱、受創加重、氣力降低
function applyFatigue(b, plan) {
  for (const u of b.units) {
    const f = u.side === 'A' ? plan.fat || 0 : plan.defFat || 0;
    if (!f) continue;
    u.fat = Math.round(f);
    u.energy = Math.max(0, u.energy - Math.round(f / 4));
  }
  const fa = plan.fat || 0, fd = plan.defFat || 0;
  if (fa >= 50) b.log.push(`攻方長途跋涉，士卒疲憊（疲勞 ${Math.round(fa)}）`);
  if (fd >= 50) b.log.push(`守方長途跋涉，士卒疲憊（疲勞 ${Math.round(fd)}）`);
}

function addUnit(b, side, g, troops, type, q, r, elite = null) {
  b.units.push({ elite: elite && ELITES[elite] && ELITES[elite].base === type ? elite : null, form: (b.form && b.form[side]) || 'none',
    id: ++b.seq, side, genId: g ? g.id : null, name: g ? g.name : '守備隊',
    str: g ? g.str : 45, int: g ? g.int : 30, cha: g ? g.cha : 40, trait: g ? g.trait : null, office: g ? g.office || null : null,
    troops: Math.round(troops), max: Math.round(troops), type, q, r,
    energy: 40 + (g ? Math.round(g.int / 4) : 0), conf: 0, moved: false, acted: false, dead: false, steps: 0, fs: 0, fi: 0,
  });
}

// ---------- 查詢 ----------
export const tileAt = (b, q, r) => b.tiles[r * COLS + q];
export const unitAt = (b, q, r) => b.units.find(u => !u.dead && u.q === q && u.r === r);
export const alive = (b, side) => b.units.filter(u => !u.dead && (!side || u.side === side));
const other = s => (s === 'A' ? 'D' : 'A');
export const gateOpen = (b, q, r) => (b.gateHp[key(q, r)] ?? 1) <= 0;

function passable(b, u, q, r) {
  const t = tileAt(b, q, r);
  if (t.t === 'mountain') return false;
  if (t.t === 'wall') return u.side === 'D';
  if (t.t === 'gate') return gateOpen(b, q, r); // 城門緊閉時雙方都不能通過
  if (u.type === 'siege' && t.t === 'forest') return false;
  return true;
}
function moveCost(b, u, q, r) {
  const t = tileAt(b, q, r);
  let c = TERRAIN[t.t].cost;
  if (b.water) c = t.t === 'river' ? 1 : t.t === 'plain' ? 2 : c;   // 戰船在江面行駛，登岸較慢
  else if (u.elite && ELITES[u.elite].woods && (t.t === 'forest' || t.t === 'hill')) c = 1;
  else if (u.type === 'cav' && (t.t === 'forest' || t.t === 'hill')) c += 1;
  if (t.fire) c += 2;
  return c;
}
function zoc(b, u, q, r) { return neighbors(q, r).some(h => { const e = unitAt(b, h.q, h.r); return e && e.side !== u.side; }); }

// 可到達的格子：Map key -> { q, r, cost, prev }
export function reachable(b, u) {
  const res = new Map();
  const start = { q: u.q, r: u.r, cost: 0, prev: null };
  res.set(key(u.q, u.r), start);
  if (u.moved || u.conf) return res;
  let mv = typeOf(b, u).mv - (b.winter && u.side === 'A' ? 1 : 0) + ((u.elite && ELITES[u.elite].mv) || 0) + ((FORMS[u.form] && FORMS[u.form].mv) || 0);
  const open = [start];
  while (open.length) {
    open.sort((a, c) => a.cost - c.cost);
    const cur = open.shift();
    if (cur !== start && zoc(b, u, cur.q, cur.r)) continue;
    for (const n of neighbors(cur.q, cur.r)) {
      if (!passable(b, u, n.q, n.r)) continue;
      const occ = unitAt(b, n.q, n.r);
      if (occ && occ.side !== u.side) continue;
      const cost = cur.cost + moveCost(b, u, n.q, n.r);
      if (cost > mv) continue;
      const k = key(n.q, n.r);
      if (res.has(k) && res.get(k).cost <= cost) continue;
      const node = { q: n.q, r: n.r, cost, prev: cur };
      res.set(k, node); open.push(node);
    }
  }
  // 不能停在友軍上
  for (const [k, n] of res) { const occ = unitAt(b, n.q, n.r); if (occ && occ !== u) res.delete(k); }
  return res;
}
export function pathTo(node) { const p = []; for (let n = node; n; n = n.prev) p.unshift({ q: n.q, r: n.r }); return p; }

function rangeOf(b, u) {
  let r = typeOf(b, u).range;
  if (u.type === 'bow' && ['wall', 'hill'].includes(tileAt(b, u.q, u.r).t)) r += 1;
  return r;
}
// 可攻擊的目標（敵軍與城門）
export function attackTargets(b, u, from = u) {
  const out = [];
  const rg = rangeOf(b, { ...u, q: from.q, r: from.r });
  for (const e of alive(b, other(u.side))) if (dist(from, e) <= rg) out.push({ kind: 'unit', unit: e, q: e.q, r: e.r });
  if (u.side === 'A') for (const k in b.gateHp) {
    if (b.gateHp[k] <= 0) continue;
    const [q, r] = k.split(',').map(Number);
    if (dist(from, { q, r }) <= rg && !unitAt(b, q, r)) out.push({ kind: 'gate', q, r });
  }
  return out;
}

// ---------- 戰鬥計算 ----------
export function previewDamage(b, u, t, from = u) {
  const ty = typeOf(b, u);
  let d = u.troops * 0.085 * (0.55 + u.str / 110) * ty.atk;
  if (t.kind === 'gate') {
    d *= u.type === 'siege' ? 9 : 1;
    return Math.round(d);
  }
  const e = t.unit;
  if (BEATS[u.type] === e.type) d *= 1.3; else if (BEATS[e.type] === u.type) d *= 0.8;
  if (u.type === 'cav' && u.steps >= 3) d *= 1.2;
  if (u.trait === '突擊' && u.type === 'cav') d *= 1.15;
  if (u.trait === '神射' && u.type === 'bow') d *= 1.15;
  if (u.trait === '水戰' && tileAt(b, from.q, from.r).t === 'river') d *= 1.3;
  const tt = tileAt(b, e.q, e.r).t;
  d *= tdef(b, tt) / typeOf(b, e).def;
  // 水戰：順風射擊與火船較有利
  if (b.wind && (e.q - from.q) * b.wind.dir > 0 && (dist(from, e) > 1 || u.type === 'siege')) d *= 1 + 0.08 * b.wind.str;
  if (e.trait === '鐵壁') d *= 0.9;
  if (e.trait === '善守' && e.side === 'D') d *= 0.85;
  // 夾擊：目標周圍每多一支我軍 +10%
  const flank = neighbors(e.q, e.r).filter(h => { const x = unitAt(b, h.q, h.r); return x && x.side === u.side && x !== u; }).length;
  const F = FORMS[u.form] || {}, FE = FORMS[e.form] || {};
  d *= 1 + flank * (0.1 + (F.flank || 0));
  d *= (F.atk || 1) * (FE.take || 1);
  if (F.ranged && dist(from, e) > 1) d *= F.ranged;
  if (u.elite) d *= ELITES[u.elite].atk || 1;
  if (e.elite) d /= ELITES[e.elite].def || 1;
  if (e.conf) d *= 1.2;
  if (u.bondUp) d *= BOND_ATK;
  if (u.office === '將軍') d *= 1.08;
  if (b.forge) d *= 1 + 0.05 * (b.forge[u.side] || 0);
  if (b.tower && e.side === 'D') d *= 1 - 0.06 * b.tower;
  if (u.foes && e.genId && u.foes.includes(e.genId)) d *= FOE_ATK;
  if (u.fat) d *= 1 - u.fat / 250;
  if (e.fat) d *= 1 + e.fat / 400;
  return Math.max(30, Math.round(d));
}

function hurt(b, e, d, ev) {
  const real = Math.min(e.troops, Math.round(d));
  e.troops -= real;
  ev.push({ kind: 'hit', id: e.id, dmg: real });
  if (e.troops <= 0) kill(b, e, ev);
  return real;
}

function kill(b, e, ev) {
  e.dead = true; e.troops = 0;
  ev.push({ kind: 'rout', id: e.id });
  b.log.push(`${e.name}隊潰散！`);
  if (e.genId) e.fallen = true; // 稍後以種子亂數判定是否被俘
}

export function doMove(b, u, q, r) {
  const reach = reachable(b, u);
  const node = reach.get(key(q, r));
  if (!node) return null;
  const path = pathTo(node);
  u.q = q; u.r = r; u.moved = true; u.steps = path.length - 1;
  checkKeep(b, u);
  return path;
}

export function doAttack(s, b, u, t) {
  if (u.acted || u.conf || b.over) return null;
  const targets = attackTargets(b, u);
  const tgt = targets.find(x => x.q === t.q && x.r === t.r);
  if (!tgt) return null;
  const ev = [];
  let mul = 1;
  if (tgt.kind !== 'gate') {
    // 名將必殺（每場一次）、特殊兵種第一次接敵的衝鋒演出
    const sg = sigOf(u.name);
    if (sg && sg.k === 'atk' && !u.sig && u.genId) { u.sig = true; mul = SIG_ATK; ev.push({ kind: 'sig', id: u.id, name: sg.n, line: sg.line }); b.log.push(`${u.name}發動「${sg.n}」！`); }
    else if (u.elite && !u.charged) { u.charged = true; ev.push({ kind: 'charge', id: u.id, name: ELITES[u.elite].name, q: tgt.q, r: tgt.r }); }
  }
  ev.push({ kind: 'atk', id: u.id, q: tgt.q, r: tgt.r, ranged: dist(u, tgt) > 1 });
  const d = previewDamage(b, u, tgt) * (0.9 + rand(s) * 0.2) * mul;
  if (tgt.kind === 'gate') {
    const k = key(tgt.q, tgt.r);
    b.gateHp[k] = Math.max(0, b.gateHp[k] - Math.round(d));
    ev.push({ kind: 'gate', q: tgt.q, r: tgt.r, dmg: Math.round(d) });
    if (b.gateHp[k] <= 0) { b.log.push(`${u.name}隊攻破了城門！`); ev.push({ kind: 'gatebreak', q: tgt.q, r: tgt.r }); }
    else b.log.push(`${u.name}隊衝擊城門（剩 ${b.gateHp[k]}）。`);
  } else {
    const e = tgt.unit;
    hurt(b, e, d, ev);
    u.fs += e.dead ? 2 : 1;
    b.log.push(`${u.name}攻擊${e.name}，造成 ${Math.round(d)} 傷亡。`);
    if (b.water && u.type === 'siege') {
      const tt = tileAt(b, e.q, e.r);
      tt.fire = Math.max(tt.fire, 3);
      ev.push({ kind: 'fire', q: e.q, r: e.r });
      b.log.push(`${u.name}的火船撞上${e.name}，烈焰沖天！`);
    }
    // 反擊：近戰且相鄰
    if (!e.dead && dist(u, e) === 1 && e.type !== 'siege' && !e.conf) {
      const cd = previewDamage(b, e, { kind: 'unit', unit: u }) * 0.5 * (0.9 + rand(s) * 0.2);
      ev.push({ kind: 'counter', id: e.id });
      hurt(b, u, cd, ev);
    }
  }
  u.acted = true; u.moved = true;
  u.energy = clamp(u.energy + 5, 0, 100);
  resolveFallen(s, b);
  checkEnd(b);
  return ev;
}

// ---------- 計策 ----------
export function tacticChance(b, u, kind, t) {
  if (kind === 'rouse') return 100;
  if (kind === 'rocks') return 85;
  const e = t && unitAt(b, t.q, t.r);
  const foeInt = e ? e.int : 40;
  let p = 50 + (u.int - foeInt) * 1.0;
  const tt = tileAt(b, t.q, t.r).t;
  if (kind === 'fire') { if (tt === 'forest') p += 20; if (tt === 'river') p -= 40; if (['wall', 'gate', 'inner', 'keep'].includes(tt)) p -= 20; if (b.winter) p += 10; }
  if (u.trait === '鬼謀') p += 15;
  if (u.office === '軍師') p += 10;
  return clamp(Math.round(p), 5, 95);
}

export function tacticTargets(b, u, kind) {
  const T = TACTICS[kind];
  if (u.energy < T.cost) return [];
  if (kind === 'rouse') return [{ q: u.q, r: u.r }];
  if (kind === 'rocks') {
    const tt = tileAt(b, u.q, u.r).t;
    if (!['hill', 'wall', 'gate'].includes(tt)) return [];
    return neighbors(u.q, u.r).some(h => { const e = unitAt(b, h.q, h.r); return e && e.side !== u.side; }) ? [{ q: u.q, r: u.r }] : [];
  }
  return alive(b, other(u.side)).filter(e => dist(u, e) <= T.range).map(e => ({ q: e.q, r: e.r }));
}

export function doTactic(s, b, u, kind, t) {
  if (u.acted || u.conf || b.over) return null;
  const T = TACTICS[kind];
  if (!tacticTargets(b, u, kind).some(x => x.q === t.q && x.r === t.r)) return null;
  u.energy -= T.cost; u.acted = true; u.moved = true;
  const ev = [{ kind: 'tactic', id: u.id, name: T.name, tac: kind, q: t.q, r: t.r }];
  let p = tacticChance(b, u, kind, t);
  const sg = sigOf(u.name);
  if (sg && sg.k === 'tac' && !u.sig && u.genId && (kind === 'fire' || kind === 'confuse')) {
    u.sig = true; p = clamp(p + SIG_TAC, 5, 98);
    ev.unshift({ kind: 'sig', id: u.id, name: sg.n, line: sg.line }); b.log.push(`${u.name}發動「${sg.n}」！`);
  }
  if (!chance(s, p)) {
    ev.push({ kind: 'fail', q: t.q, r: t.r });
    b.log.push(`${u.name}的${T.name}被識破了。`);
    return ev;
  }
  u.fi += 2;
  if (kind === 'fire') {
    const tiles = [tileAt(b, t.q, t.r), ...neighbors(t.q, t.r).map(h => tileAt(b, h.q, h.r)).filter(x => x.t === 'forest' && chance(s, 50))];
    for (const x of tiles) if (x.t !== 'river') x.fire = 2;
    const e = unitAt(b, t.q, t.r);
    if (e) hurt(b, e, (e.troops * 0.06 + u.int * 4) * (e.elite && ELITES[e.elite].fireWeak ? 2 : 1), ev);
    ev.push({ kind: 'fire', q: t.q, r: t.r, tiles: tiles.map(x => ({ q: x.q, r: x.r })) });
    b.log.push(`${u.name}施放火計，烈焰四起！`);
  } else if (kind === 'confuse') {
    const e = unitAt(b, t.q, t.r);
    e.conf = 2;
    ev.push({ kind: 'conf', id: e.id });
    b.log.push(`${u.name}使${e.name}隊陷入混亂！`);
  } else if (kind === 'rouse') {
    for (const a of [u, ...neighbors(u.q, u.r).map(h => unitAt(b, h.q, h.r)).filter(x => x && x.side === u.side)]) {
      a.conf = 0; a.energy = clamp(a.energy + 15, 0, 100);
      ev.push({ kind: 'buff', id: a.id });
    }
    b.log.push(`${u.name}鼓舞士卒，軍心大振！`);
  } else if (kind === 'rocks') {
    for (const h of neighbors(u.q, u.r)) {
      const e = unitAt(b, h.q, h.r);
      if (e && e.side !== u.side) hurt(b, e, u.troops * 0.06 + u.int * 6 + 150, ev);
    }
    ev.splice(1, 0, { kind: 'rocks', q: u.q, r: u.r });
    b.log.push(`${u.name}投下落石，敵軍死傷慘重！`);
  }
  resolveFallen(s, b);
  checkEnd(b);
  return ev;
}

// ---------- 單挑 ----------
export function duelCandidates(b, u) {
  if (!u.genId || u.acted || u.conf) return [];
  return neighbors(u.q, u.r).map(h => unitAt(b, h.q, h.r)).filter(e => e && e.side !== u.side && e.genId);
}
export function acceptsDuel(s, ch, t) {
  if (t.str >= ch.str) return true;
  return chance(s, Math.max(5, 60 - (ch.str - t.str) * 3));
}
// duel 結果：winner 'a' = u 勝、'd' = e 勝、null = 平手；ko 表示敗者體力歸零
export function applyDuel(s, b, u, e, winner, ko) {
  u.acted = true; u.moved = true;
  const ev = [];
  if (!winner) { b.log.push(`${u.name}與${e.name}大戰數十回合，不分勝負。`); return ev; }
  const [w, l] = winner === 'a' ? [u, e] : [e, u];
  b.log.push(`${w.name}在單挑中擊敗了${l.name}！`);
  w.fs += 3;
  hurt(b, l, l.troops * 0.25, ev);
  l.conf = Math.max(l.conf, 2);
  w.energy = clamp(w.energy + 20, 0, 100);
  if (ko && !l.dead && chance(s, 40)) {
    b.log.push(`${l.name}被生擒，其部隊潰散！`);
    (l.side === 'A' ? b.capturedA : b.capturedD).push(l.genId);
    l.genId = null; kill(b, l, ev);
  }
  resolveFallen(s, b);
  checkEnd(b);
  return ev;
}

function resolveFallen(s, b) {
  for (const u of b.units) {
    if (!u.fallen) continue;
    u.fallen = false;
    if (u.genId && chance(s, 35)) {
      (u.side === 'A' ? b.capturedA : b.capturedD).push(u.genId);
      b.log.push(`${u.name}被俘了！`);
    }
  }
}

function checkKeep(b, u) {
  if (b.keep && u.side === 'A' && u.q === b.keep.q && u.r === b.keep.r) {
    b.log.push(`${u.name}攻佔了本陣！`);
    finish(b, 'A');
  }
}
function checkEnd(b) {
  if (b.over) return;
  if (!alive(b, 'A').length) return finish(b, 'D');
  if (!alive(b, 'D').length) return finish(b, 'A');
}
function finish(b, w) {
  if (b.over) return;
  b.over = true; b.winner = w;
  if (b.field) { if (!b.draw) b.log.push(w === 'A' ? '攻方大獲全勝！' : '守方擊退了敵軍！'); }
  else b.log.push(w === 'A' ? `攻方攻破${b.cityName}！` : `守方守住了${b.cityName}！`);
}
export function retreat(b, side) { b.log.push(`${side === 'A' ? '攻方' : '守方'}撤退了。`); finish(b, other(side)); }

// 結束一方回合：換邊、處理燃燒與混亂
export function endPhase(s, b) {
  const ev = [];
  if (b.over) return ev;
  b.side = other(b.side);
  // 輪到的一方：重置行動、混亂遞減（混亂 2 = 跳過自己的一個回合）
  for (const u of alive(b, b.side)) { u.moved = false; u.acted = false; u.steps = 0; if (u.conf) u.conf--; }
  if (b.side === 'A') {
    b.turn++;
    // 燃燒
    const spread = [];
    for (const t of b.tiles) {
      if (!t.fire) continue;
      const u = unitAt(b, t.q, t.r);
      if (u) hurt(b, u, b.water && t.t === 'river' ? u.troops * 0.1 + 120 : u.troops * 0.05 + 60, ev);   // 船上起火更難撲滅
      // 水戰：火勢順風延燒到下風處的船隻
      if (b.wind && t.t === 'river' && t.fire >= 2) for (const n of neighbors(t.q, t.r)) {
        if ((n.q - t.q) * b.wind.dir <= 0) continue;
        const nt = tileAt(b, n.q, n.r);
        if (nt.t === 'river' && !nt.fire && rand(s) < 0.25 + 0.2 * b.wind.str) spread.push(nt);
      }
      t.fire--;
    }
    for (const nt of spread) { nt.fire = 2; ev.push({ kind: 'fire', q: nt.q, r: nt.r }); }
    for (const u of alive(b)) u.energy = clamp(u.energy + 10, 0, 100);
    resolveFallen(s, b);
    checkEnd(b);
    if (!b.over && b.turn > b.maxTurns) {
      if (b.field) { b.draw = true; b.log.push('天色已晚，兩軍各自收兵。'); } else b.log.push('時限已到，攻方糧盡退兵。');
      finish(b, 'D');
    }
    if (!b.over) b.log.push(`第 ${b.turn} 回合`);
  }
  return ev;
}

export function totals(b) {
  const sum = side => b.units.filter(u => u.side === side).reduce((x, u) => x + Math.max(0, u.troops), 0);
  return { A: sum('A'), D: sum('D') };
}
export function result(s, b) {
  const t = totals(b);
  return {
    winner: b.winner, draw: !!b.draw, survA: Math.round(t.A), survD: Math.round(t.D), capturedA: [...new Set(b.capturedA)], capturedD: [...new Set(b.capturedD)],
    units: b.units.map(u => ({ side: u.side, genId: u.genId, troops: Math.max(0, Math.round(u.troops)), type: u.type, elite: u.elite || null, fs: u.fs || 0, fi: u.fi || 0 })),
  };
}

// ---------- AI ----------
function objective(b, u) {
  // 攻方：城門未破則往最近城門，破了往本陣
  const gates = Object.keys(b.gateHp).map(k => { const [q, r] = k.split(',').map(Number); return { q, r, open: b.gateHp[k] <= 0 }; });
  const open = gates.filter(g => g.open);
  if (open.length) return b.keep;
  return gates.sort((a, c) => dist(u, a) - dist(u, c))[0];
}

function positionScore(b, u, h) {
  const t = tileAt(b, h.q, h.r).t;
  let sc = 0;
  if (b.field) {
    const foes = alive(b, u.side === 'A' ? 'D' : 'A');
    const nd = foes.reduce((m, e) => Math.min(m, dist(h, e)), 99);
    const want = u.type === 'bow' ? 2 : 1;
    sc -= Math.abs(nd - want) * 7;
  } else if (u.side === 'A') {
    const obj = objective(b, u);
    sc -= dist(h, obj) * (u.type === 'siege' ? 14 : 8);
    if (obj === b.keep) sc -= dist(h, b.keep) * 6;
  } else {
    const gates = Object.keys(b.gateHp).map(k => { const [q, r] = k.split(',').map(Number); return { q, r }; });
    const g = gates.sort((a, c) => dist(h, a) - dist(h, c))[0];
    sc -= dist(h, g) * 4;
    if (t === 'wall' || t === 'gate') sc += 30;
    if (h.q < 10) sc -= 25; // 不輕易出城
    sc -= dist(h, b.keep) * (alive(b, 'A').some(a => dist(a, b.keep) <= 3) ? 10 : 0);
  }
  sc += (1 - tdef(b, t)) * 60;
  if (tileAt(b, h.q, h.r).fire) sc -= 80;
  // 危險度：鄰近敵軍數
  const threats = alive(b, u.side === 'A' ? 'D' : 'A').filter(e => dist(e, h) <= 2).length;
  sc -= threats * (u.type === 'bow' ? 12 : 3);
  return sc;
}

// 決定並執行一支部隊的行動，回傳事件序列（含移動路徑）
export function aiUnit(s, b, u) {
  if (u.dead || u.acted || b.over) return [];
  if (u.conf) { u.moved = true; u.acted = true; return [{ kind: 'confused', id: u.id }]; }
  const reach = reachable(b, u);
  let best = { score: -1e9 };
  const oq = u.q, or = u.r;
  for (const node of reach.values()) {
    u.q = node.q; u.r = node.r;
    const base = positionScore(b, u, node);
    // 攻擊
    for (const t of attackTargets(b, u)) {
      const d = previewDamage(b, u, t);
      let sc;
      if (t.kind === 'gate') sc = d * 0.12 + 40;
      else {
        sc = d * 0.1 + (d >= t.unit.troops ? 120 : 0) + (t.unit.genId ? 8 : 0);
        if (dist(node, t) === 1 && t.unit.type !== 'siege') sc -= previewDamage(b, t.unit, { kind: 'unit', unit: u }) * 0.05;
      }
      if (sc + base * 0.6 > best.score) best = { score: sc + base * 0.6, node, act: 'attack', t };
    }
    // 計策（只在原地或移動後評估代表性的幾種）
    for (const kind of ['fire', 'confuse', 'rocks']) {
      if (u.energy < TACTICS[kind].cost) continue;
      for (const t of tacticTargets(b, u, kind)) {
        const p = tacticChance(b, u, kind, t) / 100;
        let v = 0;
        if (kind === 'fire') { const e = unitAt(b, t.q, t.r); v = e ? (e.troops * 0.06 + u.int * 4) * 0.12 + 20 : 0; }
        if (kind === 'confuse') { const e = unitAt(b, t.q, t.r); v = e ? e.troops * 0.012 + 20 : 0; }
        if (kind === 'rocks') v = neighbors(node.q, node.r).filter(h => { const e = unitAt(b, h.q, h.r); return e && e.side !== u.side; }).length * 45;
        const sc = v * p + base * 0.6;
        if (sc > best.score) best = { score: sc, node, act: 'tactic', kind, t };
      }
    }
    if (base > best.score) best = { score: base, node, act: 'wait' };
  }
  u.q = oq; u.r = or;
  if (!best.node) { u.moved = true; u.acted = true; return []; }
  const ev = [];
  if (best.node.q !== u.q || best.node.r !== u.r) {
    const path = doMove(b, u, best.node.q, best.node.r);
    ev.push({ kind: 'move', id: u.id, path });
  }
  if (b.over) return ev;
  if (best.act === 'attack') ev.push(...(doAttack(s, b, u, best.t) || []));
  else if (best.act === 'tactic') ev.push(...(doTactic(s, b, u, best.kind, best.t) || []));
  u.moved = true; u.acted = true;
  return ev;
}

export function aiOrder(b, side) {
  // 弓兵與謀士先動，近戰後動
  return alive(b, side).filter(u => !u.acted).sort((a, c) => (a.type === 'bow' ? 0 : 1) - (c.type === 'bow' ? 0 : 1) || c.int - a.int);
}

export function aiPhase(s, b) {
  const all = [];
  for (const u of aiOrder(b, b.side)) { all.push(...aiUnit(s, b, u)); if (b.over) break; }
  all.push(...endPhase(s, b));
  return all;
}

// AI 對 AI：完整自動戰鬥
export function autoBattle(s, b) {
  let guard = 0;
  while (!b.over && guard++ < 200) aiPhase(s, b);
  if (!b.over) finish(b, 'D');
  return result(s, b);
}
