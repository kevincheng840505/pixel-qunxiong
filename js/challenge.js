// 每週挑戰：依日期決定本週題目（所有玩家同一題、同一開局種子），完成可得稱號。不碰畫面。
// 進行中的挑戰綁在該局存檔（s.chal，存檔 v8 起）；完成紀錄與稱號跨局保存在 localStorage（pq_challenge_v1）。
import * as R from './rules.js';
import { zhouCities } from './region.js';

export const CHAL_KEY = 'pq_challenge_v1';
const DAY = 864e5;
const TZ = 8 * 3600e3;   // 以台灣時間（UTC+8）週一 0 時換題，各地玩家同一週看到同一題

// goal（列出的條件都要成立）：zhou 拿下某州全部的城；cities 拿下列出的據點；elim 某勢力滅亡；count 擁有幾個據點
// elim 一律搭配 cities（要親手攻下對方要地），避免別家代勞就算達成
export const CHALLENGES = [
  { id: 'jingnan', scn: '207', fid: 'liu', months: 36, title: '荊南之主', name: '用劉備在 36 個月內拿下荊州南部四郡', goal: { cities: ['長沙', '武陵', '零陵', '桂陽'] } },
  { id: 'guandu', scn: '200', fid: 'cao', months: 36, title: '官渡奇勝', name: '用曹操在 36 個月內攻下鄴城、消滅袁紹', goal: { cities: ['鄴'], elim: 'yuans' } },
  { id: 'jiangdong', scn: '194', fid: 'sun', months: 36, title: '江東小霸王', name: '用孫策在 36 個月內平定江東六郡', goal: { cities: ['廬江', '柴桑', '豫章', '秣陵', '吳', '會稽'] } },
  { id: 'hanzhong', scn: '194', fid: 'yan', months: 24, title: '天府之主', name: '用劉焉在 24 個月內攻下漢中、消滅張魯', goal: { cities: ['漢中'], elim: 'zl' } },
  { id: 'xiliang', scn: '194', fid: 'ma', months: 36, title: '西涼鐵騎', name: '用馬騰在 36 個月內攻下長安', goal: { cities: ['長安'] } },
  { id: 'warlord', scn: '190', fid: 'cao', months: 36, title: '割據豪雄', name: '用曹操在 36 個月內擁有 12 個據點', goal: { count: 12 } },
  { id: 'xiangfei', scn: '219', fid: 'sun', months: 24, title: '威震襄淝', name: '用孫權在 24 個月內奪取襄陽與合肥', goal: { cities: ['襄陽', '合肥'] } },
  { id: 'changan', scn: '234', fid: 'liu', months: 48, title: '克復長安', name: '用劉禪在 48 個月內攻下長安', goal: { cities: ['長安'] } },
  { id: 'baima', scn: '190', fid: 'gong', months: 48, title: '白馬將軍', name: '用公孫瓚在 48 個月內攻下鄴城、消滅袁紹', goal: { cities: ['鄴'], elim: 'yuans' } },
];
export const chalById = id => CHALLENGES.find(c => c.id === id) || null;

// ISO 週（台灣時間）。abs 為連續的週序號，相鄰兩週必定相差 1
export function weekInfo(date = new Date()) {
  const t = new Date(+date + TZ);
  const days = Math.floor(Date.UTC(t.getUTCFullYear(), t.getUTCMonth(), t.getUTCDate()) / DAY);
  const dow = (new Date(days * DAY).getUTCDay() + 6) % 7;     // 週一 = 0
  const thu = days - dow + 3;                                  // 該週週四決定 ISO 年
  const year = new Date(thu * DAY).getUTCFullYear();
  const week = Math.floor((thu - Math.floor(Date.UTC(year, 0, 1) / DAY)) / 7) + 1;
  const abs = Math.floor((days - dow + 3) / 7);                // 1970-01-01 是週四
  return { year, week, abs, key: `${year}-W${String(week).padStart(2, '0')}` };
}
export function weeklyChallenge(date = new Date()) {
  const w = weekInfo(date);
  return { ...CHALLENGES[((w.abs % CHALLENGES.length) + CHALLENGES.length) % CHALLENGES.length], week: w.key };
}
// 同一週所有人用同一個開局種子
export function weekSeed(key) {
  let h = 2166136261;
  for (const ch of String(key)) { h ^= ch.codePointAt(0); h = Math.imul(h, 16777619); }
  return h >>> 0;
}

