// 朝廷與治理：城池委任、官職、天子詔令。規則層，不碰畫面。
import {
  city, gen, fac, citiesOf, gensIn, gensOf, chance, clamp, log, changeRel, capOf, troopCapOf, doCityAction,
  atPeace, dominant, bordering, power, facName, rankTitle, doBuild, buildCost,
} from './rules.js';
import { pickBuild } from './facility.js';

// ---------- 委任 ----------
// 每座己方城可設方針；月底時城中仍待命的武將依方針自動執行內政（不耗軍令，照常花金）。
export const POLICIES = {
  bal: { name: '均衡', desc: '補最弱的一項；民心低先施政，兵少則徵兵' },
  dev: { name: '重農商', desc: '開墾、商業優先，其次施政' },
  mil: { name: '徵兵', desc: '民心夠就徵兵，否則施政' },
  def: { name: '守備', desc: '修城優先，其次徵兵' },
};
export const DELEGATE_RESERVE = 300;   // 委任時保留的金

function pickAct(c, pol, g) {
  const cap = capOf(c), tc = troopCapOf(c);
  const can = { farm: c.kind === 'city' && c.farm < cap, market: c.kind !== 'pass' && c.market < cap, wall: c.wall < cap, draft: c.troops < tc && c.order >= 40, govern: c.order < 95 };
  const order = {
    bal: () => {
      if (c.order < 60) return ['govern'];
      if (c.troops < tc * 0.4) return ['draft', 'govern'];
      const dev = ['farm', 'market', 'wall'].filter(k => can[k]).sort((a, b) => c[a] - c[b]);
      return [...dev, 'govern', 'draft'];
    },
    dev: () => (c.order < 50 ? ['govern', 'farm', 'market'] : g.pol >= g.cha ? ['farm', 'market', 'govern'] : ['market', 'farm', 'govern']),
    mil: () => (c.order < 55 ? ['govern', 'draft'] : ['draft', 'govern', 'wall']),
    def: () => (c.order < 45 ? ['govern', 'wall', 'draft'] : ['wall', 'draft', 'govern']),
  }[pol]();
  return order.find(k => can[k]) || null;
}

// 回傳執行了幾項
export function delegateMonth(s, fid) {
  const f = fac(s, fid);
  let n = 0, built = false;
  for (const c of citiesOf(s, fid)) {
    if (!c.policy || !POLICIES[c.policy] || (s.corps || []).some(k => k.cities.includes(c.id))) continue;   // 軍團的城由軍團長處理
    // 金充裕時每月至多委任建設一項設施
    const bk = !built && pickBuild(c, c.policy === 'mil' || c.policy === 'def');
    const bg = bk && gensIn(s, c.id, fid).filter(x => !x.acted && !x.travel && !x.army).sort((a, b) => b.pol - a.pol)[0];
    if (bg && f.gold - buildCost(c, bk, bg) >= DELEGATE_RESERVE + 400) {
      const r = doBuild(s, fid, c.id, bg.id, bk);
      if (r.ok) { built = true; n++; if (fid === s.player) log(s, r.msg); }
    }
    for (const g of gensIn(s, c.id, fid).filter(x => !x.acted && !x.travel && !x.army)) {
      const act = pickAct(c, c.policy, g);
      if (!act) break;
      const cost = { farm: 50, market: 50, wall: 60, draft: 100 }[act] || 0;
      if (f.gold - cost < DELEGATE_RESERVE) break;
      if (doCityAction(s, fid, c.id, g.id, act).ok) n++;
    }
  }
  if (n && fid === s.player) log(s, `委任的城池完成了 ${n} 項內政。`);
  return n;
}

