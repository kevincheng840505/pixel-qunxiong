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

// ---------- 攻城 ----------
function siegePlan(s, A, ta, troops = 6000, seed = 3, city = '陳留') {
  return { faction: 'liu', to: cid(s, city), seed, units: A.map((n, i) => ({ genId: G(s, n).id, troops, type: ta[i] })) };
}
const run = (rb, sec) => { const end = rb.t + sec; while (!rb.over && rb.t < end) RT.step(rb); };
const hold = (rb, side) => { rb.auto[side] = false; for (const ru of RT.live(rb, side)) RT.order(rb, ru.id, { k: 'hold' }); };

test('攻城建立：守軍在牆上或城內，騎兵不上牆，時限四分鐘', () => {
  const s = s0(), rb = RT.createRT(s, siegePlan(s, LIU, TL));
  assert.ok(rb.siege); assert.equal(rb.limit, RT.SIEGE_LIMIT);
  assert.ok(rb.gates.length >= 1 && rb.keep.x > RT.WALL.x1);
  for (const ru of rb.units) {
    if (ru.side === 'A') { assert.equal(ru.zone, 'out'); assert.ok(ru.x < RT.WALL.x0); continue; }
    assert.ok(ru.zone === 'wall' || ru.zone === 'in', ru.name);
    if (ru.type === 'cav') assert.equal(ru.zone, 'in');
  }
  assert.ok(rb.units.some(u => u.side === 'D' && u.zone === 'wall'));
});

test('城牆擋路：城門未破時騎兵進不了城', () => {
  const s = s0(), rb = RT.createRT(s, siegePlan(s, ['關羽'], ['cav']));
  hold(rb, 'D'); rb.auto.A = false;
  const a = RT.live(rb, 'A')[0];
  RT.order(rb, a.id, { k: 'move', x: rb.keep.x, z: rb.keep.z });
  // 騎兵會去撞門（比衝車慢得多）；門還沒破之前，一步都進不了城
  const g = rb.gates[0];
  for (let i = 0; i < 400 && !RT.gateOpen(rb, g); i++) { RT.step(rb); assert.equal(a.zone, 'out'); assert.ok(a.x < RT.WALL.x0, `x ${a.x}`); }
});

test('衝車撞破城門後，部隊可以從城門進城', () => {
  const s = s0(), rb = RT.createRT(s, siegePlan(s, ['劉備', '關羽'], ['siege', 'cav'], 8000));
  for (const ru of RT.live(rb, 'D')) { ru.troops = 1; ru.morale = 100; }
  hold(rb, 'D'); rb.auto.A = false;
  const [ram, cav] = RT.live(rb, 'A'), g = rb.gates[0], hp0 = rb.b.gateHp[g.k];
  RT.order(rb, ram.id, { k: 'move', x: rb.keep.x, z: g.z });
  run(rb, 50);
  assert.ok(rb.b.gateHp[g.k] < hp0, '城門應受損');
  run(rb, 100);
  assert.ok(RT.gateOpen(rb, g), `城門應被攻破 ${rb.b.gateHp[g.k]}`);
  RT.order(rb, cav.id, { k: 'move', x: rb.keep.x, z: rb.keep.z });
  run(rb, 40);
  assert.ok(cav.zone === 'in' || rb.over, `騎兵應進城 ${cav.zone} ${cav.x}`);
});

test('雲梯：槍兵貼牆攀城，登上城頭', () => {
  const s = s0(), rb = RT.createRT(s, siegePlan(s, ['趙雲'], ['spear'], 8000));
  for (const ru of RT.live(rb, 'D')) { ru.troops = Math.min(ru.troops, 300); }
  hold(rb, 'D'); rb.auto.A = false;
  const a = RT.live(rb, 'A')[0];
  const far = rb.gates.reduce((z, g) => (Math.abs(g.z) > Math.abs(z) ? g.z : z), 0) > 0 ? -20 : 20;
  RT.order(rb, a.id, { k: 'move', x: rb.keep.x, z: far });
  let ladder = false, scaled = false;
  const end = rb.t + 90;
  while (!rb.over && rb.t < end && !scaled) { RT.step(rb); for (const e of rb.ev) { if (e.k === 'ladder') ladder = true; if (e.k === 'scaled') scaled = true; } rb.ev.length = 0; }
  assert.ok(ladder, '應架雲梯'); assert.ok(scaled, '應登上城頭'); assert.ok(a.zone === 'wall' || a.zone === 'in');
});

