// AI 層：效用評分，依君主方針加權。
import {
  fac, city, citiesOf, gensIn, gensOf, ADJ, atPeace, doCityAction, calcOrders, chance, rand, clamp,
  capOf, troopCapOf, moveUnits, diplomacy, power, gen, randInt, recruitChance, changeRel, pick,
  dominant, bordering, defendersIn, doBuild, buildCost,
} from './rules.js';
import { pickBuild } from './facility.js';
import { DOMINANCE as DOM } from './balance.js';
import { prefType } from './battle.js';
import { muster, reroute, findPath, FOOD_RATE, armiesOf, transfer, transferRoute, intercept, ambush, leaderOf } from './army.js';
import { armyTroops, totalTroops } from './rules.js';
import { routeOf } from './terrain.js';
import { aiIntrigue, aiSubmit, aiRewards } from './intrigue.js';
import { aiOffices, aiEdicts, outlawed } from './court.js';
import { aiElite, aiForm, aiTribes } from './elite.js';
import { diffOf } from './difficulty.js';
import { histPlan, histAttack } from './history.js';
import { aiSecurity, banditAt } from './security.js';

const THRESH = { 擴張: 0.95, 穩健: 1.15, 投機: 1.0, 守成: 1.4 };

function defenseStrength(s, c) {
  const gens = c.owner ? defendersIn(s, c.id, c.owner) : [];
  const best = gens.reduce((a, g) => Math.max(a, g.str), 45);
  return c.troops * (1 + c.wall / 1000 * 0.3) * (0.75 + best / 200);
}

function frontline(s, fid, c) {
  return ADJ[c.id].some(n => { const o = city(s, n).owner; return o !== fid && !atPeace(s, fid, o); });
}

function threat(s, fid, c) {
  return ADJ[c.id].reduce((m, n) => {
    const o = city(s, n);
    return o.owner && o.owner !== fid && !atPeace(s, fid, o.owner) ? Math.max(m, o.troops) : m;
  }, 0);
}

// 一家獨大時的出征評分：打領先者加分（目標可被多家夾擊再加），鄰國互打扣分
function antiBonus(s, fid, dom, t) {
  if (t.owner !== dom) return t.owner && bordering(s, t.owner, dom) ? -DOM.peerPenalty : 0;
  const foes = new Set();
  for (const n of ADJ[t.id]) { const o = city(s, n).owner; if (o && o !== fid && o !== dom && !atPeace(s, o, dom)) foes.add(o); }
  return DOM.attackBonus + Math.min(DOM.pincerMax, foes.size * DOM.pincerBonus);
}

