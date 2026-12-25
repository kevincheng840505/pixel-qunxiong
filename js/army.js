// 部隊與行軍：武將帶兵離城成為地圖上的部隊，每月沿道路或水路前進。
// 規則層，不碰畫面；戰鬥交給呼叫端提供的 battle(kind, plan) 回呼。
import {
  ADJ, edgeOf, city, gen, fac, citiesOf, gensIn, atPeace, chance, pick, clamp, log, changeRel,
  troopCapOf, armyTroops, checkVictory, checkElimination, defendersIn, recallTravelers, battleExp,
} from './rules.js';
import { CITIES as _C } from './data.js';
import { bl } from './facility.js';
import { escapes as flees } from './items.js';
import { corpsCapture } from './corps.js';
import { rf } from './reform.js';
import { carryCap, autoSupply, convoyStep, convoyOf } from './supply.js';
import { routeOf, segAt, TERRAINS, ROAD_GRADE, WEATHER, weatherAt, miasma, LI_PER_UNIT, BASE_LI } from './terrain.js';

export const FOOD_RATE = 0.03;    // 每兵每月耗糧
export const DAYS = 30;           // 每月行軍日數
const SUB = 3;                    // 每日分段（判定相遇用）
export const MODES = {
  normal: { name: '常行', mul: 1.0, fat: 1.2, rest: true, desc: '一日三十里，每五日休整一日' },
  forced: { name: '倍道', mul: 1.6, fat: 6, desc: '日夜兼程不休整：速度約為常行兩倍，疲勞大增，每日掉隊約 1%' },
  slow: { name: '緩行', mul: 0.7, fat: -1.5, desc: '速度 ×0.7、不休整，邊走邊恢復疲勞' },
};

// 部隊基本日程（里）：最慢兵種決定；人數越多縱隊越長
export function basePace(units) {
  const types = units.map(u => u.type);
  let li = types.includes('siege') ? 22 : types.length && types.every(t => t === 'cav') ? 50 : BASE_LI;
  const n = units.reduce((a, u) => a + u.troops, 0);
  if (n > 40000) li *= 0.7; else if (n > 20000) li *= 0.85;
  return li;
}
export function armyPace(a) {
  let li = basePace(a.units) * MODES[a.mode || 'normal'].mul;
  const f = a.fat || 0;
  if (f > 90) li *= 0.6; else if (f > 70) li *= 0.8;
  return li;
}

export const armyOf = (s, id) => s.armies.find(a => a.id === id);
export const armiesOf = (s, fid) => s.armies.filter(a => a.faction === fid);
export const leaderOf = (s, a) => gen(s, a.units[0].genId);
export const hostile = (s, a, b) => a !== b && !atPeace(s, a, b);

// 可通行：己方或和平勢力的據點才能穿越；中立與敵方據點只能當終點
function passable(s, fid, id) { const o = city(s, id).owner; return o === fid || (o && atPeace(s, fid, o)); }

// 二元最小堆：元素為 [距離, 加入順序, 據點]，同距離時先加入者優先
const before = (a, b) => a[0] < b[0] || (a[0] === b[0] && a[1] < b[1]);
function heapPush(h, x) {
  let i = h.push(x) - 1;
  while (i > 0) {
    const p = (i - 1) >> 1;
    if (!before(x, h[p])) break;
    h[i] = h[p]; i = p;
  }
  h[i] = x;
}
function heapPop(h) {
  const top = h[0], x = h.pop(), n = h.length;
  if (!n) return top;
  let i = 0;
  for (;;) {
    let c = i * 2 + 1;
    if (c >= n) break;
    if (c + 1 < n && before(h[c + 1], h[c])) c++;
    if (!before(h[c], x)) break;
    h[i] = h[c]; i = c;
  }
  h[i] = x;
  return top;
}

// 最短路（Dijkstra＋二元堆），水路以加速後的距離計
export function findPath(s, fid, from, to) {
  if (from === to) return [];
  const dist = { [from]: 0 }, prev = {}, done = new Set(), open = [];
  let seq = 0;
  heapPush(open, [0, seq++, from]);
  while (open.length) {
    const cur = heapPop(open)[2];
    if (cur === to) break;
    if (done.has(cur)) continue;
    done.add(cur);
    if (cur !== from && !passable(s, fid, cur)) continue;
    for (const n of ADJ[cur]) {
      const d = dist[cur] + routeOf(cur, n).days;
      if (dist[n] == null || d < dist[n]) { dist[n] = d; prev[n] = cur; heapPush(open, [d, seq++, n]); }
    }
  }
  if (dist[to] == null) return null;
  const path = [];
  for (let n = to; n !== from; n = prev[n]) path.push(n);
  return path.reverse();
}

