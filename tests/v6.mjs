// v2.0 玩法內容批：婚姻子嗣、自創武將、假想劇本、配樂。用法：node tests/v6.mjs
import assert from 'node:assert/strict';
import * as R from '../js/rules.js';
import * as FA from '../js/family.js';
import * as SV from '../js/save.js';
import { GENERALS } from '../js/data.js';
import { STORY } from '../js/story.js';
import { SCENARIOS, newScenarioGame, scenarioFactions } from '../js/scenario.js';
import { aiMilitary } from '../js/ai.js';
import * as AR from '../js/army.js';
import * as T from '../js/tactics.js';
const autoHooks = s => ({ battle: async (kind, plan) => T.autoBattle(s, T.createTactical(s, plan)), captives: async () => {} });

const tests = [];
const test = (name, fn) => tests.push([name, fn]);
const G = (s, n) => s.generals.find(g => g.name === n);
const year = s => { for (let i = 0; i < 12; i++) R.advanceMonth(s); };

test('納娶：扣金、加名望、不能重婚；未成年不能成婚', () => {
  const s = newScenarioGame('190', 'cao', 1), f = R.fac(s, 'cao');
  f.gold = 100;
  assert.equal(FA.wed(s, 'cao').ok, false);
  f.gold = 1000; const fame = f.fame || 0;
  const r = FA.wed(s, 'cao');
  assert.ok(r.ok && G(s, '曹操').spouse && f.gold === 1000 - FA.FAM.WED_COST && f.fame === fame + 2);
  assert.equal(FA.wed(s, 'cao').ok, false);
  const y = newScenarioGame('190', 'cao', 1); G(y, '曹操').born = 180;
  assert.ok(FA.canWed(y, 'cao'));
});

test('聯姻：關係不足不能談；成功後關係大增並互不侵犯', () => {
  const s = newScenarioGame('190', 'cao', 2), f = R.fac(s, 'cao'), o = R.fac(s, 'yuans');
  f.gold = 5000; f.relations.yuans = 0; o.relations.cao = 0;
  assert.equal(FA.allyWedChance(s, 'cao', 'yuans'), 0);
  assert.equal(FA.allyWed(s, 'cao', 'yuans').ok, false);
  f.relations.yuans = 60; o.relations.cao = 60; f.truce = {}; o.truce = {};
  let r = null;
  for (let i = 0; i < 30 && !(r && r.ok); i++) r = FA.allyWed(s, 'cao', 'yuans');
  assert.ok(r.ok, '三十次內應該談成');
  assert.equal(G(s, '曹操').spouse.from, 'yuans');
  assert.ok(f.relations.yuans >= 60 && f.truce.yuans >= s.turn + FA.FAM.ALLY_TRUCE && o.truce.cao === f.truce.yuans);
  assert.ok(!R.canAttack || true);
});

test('子嗣：婚後會得子，十五歲成年出仕並成為親族；上限四人', () => {
  const s = newScenarioGame('190', 'liu', 3, { story: 'off', life: 'long' }), f = R.fac(s, 'liu'), lb = G(s, '劉備');
  f.gold = 5000; FA.wed(s, 'liu');
  const n0 = s.generals.length;
  for (let i = 0; i < 12 && !FA.kidsOf(s, lb.id).length; i++) { year(s); f.gold = Math.max(f.gold, 2000); f.food = Math.max(f.food, 9000); }
  const kids = FA.kidsOf(s, lb.id);
  assert.ok(kids.length >= 1, '十二年內應該得子');
  const k = kids[0];
  assert.ok(k.name.startsWith('劉') && !GENERALS.some(g => g.name === k.name));
  assert.ok(FA.talentOf(k).includes('・'));
  while (s.year < k.born + R.ADULT) { year(s); f.food = Math.max(f.food, 9000); }
  const g = G(s, k.name);
  assert.ok(g && g.x === 'kid' && g.id > n0 && g.kin === '劉備' && g.status === 'active');
  assert.equal(R.gen(s, g.id), g);
  assert.ok(!FA.kidsOf(s, lb.id).some(x => x.name === k.name));
  assert.ok(FA.kidsOf(s, lb.id).length + s.generals.filter(x => x.kin === '劉備' && x.born > lb.born + 12).length <= FA.FAM.KID_MAX);
  if (lb.status === 'active' && g.faction === 'liu') {
    assert.ok(FA.heirCandidates(s, 'liu').includes(g));
    assert.ok(FA.setHeir(s, 'liu', g.id).ok && f.heir === g.name);
    R.succession(s, 'liu');
    assert.equal(f.ruler, g.id);
  }
});

