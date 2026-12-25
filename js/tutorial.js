// 新手引導：約三分鐘的教學局。在一般的 190 年小勢力開局上加一層步驟提示，不另寫劇本。
// 進度只放在記憶體；「看過／略過」記在 localStorage（pq_tutorial_v1），不寫進遊戲存檔。不碰畫面。
import * as R from './rules.js';
import { newScenarioGame } from './scenario.js';
import { zhouOfCity, zhouCities } from './region.js';
import { cityId } from './data.js';

export const TUT_KEY = 'pq_tutorial_v1';
// 第一次來的玩家才主動提示：沒有任何存檔、成就或舊版引導紀錄
const OLD_KEYS = ['pxqx.auto', 'pxqx.1', 'pxqx.2', 'pxqx.3', 'pxqx.ach', 'pxqx.coach'];

// 可選的小勢力：一座城起家，鄰城中立；拿下它就握有整個州的城池
export const TUT_FACTIONS = [
// troops／wall：目標城守軍與城防調弱到第一戰打得贏，又不至於被鄰近電腦勢力搶先拿走（tests/commercial.mjs 驗證）
  { fid: 'liu', home: '平原', target: '北海', troops: 2500, wall: 60, blurb: '劉備・平原起家，東取北海，坐擁青州' },
  { fid: 'cao', home: '陳留', target: '濮陽', troops: 1200, wall: 30, blurb: '曹操・陳留起兵，北取濮陽，盡有兗州' },
];
export const TUT_SCENARIO = '190';
const HOME_TROOPS = 7000;

const ls = () => (typeof localStorage === 'undefined' ? null : localStorage);
export function tutStatus() {
  try { const v = JSON.parse(ls()?.getItem(TUT_KEY) || 'null'); return v && v.status ? v.status : null; } catch { return null; }
}
export function setTutStatus(status) {
  try { ls()?.setItem(TUT_KEY, JSON.stringify({ status, at: Date.now() })); } catch { /* 空間不足就算了 */ }
}
// 標題畫面要不要主動跳出教學提示
// 開始過但沒完成（started）也繼續提示，直到完成（done）或按略過（dismissed）
export function shouldOfferTutorial() {
  const st = ls(); if (!st) return false;
  const v = tutStatus();
  if (v === 'started') return true;
  if (v) return false;
  try { return !OLD_KEYS.some(k => st.getItem(k)); } catch { return false; }
}

export { zhouCities };

// 建立教學局：一般的 190 年開局，把目標城的守軍調弱，確保第一戰打得贏
export function newTutorialGame(fid, seed, opt = {}) {
  const def = TUT_FACTIONS.find(x => x.fid === fid) || TUT_FACTIONS[0];
  const s = newScenarioGame(TUT_SCENARIO, def.fid, seed, { ...opt, role: 'ruler', diff: 'easy' });
  const home = R.city(s, cityId(def.home)), tgt = R.city(s, cityId(def.target));
  tgt.troops = Math.min(tgt.troops, def.troops); tgt.wall = Math.min(tgt.wall, def.wall);
  home.troops = Math.max(home.troops, HOME_TROOPS);
  const tut = { fid: def.fid, home: home.id, target: tgt.id, zhou: zhouOfCity(tgt), turn0: s.turn, orders0: s.orders, ok: {} };
  return { s, tut };
}

// 目前的步驟；ctx.sel 為畫面上選取的城池。看到過的步驟會記住（ok），後面的步驟完成也視為前面已完成。
export function tutorialSteps(s, tut, ctx = {}) {
  const home = R.city(s, tut.home), tgt = R.city(s, tut.target);
  const owned = tgt.owner === s.player;
  const zhouDone = owned && zhouCities(s, tut.zhou).every(c => c.owner === s.player);
  const marching = s.armies.some(a => a.faction === s.player && a.dest === tut.target);
  if (ctx.sel === tut.home) tut.ok.city = true;
  if (s.orders < tut.orders0 || s.turn > tut.turn0) tut.ok.order = true;
  const steps = [
    { id: 'pick', done: true, text: '選擇勢力', hint: '' },
    { id: 'city', done: !!tut.ok.city, text: `點選你的城池「${home.name}」`, hint: `地圖上藍框的${home.name}是你的根據地，點一下打開城池面板。`, focus: home.id },
    { id: 'order', done: !!tut.ok.order, text: '下達一項內政：徵兵或開墾', hint: '城池面板下方的「徵兵」能增加兵力、「開墾」提高秋收，每項耗 1 點軍令。', focus: home.id },
    // 打輸了（部隊已退走、城仍未下）就回到出陣這一步
    { id: 'march', done: marching || owned, text: `出陣攻打「${tgt.name}」`,
      hint: tut.ok.battle ? `上次沒能攻下${tgt.name}，整頓兵馬再出陣一次。` : `在${home.name}按「出陣」，選武將與兵力，再點地圖上的${tgt.name}（紅圈）。`, focus: tgt.id },
    { id: 'battle', done: owned, text: '結束本月，打一場攻城戰', hint: '按下方「結束本月」，部隊會沿路前進；抵達後可選「親自指揮」或「自動交戰」。', focus: tgt.id },
    { id: 'take', done: zhouDone, text: `佔領${tgt.name}，拿下${tut.zhou}`, hint: owned ? `${tut.zhou}還有城池不在你手中。` : `攻破${tgt.name}，${tut.zhou}的城池就全歸你了。`, focus: tgt.id },
  ];
  // 後面的步驟完成，前面的一定也完成了
  for (let i = steps.length - 2; i >= 0; i--) if (steps[i + 1].done) steps[i].done = true;
  const cur = steps.findIndex(x => !x.done);
  return { steps, cur, done: cur < 0 };
}