// 剩餘行程（日）：以部隊編制與行軍方式估算，不含天候
function edgeDays(r, from, to, pace) {
  if (r.type === 'water') return (to - from) * LI_PER_UNIT / r.liDay;
  let d = 0;
  for (const sg of r.segs) {
    const a = Math.max(sg.a, from), b = Math.min(sg.b, to);
    if (b > a) d += (b - a) * LI_PER_UNIT / (pace * TERRAINS[sg.t].mul * ROAD_GRADE[r.grade].mul);
  }
  for (const c of r.cross) if (c.at >= from - 1e-6 && c.at < to) d += c.days;
  return d;
}
const restMul = mode => (MODES[mode || 'normal'].rest ? 1.25 : 1);
export function pathDays(s, fid, from, path, units, mode = 'normal') {
  const pace = units ? basePace(units) * MODES[mode].mul : BASE_LI;
  let d = 0, cur = from;
  for (const n of path) { const r = routeOf(cur, n); d += edgeDays(r, 0, r.len, pace) * (r.type === 'water' ? 1 : restMul(mode)); cur = n; }
  return d;
}
export const pathMonths = (s, fid, from, path, units, mode) => pathDays(s, fid, from, path, units, mode) / DAYS;
export function etaDays(s, a) {
  const pace = armyPace(a);
  let d = 0, cur = a.at, rest = a.path;
  if (a.edge) {
    const r = routeOf(a.edge.from, a.edge.to);
    d += edgeDays(r, a.edge.prog, r.len, pace) * (r.type === 'water' ? 1 : restMul(a.mode)) - (a.edge.cwait || 0);
    cur = a.edge.to; rest = a.path.slice(1);
  }
  for (const n of rest) { const r = routeOf(cur, n); d += edgeDays(r, 0, r.len, pace) * (r.type === 'water' ? 1 : restMul(a.mode)); cur = n; }
  return Math.max(0, d);
}
// 路線分段（給畫面上色）：[{ x1, y1, x2, y2, t }]
export function routeSegments(from, path) {
  const out = [];
  let cur = from;
  for (const n of path) {
    const r = routeOf(cur, n), A = city0(cur), B = city0(n);
    for (const sg of r.segs) out.push({ x1: A.x + (B.x - A.x) * sg.a / r.len, y1: A.y + (B.y - A.y) * sg.a / r.len, x2: A.x + (B.x - A.x) * sg.b / r.len, y2: A.y + (B.y - A.y) * sg.b / r.len, t: sg.t });
    for (const c of r.cross) out.push({ x1: A.x + (B.x - A.x) * c.at / r.len, y1: A.y + (B.y - A.y) * c.at / r.len, cross: c });
    cur = n;
  }
  return out;
}
const city0 = id => _C[id - 1];
// 路線地形統計（給出陣畫面）
export function routeSummary(from, path) {
  const li = {}, rivers = [];
  let cur = from;
  for (const n of path) {
    const r = routeOf(cur, n);
    for (const sg of r.segs) li[sg.t] = (li[sg.t] || 0) + (sg.b - sg.a) * LI_PER_UNIT;
    for (const c of r.cross) rivers.push(c);
    cur = n;
  }
  return { li, rivers };
}

// 部隊在地圖上的位置
export function armyXY(s, a) {
  if (a.edge) {
    const A = city(s, a.edge.from), B = city(s, a.edge.to), e = edgeOf(a.edge.from, a.edge.to);
    const t = clamp(a.edge.prog / e.len, 0, 1);
    return { x: A.x + (B.x - A.x) * t, y: A.y + (B.y - A.y) * t, water: e.type === 'water' };
  }
  const c = city(s, a.at);
  // 同一據點多支部隊時略為錯開
  const same = s.armies.filter(x => !x.edge && x.at === a.at);
  const i = same.indexOf(a);
  return { x: c.x + 5 + i * 4, y: c.y - 6, water: false };
}

// 出陣：units [{ genId, troops, type }]
export function muster(s, fid, from, units, food, dest, mode = 'normal', form = 'none') {
  const c = city(s, from), f = fac(s, fid);
  if (c.owner !== fid) return { ok: false, msg: '只能從己方據點出陣' };
  if (!units.length) return { ok: false, msg: '請選擇武將' };
  const total = units.reduce((a, u) => a + u.troops, 0);
  if (total < 100) return { ok: false, msg: '兵力太少' };
  if (total > c.troops) return { ok: false, msg: '兵力不足' };
  food = Math.min(food, carryCap(total));   // 隨軍只帶得了兩個月的糧
  if (food > f.food) return { ok: false, msg: '糧草不足' };
  for (const u of units) { const g = gen(s, u.genId); if (g.city !== from || g.faction !== fid || g.status !== 'active' || g.acted) return { ok: false, msg: `${g.name}無法出陣` }; }
  const path = dest === from ? [] : findPath(s, fid, from, dest);
  if (path == null) return { ok: false, msg: '無法抵達該地' };
  const a = { id: ++s.armySeq, faction: fid, units: units.map(u => ({ genId: u.genId, troops: Math.round(u.troops), type: u.type, ...(u.elite ? { elite: u.elite } : {}) })), food: Math.round(food), at: from, edge: null, path, dest, origin: from, last: from, mode, form, forge: bl(city(s, from), 'forge') + rf(s, fid).forge, fat: 0, today: null };
  c.troops -= total; f.food -= Math.round(food);
  for (const u of units) { const g = gen(s, u.genId); g.city = null; g.army = a.id; g.acted = true; }
  s.armies.push(a);
  return { ok: true, army: a, msg: `${leaderOf(s, a).name}率 ${total} 兵自${c.name}出陣，目標${city(s, dest).name}。` };
}

