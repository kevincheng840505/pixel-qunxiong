// v2.0 第一批：難度、史實引導 AI、迎擊與伏兵、地形野戰與水戰。用法：node tests/v2.mjs
import assert from 'node:assert/strict';
import * as R from '../js/rules.js';
import * as T from '../js/tactics.js';
import * as AR from '../js/army.js';
import * as H from '../js/history.js';
import { DIFF } from '../js/difficulty.js';
import { aiMilitary } from '../js/ai.js';
import { storyMonth } from '../js/story.js';
import * as SV from '../js/save.js';
import * as AC from '../js/achieve.js';
import { newScenarioGame } from '../js/scenario.js';

const tests = [];
const test = (name, fn) => tests.push([name, fn]);
const cid = (s, n) => s.cities.find(c => c.name === n).id;
const autoHooks = s => ({ battle: async (k, plan) => T.autoBattle(s, T.createTactical(s, plan)), captives: async () => {} });

test('難度：預設普通，軍令與電腦收入依難度調整', () => {
  const n = newScenarioGame('190', 'cao', 1);
  assert.equal(n.opt.diff, 'normal');
  const e = newScenarioGame('190', 'cao', 1, { diff: 'easy' }), x = newScenarioGame('190', 'cao', 1, { diff: 'extreme' });
  assert.equal(R.calcOrders(e, 'cao'), R.calcOrders(n, 'cao') + 1);
  assert.equal(R.calcOrders(x, 'cao'), Math.max(1, R.calcOrders(n, 'cao') - 1));
  assert.equal(R.calcOrders(x, 'cao', true), R.calcOrders(n, 'cao', true));   // 電腦主持時不受影響
  for (const s of [e, n, x]) { s.factions.yuans.gold = 0; s.factions.cao.gold = 0; R.endMonthEconomy(s); }
  assert.ok(e.factions.yuans.gold < n.factions.yuans.gold && n.factions.yuans.gold < x.factions.yuans.gold, '電腦收入隨難度提高');
  assert.equal(e.factions.cao.gold, x.factions.cao.gold, '玩家收入不變');
  assert.equal(newScenarioGame('190', 'cao', 1, { diff: 'nope' }).opt.diff, 'normal');
});

test('難度：評分加權、舊存檔補上普通難度', () => {
  const s = newScenarioGame('190', 'cao', 1, { diff: 'hard' });
  AC.ensureStats(s).maxCities = 20;
  const hard = AC.rating(s).score;
  s.opt.diff = 'normal';
  assert.ok(hard > AC.rating(s).score);
  const old = newScenarioGame('190', 'cao', 1); delete old.opt.diff;
  const r = SV.migrate(JSON.parse(JSON.stringify(SV.slim(old))));
  assert.equal(r.opt.diff, 'normal');
  assert.ok(DIFF.extreme.ai > DIFF.hard.ai);
});

test('史實引導：演義模式維持曹袁同盟，假想模式不作用', () => {
  const s = newScenarioGame('190', 'gong', 3);
  s.year = 195; s.factions.cao.truce = {}; s.factions.yuans.truce = {};
  H.histTick(s);
  assert.ok(R.atPeace(s, 'cao', 'yuans'));
  const f = newScenarioGame('190', 'gong', 3, { story: 'free' });
  f.year = 195; f.factions.cao.truce = {}; f.factions.yuans.truce = {};
  H.histTick(f);
  assert.ok(!R.atPeace(f, 'cao', 'yuans'));
  // 玩家勢力不受強制
  const p = newScenarioGame('190', 'cao', 3); p.year = 195; p.factions.cao.truce = {}; p.factions.yuans.truce = {};
  H.histTick(p);
  assert.ok(!R.atPeace(p, 'cao', 'yuans'));
  // 200 年官渡：轉為開戰
  s.year = 200; H.histTick(s);
  assert.ok(!R.atPeace(s, 'cao', 'yuans'));
});

