// 成就與評價。成就跨局保存在 localStorage（pxqx.ach），每局的統計放在 s.stats。
import { citiesOf, gensOf, fac } from './rules.js';
import { KNOWN_AT } from './intrigue.js';
import { scenarioById } from './scenario.js';
import { slotsOf, BLD_MAX } from './facility.js';
import { diffOf } from './difficulty.js';
import { codexStats } from './codex.js';

const KEY = 'pxqx.ach';

export function ensureStats(s) {
  if (!s.stats) s.stats = { start: s.scenario ? scenarioById(s.scenario).year : s.year, startCities: citiesOf(s, s.player).length, maxCities: 0, schemes: 0, duels: 0, upset: 0, annex: 0, debates: 0 };
  return s.stats;
}
export function bump(s, k, n = 1) { const st = ensureStats(s); st[k] = (st[k] || 0) + n; }

const has = (s, names) => names.every(n => gensOf(s, s.player).some(g => g.name === n));
const myNodes = s => citiesOf(s, s.player).length;

export const ACH = [
  { id: 'ten', name: '割據一方', desc: '擁有 10 個據點', test: s => myNodes(s) >= 10 },
  { id: 'half', name: '天下過半', desc: '擁有全圖一半以上的據點', test: s => myNodes(s) * 2 >= s.cities.length },
  { id: 'win', name: '一統天下', desc: '平定群雄', test: s => s.over === 'win' },
  { id: 'fast', name: '風捲殘雲', desc: '開局後 20 年內一統天下', test: s => s.over === 'win' && s.year - ensureStats(s).start <= 20 },
  { id: 'rags', name: '白手起家', desc: '以 2 個以下據點起家而一統天下', test: s => s.over === 'win' && ensureStats(s).startCities <= 2 },
  { id: 'gens30', name: '人才濟濟', desc: '麾下武將達 30 人', test: s => gensOf(s, s.player).length >= 30 },
  { id: 'grown', name: '百煉成鋼', desc: '有武將成長達上限', test: s => gensOf(s, s.player).some(g => (g.grown || 0) >= 12) },
  { id: 'peach', name: '桃園之義', desc: '劉備、關羽、張飛同在麾下', test: s => has(s, ['劉備', '關羽', '張飛']) },
  { id: 'tigers', name: '五虎上將', desc: '關羽、張飛、趙雲、馬超、黃忠同在麾下', test: s => has(s, ['關羽', '張飛', '趙雲', '馬超', '黃忠']) },
  { id: 'dragon', name: '臥龍鳳雛', desc: '諸葛亮與龐統同在麾下', test: s => has(s, ['諸葛亮', '龐統']) },
  { id: 'emperor', name: '挾天子', desc: '奉迎天子', test: s => s.emperor === s.player },
  { id: 'throne', name: '九五之尊', desc: '登基稱帝', test: s => (fac(s, s.player).rank || 0) >= 3 },
  { id: 'annex', name: '不戰而屈人之兵', desc: '勸降一個勢力舉國歸附', test: s => ensureStats(s).annex >= 1 },
  { id: 'scheme', name: '奇謀百出', desc: '計略成功 10 次', test: s => ensureStats(s).schemes >= 10 },
  { id: 'duel', name: '萬夫莫敵', desc: '單挑獲勝 5 次', test: s => ensureStats(s).duels >= 5 },
  { id: 'upset', name: '以寡擊眾', desc: '親自指揮，以不到敵軍一半的兵力獲勝', test: s => ensureStats(s).upset >= 1 },
  { id: 'debate', name: '舌戰群儒', desc: '舌戰獲勝 3 次', test: s => ensureStats(s).debates >= 3 },
  { id: 'bond', name: '生死之交', desc: '麾下有武將並肩作戰結為知己', test: s => { const ids = new Set(gensOf(s, s.player).map(g => g.id)); return Object.entries(s.bonds || {}).some(([k, v]) => v >= KNOWN_AT && k.split('-').every(x => ids.has(+x))); } },
  { id: 'build', name: '金城湯池', desc: '一座城的建設格全部蓋滿且都擴建到最高級', test: s => citiesOf(s, s.player).some(c => { const v = Object.values(c.bld || {}).filter(x => x > 0); return v.length >= slotsOf(c) && v.every(x => x >= BLD_MAX); }) },
  { id: 'indep', name: '自立為王', desc: '以武將身分起兵自立', test: s => !!s.indep },
  { id: 'minister', name: '位極人臣', desc: '以武將身分官至重臣', test: s => !!(s.hero && s.hero.rank >= 3) },
  { id: 'reform', name: '變法圖強', desc: '推行 5 項制度', test: s => Object.keys(fac(s, s.player).reforms || {}).length >= 5 },
  { id: 'spy', name: '知己知彼', desc: '同時有 3 名細作潛伏在敵城', test: s => (s.spies || []).filter(v => v.f === s.player && v.until > s.turn).length >= 3 },
  { id: 'codex', name: '群英譜', desc: '圖鑑收錄 60 位曾在你麾下的武將（跨局累計）', test: () => codexStats().g2 >= 60 },
  { id: 'relics', name: '琳瑯滿目', desc: '圖鑑收錄 12 件寶物（跨局累計）', test: () => codexStats().it >= 12 },
  { id: 'chron', name: '青史留名', desc: '經歷 30 段歷史劇情', test: s => !!(s.story && s.story.rec && s.story.rec.length >= 30) },
];

export function loadAch() {
  try { return JSON.parse(localStorage.getItem(KEY) || '{}') || {}; } catch { return {}; }
}
// 回傳本次新解鎖的成就
export function checkAch(s) {
  if (!s || !s.player) return [];
  const st = ensureStats(s);
  st.maxCities = Math.max(st.maxCities || 0, myNodes(s));
  const got = loadAch(), out = [];
  for (const a of ACH) {
    if (got[a.id]) continue;
    let ok = false;
    try { ok = a.test(s); } catch { ok = false; }
    if (ok) { got[a.id] = `${s.year} 年・${fac(s, s.player).name}`; out.push(a); }
  }
  if (out.length) try { localStorage.setItem(KEY, JSON.stringify(got)); } catch { /* 空間不足就算了 */ }
  return out;
}

// 終局評價
export function rating(s) {
  const st = ensureStats(s);
  const years = s.year - st.start;
  const gens = gensOf(s, s.player).length;
  const win = s.over === 'win';
  let score = (win ? 6000 : 0) + st.maxCities * 60 + gens * 15 + (st.schemes + st.duels * 2 + st.debates * 2 + st.annex * 10 + st.upset * 5) * 10 - (win ? years * 80 : 0);
  score = Math.max(0, Math.round(score * diffOf(s).score));
  const grade = !win ? (st.maxCities >= 15 ? 'C' : 'D') : years <= 15 ? 'S' : years <= 25 ? 'A' : years <= 40 ? 'B' : 'C';
  return { score, grade, years, gens, maxCities: st.maxCities, st };
}