// ---------- 官職 ----------
// 名額隨爵位（州牧 0、公 1、王 2、皇帝 3）增加；奉天子者將軍多一席
export const OFFICES = {
  軍師: { stat: 'int', desc: '計略與戰場計策成功率 +10%', slots: () => 1 },
  將軍: { stat: 'str', desc: '出陣時攻擊 +8%', slots: (rk, emp) => 1 + rk + (emp ? 1 : 0) },
  從事: { stat: 'pol', desc: '本人執行開墾、商業、修城、施政的效果 +20%', slots: rk => 1 + rk },
  侍中: { stat: 'cha', desc: '全勢力登用、招降成功率 +10%', slots: rk => (rk >= 1 ? 1 : 0) },
};
export const officeSlots = (s, fid, k) => OFFICES[k].slots(fac(s, fid).rank || 0, s.emperor === fid);
export const holders = (s, fid, k) => gensOf(s, fid).filter(g => g.office === k);
export const hasOffice = (s, fid, k) => holders(s, fid, k).length > 0;

export function appoint(s, fid, gid, k) {
  const g = gen(s, gid), f = fac(s, fid);
  if (!g || g.faction !== fid || g.status !== 'active') return { ok: false, msg: '無法任命' };
  if (g.id === f.ruler) return { ok: false, msg: '君主不任官職' };
  if (!k) {
    if (!g.office) return { ok: false, msg: '沒有官職' };
    const old = g.office; g.office = null; g.loyalty = clamp(g.loyalty - 5, 0, 100);
    return { ok: true, msg: `解除${g.name}的${old}之職。` };
  }
  if (!OFFICES[k]) return { ok: false, msg: '?' };
  if (g.office === k) return { ok: false, msg: `${g.name}已是${k}` };
  if (holders(s, fid, k).length >= officeSlots(s, fid, k)) return { ok: false, msg: `${k}名額已滿（${officeSlots(s, fid, k)} 席）` };
  const first = !g.office;
  g.office = k; g.officeFac = fid;
  if (first) g.loyalty = clamp(g.loyalty + 10, 0, 100);
  return { ok: true, msg: `任命${g.name}為${k}${first ? '，忠誠 +10' : ''}。` };
}

// 易主、被俘、死亡或名額縮減時卸任
export function officeTick(s) {
  for (const g of s.generals) {
    if (!g.office) continue;
    if (g.status !== 'active' || !g.faction || g.faction !== g.officeFac || fac(s, g.faction).ruler === g.id) g.office = null;
  }
  for (const f of Object.values(s.factions)) {
    if (!f.alive) continue;
    for (const k in OFFICES) {
      const hs = holders(s, f.id, k), n = officeSlots(s, f.id, k);
      for (const g of hs.slice(n)) g.office = null;
    }
  }
}

// 電腦：空缺時以該項能力最高者補上
export function aiOffices(s, fid) {
  const f = fac(s, fid);
  for (const k in OFFICES) {
    let free = officeSlots(s, fid, k) - holders(s, fid, k).length;
    if (free <= 0) continue;
    const st = OFFICES[k].stat;
    const cand = gensOf(s, fid).filter(g => !g.office && g.id !== f.ruler).sort((a, b) => b[st] - a[st]);
    for (const g of cand) { if (free-- <= 0) break; appoint(s, fid, g.id, k); }
  }
}

