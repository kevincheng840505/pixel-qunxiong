// 單挑引擎測試：氣力值、重擊、性格傾向與看穿。用法：node tests/duel.mjs
import assert from 'node:assert/strict';
import { createDuel, duelRound, autoDuel, DUEL_MOVES, DUEL_HEAVY, QI_MAX, duelTendency, duelHint } from '../js/battle.js';

let passed = 0, failed = 0;
const test = (name, fn) => {
  try { fn(); passed++; console.log(`  ✓ ${name}`); } catch (e) { failed++; console.log(`  ✗ ${name}\n    ${e.message}`); }
};
const man = (name, str = 80, int = 60, trait = null) => ({ name, str, int, trait });
const fresh = (seed = 1, a = man('甲'), d = man('乙')) => { const s = { rng: seed }; return { s, d: createDuel(s, a, d) }; };
// 以指定的雙方招式打一合，回傳 [甲氣力, 乙氣力]
const qiAfter = (mine, theirs) => { const x = fresh(); duelRound(x.s, x.d, mine, theirs); return [x.d.qiA, x.d.qiD]; };
const avg = (n, fn) => { let t = 0; for (let i = 1; i <= n; i++) t += fn(i); return t / n; };

console.log('氣力值');
test('開場雙方氣力為 0', () => { const { d } = fresh(); assert.deepEqual([d.qiA, d.qiD], [0, 0]); });
test('守勝攻：守方 +40，敗方不得氣', () => { assert.deepEqual(qiAfter('def', 'atk'), [40, 0]); assert.deepEqual(qiAfter('atk', 'def'), [0, 40]); });
test('攻勝奇：攻方 +35，敗方不得氣', () => { assert.deepEqual(qiAfter('atk', 'trick'), [35, 0]); assert.deepEqual(qiAfter('trick', 'atk'), [0, 35]); });
test('守被奇破：雙方都不得氣', () => { assert.deepEqual(qiAfter('def', 'trick'), [0, 0]); assert.deepEqual(qiAfter('trick', 'def'), [0, 0]); });
test('同守：雙方各 +40', () => assert.deepEqual(qiAfter('def', 'def'), [40, 40]));
test('同攻、同奇：不得氣', () => { assert.deepEqual(qiAfter('atk', 'atk'), [0, 0]); assert.deepEqual(qiAfter('trick', 'trick'), [0, 0]); });
test('任何三次成功都能集滿，兩次不行，且氣力封頂', () => {
  for (const seq of [['def', 'def', 'def'], ['def', 'def', 'atk'], ['def', 'atk', 'atk'], ['atk', 'atk', 'atk']]) {
    const { s, d } = fresh();
    seq.forEach((m, i) => {
      d.hpA = d.hpD = 100;
      duelRound(s, d, m, m === 'def' ? 'atk' : 'trick');
      assert.equal(d.qiA >= QI_MAX, i === 2, `${seq} 第 ${i + 1} 合 氣力 ${d.qiA}`);
    });
    assert.equal(d.qiA, QI_MAX);
    assert.equal(d.over, false);
    duelRound(s, d, DUEL_HEAVY, 'atk');
    assert.equal(d.round, 4);
    assert.equal(d.last.mine, DUEL_HEAVY);
  }
});

console.log('重擊');
test('氣力未滿不能重擊，也不算一合', () => {
  const { s, d } = fresh(); d.qiA = QI_MAX - 1;
  duelRound(s, d, DUEL_HEAVY, 'atk');
  assert.deepEqual([d.round, d.hpA, d.hpD, d.qiA], [0, 100, 100, QI_MAX - 1]);
});
test('重擊必中任何招式、耗盡氣力、自己不受傷，對手不得氣', () => {
  for (const m of Object.keys(DUEL_MOVES)) {
    const { s, d } = fresh(); d.qiA = QI_MAX;
    duelRound(s, d, DUEL_HEAVY, m);
    assert.equal(d.qiA, 0); assert.equal(d.qiD, 0); assert.equal(d.hpA, 100); assert.ok(d.hpD < 100);
  }
});
test('對手重擊同理', () => {
  const { s, d } = fresh(); d.qiD = QI_MAX;
  duelRound(s, d, 'def', DUEL_HEAVY);
  assert.deepEqual([d.qiA, d.qiD, d.hpD], [0, 0, 100]); assert.ok(d.hpA < 100);
});
test('雙方同時重擊：都受重傷、氣力都歸零', () => {
  const { s, d } = fresh(); d.qiA = d.qiD = QI_MAX;
  duelRound(s, d, DUEL_HEAVY, DUEL_HEAVY);
  assert.deepEqual([d.qiA, d.qiD], [0, 0]); assert.ok(d.hpA <= 70 && d.hpD <= 70);
});
test('重擊傷害約為普通勝招的兩倍', () => {
  const hit = avg(2000, i => { const { s, d } = fresh(i); duelRound(s, d, 'def', 'atk'); return 100 - d.hpD; });
  const heavy = avg(2000, i => { const { s, d } = fresh(i); d.qiA = QI_MAX; duelRound(s, d, DUEL_HEAVY, 'atk'); return 100 - d.hpD; });
  assert.ok(heavy / hit > 1.9 && heavy / hit < 2.1, `${heavy} / ${hit}`);
});
test('對手氣滿必出重擊', () => {
  for (let i = 1; i <= 50; i++) { const { s, d } = fresh(i); d.qiD = QI_MAX; duelRound(s, d, 'atk'); assert.equal(d.last.theirs, DUEL_HEAVY); }
});
test('自動單挑：六合內必分曉，且打得出重擊（傷害超過普通勝招上限）', () => {
  let heavy = 0;
  for (let i = 1; i <= 2000; i++) {
    const d = autoDuel({ rng: i }, man('甲'), man('乙'));
    assert.ok(d.over && d.round <= 6);
    if (d.last.mine === DUEL_HEAVY) heavy++;
  }
  assert.ok(heavy > 20, `僅 ${heavy} 場以甲方重擊收尾`);
});

