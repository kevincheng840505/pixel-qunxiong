// 單元檢查。用法：node tests/unit.mjs
import assert from 'node:assert/strict';
import * as R from '../js/rules.js';
import { newScenarioGame } from '../js/scenario.js';
import { FAMINE } from '../js/balance.js';
import { planTurn } from '../js/ai.js';

const tests = [];
const test = (name, fn) => tests.push([name, fn]);

test('事件：每個選項套用到玩家與電腦勢力，數值都在合理範圍', () => {
  assert.ok(R.EVENTS.length >= 12);
  for (const ev of R.EVENTS) for (const fid of ['cao', 'sun']) for (let k = 0; k < ev.choices.length; k++) for (const poor of [false, true]) {
    const s = newScenarioGame('200', 'cao', 5), c = R.citiesOf(s, fid).find(x => x.kind === 'city'), f = R.fac(s, fid);
    const other = JSON.stringify(R.fac(s, fid === 'cao' ? 'sun' : 'cao'));
    if (poor) { f.gold = f.food = 0; c.troops = 100; c.order = 2; c.farm = c.market = c.wall = 10; }
    R.applyEvent(s, fid, { ev, city: c }, k);
    for (const v of [f.gold, f.food, c.troops, c.order, c.farm, c.market, c.wall]) assert.ok(Number.isFinite(v) && v >= 0, `${ev.id} ${k}`);
    assert.ok(c.order <= 100);
    assert.equal(JSON.stringify(R.fac(s, fid === 'cao' ? 'sun' : 'cao')), other, '不影響其他勢力');
    if (ev.ai) assert.ok(ev.choices[ev.ai(s, c, f)]);
  }
});
test('事件：電腦勢力會遇到事件', () => {
  const s = newScenarioGame('200', 'cao', 5);
  for (let i = 0; i < 24; i++) R.advanceMonth(s);
  assert.ok(s.log.some(l => l.text.includes('治下的')));
});
test('缺糧：連續月數越長損失越重，補足後歸零', () => {
  const s = newScenarioGame('200', 'cao', 5), f = R.fac(s, 'sun'), c = R.citiesOf(s, 'sun')[0];
  s.month = 3;
  const rate = [];
  for (let i = 0; i < 5; i++) { f.food = -1; c.troops = 100000; c.order = 80; R.endMonthEconomy(s); rate.push(+(1 - c.troops / 100000).toFixed(2)); }
  assert.deepEqual(rate, [...FAMINE.troopLoss, FAMINE.troopLoss.at(-1)]);
  assert.equal(f.hunger, 5);
  f.food = 1e6; R.endMonthEconomy(s); assert.equal(f.hunger, 0);
});
test('軍令：城數越多增加越慢，且不超過上限', () => {
  const s = newScenarioGame('190', 'cao', 5), cities = s.cities.filter(c => c.kind === 'city'), got = [];
  for (const c of s.cities) c.owner = null;
  for (const c of cities) { c.owner = 'cao'; got.push(R.calcOrders(s, 'cao')); }
  assert.ok(got.every((v, i) => !i || v >= got[i - 1]) && got.at(-1) <= 10);
  const up = got.map((v, i) => (i && v > got[i - 1] ? i + 1 : 0)).filter(Boolean);
  for (let i = 2; i < up.length; i++) assert.ok(up[i] - up[i - 1] >= up[i - 1] - up[i - 2]);
});
test('一家獨大：能判定領先者；威脅解除後合縱盟約轉為停戰', () => {
  assert.equal(R.dominant(newScenarioGame('207', 'cao', 5)), 'cao');
  const even = newScenarioGame('190', 'cao', 5);
  for (const c of R.citiesOf(even, 'dong')) c.owner = null;
  assert.equal(R.dominant(even), null, '沒有勢力領先時不觸發');
  const s = newScenarioGame('190', 'cao', 5), a = R.fac(s, 'sun'), b = R.fac(s, 'liu');
  a.alliance.liu = b.alliance.sun = true; a.pact = { liu: true };
  planTurn(s, 'sun');
  assert.ok(!a.alliance.liu && !b.alliance.sun && R.atPeace(s, 'sun', 'liu'));
});

let bad = 0;
for (const [name, fn] of tests) { try { await fn(); console.log('通過', name); } catch (e) { bad++; console.log('失敗', name, '\n', e.stack); } }
console.log(`${tests.length - bad} / ${tests.length} 通過`);
process.exit(bad ? 1 : 0);
