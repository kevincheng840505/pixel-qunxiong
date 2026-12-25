// 軍團制：玩家把一批據點交給軍團長，由他依方針自動內政、調兵、出征，不耗玩家的軍令。
// 規則層，不碰畫面。s.corps：[{ id, name, leader, cities: [據點 id], aim, rep }]
import { city, gen, fac, citiesOf, gensOf, clamp, log, armyTroops } from './rules.js';
import { planTurn, aiDefense } from './ai.js';
import { muster, FOOD_RATE } from './army.js';
import { routeOf } from './terrain.js';
import { aiElite, aiForm } from './elite.js';

export const CORPS_MAX = 3;
export const CORPS_RESERVE = 400;      // 軍團不會把金花到這個數以下
export const AIMS = {
  grow: { name: '內政', desc: '專心開墾、經商、施政，不主動出兵' },
  guard: { name: '守備', desc: '徵兵修城、迎擊來犯之敵，不主動出兵' },
  attack: { name: '進攻', desc: '兵力足夠就攻打相鄰的敵方與中立據點，打下的城併入軍團' },
};
const NUM = ['一', '二', '三', '四', '五'];

export const corpsList = s => s.corps || [];
export const corpsOf = (s, cid) => corpsList(s).find(k => k.cities.includes(cid)) || null;
export const corpsById = (s, id) => corpsList(s).find(k => k.id === id) || null;
export const corpsOrders = (s, k) => clamp(2 + Math.floor(k.cities.length / 2) + (gen(s, k.leader).cha >= 80 ? 1 : 0), 2, 7);
// 可任軍團長：現役、非君主、未被俘、不是別的軍團長
export const leaderOk = (s, fid, g, self = null) => !!g && g.status === 'active' && g.faction === fid && g.id !== fac(s, fid).ruler && !corpsList(s).some(k => k.leader === g.id && k !== self);

export function createCorps(s, fid, leader, cities, aim = 'guard') {
  if (s.hero) return { ok: false, msg: '扮演武將時不能編組軍團' };
  s.corps = s.corps || [];
  if (s.corps.length >= CORPS_MAX) return { ok: false, msg: `最多 ${CORPS_MAX} 個軍團` };
  const g = gen(s, leader);
  if (!leaderOk(s, fid, g)) return { ok: false, msg: '這名武將不能擔任軍團長' };
  if (!AIMS[aim]) return { ok: false, msg: '沒有這種方針' };
  const cs = [...new Set(cities)].filter(id => city(s, id) && city(s, id).owner === fid && !corpsOf(s, id));
  if (!cs.length) return { ok: false, msg: '請至少選一座據點' };
  s.corpsSeq = (s.corpsSeq || 0) + 1;
  const used = new Set(s.corps.map(k => k.name));
  const name = NUM.map(n => `第${n}軍團`).find(n => !used.has(n)) || `第${s.corpsSeq}軍團`;
  const k = { id: s.corpsSeq, name, leader, cities: cs, aim, rep: null };
  for (const id of cs) city(s, id).policy = null;   // 軍團接手，取消原本的委任
  s.corps.push(k);
  return { ok: true, corps: k, msg: `編成${name}，由${g.name}統領 ${cs.length} 座據點，方針「${AIMS[aim].name}」。` };
}
export function setCorps(s, fid, id, patch) {
  const k = corpsById(s, id);
  if (!k) return { ok: false, msg: '沒有這個軍團' };
  if (patch.aim) { if (!AIMS[patch.aim]) return { ok: false, msg: '沒有這種方針' }; k.aim = patch.aim; }
  if (patch.leader) { if (!leaderOk(s, fid, gen(s, patch.leader), k)) return { ok: false, msg: '這名武將不能擔任軍團長' }; k.leader = patch.leader; }
  if (patch.cities) {
    const cs = [...new Set(patch.cities)].filter(c => city(s, c) && city(s, c).owner === fid && (!corpsOf(s, c) || corpsOf(s, c) === k));
    if (!cs.length) return { ok: false, msg: '請至少留一座據點（或直接解散軍團）' };
    k.cities = cs;
    for (const c of cs) city(s, c).policy = null;
  }
  return { ok: true, msg: `${k.name}已調整。` };
}
export function disbandCorps(s, id) {
  const k = corpsById(s, id);
  if (!k) return { ok: false, msg: '沒有這個軍團' };
  s.corps = s.corps.filter(x => x !== k);
  for (const a of s.armies) if (a.corps === id) a.corps = null;
  return { ok: true, msg: `${k.name}解散，據點回到你手中。` };
}
// 軍團部隊攻下的據點併入軍團
export function corpsCapture(s, a, cid) {
  const k = a.corps && corpsById(s, a.corps);
  if (k && a.faction === s.player && !k.cities.includes(cid) && !corpsOf(s, cid)) k.cities.push(cid);
}

