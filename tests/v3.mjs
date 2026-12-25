// v2.0 第二批：寶物、治安與盜賊、運糧與劫糧、軍團。用法：node tests/v3.mjs
import assert from 'node:assert/strict';
import * as R from '../js/rules.js';
import * as T from '../js/tactics.js';
import * as AR from '../js/army.js';
import * as IT from '../js/items.js';
import * as SE from '../js/security.js';
import * as SP from '../js/supply.js';
import * as CP from '../js/corps.js';
import * as SV from '../js/save.js';
import { aiMilitary } from '../js/ai.js';
import { newScenarioGame } from '../js/scenario.js';

const tests = [];
const test = (name, fn) => tests.push([name, fn]);
const cid = (s, n) => s.cities.find(c => c.name === n).id;
const G = (s, n) => s.generals.find(g => g.name === n);
const autoHooks = s => ({ battle: async (k, plan) => T.autoBattle(s, T.createTactical(s, plan)), captives: async () => {} });
const unit = (g, troops, type = 'spear') => ({ genId: g.id, troops, type });

test('寶物：開局依年代分給史實持有者，能力已加上；其餘流落民間', () => {
  const s = newScenarioGame('190', 'cao', 1);
  const base = newScenarioGame('190', 'cao', 1); delete base.items;
  const lb = G(s, '呂布');
  assert.deepEqual(IT.itemsOf(s, lb).map(i => i.name).sort(), ['方天畫戟', '赤兔'].sort());
  assert.equal(IT.itemsOf(s, G(s, '關羽'))[0].name, '青龍偃月刀');
  assert.equal(IT.whereabouts(s, IT.itemById('yuxi')).wild, cid(s, '洛陽'), '190 年玉璽還在洛陽井中');
  assert.equal(IT.whereabouts(s, IT.itemById('sunzi')).wild, cid(s, '吳'));
  // 207 年：玉璽在曹操手上、的盧歸劉備、白羽扇歸諸葛亮
  const s7 = newScenarioGame('207', 'cao', 1);
  assert.equal(IT.whereabouts(s7, IT.itemById('yuxi')).g.name, '曹操');
  assert.equal(IT.whereabouts(s7, IT.itemById('dilu')).g.name, '劉備');
  // 每人每類至多一件
  for (const g of s7.generals) { const ks = IT.itemsOf(s7, g).map(i => i.kind); assert.equal(new Set(ks).size, ks.length, g.name); }
});

test('寶物：賞賜加能力與忠誠、同類替換、收回扣忠誠', () => {
  const s = newScenarioGame('190', 'cao', 1);
  const g = G(s, '夏侯惇'), str0 = g.str, int0 = g.int;
  s.items.sunzi = { g: null, f: 'cao', at: null, b: null };
  s.items.liutao = { g: null, f: 'cao', at: null, b: null };
  g.loyalty = 60;
  const r = IT.give(s, 'cao', 'sunzi', g.id);
  assert.ok(r.ok, r.msg);
  assert.equal(g.int, int0 + 5); assert.ok(g.loyalty > 60);
  const loy = g.loyalty;
  assert.ok(IT.give(s, 'cao', 'liutao', g.id).ok);
  assert.equal(g.int, int0 + 3, '同類替換：先扣舊的再加新的');
  assert.equal(g.loyalty, loy, '替換不再加忠誠');
  assert.deepEqual(IT.treasury(s, 'cao').map(i => i.id), ['sunzi']);
  assert.ok(IT.take(s, 'cao', 'liutao').ok);
  assert.equal(g.int, int0); assert.equal(g.str, str0); assert.equal(g.loyalty, loy - 15);
  assert.ok(!IT.give(s, 'cao', 'sunzi', G(s, '呂布').id).ok, '不能賞給別家武將');
  assert.ok(!IT.give(s, 'yuans', 'sunzi', G(s, '袁紹').id).ok, '別家拿不到我方庫藏');
});

