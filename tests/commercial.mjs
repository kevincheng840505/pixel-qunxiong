// 商業化第一批：新手教學、每週挑戰、分享戰報（規則層部分，不需瀏覽器）。用法：node tests/commercial.mjs
import assert from 'node:assert/strict';
import * as R from '../js/rules.js';
import * as T from '../js/tactics.js';
import * as AR from '../js/army.js';
import * as TU from '../js/tutorial.js';
import { aiMilitary } from '../js/ai.js';
import { storyMonth } from '../js/story.js';
import * as CH from '../js/challenge.js';
import * as SV from '../js/save.js';
import { newScenarioGame, scenarioFactions, scenarioById } from '../js/scenario.js';
import { ZHOU, zhouCities } from '../js/region.js';
import * as RP from '../js/report.js';
import * as HE from '../js/hero.js';

const tests = [];
const test = (name, fn) => tests.push([name, fn]);
// 假的 localStorage（每個測試重設）
function fakeStorage(init = {}) {
  const m = new Map(Object.entries(init));
  globalThis.localStorage = { getItem: k => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: k => m.delete(k), _m: m };
  return m;
}
// 全部交給電腦打一個月（玩家的部隊照常前進、自動交戰）
async function month(s) {
  for (const f of Object.values(s.factions)) if (f.alive && f.id !== s.player) aiMilitary(s, f.id);
  await AR.marchMonth(s, { battle: async (k, plan) => T.autoBattle(s, T.createTactical(s, plan)), captives: async () => {} });
  if (!s.over) { R.endMonthEconomy(s); R.advanceMonth(s); storyMonth(s, true); }
}

// ---------- 新手教學 ----------
test('教學：只對第一次來的玩家提示；略過或完成後不再提示', () => {
  fakeStorage();
  assert.equal(TU.shouldOfferTutorial(), true);
  for (const k of ['pxqx.auto', 'pxqx.2', 'pxqx.ach', 'pxqx.coach']) { fakeStorage({ [k]: '1' }); assert.equal(TU.shouldOfferTutorial(), false, `有 ${k} 的老玩家`); }
  fakeStorage({ 'pxqx.auto': '1' }); TU.setTutStatus('started');
  assert.equal(TU.shouldOfferTutorial(), true, '開始過但中途離開（已有自動存檔）仍提示');
  TU.setTutStatus('done'); assert.equal(TU.shouldOfferTutorial(), false);
  const m = fakeStorage();
  TU.setTutStatus('dismissed');
  assert.equal(TU.tutStatus(), 'dismissed'); assert.equal(TU.shouldOfferTutorial(), false);
  assert.ok(m.has(TU.TUT_KEY) && !m.has('pxqx.auto'), '記在獨立的 key，不碰存檔');
  fakeStorage({ [TU.TUT_KEY]: '壞掉的 JSON' }); assert.equal(TU.tutStatus(), null);
  delete globalThis.localStorage;
  assert.equal(TU.shouldOfferTutorial(), false, '沒有 localStorage 時不提示也不報錯');
});

