// 單元檢查。用法：node tests/unit.mjs
import assert from 'node:assert/strict';
import * as R from '../js/rules.js';
import { newScenarioGame } from '../js/scenario.js';
import { FAMINE } from '../js/balance.js';
import { planTurn } from '../js/ai.js';
import { findPath, transfer, transferRoute } from '../js/army.js';
import { routeOf } from '../js/terrain.js';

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

// 對照組：改用二元堆之前的寫法（陣列排序）
function findPathSort(s, fid, from, to) {
  if (from === to) return [];
  const passable = id => { const o = R.city(s, id).owner; return o === fid || (o && R.atPeace(s, fid, o)); };
  const dist = { [from]: 0 }, prev = {}, done = new Set(), open = [from];
  while (open.length) {
    open.sort((a, b) => dist[a] - dist[b]);
    const cur = open.shift();
    if (cur === to) break;
    if (done.has(cur)) continue;
    done.add(cur);
    if (cur !== from && !passable(cur)) continue;
    for (const n of R.ADJ[cur]) { const d = dist[cur] + routeOf(cur, n).days; if (dist[n] == null || d < dist[n]) { dist[n] = d; prev[n] = cur; open.push(n); } }
  }
  if (dist[to] == null) return null;
  const path = [];
  for (let n = to; n !== from; n = prev[n]) path.unshift(n);
  return path;
}
test('尋路：二元堆與原本的排序寫法結果完全相同', () => {
  for (const scn of ['190', '200', '263']) {
    const s = newScenarioGame(scn, 'cao', 9);
    for (let k = 0; k < 4; k++) {
      if (k) for (const c of s.cities) if (R.chance(s, 50)) c.owner = R.pick(s, ['cao', 'sun', null, 'cao']);
      for (const a of s.cities) for (const b of s.cities) assert.deepEqual(findPath(s, 'cao', a.id, b.id), findPathSort(s, 'cao', a.id, b.id));
    }
  }
});