test('史實引導：目標城加分、上限停止擴張、瀕危勢力保底', () => {
  const s = newScenarioGame('190', 'gong', 3);
  const hp = H.histPlan(s, 'cao');
  assert.ok(hp.go.has(cid(s, '濮陽')));
  const t = R.city(s, cid(s, '濮陽'));
  assert.ok(H.histAttack(s, 'cao', hp, 1, t).need < 1);
  const lp = H.histPlan(s, 'liu');
  assert.equal(lp.cap, 3);
  assert.equal(H.histAttack(s, 'liu', lp, 3, t), null);
  assert.ok(H.guarded(s, 'cao'), '曹操一城時受保底');
  assert.ok(H.histKeep(s, 'cao'));
  assert.equal(H.histPlan(s, 'gong'), null, '玩家勢力沒有方針');
});

test('史實引導：劉表在劉琮降曹事件前不會先壽終', () => {
  const s = newScenarioGame('190', 'gong', 5);
  const lb = s.generals.find(g => g.name === '劉表');
  s.year = 208;
  for (let i = 0; i < 20; i++) R.lifeTick(s);
  assert.notEqual(lb.status, 'dead');
  s.story.done.liubiao = true;
  for (let i = 0; i < 20 && lb.status !== 'dead'; i++) R.lifeTick(s);
  assert.equal(lb.status, 'dead');
});

test('史實引導：被電腦俘虜的史實君主放回，不改立新君', () => {
  const s = newScenarioGame('190', 'gong', 7);
  const cao = R.gen(s, s.factions.cao.ruler);
  cao.status = 'captive'; cao.captor = 'dong';
  R.aiHandleCaptives(s, 'dong', [cao.id]);
  assert.equal(cao.status, 'active'); assert.equal(cao.faction, 'cao'); assert.equal(s.factions.cao.ruler, cao.id);
});

test('迎擊：追上敵軍打野戰、不攻城，之後回城', async () => {
  const s = newScenarioGame('190', 'cao', 11);
  s.factions.cao.food = s.factions.dong.food = 30000;
  const cl = cid(s, '陳留'), hl = cid(s, '虎牢關');
  s.factions.cao.truce = {}; s.factions.dong.truce = {};
  const dg = R.gensIn(s, hl, 'dong')[0] || R.gensOf(s, 'dong').find(g => !g.army);
  dg.city = hl; R.city(s, hl).troops = 8000;
  const en = AR.muster(s, 'dong', hl, [{ genId: dg.id, troops: 3000, type: 'spear' }], 2000, cl);
  assert.ok(en.ok, en.msg);
  R.city(s, cl).troops = 12000;
  const [g1, g2] = R.gensIn(s, cl, 'cao');
  const me = AR.intercept(s, 'cao', cl, [{ genId: g1.id, troops: 5000, type: 'cav' }, { genId: g2.id, troops: 4000, type: 'spear' }], 3000, en.army.id);
  assert.ok(me.ok, me.msg);
  assert.equal(me.army.icpt, en.army.id);
  let field = 0, siege = 0;
  await AR.marchMonth(s, { battle: async (k, plan) => { if (k === 'field') field++; else siege++; return T.autoBattle(s, T.createTactical(s, plan)); }, captives: async () => {} });
  assert.equal(field, 1, '打了一場野戰');
  assert.ok(!s.armies.some(a => a.icpt), '迎擊結束');
  assert.equal(R.city(s, cl).owner, 'cao');
});

