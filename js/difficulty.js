// 難度：開局選擇，影響電腦勢力的收入、對玩家的攻擊性與玩家軍令；終局評分依難度加權。
export const DIFF = {
  easy:    { name: '入門', ai: 0.8,  thresh: 1.25, grace: 18, orders: 1,  score: 0.6, desc: '電腦收入 ×0.8，開局一年半內不主動攻打你，你每月軍令 +1' },
  normal:  { name: '普通', ai: 1.0,  thresh: 1.0,  grace: 6,  orders: 0,  score: 1.0, desc: '標準規則' },
  hard:    { name: '困難', ai: 1.2,  thresh: 0.9,  grace: 4,  orders: 0,  score: 1.3, desc: '電腦收入 ×1.2，更敢攻打你' },
  extreme: { name: '修羅', ai: 1.45, thresh: 0.8,  grace: 2,  orders: -1, score: 1.6, desc: '電腦收入 ×1.45，積極攻打你，你每月軍令 −1' },
};
export const DIFF_KEYS = Object.keys(DIFF);
export const diffKey = s => (s && s.opt && DIFF[s.opt.diff]) ? s.opt.diff : 'normal';
export const diffOf = s => DIFF[diffKey(s)];
