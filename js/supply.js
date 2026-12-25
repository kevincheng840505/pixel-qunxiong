// 運糧與補給隊：部隊隨軍只能帶兩個月糧草，再久就靠後方的運糧隊；運糧隊會被敵軍劫走。
// 規則層，不碰畫面。s.convoys：[{ id, faction, convoy: true, food, to: 部隊 id, at, edge, path, dest, origin }]
// 位置欄位（at／edge／path／dest）與部隊相同，所以迎擊（劫糧）、改道、地圖座標都能共用 army.js 的函式。
import { city, fac, citiesOf, atPeace, armyTroops, log, edgeOf } from './rules.js';
import { FOOD_RATE, DAYS, findPath, pathDays, armyXY, armyOf, leaderOf, lurking, AMBUSH_RANGE, endChase } from './army.js';
import { routeOf, segAt, TERRAINS, ROAD_GRADE, LI_PER_UNIT } from './terrain.js';

export const CARRY_MONTHS = 2;        // 隨軍攜帶上限（月）
export const CONVOY_LI = 45;          // 運糧隊日程（里）
export const SUPPLY = { lowDays: 15, months: 2, reach: 75, share: 0.6, loot: 0.7, range: 2.5 };
export const carryCap = troops => Math.ceil(troops * FOOD_RATE * CARRY_MONTHS);
export const convoyOf = (s, id) => (s.convoys || []).find(c => c.id === id) || null;
export const convoyFor = (s, armyId) => (s.convoys || []).find(c => c.to === armyId) || null;
const passable = (s, fid, id) => { const o = city(s, id).owner; return o === fid || (!!o && atPeace(s, fid, o)); };

// 運糧隊該往哪走：部隊在據點就去那裡；部隊在路上，先到它出發的那一端再跟上去
function routeTo(s, fid, from, a) {
  if (!a.edge) { if (a.at === from) return []; return findPath(s, fid, from, a.at); }
  const X = a.edge.from, Y = a.edge.to;
  if (from === X) return [Y];
  if (from === Y) return [X];
  // 兩端擇近；那一端必須是我方走得過去的地方
  const opts = [[X, Y], [Y, X]].map(([n, o]) => ({ n, o, p: (passable(s, fid, n) || n === from) ? findPath(s, fid, from, n) : null })).filter(x => x.p);
  if (!opts.length) return null;
  const best = opts.sort((a1, b1) => pathDays(s, fid, from, a1.p) - pathDays(s, fid, from, b1.p))[0];
  return [...best.p, best.o];
}

// 可為某支部隊運糧的出發據點（路程最近、勢力存糧足夠）；回傳 { from, path, days, food } 或 null
export function supplyPlan(s, a) {
  const f = fac(s, a.faction), n = armyTroops(a);
  const want = Math.max(0, Math.round(n * FOOD_RATE * SUPPLY.months - a.food));
  const food = Math.min(want, Math.floor(f.food * SUPPLY.share));
  if (food < n * FOOD_RATE * 0.5) return null;
  let best = null;
  for (const c of citiesOf(s, a.faction)) {
    const p = routeTo(s, a.faction, c.id, a);
    if (p == null) continue;
    const days = pathDays(s, a.faction, c.id, p) * 30 / CONVOY_LI;
    if (days <= SUPPLY.reach && (!best || days < best.days)) best = { from: c.id, path: p, days, food };
  }
  return best;
}

// 派出運糧隊
export function sendConvoy(s, a) {
  if (convoyFor(s, a.id)) return { ok: false, msg: '已有運糧隊在路上' };
  if (!a.edge && city(s, a.at).owner === a.faction) {
    // 就在己方據點：直接補足
    const f = fac(s, a.faction), add = Math.min(f.food, Math.max(0, carryCap(armyTroops(a)) - Math.round(a.food)));
    if (add <= 0) return { ok: false, msg: '糧草充足' };
    f.food -= add; a.food += add;
    return { ok: true, msg: `${leaderOf(s, a).name}軍就地補足糧草 ${add}。` };
  }
  const p = supplyPlan(s, a);
  if (!p) return { ok: false, msg: '後方存糧不足，或沒有通往這支部隊的糧道' };
  const cv = { id: ++s.armySeq, faction: a.faction, convoy: true, food: p.food, to: a.id, at: p.from, edge: null, path: p.path, dest: p.path.length ? p.path[p.path.length - 1] : p.from, origin: p.from };
  fac(s, a.faction).food -= p.food;
  (s.convoys = s.convoys || []).push(cv);
  return { ok: true, convoy: cv, msg: `運糧隊自${city(s, p.from).name}出發，為${leaderOf(s, a).name}軍送糧 ${p.food}（約 ${Math.ceil(p.days)} 日）。` };
}

