// v2.0 第三批：戰爭迷霧與情報、制度改革、列傳圖鑑、活的城池。用法：node tests/v4.mjs
import assert from 'node:assert/strict';
import * as R from '../js/rules.js';
import * as T from '../js/tactics.js';
import * as AR from '../js/army.js';
import * as FG from '../js/fog.js';
import * as RF from '../js/reform.js';
import * as IN from '../js/intrigue.js';
import * as SV from '../js/save.js';
import { BIOS } from '../js/bios.js';
import { GENERALS } from '../js/data.js';
import { aiMilitary } from '../js/ai.js';
import { newScenarioGame } from '../js/scenario.js';

// 圖鑑用 localStorage：先放一個假的再載入模組
const mem = new Map();
globalThis.localStorage = { getItem: k => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => mem.set(k, String(v)), removeItem: k => mem.delete(k) };
const CX = await import('../js/codex.js');
const AC = await import('../js/achieve.js');

const tests = [];
const test = (name, fn) => tests.push([name, fn]);
const cid = (s, n) => s.cities.find(c => c.name === n).id;
const G = (s, n) => s.generals.find(g => g.name === n);
const autoHooks = s => ({ battle: async (k, plan) => T.autoBattle(s, T.createTactical(s, plan)), captives: async () => {} });
// 距離 from 幾站
function hops(from) {
  const d = new Map([[from, 0]]), q = [from];
  while (q.length) { const x = q.shift(); for (const y of R.ADJ[x]) if (!d.has(y)) { d.set(y, d.get(x) + 1); q.push(y); } }
  return d;
}

test('迷霧：只看得到己方據點一站內；烽燧多看一站；關閉迷霧時全部可見', () => {
  const s = newScenarioGame('190', 'cao', 1);
  assert.equal(s.opt.fog, 'on', '新局預設開啟迷霧');
  const home = cid(s, '陳留'), d = hops(home), see = FG.sightOf(s, 'cao');
  for (const [id, n] of d) assert.equal(see.has(id), n <= 1, `${R.city(s, id).name} 距離 ${n}`);
  const far2 = [...d].find(([, n]) => n === 2)[0], far3 = [...d].find(([, n]) => n === 3)[0];
  R.city(s, home).bld = { beacon: 1 };
  assert.ok(FG.sightOf(s, 'cao').has(far2), '烽燧一級看到兩站');
  assert.ok(!FG.sightOf(s, 'cao').has(far3));
  assert.equal(FG.intelOf(s, far3).troops, null, '沒去過的地方沒有情報');
  s.opt.fog = 'off';
  assert.ok(FG.intelOf(s, far3).seen && FG.intelOf(s, far3).troops === R.city(s, far3).troops);
});

test('迷霧：遠處的敵軍看不到，走進視野才看得到；埋伏的敵軍始終看不到', () => {
  const s = newScenarioGame('190', 'cao', 1);
  const home = cid(s, '陳留'), d = hops(home);
  const src = s.cities.find(c => c.owner && c.owner !== 'cao' && d.get(c.id) >= 3 && R.gensIn(s, c.id, c.owner).length);
  const g = R.gensIn(s, src.id, src.owner)[0];
  const r = AR.muster(s, src.owner, src.id, [{ genId: g.id, troops: 500, type: 'spear' }], 30, src.id);
  assert.ok(r.ok, r.msg);
  const a = s.armies[s.armies.length - 1];
  assert.ok(!FG.armySeen(s, 'cao', a), '三站外看不到');
  a.at = R.ADJ[home][0];
  assert.ok(FG.armySeen(s, 'cao', a), '一站內看得到');
  a.ambush = 3;
  assert.ok(!FG.armySeen(s, 'cao', a), '伏兵看不到');
  assert.ok(FG.armySeen(s, src.owner, a), '自己的部隊一定看得到');
});

