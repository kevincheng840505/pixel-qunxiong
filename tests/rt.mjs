// 即時會戰（規則層）。用法：node tests/rt.mjs
import assert from 'node:assert/strict';
import * as RT from '../js/rtbattle.js';
import * as T from '../js/tactics.js';
import { newScenarioGame } from '../js/scenario.js';

const tests = [];
const test = (name, fn) => tests.push([name, fn]);
const s0 = () => newScenarioGame('190', 'liu', 1);
const G = (s, n) => s.generals.find(g => g.name === n);
const cid = (s, n) => s.cities.find(c => c.name === n).id;
const LIU = ['劉備', '關羽', '張飛', '趙雲', '簡雍'], DONG = ['呂布', '華雄', '張遼', '高順', '李傕'];
const TL = ['spear', 'spear', 'cav', 'cav', 'bow'], TD = ['cav', 'spear', 'cav', 'spear', 'bow'];
function plan(s, A, D, ta, td, seed = 3, extra = {}) {
  return { field: true, terrain: 'P', faction: 'liu', defFaction: 'dong', to: cid(s, '陳留'), seed, name: '平原', ...extra,
    units: A.map((n, i) => ({ genId: G(s, n).id, troops: 5000, type: ta[i] })), defUnits: D.map((n, i) => ({ genId: G(s, n).id, troops: 5000, type: td[i] })) };
}

test('建立：沿用棋盤戰場的部隊，兩軍左右對陣', () => {
  const s = s0(), rb = RT.createRT(s, plan(s, LIU, DONG, TL, TD));
  assert.equal(rb.units.length, 10);
  for (const ru of rb.units) {
    assert.ok(ru.morale > 30 && ru.morale <= 100, ru.name);
    assert.ok(ru.side === 'A' ? ru.x < -30 : ru.x > 30, `${ru.name} ${ru.x}`);
    assert.ok(Math.abs(ru.z) < RT.HALF_Z);
  }
});

test('AI 對打：三分鐘內分出勝負或收兵，結果可交給棋盤結算', () => {
  for (let seed = 1; seed <= 6; seed++) {
    const s = s0(), rb = RT.createRT(s, plan(s, LIU, DONG, TL, TD, seed));
    RT.autoRun(rb);
    assert.ok(rb.over, `seed ${seed} 沒結束`);
    assert.ok(rb.t > 20 && rb.t <= RT.LIMIT + 0.2, `seed ${seed} 歷時 ${rb.t}`);
    const r = RT.settle(rb);
    assert.ok(r.winner === 'A' || r.winner === 'D');
    assert.equal(r.units.length, 10);
    for (const u of r.units) assert.ok(u.troops >= 0 && u.troops <= 5000);
    const loser = r.draw ? null : r.winner === 'A' ? 'D' : 'A';
    if (loser) assert.ok(rb.units.filter(x => x.side === loser).every(x => !RT.fighting(x)), '敗方應全數潰逃或覆沒');
  }
});

test('攻守互換公平：同一批武將對打，攻守勝場相近', () => {
  const w = { A: 0, D: 0 };
  for (let seed = 1; seed <= 12; seed++) { const s = s0(), rb = RT.createRT(s, plan(s, LIU, LIU, TL, TL, seed)); RT.autoRun(rb); if (!rb.draw) w[rb.winner]++; }
  assert.ok(w.A >= 3 && w.D >= 3, JSON.stringify(w));
});

test('側翼與背後受襲：傷害較重', () => {
  const s = s0(), rb = RT.createRT(s, plan(s, ['張飛'], ['高順'], ['cav'], ['spear']));
  const [a, e] = rb.units;
  e.x = 0; e.z = 0; e.face = 0;
  a.x = 10; a.z = 0; assert.equal(RT.aspect(e, a), 0);
  a.x = 0; a.z = 10; assert.equal(RT.aspect(e, a), 1);
  a.x = -10; a.z = 0; assert.equal(RT.aspect(e, a), 2);
});