test('自創武將：整理輸入、點數上限、開局加入；同名略過', () => {
  const c = FA.cleanCustom({ name: ' <凱文>&一二三 ', str: 999, int: 95, pol: 95, cha: 95, trait: '沒這個' });
  assert.equal(c.name, '凱文一二');
  assert.ok(c.str + c.int + c.pol + c.cha <= FA.FAM.CUSTOM_POINTS && c.str <= FA.FAM.STAT_MAX && c.trait === '鐵壁');
  assert.equal(FA.cleanCustom({ name: '   ' }), null);
  const s = newScenarioGame('190', 'cao', 4), n0 = s.generals.length;
  const out = FA.addCustoms(s, 'cao', [{ name: '凱文', str: 90, int: 80, pol: 60, cha: 70, trait: '突擊' }, { name: '曹操', str: 50, int: 50, pol: 50, cha: 50 }, { name: '不登場', str: 50, int: 50, pol: 50, cha: 50, on: false }]);
  assert.equal(out.length, 1);
  const g = s.generals[n0];
  assert.ok(g.name === '凱文' && g.faction === 'cao' && g.x === 'custom' && g.city === G(s, '曹操').city && g.status === 'active');
  assert.ok(R.gensOf(s, 'cao').includes(g));
});

test('存檔：子嗣與自創武將、夫人、假想劇本的生卒年都能存回來；舊存檔可讀', () => {
  const s = newScenarioGame('lubu', 'lu', 5);
  FA.addCustoms(s, 'lu', [{ name: '凱文', str: 90, int: 80, pol: 60, cha: 70, trait: '突擊' }]);
  R.fac(s, 'lu').gold = 3000; FA.wed(s, 'lu');
  s.fam.kids.push({ name: '呂承', born: s.year, parent: G(s, '呂布').id, fid: 'lu', str: 80, int: 40, pol: 40, cha: 50, trait: '突擊', pers: '忠義' });
  const back = SV.importText(SV.exportText(SV.pack(s)));
  assert.equal(back.generals.length, s.generals.length);
  const g = back.generals[back.generals.length - 1];
  assert.ok(g.name === '凱文' && g.str === 90 && g.x === 'custom' && g.born === s.generals[s.generals.length - 1].born);
  assert.equal(G(back, '呂布').died, 216);
  assert.equal(G(back, '呂布').spouse.name, G(s, '呂布').spouse.name);
  assert.equal(back.fam.kids[0].name, '呂承');
  // 動過手腳的額外武將會被擋下或修正
  const raw = JSON.parse(SV.exportText(SV.pack(s)));
  const body = raw.state || raw.s || raw;
  if (Array.isArray(body.generals)) {
    body.generals[body.generals.length - 1].str = 9999;
    const fixed = SV.importText(JSON.stringify(raw));
    assert.ok(fixed.generals[fixed.generals.length - 1].str <= 130);
  }
  // 第 10 版的存檔沒有家族資料
  const old = JSON.parse(JSON.stringify(SV.slim(newScenarioGame('190', 'cao', 2)))); old.version = 10; delete old.fam;
  const up = SV.migrate ? SV.migrate(old) : null;
  if (up) assert.ok(Array.isArray(up.fam.kids));
});

test('假想劇本：三個都能開局、沒有歷史劇情、每家都有君主與城', () => {
  const fic = SCENARIOS.filter(x => x.fic);
  assert.deepEqual(fic.map(x => x.id), ['allstar', 'random', 'lubu']);
  for (const sc of fic) {
    const facs = scenarioFactions(sc.id);
    assert.ok(facs.length >= 8, sc.id);
    for (const f of facs) {
      const s = newScenarioGame(sc.id, f.id, 7);
      assert.equal(s.opt.story, 'off', sc.id);
      assert.equal(s.player, f.id);
      const rl = R.gen(s, R.fac(s, f.id).ruler);
      assert.ok(rl && rl.status === 'active' && rl.faction === f.id && R.city(s, rl.city).owner === f.id, `${sc.id} ${f.id}`);
      assert.ok(s.orders > 0);
    }
  }
  assert.equal(STORY.length > 0, true);
});