test('情報：斥候照亮三個月後消失，留下舊情報；細作長期回報', () => {
  const s = newScenarioGame('190', 'cao', 1);
  const home = cid(s, '陳留'), d = hops(home), g = R.gensIn(s, home, 'cao').sort((a, b) => b.int - a.int)[0];
  const ts = IN.schemeTargets(s, 'cao', home, 'scout');
  assert.ok(ts.length && ts.every(t => !FG.sightOf(s, 'cao').has(t.id)), '斥候目標都是看不到的據點');
  assert.ok(ts.every(t => d.get(t.id) <= 3));
  const t = ts.find(x => d.get(x.id) === 3) || ts[0];
  s.factions.cao.gold = 1000;
  // 固定成功
  let tries = 0, res;
  do { g.acted = false; res = IN.doScheme(s, 'cao', g.id, t); tries++; } while (res.ok && !res.win && tries < 30);
  assert.ok(res.ok && res.win, res.msg);
  assert.ok(FG.sightOf(s, 'cao').has(t.id));
  const troops = R.city(s, t.id).troops;
  for (let i = 0; i < FG.FOG.scoutMonths; i++) R.advanceMonth(s);
  assert.ok(!FG.sightOf(s, 'cao').has(t.id), '三個月後看不到了');
  const it = FG.intelOf(s, t.id);
  assert.ok(!it.seen && it.troops != null && it.age >= 1, '留下舊情報');
  assert.ok(Math.abs(it.troops - troops) < 5000);
  // 細作
  const sp = IN.schemeTargets(s, 'cao', home, 'spy');
  assert.ok(sp.length && sp.every(x => R.city(s, x.id).owner && R.city(s, x.id).owner !== 'cao'));
  FG.addSpy(s, 'cao', sp[0].id);
  assert.ok(FG.spyAt(s, 'cao', sp[0].id) && FG.sightOf(s, 'cao').has(sp[0].id));
  assert.ok(!IN.schemeTargets(s, 'cao', home, 'spy').some(x => x.id === sp[0].id), '同一座城不重複安插');
  s.turn += FG.FOG.spyMonths + 1; FG.fogTick(s, () => 0.99, null);
  assert.ok(!FG.spyAt(s, 'cao', sp[0].id), '任期滿了撤回');
});

test('制度：名望累積、前置與互斥、效果確實生效', () => {
  const s = newScenarioGame('190', 'cao', 1);
  const f = s.factions.cao;
  assert.equal(RF.fameOf(s, 'cao'), 0);
  R.advanceMonth(s);
  assert.ok(RF.fameOf(s, 'cao') >= 1, '每月累積名望');
  assert.ok(!RF.canAdopt(s, 'cao', 'tuntian').ok, '名望不足');
  f.fame = 500;
  assert.ok(!RF.canAdopt(s, 'cao', 'juntian').ok, '均田制要先有屯田制');
  assert.ok(!RF.canAdopt(s, 'cao', 'shangshu').ok, '尚書台要先有吏治制度');
  const home = cid(s, '陳留'), c = R.city(s, home), g = R.gensIn(s, home, 'cao')[0];
  const draft0 = R.actionPreview(s, home, g, 'draft');
  const orders0 = R.calcOrders(s, 'cao');
  assert.ok(RF.adopt(s, 'cao', 'binghu').ok);
  assert.equal(f.fame, 480);
  assert.notEqual(R.actionPreview(s, home, g, 'draft'), draft0, '兵戶制提高徵兵');
  assert.ok(RF.adopt(s, 'cao', 'weicai').ok);
  assert.ok(!RF.canAdopt(s, 'cao', 'jiupin').ok, '唯才是舉與九品官人法互斥');
  assert.ok(RF.adopt(s, 'cao', 'shangshu').ok);
  assert.equal(R.calcOrders(s, 'cao'), Math.min(orders0 + 1, 99));
  const m = RF.rf(s, 'cao');
  assert.ok(Math.abs(m.draft - 1.25) < 1e-9 && Math.abs(m.food - 0.92) < 1e-9 && m.recruit === 10 && m.orders === 1);
  // 屯田制：同一局、同樣的秋收，多兩成（扣掉兵戶制的 -8%）
  const a = newScenarioGame('190', 'cao', 7), b = newScenarioGame('190', 'cao', 7);
  b.factions.cao.fame = 100; RF.adopt(b, 'cao', 'tuntian');
  for (const x of [a, b]) { x.month = 8; x.factions.cao.food = 0; for (const k of x.cities) if (k.owner === 'cao') k.troops = 0; R.endMonthEconomy(x); }
  assert.ok(Math.abs(b.factions.cao.food / a.factions.cao.food - 1.2) < 0.02, `${a.factions.cao.food} → ${b.factions.cao.food}`);
  void c;
});