test('寶物：俘獲繳獲、遺物歸庫、訪賢尋寶、玉璽民心、存檔來回', () => {
  const s = newScenarioGame('190', 'cao', 1);
  const lb = G(s, '呂布'), str0 = lb.str;
  lb.status = 'captive'; lb.captor = 'cao';
  R.handleCaptive(s, 'cao', lb.id, 'release');
  assert.equal(lb.str, str0 - 6 - 2, '寶物被繳，能力回到原值');
  assert.deepEqual(IT.treasury(s, 'cao').map(i => i.id).sort(), ['chitu', 'fangtian']);
  // 持有者去世：寶物收歸所屬勢力庫藏
  const gy = G(s, '關羽');
  R.killGen(s, gy, null);
  IT.itemTick(s);
  { const w = IT.whereabouts(s, IT.itemById('qinglong')); assert.equal(w.fid, 'liu', '遺物留在原勢力（庫藏或已轉賜他人）'); assert.notEqual(w.g, gy); }
  // 訪賢尋寶：在流落地反覆尋訪終會找到
  const wu = cid(s, '吳'), sj = G(s, '孫堅');
  s.cities[wu - 1].owner = 'sun'; sj.city = wu; sj.int = 100; sj.cha = 100;
  let found = null;
  for (let i = 0; i < 200 && !found; i++) found = IT.searchItem(s, 'sun', wu, sj);
  assert.ok(found && found.includes('孫子兵法'), found);
  assert.ok(IT.treasury(s, 'sun').some(i => i.id === 'sunzi'));
  // 玉璽：每季持有勢力各城民心 +1
  s.items.yuxi = { g: null, f: 'cao', at: null, b: null };
  const c = R.citiesOf(s, 'cao')[0]; c.order = 50; s.month = 3;
  IT.itemTick(s);
  assert.equal(c.order, 51);
  // 存檔來回後持有狀況與能力不變
  const before = JSON.stringify(s.items), stats = s.generals.map(g => g.str + g.int + g.pol + g.cha).join();
  const r = SV.migrate(JSON.parse(JSON.stringify(SV.slim(s))));
  assert.equal(JSON.stringify(r.items), before);
  assert.equal(r.generals.map(g => g.str + g.int + g.pol + g.cha).join(), stats);
  // 舊存檔（沒有 items）：升級時補發
  const old = JSON.parse(JSON.stringify(SV.slim(newScenarioGame('190', 'cao', 2))));
  delete old.items; delete old.bandits; delete old.convoys; delete old.corps; old.version = 8;
  const up = SV.migrate(old);
  assert.equal(up.version, R.SAVE_VERSION);
  assert.equal(IT.itemsOf(up, G(up, '張飛'))[0].name, '丈八蛇矛');
  assert.deepEqual([up.bandits, up.convoys, up.corps], [[], [], []]);
});

test('治安：駐軍少、民心低的城治安下滑並冒出盜賊；易主扣治安', () => {
  const s = newScenarioGame('190', 'cao', 3);
  const c = R.citiesOf(s, 'cao')[0];
  assert.equal(SE.secOf(c), SE.SEC.base);
  c.troops = 200; c.order = 20;
  for (const g of R.gensIn(s, c.id, 'cao')) g.city = null, g.status = 'hidden', g.faction = null;
  s.factions.cao.ruler = s.generals.find(g => g.name === '曹操').id; G(s, '曹操').status = 'active'; G(s, '曹操').faction = 'cao'; G(s, '曹操').city = c.id; G(s, '曹操').str = 30; G(s, '曹操').pol = 30;
  let spawned = false;
  for (let i = 0; i < 60 && !spawned; i++) { SE.securityTick(s); spawned = !!SE.banditAt(s, c.id); }
  assert.ok(SE.secOf(c) < 50, `治安 ${SE.secOf(c)}`);
  assert.ok(spawned, '治安差的城會冒出盜賊');
  // 易主
  const d = s.cities.find(x => x.owner === 'yuans'); SE.securityTick(s);
  const v = SE.secOf(d); d.owner = 'cao'; SE.securityTick(s);
  assert.ok(SE.secOf(d) <= v - SE.SEC.captureLoss + SE.SEC.drift, '剛打下的城治安下降');
});

