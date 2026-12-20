// 商業化第一批：新手教學、每週挑戰、分享戰報（規則層部分，不需瀏覽器）。用法：node tests/commercial.mjs
import assert from 'node:assert/strict';
import * as R from '../js/rules.js';
import * as T from '../js/tactics.js';
import * as AR from '../js/army.js';
import * as TU from '../js/tutorial.js';
import { aiMilitary } from '../js/ai.js';
import { storyMonth } from '../js/story.js';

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

let bad = 0;
for (const [name, fn] of tests) { try { await fn(); console.log('通過', name); } catch (e) { bad++; console.log('失敗', name, '\n', e.stack.slice(0, 1500)); } }
console.log(`${tests.length - bad} / ${tests.length} 通過`);
process.exit(bad ? 1 : 0);
