// 謀略與人心：武將關係、忠誠變動與叛離、地圖計略、勸告降伏。
// 規則層，不碰畫面。
import { GENERALS } from './data.js';
import { bl } from './facility.js';
import { histKeep } from './history.js';
import { addScout, addSpy, spyAt, sightOf, FOG } from './fog.js';
import {
  ADJ, city, gen, fac, citiesOf, gensIn, gensOf, atPeace, chance, pick, clamp, log, changeRel, randInt,
  power, bordering, gainExp, facName,
} from './rules.js';

// ---------- 武將關係 ----------
// 結義、夫婦、知己（同心）、親族（KIN）、宿敵。知己也會因並肩作戰多次而自然結成。
export const BOND_NAME = { 結義: '結義', 夫婦: '夫婦', 知己: '知己', 親族: '親族', 宿敵: '宿敵' };
const GOOD = new Set(['結義', '夫婦', '知己', '親族']);
const BOND_DEF = [
  ['結義', ['劉備', '關羽', '張飛']],
  ['結義', ['孫策', '周瑜']],
  ['夫婦', ['劉備', '孫尚香']], ['夫婦', ['呂布', '貂蟬']], ['夫婦', ['孟獲', '祝融']],
  ['知己', ['曹操', '郭嘉']], ['知己', ['曹操', '典韋']], ['知己', ['曹操', '許褚']], ['知己', ['劉備', '諸葛亮']], ['知己', ['劉備', '趙雲']],
  ['知己', ['孫權', '魯肅']], ['知己', ['孫權', '周泰']], ['知己', ['關羽', '周倉']], ['知己', ['諸葛亮', '龐統']], ['知己', ['諸葛亮', '姜維']],
  ['知己', ['呂布', '高順']], ['知己', ['呂布', '陳宮']], ['知己', ['孫堅', '程普']], ['知己', ['孫堅', '黃蓋']], ['知己', ['袁紹', '顏良']], ['知己', ['袁紹', '文醜']],
  ['知己', ['羊祜', '陸抗']], ['知己', ['徐庶', '諸葛亮']], ['知己', ['司馬懿', '鄧艾']],
  ['宿敵', ['關羽', '呂蒙']], ['宿敵', ['馬超', '曹操']], ['宿敵', ['孫堅', '黃祖']], ['宿敵', ['甘寧', '凌統']], ['宿敵', ['諸葛亮', '司馬懿']],
  ['宿敵', ['姜維', '鄧艾']], ['宿敵', ['張飛', '張郃']], ['宿敵', ['曹操', '呂布']], ['宿敵', ['袁紹', '公孫瓚']], ['宿敵', ['孫策', '太史慈']],
  ['宿敵', ['許褚', '馬超']], ['宿敵', ['關羽', '龐德']], ['宿敵', ['陸遜', '劉備']],
];
const ID = new Map(GENERALS.map(g => [g.name, g.id]));
const pairKey = (a, b) => (a < b ? `${a}-${b}` : `${b}-${a}`);
const STATIC = new Map();
for (const [k, names] of BOND_DEF) {
  const ids = names.map(n => ID.get(n)).filter(Boolean);
  for (let i = 0; i < ids.length; i++) for (let j = i + 1; j < ids.length; j++) STATIC.set(pairKey(ids[i], ids[j]), k);
}
for (const g of GENERALS) if (g.kin && ID.has(g.kin) && !STATIC.has(pairKey(g.id, ID.get(g.kin)))) STATIC.set(pairKey(g.id, ID.get(g.kin)), '親族');
// 某武將的固定關係（圖鑑用）：{ 對方姓名: 關係 }
export function staticBonds(name) {
  const id = ID.get(name), out = {};
  if (!id) return out;
  for (const [k, v] of STATIC) { const [a, b] = k.split('-').map(Number); if (a === id || b === id) out[GENERALS[(a === id ? b : a) - 1].name] = v; }
  return out;
}
export const KNOWN_AT = 6;   // 並肩打勝仗幾次結為知己

