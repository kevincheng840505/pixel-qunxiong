// v2.0 第四批：戰鬥演出與名將必殺（規則部分）。用法：node tests/v5.mjs
import assert from 'node:assert/strict';
import * as R from '../js/rules.js';
import * as T from '../js/tactics.js';
import { SIGS, sigOf, SIG_ATK } from '../js/signature.js';
import { GENERALS } from '../js/data.js';
import { newScenarioGame } from '../js/scenario.js';

const tests = [];
const test = (name, fn) => tests.push([name, fn]);
const G = (s, n) => s.generals.find(g => g.name === n);
const cid = (s, n) => s.cities.find(c => c.name === n).id;
// 野戰：甲方 gA 對乙方 gD，兩隊相鄰
function field(s, nameA, nameD, { type = 'spear', elite = null } = {}) {
  const a = G(s, nameA), d = G(s, nameD);
  const b = T.createTactical(s, { field: true, terrain: 'P', faction: a.faction || 'cao', defFaction: d.faction || 'dong', to: cid(s, '陳留'), seed: 5,
    units: [{ genId: a.id, troops: 5000, type, ...(elite ? { elite } : {}) }], defUnits: [{ genId: d.id, troops: 5000, type: 'spear' }] });
  const u = b.units.find(x => x.genId === a.id), e = b.units.find(x => x.genId === d.id);
  e.q = u.q + 1; e.r = u.r;
  return { b, u, e };
}

test('名將必殺：資料完整，每位都是遊戲裡的武將', () => {
  for (const [n, x] of Object.entries(SIGS)) {
    assert.ok(GENERALS.some(g => g.name === n), n);
    assert.ok(x.n && x.line && (x.k === 'atk' || x.k === 'tac'), n);
  }
  assert.ok(Object.keys(SIGS).length >= 36);
  assert.equal(sigOf('路人'), null);
});

test('猛將必殺：第一次攻擊敵隊傷害 +25%，每場只一次', () => {
  const s = newScenarioGame('190', 'liu', 1);
  const { b, u, e } = field(s, '關羽', '華雄');
  if (!u || !e) throw new Error('野戰沒有建立');
  const base = T.previewDamage(b, u, { kind: 'unit', unit: e });
  const t0 = e.troops;
  const ev = T.doAttack(s, b, u, { q: e.q, r: e.r });
  assert.ok(ev, '可以攻擊');
  assert.equal(ev[0].kind, 'sig'); assert.equal(ev[0].name, '青龍偃月');
  const dmg = t0 - e.troops;
  assert.ok(dmg >= base * SIG_ATK * 0.88 && dmg <= base * SIG_ATK * 1.12, `${dmg} vs ${base}`);
  assert.ok(u.sig);
  u.acted = false; u.moved = false;
  if (!e.dead && !b.over) { const ev2 = T.doAttack(s, b, u, { q: e.q, r: e.r }); assert.ok(ev2 && !ev2.some(x => x.kind === 'sig'), '第二次不再發動'); }
});

test('謀士必殺：第一次火計或混亂成功率 +20；鼓舞不觸發', () => {
  const s = newScenarioGame('207', 'liu', 1);
  const { b, u, e } = field(s, '諸葛亮', '夏侯惇');
  u.energy = 100;
  const ev0 = T.doTactic(s, b, u, 'rouse', { q: u.q, r: u.r });
  assert.ok(ev0 && !ev0.some(x => x.kind === 'sig') && !u.sig);
  u.acted = false; u.moved = false;
  const ev = T.doTactic(s, b, u, 'fire', { q: e.q, r: e.r });
  assert.equal(ev[0].kind, 'sig'); assert.equal(ev[0].name, '借東風');
  assert.equal(ev[1].kind, 'tactic'); assert.equal(ev[1].tac, 'fire');
  if (!ev.some(x => x.kind === 'fail')) assert.ok(ev.some(x => x.kind === 'fire' && Array.isArray(x.tiles)));
});

test('特殊兵種：第一次接敵有衝鋒事件，之後沒有；無名之將沒有必殺', () => {
  const s = newScenarioGame('190', 'cao', 1);
  const { b, u, e } = field(s, '樂進', '李傕', { type: 'cav', elite: 'hubao' });
  assert.equal(u.elite, 'hubao');
  const ev = T.doAttack(s, b, u, { q: e.q, r: e.r });
  assert.equal(ev[0].kind, 'charge'); assert.equal(ev[0].name, '虎豹騎');
  assert.ok(!ev.some(x => x.kind === 'sig'));
  u.acted = false; u.moved = false;
  if (!e.dead && !b.over) assert.ok(!T.doAttack(s, b, u, { q: e.q, r: e.r }).some(x => x.kind === 'charge'));
});

test('整合：自動戰鬥照常分出勝負，名將在戰報中留下必殺紀錄', () => {
  const s = newScenarioGame('190', 'liu', 3);
  let sig = 0;
  for (let i = 0; i < 6; i++) {
    const { b } = field(s, ['關羽', '張飛', '劉備'][i % 3], ['華雄', '呂布', '李傕'][i % 3]);
    T.autoBattle(s, b);
    assert.ok(b.over && b.winner);
    if (b.log.some(l => l.includes('發動「'))) sig++;
  }
  assert.ok(sig >= 3, `必殺出現 ${sig} 場`);
  void R;
});

let pass = 0;
for (const [name, fn] of tests) {
  try { await fn(); pass++; console.log('通過', name); }
  catch (e) { console.log('失敗', name, '\n', e); }
}
console.log(`${pass} / ${tests.length} 通過`);
if (pass !== tests.length) process.exit(1);
