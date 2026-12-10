// 平衡性統計：所有勢力交給 AI 跑多局，列出指定月份的城數分佈，用來調整 js/balance.js 的常數。
// 用法：node tests/balance.mjs [局數] [月數] [劇本年份] [玩家勢力]
// 例：node tests/balance.mjs 20 60          190 年開局的自然分佈
//     node tests/balance.mjs 10 60 200 cao   曹操開局就領先（19 據點），觀察領先者是否一路滾大
import * as R from '../js/rules.js';
import * as T from '../js/tactics.js';
import { aiMilitary } from '../js/ai.js';
import { marchMonth } from '../js/army.js';
import { storyMonth, aiCaptive } from '../js/story.js';
import { newScenarioGame, scenarioFactions } from '../js/scenario.js';

const games = +process.argv[2] || 10, months = +process.argv[3] || 60, scn = process.argv[4] || '190';
const player = process.argv[5] || scenarioFactions(scn)[0].id;
const hooks = s => ({
  battle: async (kind, plan) => T.autoBattle(s, T.createTactical(s, plan)),
  captives: async ids => {
    for (const id of ids) {
      const g = R.gen(s, id);
      if (g.status !== 'captive') continue;
      if (g.captor && R.fac(s, g.captor).alive) { if (!aiCaptive(s, g.captor, id)) R.aiHandleCaptives(s, g.captor, [id]); }
      else R.freeCaptive(s, g);
    }
  },
});
const avg = a => a.reduce((x, y) => x + y, 0) / Math.max(1, a.length);
const f1 = n => n.toFixed(1);
const marks = [...new Set([12, 36, 60, 120, 180, 240].filter(m => m < months).concat(months))];
const stat = Object.fromEntries(marks.map(m => [m, []]));
const mine = Object.fromEntries(marks.map(m => [m, []]));
let starve = 0, facMonths = 0;

for (let i = 0; i < games; i++) {
  const s = newScenarioGame(scn, player, 1000 + i * 7919);
  storyMonth(s, true);
  for (let t = 1; t <= months; t++) {
    for (const f of Object.values(s.factions)) if (f.alive) aiMilitary(s, f.id);
    await marchMonth(s, hooks(s));
    for (const f of Object.values(s.factions)) if (f.alive) facMonths++;
    R.endMonthEconomy(s);
    for (const f of Object.values(s.factions)) if (f.alive && f.food === 0) starve++;
    R.advanceMonth(s); storyMonth(s, true);
    s.over = null;
    if (!stat[t]) continue;
    const l = Object.values(s.factions).filter(f => f.alive).map(f => ({ id: f.id, n: R.citiesOf(s, f.id).length, tr: R.totalTroops(s, f.id) })).sort((a, b) => b.n - a.n);
    const tr = l.map(x => x.tr).sort((a, b) => b - a), owned = l.reduce((a, x) => a + x.n, 0);
    stat[t].push({ top: l[0].n, second: l[1] ? l[1].n : 0, ratio: l[0].n / Math.max(1, l[1] ? l[1].n : 1), tr: tr[0] / Math.max(1, tr[1] || 1), alive: l.length, hhi: l.reduce((a, x) => a + (x.n / owned) ** 2, 0), neutral: s.cities.length - owned, dist: l.map(x => x.n) });
    const me = l.find(x => x.id === player); mine[t].push(me ? me.n : 0);
  }
}
console.log(`劇本 ${scn}，玩家 ${player}，${games} 局`);
for (const m of marks) {
  const a = stat[m], max = Math.max(...a.map(x => x.top)), lead = a.filter(x => x.ratio >= 1.5).length;
  console.log(`${m} 月後：第一名 ${f1(avg(a.map(x => x.top)))} 城（最多 ${max}）、第二名 ${f1(avg(a.map(x => x.second)))}、城數比 ${avg(a.map(x => x.ratio)).toFixed(2)}、兵力比 ${avg(a.map(x => x.tr)).toFixed(2)}、領先 1.5 倍的局 ${lead}/${games}、存活 ${f1(avg(a.map(x => x.alive)))} 家、中立 ${f1(avg(a.map(x => x.neutral)))}、集中度 ${avg(a.map(x => x.hhi)).toFixed(3)}｜玩家勢力 ${f1(avg(mine[m]))} 城`);
}
console.log('末月各局城數分佈', stat[months].map(x => x.dist.join('/')).join('　'));
console.log(`缺糧：${starve} / ${facMonths} 勢力月（${(starve / facMonths * 100).toFixed(1)}%）`);