test('教學：步驟依序推進，照提示出陣，數月內就能拿下一個州', async () => {
  for (const def of TU.TUT_FACTIONS) {
    let ok = 0;
    for (let seed = 1; seed <= 12; seed++) {
      const { s, tut } = TU.newTutorialGame(def.fid, seed);
      assert.equal(s.player, def.fid);
      assert.ok(!s.hero, '教學一律以君主身分');
      let st = TU.tutorialSteps(s, tut, {});
      assert.equal(st.steps[st.cur].id, 'city');
      st = TU.tutorialSteps(s, tut, { sel: tut.home });
      assert.equal(st.steps[st.cur].id, 'order');
      storyMonth(s, true);
      // 徵兵
      const g0 = R.gensIn(s, tut.home, s.player).find(g => !g.acted);
      assert.ok(R.doCityAction(s, s.player, tut.home, g0.id, 'draft').ok); s.orders--;
      st = TU.tutorialSteps(s, tut, {});
      assert.equal(st.steps[st.cur].id, 'march');
      // 出陣
      const gens = R.gensIn(s, tut.home, s.player).filter(g => !g.acted).sort((a, b) => b.str - a.str).slice(0, 3);
      const per = Math.floor(R.city(s, tut.home).troops * 0.8 / gens.length / 100) * 100;
      const r = AR.muster(s, s.player, tut.home, gens.map(g => ({ genId: g.id, troops: per, type: 'spear' })), 500, tut.target);
      assert.ok(r.ok, r.msg);
      st = TU.tutorialSteps(s, tut, {});
      assert.equal(st.steps[st.cur].id, 'battle');
      for (let m = 0; m < 3 && !TU.tutorialSteps(s, tut).done; m++) await month(s);
      st = TU.tutorialSteps(s, tut);
      if (st.done) {
        ok++;
        assert.ok(TU.zhouCities(s, tut.zhou).every(c => c.owner === s.player));
        assert.ok(st.steps.every(x => x.done));
      }
    }
    assert.ok(ok >= 11, `${def.fid} 教學成功 ${ok}/12`);
  }
});

test('教學：打輸了會回到「出陣」並提示再打一次', () => {
  const { s, tut } = TU.newTutorialGame('cao', 3);
  tut.ok.city = tut.ok.order = true; tut.ok.battle = true;   // 打過但沒攻下、部隊已退
  const st = TU.tutorialSteps(s, tut);
  assert.equal(st.steps[st.cur].id, 'march');
  assert.match(st.steps[st.cur].hint, /再出陣/);
});

// ---------- 每週挑戰 ----------
test('挑戰：題目設定都對得上劇本（勢力、城名、州、要消滅的勢力），開局時尚未達成', () => {
  assert.ok(CH.CHALLENGES.length >= 6);
  assert.equal(new Set(CH.CHALLENGES.map(c => c.id)).size, CH.CHALLENGES.length);
  assert.equal(new Set(CH.CHALLENGES.map(c => c.title)).size, CH.CHALLENGES.length, '稱號不重複');
  assert.ok(new Set(CH.CHALLENGES.map(c => c.fid)).size >= 4 && new Set(CH.CHALLENGES.map(c => c.months)).size >= 3, '勢力與期限有變化');
  for (const c of CH.CHALLENGES) {
    assert.equal(scenarioById(c.scn).id, c.scn, c.id);
    assert.ok(scenarioFactions(c.scn).some(f => f.id === c.fid), `${c.id}：劇本 ${c.scn} 沒有 ${c.fid}`);
    const s = newScenarioGame(c.scn, c.fid, 1);
    const g = c.goal;
    if (g.zhou) { assert.ok(ZHOU[g.zhou], c.id); assert.ok(zhouCities(s, g.zhou).length >= 2); }
    if (g.cities) for (const n of g.cities) assert.ok(s.cities.some(x => x.name === n), `${c.id}：沒有 ${n}`);
    if (g.elim) { assert.notEqual(g.elim, c.fid); assert.ok(R.fac(s, g.elim).alive, `${c.id}：${g.elim} 開局已滅`); }
    assert.equal(CH.goalMet(s, c), false, `${c.id} 開局就達成`);
    assert.ok(c.name.includes(String(c.months)) && /[一-鿿]/.test(c.title));
    assert.ok(CH.progressText(s, c).length > 0);
  }
});

test('挑戰：ISO 週與台灣時間換題', () => {
  const w = d => CH.weekInfo(new Date(d)).key;
  assert.equal(w('2026-12-20T04:00:00Z'), '2026-W51');          // 週日中午（台灣）
  assert.equal(w('2026-12-20T15:59:00Z'), '2026-W51');          // 台灣週日 23:59
  assert.equal(w('2026-12-20T16:00:00Z'), '2026-W52');          // 台灣週一 00:00
  assert.equal(w('2021-01-01T04:00:00Z'), '2020-W53');
  assert.equal(w('2024-12-30T04:00:00Z'), '2025-W01');
  assert.equal(w('2026-01-01T04:00:00Z'), '2026-W01');
});

