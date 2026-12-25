// 治安、盜賊與民變。規則層，不碰畫面。
// c.sec：治安 0–100（沒有值視為 70）；s.bandits：[{ id, city, troops, name, age, loot }]，每個據點至多一股。
import { city, gen, fac, citiesOf, gensIn, defendersIn, chance, clamp, log, randInt, troopCapOf, gainExp, recallTravelers, ADJ, pick } from './rules.js';

export const SEC = {
  base: 70, drift: 3, spawnBelow: 60, spawnPct: 0.45, spawnMin: 0.3,
  grow: 0.06, growFlat: 120, max: 6000, riseAge: 4, riseRatio: 2, riseOrder: 35, risePct: 20,
  garrison: 0.05, captureLoss: 25, draftLoss: 2, governGain: 3,
};
export const secOf = c => (c.sec == null ? SEC.base : c.sec);
export const banditAt = (s, cid) => (s.bandits || []).find(b => b.city === cid) || null;

const NAMES = [
  ['黑山賊', ['鄴', '上黨', '晉陽', '井陘關', '南皮']],
  ['白波賊', ['河東', '弘農', '孟津']],
  ['山越', ['會稽', '吳', '豫章', '秣陵', '柴桑', '廬江', '京口']],
  ['海賊', ['廣陵', '東萊港', '句章港']],
  ['馬賊', ['武威', '天水', '安定', '薊', '北平']],
  ['蠻兵', ['武陵', '零陵', '桂陽', '越巂', '建寧', '永昌']],
  ['錦帆賊', ['江州', '永安', '江陵', '江夏', '夏口', '巴丘', '江津', '濡須口']],
];
function nameFor(s, c) {
  const hit = NAMES.find(([, list]) => list.includes(c.name));
  if (hit) return hit[0];
  return s.year <= 205 ? '黃巾餘黨' : c.terrain === 'M' ? '山賊' : '流寇';
}

// 治安的目標值：駐軍、民心、有無武將鎮守
function target(s, c) {
  const ratio = Math.min(1, c.troops / Math.max(1, troopCapOf(c)));
  const guard = defendersIn(s, c.id, c.owner).some(g => g.str >= 70 || g.pol >= 75) ? 8 : gensIn(s, c.id, c.owner).length ? 3 : 0;
  return clamp(Math.round(32 + ratio * 38 + guard + c.order * 0.2 - (banditAt(s, c.id) ? 10 : 0)), 5, 100);
}

// 每月：治安消長、盜賊出沒與坐大、民變
export function securityTick(s) {
  s.bandits = s.bandits || [];
  s.banditSeq = s.banditSeq || 0;
  for (const c of s.cities) {
    if (!c.owner) { c.so = null; continue; }
    if (c.so !== undefined && c.so !== c.owner) c.sec = Math.max(15, secOf(c) - SEC.captureLoss);   // 易主：人心未附
    c.so = c.owner;
    const t = target(s, c), v = secOf(c);
    c.sec = clamp(v + clamp(t - v, -SEC.drift, SEC.drift), 0, 100);
    if (c.kind === 'pass' || banditAt(s, c.id)) continue;
    const f = fac(s, c.owner);
    const p = Math.max(0, SEC.spawnBelow - c.sec) * SEC.spawnPct + (f.hunger ? 3 : 0) + (c.order < 35 ? 2 : 0) + SEC.spawnMin * (c.sec < 75 ? 1 : 0);
    if (!chance(s, p)) continue;
    const b = { id: ++s.banditSeq, city: c.id, troops: 600 + randInt(s, 0, 900), name: nameFor(s, c), age: 0, loot: 0 };
    s.bandits.push(b);
    if (c.owner === s.player) log(s, `${c.name}一帶${b.name}聚眾作亂（約 ${b.troops} 人），可派武將討伐或招安。`, 'warn');
  }
  for (const b of [...s.bandits]) {
    const c = city(s, b.city);
    if (!c.owner) { s.bandits = s.bandits.filter(x => x !== b); continue; }
    const f = fac(s, c.owner);
    b.age++;
    // 治安恢復後，小股盜賊自行散去
    if (c.sec >= 80 && b.troops < 1500 && chance(s, 30)) {
      s.bandits = s.bandits.filter(x => x !== b);
      if (c.owner === s.player) log(s, `${c.name}治安好轉，${b.name}散去了。`);
      continue;
    }
    // 守軍平日也會清剿：駐軍夠多，小股盜賊成不了氣候
    b.troops = Math.min(SEC.max, Math.round(b.troops * (1 + SEC.grow) + SEC.growFlat * (c.sec < 40 ? 1.5 : 1) - c.troops * SEC.garrison));
    if (b.troops < 200) { s.bandits = s.bandits.filter(x => x !== b); if (c.owner === s.player) log(s, `${c.name}的守軍剿平了${b.name}。`); continue; }
    const steal = Math.min(f.gold, Math.round(b.troops * 0.012));
    f.gold -= steal; b.loot += steal;
    c.order = clamp(c.order - 2, 0, 100);
    if (c.kind === 'city') c.farm = Math.max(0, c.farm - 4);
    if (c.kind !== 'pass') c.market = Math.max(0, c.market - 4);
    // 民變：盜賊坐大、民心又低，據城自立（勢力的最後一座城不會丟）
    if (b.age >= SEC.riseAge && b.troops > c.troops * SEC.riseRatio && c.order < SEC.riseOrder && citiesOf(s, c.owner).length > 1 && fac(s, c.owner).ruler && chance(s, SEC.risePct)) uprising(s, c, b);
    else if (c.owner === s.player && b.age % 3 === 0) log(s, `${c.name}的${b.name}已有 ${b.troops} 人，劫掠鄉里，民心下降。`, 'warn');
  }
}