test('騎兵衝鋒：撞上正面槍陣會吃虧，從背後衝入則重創敵隊', () => {
  const run = (fromBehind) => {
    const s = s0(), rb = RT.createRT(s, plan(s, ['張飛'], ['高順'], ['cav'], ['spear']));
    const [a, e] = rb.units;
    rb.auto.A = rb.auto.D = false;
    for (const t of rb.b.tiles) t.t = 'plain';
    e.x = 0; e.z = 0; e.face = fromBehind ? Math.PI : 0;
    // 騎兵已全速奔馳，下一步就撞上
    a.face = Math.PI; a.x = 0; a.z = 0;
    a.x = e.depth / 2 + a.depth / 2 + 0.7; a.run = 2;
    RT.order(rb, a.id, { k: 'atk', id: e.id }); RT.order(rb, e.id, { k: 'hold' });
    let charged = null;
    for (let i = 0; i < 5 && !charged; i++) { RT.step(rb); charged = rb.ev.find(x => x.k === 'charge'); }
    assert.ok(charged, '應該衝鋒');
    return { a: 5000 - a.troops, e: 5000 - e.troops, braced: charged.braced };
  };
  const front = run(false), back = run(true);
  assert.equal(front.braced, true); assert.equal(back.braced, false);
  assert.ok(back.e > front.e * 1.5, JSON.stringify({ front, back }));
  assert.ok(front.a > back.a, '撞上槍陣的騎兵損失較大');
});

test('必殺：接敵後才能發動，每場一次', () => {
  const s = s0(), rb = RT.createRT(s, plan(s, ['關羽'], ['華雄'], ['spear'], ['spear']));
  const [a, e] = rb.units;
  rb.auto.D = false;
  assert.equal(RT.canSig(rb, a), false);
  e.x = a.x + a.depth / 2 + e.depth / 2 + 0.2; e.z = a.z;
  RT.step(rb);
  assert.ok(a.engaged.length, '已接敵');
  assert.equal(RT.canSig(rb, a), true);
  assert.ok(RT.useSig(rb, a.id));
  assert.ok(rb.ev.some(x => x.k === 'sig' && x.name === '青龍偃月'));
  assert.equal(RT.useSig(rb, a.id), false);
});

test('火計與鼓舞：消耗氣力；鼓舞收攏潰兵', () => {
  const s = s0(), rb = RT.createRT(s, plan(s, ['諸葛亮', '劉備'], ['夏侯惇'], ['bow', 'spear'], ['spear']));
  const [k, l, e] = rb.units;
  k.energy = 100; e.x = k.x + 30; e.z = k.z;
  const r = RT.useTactic(rb, k.id, 'fire', { x: e.x, z: e.z });
  assert.ok(r); assert.equal(k.energy, 70);
  if (r.ok) assert.equal(rb.fires.length, 1);
  l.state = 'rout'; l.troops = 3000; l.x = k.x + 3;
  const r2 = RT.useTactic(rb, k.id, 'rouse');
  assert.ok(r2 && r2.ok); assert.equal(l.state, 'idle');
});

test('撤退判負；伏擊時被伏的一方開場混亂', () => {
  const s = s0(), rb = RT.createRT(s, plan(s, LIU, DONG, TL, TD));
  RT.retreat(rb, 'A');
  assert.ok(rb.over); assert.equal(rb.winner, 'D');
  const s2 = s0(), rb2 = RT.createRT(s2, plan(s2, LIU, DONG, TL, TD, 4, { ambush: true }));
  assert.ok(rb2.units.some(u => u.side === 'D' && u.conf > 0));
});

test('結算寫回棋盤戰場物件：覆沒的部隊兵力歸零', () => {
  const s = s0(), rb = RT.createRT(s, plan(s, LIU, DONG, TL, TD, 2));
  RT.autoRun(rb);
  const r = RT.settle(rb);
  rb.units.forEach((ru, i) => { if (ru.state === 'dead') assert.equal(r.units[i].troops, 0); });
  assert.deepEqual(r, T.result(s, rb.b));
});

let fail = 0;
for (const [name, fn] of tests) {
  try { fn(); console.log('通過', name); } catch (e) { fail++; console.log('失敗', name, '\n ', e.message); }
}
console.log(`${tests.length - fail} / ${tests.length} 通過`);
if (fail) process.exit(1);