test('挑戰：同一週所有日期同一題、同一種子；相鄰兩週不同題；一輪內每題都會輪到', () => {
  const monday = Date.parse('2026-12-20T16:00:00Z');            // 台灣 2026-12-21 週一 0 時
  for (let wk = 0; wk < 60; wk++) {
    const t0 = monday + wk * 7 * 864e5;
    const c0 = CH.weeklyChallenge(new Date(t0));
    for (let h = 0; h < 7 * 24; h += 7) assert.equal(CH.weeklyChallenge(new Date(t0 + h * 3600e3)).id, c0.id);
    assert.equal(CH.weeklyChallenge(new Date(t0 - 1)).week !== c0.week, true);
    assert.notEqual(CH.weeklyChallenge(new Date(t0 + 7 * 864e5)).id, c0.id, '相鄰兩週不同題');
    assert.equal(CH.weekSeed(c0.week), CH.weekSeed(c0.week));
  }
  const seen = new Set();
  for (let wk = 0; wk < CH.CHALLENGES.length; wk++) seen.add(CH.weeklyChallenge(new Date(monday + wk * 7 * 864e5)).id);
  assert.equal(seen.size, CH.CHALLENGES.length);
  assert.notEqual(CH.weekSeed('2026-W51'), CH.weekSeed('2026-W52'));
  // 同一週的開局完全相同
  const c = CH.weeklyChallenge(new Date(monday));
  const a = newScenarioGame(c.scn, c.fid, CH.weekSeed(c.week)), b = newScenarioGame(c.scn, c.fid, CH.weekSeed(c.week));
  assert.deepEqual(a, b);
});

test('挑戰：達成判定、只給一次稱號、逾期失敗、勢力滅亡失敗', () => {
  const m = fakeStorage();
  // 拿下荊南四郡：少一郡都不算
  const c = CH.chalById('jingnan');
  const s = newScenarioGame(c.scn, c.fid, 5);
  CH.startChallenge(s, c, '2026-W51');
  assert.equal(CH.evalChallenge(s), null);
  const four = s.cities.filter(x => c.goal.cities.includes(x.name));
  four.slice(0, 3).forEach(x => { x.owner = s.player; });
  assert.equal(CH.evalChallenge(s), null);
  four[3].owner = s.player;
  assert.equal(CH.evalChallenge(s), 'done');
  assert.equal(CH.evalChallenge(s), null, '只回報一次');
  assert.deepEqual(CH.awardChallenge(c.id, s.chal.week, 1), { fresh: true, title: '荊南之主' });
  assert.deepEqual(CH.awardChallenge(c.id, s.chal.week, 2), { fresh: false, title: '荊南之主' });
  assert.equal(CH.weekDone('2026-W51'), 'jingnan');
  assert.deepEqual(CH.earnedTitles().map(x => x.title), ['荊南之主']);
  assert.ok(m.has(CH.CHAL_KEY) && !m.has('pxqx.auto'), '稱號記在獨立的 key');
  // 逾期：期限當月仍可達成，過了就失敗
  const s2 = newScenarioGame('200', 'cao', 5);
  CH.startChallenge(s2, CH.chalById('guandu'), '2026-W52');
  s2.turn = s2.chal.until - 1; assert.equal(CH.evalChallenge(s2), null);
  R.fac(s2, 'yuans').alive = false;
  assert.equal(CH.evalChallenge(s2), null, '袁紹被別家消滅、自己沒攻下鄴城不算');
  s2.turn = s2.chal.until; s2.cities.find(x => x.name === '鄴').owner = 'cao';
  assert.equal(CH.evalChallenge(s2), 'done', '期限當月達成仍算');
  const s3 = newScenarioGame('200', 'cao', 5);
  CH.startChallenge(s3, CH.chalById('guandu'), '2026-W52');
  s3.turn = s3.chal.until; assert.equal(CH.evalChallenge(s3), 'fail');
  assert.equal(s3.chal.failed, true);
  R.fac(s3, 'yuans').alive = false; assert.equal(CH.evalChallenge(s3), null, '失敗後不會再達成');
  // 玩家滅亡
  const s4 = newScenarioGame('190', 'cao', 5);
  CH.startChallenge(s4, CH.chalById('warlord'), '2026-W53');
  R.fac(s4, 'cao').alive = false; assert.equal(CH.evalChallenge(s4), 'fail');
  // 據點數
  const s5 = newScenarioGame('190', 'cao', 5);
  CH.startChallenge(s5, CH.chalById('warlord'), '2027-W01');
  s5.cities.filter(x => !x.owner).slice(0, 11).forEach(x => { x.owner = 'cao'; });
  assert.equal(CH.evalChallenge(s5), 'done');
  // 壞掉的紀錄不影響
  fakeStorage({ [CH.CHAL_KEY]: '{壞' }); assert.deepEqual(CH.loadChalStore(), { done: {}, titles: {} });
  delete globalThis.localStorage;
  assert.deepEqual(CH.awardChallenge('jingnan', 'x'), { fresh: true, title: '荊南之主' }, '沒有 localStorage 也不報錯');
});