// 規劃一個勢力本季的行動；出征以 plan 形式回傳，由呼叫端執行戰鬥
// opt（玩家的軍團）：{ cities: Set, orders, aim: 'grow'|'guard'|'attack', th, reserve }，只動這些城、只花保留額以上的金，不做外交
export function planTurn(s, fid, opt = null) {
  const f = fac(s, fid);
  let orders = opt ? opt.orders : calcOrders(s, fid, true);
  const attacks = [];
  const th = opt ? opt.th : THRESH[f.aiType] || 1.5;
  const myCities = citiesOf(s, fid).filter(c => !opt || opt.cities.has(c.id));
  const gold = () => f.gold - (opt ? opt.reserve : 0);
  const w = opt ? ({ grow: { dev: 1.6, mil: 0.5 }, guard: { dev: 0.8, mil: 1.6 }, attack: { dev: 1, mil: 1.3 } })[opt.aim] : { dev: 1, mil: 1 };
  const targeted = new Set(armiesOf(s, fid).map(a => a.dest));
  if (armiesOf(s, fid).length >= 3) orders = Math.min(orders, 2);

  // 一家獨大時，與它接壤的勢力互相靠攏、優先夾擊
  // （已有聯軍討伐它時不重複加成）
  const dom = dominant(s), anti = !!dom && dom !== fid && !(s.coalition && s.coalition.target === dom) && bordering(s, fid, dom);

  // 1) 出征（演義模式下依史實方針調整目標）
  const hp = histPlan(s, fid);
  const cand = [];
  for (const c of myCities) {
    if (opt && opt.aim !== 'attack') break;
    const gens = gensIn(s, c.id, fid).filter(g => !g.acted && !g.travel);
    if (!gens.length || c.troops < 3000) continue;
    for (const tid of ADJ[c.id]) {
      const t = city(s, tid);
      if (t.owner === fid || atPeace(s, fid, t.owner)) continue;
      // 路程太遠、或冬季翻山越嶺的出征不考慮
      const rt = routeOf(c.id, tid);
      if (rt.days > 45) continue;
      if (s.season === 3 && rt.segs.some(x => x.t === 'mountain' || x.t === 'plank') && c.y < 170) continue;
      let need = defenseStrength(s, t) * th;
      if (s.coalition && s.coalition.target === t.owner) need *= 0.85;
      if (anti && t.owner === dom) need *= DOM.needMul;
      if (outlawed(s, t.owner)) need *= 0.85;
      if (!t.owner) need *= 1.1;
      if (t.owner === s.player) { const d = diffOf(s); if (s.turn < d.grace) continue; if (!(anti && dom === s.player)) need *= 1.15; need *= d.thresh; }
      if (s.season === 3) need *= 1.2;
      const hx = histAttack(s, fid, hp, myCities.length, t);
      if (!hx) continue;
      need *= hx.need;
      const avail = c.troops * (frontline(s, fid, c) && threat(s, fid, c) > c.troops * 0.5 ? 0.6 : 0.8) * (opt ? opt.send : 1);
      if (avail > need) cand.push({ c, t, avail, score: avail / need + (t.owner ? 0 : 0.1) + (t.size === '大' ? 0.2 : 0) - rt.days / 60 + rand(s) * 0.3 + (anti ? antiBonus(s, fid, dom, t) : 0) + hx.score });
    }
  }
  cand.sort((a, b) => b.score - a.score);
  for (const k of cand) {
    if (orders <= 0 || attacks.length >= 2) break;
    if (targeted.has(k.t.id)) continue;
    if (attacks.some(a => a.from === k.c.id)) continue;
    if (f.food < k.avail * FOOD_RATE * 4) continue;
    const gens = gensIn(s, k.c.id, fid).filter(g => !g.acted && !g.travel && !(opt && g.id === f.ruler)).sort((a, b) => b.str + b.int / 3 - (a.str + a.int / 3)).slice(0, 3);
    if (!gens.length || (opt && gens[0].str < 65)) continue;   // 軍團不讓庸將領兵
    // 君主留守機率
    const units = [];
    const n = gens.length;
    const lanes = n === 1 ? [1] : n === 2 ? [1, 0] : [1, 0, 2];
    gens.forEach((g, i) => units.push({ genId: g.id, troops: Math.floor(k.avail / n), type: prefType(s, g), lane: lanes[i] }));
    // 城防高時，最弱的一位改帶衝車
    if (n >= 3 && k.t.wall >= 400) units[n - 1].type = 'siege';
    for (const g of gens) g.acted = true;
    attacks.push({ faction: fid, from: k.c.id, to: k.t.id, units });
    targeted.add(k.t.id);
    orders--;
  }

  // 1.5) 調動武將：空城補人、後方閒將往前線（不耗軍令，每月至多兩批）
  aiTransfers(s, fid, myCities);

  // 2) 內政
  const work = [];
  for (const c of myCities) {
    for (const g of gensIn(s, c.id, fid).filter(x => !x.acted)) work.push({ c, g });
  }
  work.sort(() => rand(s) - 0.5);
  for (const { c, g } of work) {
    if (orders <= 0) break;
    if (opt && (g.travel || g.army)) continue;
    if (aiSecurity(s, fid, c, g)) { orders--; continue; }
    const front = frontline(s, fid, c);
    const thr = threat(s, fid, c);
    const opts = [];
    if (c.troops < troopCapOf(c) && gold() >= 100 && f.food > (opt ? Math.max(1500, totalTroops(s, fid) * 0.11) : 800) && c.order >= (opt ? 40 : 0)) opts.push(['draft', ((front ? 3 : 1) * (thr > c.troops ? 2 : 1) + (c.order > 50 ? 0.5 : -1)) * w.mil]);
    if (c.order < 75) opts.push(['govern', (80 - c.order) / 10]);
    if (c.kind === 'city' && c.farm < capOf(c) && gold() >= 50) opts.push(['farm', (f.food < 3000 ? 2.5 : 1.2) * w.dev]);
    if (c.kind !== 'pass' && c.market < capOf(c) && gold() >= 50) opts.push(['market', (f.gold < 600 ? 2.5 : 1.2) * w.dev]);
    if (c.wall < capOf(c) && gold() >= 60 && front) opts.push(['wall', (f.aiType === '守成' ? 1.8 : 0.8) * w.mil]);
    if (s.generals.some(x => x.city === c.id && (x.status === 'hidden' || x.status === 'free')) && chance(s, 30)) opts.push(['search', 2]);
    const bk = gold() >= 700 && pickBuild(c, front);
    if (bk && gold() >= buildCost(c, bk, g) + 400) opts.push(['build', 1.4 + gold() / 2000]);
    if (!opts.length) continue;
    opts.sort((a, b) => b[1] - a[1]);
    const act = opts[0][0];
    const r = act === 'build' ? doBuild(s, fid, c.id, g.id, bk) : doCityAction(s, fid, c.id, g.id, act);
    if (r.ok) orders--;
  }

  // 3) 調兵：後方往前線
  for (const c of myCities) {
    if (frontline(s, fid, c) || c.troops < 4000) continue;
    if (s.hero && fid === s.player && s.hero.fief.includes(c.id)) continue;   // 不動玩家封地的兵
    const dest = ADJ[c.id].map(id => city(s, id)).filter(x => x.owner === fid && frontline(s, fid, x) && (!opt || opt.cities.has(x.id))).sort((a, b) => a.troops - b.troops)[0];
    if (dest) moveUnits(s, fid, c.id, dest.id, [], Math.floor(c.troops * 0.6));
  }

  if (opt) return attacks;

  // 4) 外交
  if (chance(s, 20) && f.gold > 900) {
    const others = Object.values(s.factions).filter(o => o.alive && o.id !== fid && o.id !== s.player && !(anti && o.id === dom));
    if (others.length) {
      const strong = others.sort((a, b) => power(s, b.id) - power(s, a.id))[0];
      if (f.aiType !== '擴張' || chance(s, 30)) diplomacy(s, fid, strong.id, 'gift');
    }
  }
  if (chance(s, 10)) {
    const others = Object.values(s.factions).filter(o => o.alive && o.id !== fid && o.id !== s.player);
    for (const o of others) if (!(anti && o.id === dom) && (f.relations[o.id] || 0) >= 0 && !atPeace(s, fid, o.id) && chance(s, 30)) diplomacy(s, fid, o.id, 'truce');
  }
  // 威脅解除後，為合縱而結的盟約轉為短期停戰，以免天下永遠和平
  if (!anti && f.pact) {
    for (const id of Object.keys(f.pact)) {
      const o = fac(s, id);
      if (!f.alliance[id]) continue;
      delete f.alliance[id]; delete o.alliance[fid];
      f.truce[id] = Math.max(f.truce[id] || 0, s.turn + DOM.pactEnd); o.truce[fid] = Math.max(o.truce[fid] || 0, s.turn + DOM.pactEnd);
    }
    f.pact = {};
  }
  // 合縱：與同樣接壤領先者的勢力改善關係，進而停戰、結盟
  if (anti) for (const o of Object.values(s.factions)) {
    if (!o.alive || o.id === fid || o.id === dom || o.id === s.player || f.alliance[o.id] || !bordering(s, o.id, dom) || !chance(s, DOM.pactPct)) continue;
    changeRel(s, fid, o.id, DOM.pactRel);
    const rel = f.relations[o.id];
    if (rel >= 50) { diplomacy(s, fid, o.id, 'ally'); if (f.alliance[o.id]) (f.pact = f.pact || {})[o.id] = true; }
    else if (rel >= 0 && !atPeace(s, fid, o.id)) diplomacy(s, fid, o.id, 'truce');
  }
  // AI 偶爾向玩家贈禮
  const p = s.player;
  if (fac(s, p).alive && chance(s, 6) && (f.relations[p] || 0) > 20 && f.gold > 1200) {
    f.gold -= 200; fac(s, p).gold += 200; changeRel(s, fid, p, 8);
    s.log.unshift({ t: '', text: `${f.name}遣使贈送 200 金，表示友好。`, kind: '' });
  }
  return attacks;
}