export function bondOf(s, a, b) {
  if (!a || !b || a === b) return null;
  const k = pairKey(a, b);
  if (STATIC.has(k)) return STATIC.get(k);
  const d = s.bonds && s.bonds[k];
  return d && d >= KNOWN_AT ? '知己' : null;
}
export const goodBond = k => GOOD.has(k);
// 某武將的所有關係（給介面）
export function bondsOf(s, g) {
  const out = [];
  for (const o of s.generals) {
    if (o.id === g.id || o.status === 'unborn') continue;
    const k = bondOf(s, g.id, o.id);
    if (k) out.push({ g: o, k });
  }
  return out;
}
const withRuler = (s, g) => g.faction && goodBond(bondOf(s, g.id, fac(s, g.faction).ruler));
// 同勢力中有交好的人在（招降、登用用）
const friendIn = (s, fid, g) => gensOf(s, fid).some(o => goodBond(bondOf(s, g.id, o.id)));

// 招降與登用的關係修正（百分點）
export function bondRecruitMod(s, fid, g) {
  let p = 0;
  if (friendIn(s, fid, g)) p += 25;
  if (g.faction && g.faction !== fid && fac(s, g.faction).alive && friendIn(s, g.faction, g)) p -= 15;
  if (gensOf(s, fid).some(o => bondOf(s, g.id, o.id) === '宿敵')) p -= 15;
  return p;
}

// 戰後：勝方同隊武將累積情誼；勝敗影響忠誠
export function bondBattle(s, res) {
  s.bonds = s.bonds || {};
  for (const side of ['A', 'D']) {
    const ids = (res.units || []).filter(u => u.side === side && u.genId).map(u => u.genId);
    const won = res.winner === side;
    for (const id of ids) { const g = gen(s, id); if (g && g.status === 'active') g.loyalty = clamp(g.loyalty + (won ? 1 : res.winner ? -1 : 0), 0, 100); }
    if (!won) continue;
    for (let i = 0; i < ids.length; i++) for (let j = i + 1; j < ids.length; j++) {
      const k = pairKey(ids[i], ids[j]);
      if (STATIC.has(k)) continue;
      s.bonds[k] = (s.bonds[k] || 0) + 1;
      if (s.bonds[k] === KNOWN_AT) {
        const a = gen(s, ids[i]), b = gen(s, ids[j]);
        if (a.faction === s.player) log(s, `${a.name}與${b.name}並肩作戰，結為知己。`, 'good');
      }
    }
  }
}

// 戰場：同隊有交好的人士氣高昂；遇上宿敵分外眼紅
export function annotateBonds(s, b) {
  for (const u of b.units) {
    u.bondUp = !!u.genId && b.units.some(o => o !== u && o.side === u.side && o.genId && goodBond(bondOf(s, u.genId, o.genId)));
    u.foes = u.genId ? b.units.filter(o => o.side !== u.side && o.genId && bondOf(s, u.genId, o.genId) === '宿敵').map(o => o.genId) : [];
  }
}
export const BOND_ATK = 1.1, FOE_ATK = 1.15;

