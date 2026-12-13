// 城內設施：每座據點依規模有數個建設格，設施可升到 2 級。
// 本檔的查詢函式（bl、slotsOf…）不依賴其他模組，戰鬥與經濟計算可直接引用。
export const BLD = {
  barracks: { name: '兵舍',   desc: '兵力上限 +20%、徵兵 +20%（每級）', kinds: ['city', 'pass', 'port'] },
  granary:  { name: '糧倉',   desc: '秋收 +15%（每級）',                kinds: ['city'] },
  mint:     { name: '鑄錢坊', desc: '稅收 +15%（每級）',                kinds: ['city', 'port'] },
  academy:  { name: '太學',   desc: '駐城武將每月謀略、政治功績 +1（每級）', kinds: ['city'] },
  forge:    { name: '鍛冶坊', desc: '從此城出陣、守此城的部隊攻擊 +5%（每級）', kinds: ['city', 'pass', 'port'] },
  tower:    { name: '箭樓',   desc: '守城部隊受到傷害 -6%（每級）',      kinds: ['city', 'pass', 'port'] },
  beacon:   { name: '烽燧',   desc: '敵方對此城施計成功率 -12%、異民族劫掠機率減半（每級）', kinds: ['city', 'pass', 'port'] },
};
export const BLD_MAX = 2;
export const BLD_COST = [0, 300, 600];          // 建到第 n 級的金
const SLOTS = { '大': 4, '中': 3, '小': 2, '關': 2, '港': 2 };

export const bl = (c, k) => (c && c.bld && c.bld[k]) || 0;
export const slotsOf = c => SLOTS[c.size] || 2;
export const usedSlots = c => Object.values(c.bld || {}).filter(v => v > 0).length;
export const bldList = c => Object.entries(c.bld || {}).filter(([, v]) => v > 0).map(([k, v]) => `${BLD[k].name}${v > 1 ? '二' : ''}`);

// 能否在此據點建造／升級；回傳 { ok, msg, cost }
export function canBuild(c, k, gold = Infinity) {
  const B = BLD[k];
  if (!B) return { ok: false, msg: '?' };
  if (!B.kinds.includes(c.kind)) return { ok: false, msg: `${c.name}不能建${B.name}` };
  const cur = bl(c, k);
  if (cur >= BLD_MAX) return { ok: false, msg: `${B.name}已達最高級` };
  if (!cur && usedSlots(c) >= slotsOf(c)) return { ok: false, msg: `建設格已滿（${slotsOf(c)} 格）` };
  const cost = BLD_COST[cur + 1];
  if (gold < cost) return { ok: false, msg: '金不足', cost };
  return { ok: true, msg: '', cost };
}

// 電腦或委任：依局勢挑一項設施
export function pickBuild(c, front) {
  const pref = front ? ['forge', 'tower', 'barracks', 'beacon', 'granary', 'mint', 'academy'] : ['mint', 'granary', 'barracks', 'academy', 'forge', 'beacon', 'tower'];
  return pref.find(k => canBuild(c, k).ok && (bl(c, k) || usedSlots(c) < slotsOf(c)));
}
