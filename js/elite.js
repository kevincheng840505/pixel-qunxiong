// 特殊兵種、陣形與異民族。規則層，不碰畫面。
// 特殊兵種沿用基本兵種（槍／騎／弓）的相剋與動作，只改數值；每支部隊最多帶一隊，上限 ELITE_MAX 人。
import { CITIES } from './data.js';
import { bl } from './facility.js';
import { city, fac, gen, citiesOf, chance, clamp, log, randInt, troopCapOf, gensIn } from './rules.js';

const cid = n => (CITIES.find(c => c.name === n) || {}).id;
export const ELITE_MAX = 6000;

export const ELITES = {
  qingzhou: { name: '青州兵', base: 'spear', atk: 1.12, def: 1.12, cities: ['北海', '平原'], desc: '黃巾降卒精編，攻守兼備' },
  xianzhen: { name: '陷陣營', base: 'spear', atk: 1.25, cities: ['下邳'], desc: '高順所練，所向必破' },
  danyang: { name: '丹陽兵', base: 'spear', def: 1.25, cities: ['秣陵', '吳'], desc: '丹陽山民勁卒，堅韌善守' },
  tengjia: { name: '藤甲兵', base: 'spear', def: 1.4, fireWeak: true, tribe: 'man', desc: '刀箭難入，但極怕火攻（火計傷害兩倍）' },
  shanyue: { name: '山越兵', base: 'spear', atk: 1.08, def: 1.08, woods: true, tribe: 'shanyue', cities: ['會稽'], desc: '山地叢林行動自如' },
  baima: { name: '白馬義從', base: 'cav', atk: 1.12, mv: 1, cities: ['北平', '薊'], desc: '公孫瓚的白馬騎射，來去如風' },
  hubao: { name: '虎豹騎', base: 'cav', atk: 1.25, def: 1.05, cities: ['許昌'], needRank: 1, desc: '天下精銳，百人將皆選自虎士（需公以上）' },
  xiliang: { name: '西涼鐵騎', base: 'cav', atk: 1.2, cities: ['武威', '天水'], tribe: 'qiang', desc: '涼州羌胡之騎，衝陣無前' },
  wuhuan: { name: '烏桓突騎', base: 'cav', atk: 1.15, mv: 1, tribe: 'wuhuan', desc: '天下名騎，長途奔襲' },
  xianbei: { name: '鮮卑騎', base: 'cav', atk: 1.1, def: 1.05, mv: 1, tribe: 'xianbei', desc: '塞北遊騎，耐苦善戰' },
  liannu: { name: '元戎弩兵', base: 'bow', atk: 1.25, cities: ['成都'], desc: '一弩十矢俱發' },
  wudang: { name: '無當飛軍', base: 'bow', atk: 1.12, mv: 1, woods: true, tribe: 'man', cities: ['建寧'], desc: '南中勁旅，山林行動如飛' },
};

// 勢力可用的特殊兵種：擁有其發源城，或與該異民族交好
export function elitesOf(s, fid) {
  const f = fac(s, fid);
  if (!f || !f.alive) return [];
  const mine = new Set(citiesOf(s, fid).map(c => c.name));
  return Object.entries(ELITES).filter(([, e]) => {
    if (e.needRank && (f.rank || 0) < e.needRank) return false;
    return (e.cities || []).some(n => mine.has(n)) || (e.tribe && tribeRel(s, e.tribe, fid) >= TRIBE_FRIEND);
  }).map(([k]) => k);
}
export const eliteOf = u => (u && u.elite && ELITES[u.elite]) || null;