// ---------- 忠誠 ----------
// 每季：久未賞賜、君主德望、勢力缺糧、野心都會讓忠誠下滑；與君主交好者不會變心。
// 單純被冷落最多降到 FLOOR，野心家與貴利者可以更低。
export const LOYAL = { neglect: 12, floor: 50, greedFloor: 35, ambFloor: 25, rebelBelow: 30, rebelPct: 4, leaveBelow: 40, leavePct: 5 };
export function loyaltyTick(s) {
  const quarter = s.month % 3 === 0;
  for (const g of s.generals) {
    if (g.status !== 'active' || !g.faction || g.army) continue;
    const f = fac(s, g.faction);
    if (!f.alive || f.ruler === g.id) continue;
    // 冷落計時：剛加入（或改投）的武將從此刻起算，享有一年寬限
    if (g.rewarded == null || g.rwFac !== g.faction) { g.rewarded = s.turn; g.rwFac = g.faction; }
    if (quarter) {
      const ruler = gen(s, f.ruler);
      let d = 0;
      if (withRuler(s, g)) d = 1;
      else {
        if (s.turn - g.rewarded > LOYAL.neglect) d -= g.pers === '貴利' ? 2 : 1;
        if (g.pers === '貴名') d += ruler.cha >= 80 ? 1 : ruler.cha < 60 ? -1 : 0;
        if (g.pers === '野心' && Math.max(g.str, g.int, g.pol) >= 85) d -= 1;
        if (f.hunger > 0) d -= 1;
        if (g.office) d += 1;
        if (g.pers === '忠義') d = Math.max(d, 0) + 1;
      }
      const floor = g.pers === '野心' ? LOYAL.ambFloor : g.pers === '貴利' ? LOYAL.greedFloor : LOYAL.floor;
      if (d < 0) g.loyalty = Math.max(Math.min(g.loyalty, floor), g.loyalty + d);
      else g.loyalty = Math.min(100, g.loyalty + d);
    }
    if (g.pers === '忠義' || withRuler(s, g)) continue;
    if (g.pers === '野心' && !g.travel && g.loyalty < LOYAL.rebelBelow && chance(s, LOYAL.rebelPct) && rebel(s, g)) continue;
    if (g.loyalty < LOYAL.leaveBelow && chance(s, LOYAL.leavePct)) {
      g.faction = null; g.status = 'free';
      if (f.id === s.player) log(s, `${g.name}對你心生不滿，離開了。`, 'warn');
    }
  }
}

// 野心家據城投敵：所在城（不是君主所在、且他是城中最強者）改投相鄰最強的敵對勢力
function rebel(s, g) {
  const f = fac(s, g.faction), c = city(s, g.city);
  if (!c || c.owner !== f.id || gen(s, f.ruler).city === c.id || citiesOf(s, f.id).length < 2) return false;
  if (g.travel) return false;
  const here = gensIn(s, c.id, f.id).filter(o => !o.travel);
  if (here.some(o => o !== g && o.str + o.int > g.str + g.int)) return false;
  const to = [...new Set(ADJ[c.id].map(id => city(s, id).owner))].filter(o => o && o !== f.id && fac(s, o).alive && !atPeace(s, o, f.id))
    .sort((a, b) => power(s, b) - power(s, a))[0];
  if (!to) return false;
  const others = citiesOf(s, f.id).filter(x => x.id !== c.id);
  for (const o of here) if (o !== g) o.city = (others.find(x => ADJ[c.id].includes(x.id)) || others[0]).id;
  c.owner = to; g.faction = to; g.loyalty = 70 + randInt(s, 0, 10);
  changeRel(s, f.id, to, -20);
  log(s, `${g.name}據${c.name}叛離${f.name}，投奔${fac(s, to).name}！`, f.id === s.player || to === s.player ? 'big' : '');
  return true;
}

// ---------- 地圖計略 ----------
export const SCHEMES = {
  rumor: { name: '流言', gold: 100, desc: '散佈謠言，降低敵城民心、使守軍逃散' },
  sow: { name: '離間', gold: 100, desc: '挑撥敵將與君主，降低其忠誠' },
  poach: { name: '挖角', gold: 300, desc: '以重金延攬敵將，成功則帶著人投效' },
  fake: { name: '偽報', gold: 150, desc: '假傳軍令，使敵軍部隊停滯一個月' },
  scout: { name: '斥候', gold: 40, desc: '派斥候探路，3 個月內看得到目標一帶的城池與部隊（戰爭迷霧）', range: 3 },
  spy: { name: '細作', gold: 120, desc: '安插細作潛伏敵城，12 個月內持續回報該城與鄰近據點的動靜；可能被查獲' },
};
const RANGE = 2;   // 據點距離（站）
function hops(from, range = RANGE) {
  const seen = new Map([[from, 0]]), q = [from];
  while (q.length) { const x = q.shift(), d = seen.get(x); if (d >= range) continue; for (const y of ADJ[x]) if (!seen.has(y)) { seen.set(y, d + 1); q.push(y); } }
  return seen;
}
const hostileTo = (s, fid, o) => o && o !== fid && fac(s, o).alive && !fac(s, fid).alliance[o];
const bestInt = (s, cid, fid) => Math.max(30, ...gensIn(s, cid, fid).map(g => g.int));
const armyPos = a => (a.edge ? [a.edge.from, a.edge.to] : [a.at]);