// 武將調動：先補沒有武將的前線據點，再把後方多餘的閒將送往缺將的前線
function aiTransfers(s, fid, myCities) {
  const f = fac(s, fid);
  const idle = c => gensIn(s, c.id, fid).filter(g => !g.acted && g.id !== f.ruler);
  const staff = c => gensIn(s, c.id, fid).length;
  // 缺將的前線，以及鬧盜賊卻無人坐鎮的後方
  const trouble = c => { const b = banditAt(s, c.id); return !!b && b.troops >= 1500 && staff(c) < 1; };
  const need = myCities.filter(c => (frontline(s, fid, c) && staff(c) < 2) || trouble(c))
    .sort((a, b) => staff(a) - staff(b) || threat(s, fid, b) - threat(s, fid, a));
  let moves = 0;
  for (const t of need) {
    if (moves >= 2) break;
    // 捐出方：後方據點留一人，前線據點至少留三人
    let best = null;
    for (const c of myCities) {
      if (c === t) continue;
      const free = idle(c), keep = frontline(s, fid, c) ? 3 : 1;
      if (!free.length || staff(c) - 1 < keep) continue;
      const rt = transferRoute(s, fid, c.id, t.id);
      if (!rt || rt.months > 3) continue;
      if (!best || rt.months < best.rt.months || (rt.months === best.rt.months && free.length > best.free.length)) best = { c, rt, free };
    }
    if (!best) continue;
    const g = best.free.sort((a, b) => b.str + b.int - (a.str + a.int))[0];
    if (transfer(s, fid, best.c.id, t.id, [g.id]).ok) moves++;
  }
}