test('挑戰：實際推進到期限，每月檢查不出錯，存讀檔後挑戰狀態不變', async () => {
  const c = CH.chalById('hanzhong');
  const s = newScenarioGame(c.scn, c.fid, CH.weekSeed('2026-W51'));
  CH.startChallenge(s, c, '2026-W51');
  let res = null;
  for (let i = 0; i < c.months + 2 && !res && !s.over; i++) {
    await month(s);
    res = CH.evalChallenge(s);
    const back = SV.migrate(JSON.parse(JSON.stringify(SV.pack(s))).state);
    assert.deepEqual(back.chal, s.chal);
  }
  assert.ok(res === 'fail' || res === 'done' || s.over, '期限內一定有結果');
  if (process.env.VERBOSE) console.log('   ', res, s.turn - s.chal.start, '個月', CH.progressText(s, c));
  if (res === 'fail') assert.ok(s.turn >= s.chal.until || !R.fac(s, s.player).alive);
});

// ---------- 分享戰報 ----------
// 記錄呼叫的假 2D context：確認畫圖程式在沒有畫像時也不會出錯，並收集畫出的文字
function mockCtx() {
  const texts = [];
  const grad = { addColorStop() {} };
  const ctx = new Proxy({ texts, measureText: s => ({ width: String(s).length * 30 }), fillText: (s) => texts.push(String(s)), createLinearGradient: () => grad, createRadialGradient: () => grad }, {
    get: (o, k) => (k in o ? o[k] : () => {}), set: (o, k, v) => { o[k] = v; return true; },
  });
  return ctx;
}
test('戰報：統一、滅亡、結算都有勢力、君主、歷時、城池、名將、結局', async () => {
  const s = newScenarioGame('200', 'cao', 7);
  for (let i = 0; i < 14; i++) { await month(s); if (s.over) break; }
  const d = RP.reportData(s, 'settle');
  assert.equal(d.outcomeText, '階段結算');
  assert.equal(d.faction, R.fac(s, 'cao').name); assert.equal(d.ruler, '曹操');
  assert.equal(d.start, '200 年 2 月'); assert.equal(d.end, R.seasonName(s));
  assert.equal(d.months, (s.year * 12 + s.month) - (200 * 12 + 1));
  assert.equal(d.cities, R.citiesOf(s, 'cao').length);
  assert.equal(d.top.length, 3);
  const gens = R.gensOf(s, 'cao');
  assert.ok(d.top.every((g, i) => i === 0 || (gens.find(x => x.id === d.top[i - 1].id).exp || 0) >= (gens.find(x => x.id === g.id).exp || 0)), '名將依功績排序');
  assert.ok(['S', 'A', 'B', 'C', 'D'].includes(d.grade) && Number.isFinite(d.score));
  s.over = 'win'; assert.equal(RP.reportData(s, 'win').outcomeText, '天下一統');
  s.over = 'lose'; assert.equal(RP.reportData(s, 'lose').outcomeText, '勢力覆滅');
  assert.equal(RP.durationText(5), '5 個月'); assert.equal(RP.durationText(24), '2 年'); assert.equal(RP.durationText(27), '2 年 3 個月');
  // 滅亡後麾下沒有武將也能出戰報
  const z = newScenarioGame('190', 'liu', 2);
  for (const g of R.gensOf(z, 'liu')) { g.status = 'dead'; } for (const c of R.citiesOf(z, 'liu')) c.owner = null; z.factions.liu.alive = false; z.over = 'lose';
  const dz = RP.reportData(z, 'lose');
  assert.equal(dz.top.length, 0); assert.equal(dz.cities, 0); assert.equal(dz.ruler, '劉備');
  const ctx = mockCtx(); RP.drawReport(ctx, dz, {}); assert.ok(ctx.texts.includes('勢力覆滅'));
});