// 可施計的目標：{ kind, id, label, fid }
export function schemeTargets(s, fid, cid, kind) {
  const near = hops(cid, SCHEMES[kind].range || RANGE);
  // 斥候：範圍內目前看不到的據點；細作：別人的城（還沒有我方細作）
  if (kind === 'scout') { const see = sightOf(s, fid); return [...near.keys()].filter(id => !see.has(id)).map(id => ({ kind, id, fid: city(s, id).owner || null })); }
  if (kind === 'spy') return [...near.keys()].map(id => city(s, id)).filter(c => c.owner && c.owner !== fid && !fac(s, fid).alliance[c.owner] && !spyAt(s, fid, c.id)).map(c => ({ kind, id: c.id, fid: c.owner }));
  if (kind === 'fake') return (s.armies || []).filter(a => hostileTo(s, fid, a.faction) && armyPos(a).some(x => near.has(x)) && !(a.hold > 0)).map(a => ({ kind, id: a.id, fid: a.faction }));
  const cs = [...near.keys()].map(id => city(s, id)).filter(c => hostileTo(s, fid, c.owner));
  if (kind === 'rumor') return cs.map(c => ({ kind, id: c.id, fid: c.owner }));
  return cs.flatMap(c => gensIn(s, c.id, c.owner).filter(g => fac(s, c.owner).ruler !== g.id && !g.travel).map(g => ({ kind, id: g.id, fid: c.owner })));
}

export function schemeChance(s, fid, g, t) {
  const base = { rumor: 55, sow: 50, poach: 22, fake: 45, scout: 85, spy: 55 }[t.kind];
  let p = base;
  if (t.kind === 'scout') {
    p += (g.int - 60) * 0.3;
  } else if (t.kind === 'spy') {
    p += (g.int - bestInt(s, t.id, t.fid)) * 1.0;
  } else if (t.kind === 'fake') {
    const a = s.armies.find(x => x.id === t.id);
    p += (g.int - Math.max(...a.units.map(u => gen(s, u.genId).int))) * 1.2;
  } else if (t.kind === 'rumor') {
    p += (g.int - bestInt(s, t.id, t.fid)) * 1.2;
  } else {
    const v = gen(s, t.id);
    p += (g.int - bestInt(s, v.city, t.fid)) * (t.kind === 'poach' ? 0.4 : 0.8);
    if (t.kind === 'poach') {
      p += (60 - v.loyalty) * 1.0 + (gen(s, fac(s, fid).ruler).cha - 60) * 0.3;
      if (v.pers === '貴利') p += 15;
      p += bondRecruitMod(s, fid, v);
    }
    if (v.pers === '忠義') p -= 30;
    if (v.pers === '野心') p += 10;
    if (withRuler(s, v)) p *= 0.3;
  }
  if (g.trait === '鬼謀') p += 15;
  if (g.office === '軍師') p += 10;
  const tc = t.kind === 'rumor' || t.kind === 'spy' ? city(s, t.id) : t.kind === 'fake' || t.kind === 'scout' ? null : city(s, gen(s, t.id).city);
  p -= 12 * bl(tc, 'beacon');
  return clamp(Math.round(p), 3, 90);
}