// ---------- 迎擊與伏兵 ----------
// 迎擊：出城追上指定的敵軍部隊打野戰，不攻城；敵軍消失或追擊逾期（ICPT_DAYS）即回城
export const ICPT_DAYS = 45;
// 伏兵：埋伏在己方據點（城、關、港）外，敵軍行經附近時突襲，對方第一回合混亂；最多埋伏 AMBUSH_MONTHS 個月
export const AMBUSH_MONTHS = 3;
export const AMBUSH_RANGE = 6;

// 迎擊的追擊點：與敵軍同一路段時迎面走下去；否則前往敵軍正要去的據點（若那正是我們所在處，改迎向它的來處）
function chasePoint(s, a, t) {
  if (t.edge && a.edge && a.edge.from === t.edge.to && a.edge.to === t.edge.from) return a.edge.to;
  const here = a.edge ? a.edge.to : a.at;
  if (t.edge) return t.edge.to === here ? t.edge.from : t.edge.to;
  return t.at;
}
// 迎擊的對象：敵軍部隊，或敵方的運糧隊（劫糧）
export const targetOf = (s, id) => armyOf(s, id) || convoyOf(s, id);
export function canIntercept(s, fid, from, target) {
  const t = targetOf(s, target);
  if (!t || !hostile(s, fid, t.faction)) return { ok: false, msg: '沒有可迎擊的敵軍' };
  const aim = chasePoint(s, { at: from }, t);
  if (aim === from) return { ok: true, aim };
  const path = findPath(s, fid, from, aim);
  if (path == null) return { ok: false, msg: '無路可迎擊這支敵軍' };
  return { ok: true, aim, path };
}
export function intercept(s, fid, from, units, food, target, mode = 'normal', form = 'none') {
  const c = canIntercept(s, fid, from, target);
  if (!c.ok) return c;
  const r = muster(s, fid, from, units, food, c.aim === from ? from : c.aim, mode, form);
  if (!r.ok) return r;
  const t = targetOf(s, target);
  r.army.icpt = target; r.army.icptLeft = ICPT_DAYS;
  r.msg = t.convoy ? `${leaderOf(s, r.army).name}率軍自${city(s, from).name}出城，去劫${fac(s, t.faction).name}的運糧隊。` : `${leaderOf(s, r.army).name}率軍自${city(s, from).name}出城，迎擊${fac(s, t.faction).name}軍${leaderOf(s, t).name}。`;
  return r;
}
export function ambush(s, fid, from, units, food, mode = 'normal', form = 'none') {
  const r = muster(s, fid, from, units, food, from, mode, form);
  if (!r.ok) return r;
  r.army.ambush = AMBUSH_MONTHS;
  r.msg = `${leaderOf(s, r.army).name}率軍埋伏於${city(s, from).name}附近，等待敵軍經過（至多 ${AMBUSH_MONTHS} 個月）。`;
  return r;
}
// 伏兵中的部隊（停在原地、尚未觸發）
export const lurking = a => !!a.ambush && !a.edge && !a.path.length;

// 每日：迎擊部隊追蹤目標；目標消失或逾期就回城
function chaseTick(s, a) {
  if (!a.icpt) return;
  const t = targetOf(s, a.icpt);
  a.icptLeft = (a.icptLeft || 0) - 1;
  if (!t || !hostile(s, a.faction, t.faction) || a.icptLeft <= 0) { endChase(s, a); return; }
  const aim = chasePoint(s, a, t);
  if (aim !== a.dest) reroute(s, a, aim);
}
export function endChase(s, a) {
  a.icpt = null; a.icptLeft = 0;
  const here = a.edge ? a.edge.to : a.at;
  const home = city(s, a.origin).owner === a.faction ? a.origin : nearestOwn(s, a.faction, here);
  if (home != null && home !== a.dest) reroute(s, a, home);
  if (home != null && !a.edge && a.at === home) disband(s, a);
}