// ---------- 局內狀態（s.chal） ----------
export function startChallenge(s, c, week) {
  s.chal = { id: c.id, week, start: s.turn, until: s.turn + c.months, done: false, failed: false };
  return s.chal;
}
// 讀檔時整理：壞掉或不認得的一律視為沒有挑戰
export function sanitizeChal(v) {
  if (!v || typeof v !== 'object' || !chalById(v.id) || !Number.isInteger(v.start) || !Number.isInteger(v.until) || v.until < v.start) return null;
  return { id: v.id, week: /^\d{4}-W\d{2}$/.test(v.week) ? v.week : '', start: v.start, until: v.until, done: !!v.done, failed: !!v.failed };
}

const owns = (s, n) => s.cities.some(x => x.name === n && x.owner === s.player);
export function goalMet(s, c) {
  const g = c.goal, me = s.player, conds = [];
  if (g.zhou) conds.push(zhouCities(s, g.zhou).every(x => x.owner === me));
  if (g.cities) conds.push(g.cities.every(n => owns(s, n)));
  if (g.elim) conds.push(!R.fac(s, g.elim).alive);
  if (g.count) conds.push(R.citiesOf(s, me).length >= g.count);
  return conds.length > 0 && conds.every(Boolean);
}
export function progressText(s, c) {
  const g = c.goal, me = s.player, out = [];
  if (g.zhou) { const cs = zhouCities(s, g.zhou); out.push(`${g.zhou} ${cs.filter(x => x.owner === me).length}/${cs.length} 城`); }
  if (g.cities) out.push(`已取 ${g.cities.filter(n => owns(s, n)).length}/${g.cities.length}（${g.cities.join('、')}）`);
  if (g.elim) { const f = R.fac(s, g.elim); out.push(f.alive ? `${f.name}尚有 ${R.citiesOf(s, g.elim).length} 個據點` : `${f.name}已滅`); }
  if (g.count) out.push(`據點 ${R.citiesOf(s, me).length}/${g.count}`);
  return out.join('；');
}
export const monthsLeft = s => (s.chal ? Math.max(0, s.chal.until - s.turn) : 0);

// 每月結算、攻城、終局時呼叫：回傳 'done'（剛完成）、'fail'（剛失敗）或 null；會更新 s.chal
export function evalChallenge(s) {
  const ch = s.chal; if (!ch || ch.done || ch.failed) return null;
  const c = chalById(ch.id); if (!c) return null;
  if (R.fac(s, s.player).alive && s.turn <= ch.until && goalMet(s, c)) { ch.done = true; return 'done'; }
  if (!R.fac(s, s.player).alive || s.turn >= ch.until) { ch.failed = true; return 'fail'; }
  return null;
}

// ---------- 跨局紀錄：完成的週與稱號 ----------
const ls = () => (typeof localStorage === 'undefined' ? null : localStorage);
export function loadChalStore() {
  try {
    const v = JSON.parse(ls()?.getItem(CHAL_KEY) || 'null');
    return { done: v && typeof v.done === 'object' && v.done ? v.done : {}, titles: v && typeof v.titles === 'object' && v.titles ? v.titles : {} };
  } catch { return { done: {}, titles: {} }; }
}
// 記錄完成並授與稱號；同一挑戰的稱號只給一次。回傳 { fresh, title }
export function awardChallenge(id, week, at = Date.now()) {
  const c = chalById(id); if (!c) return { fresh: false, title: null };
  const st = loadChalStore();
  if (week && !st.done[week]) st.done[week] = id;
  const fresh = !st.titles[id];
  if (fresh) st.titles[id] = { title: c.title, week, at };
  try { ls()?.setItem(CHAL_KEY, JSON.stringify(st)); } catch { /* 空間不足就算了 */ }
  return { fresh, title: c.title };
}
export const weekDone = key => loadChalStore().done[key] || null;
// 已得稱號，新的在前
export const earnedTitles = () => Object.entries(loadChalStore().titles).map(([id, v]) => ({ id, ...v })).filter(x => chalById(x.id)).sort((a, b) => (b.at || 0) - (a.at || 0));