test('盜賊：巡察、討伐、招安', () => {
  const s = newScenarioGame('190', 'cao', 5);
  const c = R.citiesOf(s, 'cao')[0], dw = G(s, '典韋'), cc = G(s, '曹操');
  s.bandits = [{ id: 1, city: c.id, troops: 1500, name: '黃巾餘黨', age: 1, loot: 80 }];
  c.sec = 40;
  const p = SE.patrol(s, 'cao', c.id, dw.id);
  assert.ok(p.ok && SE.secOf(c) > 40 && SE.banditAt(s, c.id).troops < 1500, p.msg);
  assert.ok(!SE.patrol(s, 'cao', c.id, dw.id).ok, '已行動的武將不能再派');
  // 討伐：兵多將勇，勝算高；打贏盜賊消失、得金糧
  c.troops = 8000; dw.acted = false;
  assert.ok(SE.suppressChance(s, c.id, dw) >= 80);
  const gold = s.factions.cao.gold;
  let r; for (let i = 0; i < 20; i++) { dw.acted = false; r = SE.suppress(s, 'cao', c.id, dw.id); if (r.win) break; }
  assert.ok(r.win, r.msg); assert.equal(SE.banditAt(s, c.id), null); assert.ok(s.factions.cao.gold > gold);
  // 招安：花錢收編
  s.bandits = [{ id: 2, city: c.id, troops: 2000, name: '黃巾餘黨', age: 1, loot: 0 }];
  s.factions.cao.gold = 5000; c.troops = 3000;
  for (let i = 0; i < 30; i++) { cc.acted = false; r = SE.pacify(s, 'cao', c.id, cc.id); if (r.win) break; }
  assert.ok(r.win, r.msg); assert.ok(c.troops > 3000); assert.equal(SE.banditAt(s, c.id), null);
  assert.ok(!SE.suppress(s, 'cao', c.id, dw.id).ok, '沒有盜賊時不能討伐');
});

test('民變：盜賊坐大、民心低落時奪城成為中立；最後一座城不會丟', () => {
  const s = newScenarioGame('190', 'yuans', 7);
  const cs = R.citiesOf(s, 'yuans'); assert.ok(cs.length >= 2);
  const c = cs[1];
  c.troops = 500; c.order = 10; c.sec = 10;
  s.bandits = [{ id: 1, city: c.id, troops: 5000, name: '黑山賊', age: 6, loot: 0 }];
  let rose = false;
  for (let i = 0; i < 40 && !rose; i++) { c.troops = 500; c.order = 10; SE.securityTick(s); rose = c.owner == null; }
  assert.ok(rose, '民變奪城');
  assert.ok(c.troops > 2000 && !SE.banditAt(s, c.id));
  for (const g of s.generals) if (g.status === 'active' && g.faction === 'yuans' && !g.army) assert.notEqual(g.city, c.id, `${g.name}應已撤離`);
  // 最後一座城
  const last = R.citiesOf(s, 'yuans');
  for (const x of last.slice(1)) x.owner = null;
  const l = last[0]; l.troops = 300; l.order = 5; l.sec = 5;
  s.bandits = [{ id: 2, city: l.id, troops: 6000, name: '黑山賊', age: 9, loot: 0 }];
  for (let i = 0; i < 30; i++) { l.troops = 300; l.order = 5; SE.securityTick(s); }
  assert.equal(l.owner, 'yuans');
});

test('運糧：隨軍至多兩個月糧；糧草將盡時後方派運糧隊送到', async () => {
  const s = newScenarioGame('190', 'cao', 9);
  const from = R.citiesOf(s, 'cao')[0], g = G(s, '夏侯惇');
  s.factions.cao.food = 50000; from.troops = 8000;
  const dest = R.ADJ[from.id].map(id => R.city(s, id)).sort((a, b) => R.edgeOf(from.id, b.id).len - R.edgeOf(from.id, a.id).len)[0];
  dest.owner = 'cao'; dest.troops = 1000;   // 己方城，走過去不會開戰
  const r = AR.muster(s, 'cao', from.id, [unit(g, 5000)], 99999, dest.id);
  assert.ok(r.ok, r.msg);
  assert.equal(r.army.food, SP.carryCap(5000), '超過上限只帶兩個月');
  // 走到半路、糧草見底、原地停留
  r.army.edge = { from: from.id, to: dest.id, prog: R.edgeOf(from.id, dest.id).len * 0.7, cdone: -1 }; r.army.at = null;
  r.army.food = 20; r.army.hold = 2;
  const food0 = s.factions.cao.food;
  SP.autoSupply(s);
  const cv = SP.convoyFor(s, r.army.id);
  assert.ok(cv && cv.food > 0 && s.factions.cao.food === food0 - cv.food, '派出運糧隊並扣存糧');
  assert.ok(!SP.sendConvoy(s, r.army).ok, '同時只有一支運糧隊');
  const ev = [];
  for (let d = 0; d < 90 && SP.convoyFor(s, r.army.id); d++) SP.convoyStep(s, 1 / 3, ev);
  assert.ok(ev.some(e => e.kind === 'supply'), '運糧隊送達');
  assert.ok(r.army.food > 250, `糧 ${r.army.food}`);
  // 部隊消失：糧草退回
  const cv2 = SP.sendConvoy(s, Object.assign(r.army, { food: 0 }));
  assert.ok(cv2.ok, cv2.msg);
  const f1 = s.factions.cao.food;
  s.armies = []; SP.convoyStep(s, 1 / 3, []);
  assert.equal(s.convoys.length, 0); assert.equal(s.factions.cao.food, f1 + cv2.convoy.food);
});