// ---------- 天子詔令 ----------
// 奉天子者每 3 個月可下一道詔令（軍令 1）：請封爵位、勅令罷兵、討伐詔書
export const EDICT_GAP = 3;
export const EDICTS = {
  grant: { name: '請封爵位', gold: 1000, desc: '以天子名義晉爵：4 城可封公、8 城可封王（平時要 7、12 城）' },
  truce: { name: '勅令罷兵', gold: 300, desc: '命某勢力與我方停戰一年；稱帝者不奉詔' },
  outlaw: { name: '討伐詔書', gold: 300, desc: '宣布某勢力為朝敵一年：諸侯與其關係 -15，其城池民心 -5，各方更願意攻打它' },
};
const cityN = (s, fid) => citiesOf(s, fid).filter(c => c.kind === 'city').length;
export const edictReady = (s, fid) => s.emperor === fid && s.turn - (s.edictTurn ?? -99) >= EDICT_GAP;
export function grantable(s, fid) {
  const rk = fac(s, fid).rank || 0;
  return rk < 2 && cityN(s, fid) >= [4, 8][rk];
}
export function edictChance(s, fid, kind, target) {
  if (kind === 'grant') return grantable(s, fid) ? 100 : 0;
  const t = fac(s, target);
  if (!t || !t.alive || target === fid) return 0;
  if (kind === 'truce') {
    if ((t.rank || 0) >= 3 || atPeace(s, fid, target)) return 0;
    return clamp(Math.round(55 + (t.relations[fid] || 0) / 2 + (power(s, fid) > power(s, target) ? 10 : -10)), 5, 90);
  }
  if (kind === 'outlaw') return fac(s, fid).alliance[target] ? 0 : s.outlaw && s.outlaw.target === target && s.outlaw.until > s.turn ? 0 : 100;
  return 0;
}
export function doEdict(s, fid, kind, target) {
  const f = fac(s, fid), E = EDICTS[kind];
  if (s.emperor !== fid) return { ok: false, msg: '沒有奉迎天子' };
  if (!edictReady(s, fid)) return { ok: false, msg: `詔令每 ${EDICT_GAP} 個月只能下一道` };
  if (f.gold < E.gold) return { ok: false, msg: `金不足（需 ${E.gold}）` };
  const p = edictChance(s, fid, kind, target);
  if (!p) return { ok: false, msg: '無法下此詔令' };
  f.gold -= E.gold; s.edictTurn = s.turn;
  const big = fid === s.player || target === s.player ? 'big' : '';
  if (kind === 'grant') {
    f.rank = (f.rank || 0) + 1; facName(s, fid);
    const msg = `天子下詔，冊封${f.name}為${rankTitle(s, fid)}。`;
    log(s, msg, big); return { ok: true, win: true, msg };
  }
  const t = fac(s, target);
  if (kind === 'truce') {
    if (!chance(s, p)) { changeRel(s, fid, target, -10); const msg = `${t.name}抗旨不遵，拒絕罷兵（成功率 ${p}%）。`; log(s, msg, big); return { ok: true, win: false, msg }; }
    f.truce[target] = s.turn + 12; t.truce[fid] = s.turn + 12;
    const msg = `天子勅令罷兵，${t.name}奉詔與${f.name}停戰一年。`;
    log(s, msg, big); return { ok: true, win: true, msg };
  }
  s.outlaw = { target, until: s.turn + 12, by: fid };
  for (const o of Object.values(s.factions)) if (o.alive && o.id !== target) changeRel(s, o.id, target, -15);
  for (const c of citiesOf(s, target)) c.order = clamp(c.order - 5, 0, 100);
  const msg = `天子頒下討伐詔書，宣布${t.name}為朝敵！`;
  log(s, msg, 'big'); return { ok: true, win: true, msg };
}
export const outlawed = (s, fid) => !!(s.outlaw && s.outlaw.target === fid && s.outlaw.until > s.turn);

// 電腦奉天子者：能晉爵就請封；否則對最強的接壤敵國下討伐詔書
export function aiEdicts(s, fid) {
  if (!edictReady(s, fid) || !chance(s, 25)) return null;
  const f = fac(s, fid);
  if (grantable(s, fid) && f.gold >= 1500) return doEdict(s, fid, 'grant');
  if (f.gold < 800) return null;
  const dom = dominant(s);
  const foes = Object.values(s.factions).filter(o => o.alive && o.id !== fid && !atPeace(s, fid, o.id) && bordering(s, fid, o.id))
    .sort((a, b) => (b.id === dom) - (a.id === dom) || power(s, b.id) - power(s, a.id));
  if (foes[0] && edictChance(s, fid, 'outlaw', foes[0].id)) return doEdict(s, fid, 'outlaw', foes[0].id);
  return null;
}

// 給面板：勢力目前的官職一覽
export function officeSummary(s, fid) {
  return Object.keys(OFFICES).map(k => ({ k, n: officeSlots(s, fid, k), hs: holders(s, fid, k) }));
}
export { cityN };