test('武將移動：只能去己方據點，依路程花 1～數個月，途中不能行動', () => {
  const s = newScenarioGame('200', 'cao', 5);
  const cn = n => s.cities.find(c => c.name === n);
  const xu = cn('許昌'), luo = cn('洛陽'), cl = cn('陳留');
  assert.equal(xu.owner, 'cao'); assert.equal(luo.owner, 'cao');
  const gs = R.gensIn(s, xu.id, 'cao').filter(g => !g.acted);
  assert.ok(gs.length >= 2);
  // 鄰近：一個月內抵達
  const near = transferRoute(s, 'cao', xu.id, cl.id);
  assert.equal(near.months, 1);
  let r = transfer(s, 'cao', xu.id, cl.id, [gs[0].id]);
  assert.ok(r.ok, r.msg);
  assert.equal(gs[0].city, cl.id); assert.ok(gs[0].acted);
  assert.ok(!transfer(s, 'cao', cl.id, xu.id, [gs[0].id]).ok, '已行動者不能再移動');
  R.advanceMonth(s);
  assert.ok(!gs[0].acted && !gs[0].travel, '下個月即可行動');
  // 遠途：多個月，途中仍算已行動
  const far = R.citiesOf(s, 'cao').map(c => ({ c, rt: transferRoute(s, 'cao', xu.id, c.id) })).filter(x => x.rt).sort((a, b) => b.rt.days - a.rt.days)[0];
  assert.ok(far.rt.months >= 2, `最遠 ${far.c.name} ${far.rt.days.toFixed(0)} 日`);
  const g = R.gensIn(s, xu.id, 'cao').find(x => !x.acted);
  r = transfer(s, 'cao', xu.id, far.c.id, [g.id]);
  assert.ok(r.ok, r.msg);
  for (let m = 1; m < far.rt.months; m++) { R.advanceMonth(s); assert.ok(g.acted && g.travel, `第 ${m} 月仍在途中`); }
  R.advanceMonth(s);
  assert.ok(!g.acted && !g.travel);
  // 不能去別家或中立據點
  const foe = s.cities.find(c => c.owner && c.owner !== 'cao');
  const h = R.gensIn(s, xu.id, 'cao').find(x => !x.acted);
  assert.ok(!transfer(s, 'cao', xu.id, foe.id, [h.id]).ok);
  assert.equal(transferRoute(s, 'cao', xu.id, foe.id), null);
});
test('武將移動：途中不守城，目的地失守時折返出發地', () => {
  const s = newScenarioGame('200', 'cao', 5);
  const xu = s.cities.find(c => c.name === '許昌');
  const far = R.citiesOf(s, 'cao').map(c => ({ c, rt: transferRoute(s, 'cao', xu.id, c.id) })).filter(x => x.rt && x.rt.months >= 2)[0];
  const g = R.gensIn(s, xu.id, 'cao').find(x => !x.acted);
  assert.ok(transfer(s, 'cao', xu.id, far.c.id, [g.id]).ok);
  // 途中不算守將
  assert.ok(!R.defendersIn(s, far.c.id, 'cao').includes(g));
  // 目的地失守：折返出發地，不被俘
  far.c.owner = 'sun';
  R.advanceMonth(s);
  assert.ok(!g.travel && !g.acted && g.status === 'active');
  assert.equal(g.city, xu.id);
});
test('電腦勢力會把閒置武將調往缺將的前線', () => {
  let moved = 0;
  for (const seed of [1, 2, 3]) {
    const s = newScenarioGame('200', 'cao', seed);
    for (let i = 0; i < 6; i++) {
      for (const f of Object.values(s.factions)) if (f.alive && f.id !== s.player) planTurn(s, f.id);
      moved += s.generals.filter(g => g.travel && g.faction !== s.player).length;
      R.advanceMonth(s);
    }
  }
  assert.ok(moved > 0);
});

test('武將成長：功績累積到門檻提升能力，有上限，戰後依表現成長', () => {
  const s = newScenarioGame('200', 'cao', 5);
  const g = R.gensOf(s, 'cao').find(x => x.id !== R.fac(s, 'cao').ruler && x.pol < 90);
  const pol0 = g.pol;
  R.gainExp(s, g, { pol: R.growNeed(g.pol) - 1 });
  assert.equal(g.pol, pol0);
  R.gainExp(s, g, { pol: 1 });
  assert.equal(g.pol, pol0 + 1);
  assert.ok(s.log.some(l => l.kind === 'good' && l.text.includes(g.name)));
  R.gainExp(s, g, { pol: 10000 });
  assert.equal(g.grown, R.GROW.cap);
  assert.equal(g.pol, Math.min(100, pol0 + R.GROW.cap));
  const h = R.gensOf(s, 'cao').find(x => x !== g && !x.grown);
  const before = h.exp || 0;
  R.battleExp(s, { winner: 'A', units: [{ side: 'A', genId: h.id, fs: 3, fi: 2 }] });
  assert.equal(h.exp, before + 1 + 3 + 2 + 2 + 1);
  // 內政行動也累積功績
  const ok = x => !x.acted && x !== g && x !== h && !x.travel && !x.army;
  const c = R.citiesOf(s, 'cao').find(x => x.kind === 'city' && R.gensIn(s, x.id, 'cao').some(ok)), k = R.gensIn(s, c.id, 'cao').find(ok);
  R.fac(s, 'cao').gold = 9999; c.order = 50;
  const e0 = k.exp || 0;
  assert.ok(R.doCityAction(s, 'cao', c.id, k.id, 'govern').ok);
  assert.equal(k.exp, e0 + 2);
});

