// 制度改革：每個勢力累積「名望」，用來推行制度。三條路線（農政、軍制、吏治），每條制度都有長期的好處與代價。
// 規則層，不碰畫面。
import { fac, citiesOf, gensOf, clamp, log } from './rules.js';
import { secOf } from './security.js';

export const BRANCHES = ['農政', '軍制', '吏治'];
// eff：gold/food/upkeep/draft/exp/salary 為倍率；orders/recruit/forge 為加值
export const REFORMS = {
  tuntian:  { name: '屯田制', branch: '農政', cost: 20, eff: { food: 1.2, draft: 0.9 }, good: '秋收 +20%', bad: '徵兵 -10%（民力用於耕作）' },
  juntian:  { name: '均田制', branch: '農政', cost: 45, need: ['tuntian'], eff: { gold: 0.92 }, good: '各城民心每季 +2（至 85 為止）', bad: '稅收 -8%' },
  yantie:   { name: '鹽鐵官營', branch: '農政', cost: 70, need: ['juntian'], eff: { gold: 1.25 }, good: '稅收 +25%', bad: '與民爭利，各城治安每月 -1' },
  binghu:   { name: '兵戶制', branch: '軍制', cost: 20, eff: { draft: 1.25, food: 0.92 }, good: '徵兵 +25%', bad: '秋收 -8%（壯丁入伍）' },
  buqu:     { name: '部曲制', branch: '軍制', cost: 45, need: ['binghu'], eff: { upkeep: 0.8 }, good: '軍糧消耗 -20%', bad: '將領擁兵自重，每年武將忠誠 -2' },
  wuku:     { name: '武庫', branch: '軍制', cost: 70, need: ['buqu'], eff: { forge: 1, salary: 1.5 }, good: '出陣部隊攻擊 +5%', bad: '武將俸祿 +50%' },
  weicai:   { name: '唯才是舉', branch: '吏治', cost: 20, excl: 'jiupin', eff: { recruit: 10, exp: 1.2, salary: 1.3 }, good: '登用成功率 +10、武將成長 +20%', bad: '武將俸祿 +30%；不能與九品官人法並行' },
  jiupin:   { name: '九品官人法', branch: '吏治', cost: 20, excl: 'weicai', eff: { exp: 0.85 }, good: '武將忠誠每季 +1', bad: '武將成長 -15%；不能與唯才是舉並行' },
  shangshu: { name: '尚書台', branch: '吏治', cost: 60, any: ['weicai', 'jiupin'], eff: { orders: 1, gold: 0.92 }, good: '每月軍令 +1', bad: '稅收 -8%（官署開支）' },
};
const MUL = ['gold', 'food', 'upkeep', 'draft', 'exp', 'salary'];

export const has = (s, fid, k) => { const f = fac(s, fid); return !!(f && f.reforms && f.reforms[k] != null); };
export const fameOf = (s, fid) => Math.floor((fac(s, fid) || {}).fame || 0);

// 某勢力目前制度的總效果
export function rf(s, fid) {
  const out = { gold: 1, food: 1, upkeep: 1, draft: 1, exp: 1, salary: 1, orders: 0, recruit: 0, forge: 0 };
  const f = fid && fac(s, fid);
  if (!f || !f.reforms) return out;
  for (const k in f.reforms) {
    const e = REFORMS[k] && REFORMS[k].eff;
    if (!e) continue;
    for (const m in e) { if (MUL.includes(m)) out[m] *= e[m]; else out[m] += e[m]; }
  }
  return out;
}

export function fameGain(s, fid) {
  const f = fac(s, fid);
  const n = citiesOf(s, fid).filter(c => c.kind === 'city').length;
  return 1 + Math.floor(n / 4) + (f.rank || 0) + (s.emperor === fid ? 1 : 0);
}

// 能否推行；回傳 { ok, msg }
export function canAdopt(s, fid, k) {
  const R_ = REFORMS[k], f = fac(s, fid);
  if (!R_ || !f) return { ok: false, msg: '?' };
  if (has(s, fid, k)) return { ok: false, msg: '已推行' };
  if (R_.excl && has(s, fid, R_.excl)) return { ok: false, msg: `已推行${REFORMS[R_.excl].name}` };
  if (R_.need && !R_.need.every(n => has(s, fid, n))) return { ok: false, msg: `須先推行${R_.need.map(n => REFORMS[n].name).join('、')}` };
  if (R_.any && !R_.any.some(n => has(s, fid, n))) return { ok: false, msg: `須先推行${R_.any.map(n => REFORMS[n].name).join('或')}` };
  if (fameOf(s, fid) < R_.cost) return { ok: false, msg: `名望不足（需 ${R_.cost}）` };
  return { ok: true, msg: '' };
}

export function adopt(s, fid, k) {
  const r = canAdopt(s, fid, k);
  if (!r.ok) return r;
  const f = fac(s, fid), R_ = REFORMS[k];
  f.fame -= R_.cost;
  f.reforms = f.reforms || {};
  f.reforms[k] = s.turn;
  const msg = `推行「${R_.name}」：${R_.good}；${R_.bad}。`;
  if (fid === s.player) log(s, msg, 'good');
  return { ok: true, msg };
}

// 電腦：依個性挑路線，名望夠就推行
const AI_ORDER = {
  擴張: ['binghu', 'tuntian', 'weicai', 'buqu', 'shangshu', 'wuku', 'juntian', 'yantie'],
  穩健: ['tuntian', 'jiupin', 'juntian', 'shangshu', 'binghu', 'yantie', 'buqu', 'wuku'],
  投機: ['weicai', 'tuntian', 'binghu', 'shangshu', 'juntian', 'yantie', 'buqu', 'wuku'],
  守成: ['tuntian', 'jiupin', 'juntian', 'yantie', 'shangshu', 'binghu', 'buqu', 'wuku'],
};
export function aiReform(s, fid) {
  const f = fac(s, fid);
  for (const k of AI_ORDER[f.aiType] || AI_ORDER.穩健) {
    if (has(s, fid, k)) continue;
    if (canAdopt(s, fid, k).ok) return adopt(s, fid, k);
    if (!REFORMS[k].excl || !has(s, fid, REFORMS[k].excl)) return null;   // 存名望等下一項
  }
  return null;
}

// 每月：累積名望、制度的持續效果、電腦推行制度
export function reformTick(s) {
  for (const f of Object.values(s.factions)) {
    if (!f.alive) continue;
    f.fame = (f.fame || 0) + fameGain(s, f.id);
    const on = k => has(s, f.id, k);
    if (on('yantie')) for (const c of citiesOf(s, f.id)) c.sec = clamp(secOf(c) - 1, 0, 100);
    if (s.month % 3 === 0) {
      if (on('juntian')) for (const c of citiesOf(s, f.id)) if (c.order < 85) c.order = Math.min(85, c.order + 2);
      if (on('jiupin')) for (const g of gensOf(s, f.id)) if (g.id !== f.ruler) g.loyalty = clamp(g.loyalty + 1, 0, 100);
    }
    if (s.month === 0 && on('buqu')) for (const g of gensOf(s, f.id)) if (g.id !== f.ruler) g.loyalty = clamp(g.loyalty - 2, 0, 100);
    if (f.id !== s.player || s.hero) aiReform(s, f.id);
  }
}