// ---------- 武將移動（調動） ----------
// 武將輕騎赴任，不帶兵：只能前往己方據點，沿途須為己方或和平勢力的據點。
// 路程以全騎兵日程估算，每 30 日（含）為一個月；赴任期間不能執行其他指令，抵達後下個月即可行動。
const ESCORT = [{ type: 'cav', troops: 0 }];
export function transferRoute(s, fid, from, to) {
  if (from === to || city(s, to).owner !== fid) return null;
  const path = findPath(s, fid, from, to);
  if (path == null) return null;
  const days = pathDays(s, fid, from, path, ESCORT);
  return { path, days, months: Math.max(1, Math.ceil(days / DAYS)) };
}
export const transferMonths = (s, fid, from, to) => transferRoute(s, fid, from, to)?.months ?? null;

export function transfer(s, fid, from, to, gids) {
  const a = city(s, from), b = city(s, to);
  if (a.owner !== fid || b.owner !== fid) return { ok: false, msg: '只能在己方據點之間移動' };
  if (from === to) return { ok: false, msg: '已在此地' };
  if (!gids.length) return { ok: false, msg: '請選擇要移動的武將' };
  const rt = transferRoute(s, fid, from, to);
  if (!rt) return { ok: false, msg: `沒有可通往${b.name}的己方道路` };
  const gs = gids.map(id => gen(s, id));
  for (const g of gs) if (g.city !== from || g.faction !== fid || g.status !== 'active' || g.acted || g.army || g.travel) return { ok: false, msg: `${g.name}無法移動` };
  for (const g of gs) { g.city = to; g.acted = true; g.travel = { from, to, left: rt.months, long: rt.months > 1 }; }
  const names = gs.map(g => g.name).join('、');
  return { ok: true, months: rt.months, days: rt.days, msg: rt.months > 1 ? `${names}自${a.name}前往${b.name}，約 ${rt.months} 個月後抵達。` : `${names}自${a.name}前往${b.name}，本月內抵達。` };
}

// 改變目的地
export function reroute(s, a, dest) {
  const from = a.edge ? a.edge.to : a.at;
  let path = findPath(s, a.faction, from, dest);
  if (path == null) return { ok: false, msg: '無法抵達該地' };
  if (a.edge) {
    // 已在路上：可以掉頭
    const back = findPath(s, a.faction, a.edge.from, dest);
    if (back && (back.length < path.length || dest === a.edge.from)) {
      const pr = edgeOf(a.edge.from, a.edge.to).len - a.edge.prog;
      a.edge = { from: a.edge.to, to: a.edge.from, prog: pr, cdone: pr - 1e-3 };
      path = back;
    }
    a.path = [a.edge.to, ...path.filter((n, i) => !(i === 0 && n === a.edge.to))];
    if (a.path[0] !== a.edge.to) a.path.unshift(a.edge.to);
  } else a.path = path;
  a.dest = dest;
  return { ok: true, msg: `改往${city(s, dest).name}。` };
}

// 解散入城（須在己方據點）
export function disband(s, a) {
  if (a.edge) return { ok: false, msg: '部隊仍在路上' };
  const c = city(s, a.at);
  if (c.owner !== a.faction) return { ok: false, msg: '只能在己方據點解散' };
  const t = armyTroops(a);
  c.troops = Math.min(troopCapOf(c), c.troops + t);
  fac(s, a.faction).food += a.food;
  for (const u of a.units) { const g = gen(s, u.genId); g.army = null; g.city = c.id; }
  s.armies = s.armies.filter(x => x !== a);
  return { ok: true, msg: `${leaderOf(s, a) ? leaderOf(s, a).name : '部隊'}進入${c.name}。` };
}

// 退回最近的己方據點
function nearestOwn(s, fid, from) {
  const seen = new Set([from]), q = [from];
  while (q.length) {
    const cur = q.shift();
    if (city(s, cur).owner === fid) return cur;
    for (const n of ADJ[cur]) if (!seen.has(n)) { seen.add(n); q.push(n); }
  }
  const own = citiesOf(s, fid);
  return own.length ? own[0].id : null;
}

function retreatHome(s, a, why) {
  const home = nearestOwn(s, a.faction, a.edge ? a.edge.from : a.at);
  s.armies = s.armies.filter(x => x !== a);
  if (home == null) { for (const u of a.units) { const g = gen(s, u.genId); g.army = null; g.status = 'free'; g.faction = null; g.city = a.last; } return; }
  const c = city(s, home);
  c.troops = Math.min(troopCapOf(c), c.troops + armyTroops(a));
  fac(s, a.faction).food += Math.max(0, a.food);
  for (const u of a.units) { const g = gen(s, u.genId); g.army = null; g.city = home; }
  if (why) log(s, `${fac(s, a.faction).name}軍${why}，退回${c.name}。`, a.faction === s.player ? 'warn' : '');
}