test('戰報：分享文字為繁體中文，含結局、勢力、年月、城池、名將、挑戰稱號與遊戲網址', () => {
  fakeStorage();
  const s = newScenarioGame('207', 'liu', 3);
  const c = CH.chalById('jingnan');
  CH.startChallenge(s, c, '2026-W51');
  for (const x of s.cities) if (c.goal.cities.includes(x.name)) x.owner = 'liu';
  s.turn += 5; s.month = (s.month + 5) % 12;
  assert.equal(CH.evalChallenge(s), 'done');
  const d = RP.reportData(s, 'chal');
  const txt = RP.shareText(d);
  for (const part of ['三國傳', '挑戰達成', '劉備', '207 年', '三顧茅廬', '歷時 5 個月', `${d.cities} 座城池`, d.top[0].name, '荊南之主', c.name, RP.GAME_URL]) assert.ok(txt.includes(part), `分享文字缺「${part}」\n${txt}`);
  assert.equal(RP.GAME_URL, 'https://kevincheng840505.github.io/pixel-qunxiong/');
  assert.ok(!RP.shareText(d, false).includes(RP.GAME_URL), 'navigator.share 另外傳網址，文字裡不重複');
  assert.ok(txt.length < 500, 'Threads 單篇 500 字以內');
  assert.ok(!/[们这个来时对说]/.test(txt), '不混入簡體字');
  assert.ok(/^三國傳戰報-.+\.png$/.test(RP.reportFileName(d)) && !/[\s/:*?"<>|]/.test(RP.reportFileName(d)));
  const ctx = mockCtx(); RP.drawReport(ctx, d, { ruler: null, top: [] });
  for (const part of ['挑戰達成', '劉備', d.top[0].name]) assert.ok(ctx.texts.some(x => x.includes(part)), `圖卡缺「${part}」`);
  assert.ok(ctx.texts.some(x => x.includes('荊南之主')));
  assert.ok(ctx.texts.some(x => x.includes('kevincheng840505.github.io/pixel-qunxiong')));
  // 沒有挑戰時顯示目前稱號；武將扮演顯示主角
  const s2 = newScenarioGame('200', 'cao', 3);
  assert.ok(RP.shareText(RP.reportData(s2, 'settle', { title: '官渡奇勝' })).includes('稱號：官渡奇勝'));
  const gid = R.gensOf(s2, 'cao').find(g => g.id !== s2.factions.cao.ruler).id;
  HE.startHero(s2, gid);
  const dh = RP.reportData(s2, 'lose');
  assert.equal(dh.outcomeText, '壯志未酬'); assert.ok(RP.shareText(dh).includes(R.gen(s2, gid).name));
  delete globalThis.localStorage;
});

let bad = 0;
for (const [name, fn] of tests) { try { await fn(); console.log('通過', name); } catch (e) { bad++; console.log('失敗', name, '\n', e.stack.slice(0, 1500)); } }
console.log(`${tests.length - bad} / ${tests.length} 通過`);
process.exit(bad ? 1 : 0);