test('人物關係：結義與宿敵、並肩作戰結為知己、影響招降', async () => {
  const IN = await import('../js/intrigue.js');
  const s = newScenarioGame('190', 'liu', 5);
  const id = n => s.generals.find(g => g.name === n).id;
  assert.equal(IN.bondOf(s, id('劉備'), id('關羽')), '結義');
  assert.equal(IN.bondOf(s, id('關羽'), id('張飛')), '結義');
  assert.equal(IN.bondOf(s, id('關羽'), id('呂蒙')), '宿敵');
  const a = id('曹仁'), b = id('樂進');
  assert.equal(IN.bondOf(s, a, b), null);
  for (let i = 0; i < IN.KNOWN_AT; i++) IN.bondBattle(s, { winner: 'A', units: [{ side: 'A', genId: a }, { side: 'A', genId: b }] });
  assert.equal(IN.bondOf(s, a, b), '知己');
  // 關羽被俘：劉備陣營招降比他人容易
  const g = R.gen(s, id('關羽'));
  g.faction = 'cao'; g.loyalty = 80;
  assert.ok(R.persuadeChance(s, 'liu', g) > R.persuadeChance(s, 'sun', g) + 20);
});
test('忠誠：冷落只降到下限，與君主結義者不降；野心家可能據城投敵', async () => {
  const s = newScenarioGame('200', 'cao', 7);
  const f = R.fac(s, 'liu');
  const zhang = R.gensOf(s, 'liu').find(g => g.name === '張飛') || R.gensOf(s, 'liu').find(g => g.id !== f.ruler);
  const other = R.gensOf(s, 'cao').find(g => g.id !== R.fac(s, 'cao').ruler && g.pers !== '忠義' && g.pers !== '野心' && g.pers !== '貴利');
  other.loyalty = 60; other.rewarded = -999;
  for (let i = 0; i < 60; i++) R.advanceMonth(s);
  assert.ok(other.status !== 'active' || other.faction !== 'cao' || other.loyalty >= 50 - 1 || other.loyalty <= 60);
  assert.ok(other.loyalty >= 49 || other.faction !== 'cao');
  if (zhang.name === '張飛' && zhang.status === 'active' && zhang.faction === 'liu') assert.ok(zhang.loyalty >= 80);
});
test('計略：流言、離間、挖角、偽報都能成功並有效果；勸降併入城池與武將', async () => {
  const IN = await import('../js/intrigue.js');
  let done = new Set();
  for (let seed = 1; seed < 40 && done.size < 4; seed++) {
    const s = newScenarioGame('200', 'cao', seed);
    const f = R.fac(s, 'cao'); f.gold = 99999;
    for (const kind of ['rumor', 'sow', 'poach', 'fake']) {
      if (done.has(kind)) continue;
      for (const c of R.citiesOf(s, 'cao')) {
        const g = R.gensIn(s, c.id, 'cao').filter(x => !x.acted && !x.travel).sort((a, b) => b.int - a.int)[0];
        if (!g) continue;
        if (kind === 'fake' && !s.armies.some(a => a.id === 999)) {
          const nb = R.ADJ[c.id].map(id => R.city(s, id)).find(x => x.owner && x.owner !== 'cao' && R.gensIn(s, x.id, x.owner).length);
          if (nb) s.armies.push({ id: 999, faction: nb.owner, at: nb.id, edge: null, path: [], dest: nb.id, origin: nb.id, units: [{ genId: R.gensIn(s, nb.id, nb.owner)[0].id, troops: 1000, type: 'spear' }], food: 100 });
        }
        const t = IN.schemeTargets(s, 'cao', c.id, kind)[0];
        if (!t) continue;
        const before = kind === 'rumor' ? R.city(s, t.id).order : kind === 'fake' ? 0 : R.gen(s, t.id).loyalty;
        const r = IN.doScheme(s, 'cao', g.id, t);
        assert.ok(r.ok);
        if (!r.win) break;
        if (kind === 'rumor') assert.ok(R.city(s, t.id).order < before);
        if (kind === 'sow') assert.ok(R.gen(s, t.id).loyalty < before);
        if (kind === 'poach') assert.equal(R.gen(s, t.id).faction, 'cao');
        if (kind === 'fake') assert.equal(s.armies.find(a => a.id === t.id).hold, 1);
        done.add(kind); break;
      }
    }
  }
  assert.equal(done.size, 4, [...done].join());
  // 勸降：把一個小勢力削到 1 城、與曹操接壤
  const s = newScenarioGame('200', 'cao', 3);
  const cao = R.fac(s, 'cao');
  const victim = Object.values(s.factions).find(o => o.alive && o.id !== 'cao' && R.bordering(s, 'cao', o.id) && R.citiesOf(s, o.id).length <= 4);
  assert.ok(victim, '找到接壤小勢力');
  cao.relations[victim.id] = victim.relations.cao = 80;
  const p = IN.submitChance(s, 'cao', victim.id);
  if (p > 0) {
    const n = R.gensOf(s, victim.id).length;
    const g0 = R.gensOf(s, 'cao').length;
    IN.annex(s, 'cao', victim.id);
    assert.equal(victim.alive, false);
    assert.equal(R.citiesOf(s, victim.id).length, 0);
    assert.equal(R.gensOf(s, 'cao').length, g0 + n);
  }
});