// 戰後：依戰場上各武將剩餘兵力更新部隊；兵力歸零的武將自行逃回
function applyUnits(s, a, side, res) {
  const left = res.units.filter(u => u.side === side && u.genId);
  for (const u of a.units) {
    const r = left.find(x => x.genId === u.genId);
    u.troops = r ? r.troops : 0;
  }
  const caught = side === 'A' ? res.capturedA : res.capturedD;
  const keep = a.units.filter(u => !caught.includes(u.genId) && u.troops > 0);
  for (const u of a.units) {
    if (keep.includes(u) || caught.includes(u.genId)) continue;
    const g = gen(s, u.genId);
    if (g.status !== 'active') continue;
    const home = nearestOwn(s, a.faction, a.last);
    g.army = null;
    if (home == null) { g.status = 'free'; g.faction = null; g.city = a.last; } else g.city = home;
  }
  a.units = keep;
  return a.units.length > 0;
}

function captureGens(s, ids, captor, where) {
  const out = [];
  for (const id of ids) {
    const g = gen(s, id);
    if (g.status === 'captive' || g.status === 'dead') continue;
    g.army = null; g.city = where;
    if (!captor || flees(s, g)) { const h = g.faction && nearestOwn(s, g.faction, where); if (h != null && h !== false) g.city = h; else { g.status = 'free'; g.faction = null; } continue; }
    g.status = 'captive'; g.captor = captor; out.push(id);
  }
  return out;
}

// 攻城結果
function resolveSiege(s, a, node, res, ev) {
  const c = city(s, node), def = c.owner, atk = a.faction;
  if (def) changeRel(s, atk, def, -15);
  battleExp(s, res);
  const caps = [];
  caps.push(...captureGens(s, res.capturedA, def, node));
  caps.push(...captureGens(s, res.capturedD, atk, node));
  if (res.winner === 'A') {
    recallTravelers(s, c.id);
    const defGens = def ? gensIn(s, c.id, def) : [];
    const escapes = def ? ADJ[c.id].filter(id => city(s, id).owner === def) : [];
    for (const g of defGens) {
      const isRuler = fac(s, def).ruler === g.id;
      const other = citiesOf(s, def).filter(x => x.id !== c.id);
      if (escapes.length && (isRuler || chance(s, 55))) g.city = pick(s, escapes);
      else if (isRuler && other.length) g.city = other[0].id;
      else if (flees(s, g) && other.length) g.city = other[0].id;
      else { g.status = 'captive'; g.captor = atk; caps.push(g.id); }
    }
    applyUnits(s, a, 'A', res);
    c.owner = atk; corpsCapture(s, a, c.id);
    c.burn = 4;                                              // 城破後留下焦土與殘垣（活的城池）
    fac(s, atk).fame = (fac(s, atk).fame || 0) + 3;          // 攻城得勝，名望上升（制度改革）
    c.troops = Math.min(troopCapOf(c), armyTroops(a));
    c.order = clamp(c.order - 10, 10, 100);
    fac(s, atk).food += Math.max(0, a.food);
    for (const u of a.units) { const g = gen(s, u.genId); if (g.status === 'active') { g.army = null; g.city = c.id; } }
    s.armies = s.armies.filter(x => x !== a);
    log(s, `${fac(s, atk).name}攻下了${c.name}！`, atk === s.player || def === s.player ? 'big' : '');
    ev.push({ kind: 'capture', node, faction: atk });
    if (def) checkElimination(s, def, atk);
  } else {
    c.troops = res.survD;
    const alive = applyUnits(s, a, 'A', res);
    log(s, `${fac(s, atk).name}進攻${c.name}失利。`, atk === s.player || def === s.player ? 'big' : '');
    if (alive) retreatHome(s, a, '攻城失利');
    else s.armies = s.armies.filter(x => x !== a);
  }
  return caps;
}

// 野戰結果
function resolveField(s, A, D, res, ev) {
  changeRel(s, A.faction, D.faction, -10);
  battleExp(s, res);
  const caps = [];
  caps.push(...captureGens(s, res.capturedA, D.faction, A.last));
  caps.push(...captureGens(s, res.capturedD, A.faction, D.last));
  const okA = applyUnits(s, A, 'A', res), okD = applyUnits(s, D, 'D', res);
  const name = x => fac(s, x.faction).name;
  if (res.draw) {
    log(s, `${name(A)}軍與${name(D)}軍交戰，不分勝負。`, A.faction === s.player || D.faction === s.player ? 'big' : '');
    // 雙方都停下，攻方退後一步
    A.path = []; D.path = [];
    if (okA) retreatHome(s, A, '收兵'); else s.armies = s.armies.filter(x => x !== A);
    if (!okD) s.armies = s.armies.filter(x => x !== D);
    return caps;
  }
  const [W, L, okW, okL] = res.winner === 'A' ? [A, D, okA, okD] : [D, A, okD, okA];
  log(s, `${name(W)}軍在野戰中擊敗了${name(L)}軍！`, A.faction === s.player || D.faction === s.player ? 'big' : '');
  if (okL) retreatHome(s, L, '敗退'); else s.armies = s.armies.filter(x => x !== L);
  if (!okW) s.armies = s.armies.filter(x => x !== W);
  ev.push({ kind: 'field', winner: W.faction });
  return caps;
}