console.log('性格傾向');
const top = w => Object.keys(w).sort((x, y) => w[y] - w[x])[0];
test('猛將好攻、謀士好奇、平庸者好守', () => {
  assert.equal(top(duelTendency(man('猛', 95, 40))), 'atk');
  assert.equal(top(duelTendency(man('謀', 40, 95))), 'trick');
  assert.equal(top(duelTendency(man('慎', 55, 55))), 'def');
});
test('天賦改變傾向', () => {
  const share = (w, k) => w[k] / (w.atk + w.def + w.trick), base = duelTendency(man('x', 75, 75));
  for (const [tr, k] of [['突擊', 'atk'], ['神射', 'trick'], ['鬼謀', 'trick'], ['鐵壁', 'def'], ['善守', 'def'], ['仁德', 'def']])
    assert.ok(share(duelTendency(man('x', 75, 75, tr)), k) > share(base, k), tr);
});
test('傾向不超過 45%，三招都有機會出', () => {
  for (const str of [1, 50, 100]) for (const int of [1, 50, 100]) for (const tr of [null, '突擊', '鬼謀', '善守']) {
    const w = duelTendency(man('x', str, int, tr)), tot = w.atk + w.def + w.trick;
    for (const k in w) assert.ok(w[k] / tot <= 0.4501 && w[k] / tot > 0.1, `${str}/${int}/${tr} ${JSON.stringify(w)}`);
  }
});
test('對手實際出招依傾向', () => {
  for (const g of [man('猛', 95, 40, '突擊'), man('謀', 40, 95, '鬼謀'), man('慎', 70, 60, '善守')]) {
    const w = duelTendency(g), tot = w.atk + w.def + w.trick, n = { atk: 0, def: 0, trick: 0 };
    for (let i = 1; i <= 6000; i++) { const { s, d } = fresh(i, man('甲'), g); duelRound(s, d, 'atk'); n[d.last.theirs]++; }
    for (const k in n) assert.ok(Math.abs(n[k] / 6000 - w[k] / tot) < 0.03, `${g.name} ${k} ${n[k] / 6000} vs ${w[k] / tot}`);
  }
});
test('自動單挑甲方也依自己的傾向出招', () => {
  const n = { atk: 0, def: 0, trick: 0 };
  for (let i = 1; i <= 4000; i++) { const d = autoDuel({ rng: i }, man('猛', 95, 40, '突擊'), man('乙')); if (n[d.last.mine] != null) n[d.last.mine]++; }
  assert.ok(n.atk > 1.3 * n.trick && n.atk > 1.3 * n.def, JSON.stringify(n));
});
test('臨時人物（無天賦）可以單挑', () => assert.ok(autoDuel({ rng: 7 }, { name: '劉關張', str: 102, int: 72, pseudo: true }, man('呂布', 100, 30, '突擊')).over));

console.log('看穿對手');
const hintFor = (aInt, qiD = 0, aStr = 80) => { const { s, d } = fresh(1, man('甲', aStr, aInt), man('乙', 95, 60, '突擊')); d.qiD = qiD; return duelHint(s, d); };
test('謀高 5 以上看穿最可能的一招', () => { for (const i of [65, 90]) assert.match(hintFor(i), /最可能出「攻」/); });
test('看穿只看謀，不看勇', () => { assert.match(hintFor(65, 0, 1), /最可能出「攻」/); assert.doesNotMatch(hintFor(64, 0, 100), /最可能出/); });
test('謀相近（差不到 5）只有模糊提示', () => { for (const i of [56, 60, 64]) { const h = hintFor(i); assert.ok(h); assert.doesNotMatch(h, /「攻」|最可能出/); } });
test('謀低 5 以上沒有提示', () => { assert.equal(hintFor(55), null); assert.equal(hintFor(30), null); });
test('看穿時對手氣滿，提示重擊', () => assert.match(hintFor(80, QI_MAX), /「重擊」/));
test('提示的招就是傾向最高的招', () => {
  for (const g of [man('猛', 95, 40), man('謀', 40, 90, '鬼謀'), man('慎', 55, 55)]) {
    const { s, d } = fresh(1, man('甲', 50, 100), g);
    assert.match(duelHint(s, d), new RegExp(`最可能出「${DUEL_MOVES[top(duelTendency(g))]}」`));
  }
});

console.log(`通過 ${passed}，失敗 ${failed}`);
process.exit(failed ? 1 : 0);