test('落石：只有牆上的守軍能用，砸中牆下的敵軍', () => {
  const s = s0(), rb = RT.createRT(s, siegePlan(s, ['趙雲'], ['spear'], 8000));
  hold(rb, 'D'); rb.auto.A = false;
  const w = RT.live(rb, 'D').find(u => u.zone === 'wall'), inner = RT.live(rb, 'D').find(u => u.zone === 'in'), a = RT.live(rb, 'A')[0];
  w.energy = inner && (inner.energy = 100) && 100 || 100;
  assert.ok(RT.canTactic(rb, w, 'rocks')); if (inner) assert.ok(!RT.canTactic(rb, inner, 'rocks'));
  assert.ok(!RT.canTactic(rb, a, 'rocks'));
  a.x = RT.WALL.x0 - 3; a.z = w.z; const t0 = a.troops;
  assert.ok(RT.useTactic(rb, w.id, 'rocks').ok);
  assert.ok(a.troops < t0, '牆下的敵軍應受損');
});

test('攻城 AI 對打：兵多才攻得下；守到日落算守方勝，不是平手', () => {
  const w = { big: 0, even: 0 };
  for (let seed = 1; seed <= 4; seed++) {
    const s = s0(), rb = RT.createRT(s, siegePlan(s, LIU, ['spear', 'cav', 'siege', 'spear', 'bow'], 6000, seed));
    RT.autoRun(rb); assert.ok(rb.over); if (rb.winner === 'A') w.big++;
    const r = RT.settle(rb); assert.deepEqual(r, T.result(s, rb.b));
    const s2 = s0(), rb2 = RT.createRT(s2, siegePlan(s2, LIU, ['spear', 'cav', 'siege', 'spear', 'bow'], 1800, seed));
    RT.autoRun(rb2); assert.ok(rb2.over); if (rb2.winner === 'A') w.even++;
  }
  assert.ok(w.big >= 3 && w.even <= 1, JSON.stringify(w));
  const s = s0(), rb = RT.createRT(s, siegePlan(s, LIU, TL));
  hold(rb, 'A'); hold(rb, 'D');
  run(rb, RT.SIEGE_LIMIT + 1);
  assert.ok(rb.over); assert.equal(rb.winner, 'D'); assert.ok(!rb.draw); assert.ok(rb.t >= RT.SIEGE_LIMIT - 0.2);
});

test('攻城：登上城頭的攻方潰散時，退回牆外逃走', () => {
  const s = s0(), rb = RT.createRT(s, siegePlan(s, ['趙雲', '關羽'], ['spear', 'cav'], 8000));
  hold(rb, 'D'); hold(rb, 'A');
  for (const ru of RT.live(rb, 'D')) ru.z += 30;
  const a = RT.live(rb, 'A')[0];
  a.zone = 'wall'; a.x = RT.WALL.xc; a.z = -30;
  a.morale = 0; a.state = 'rout'; a.order = { k: 'flee' };
  run(rb, 30);
  assert.equal(a.zone, 'out'); assert.ok(a.x < RT.WALL.x0 - 5 || a.state === 'gone', `x ${a.x} ${a.state}`);
});

// ---------- 水戰 ----------
function waterPlan(s, ta, td, seed = 3) { return plan(s, LIU, DONG, ta, td, seed, { water: true, terrain: 'R', name: '長江' }); }

test('水戰：戰船只在江面上，順風船快', () => {
  const s = s0(), rb = RT.createRT(s, waterPlan(s, ['spear', 'cav', 'siege', 'spear', 'bow'], ['spear', 'cav', 'bow', 'spear', 'bow']));
  assert.ok(rb.water && rb.wind);
  RT.autoRun(rb);
  for (const ru of rb.units) if (ru.state !== 'gone') assert.ok(ru.x >= RT.RIVER.x0 - 0.01 && ru.x <= RT.RIVER.x1 + 0.01, `${ru.name} 上岸了 ${ru.x}`);
  assert.deepEqual(RT.settle(rb), T.result(s, rb.b));
  const go = dir => { const s2 = s0(), r2 = RT.createRT(s2, waterPlan(s2, TL, TD)); r2.auto.A = r2.auto.D = false; const a = r2.units[0]; a.x = 0; a.face = dir > 0 ? 0 : Math.PI; RT.order(r2, a.id, { k: 'move', x: a.x + dir * 30, z: a.z }); const x0 = a.x; for (let i = 0; i < 40; i++) RT.step(r2); return { d: Math.abs(a.x - x0), w: r2.wind.dir }; };
  const f = go(1), b = go(-1);
  assert.ok(f.w > 0 ? f.d > b.d : b.d > f.d, JSON.stringify({ f, b }));
});