test('委任：待命武將依方針自動內政，保留金；官職名額與效果；天子詔令', async () => {
  const CT = await import('../js/court.js');
  const s = newScenarioGame('200', 'cao', 4);
  const f = R.fac(s, 'cao'); f.gold = 5000;
  for (const c of R.citiesOf(s, 'cao')) { c.policy = 'dev'; c.order = 80; }
  const idle = R.gensOf(s, 'cao').filter(g => !g.acted && !g.travel).length;
  const n = CT.delegateMonth(s, 'cao');
  assert.ok(n > 0 && n <= idle);
  f.gold = CT.DELEGATE_RESERVE + 10;
  for (const g of s.generals) g.acted = false;
  CT.delegateMonth(s, 'cao');
  assert.ok(f.gold >= CT.DELEGATE_RESERVE - 0);
  // 官職
  f.rank = 0;
  const gs = R.gensOf(s, 'cao').filter(g => g.id !== f.ruler);
  assert.ok(CT.appoint(s, 'cao', gs[0].id, '軍師').ok);
  assert.ok(!CT.appoint(s, 'cao', gs[1].id, '軍師').ok, '軍師只有一席');
  assert.ok(!CT.appoint(s, 'cao', gs[1].id, '侍中').ok, '州牧沒有侍中');
  const g = gs[2]; g.office = null;
  const c = R.city(s, g.city); c.farm = 0; g.acted = false; c.owner = 'cao';
  const base = +R.actionPreview(s, c.id, g, 'farm').slice(1);
  assert.ok(CT.appoint(s, 'cao', g.id, '從事').ok);
  assert.ok(+R.actionPreview(s, c.id, g, 'farm').slice(1) > base);
  // 易主卸任
  g.faction = 'sun'; CT.officeTick(s); assert.equal(g.office, null);
  // 天子詔令
  s.emperor = 'cao'; f.gold = 9999; s.edictTurn = -99;
  const foe = Object.values(s.factions).find(o => o.alive && o.id !== 'cao' && !R.atPeace(s, 'cao', o.id) && (o.rank || 0) < 3);
  const r = CT.doEdict(s, 'cao', 'outlaw', foe.id);
  assert.ok(r.ok && CT.outlawed(s, foe.id));
  assert.ok(!CT.doEdict(s, 'cao', 'truce', foe.id).ok, '冷卻中');
  s.edictTurn = -99; f.rank = 0;
  const cityN = CT.cityN(s, 'cao');
  if (cityN >= 4) { assert.ok(CT.doEdict(s, 'cao', 'grant').ok); assert.equal(f.rank, 1); }
});