// 電腦勢力：出陣與部隊管理
export function aiMilitary(s, fid) {
  const out = [];
  const lord = fid !== s.player || !!s.hero;   // 武將扮演時，玩家所屬勢力的君主仍由電腦主持
  if (lord) {
    aiRewards(s, fid);
    aiOffices(s, fid);
    aiEdicts(s, fid);
    aiTribes(s, fid);
    aiSubmit(s, fid);
    if (!fac(s, fid).alive) return out;
  }
  for (const p of planTurn(s, fid)) {
    const tot = p.units.reduce((a, u) => a + u.troops, 0);
    for (const u of p.units) gen(s, u.genId).acted = false;
    aiElite(s, fid, p.units);
    // 糧草只帶路程所需再多二十日（上限兩個月），不夠時由後方運糧
    const days = routeOf(p.from, p.to).days * 1.25 + 20;
    const r = muster(s, fid, p.from, p.units, Math.round(tot * FOOD_RATE * Math.max(1, days / 30)), p.to, 'normal', aiForm(s, p.units));
    if (r.ok) out.push(r.army);
  }
  if (lord) { aiIntrigue(s, fid); const d = aiDefense(s, fid); if (d) out.push(d); }
  for (const a of armiesOf(s, fid)) {
    if (a.icpt || a.ambush) continue;   // 迎擊、伏兵中的部隊自行處理
    const d = city(s, a.dest);
    // 目標已成友方或和平：改回最近己方城
    if (!a.edge && !a.path.length && city(s, a.at).owner !== fid) {
      const home = citiesOf(s, fid).map(c => ({ c, p: findPath(s, fid, a.at, c.id) })).filter(x => x.p).sort((x, y) => x.p.length - y.p.length)[0];
      if (home) reroute(s, a, home.c.id);
    } else if (d.owner !== fid && d.owner && atPeace(s, fid, d.owner) && a.path.length) {
      const home = citiesOf(s, fid)[0];
      if (home) reroute(s, a, home.id);
    }
  }
  return out;
}