// 月初：糧草將盡的部隊自動請後方運糧（玩家可在選單關閉）
export function autoSupply(s) {
  s.convoys = s.convoys || [];
  for (const a of s.armies) {
    if (a.faction === s.player && s.opt && s.opt.supply === false) continue;
    if (convoyFor(s, a.id)) continue;
    const n = armyTroops(a);
    if (a.food >= n * FOOD_RATE * SUPPLY.lowDays / DAYS) continue;
    if (!a.edge && !a.path.length && city(s, a.at).owner === a.faction && !lurking(a)) continue;   // 即將入城
    const r = sendConvoy(s, a);
    if (r.ok && a.faction === s.player) log(s, r.msg);
  }
}

function refund(s, cv, why) {
  s.convoys = s.convoys.filter(x => x !== cv);
  if (fac(s, cv.faction).alive) fac(s, cv.faction).food += Math.round(cv.food);
  if (why && cv.faction === s.player) log(s, `運糧隊${why}，折返${city(s, cv.origin).name}。`);
}

// 每個時段：運糧隊前進、交糧、被劫
export function convoyStep(s, time, ev) {
  if (!s.convoys || !s.convoys.length) return;
  for (const cv of [...s.convoys]) {
    const a = armyOf(s, cv.to);
    if (!a || a.faction !== cv.faction) { refund(s, cv, a ? '' : '找不到部隊'); continue; }
    // 在據點時重新認路
    if (!cv.edge) {
      const p = routeTo(s, cv.faction, cv.at, a);
      if (p == null) { refund(s, cv, '糧道被斷'); continue; }
      cv.path = p; cv.dest = p.length ? p[p.length - 1] : cv.at;
    }
    let t = time;
    while (t > 1e-6 && (cv.edge || cv.path.length)) {
      if (!cv.edge) { cv.edge = { from: cv.at, to: cv.path[0], prog: 0 }; cv.at = null; }
      const r = routeOf(cv.edge.from, cv.edge.to), sg = segAt(r, cv.edge.prog);
      const spd = (r.type === 'water' ? r.liDay : CONVOY_LI * TERRAINS[sg.t].mul * ROAD_GRADE[r.grade].mul) / LI_PER_UNIT;
      const stop = sg.b > cv.edge.prog + 1e-6 ? sg.b : r.len, need = (stop - cv.edge.prog) / spd;
      if (t < need) { cv.edge.prog += t * spd; break; }
      cv.edge.prog = stop; t -= need;
      if (cv.edge.prog >= r.len - 1e-6) {
        const node = cv.edge.to;
        // 不進敵方或中立據點：部隊就在前面，停在城外等交糧
        if (!passable(s, cv.faction, node)) { cv.edge.prog = r.len - 0.5; break; }
        cv.edge = null; cv.at = node; cv.path.shift();
        break;
      }
    }
    // 交糧
    const p = armyXY(s, cv), q = armyXY(s, a);
    const same = (!cv.edge && !a.edge && cv.at === a.at);
    if (same || Math.hypot(p.x - q.x, p.y - q.y) < SUPPLY.range) {
      a.food += cv.food;
      s.convoys = s.convoys.filter(x => x !== cv);
      if (cv.faction === s.player) log(s, `運糧隊抵達，${leaderOf(s, a).name}軍得糧 ${Math.round(cv.food)}。`, 'good');
      ev.push({ kind: 'supply', x: p.x, y: p.y, faction: cv.faction });
      continue;
    }
    // 被劫：敵軍就在附近（伏兵以埋伏的據點為準）
    for (const e of s.armies) {
      if (e.faction === cv.faction || atPeace(s, e.faction, cv.faction)) continue;
      const lurk = lurking(e), o = lurk ? city(s, e.at) : armyXY(s, e);
      if (Math.hypot(p.x - o.x, p.y - o.y) >= (lurk ? AMBUSH_RANGE : SUPPLY.range)) continue;
      const got = Math.round(cv.food * SUPPLY.loot);
      e.food += got;
      s.convoys = s.convoys.filter(x => x !== cv);
      const mine = e.faction === s.player || cv.faction === s.player;
      log(s, `${fac(s, e.faction).name}軍${leaderOf(s, e).name}劫走了${fac(s, cv.faction).name}的運糧隊，奪糧 ${got}！`, mine ? (e.faction === s.player ? 'good' : 'warn') : '');
      ev.push({ kind: 'raid', x: p.x, y: p.y, faction: e.faction, from: cv.faction });
      for (const x of [...s.armies]) if (x.icpt === cv.id) endChase(s, x);
      break;
    }
  }
}
// 運糧隊還要走幾日（估算）
export function convoyEta(s, cv) {
  const a = armyOf(s, cv.to);
  if (!a) return 0;
  const p = armyXY(s, cv), q = armyXY(s, a);
  return Math.max(1, Math.ceil(Math.hypot(p.x - q.x, p.y - q.y) * LI_PER_UNIT / CONVOY_LI));
}
