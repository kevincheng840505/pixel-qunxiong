// 存檔檢查。用法：node tests/save.mjs
// tests/saves/ 是各舊版程式實際產生的存檔（v1、v4、v5、v6；v2、v3 沒有公開過）。
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as R from '../js/rules.js';
import * as T from '../js/tactics.js';
import * as SV from '../js/save.js';
import { aiMilitary, planTurn } from '../js/ai.js';
import { marchMonth } from '../js/army.js';
import { storyMonth, aiCaptive } from '../js/story.js';
import { newScenarioGame, scenarioFactions, SCENARIOS } from '../js/scenario.js';
import { CITIES, GENERALS } from '../js/data.js';

const tests = [];
const test = (name, fn) => tests.push([name, fn]);
const old = v => JSON.parse(fs.readFileSync(new URL(`saves/v${v}.json`, import.meta.url)));
const clone = o => JSON.parse(JSON.stringify(o));
const reload = s => SV.migrate(JSON.parse(JSON.stringify(SV.pack(s))).state);

async function play(s, months, each) {
  const hooks = {
    battle: async (k, plan) => T.autoBattle(s, T.createTactical(s, plan)),
    captives: async ids => {
      for (const id of ids) {
        const g = R.gen(s, id); if (g.status !== 'captive') continue;
        if (g.captor && R.fac(s, g.captor).alive) { if (!aiCaptive(s, g.captor, id)) R.aiHandleCaptives(s, g.captor, [id]); } else R.freeCaptive(s, g);
      }
    },
  };
  for (let m = 0; m < months && !s.over; m++) {
    storyMonth(s, true);
    for (const f of Object.values(s.factions)) if (f.alive) { aiMilitary(s, f.id); planTurn(s, f.id); }
    await marchMonth(s, hooks);
    if (s.over) break;
    R.endMonthEconomy(s); R.advanceMonth(s);
    if (!s.over && each) each(s);
  }
}

for (const v of [1, 4, 5, 6]) test(`遷移：v${v} 存檔升到目前版本，保留進度並能續玩兩年`, async () => {
  const o = old(v).state, s = SV.migrate(o);
  assert.equal(s.version, SV.SAVE_VERSION);
  assert.equal(s.cities.length, CITIES.length); assert.equal(s.generals.length, GENERALS.length);
  assert.equal(s.year, o.year); assert.equal(s.player, o.player);
  for (const c of o.cities) { const n = s.cities.find(x => x.name === c.name); assert.equal(n.owner, c.owner); assert.equal(n.troops, c.troops); }
  for (const id in o.factions) { assert.equal(s.factions[id].gold, o.factions[id].gold); assert.equal(s.factions[id].alive, o.factions[id].alive); }
  for (const g of o.generals) if (g.status === 'active') assert.equal(s.generals[g.id - 1].faction, g.faction, g.name);
  for (const f of Object.values(s.factions)) { if (f.alive) assert.equal(R.gen(s, f.ruler).status, 'active'); }
  await play(s, 24);
});

test('讀取後存檔再讀取，內容不變；每個劇本打過三年仍可讀', async () => {
  for (const sc of SCENARIOS) {
    const s = newScenarioGame(sc.id, scenarioFactions(sc.id)[0].id, 3);
    await play(s, 36, st => { const a = reload(st); assert.deepEqual(reload(a), a); });
  }
});

test('瘦身不影響遊戲：讀回來的局與原本的局走出同樣的結果', async () => {
  const s = newScenarioGame('200', 'cao', 9);
  await play(s, 6);
  const a = reload(s), keep = clone(s);
  SV.slim(s); assert.deepEqual(clone(s), keep, '不改動進行中的狀態');
  await play(s, 6); await play(a, 6);
  assert.equal(a.rng, s.rng);
  assert.deepEqual(a.cities, clone(s.cities));
  assert.deepEqual(a.generals, clone(s.generals));
  assert.ok(JSON.stringify(SV.pack(s)).length < JSON.stringify(s).length * 0.75);
});

test('壞檔：拒讀並說明原因', () => {
  const good = SV.slim(newScenarioGame('200', 'cao', 1));
  const broken = fn => { const s = clone(good); fn(s); return () => SV.migrate(s); };
  SV.migrate(good);
  assert.throws(() => SV.migrate(null), /不完整/);
  assert.throws(broken(s => { s.version = 99; }), /較新/);
  assert.throws(broken(s => { s.cities[0].owner = 'nobody'; }), /有誤/);
  assert.throws(broken(s => { s.cities[0].owner = '__proto__'; }), /有誤/);
  assert.throws(broken(s => { s.cities[3].troops = null; }), /有誤/);
  assert.throws(broken(s => { s.factions.cao.gold = 'x'; }), /有誤/);
  assert.throws(broken(s => { s.generals[0].id = 5; }), /不符/);
  assert.throws(broken(s => { s.factions['<img>'] = {}; }), /有誤/);
  assert.throws(broken(s => { for (const c of s.cities) if (c.owner === 'cao') c.owner = null; }), /有誤/);
  assert.throws(() => SV.importText('hello'), /JSON/);
  assert.throws(() => SV.importText('{}'), /備份檔/);
});

test('匯出再匯入：內容相同，且濾掉 HTML 字元', () => {
  const s = newScenarioGame('200', 'cao', 1);
  assert.deepEqual(SV.importText(SV.exportText(SV.pack(s))), reload(s));
  s.factions.cao.name = '<img src=x onerror="1">'; s.log[0].text = 'a<b>';
  const t = SV.importText(SV.exportText(SV.pack(s)));
  assert.ok(!/[<>]/.test(JSON.stringify(t)));
});

test('空間不足：回報 quota，不丟例外', () => {
  const err = name => Object.assign(new Error('x'), { name });
  for (const [name, quota] of [['QuotaExceededError', true], ['NS_ERROR_DOM_QUOTA_REACHED', true], ['SecurityError', false]]) {
    globalThis.localStorage = { setItem() { throw err(name); } };
    const r = SV.writeSlot(1, newScenarioGame('200', 'cao', 1));
    assert.equal(r.ok, false); assert.equal(r.quota, quota);
  }
  delete globalThis.localStorage;
});

let bad = 0;
for (const [name, fn] of tests) { try { await fn(); console.log('通過', name); } catch (e) { bad++; console.log('失敗', name, '\n', e.stack.slice(0, 1500)); } }
console.log(`${tests.length - bad} / ${tests.length} 通過`);
process.exit(bad ? 1 : 0);