// 迎擊與伏兵：敵軍來犯己方據點時，兵力足夠就出城迎擊；智將坐鎮時改設伏兵（每月至多一次，不耗軍令）
export function aiDefense(s, fid, only = null) {
  const mine = new Set(citiesOf(s, fid).filter(c => !only || only.has(c.id)).map(c => c.id));
  const busy = new Set(armiesOf(s, fid).filter(a => a.icpt).map(a => a.icpt));
  const lurk = new Set(armiesOf(s, fid).filter(a => a.ambush).map(a => a.at));
  // 來犯己方據點的敵軍，以及要搶佔我方鄰近中立據點的敵軍（攔截）
  const near = id => mine.has(id) || (!city(s, id).owner && ADJ[id].some(n => mine.has(n)));
  const foes = s.armies.filter(a => a.faction !== fid && !atPeace(s, fid, a.faction) && !a.icpt && near(a.dest) && !busy.has(a.id))
    .map(a => ({ a, n: armyTroops(a), c: city(s, a.dest) })).sort((x, y) => y.n - x.n);
  // 經過我方據點旁的敵方運糧隊：派小隊去劫
  for (const v of s.convoys || []) {
    if (v.faction === fid || atPeace(s, fid, v.faction) || busy.has(v.id)) continue;
    const next = v.edge ? v.edge.to : v.path.length ? v.path[0] : v.at;
    if (mine.has(next)) foes.push({ a: v, n: 900, c: city(s, next), cv: true });
  }
  for (const { a, n, c, cv } of foes) {
    if (lurk.has(c.id)) continue;
    // 出兵處：被攻的城本身，或相鄰的己方據點（援軍）
    const bases = [c, ...ADJ[c.id].map(id => city(s, id))].filter(x => x.owner === fid && mine.has(x.id));
    for (const b of bases) {
      const spare = b === c ? b.troops * 0.7 : b.troops * 0.6;
      if (spare < n * 0.6 || spare < 2500) continue;
      const gens = gensIn(s, b.id, fid).filter(g => !g.acted && !g.travel && g.id !== fac(s, fid).ruler).sort((x, y) => y.str + y.int / 2 - (x.str + x.int / 2)).slice(0, 2);
      if (!gens.length) continue;
      const troops = Math.floor(Math.min(spare, n * 1.4));
      const units = gens.map((g, i) => ({ genId: g.id, troops: Math.floor(troops / gens.length), type: prefType(s, g), lane: i }));
      const food = Math.round(troops * FOOD_RATE * 2);
      if (fac(s, fid).food < food) continue;
      const smart = !cv && b === c && gens.some(g => g.int >= 75) && chance(s, 50);
      const r = smart ? ambush(s, fid, c.id, units, food) : intercept(s, fid, b.id, units, food, a.id);
      if (!r.ok) continue;
      if (a.faction === s.player) s.log.unshift({ t: '', text: smart ? `${c.name}的守軍似乎有所動作……` : cv ? `${fac(s, fid).name}軍自${b.name}出城，要劫你的運糧隊！` : `${fac(s, fid).name}軍自${b.name}出城迎擊你的部隊！`, kind: 'warn' });
      return r.army;
    }
  }
  return null;
}

// 對玩家提出的外交回應：AI 在玩家贈禮後偶爾主動提議停戰
export function aiProposals(s) {
  const out = [];
  const p = s.player, dom = dominant(s);
  for (const f of Object.values(s.factions)) {
    if (!f.alive || f.id === p) continue;
    const rel = f.relations[p] || 0;
    // 玩家獨大時鄰國較少示好；別家獨大時，同受威脅的鄰國更願意與玩家停戰
    const near = dom && dom !== f.id && bordering(s, f.id, dom);
    const mul = near && dom === p ? DOM.proposalMul : 1, rally = near && dom !== p && bordering(s, p, dom);
    if (!atPeace(s, f.id, p) && rel >= (rally ? DOM.rallyRel : 30) && chance(s, rally ? DOM.rallyPct : 12 * mul)) out.push({ from: f.id, kind: 'truce' });
    else if (!f.alliance[p] && rel >= 70 && chance(s, 10 * mul)) out.push({ from: f.id, kind: 'ally' });
  }
  return out.slice(0, 1);
}