// 抵達據點
async function arrive(s, a, node, hooks, ev) {
  a.last = node;
  const c = city(s, node);
  if (c.owner === a.faction || (c.owner && atPeace(s, a.faction, c.owner))) {
    if (!a.path.length && c.owner === a.faction) { disband(s, a); ev.push({ kind: 'arrive', node }); }
    return;
  }
  // 中立或敵方據點：停下攻城（迎擊部隊不攻城，原地等待追擊）
  a.path = [];
  if (a.icpt) return;
  const defenders = c.owner ? defendersIn(s, c.id, c.owner) : [];
  if (c.troops <= 0 && !defenders.length) {
    const old = c.owner;
    recallTravelers(s, c.id);
    c.owner = a.faction; c.troops = Math.min(troopCapOf(c), armyTroops(a)); corpsCapture(s, a, c.id);
    for (const u of a.units) { const g = gen(s, u.genId); g.army = null; g.city = c.id; }
    fac(s, a.faction).food += a.food;
    s.armies = s.armies.filter(x => x !== a);
    log(s, `${fac(s, a.faction).name}兵不血刃取得${c.name}。`, a.faction === s.player || old === s.player ? 'big' : '');
    if (old) checkElimination(s, old, a.faction);
    return;
  }
  // 軍團的部隊兵臨城下時再看一次敵情：守軍已增援到沒有勝算，就收兵不打
  if (a.corps && a.faction === s.player) {
    const best = defenders.reduce((m, g) => Math.max(m, g.str), 45);
    const need = c.troops * (1 + c.wall / 1000 * 0.3) * (0.75 + best / 200);
    if (armyTroops(a) < need * 1.25) {
      const home = city(s, a.origin).owner === a.faction ? a.origin : nearestOwn(s, a.faction, node);
      if (home != null && reroute(s, a, home).ok) { log(s, `${leaderOf(s, a).name}見${c.name}守軍已有 ${c.troops} 人，難以攻下，收兵回${city(s, home).name}。`, 'warn'); return; }
    }
  }
  const plan = { faction: a.faction, from: a.origin, to: node, units: a.units.map(u => ({ ...u })), armyId: a.id, fat: a.fat || 0, form: a.form || 'none', forge: a.forge || 0 };
  const res = await hooks.battle('siege', plan, { army: a, node });
  const caps = resolveSiege(s, a, node, res, ev);
  if (hooks.captives && caps.length) await hooks.captives(caps);
}

// 部隊所在位置的天候
export function armyWeather(s, a, day) {
  const p = armyXY(s, a);
  return weatherAt(s, p.x, p.y, day);
}

// 離最近己方據點的路程（站數），用來估算補給線長短
function supplyHops(s, a) {
  const start = a.edge ? a.edge.from : a.at;
  const seen = new Map([[start, 0]]), q = [start];
  while (q.length) {
    const cur = q.shift(), d = seen.get(cur);
    if (city(s, cur).owner === a.faction) return d;
    if (d >= 6) continue;
    for (const n of ADJ[cur]) if (!seen.has(n)) { seen.set(n, d + 1); q.push(n); }
  }
  return 6;
}

// 部隊在一段時間（日）內前進；回傳 false 表示部隊已不存在
async function advance(s, a, time, w, hooks, ev, today) {
  while (time > 1e-6 && s.armies.includes(a) && (a.edge || a.path.length)) {
    if (!a.edge) { a.edge = { from: a.at, to: a.path[0], prog: 0, cdone: -1 }; a.at = null; }
    const r = routeOf(a.edge.from, a.edge.to);
    const next = r.cross.find(c => c.at >= a.edge.prog - 1e-6 && c.at > (a.edge.cdone ?? -1) + 1e-6);
    // 渡河
    if (next && a.edge.prog >= next.at - 1e-6) {
      if (w === 'storm' && !next.ford) { today.blocked = next.river; return true; }
      const need = Math.max(0, next.days * (w === 'rain' || w === 'storm' ? 1.5 : 1) - (a.edge.cwait || 0));
      today.river = next.river;
      if (time < need) { a.edge.cwait = (a.edge.cwait || 0) + time; return true; }
      time -= need; a.edge.cdone = next.at; a.edge.cwait = 0;
      continue;
    }
    // 行進
    let spd;   // 單位/日
    const sg = segAt(r, a.edge.prog);
    if (r.type === 'water') spd = r.liDay * (w === 'storm' ? 0.4 : w === 'rain' ? 0.85 : w === 'blizzard' ? 0.5 : 1) / LI_PER_UNIT;
    else spd = armyPace(a) * TERRAINS[sg.t].mul * ROAD_GRADE[r.grade].mul * WEATHER[w].mul / LI_PER_UNIT;
    today.t = sg.t;
    const stop = Math.min(sg.b > a.edge.prog + 1e-6 ? sg.b : r.len, next ? next.at : r.len);
    const dist = Math.max(0, stop - a.edge.prog), need = dist / spd;
    if (time < need) { a.edge.prog += time * spd; today.li += time * spd * LI_PER_UNIT; today.hard += time * TERRAINS[sg.t].hard; time = 0; break; }
    a.edge.prog = stop; time -= need; today.li += dist * LI_PER_UNIT; today.hard += need * TERRAINS[sg.t].hard;
    if (a.edge.prog >= r.len - 1e-6) {
      const node = a.edge.to;
      a.edge = null; a.at = node; a.path.shift();
      await arrive(s, a, node, hooks, ev);
      if (!s.armies.includes(a) || !a.path.length) break;
    }
  }
  return true;
}