function uprising(s, c, b) {
  const old = c.owner;
  recallTravelers(s, c.id);
  const outs = ADJ[c.id].filter(id => city(s, id).owner === old);
  const other = citiesOf(s, old).filter(x => x.id !== c.id);
  for (const g of gensIn(s, c.id, old)) g.city = outs.length ? pick(s, outs) : other[0].id;
  c.owner = null; c.so = null;
  c.troops = Math.min(troopCapOf(c), Math.round(b.troops * 0.8 + c.troops * 0.3));
  c.order = clamp(c.order + 10, 0, 100); c.sec = 40; c.policy = null;
  s.bandits = s.bandits.filter(x => x !== b);
  log(s, `${c.name}爆發民變！${b.name}攻入城中，${fac(s, old).name}失去了${c.name}。`, old === s.player ? 'big' : '');
  return true;
}

// ---------- 指令 ----------
const ready = (s, fid, cid, gid) => {
  const c = city(s, cid), g = gen(s, gid);
  if (!c || c.owner !== fid || !g || g.faction !== fid || g.city !== cid || g.status !== 'active' || g.travel) return { ok: false, msg: '無法執行' };
  if (g.acted) return { ok: false, msg: `${g.name}本月已經行動過了` };
  return { ok: true, c, g };
};

// 巡察：提高治安；有盜賊時順手驅散一些
export const patrolGain = g => Math.round(6 + g.str / 12 + g.pol / 20);
export function patrol(s, fid, cid, gid) {
  const r = ready(s, fid, cid, gid);
  if (!r.ok) return r;
  const { c, g } = r, add = patrolGain(g), b = banditAt(s, cid);
  c.sec = clamp(secOf(c) + add, 0, 100);
  let extra = '';
  if (b) { const k = Math.min(b.troops, Math.round(Math.max(200, c.troops * 0.08) * (0.5 + g.str / 100))); b.troops -= k; extra = `，驅散${b.name} ${k} 人`; if (b.troops < 200) { s.bandits = s.bandits.filter(x => x !== b); extra += '，餘眾散去'; } }
  g.acted = true; gainExp(s, g, { str: 1, pol: 1 });
  return { ok: true, msg: `${g.name}在${c.name}巡察，治安 +${add}${extra}。` };
}