export function doScheme(s, fid, gid, t) {
  const f = fac(s, fid), g = gen(s, gid), S_ = SCHEMES[t.kind];
  if (!S_ || g.faction !== fid || g.status !== 'active' || g.acted || g.travel || g.army) return { ok: false, msg: '無法執行' };
  if (f.gold < S_.gold) return { ok: false, msg: `金不足（需 ${S_.gold}）` };
  if (!schemeTargets(s, fid, g.city, t.kind).some(x => x.id === t.id)) return { ok: false, msg: '目標不在範圍內' };
  const p = schemeChance(s, fid, g, t);
  f.gold -= S_.gold; g.acted = true;
  const vic = t.fid === s.player;
  if (!chance(s, p)) {
    if (t.kind === 'scout') { gainExp(s, g, { int: 1 }); return { ok: true, win: false, msg: `${g.name}派出的斥候沒有回來（成功率 ${p}%）。` }; }
    changeRel(s, fid, t.fid, -5);
    gainExp(s, g, { int: 1 });
    const msg = `${g.name}的${S_.name}之計被識破了（成功率 ${p}%）。`;
    if (vic) log(s, `識破了${facName(s, fid)}的${S_.name}之計。`);
    return { ok: true, win: false, msg };
  }
  gainExp(s, g, { int: 3 });
  let msg = '';
  if (t.kind === 'scout') {
    addScout(s, fid, t.id);
    msg = `${g.name}的斥候摸清了${city(s, t.id).name}一帶，${FOG.scoutMonths} 個月內看得到那裡的動靜。`;
  } else if (t.kind === 'spy') {
    addSpy(s, fid, t.id);
    msg = `${g.name}在${city(s, t.id).name}安插了細作，${FOG.spyMonths} 個月內持續回報。`;
  } else if (t.kind === 'rumor') {
    const c = city(s, t.id), d = 8 + Math.round(g.int / 8), lost = Math.round(c.troops * 0.04);
    c.order = clamp(c.order - d, 0, 100); c.troops -= lost;
    msg = `${g.name}在${c.name}散佈流言，民心 -${d}，守軍逃散 ${lost}。`;
    if (vic) log(s, `${facName(s, fid)}在${c.name}散佈流言，民心 -${d}。`, 'warn');
  } else if (t.kind === 'sow') {
    const v = gen(s, t.id), d = 10 + Math.round(g.int / 10);
    v.loyalty = clamp(v.loyalty - d, 0, 100);
    msg = `${g.name}離間${v.name}，其忠誠 -${d}（${v.loyalty}）。`;
    if (vic) log(s, `${facName(s, fid)}離間我方${v.name}，忠誠 -${d}。`, 'warn');
  } else if (t.kind === 'poach') {
    const v = gen(s, t.id), from = city(s, v.city).name;
    v.faction = fid; v.city = g.city; v.loyalty = 60 + randInt(s, 0, 15); v.acted = true; v.rewarded = s.turn;
    changeRel(s, fid, t.fid, -10);
    msg = `${v.name}被${g.name}說動，離開${from}前來投效！`;
    if (vic) log(s, `${v.name}被${facName(s, fid)}挖角，離開了${from}。`, 'warn');
  } else if (t.kind === 'fake') {
    const a = s.armies.find(x => x.id === t.id);
    a.hold = 1;
    msg = `${g.name}假傳軍令，${facName(s, a.faction)}的部隊下個月將按兵不動。`;
    if (vic) log(s, `${facName(s, fid)}假傳軍令，我方一支部隊下月停滯。`, 'warn');
  }
  return { ok: true, win: true, msg };
}

// 電腦勢力施計：每月最多一次，挑低忠誠敵將挖角或離間，否則對前線敵城散佈流言
export function aiIntrigue(s, fid) {
  const f = fac(s, fid);
  if (f.gold < 450 || !chance(s, 22)) return null;
  let best = null;
  for (const c of citiesOf(s, fid)) {
    const g = gensIn(s, c.id, fid).filter(x => !x.acted && !x.travel && x.int >= 65).sort((a, b) => b.int - a.int)[0];
    if (!g) continue;
    for (const kind of ['poach', 'sow', 'rumor']) {
      for (const t of schemeTargets(s, fid, c.id, kind)) {
        if (atPeace(s, fid, t.fid)) continue;
        const p = schemeChance(s, fid, g, t);
        let v = p;
        if (kind === 'poach') { const x = gen(s, t.id); if (x.loyalty > 55) continue; v += 30 + (x.str + x.int) / 10; }
        if (kind === 'sow') { const x = gen(s, t.id); if (x.loyalty < 50 || x.loyalty > 85) continue; v += 5; }
        if (kind === 'rumor') { if (city(s, t.id).order < 40) continue; v -= 10; }
        if (p >= 35 && (!best || v > best.v)) best = { g, t, v };
      }
    }
  }
  if (!best) return null;
  return doScheme(s, fid, best.g.id, best.t);
}

