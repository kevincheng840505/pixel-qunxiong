// 武將扮演：以一名臣子的身分遊玩。累積功績升官、受封城池，最後可以自立為王。
// 君主與其他城池由電腦治理；玩家只能指揮自己與封地內的武將。規則層，不碰畫面。
import { FACTIONS, EXTRA_FACTIONS } from './data.js';
import { gen, fac, city, citiesOf, gensIn, ADJ, log, checkElimination, facName } from './rules.js';

export const HERO_RANKS = [
  { name: '部將', merit: 0,   orders: 1, fief: 0, desc: '只能指揮自己，可在所在城池內政、施計、率兵出陣（最多 3,000 兵）' },
  { name: '太守', merit: 60,  orders: 2, fief: 1, desc: '受封一城，城中武將與兵馬都歸你調度' },
  { name: '都督', merit: 180, orders: 3, fief: 3, desc: '統領三城；可以起兵自立' },
  { name: '重臣', merit: 400, orders: 4, fief: 5, desc: '統領五城，位極人臣' },
];
export const INDEP_RANK = 2;
export const SOLO_TROOPS = 3000;     // 不在封地時，最多帶出的兵
export const CAPTURE_MERIT = 25;     // 親自攻下據點的額外功績

export const heroGen = s => (s.hero ? gen(s, s.hero.gid) : null);
export const heroRank = s => HERO_RANKS[s.hero.rank];

export function startHero(s, gid) {
  const g = gen(s, gid);
  s.hero = { gid, exp0: g.exp || 0, bonus: 0, rank: 0, fief: [] };
  s.player = g.faction;
  s.orders = heroRank(s).orders;
}

export const merit = s => Math.max(0, (heroGen(s).exp || 0) - s.hero.exp0) + s.hero.bonus;
export const nextRank = s => HERO_RANKS[s.hero.rank + 1] || null;

// 可指揮的城：封地，或主角所在的己方城
export function canCommandCity(s, cid) {
  const c = city(s, cid);
  if (c.owner !== s.player) return false;
  if (!s.hero) return true;
  return s.hero.fief.includes(cid) || heroGen(s).city === cid;
}
// 可指揮的武將：主角本人，或封地內的非君主武將
export function commandable(s, g) {
  if (!g || g.faction !== s.player || g.status !== 'active') return false;
  if (!s.hero) return true;
  if (g.id === s.hero.gid) return true;
  return s.hero.fief.includes(g.city) && g.id !== fac(s, s.player).ruler;
}
// 出陣時能帶的兵：封地不限，其他城最多 SOLO_TROOPS
export const troopLimit = (s, cid) => (!s.hero || s.hero.fief.includes(cid) ? Infinity : SOLO_TROOPS);

// 這場仗主角有沒有親身參與（守城時人在城中也算）
export function heroInBattle(s, kind, plan) {
  const id = s.hero.gid, g = heroGen(s);
  if (plan.units.some(u => u.genId === id) || (plan.defUnits || []).some(u => u.genId === id)) return true;
  return kind === 'siege' && g.city === plan.to && !g.army && !g.travel;
}

// 每月：檢查主角處境、升官、補封地
export function heroTick(s) {
  if (!s.hero) return;
  const h = s.hero, g = heroGen(s);
  if (g.status === 'dead') { s.over = 'lose'; log(s, `${g.name}身故，一生功業至此而終。`, 'big'); return; }
  if (g.status === 'captive') return;
  if (g.status !== 'active' || !g.faction) { s.over = 'lose'; log(s, `${g.name}失去主君，流落江湖。`, 'big'); return; }
  if (g.faction !== s.player) {
    s.player = g.faction; h.rank = 0; h.fief = [];
    log(s, `${g.name}改投${facName(s, g.faction)}，從部將做起。`, 'good');
  }
  const f = fac(s, s.player);
  if (f.ruler === g.id) {
    s.hero = null;
    log(s, `${g.name}繼承大業，成為${f.name}之主！從此號令全軍。`, 'big');
    return;
  }
  h.fief = h.fief.filter(id => city(s, id).owner === s.player);
  while (nextRank(s) && merit(s) >= nextRank(s).merit) {
    h.rank++;
    log(s, `${g.name}功績卓著，${gen(s, f.ruler).name}拜為${heroRank(s).name}。`, 'good');
  }
  fillFief(s);
}

function fillFief(s) {
  const h = s.hero, g = heroGen(s), f = fac(s, s.player);
  const want = heroRank(s).fief, seat = gen(s, f.ruler).city;
  const ok = c => c.owner === s.player && c.id !== seat && !h.fief.includes(c.id);
  while (h.fief.length < want) {
    const mine = citiesOf(s, s.player);
    const near = h.fief.flatMap(id => ADJ[id]).map(id => city(s, id));
    const pick = [city(s, g.city), ...near, ...mine.filter(c => c.kind === 'city'), ...mine].find(ok);
    if (!pick) break;
    h.fief.push(pick.id);
    log(s, `${g.name}受封${pick.name}。`, 'good');
  }
}

// 起兵自立：帶著封地與封地內的武將建立新勢力
export function canIndependence(s) {
  if (!s.hero) return { ok: false, msg: '' };
  if (s.hero.rank < INDEP_RANK) return { ok: false, msg: `需官至${HERO_RANKS[INDEP_RANK].name}` };
  if (!s.hero.fief.length) return { ok: false, msg: '沒有封地' };
  const g = heroGen(s);
  if (g.army || g.travel || !s.hero.fief.includes(g.city)) return { ok: false, msg: '主角須身在封地' };
  if (!freeSlot(s)) return { ok: false, msg: '天下已無空位' };
  return { ok: true, msg: '' };
}
function freeSlot(s) {
  return [...FACTIONS, ...EXTRA_FACTIONS].map(d => d.id).find(id => s.factions[id] && !s.factions[id].alive && !citiesOf(s, id).length);
}
export function independence(s) {
  const can = canIndependence(s);
  if (!can.ok) return can;
  const old = s.player, of = fac(s, old), g = heroGen(s), fid = freeSlot(s), f = fac(s, fid);
  f.alive = true; f.name = g.name; f.realm = ''; f.rank = 0; f.heir = null; f.hunger = 0;
  f.gold = Math.round(of.gold * 0.3) + 300; f.food = Math.round(of.food * 0.3) + 1500;
  of.gold = Math.round(of.gold * 0.7); of.food = Math.round(of.food * 0.7);
  f.truce = {}; f.alliance = {};
  for (const k in f.relations) f.relations[k] = 0;
  for (const o of Object.values(s.factions)) if (o.id !== fid) o.relations[fid] = 0;
  f.relations[old] = of.relations[fid] = -80;
  const fief = s.hero.fief.slice();
  let n = 0;
  for (const cid of fief) {
    const c = city(s, cid);
    c.owner = fid; c.policy = null;
    for (const x of gensIn(s, cid, old)) {
      if (x.id === of.ruler || x.army) continue;
      x.faction = fid; x.office = null; x.travel = null; x.loyalty = Math.max(55, Math.min(80, x.loyalty)); n++;
    }
  }
  g.faction = fid; g.office = null; g.loyalty = 100;
  f.ruler = g.id;
  s.player = fid;
  s.hero = null;
  s.indep = true;
  log(s, `${g.name}據${fief.map(id => city(s, id).name).join('、')}起兵自立，與${of.name}決裂！麾下 ${n} 名武將追隨。`, 'big');
  checkElimination(s, old, fid);
  return { ok: true, msg: `${g.name}起兵自立！` };
}