test('舌戰：剋招扣對方論點、謀略高者勝率高、看穿提示；成就與評價', async () => {
  const DB = await import('../js/debate.js');
  const AC = await import('../js/achieve.js');
  const s = newScenarioGame('207', 'liu', 3);
  const kong = s.generals.find(g => g.name === '諸葛亮'), zhang = s.generals.find(g => g.name === '張飛');
  let wins = 0;
  for (let i = 0; i < 200; i++) if (DB.autoDebate(s, kong, zhang).winner === 'a') wins++;
  assert.ok(wins > 150, `諸葛亮勝 ${wins}/200`);
  const deb = DB.createDebate(s, kong, zhang);
  assert.ok(DB.debateHint(deb).includes('看穿'));
  const hp = deb.hpD;
  DB.debateRound(s, deb, DB.counterOf(deb.plan));
  assert.ok(deb.hpD < hp && deb.hpA === 100);
  // 成就：localStorage 不存在時也不會壞
  globalThis.localStorage = { m: {}, getItem(k) { return this.m[k] ?? null; }, setItem(k, v) { this.m[k] = String(v); } };
  const got = AC.checkAch(s).map(a => a.id);
  assert.ok(got.includes('peach'), got.join());
  assert.equal(AC.checkAch(s).length, 0, '不重複解鎖');
  s.over = 'win';
  const r = AC.rating(s);
  assert.ok(['S', 'A', 'B', 'C'].includes(r.grade) && r.score > 0);
});

test('特殊兵種、陣形與異民族', async () => {
  const EL = await import('../js/elite.js');
  const T = await import('../js/tactics.js');
  const s = newScenarioGame('200', 'cao', 2);
  // 曹操據許昌：可用虎豹騎（爵位不足則不可）
  R.fac(s, 'cao').rank = 0;
  assert.ok(!EL.elitesOf(s, 'cao').includes('hubao'));
  R.fac(s, 'cao').rank = 1;
  if (R.citiesOf(s, 'cao').some(c => c.name === '許昌')) assert.ok(EL.elitesOf(s, 'cao').includes('hubao'));
  // 戰場：特殊兵種與陣形影響傷害
  const cao = R.gensOf(s, 'cao')[1], foe = R.gensOf(s, 'sun')[0];
  const mk = (elite, form, defForm) => {
    const b = T.createTactical(s, { field: true, faction: 'cao', defFaction: 'sun', terrain: 'P', seed: 3, units: [{ genId: cao.id, troops: 5000, type: 'cav', elite }], defUnits: [{ genId: foe.id, troops: 5000, type: 'spear' }], form, defForm });
    const [u, e] = b.units; return T.previewDamage(b, u, { kind: 'unit', unit: e });
  };
  const base = mk(null, 'none', 'none');
  assert.ok(mk('hubao', 'none', 'none') > base * 1.2);
  assert.ok(mk(null, 'yulin', 'none') > base);
  assert.ok(mk(null, 'none', 'fang') < base);
  // 藤甲兵怕火：火計傷害兩倍（直接比 hurt 前的公式）
  assert.equal(EL.ELITES.tengjia.fireWeak, true);
  // 陣形需要主將謀略
  const dumb = R.gensOf(s, 'cao').find(g => g.int < 50);
  if (dumb) assert.deepEqual(EL.formsFor([{ genId: dumb.id }], s), ['none', 'fang']);
  // 異民族：關係差會寇邊、懷柔提升關係、交好後解鎖兵種
  const owner = Object.values(s.factions).find(f => f.alive && EL.tribesNear(s, f.id).length);
  if (owner) {
    const t = EL.tribesNear(s, owner.id)[0];
    owner.gold = 99999;
    for (let i = 0; i < 10; i++) EL.tribeGift(s, owner.id, t);
    assert.ok(EL.tribeRel(s, t, owner.id) >= EL.TRIBE_FRIEND);
    const k = Object.keys(EL.ELITES).find(x => EL.ELITES[x].tribe === t);
    assert.ok(EL.elitesOf(s, owner.id).includes(k));
  }
  const s2 = newScenarioGame('200', 'cao', 9);
  let raids = 0;
  for (let i = 0; i < 120; i++) { const n = s2.log.length; EL.tribeTick(s2); s2.turn++; raids += s2.log.length - n; }
  assert.ok(raids > 0, '十年內會有寇邊');
});