// ---------- 勸告降伏 ----------
// 對方城池少、實力懸殊、關係不差時，可勸其舉國歸附（城池、武將、部隊一併併入）
export function submitChance(s, fid, target) {
  const me = citiesOf(s, fid).length, them = citiesOf(s, target).length;
  if (!them || target === s.player || them > 4 || me < them * 2.5 || !bordering(s, fid, target)) return 0;
  if (s.coalition && s.coalition.target === fid) return 0;
  const rel = fac(s, fid).relations[target] || 0, ratio = power(s, fid) / Math.max(1, power(s, target));
  if (ratio < 2.5) return 0;
  const r = gen(s, fac(s, target).ruler), mine = gen(s, fac(s, fid).ruler);
  let p = 8 + (Math.min(ratio, 8) - 2.5) * 6 + rel * 0.3 + (mine.cha - 60) * 0.4 - (them - 1) * 4;
  if (r.pers === '野心') p -= 15;
  if (r.pers === '貴名') p += (mine.cha - 70) * 0.4;
  if (goodBond(bondOf(s, r.id, mine.id))) p += 30;
  if (bondOf(s, r.id, mine.id) === '宿敵') p -= 30;
  return clamp(Math.round(p), 0, 75);
}

export function annex(s, fid, target) {
  const f = fac(s, fid), t = fac(s, target);
  for (const c of citiesOf(s, target)) c.owner = fid;
  for (const g of s.generals) if (g.faction === target && g.status === 'active') { g.faction = fid; g.loyalty = 55 + randInt(s, 0, 15); g.rewarded = s.turn; }
  for (const a of s.armies || []) if (a.faction === target) a.faction = fid;
  f.gold += Math.max(0, t.gold); f.food += Math.max(0, t.food); t.gold = 0; t.food = 0;
  if (s.emperor === target) s.emperor = fid;
  const name = t.name;
  t.alive = false;
  log(s, `${name}舉國歸附${facName(s, fid)}。`, fid === s.player || target === s.player ? 'big' : '');
}

export function proposeSubmit(s, fid, target) {
  const p = submitChance(s, fid, target);
  if (!p) return { ok: false, msg: '對方不可能歸附（需接壤、城池不超過 4 座、實力懸殊）' };
  if (chance(s, p)) { const n = fac(s, target).name; annex(s, fid, target); return { ok: true, win: true, msg: `${n}接受勸降，舉國歸附！` }; }
  changeRel(s, fid, target, -10);
  return { ok: true, win: false, msg: `${fac(s, target).name}拒絕歸附（成功率 ${p}%）。` };
}

// 電腦大國偶爾勸小國歸附（不對玩家）
export function aiSubmit(s, fid) {
  if (!chance(s, 15)) return null;
  const opts = Object.values(s.factions).filter(o => o.alive && o.id !== fid && o.id !== s.player && !histKeep(s, o.id)).map(o => ({ o, p: submitChance(s, fid, o.id) })).filter(x => x.p >= 10);
  if (!opts.length) return null;
  const { o } = opts.sort((a, b) => b.p - a.p)[0];
  return proposeSubmit(s, fid, o.id);
}

// AI 賞賜：忠誠偏低的武將優先
export function aiRewards(s, fid) {
  const f = fac(s, fid);
  let n = 0;
  for (const g of gensOf(s, fid).filter(x => x.id !== f.ruler && x.loyalty < 65).sort((a, b) => a.loyalty - b.loyalty)) {
    if (f.gold < 600 || n >= 2) break;
    f.gold -= 100; g.loyalty = clamp(g.loyalty + (g.pers === '貴利' ? 20 : 10), 0, 100); g.rewarded = s.turn; n++;
  }
}