test('水戰：火船撞上敵船就起火；艨艟全速撞擊重創敵船', () => {
  const s = s0(), rb = RT.createRT(s, waterPlan(s, ['siege', 'spear', 'bow', 'bow', 'bow'], TD));
  rb.auto.A = rb.auto.D = false;
  const [fs, ram] = rb.units, e = rb.units.find(u => u.side === 'D');
  RT.order(rb, fs.id, { k: 'atk', id: e.id });
  let fireship = false, rammed = false;
  for (let i = 0; i < 900 && !fireship; i++) { RT.step(rb); if (rb.ev.some(x => x.k === 'fireship')) fireship = true; rb.ev.length = 0; }
  assert.ok(fireship, '火船應撞上'); assert.ok(rb.fires.length > 0, '應起火');
  const e2 = rb.units.filter(u => u.side === 'D')[1];
  RT.order(rb, ram.id, { k: 'atk', id: e2.id });
  for (let i = 0; i < 900 && !rammed; i++) { RT.step(rb); if (rb.ev.some(x => x.k === 'charge' && x.ram && x.id === ram.id)) rammed = true; rb.ev.length = 0; }
  assert.ok(rammed, '艨艟應撞擊');
});

test('水戰：點在岸上的目的地，船開到江邊就停，照樣放箭', () => {
  const s = s0(), rb = RT.createRT(s, waterPlan(s, ['bow', 'bow', 'bow', 'bow', 'bow'], TD));
  rb.auto.A = rb.auto.D = false;
  const a = rb.units[0];
  RT.order(rb, a.id, { k: 'move', x: -60, z: a.z });
  for (let i = 0; i < 150; i++) RT.step(rb);
  assert.equal(a.order.k, 'hold'); assert.ok(!a.moving);
});

test('玩家沒下令：我軍部隊自己找敵人打，野戰、攻城、水戰都能打完', () => {
  const runs = [
    ['野戰', s => RT.createRT(s, plan(s, LIU, DONG, TL, TD, 4))],
    ['攻城', s => RT.createRT(s, siegePlan(s, LIU, ['spear', 'spear', 'siege', 'bow', 'bow'], 9000))],
    ['水戰', s => RT.createRT(s, waterPlan(s, ['spear', 'cav', 'siege', 'bow', 'bow'], TD))],
  ];
  for (const [name, mk] of runs) {
    const s = s0(), rb = mk(s);
    rb.auto.A = false; rb.free.A = true;
    let hits = 0;
    for (let i = 0; i < (rb.limit || RT.LIMIT) * 10 + 5 && !rb.over; i++) { RT.step(rb); hits += rb.ev.filter(e => e.k === 'volley' || e.k === 'charge').length; rb.ev.length = 0; }
    const lostD = rb.units.filter(u => u.side === 'D').reduce((a, u) => a + (u.max - u.troops), 0);
    assert.ok(rb.over, `${name}沒打完`);
    assert.ok(lostD > 1500, `${name}：我軍沒有主動進攻（敵損 ${Math.round(lostD)}）`);
  }
});

test('玩家下令固守的部隊不會被 AI 拉走；命令完成後才回到自主', () => {
  const s = s0(), rb = RT.createRT(s, plan(s, LIU, DONG, TL, TD, 4));
  rb.auto.A = false; rb.free.A = true;
  const [h, m] = rb.units.filter(u => u.side === 'A');
  RT.command(rb, h.id, { k: 'hold' });
  RT.command(rb, m.id, { k: 'move', x: m.x, z: m.z + 20 });
  assert.ok(!RT.isFree(h) && !RT.isFree(m));
  for (let i = 0; i < 80; i++) RT.step(rb);
  assert.ok(h.order.k === 'hold' && h.order.manual && h.hold, '固守的部隊不該被 AI 改令');
  assert.ok(!RT.isFree(m), '走到定點後守住位置，不馬上被 AI 拉走');
  RT.release(rb, m.id); assert.ok(RT.isFree(m));
});

let fail = 0;
for (const [name, fn] of tests) {
  try { fn(); console.log('通過', name); } catch (e) { fail++; console.log('失敗', name, '\n ', e.message); }
}
console.log(`${tests.length - fail} / ${tests.length} 通過`);
if (fail) process.exit(1);