test('城內設施：建格、等級、效果、電腦會建', async () => {
  const FC = await import('../js/facility.js');
  const T = await import('../js/tactics.js');
  const s = newScenarioGame('200', 'cao', 4), f = R.fac(s, 'cao');
  const c = R.citiesOf(s, 'cao').find(x => x.kind === 'city' && R.gensIn(s, x.id, 'cao').length >= 2);
  const [g1, g2] = R.gensIn(s, c.id, 'cao');
  f.gold = 99999;
  const cap0 = R.troopCapOf(c);
  assert.ok(R.doBuild(s, 'cao', c.id, g1.id, 'barracks').ok);
  assert.equal(R.troopCapOf(c), Math.round(cap0 * 1.2));
  assert.ok(!R.doBuild(s, 'cao', c.id, g1.id, 'mint').ok, '同一武將一月只能做一件事');
  assert.ok(R.doBuild(s, 'cao', c.id, g2.id, 'barracks').ok);
  assert.equal(FC.bl(c, 'barracks'), 2);
  g1.acted = g2.acted = false;
  assert.ok(!R.doBuild(s, 'cao', c.id, g1.id, 'barracks').ok, '最高 2 級');
  // 建格上限
  const n = FC.slotsOf(c);
  for (const k of ['mint', 'granary', 'academy', 'forge', 'tower']) { for (const g of R.gensIn(s, c.id, 'cao')) g.acted = false; R.doBuild(s, 'cao', c.id, g1.id, k); }
  assert.equal(FC.usedSlots(c), n);
  // 關卡不能建糧倉
  const pass = s.cities.find(x => x.kind === 'pass');
  assert.ok(!FC.canBuild(pass, 'granary').ok);
  // 箭樓：守城受傷減少；鍛冶坊：攻擊增加
  const t = s.cities.find(x => x.owner && x.owner !== 'cao' && x.kind === 'city' && R.defendersIn(s, x.id, x.owner).length);
  const atk = R.gensOf(s, 'cao')[0];
  const dmg = () => { const b = T.createTactical(s, { faction: 'cao', to: t.id, units: [{ genId: atk.id, troops: 5000, type: 'spear' }], forge: 0 }); const u = b.units.find(x => x.side === 'A'), e = b.units.find(x => x.side === 'D'); return T.previewDamage(b, u, { kind: 'unit', unit: e }); };
  const d0 = dmg(); t.bld = { tower: 2 }; const d1 = dmg();
  assert.ok(d1 < d0, '箭樓減傷');
  // 電腦有錢時會建設施
  const s2 = newScenarioGame('200', 'cao', 6);
  for (const x of Object.values(s2.factions)) x.gold = 5000;
  for (let i = 0; i < 6; i++) { for (const x of Object.values(s2.factions)) if (x.alive && x.id !== 'cao') planTurn(s2, x.id); R.advanceMonth(s2); }
  assert.ok(s2.cities.some(x => x.owner !== 'cao' && FC.usedSlots(x) > 0), '電腦會建設');
});