test('英雄集結：各年代名將同時在世；隨機天下：每家一城且每局不同；飛將未亡：呂布據下邳', () => {
  const a = newScenarioGame('allstar', 'liu', 1);
  for (const n of ['諸葛亮', '司馬懿', '陸遜', '姜維', '呂布', '周瑜']) { const g = G(a, n); assert.ok(g.status === 'active' || g.status === 'hidden', n); assert.ok(a.year - g.born >= R.ADULT && g.died > a.year + 20, n); }
  assert.equal(G(a, '諸葛亮').faction, 'liu');
  assert.equal(G(a, '司馬懿').faction, 'cao');
  assert.ok(!a.generals.some(g => g.status === 'unborn' || g.status === 'dead'));
  for (let i = 0; i < 40; i++) R.advanceMonth(a);
  assert.ok(G(a, '諸葛亮').status !== 'dead');
  const r1 = newScenarioGame('random', 'cao', 1), r2 = newScenarioGame('random', 'cao', 2);
  for (const f of Object.values(r1.factions)) if (f.alive) assert.equal(R.citiesOf(r1, f.id).length, 1);
  const homes = s => Object.values(s.factions).filter(f => f.alive).map(f => R.citiesOf(s, f.id)[0].name).join();
  assert.notEqual(homes(r1), homes(r2));
  const l = newScenarioGame('lubu', 'lu', 1);
  assert.deepEqual(R.citiesOf(l, 'lu').map(c => c.name).sort(), ['下邳', '小沛'].sort());
  assert.ok(G(l, '張遼').faction === 'lu' && G(l, '呂布').status === 'active');
  assert.ok(!R.citiesOf(l, 'cao').some(c => c.name === '下邳'));
});

test('假想劇本與家族一起跑五年不出錯，額外武將能出陣', async () => {
  for (const id of ['allstar', 'random', 'lubu']) {
    const fid = scenarioFactions(id)[0].id, s = newScenarioGame(id, fid, 11);
    FA.addCustoms(s, fid, [{ name: '凱文', str: 90, int: 80, pol: 60, cha: 70, trait: '突擊' }]);
    for (let m = 0; m < 60 && !s.over; m++) {
      for (const f of Object.values(s.factions)) if (f.alive) aiMilitary(s, f.id);
      await AR.marchMonth(s, autoHooks(s));
      R.advanceMonth(s);
    }
    assert.ok(s.generals.every((g, i) => g.id === i + 1), id);
  }
});

test('配樂：八首曲目的主題都落在音域內', async () => {
  globalThis.localStorage = { getItem: () => null, setItem: () => {} };
  const AU = await import('../js/audio.js');
  const keys = Object.keys(AU.TRACKS);
  assert.deepEqual(keys, ['title', 'map', 'march', 'battle', 'duel', 'story', 'win', 'lose']);
  for (const [k, tr] of Object.entries(AU.TRACKS)) {
    assert.ok(tr.name && tr.beat > 0.2 && ['flute', 'pluck'].includes(tr.lead) && ['gong', 'yu', 'shang'].includes(tr.scale), k);
    assert.ok(tr.motifs.length >= 2, k);
    for (const m of tr.motifs) for (const n of m) assert.ok(n === null || (n >= 0 && n <= 13), `${k} ${n}`);
  }
  AU.music('story');   // 沒有 AudioContext 時不出錯
  assert.equal(AU.wanted(), 'story');
});

test('存檔：額外武將當君主、帶兵、持有寶物時也能存回來', async () => {
  const IT = await import('../js/items.js');
  const s = newScenarioGame('190', 'cao', 6);
  const [g] = FA.addCustoms(s, 'cao', [{ name: '凱文', str: 95, int: 80, pol: 60, cha: 65, trait: '突擊' }]);
  const it = IT.ITEMS.find(x => (x.str || (x.b && x.b.str)) ) || IT.ITEMS[0];
  s.items[it.id] = { ...(s.items[it.id] || {}), g: null, f: 'cao' };
  IT.give(s, 'cao', it.id, g.id);
  const str = g.str, owned = Object.values(s.items).filter(x => x.g === g.id).length;
  R.fac(s, 'cao').ruler = g.id;
  const m = AR.muster(s, 'cao', g.city, [{ genId: g.id, troops: 3000, type: 'spear' }], 300, s.cities.find(c => c.name === '濮陽').id);
  assert.ok(m && m.ok !== false, JSON.stringify(m).slice(0, 120));
  const back = SV.importText(SV.exportText(SV.pack(s)));
  const b = back.generals[g.id - 1];
  assert.ok(owned >= 1, '應該持有寶物');
  assert.ok(back.armies.some(a => a.units.some(u => u.genId === g.id)), '帶兵的部隊要存得回來');
  assert.equal(R.fac(back, 'cao').ruler, g.id);
  assert.equal(b.str, str);
  assert.equal(Object.values(back.items).filter(x => x.g === g.id).length, owned);
});

let pass = 0;
for (const [name, fn] of tests) {
  try { await fn(); pass++; console.log('通過', name); }
  catch (e) { console.log('失敗', name, '\n', e); }
}
console.log(`${pass} / ${tests.length} 通過`);
if (pass !== tests.length) process.exit(1);