// 每日結算：疲勞、掉隊、糧草、疾病
function dailyUpkeep(s, a, today, warned) {
  const moved = today.li > 0.5;
  const mode = MODES[a.mode || 'normal'];
  let df;
  if (!moved) df = -6;
  else if (today.water) df = -1.5;
  else df = mode.fat * Math.max(0.6, today.hard) + (today.w === 'snow' || today.w === 'storm' ? 1 : today.w === 'blizzard' ? 3 : 0);
  a.fat = clamp((a.fat || 0) + df, 0, 100);
  const loss = f => { for (const u of a.units) u.troops = Math.max(0, Math.round(u.troops * (1 - f))); };
  if (moved && a.mode === 'forced') loss(0.01);
  if (a.fat >= 95) loss(0.004);
  // 糧草：秋季可就地徵糧；補給線越長損耗越多
  const n = armyTroops(a);
  let use = n * FOOD_RATE / DAYS;
  if (s.month >= 7 && s.month <= 9 && !today.water) use *= 0.6;
  const hops = supplyHops(s, a);
  if (hops > 2) use *= 1 + (hops - 2) * 0.1;
  a.food -= use;
  if (a.food <= 0) {
    a.food = 0; loss(0.006);
    if (a.faction === s.player && !warned.has('food' + a.id)) { warned.add('food' + a.id); log(s, `${leaderOf(s, a).name}軍糧草斷絕，士兵逃散！`, 'warn'); }
  }
  const p = armyXY(s, a);
  if (miasma(s, p.y) && !today.water) {
    loss(0.002);
    if (a.faction === s.player && !warned.has('mia' + a.id)) { warned.add('mia' + a.id); log(s, `${leaderOf(s, a).name}軍在南方染上瘴癘，有士兵病倒。`, 'warn'); }
  }
  if (today.w === 'blizzard' && moved) loss(0.003);
  // 兵力歸零的武將自行逃回
  if (a.units.every(u => u.troops <= 0)) { retreatHome(s, a, '士卒散盡'); return; }
  a.units = a.units.filter(u => {
    if (u.troops > 0) return true;
    const g = gen(s, u.genId); const home = nearestOwn(s, a.faction, a.last);
    g.army = null; if (home == null) { g.status = 'free'; g.faction = null; g.city = a.last; } else g.city = home;
    return false;
  });
  a.today = { rest: today.rest, w: today.w, t: today.t, li: Math.round(today.li), fat: Math.round(a.fat), river: today.river, blocked: today.blocked };
  if (today.blocked && a.faction === s.player && !warned.has('blk' + a.id)) { warned.add('blk' + a.id); log(s, `大雨漲水，${leaderOf(s, a).name}軍無法渡過${today.blocked}。`, 'warn'); }
}

// 一個月的行軍：所有勢力的部隊逐日同時前進
export async function marchMonth(s, hooks) {
  const ev = [];
  const warned = new Set();
  autoSupply(s);
  for (let day = 0; day < DAYS; day++) {
    s.day = day;
    const todays = new Map();
    for (const a of s.armies) {
      const w = armyWeather(s, a, day);
      const r = a.edge && routeOf(a.edge.from, a.edge.to);
      const restDay = (a.hold > 0) || (MODES[a.mode || 'normal'].rest && day % 5 === 4 && (a.edge || a.path.length) && !(r && r.type === 'water'));
      todays.set(a, { rest: restDay, w, li: 0, hard: 0, t: r ? segAt(r, a.edge.prog).t : null, water: !!(r && r.type === 'water') || (!a.edge && a.path.length && routeOf(a.at, a.path[0]).type === 'water') });
    }
    for (const a of [...s.armies]) if (a.icpt && s.armies.includes(a)) chaseTick(s, a);
    for (let k = 0; k < SUB; k++) {
      for (const a of [...s.armies]) {
        if (!s.armies.includes(a)) continue;
        const t = todays.get(a);
        if (!t || t.rest) continue;
        await advance(s, a, 1 / SUB, t.w, hooks, ev, t);
      }
      convoyStep(s, 1 / SUB, ev);
      await encounters(s, hooks, ev);
      if (s.over) break;
    }
    for (const a of [...s.armies]) if (todays.has(a)) dailyUpkeep(s, a, todays.get(a), warned);
    if (hooks.frame) await hooks.frame(day);
    if (s.over) break;
  }
  s.day = null;
  for (const a of [...s.armies]) {
    a.food = Math.round(a.food);
    if (a.hold > 0) a.hold--;
    if (a.ambush && --a.ambush <= 0) { a.ambush = 0; if (!a.edge && city(s, a.at).owner === a.faction) { disband(s, a); continue; } }
    // 停在己方據點且已到達目的地者自動入城
    if (!a.edge && !a.path.length && city(s, a.at).owner === a.faction && a.dest === a.at && !a.ambush) disband(s, a);
  }
  checkVictory(s);
  return ev;
}