// ---------- 陣形 ----------
// atk：攻擊倍率；take：受到傷害倍率；flank：每多一支友軍包夾的額外加成；ranged：遠距離攻擊倍率；mv：移動力
export const FORMS = {
  none: { name: '無', int: 0, desc: '不布陣' },
  fang: { name: '方圓', int: 0, atk: 0.9, take: 0.85, desc: '圓陣固守：攻擊 -10%，受創 -15%' },
  yulin: { name: '魚鱗', int: 50, atk: 1.1, take: 1.05, desc: '中央突破：攻擊 +10%，受創 +5%' },
  heyi: { name: '鶴翼', int: 60, flank: 0.1, take: 1.05, desc: '兩翼包抄：包夾加成加倍，受創 +5%' },
  fengshi: { name: '鋒矢', int: 55, mv: 1, atk: 1.05, take: 1.1, desc: '銳利突進：移動 +1、攻擊 +5%，受創 +10%' },
  yanxing: { name: '雁行', int: 65, ranged: 1.15, desc: '斜列展開：遠距離攻擊 +15%' },
};
// 主將（部隊中謀略最高者）可用的陣形
export function formsFor(units, s) {
  const best = Math.max(0, ...units.map(u => gen(s, u.genId).int));
  return Object.entries(FORMS).filter(([, f]) => best >= f.int).map(([k]) => k);
}
export function aiForm(s, units, defend) {
  const ok = formsFor(units, s);
  if (defend) return 'fang';
  const bows = units.filter(u => u.type === 'bow').length;
  if (bows >= 2 && ok.includes('yanxing')) return 'yanxing';
  if (units.some(u => u.type === 'cav') && ok.includes('fengshi') && units.length <= 2) return 'fengshi';
  if (units.length >= 3 && ok.includes('heyi')) return 'heyi';
  return ok.includes('yulin') ? 'yulin' : 'none';
}
// 電腦出陣：主力換成能用的特殊兵種
export function aiElite(s, fid, units) {
  const opts = elitesOf(s, fid);
  if (!opts.length || !units.length) return;
  const u = units[0], k = opts.find(e => ELITES[e].base === u.type);
  if (k && u.troops <= ELITE_MAX * 1.5) { u.elite = k; u.troops = Math.min(u.troops, ELITE_MAX); }
}

// ---------- 異民族 ----------
export const TRIBES = {
  wuhuan: { name: '烏桓', cities: ['薊', '北平'], power: 9000 },
  xianbei: { name: '鮮卑', cities: ['晉陽', '上黨'], power: 10000 },
  qiang: { name: '羌', cities: ['武威', '天水', '安定'], power: 9000 },
  shanyue: { name: '山越', cities: ['會稽', '豫章', '吳'], power: 7000 },
  man: { name: '南蠻', cities: ['建寧', '永昌', '越巂'], power: 9000 },
};
export const TRIBE_FRIEND = 60, TRIBE_RAID_BELOW = 20, TRIBE = { raidPct: 4, giftGold: 300, lendTroops: 4000, lendRel: 75, conquerTroops: 12000 };
const tstate = (s, tid) => { s.tribes = s.tribes || {}; return (s.tribes[tid] = s.tribes[tid] || { rel: {}, calm: 0, lent: {} }); };
export const tribeRel = (s, tid, fid) => tstate(s, tid).rel[fid] ?? -10;
const setRel = (s, tid, fid, v) => { tstate(s, tid).rel[fid] = clamp(Math.round(v), -100, 100); };
export const tribeCities = (s, tid) => TRIBES[tid].cities.map(cid).filter(Boolean).map(id => city(s, id));
// 與某勢力接壤的異民族
export const tribesNear = (s, fid) => Object.keys(TRIBES).filter(t => tribeCities(s, t).some(c => c.owner === fid));

// 每月：與關係差的勢力邊城可能遭到劫掠；每年關係略向 0 回歸
export function tribeTick(s) {
  for (const tid in TRIBES) {
    const T = TRIBES[tid], st = tstate(s, tid);
    if (s.month === 0) for (const f in st.rel) st.rel[f] += st.rel[f] > 0 ? -3 : st.rel[f] < 0 ? 2 : 0;
    if (s.turn < st.calm || !chance(s, TRIBE.raidPct)) continue;
    const targets = tribeCities(s, tid).filter(c => c.owner && tribeRel(s, tid, c.owner) < TRIBE_RAID_BELOW);
    if (!targets.length) continue;
    const c = targets[randInt(s, 0, targets.length - 1)], f = fac(s, c.owner);
    if (bl(c, 'beacon') && chance(s, 50)) continue;   // 烽燧示警，胡騎退去
    const str = T.power * (0.6 + randInt(s, 0, 60) / 100);
    const mine = c.owner === s.player;
    if (c.troops >= str * 1.5) {
      c.troops = Math.round(c.troops * 0.97);
      log(s, `${T.name}寇掠${c.name}，被守軍擊退。`, mine ? 'warn' : '');
    } else {
      const lost = Math.round(Math.min(c.troops * 0.15, str * 0.3));
      c.troops -= lost; c.order = clamp(c.order - 8, 0, 100); f.food = Math.max(0, f.food - 500);
      log(s, `${T.name}寇掠${c.name}！兵 -${lost}、民心 -8、糧 -500。`, mine ? 'warn' : '');
    }
  }
}