test('制度：電腦會推行制度，鹽鐵官營降治安、九品官人法加忠誠', () => {
  const s = newScenarioGame('190', 'cao', 3);
  for (const f of Object.values(s.factions)) f.fame = 60;
  R.advanceMonth(s);
  const ai = Object.values(s.factions).filter(f => f.alive && f.id !== 'cao');
  assert.ok(ai.every(f => Object.keys(f.reforms).length >= 1), '名望夠的電腦勢力都推行了制度');
  assert.equal(Object.keys(s.factions.cao.reforms).length, 0, '玩家的制度自己決定');
  // 與沒有制度的對照局比較（同一顆種子）
  const run = reforms => {
    const x = newScenarioGame('190', 'cao', 3);
    x.factions.cao.reforms = reforms;
    const c = R.citiesOf(x, 'cao')[0]; c.sec = 70; c.order = 50;
    const g = R.gensOf(x, 'cao').find(v => v.id !== x.factions.cao.ruler); g.loyalty = 60; g.rewarded = x.turn;
    x.month = 2;   // 下個月是季初
    R.advanceMonth(x);
    return { order: c.order, loyalty: g.loyalty, sec: c.sec };
  };
  const base = run({}), ref = run({ tuntian: 0, juntian: 0, yantie: 0, jiupin: 0 });
  assert.equal(ref.order - base.order, 2, '均田制民心 +2');
  assert.equal(ref.loyalty - base.loyalty, 1, '九品官人法忠誠 +1');
  assert.ok(ref.sec < base.sec, '鹽鐵官營治安下降');
});

test('列傳圖鑑：每位武將都有列傳；麾下武將、寶物、劇情跨局收錄', () => {
  for (const g of GENERALS) assert.ok(BIOS[g.name] && BIOS[g.name].length >= 20, g.name);
  assert.equal(Object.keys(BIOS).length, GENERALS.length);
  mem.clear();
  const s = newScenarioGame('190', 'liu', 1);
  const add = CX.syncCodex(s);
  assert.ok(add.g >= 3, '劉關張');
  const d = CX.loadCodex();
  assert.equal(d.g['關羽'], 2); assert.equal(d.g['曹操'], 1); assert.ok(!d.g['姜維'], '尚未出生的不收錄');
  assert.ok(d.it.qinglong, '關羽的青龍偃月刀');
  s.story.rec.unshift({ id: 'suanzao', t: '', c: '', txt: '' });
  assert.equal(CX.syncCodex(s).ev, 1);
  assert.equal(CX.syncCodex(s).ev, 0, '不重複收錄');
  // 另一局接著累積
  const s2 = newScenarioGame('190', 'cao', 1);
  CX.syncCodex(s2);
  const d2 = CX.loadCodex();
  assert.equal(d2.g['關羽'], 2, '上一局的收錄還在'); assert.equal(d2.g['曹操'], 2);
  const st = CX.codexStats();
  assert.ok(st.g2 >= 10 && st.ev === 1 && st.pct > 0 && st.gN === GENERALS.length);
  assert.ok(AC.ACH.some(a => a.id === 'codex') && AC.ACH.some(a => a.id === 'reform'));
  assert.deepEqual(IN.staticBonds('關羽').劉備, '結義');
});

test('活的城池與戰績：攻破的城留下四個月焦土；出戰武將記下戰績；攻城得名望', async () => {
  const s = newScenarioGame('190', 'cao', 5);
  const home = cid(s, '陳留');
  const tgt = R.ADJ[home].map(id => R.city(s, id)).find(c => c.owner !== 'cao');
  tgt.troops = 200; tgt.wall = 50;
  R.city(s, home).troops = 20000; s.factions.cao.food = 5000;
  const gs = R.gensIn(s, home, 'cao').slice(0, 3);
  const fame0 = s.factions.cao.fame || 0;
  assert.ok(AR.muster(s, 'cao', home, gs.map(g => ({ genId: g.id, troops: 5000, type: 'spear' })), 600, tgt.id).ok);
  for (let i = 0; i < 6 && tgt.owner !== 'cao'; i++) { await AR.marchMonth(s, autoHooks(s)); R.advanceMonth(s); }
  assert.equal(tgt.owner, 'cao');
  assert.ok(tgt.burn >= 1 && tgt.burn <= 4, `burn ${tgt.burn}`);
  assert.ok(s.factions.cao.fame >= fame0 + 3);
  assert.ok(gs.some(g => g.rec && g.rec.b >= 1 && g.rec.w >= 1), '記下戰績');
  for (let i = 0; i < 5; i++) R.advanceMonth(s);
  assert.equal(tgt.burn, undefined, '幾個月後復原');
});