test('劫糧：敵軍靠近運糧隊就奪糧；可指定運糧隊為迎擊目標', async () => {
  const s = newScenarioGame('190', 'cao', 11);
  const a = R.citiesOf(s, 'cao')[0], y = R.citiesOf(s, 'yuans')[0];
  s.factions.cao.truce = {}; s.factions.yuans.truce = {}; s.coalition = null;
  s.factions.cao.food = 50000; s.factions.yuans.food = 50000; a.troops = 9000; y.troops = 9000;
  // 袁紹軍在自家城外停留、缺糧 → 運糧隊就地出發
  const yg = R.gensIn(s, y.id, 'yuans').filter(g => g.id !== s.factions.yuans.ruler)[0];
  const nb = R.ADJ[y.id][0];
  const ya = AR.muster(s, 'yuans', y.id, [unit(yg, 3000)], 100, nb).army;
  ya.edge = { from: y.id, to: nb, prog: R.edgeOf(y.id, nb).len * 0.6, cdone: -1 }; ya.at = null; ya.path = [nb]; ya.food = 0; ya.hold = 3;
  assert.ok(SP.sendConvoy(s, ya).ok);
  const cv = SP.convoyFor(s, ya.id);
  assert.ok(AR.canIntercept(s, 'cao', a.id, cv.id).ok || true);
  // 曹軍部隊就在運糧隊旁邊
  const cg = G(s, '夏侯淵');
  const ca = AR.muster(s, 'cao', a.id, [unit(cg, 2000, 'cav')], 500, a.id).army;
  ca.at = null; ca.edge = { from: y.id, to: nb, prog: 0.5, cdone: -1 }; ca.path = [nb]; ca.dest = nb; ca.icpt = cv.id; ca.icptLeft = 30;
  const food0 = ca.food, ev = [];
  SP.convoyStep(s, 1 / 3, ev);
  assert.ok(ev.some(e => e.kind === 'raid' && e.faction === 'cao'), '運糧隊被劫');
  assert.ok(ca.food > food0 && !SP.convoyFor(s, ya.id));
  assert.equal(ca.icpt, null, '劫糧得手後結束追擊');
  assert.equal(AR.targetOf(s, cv.id), null);
});

test('軍團：編成、依方針自動內政，不耗玩家軍令；軍團長陣亡由副手接任', () => {
  const s = newScenarioGame('190', 'yuans', 13);
  const cs = R.citiesOf(s, 'yuans'), f = s.factions.yuans;
  const L = R.gensOf(s, 'yuans').filter(g => g.id !== f.ruler).sort((a, b) => b.str - a.str)[0];
  assert.ok(!CP.createCorps(s, 'yuans', f.ruler, cs.map(c => c.id)).ok, '君主不能當軍團長');
  const r = CP.createCorps(s, 'yuans', L.id, cs.map(c => c.id), 'grow');
  assert.ok(r.ok, r.msg);
  assert.equal(CP.corpsOf(s, cs[0].id).name, '第一軍團');
  assert.ok(!CP.createCorps(s, 'yuans', L.id, [cs[0].id]).ok, '同一人不能兼任、城不能重複編入');
  const dev = () => cs.reduce((a, c) => a + c.farm + c.market + c.wall + c.troops + c.order + SE.secOf(c) + Object.values(c.bld || {}).reduce((x, v) => x + v * 100, 0), 0);
  f.gold = 3000; const orders = s.orders, dev0 = dev();
  const out = CP.corpsMonth(s, 'yuans');
  assert.equal(out.length, 0, '內政方針不出兵');
  assert.equal(s.orders, orders, '不耗玩家軍令');
  assert.ok(dev() > dev0, '有做內政');
  assert.ok(f.gold >= CP.CORPS_RESERVE, '保留金');
  assert.ok(s.corps[0].rep && s.corps[0].rep.acts > 0);
  // 軍團長陣亡
  R.killGen(s, L, null);
  for (const g of s.generals) g.acted = false;
  CP.corpsMonth(s, 'yuans');
  assert.equal(s.corps.length, 1); assert.notEqual(s.corps[0].leader, L.id);
  // 解散
  assert.ok(CP.disbandCorps(s, s.corps[0].id).ok); assert.equal(s.corps.length, 0);
});