// 月底：每個軍團行動一次。回傳出陣的部隊
export function corpsMonth(s, fid) {
  const out = [];
  if (s.hero || !s.corps) return out;
  for (const k of [...s.corps]) {
    k.cities = k.cities.filter(id => city(s, id).owner === fid);
    const g = gen(s, k.leader);
    if (!g || g.status !== 'active' || g.faction !== fid || g.id === fac(s, fid).ruler) {
      // 軍團長不在了：由軍團內官階最高的人接手，沒有人就解散
      const set = new Set(k.cities);
      const next = gensOf(s, fid).filter(x => set.has(x.city) && leaderOk(s, fid, x, k)).sort((a, b) => b.str + b.int + b.cha - (a.str + a.int + a.cha))[0];
      if (next && k.cities.length) { k.leader = next.id; log(s, `${k.name}改由${next.name}統領。`, 'warn'); }
      else { disbandCorps(s, k.id); log(s, `${k.name}群龍無首，已經解散。`, 'warn'); continue; }
    }
    if (!k.cities.length) { disbandCorps(s, k.id); log(s, `${k.name}的據點盡失，已經解散。`, 'warn'); continue; }
    const L = gen(s, k.leader), cities = new Set(k.cities);
    const gold0 = fac(s, fid).gold, acted0 = gensOf(s, fid).filter(x => x.acted).length;
    const opt = { cities, orders: corpsOrders(s, k), aim: k.aim, th: clamp(1.9 - (L.int - 70) / 150 - (L.str - 70) / 250, 1.5, 2.1), send: 0.8, reserve: CORPS_RESERVE };
    const plans = planTurn(s, fid, opt);
    const went = [];
    for (const p of plans) {
      const tot = p.units.reduce((a, u) => a + u.troops, 0);
      for (const u of p.units) gen(s, u.genId).acted = false;
      aiElite(s, fid, p.units);
      const days = routeOf(p.from, p.to).days * 1.25 + 20;
      const r = muster(s, fid, p.from, p.units, Math.round(tot * FOOD_RATE * Math.max(1, days / 30)), p.to, 'normal', aiForm(s, p.units));
      if (r.ok) { r.army.corps = k.id; out.push(r.army); went.push(`${gen(s, p.units[0].genId).name}率 ${armyTroops(r.army)} 兵攻打${city(s, p.to).name}`); }
    }
    if (k.aim !== 'grow') { const d = aiDefense(s, fid, cities); if (d) { d.corps = k.id; out.push(d); went.push(`${gen(s, d.units[0].genId).name}出城${d.ambush ? '設伏' : '迎擊'}`); } }
    const n = Math.max(0, gensOf(s, fid).filter(x => x.acted).length - acted0 - went.length);
    k.rep = { turn: s.turn, acts: n, gold: Math.max(0, gold0 - fac(s, fid).gold), went };
    if (went.length) log(s, `${k.name}（${L.name}）：${went.join('；')}。`, 'big');
    else if (n) log(s, `${k.name}（${L.name}）完成 ${n} 項內政。`);
  }
  return out;
}