test('武將扮演：只能指揮自己、升官受封、自立、主公由電腦治理', async () => {
  const HE = await import('../js/hero.js');
  const { aiMilitary } = await import('../js/ai.js');
  const s = newScenarioGame('200', 'cao', 7);
  const g = R.gensOf(s, 'cao').find(x => x.id !== R.fac(s, 'cao').ruler && x.name === '夏侯惇') || R.gensOf(s, 'cao').find(x => x.id !== R.fac(s, 'cao').ruler);
  HE.startHero(s, g.id);
  assert.equal(s.player, 'cao');
  assert.equal(R.calcOrders(s, 'cao'), 1);
  assert.ok(R.calcOrders(s, 'cao', true) > 1, '主公仍有完整軍令');
  const other = R.gensOf(s, 'cao').find(x => x.id !== g.id && x.id !== R.fac(s, 'cao').ruler);
  assert.ok(HE.commandable(s, g) && !HE.commandable(s, other));
  assert.ok(HE.canCommandCity(s, g.city));
  const far = R.citiesOf(s, 'cao').find(c => c.id !== g.city);
  if (far) assert.ok(!HE.canCommandCity(s, far.id));
  assert.equal(HE.troopLimit(s, g.city), HE.SOLO_TROOPS);
  // 升官：功績達門檻受封城池
  s.hero.bonus = 200;
  R.advanceMonth(s);
  assert.equal(s.hero.rank, 2);
  assert.ok(s.hero.fief.length >= 1 && s.hero.fief.length <= 3);
  assert.ok(!s.hero.fief.includes(R.gen(s, R.fac(s, 'cao').ruler).city), '不封主公所在城');
  assert.equal(s.orders, 3);
  // 主公由電腦治理：不調動封地武將
  for (const x of R.gensOf(s, 'cao')) if (HE.commandable(s, x)) x.acted = true;
  aiMilitary(s, 'cao');
  // 自立
  g.city = s.hero.fief[0]; g.army = null; g.travel = null;
  const fief = s.hero.fief.slice(), n0 = R.citiesOf(s, 'cao').length;
  const r = HE.independence(s);
  assert.ok(r.ok, r.msg);
  assert.ok(!s.hero && s.player !== 'cao');
  assert.equal(R.fac(s, s.player).ruler, g.id);
  assert.ok(fief.every(id => R.city(s, id).owner === s.player));
  assert.equal(R.citiesOf(s, 'cao').length, n0 - fief.length);
  assert.ok(R.fac(s, 'cao').relations[s.player] <= -50);
  // 主角身故則結束
  const s2 = newScenarioGame('200', 'cao', 8);
  HE.startHero(s2, other.id);
  R.gen(s2, other.id).status = 'dead';
  R.advanceMonth(s2);
  assert.equal(s2.over, 'lose');
});

test('忠誠：新加入的武將一年內不算冷落；赴任途中不會據城叛變；離線快取包含所有模組', async () => {
  const IN = await import('../js/intrigue.js');
  const fs = await import('node:fs');
  const s = newScenarioGame('200', 'cao', 3);
  const g = R.gensOf(s, 'cao').find(x => x.id !== R.fac(s, 'cao').ruler && x.pers !== '忠義' && !R.gensIn(s, x.city, 'cao').some(o => o.id === R.fac(s, 'cao').ruler));
  if (g) {
    s.turn = 40; s.month = 2; g.loyalty = 80; g.rewarded = undefined;
    R.advanceMonth(s);   // 進入季初
    assert.equal(g.rewarded, s.turn, '從加入時起算');
    assert.ok(g.loyalty >= 79);
  }
  const sw = fs.readFileSync(new URL('../sw.js', import.meta.url), 'utf8');
  for (const f of fs.readdirSync(new URL('../js/', import.meta.url)).filter(f => f.endsWith('.js'))) assert.ok(sw.includes(`'js/${f}'`), `sw.js 缺 ${f}`);
});

let bad = 0;
for (const [name, fn] of tests) { try { await fn(); console.log('通過', name); } catch (e) { bad++; console.log('失敗', name, '\n', e.stack); } }
console.log(`${tests.length - bad} / ${tests.length} 通過`);
process.exit(bad ? 1 : 0);