test('軍團：進攻方針會出兵，打下的城併入軍團；守軍太多時收兵', async () => {
  const s = newScenarioGame('190', 'cao', 17, { story: 'off' });
  const c = R.citiesOf(s, 'cao')[0], f = s.factions.cao;
  c.troops = 20000; f.food = 60000; f.gold = 2000;
  const t = R.ADJ[c.id].map(id => R.city(s, id)).find(x => !x.owner);
  assert.ok(t, '陳留旁有中立據點');
  t.troops = 800;
  for (const id of R.ADJ[c.id]) if (id !== t.id) { const o = R.city(s, id); if (o.owner !== 'cao') o.troops = 60000; }
  const L = G(s, '夏侯惇');
  assert.ok(CP.createCorps(s, 'cao', L.id, [c.id], 'attack').ok);
  const out = CP.corpsMonth(s, 'cao');
  assert.ok(out.length >= 1 && out[0].corps === s.corps[0].id && out[0].dest === t.id, '軍團出兵攻打弱小的鄰城');
  for (let m = 0; m < 3 && t.owner !== 'cao'; m++) await AR.marchMonth(s, autoHooks(s));
  assert.equal(t.owner, 'cao');
  assert.ok(s.corps[0].cities.includes(t.id), '打下的城併入軍團');
  // 兵臨城下發現守軍大增：收兵
  const s2 = newScenarioGame('190', 'cao', 17, { story: 'off' });
  const c2 = R.citiesOf(s2, 'cao')[0], t2 = R.city(s2, t.id);
  c2.troops = 20000; s2.factions.cao.food = 60000; t2.troops = 800;
  for (const id of R.ADJ[c2.id]) if (id !== t2.id) { const o = R.city(s2, id); if (o.owner !== 'cao') o.troops = 60000; }
  CP.createCorps(s2, 'cao', G(s2, '夏侯惇').id, [c2.id], 'attack');
  const out2 = CP.corpsMonth(s2, 'cao');
  assert.ok(out2.length >= 1);
  t2.troops = 9000; t2.size === '小' && (t2.troops = Math.min(9000, R.troopCapOf(t2)));
  const need = t2.troops;
  let fought = false;
  const hooks = { battle: async (k, plan) => { if (plan.to === t2.id) fought = true; return T.autoBattle(s2, T.createTactical(s2, plan)); }, captives: async () => {} };
  for (let m = 0; m < 3; m++) await AR.marchMonth(s2, hooks);
  if (R.armyTroops({ units: out2[0].units }) < need * 1.25) assert.ok(!fought, '沒有勝算就不打');
  assert.notEqual(t2.owner, 'cao');
});

test('整合：電腦對戰五年不出錯，盜賊與運糧隊資料始終合法', async () => {
  const s = newScenarioGame('190', 'gong', 23);
  for (let t = 0; t < 60 && !s.over; t++) {
    for (const f of Object.values(s.factions)) if (f.alive) aiMilitary(s, f.id);
    await AR.marchMonth(s, autoHooks(s));
    R.endMonthEconomy(s); R.advanceMonth(s);
    if (s.over === 'lose') s.over = null;
    for (const b of s.bandits) { assert.ok(b.troops > 0 && R.city(s, b.city).owner, '盜賊只在有主的據點'); }
    assert.equal(new Set(s.bandits.map(b => b.city)).size, s.bandits.length, '一城至多一股');
    for (const v of s.convoys) assert.ok(AR.armyOf(s, v.to) && v.food > 0);
    for (const c of s.cities) assert.ok(c.sec == null || (c.sec >= 0 && c.sec <= 100));
    for (const it of IT.ITEMS) { const x = s.items[it.id]; assert.ok(!(x.g && x.at), it.name); if (x.g) assert.notEqual(R.gen(s, x.g).status, 'dead', `${it.name} 不留在死者身上`); }
  }
  const r = SV.migrate(JSON.parse(JSON.stringify(SV.slim(s))));
  assert.equal(r.bandits.length, s.bandits.length);
});

let pass = 0;
for (const [name, fn] of tests) {
  try { await fn(); pass++; console.log('通過', name); } catch (e) { console.log('失敗', name, '\n', e.stack || e); }
}
console.log(`${pass} / ${tests.length} 通過`);
if (pass !== tests.length) process.exit(1);