export function tribeGift(s, fid, tid) {
  const f = fac(s, fid);
  if (f.gold < TRIBE.giftGold) return { ok: false, msg: `金不足（需 ${TRIBE.giftGold}）` };
  f.gold -= TRIBE.giftGold;
  const d = 12 + Math.round(gen(s, f.ruler).cha / 10);
  setRel(s, tid, fid, tribeRel(s, tid, fid) + d);
  return { ok: true, msg: `遣使懷柔${TRIBES[tid].name}，關係 +${d}（${tribeRel(s, tid, fid)}）。` };
}
// 征討：以接壤城中兵力最多的據點出兵
export function conquerChance(s, fid, tid) {
  const c = tribeCities(s, tid).filter(x => x.owner === fid).sort((a, b) => b.troops - a.troops)[0];
  if (!c || c.troops < TRIBE.conquerTroops) return { p: 0, c };
  const best = Math.max(0, ...gensIn(s, c.id, fid).map(g => g.str));
  return { p: clamp(Math.round(40 + (c.troops - TRIBE.conquerTroops) / 400 + (best - 70) * 0.8), 10, 90), c };
}
export function tribeConquer(s, fid, tid) {
  const { p, c } = conquerChance(s, fid, tid);
  if (!p) return { ok: false, msg: `接壤城池需有 ${TRIBE.conquerTroops} 兵以上` };
  const T = TRIBES[tid];
  if (chance(s, p)) {
    c.troops = Math.round(c.troops * 0.92);
    setRel(s, tid, fid, Math.max(tribeRel(s, tid, fid), 45));
    tstate(s, tid).calm = s.turn + 36;
    return { ok: true, win: true, msg: `${c.name}出兵征討${T.name}，大破之！${T.name}三年內不敢寇邊，關係升至 ${tribeRel(s, tid, fid)}。` };
  }
  c.troops = Math.round(c.troops * 0.8);
  setRel(s, tid, fid, tribeRel(s, tid, fid) - 20);
  return { ok: true, win: false, msg: `征討${T.name}失利，${c.name}折損兩成兵力（成功率 ${p}%）。` };
}
// 借兵：關係夠好時，每年可向其借兵到接壤城
export function canLend(s, fid, tid) {
  const st = tstate(s, tid);
  return tribeRel(s, tid, fid) >= TRIBE.lendRel && s.turn - (st.lent[fid] ?? -99) >= 12 && tribeCities(s, tid).some(c => c.owner === fid);
}
export function tribeLend(s, fid, tid) {
  if (!canLend(s, fid, tid)) return { ok: false, msg: '目前無法借兵' };
  const c = tribeCities(s, tid).filter(x => x.owner === fid).sort((a, b) => a.troops - b.troops)[0];
  const add = Math.min(TRIBE.lendTroops, troopCapOf(c) - c.troops);
  c.troops += Math.max(0, add); tstate(s, tid).lent[fid] = s.turn;
  return { ok: true, msg: `${TRIBES[tid].name}派兵 ${Math.max(0, add)} 人助守${c.name}。` };
}
// 電腦：有錢時懷柔接壤的異民族
export function aiTribes(s, fid) {
  const f = fac(s, fid);
  if (f.gold < 1500 || !chance(s, 8)) return;
  const t = tribesNear(s, fid).sort((a, b) => tribeRel(s, a, fid) - tribeRel(s, b, fid))[0];
  if (t && tribeRel(s, t, fid) < 80) tribeGift(s, fid, t);
}