// 討伐的勝算（%）
export function suppressChance(s, cid, g) {
  const c = city(s, cid), b = banditAt(s, cid);
  if (!b) return 0;
  const force = Math.min(c.troops, b.troops * 2);
  const A = force * (0.6 + g.str / 100 + g.int / 400), B = b.troops * (c.terrain === 'M' ? 1.05 : 0.85);
  return clamp(Math.round(50 + (A / (A + B) - 0.5) * 160), 5, 95);
}
export function suppress(s, fid, cid, gid) {
  const r = ready(s, fid, cid, gid);
  if (!r.ok) return r;
  const { c, g } = r, b = banditAt(s, cid), f = fac(s, fid);
  if (!b) return { ok: false, msg: '這裡沒有盜賊' };
  if (c.troops < 300) return { ok: false, msg: '城中兵力太少，無法討伐' };
  const p = suppressChance(s, cid, g), force = Math.min(c.troops, b.troops * 2);
  g.acted = true;
  if (chance(s, p)) {
    const loss = Math.min(c.troops - 100, Math.round(b.troops * 0.3 * (1 - p / 130)));
    const join = Math.round(b.troops * 0.12), gold = b.loot + Math.round(b.troops * 0.03), food = Math.round(b.troops * 0.25);
    c.troops = Math.min(troopCapOf(c), c.troops - loss + join);
    f.gold += gold; f.food += food;
    c.sec = clamp(secOf(c) + 20, 0, 100); c.order = clamp(c.order + 5, 0, 100);
    s.bandits = s.bandits.filter(x => x !== b);
    gainExp(s, g, { str: 3, int: 1 });
    return { ok: true, win: true, msg: `${g.name}率軍討平${c.name}的${b.name}：折損 ${loss} 人，收編降眾 ${join}，奪回金 ${gold}、糧 ${food}；治安 +20、民心 +5。` };
  }
  const loss = Math.round(force * 0.15), kill = Math.round(b.troops * 0.2);
  c.troops = Math.max(0, c.troops - loss); b.troops -= kill;
  c.sec = clamp(secOf(c) - 5, 0, 100);
  gainExp(s, g, { str: 1 });
  return { ok: true, win: false, msg: `${g.name}討伐${c.name}的${b.name}失利（勝算 ${p}%）：折損 ${loss} 人，賊眾仍有 ${b.troops} 人。` };
}

// 招安：花錢收編，成功後賊眾編入守軍；城中若有隱居的人才，可能隨之出山
export const pacifyCost = b => 100 + Math.round(b.troops * 0.06);
export function pacifyChance(s, cid, g) {
  const c = city(s, cid), b = banditAt(s, cid);
  if (!b) return 0;
  return clamp(Math.round(25 + g.cha * 0.5 + (c.troops > b.troops ? 12 : 0) - (b.troops > 3000 ? 10 : 0) + (g.trait === '仁德' ? 10 : 0)), 5, 95);
}
export function pacify(s, fid, cid, gid) {
  const r = ready(s, fid, cid, gid);
  if (!r.ok) return r;
  const { c, g } = r, b = banditAt(s, cid), f = fac(s, fid);
  if (!b) return { ok: false, msg: '這裡沒有盜賊' };
  const cost = pacifyCost(b);
  if (f.gold < cost) return { ok: false, msg: `金不足（需 ${cost}）` };
  const p = pacifyChance(s, cid, g);
  g.acted = true;
  if (chance(s, p)) {
    f.gold -= cost;
    const join = Math.min(troopCapOf(c) - c.troops, Math.round(b.troops * 0.6));
    c.troops += Math.max(0, join);
    c.sec = clamp(secOf(c) + 10, 0, 100);
    s.bandits = s.bandits.filter(x => x !== b);
    gainExp(s, g, { cha: 3 });
    let extra = '';
    const hid = s.generals.find(x => x.city === cid && x.status === 'hidden' && !(x.lock > s.year) && x.str >= 60);
    if (hid && chance(s, 35)) { hid.status = 'active'; hid.faction = fid; hid.loyalty = 65 + randInt(s, 0, 10); hid.acted = true; extra = `賊中有位好漢${hid.name}，願意效力！`; }
    return { ok: true, win: true, joined: hid && extra ? hid.id : null, msg: `${g.name}招安了${c.name}的${b.name}（花費金 ${cost}）：${join} 人編入守軍，治安 +10。${extra}` };
  }
  f.gold -= Math.round(cost / 2);
  gainExp(s, g, { cha: 1 });
  return { ok: true, win: false, msg: `${g.name}招安${c.name}的${b.name}不成（成功率 ${p}%），白花了金 ${Math.round(cost / 2)}。` };
}

// 電腦：城中有盜賊時，兵力夠就討伐，否則有錢就招安；治安太差時巡察。回傳是否用掉這名武將
export function aiSecurity(s, fid, c, g) {
  const b = banditAt(s, c.id), f = fac(s, fid);
  if (b) {
    if (suppressChance(s, c.id, g) >= 55) return suppress(s, fid, c.id, g.id).ok;
    if (f.gold >= pacifyCost(b) + 200 && pacifyChance(s, c.id, g) >= 45) return pacify(s, fid, c.id, g.id).ok;
    return patrol(s, fid, c.id, g.id).ok;
  }
  if (secOf(c) < 40 && c.kind !== 'pass' && chance(s, 50)) return patrol(s, fid, c.id, g.id).ok;
  return false;
}