// 相遇處的戰場地形：路段地形、附近有無渡河點
export function fieldTerrain(s, A, D) {
  const on = A.edge ? A : D.edge ? D : null;
  if (!on) { const c = city(s, A.at); return c.terrain === 'M' ? 'M' : c.terrain === 'F' ? 'F' : c.terrain === 'R' ? 'R' : 'P'; }
  const r = routeOf(on.edge.from, on.edge.to);
  if (r.type === 'water') return 'P';
  if (r.cross.some(c => Math.abs(c.at - on.edge.prog) < 3)) return 'R';
  const t = segAt(r, on.edge.prog).t;
  return t === 'mountain' || t === 'plank' ? 'G' : t === 'hill' ? 'H' : t === 'forest' ? 'F' : t === 'marsh' ? 'S' : 'P';
}

async function encounters(s, hooks, ev) {
  for (let i = 0; i < s.armies.length; i++) for (let j = i + 1; j < s.armies.length; j++) {
    const A = s.armies[i], D = s.armies[j];
    if (!A || !D || !hostile(s, A.faction, D.faction)) continue;
    const pa = armyXY(s, A), pd = armyXY(s, D);
    const sameEdge = A.edge && D.edge && ((A.edge.from === D.edge.from && A.edge.to === D.edge.to) || (A.edge.from === D.edge.to && A.edge.to === D.edge.from));
    // 伏兵：埋伏者不動、對方正在行軍且經過附近
    const amb = lurking(A) && (D.edge || D.path.length) ? A : lurking(D) && (A.edge || A.path.length) ? D : null;
    // 伏兵以埋伏的據點為中心判定（棋子在地圖上的錯位不算）
    const other = amb && (amb === A ? pd : pa), home = amb && city(s, amb.at);
    const dd = amb ? Math.hypot(home.x - other.x, home.y - other.y) : Math.hypot(pa.x - pd.x, pa.y - pd.y);
    const close = dd < (amb ? AMBUSH_RANGE : sameEdge ? 4 : 2.5);
    const atNode = !A.edge && !D.edge && A.at === D.at;
    if (!close && !atNode) continue;
    // 伏兵為攻方；其次是正在移動者
    const [att, dfn] = amb ? [amb, amb === A ? D : A] : (D.path.length && !A.path.length) ? [D, A] : [A, D];
    const c = city(s, att.last);
    const terrain = fieldTerrain(s, att, dfn), water = pa.water || pd.water;
    const where = att.edge || dfn.edge ? (() => { const e = (att.edge || dfn.edge); return `${city(s, e.from).name}與${city(s, e.to).name}之間`; })() : `${c.name}附近`;
    const plan = {
      field: true, faction: att.faction, defFaction: dfn.faction, units: att.units.map(u => ({ ...u })), defUnits: dfn.units.map(u => ({ ...u })),
      terrain, water, ambush: !!amb, seed: att.id * 31 + dfn.id, name: where, fat: att.fat || 0, defFat: dfn.fat || 0, day: s.day, form: att.form || 'none', defForm: dfn.form || 'none', forge: att.forge || 0, defForge: dfn.forge || 0,
    };
    if (amb) { amb.ambush = 0; log(s, `${fac(s, amb.faction).name}軍${leaderOf(s, amb).name}在${where}設下伏兵，突襲${fac(s, dfn.faction).name}軍！`, amb.faction === s.player || dfn.faction === s.player ? 'big' : ''); }
    const res = await hooks.battle('field', plan, { a: att, d: dfn });
    const caps = resolveField(s, att, dfn, res, ev);
    if (hooks.captives && caps.length) await hooks.captives(caps);
    // 迎擊得手或目標已潰：迎擊部隊回城
    for (const x of [att, dfn]) if (s.armies.includes(x) && x.icpt && !targetOf(s, x.icpt)) endChase(s, x);
    return encounters(s, hooks, ev);
  }
}