test('伏兵：敵軍經過時先手突襲，守方首回合混亂；逾期入城', async () => {
  const s = newScenarioGame('190', 'cao', 13);
  s.factions.cao.food = s.factions.dong.food = 30000;
  const cl = cid(s, '陳留'), hl = cid(s, '虎牢關');
  s.factions.cao.truce = {}; s.factions.dong.truce = {};
  R.city(s, cl).troops = 12000;
  const [g1] = R.gensIn(s, cl, 'cao');
  const am = AR.ambush(s, 'cao', cl, [{ genId: g1.id, troops: 6000, type: 'spear' }], 3000);
  assert.ok(am.ok, am.msg);
  assert.ok(AR.lurking(am.army));
  const dg = R.gensOf(s, 'dong').find(g => !g.army); dg.city = hl; R.city(s, hl).troops = 8000;
  const en = AR.muster(s, 'dong', hl, [{ genId: dg.id, troops: 4000, type: 'spear' }], 2000, cl);
  let plan0 = null;
  await AR.marchMonth(s, { battle: async (k, plan) => { if (k === 'field' && !plan0) plan0 = plan; return T.autoBattle(s, T.createTactical(s, plan)); }, captives: async () => {} });
  assert.ok(plan0 && plan0.ambush, '觸發伏擊');
  assert.equal(plan0.faction, 'cao');
  const b = T.createTactical(s, plan0);
  assert.ok(b.units.some(u => u.side === 'D' && u.conf), '守方混亂');
  // 無人經過：三個月後自動入城
  const s2 = newScenarioGame('190', 'cao', 14);
  const c2 = R.citiesOf(s2, 'cao')[0]; s2.factions.cao.food = 30000;
  c2.troops = 9000;
  const a2 = AR.ambush(s2, 'cao', c2.id, [{ genId: R.gensIn(s2, c2.id, 'cao')[0].id, troops: 3000, type: 'spear' }], 1000).army;
  for (let i = 0; i < AR.AMBUSH_MONTHS; i++) await AR.marchMonth(s2, autoHooks(s2));
  assert.ok(!s2.armies.includes(a2));
});

test('地形野戰：山道有谷道、水戰全為江面且有風向', () => {
  const g = T.buildFieldMap(5, 'G', false);
  assert.ok(g.lane && g.tiles.filter(t => t.t === 'mountain').length > 60);
  const w = T.buildFieldMap(5, 'P', true);
  assert.ok(w.tiles.filter(t => t.t === 'river').length > 120);
  const s = newScenarioGame('190', 'cao', 1);
  const [a, d] = [R.gensOf(s, 'cao').slice(0, 2), R.gensOf(s, 'yuans').slice(0, 2)];
  const plan = { field: true, faction: 'cao', defFaction: 'yuans', units: a.map(x => ({ genId: x.id, troops: 3000, type: 'siege' })), defUnits: d.map(x => ({ genId: x.id, troops: 3000, type: 'bow' })), terrain: 'P', water: true, seed: 3, name: '江上' };
  const b = T.createTactical(s, plan);
  assert.ok(b.wind && [1, -1].includes(b.wind.dir));
  assert.equal(T.typeOf(b, b.units[0]).name, '火船');
  assert.ok(b.units.every(u => T.tileAt(b, u.q, u.r).t === 'river'), '戰船都在江面');
  const r = T.autoBattle(s, b);
  assert.ok(['A', 'D'].includes(r.winner));
  const gb = T.createTactical(s, { ...plan, water: false, terrain: 'G' });
  assert.equal(gb.kind, '山道');
  assert.ok(gb.units.every(u => T.tileAt(b, u.q, u.r).t !== 'mountain'));
});

test('電腦會出城迎擊來犯的部隊', async () => {
  let made = 0;
  for (let seed = 1; seed <= 4 && !made; seed++) {
    const s = newScenarioGame('190', 'gong', seed);
    for (let t = 0; t < 36 && !made; t++) {
      for (const f of Object.values(s.factions)) if (f.alive) aiMilitary(s, f.id);
      made += s.armies.filter(a => a.icpt).length;
      await AR.marchMonth(s, autoHooks(s)); R.endMonthEconomy(s); R.advanceMonth(s); storyMonth(s, true);
    }
  }
  assert.ok(made > 0);
});

let bad = 0;
for (const [name, fn] of tests) { try { await fn(); console.log('通過', name); } catch (e) { bad++; console.log('失敗', name, '\n', e.stack.slice(0, 1500)); } }
console.log(`${tests.length - bad} / ${tests.length} 通過`);
process.exit(bad ? 1 : 0);