test('存檔：v9 舊檔升級後迷霧關閉、名望為 0；新欄位存讀一致並濾掉壞資料', () => {
  const s = newScenarioGame('190', 'cao', 1);
  s.factions.cao.fame = 33; RF.adopt(s, 'cao', 'tuntian');
  FG.addScout(s, 'cao', 5); FG.addSpy(s, 'cao', 9); R.city(s, 3).burn = 2; G(s, '曹操').rec = { b: 3, w: 2 };
  const back = SV.importText(SV.exportText(SV.pack(s)));
  assert.equal(back.opt.fog, 'on'); assert.equal(back.factions.cao.fame, 13); assert.ok(back.factions.cao.reforms.tuntian != null);
  assert.equal(back.scouts.length, 1); assert.equal(back.spies[0].c, 9); assert.equal(back.cities[2].burn, 2); assert.deepEqual(G(back, '曹操').rec, { b: 3, w: 2 });
  assert.ok(Object.keys(back.intel).length > 0);
  // 壞資料
  const raw = JSON.parse(SV.exportText(SV.pack(s)));
  raw.state.spies = [{ f: 'nobody', c: 9, until: 99 }, { f: 'cao', c: 9999, until: 99 }, 'x'];
  raw.state.factions.cao.reforms = { tuntian: 1, hack: 1 }; raw.state.factions.cao.fame = 'many'; raw.state.intel = { 5: { t: 'x' }, 6: { t: 1, w: 2, g: 3, at: 4, o: 'cao' } };
  const fixed = SV.importText(JSON.stringify(raw));
  assert.equal(fixed.spies.length, 0); assert.deepEqual(Object.keys(fixed.factions.cao.reforms), ['tuntian']); assert.equal(fixed.factions.cao.fame, 0);
  assert.deepEqual(Object.keys(fixed.intel), ['6']);
  // v9 舊檔
  const old = JSON.parse(SV.exportText(SV.pack(s)));
  old.state.version = 9; delete old.state.scouts; delete old.state.spies; delete old.state.intel; delete old.state.opt.fog;
  for (const f of Object.values(old.state.factions)) { delete f.fame; delete f.reforms; }
  const up = SV.importText(JSON.stringify(old));
  assert.equal(up.version, R.SAVE_VERSION); assert.equal(up.opt.fog, 'off', '舊存檔不會突然起霧'); assert.equal(up.factions.cao.fame, 0);
});

test('整合：開著迷霧與制度，電腦對戰五年不出錯；多數勢力推行了制度', async () => {
  const s = newScenarioGame('190', 'gong', 11);
  for (let i = 0; i < 60 && !s.over; i++) {
    for (const f of Object.values(s.factions)) if (f.alive) aiMilitary(s, f.id);
    await AR.marchMonth(s, autoHooks(s));
    R.endMonthEconomy(s); R.advanceMonth(s);
    for (const v of [...s.scouts, ...s.spies]) assert.ok(v.until > s.turn - 1);
    for (const c of s.cities) assert.ok(c.burn === undefined || (c.burn > 0 && c.burn <= 4));
  }
  const alive = Object.values(s.factions).filter(f => f.alive);
  assert.ok(alive.filter(f => Object.keys(f.reforms).length >= 2).length >= alive.length / 2, alive.map(f => `${f.name}:${Object.keys(f.reforms).length}`).join(' '));
  assert.ok(Object.keys(s.intel).length > 0);
  SV.importText(SV.exportText(SV.pack(s)));
});

let pass = 0;
for (const [name, fn] of tests) {
  try { await fn(); pass++; console.log('通過', name); }
  catch (e) { console.log('失敗', name, '\n', e); }
}
console.log(`${pass} / ${tests.length} 通過`);
if (pass !== tests.length) process.exit(1);
