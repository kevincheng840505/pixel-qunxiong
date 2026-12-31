// 表現層：只讀取規則層狀態並送出指令。
import * as R from './rules.js';
import * as B from './battle.js';
import * as T from './tactics.js';
import { runTactical, cutOn } from './battleui.js';
import { SIGS } from './signature.js';
import { storyArt } from './storyart.js';
import { drawInkMap, clampView, nodeScale, nodeBox, mapAssetVersion } from './inkmap.js';
import { regionBlend, drawMinimap, minimapToMap, hexHere, ownerVersion } from './terramap.js';
import { zhouAt, zhouOfCity, BIOME } from './region.js';
import { aiMilitary, aiProposals } from './ai.js';
import * as AR from './army.js';
import { TERRAINS, WEATHER, routeOf } from './terrain.js';
import * as A from './art.js';
import * as SV from './save.js';
import * as ST from './story.js';
import * as SC from './scenario.js';
import * as GA from './gameart.js';
import * as AU from './audio.js';
import * as IN from './intrigue.js';
import * as CT from './court.js';
import * as DB from './debate.js';
import * as AC from './achieve.js';
import * as EL from './elite.js';
import * as FC from './facility.js';
import * as HE from './hero.js';
import * as TU from './tutorial.js';
import * as WK from './challenge.js';
import * as RP from './report.js';
import { FACTIONS, GENERALS, TRAITS, PERSONALITIES, TERRAIN, KIND_NAME, MAP_W, MAP_H } from './data.js';
import { DIFF, DIFF_KEYS, diffOf } from './difficulty.js';
import * as IT from './items.js';
import * as SE from './security.js';
import * as SP from './supply.js';
import * as CP from './corps.js';
import * as FG from './fog.js';
import * as RF from './reform.js';
import * as CX from './codex.js';
import { BIOS } from './bios.js';
import * as FA from './family.js';

let S = null;
let sel = null;
let busy = false;

const $ = id => document.getElementById(id);
const wait = ms => new Promise(r => setTimeout(r, ms));
const esc = t => String(t).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const fmt = n => Math.round(n).toLocaleString('en-US');
const facName = id => (id ? R.fac(S, id).name : '中立');
const facTag = id => `<span class="tag" style="background:${A.facColor(id)};color:${id === 'gong' ? '#2b2118' : '#fff'}">${esc(facName(id))}</span>`;
const portraitImg = (g, size = 36) => `<img class="px" width="${size}" height="${size}" src="${A.portrait(g, g.faction || g.captor)}" alt="">`;
const bar = (v, max, cls = '') => `<div class="bar ${cls}"><i style="width:${Math.max(0, Math.min(100, v / max * 100))}%"></i></div>`;

// ---------- 共用 ----------
export function show(id) {
  document.querySelectorAll('.screen').forEach(s => s.classList.toggle('active', s.id === id));
}

export function toast(msg, ms = 2600, cls = '', onClick = null) {
  const t = document.createElement('div');
  t.className = 'toast ' + cls; t.textContent = msg;
  if (onClick) { t.classList.add('tap'); t.title = '點一下查看史冊'; t.addEventListener('click', () => { if (onClick() !== false) t.remove(); }); }
  $('toast').appendChild(t);
  setTimeout(() => t.remove(), ms);
  while ($('toast').children.length > 3) $('toast').firstChild.remove();
}

let modalHandler = null;
// dock：停靠在側邊（桌機右欄／手機底部），不遮住地圖
function openModal(html, handler, { dock = false } = {}) {
  $('modal-box').innerHTML = html;
  const m = $('modal');
  if (dock && $('screen-game').classList.contains('active')) {
    const ar = $('app').getBoundingClientRect(), tb = $('topbar').getBoundingClientRect(), bb = $('bottombar').getBoundingClientRect();
    m.style.setProperty('--dock-top', `${tb.bottom - ar.top}px`);
    m.style.setProperty('--dock-bottom', `${ar.bottom - bb.top}px`);
    m.classList.add('docked');
  } else m.classList.remove('docked');
  m.classList.remove('hidden');
  $('modal-box').scrollTop = 0;
  modalHandler = handler;
}
function closeModal() { $('modal').classList.add('hidden'); $('modal').classList.remove('docked'); modalHandler = null; }
$('modal-box').addEventListener('click', e => {
  const b = e.target.closest('[data-a]');
  if (!b || b.disabled) return;
  if (b.dataset.a === 'close') { closeModal(); return; }
  if (modalHandler) modalHandler(b.dataset.a, b, e);
});
$('modal-box').addEventListener('input', e => { if (modalHandler && e.target.dataset.i) modalHandler('input:' + e.target.dataset.i, e.target, e); });

// 回傳 Promise：選擇其中一個選項
let attn = 0;   // 需要玩家看一眼的視窗次數（快轉時用來判斷要不要停）
function choose(title, body, options, { closable = false } = {}) {
  attn++;
  return new Promise(res => {
    openModal(`${title ? `<h3>${title}</h3>` : ''}${body}<div class="foot">${options.map((o, i) =>
      `<button class="btn ${o.cls || ''}" data-a="opt${i}" ${o.disabled ? 'disabled' : ''}>${o.label}</button>`).join('')}
      ${closable ? '<button class="btn" data-a="opt-1">取消</button>' : ''}</div>`,
    a => { if (a.startsWith('opt')) { closeModal(); res(+a.slice(3)); } });
  });
}

// ---------- 標題 ----------

// 所有按鈕的點擊音
document.addEventListener('click', e => { if (e.target.closest('button, .btn')) AU.sfx('click'); }, true);

export function initTitle() {
  $('btn-continue').disabled = !localStorage.getItem('pxqx.auto');
  tut = null;
  renderTitleExtras();
  show('screen-title');
  AU.music('title');
}

$('screen-title').addEventListener('click', e => {
  const a = e.target.closest('[data-act]')?.dataset.act;
  if (a === 'new') openSelect();
  if (a === 'continue') loadSlot('auto');
  if (a === 'load') openLoadMenu();
  if (a === 'help') openHelp();
  if (a === 'ach') openAch();
  if (a === 'codex') openCodex();
  if (a === 'custom') openCustom();
  if (a === 'tut') startTutorial();
  if (a === 'weekly') openWeekly();
  if (a === 'tutskip') { TU.setTutStatus('dismissed'); renderTitleExtras(); toast('之後可在「玩法說明」重新開始新手教學'); }
});
// 標題畫面的附加區塊：第一次來的玩家才看得到教學提示
function renderTitleExtras() {
  const wc = WK.weeklyChallenge(), wb = $('btn-weekly');
  if (wb) wb.innerHTML = `每週挑戰${WK.weekDone(wc.week) ? ' ✓' : ''}<small>${esc(wc.name)}</small>`;
  const el = $('tut-offer');
  if (!el) return;
  el.classList.toggle('hidden', !TU.shouldOfferTutorial());
  el.innerHTML = `<b>${TU.tutStatus() === 'started' ? '教學還沒完成' : '第一次玩三國傳？'}</b><span>三分鐘新手教學：選一位君主、打一場仗、拿下一個州。</span>
    <div class="tut-btns"><button class="btn red" data-act="tut">開始教學</button><button class="btn" data-act="tutskip">略過</button></div>`;
}
function openAch() {
  const got = AC.loadAch(), n = AC.ACH.filter(a => got[a.id]).length;
  openModal(`<button class="btn small close-x" data-a="close">✕</button><h3>成就（${n} / ${AC.ACH.length}）</h3>
    <div class="achs">${AC.ACH.map(a => `<div class="ach ${got[a.id] ? 'on' : ''}"><b>${got[a.id] ? '🏆' : '🔒'} ${a.name}</b><span>${a.desc}</span>${got[a.id] ? `<small>${esc(got[a.id])}</small>` : ''}</div>`).join('')}</div>`);
}

const OPT_DEF = { story: 'yanyi', life: 'hist', role: 'ruler', diff: 'normal', fog: 'on' };
const getOpt = () => { try { return { ...OPT_DEF, ...JSON.parse(localStorage.getItem('pxqx.opt') || '{}') }; } catch { return { ...OPT_DEF }; } };
function renderSelOpts() {
  const o = getOpt();
  const seg = (k, items) => `<span class="seg">${items.map(([v, t]) => `<button class="btn ${o[k] === v ? 'on' : ''}" data-o="${k}" data-v="${v}">${t}</button>`).join('')}</span>`;
  $('sel-opts').innerHTML = `<span>身分</span>${seg('role', [['ruler', '君主'], ['hero', '武將']])}
    <span>劇情</span>${seg('story', [['yanyi', '演義'], ['free', '假想'], ['off', '關閉']])}
    <span>壽命</span>${seg('life', [['hist', '史實'], ['long', '延長'], ['off', '不老']])}
    <span>難度</span>${seg('diff', DIFF_KEYS.map(k => [k, DIFF[k].name]))}
    <span>迷霧</span>${seg('fog', [['on', '開啟'], ['off', '關閉']])}
    <span class="muted">${o.story === 'yanyi' ? '天下大事盡量依《三國演義》發展' : o.story === 'free' ? '條件成立才發生，電腦常走出不同的歷史' : '不發生歷史劇情'}；難度${DIFF[o.diff] ? DIFF[o.diff].name : '普通'}：${(DIFF[o.diff] || DIFF.normal).desc}</span>`;
}
$('sel-opts').addEventListener('click', e => {
  const b = e.target.closest('[data-o]'); if (!b) return;
  SV.store('pxqx.opt', JSON.stringify({ ...getOpt(), [b.dataset.o]: b.dataset.v }));
  renderSelOpts();
  if (b.dataset.o === 'role') openSelect();
});

const getScn = () => SC.scenarioById(localStorage.getItem('pxqx.scn') || '190').id;
function renderScenarios() {
  const cur = getScn();
  $('scn-list').innerHTML = SC.SCENARIOS.map(sc => `<button class="scn pixbox ${sc.id === cur ? 'on' : ''}" data-scn="${sc.id}" style="background-image:url('${GA.scnArt(sc.id)}')">
    <b>${sc.fic ? '假想' : sc.year}</b><span>${esc(sc.title)}</span><small>${esc(sc.event)}</small></button>`).join('')
    + `<p class="scn-desc">${esc(SC.scenarioById(cur).desc)}</p>`;
}
$('scn-list').addEventListener('click', e => {
  const b = e.target.closest('[data-scn]'); if (!b) return;
  SV.store('pxqx.scn', b.dataset.scn);
  openSelect();
});

function openSelect() {
  renderSelOpts();
  renderScenarios();
  const sid = getScn(), sc = SC.scenarioById(sid);
  $('sel-title').textContent = `西元 ${sc.year} 年・${getOpt().role === 'hero' ? '選擇效力的勢力' : '選擇君主'}`;
  const list = $('faction-list');
  const facs = SC.scenarioFactions(sid);
  const tmp = SC.newScenarioGame(sid, facs[0].id, 1);
  list.innerHTML = facs.map(f => {
    const ruler = tmp.generals.find(g => g.id === tmp.factions[f.id].ruler);
    const nc = tmp.cities.filter(c => c.owner === f.id).length;
    const ng = tmp.generals.filter(g => g.faction === f.id && g.status === 'active').length;
    return `<div class="fcard pixbox" data-f="${f.id}" style="--fc:${f.color}">
      <img class="px" src="${A.portrait(ruler, f.id)}" alt="">
      <div><h3><span class="sw" style="background:${f.color}"></span>${esc(ruler.name)}<span class="diff">${f.difficulty || ''}</span></h3>
      <p>據點 ${nc}・武將 ${ng}・兵 ${fmt(R.totalTroops(tmp, f.id))}・金 ${tmp.factions[f.id].gold}</p><p class="muted">${esc(f.blurb || '')}</p></div></div>`;
  }).join('');
  show('screen-select');
}
$('faction-list').addEventListener('click', e => {
  const f = e.target.closest('[data-f]')?.dataset.f;
  if (!f) return;
  if (getOpt().role === 'hero') { openHeroPick(f); return; }
  S = SC.newScenarioGame(getScn(), f, undefined, getOpt());
  FA.addCustoms(S, f, loadCustoms());
  sel = R.citiesOf(S, f)[0].id;
  startGame(true);
});

// 武將扮演：選一名該勢力的臣子
function openHeroPick(fid) {
  const tmp = SC.newScenarioGame(getScn(), fid, 1, getOpt());
  const gens = R.gensOf(tmp, fid).filter(g => g.id !== tmp.factions[fid].ruler).sort((a, b) => (b.str + b.int + b.pol + b.cha) - (a.str + a.int + a.pol + a.cha));
  if (!gens.length) { toast('這個勢力沒有可扮演的武將'); return; }
  openModal(`<button class="btn small close-x" data-a="close">✕</button><h3>扮演哪一位武將？</h3>
    <div class="note">你將以臣子身分效力${esc(tmp.factions[fid].name)}：只能指揮自己（與日後的封地），君主與其他城池由電腦治理。累積功績可升為${HE.HERO_RANKS.slice(1).map(r => r.name).join('、')}，官至${HE.HERO_RANKS[HE.INDEP_RANK].name}後可以起兵自立；若繼承君位，就能號令全軍。</div>
    <div class="glist">${gens.map(g => `<div class="grow" data-a="h" data-g="${g.id}">${portraitImg(g)}<div><div class="nm">${esc(g.name)}</div><div class="st"><span>勇${g.str}</span><span>謀${g.int}</span><span>治${g.pol}</span><span>德${g.cha}</span><span class="muted">${R.city(tmp, g.city).name}</span></div></div></div>`).join('')}</div>`,
  (a, el) => {
    if (a !== 'h') return;
    closeModal();
    S = SC.newScenarioGame(getScn(), fid, undefined, getOpt());
    FA.addCustoms(S, fid, loadCustoms());
    HE.startHero(S, +el.dataset.g);
    sel = R.gen(S, S.hero.gid).city;
    startGame(true);
  });
}

function startGame(intro) {
  show('screen-game');
  AC.ensureStats(S);
  AU.music(mapTrack());
  selArmy = null; pickMode = null; follow = null; fx = []; disp.clear(); marchStep = -1;
  chronSeen = S.story.rec.length; chronTab = 'rec'; logKind = 'all'; chronBadge();
  setSheet('peek');
  sizeMap();
  const home = R.city(S, sel || R.citiesOf(S, S.player)[0].id);
  centerOn(home.x, home.y, zMin() * 1.8);
  renderAll();
  if (intro) {
    coach = { turn: S.turn, orders0: S.orders, off: localStorage.getItem('pxqx.coach') === 'done' };
    const sc = SC.scenarioById(S.scenario || '190');
    if (sc.factions) toast(`西元 ${sc.year} 年・${sc.title}：${sc.desc}`, 9000, 'news');
    if (S.coalition) toast(`${S.coalition.name}：聯軍期間諸侯彼此停戰，可專心攻取中立據點或發展內政`, 7000, 'news');
    (async () => { busy = true; await runStory(ST.storyMonth(S)); busy = false; renderAll(); saveSlot('auto', true); })();
  }
  renderCoach();
}

// ---------- 新手引導：第一個月的三個步驟，不擋畫面 ----------
let coach = null;
function renderCoach() {
  const el = $('coach');
  el.classList.remove('tut');
  if (S && tut) { renderTut(el); return; }
  if (!S || !coach || coach.off) { el.classList.add('hidden'); return; }
  if (S.turn > coach.turn) { coach.off = true; SV.store('pxqx.coach', 'done'); el.classList.add('hidden'); return; }
  const mine = sel && R.city(S, sel).owner === S.player;
  const used = S.orders < coach.orders0;
  const steps = [
    [mine, '點選自己的城池（藍框）'],
    [used, '下達內政或「出陣」，每項耗 1 點軍令'],
    [false, '軍令用完後按「結束本月」，部隊與內政一起推進'],
  ];
  const cur = steps.findIndex(x => !x[0]);
  el.innerHTML = `<div class="ch"><b>第一個月</b><button class="cx" data-coach="x" aria-label="關閉引導">✕</button></div>
    ${steps.map(([ok, t], i) => `<div class="cs ${ok ? 'ok' : i === cur ? 'now' : ''}"><i>${ok ? '✓' : i + 1}</i><span>${t}</span></div>`).join('')}`;
  el.classList.remove('hidden');
}
$('coach').addEventListener('click', e => {
  if (tut) {
    if (e.target.closest('[data-coach=skip]')) { TU.setTutStatus('dismissed'); tut = null; renderCoach(); toast('已略過教學，這一局可以繼續玩下去；「玩法說明」裡可重新開始教學', 5000); }
    const f = e.target.closest('[data-coach=focus]');
    if (f) { const c = R.city(S, +f.dataset.c); flyTo(c.x, c.y, Math.max(V.z, zMin() * 2.2)); }
    return;
  }
  if (e.target.closest('[data-coach=x]')) { coach.off = true; SV.store('pxqx.coach', 'done'); renderCoach(); }
});

// ---------- 每週挑戰 ----------
function chalCard(c, s0) {
  const sc = SC.scenarioById(c.scn), ruler = R.gen(s0, s0.factions[c.fid].ruler);
  return `<div class="chal-card pixbox">${portraitImg(ruler, 56)}<div><b>${esc(c.name)}</b>
    <div class="muted">劇本：${sc.year} 年・${esc(sc.title)}・君主 ${esc(ruler.name)}</div>
    <div>期限 ${c.months} 個月・完成獲得稱號<span class="title-chip">${esc(c.title)}</span></div></div></div>`;
}
function openWeekly() {
  const wc = WK.weeklyChallenge(), done = WK.weekDone(wc.week), titles = WK.earnedTitles();
  const s0 = SC.newScenarioGame(wc.scn, wc.fid, 1);
  openModal(`<button class="btn small close-x" data-a="close">✕</button><h3>本週挑戰・${esc(wc.week)}</h3>
    ${chalCard(wc, s0)}
    <div class="note">${done ? '✓ 本週已完成挑戰！可以再挑戰一次刷新紀錄。' : '所有玩家本週拿到同一題、同一個開局。'}期限內達成目標即獲得稱號，結局時可分享戰報。每週一（台灣時間）換題。</div>
    <div class="foot"><button class="btn red big" data-a="start">開始挑戰</button></div>
    <div class="sec">我的稱號（${titles.length} / ${WK.CHALLENGES.length}）</div>
    <div class="titles">${WK.CHALLENGES.map(c => { const got = titles.find(x => x.id === c.id); return `<span class="title-chip ${got ? 'on' : ''}" title="${esc(c.name)}">${got ? '' : '🔒 '}${esc(c.title)}</span>`; }).join('')}</div>`,
  a => { if (a === 'start') { closeModal(); startChallengeGame(wc); } });
}
function startChallengeGame(wc) {
  S = SC.newScenarioGame(wc.scn, wc.fid, WK.weekSeed(wc.week), { ...getOpt(), role: 'ruler', diff: 'normal' });
  WK.startChallenge(S, wc, wc.week);
  sel = R.citiesOf(S, S.player)[0].id;
  startGame(true);
  toast(`每週挑戰：${wc.name}`, 7000, 'news');
}
function openChalInfo() {
  const ch = S.chal, c = ch && WK.chalById(ch.id); if (!c) return;
  const state = ch.done ? '<b>✓ 已達成</b>' : ch.failed ? '<b>未能在期限內達成</b>' : `剩 <b>${WK.monthsLeft(S)}</b> 個月`;
  openModal(`<button class="btn small close-x" data-a="close">✕</button><h3>每週挑戰・${esc(ch.week)}</h3>
    ${chalCard(c, S)}<div class="note">進度：${esc(WK.progressText(S, c))}<br>${state}</div>`);
}
// 每月結算、劇情後、終局時檢查；quiet 時（終局）只記錄不跳窗
async function chalCheck(quiet) {
  const r = WK.evalChallenge(S); if (!r) return;
  const c = WK.chalById(S.chal.id);
  if (r === 'done') {
    const aw = WK.awardChallenge(c.id, S.chal.week);
    R.log(S, `每週挑戰達成：${c.name}，獲得稱號「${c.title}」。`, 'good');
    if (quiet) return;
    AU.sfx('win');
    const k = await choose('挑戰達成！', `<p>${esc(c.name)}——達成！</p><div class="note">獲得稱號<span class="title-chip on">${esc(c.title)}</span>${aw.fresh ? '' : '（已擁有）'}</div>`, [{ label: '分享戰報', cls: 'red' }, { label: '繼續遊戲' }]);
    if (k === 0) await openReport('chal');
  } else {
    R.log(S, `每週挑戰未達成：${c.name}。`, 'warn');
    if (quiet) return;
    await choose('挑戰未達成', `<p>期限已到，${esc(c.name)}沒有完成。</p><div class="note">進度：${esc(WK.progressText(S, c))}<br>這一局仍可繼續玩下去，下週還有新的挑戰。</div>`, [{ label: '繼續遊戲', cls: 'red' }]);
  }
  renderAll();
}

// ---------- 新手教學：190 年小勢力開局，逐步提示到拿下一個州 ----------
let tut = null;
async function startTutorial() {
  if ($('screen-game').classList.contains('active') && S && !S.over) {
    const k = await choose('開始新手教學？', '<p>目前這一局尚未存檔的進度會遺失（自動存檔保留到上個月）。</p>', [{ label: '開始教學', cls: 'red' }], { closable: true });
    if (k !== 0) return;
  }
  const tmp = SC.newScenarioGame(TU.TUT_SCENARIO, TU.TUT_FACTIONS[0].fid, 1);
  const k = await choose('新手教學・選擇君主', `<p>西元 190 年，天下大亂。選一位只有一座城的君主，跟著提示打下第一場勝仗。</p>
    <div class="glist">${TU.TUT_FACTIONS.map(f => { const g = R.gen(tmp, tmp.factions[f.fid].ruler); return `<div class="grow">${portraitImg({ ...g, faction: f.fid })}<div><div class="nm">${esc(g.name)}</div><div class="muted">${esc(f.blurb)}</div></div></div>`; }).join('')}</div>
    <p class="muted">隨時可按教學視窗的「略過」離開，這一局仍可繼續玩。</p>`,
  TU.TUT_FACTIONS.map((f, i) => ({ label: R.gen(tmp, tmp.factions[f.fid].ruler).name, cls: i ? '' : 'red' })), { closable: true });
  if (k < 0) return;
  if (TU.tutStatus() !== 'done') TU.setTutStatus('started');   // 中途離開，下次回標題仍提示
  const r = TU.newTutorialGame(TU.TUT_FACTIONS[k].fid, undefined, getOpt());
  S = r.s; sel = null;
  startGame(true);
  tut = r.tut; tut.finished = false;
  coach.off = true;
  renderAll();
}
function renderTut(el) {
  const st = TU.tutorialSteps(S, tut, { sel });
  if (st.done) {
    el.innerHTML = `<div class="ch"><b>新手教學・完成！</b></div><div class="cs now"><i>✓</i><span>${esc(tut.zhou)}已在你手中</span></div>`;
    el.classList.add('tut'); el.classList.remove('hidden');
    if (!busy) finishTutorial();
    return;
  }
  const cur = st.steps[st.cur];
  el.innerHTML = `<div class="ch"><b>新手教學 ${st.cur}/${st.steps.length - 1}</b><button class="btn small" data-coach="skip">略過教學</button></div>
    ${st.steps.map((x, i) => `<div class="cs ${x.done ? 'ok' : i === st.cur ? 'now' : ''}"><i>${x.done ? '✓' : i}</i><span>${esc(x.text)}</span></div>`).join('')}
    <div class="tut-hint">${esc(cur.hint)}${cur.focus ? `<button class="btn small" data-coach="focus" data-c="${cur.focus}">查看位置</button>` : ''}</div>`;
  el.classList.add('tut'); el.classList.remove('hidden');
}
function finishTutorial() {
  if (!tut || tut.finished) return;
  tut.finished = true;
  TU.setTutStatus('done');
  const t = tut, c = R.city(S, t.target);
  AU.sfx('win');
  choose('教學完成！', `<p>你攻下了<b>${esc(c.name)}</b>，${esc(t.zhou)}盡歸${esc(R.fac(S, S.player).name)}。這就是逐鹿天下的第一步！</p>
    <div class="note">接下來：用「內政」累積錢糧兵力，「出陣」攻取更多城池，「外交」結盟或勸降。消滅所有勢力即可一統天下。<br>標題畫面還有<b>每週挑戰</b>，完成可獲得稱號。</div>`,
  [{ label: '繼續這一局', cls: 'red' }, { label: '回到標題' }]).then(k => {
    tut = null; renderCoach();
    if (k === 1) initTitle();
  });
}

// ---------- 主畫面 ----------
// 戰爭迷霧：玩家目前的視野（每 60 毫秒內重複使用同一份）
let sightMemo = { at: -1, s: null, set: null };
function sight() {
  const now = performance.now();
  if (sightMemo.s !== S || now - sightMemo.at > 60) sightMemo = { at: now, s: S, set: FG.sightOf(S, S.player) };
  return sightMemo.set;
}
const fogOn = () => FG.fogOn(S);
const seesCity = id => !fogOn() || sight().has(id);
const seesArmy = a => !fogOn() || FG.armySeen(S, S.player, a, sight());
// 據點的兵力等情報文字：看不到時用舊情報或「不明」
function intelTxt(cid) {
  const it = FG.intelOf(S, cid, fogOn() ? sight() : null);
  if (it.seen) return null;
  return it.troops == null ? '情報不明' : `${it.age} 個月前：兵約 ${fmtK(Math.round(it.troops / 500) * 500)}・城防 ${it.wall}・武將 ${it.gens}`;
}
function renderAll() {
  if (!S) return;
  sightMemo.at = -1; FG.observe(S);
  if (selArmy) { const u = AR.targetOf(S, selArmy); if (u && !seesArmy(u)) selArmy = null; }
  renderTop(); renderMap(); renderPanel(); renderIntel(); renderTimeline(); renderCoach();
  if (['map', 'march'].includes(AU.wanted())) AU.music(mapTrack());
}
// 地圖配樂：有我軍在外行軍時換成行軍曲
const mapTrack = () => (S && S.armies.some(a => a.faction === S.player) ? 'march' : 'map');

function renderTop() {
  const f = R.fac(S, S.player);
  $('tb-date').textContent = R.seasonName(S);
  $('tb-fac').innerHTML = facTag(S.player) + (S.hero ? `<span class="hero-chip">${esc(HE.heroGen(S).name)}・${HE.heroRank(S).name}</span>` : `<span class="muted">${R.citiesOf(S, S.player).length} 據點</span>`)
    + (S.chal ? `<button class="chal-chip ${S.chal.done ? 'on' : ''}" data-chal="1" aria-label="每週挑戰進度">⚑<span class="lg"> </span>${S.chal.done ? '達成' : S.chal.failed ? '未達' : `<span class="lg">剩</span>${WK.monthsLeft(S)}<span class="lg">月</span>`}</button>` : '');
  tweenNum($('tb-gold'), f.gold);
  tweenNum($('tb-food'), f.food);
  $('tb-orders').textContent = `${S.orders}`;
  const omax = Math.max(R.calcOrders(S, S.player), S.orders);
  $('tb-pips').innerHTML = Array.from({ length: omax }, (_, i) => `<i class="${i < S.orders ? 'on' : ''}"></i>`).join('');
  // 結束本月：軍令用完才成為主要按鈕；否則顯示剩餘軍令
  const be = $('btn-end'), done = S.orders <= 0;
  be.classList.toggle('red', done); be.classList.toggle('pulse', done && !busy);
  be.innerHTML = done ? '結束本月 ▶' : `結束本月<small>剩 ${S.orders}</small>`; be.title = done ? '' : `本月還有 ${S.orders} 點軍令未用`;
  const cb = $('coalition-banner');
  if (S.coalition) {
    cb.classList.remove('hidden');
    cb.innerHTML = `${esc(S.coalition.name)}<span class="cb-tgt">（目標：${esc(facName(S.coalition.target))}）</span>`;
  } else cb.classList.add('hidden');
}

// 數字滾動：資源變化時像儀表一樣跳動並閃色
function tweenNum(el, v) {
  if (el._v === undefined || !S) { el._v = v; el.textContent = fmt(v); return; }
  if (el._to === v) return;
  const from = el._v, t0 = performance.now(), up = v > (el._to ?? from);
  el._to = v;
  el.classList.remove('up', 'down'); void el.offsetWidth; el.classList.add(up ? 'up' : 'down');
  const step = t => {
    if (el._to !== v) return;
    const k = Math.min(1, (t - t0) / 650), e = 1 - (1 - k) ** 3;
    el._v = from + (v - from) * e; el.textContent = fmt(el._v);
    if (k < 1) requestAnimationFrame(step); else el._v = v;
  };
  requestAnimationFrame(step);
}

// ---------- 地圖視角 ----------
const V = { x: 0, y: 0, z: 2 };
let CW = 1, CH = 1, DPR = 1;
let selArmy = null;
let pickMode = null;     // { set:Set, title, onPick(id), onCancel() }
const zMin = () => Math.max(CW / MAP_W, CH / MAP_H);

// 螢幕 ↔ 邏輯座標
const s2l = (sx, sy) => [V.x + sx / V.z, V.y + sy / V.z];
const l2s = (x, y) => [(x - V.x) * V.z, (y - V.y) * V.z];
// 讓邏輯點 (lx, ly) 落在螢幕 (sx, sy)
function pinTo(lx, ly, sx, sy) {
  const [cx, cy] = s2l(sx, sy); V.x += lx - cx; V.y += ly - cy; clampView(V, CW, CH);
}
function sizeMap() {
  const w = $('mapwrap'), cv = $('map');
  DPR = Math.min(2, window.devicePixelRatio || 1);
  const cw = Math.max(1, w.clientWidth), ch = Math.max(1, w.clientHeight);
  if (cw !== CW || ch !== CH || cv.width !== Math.round(cw * DPR)) {
    const cx = V.x + CW / 2 / V.z, cy = V.y + CH / 2 / V.z;
    CW = cw; CH = ch;
    cv.width = Math.round(CW * DPR); cv.height = Math.round(CH * DPR);
    centerOn(cx, cy);
    labelsDirty = true;
  }
}
function centerOn(x, y, z) {
  if (z) V.z = z;
  clampView(V, CW, CH);
  V.x = x - CW / 2 / V.z; V.y = y - CH / 2 / V.z;
  clampView(V, CW, CH);
}
function zoomAt(sx, sy, f) {
  const [lx, ly] = s2l(sx, sy);
  V.z *= f; clampView(V, CW, CH);
  pinTo(lx, ly, sx, sy);
  drawMap();
}

// 地圖迴圈：約 30fps 檢查一次。鏡頭或部隊移動、選取、停留等狀態有變化才立刻重畫；
// 畫面靜止時只為環境動畫（雲霧、天候、旗幟、路線流光）以較低頻率重畫；被對話框遮住或使用者要求減少動態時完全跳過。
const FRAME_MS = 30, AMBIENT_MS = 66;
let labelsDirty = true;
function renderMap() { labelsDirty = true; }

const disp = new Map();          // 部隊顯示位置（平滑過渡）
let hoverCity = null, hoverArmy = null;
let follow = null;               // 跟拍中的部隊 id
let night = localStorage.getItem('pxqx.night') === '1';
let marchStep = -1;              // 行軍動畫進度（第幾日，0–30），-1 表示未在行軍
let fx = [];                     // 戰火標記
let lastT = 0;

function loop(t) {
  requestAnimationFrame(loop);
  if (!S || !$('screen-game').classList.contains('active') || document.hidden) { lastT = t; return; }
  const dt = Math.min(100, t - lastT);
  if (dt < FRAME_MS) return;
  lastT = t;
  const flying = !!cam;
  stepCam(t);
  const moving = stepDisp(dt);
  if (follow != null) followCam(dt);
  sizeMap();
  const active = flying || moving || labelsDirty || mapSig() !== drawnSig || fx.some(f => f.fade || t - f.t0 < 1700);
  if (active || (t - drawnAt >= AMBIENT_MS && !mapCovered() && !REDUCED.matches)) drawCanvas(t);
  if (labelsDirty || moving || follow != null) { labelsDirty = false; drawLabels(); }
}
requestAnimationFrame(loop);

let drawnSig = '', drawnAt = 0;
const REDUCED = matchMedia('(prefers-reduced-motion: reduce)');
// 影響地圖畫面的狀態摘要：與上次重畫時相同就不必重畫
const mapSig = () => `${V.x}|${V.y}|${V.z}|${CW}|${CH}|${DPR}|${sel}|${selArmy}|${hoverCity}|${hoverArmy}|${follow}|${night}|${!!pickMode}|${S.season}|${mapAssetVersion()}|${(S.bandits || []).length}|${(S.convoys || []).length}`;
const mapCovered = () => { const c = $('modal').classList; return !c.contains('hidden') && !c.contains('docked'); };

function stepDisp(dt) {
  let moving = false;
  const k = 1 - Math.exp(-dt / 120);
  const alive = new Set();
  for (const a of S.armies) {
    alive.add(a.id);
    const p = AR.armyXY(S, a);
    const d = disp.get(a.id);
    if (!d) { disp.set(a.id, { x: p.x, y: p.y }); moving = true; continue; }
    const dist = Math.hypot(p.x - d.x, p.y - d.y);
    if (dist > 70 || dist < 0.02) { if (dist > 70) moving = true; d.x = p.x; d.y = p.y; continue; }
    d.x += (p.x - d.x) * k; d.y += (p.y - d.y) * k; moving = true;
  }
  for (const id of disp.keys()) if (!alive.has(id)) { disp.delete(id); moving = true; }
  return moving;
}

// 部隊剩餘路線的地形分段（從目前位置起）
function armyTerrainSegs(a) {
  if (!a.edge) return AR.routeSegments(a.at, a.path);
  const r = routeOf(a.edge.from, a.edge.to), A = R.city(S, a.edge.from), B = R.city(S, a.edge.to);
  const at = u => [A.x + (B.x - A.x) * u / r.len, A.y + (B.y - A.y) * u / r.len];
  const out = [];
  for (const sg of r.segs) {
    if (sg.b <= a.edge.prog) continue;
    const [x1, y1] = at(Math.max(sg.a, a.edge.prog)), [x2, y2] = at(sg.b);
    out.push({ x1, y1, x2, y2, t: sg.t });
  }
  for (const c of r.cross) if (c.at > a.edge.prog) { const [x1, y1] = at(c.at); out.push({ x1, y1, cross: c }); }
  return out.concat(AR.routeSegments(a.edge.to, a.path.slice(1)));
}

const isThreat = a => a.faction !== S.player && a.path.length > 0 && R.city(S, a.dest).owner === S.player && !R.atPeace(S, S.player, a.faction);

function armyViews() {
  return S.armies.filter(seesArmy).map(a => {
    const p = AR.armyXY(S, a);
    const d = disp.get(a.id) || p;
    const path = a.path.length ? [[d.x, d.y], ...a.path.map(id => { const c = R.city(S, id); return [c.x, c.y]; })] : null;
    const terr = (selArmy === a.id || follow === a.id) && a.path.length ? armyTerrainSegs(a) : null;
    return {
      id: a.id, x: d.x, y: d.y, fid: a.faction, name: AR.leaderOf(S, a).name, troops: R.armyTroops(a), sel: selArmy === a.id || follow === a.id,
      hover: hoverArmy === a.id, path, terr, water: p.water, mine: a.faction === S.player, threat: isThreat(a), moving: !!a.edge || marchStep >= 0 && a.path.length > 0,
    };
  });
}

function drawCanvas(t = performance.now()) {
  sizeMap();
  fx = fx.filter(f => !f.fade || t - f.fade < 700);
  const bl = regionBlend(V.z, zMin());
  const o = {
    dpr: DPR, selected: sel, pick: pickMode ? pickMode.set : null, armies: armyViews(), convoys: convoyViews(), bandits: banditViews(), t, night, fx,
    hover: hoverCity, blend: bl, zhou: focusZhou(),
  };
  if (fogOn()) {
    const seen = sight(), pts = [];
    for (const id of seen) { const c = R.city(S, id); pts.push([c.x, c.y]); }
    for (const a of o.armies) if (a.mine) pts.push([a.x, a.y]);
    o.fog = { seen, pts };
  }
  drawInkMap($('map').getContext('2d'), S, V, o);
  drawMapChrome(bl);
  drawnSig = mapSig(); drawnAt = t;
}

function drawMap() {
  if (!S) return;
  drawCanvas();
  drawLabels();
}

// 部隊圖示在地圖上的縮放（與 inkmap.js 繪製時一致：圖示單位 → 邏輯座標）
const armyScale = () => (2.8 + 1.4 * regionBlend(V.z, zMin())) / V.z;
// 部隊圖示中心在螢幕上的位置（點選、停留判定用）
const armyAt = a => { const ak = armyScale(); return l2s(a.x + 0.6 * ak, a.y - 2 * ak); };
// 目前聚焦的州：州郡圖取畫面中心，天下圖取選取的據點
function focusZhou() {
  if (regionBlend(V.z, zMin()) >= 0.5) return zhouAt(V.x + CW / 2 / V.z, V.y + CH / 2 / V.z);
  const c = sel && R.city(S, sel);
  return c ? zhouOfCity(c) : null;
}
// 天下／州郡分頁與小地圖
let chromeKey = '', miniT = 0, miniKey = '';
function drawMapChrome(bl) {
  const region = bl >= 0.5, z = focusZhou();
  const key = `${region}|${z}`;
  if (key !== chromeKey) {
    chromeKey = key;
    $('tab-world').classList.toggle('on', !region);
    $('tab-region').classList.toggle('on', region);
    $('tab-region').textContent = region && z ? z : '州郡';
    $('minimap').classList.toggle('hidden', !region);
  }
  const now = performance.now();
  if (region && now - miniT > 120) {
    miniT = now;
    const mk = `${V.x}|${V.y}|${V.z}|${CW}|${CH}|${mapAssetVersion()}|${ownerVersion(S)}`;
    if (mk === miniKey) return;
    miniKey = mk;
    const mm = $('minimap');
    drawMinimap(mm.getContext('2d'), S, V, CW / V.z, CH / V.z);
  }
}
const REGION_Z = 2.4;
// 鏡頭平滑移動（縮放以對數內插）
let cam = null;
function flyTo(x, y, z, ms = 420) {
  follow = null;
  cam = { t0: performance.now(), ms, x0: V.x + CW / 2 / V.z, y0: V.y + CH / 2 / V.z, z0: V.z, x, y, z };
}
function stepCam(t) {
  if (!cam) return;
  const u = Math.min(1, (t - cam.t0) / cam.ms), e = u < 0.5 ? 2 * u * u : 1 - (-2 * u + 2) ** 2 / 2;
  const z = Math.exp(Math.log(cam.z0) + (Math.log(cam.z) - Math.log(cam.z0)) * e);
  centerOn(cam.x0 + (cam.x - cam.x0) * e, cam.y0 + (cam.y - cam.y0) * e, z);
  labelsDirty = true;
  if (u >= 1) cam = null;
}
function goWorld() { const cx = V.x + CW / 2 / V.z, cy = V.y + CH / 2 / V.z; flyTo(cx, cy, zMin()); }
function goRegion() {
  const c = R.city(S, sel || (R.citiesOf(S, S.player)[0] || {}).id || 1);
  const z0 = V.z / zMin() < 2.05 ? zMin() * REGION_Z : V.z;
  const [x, y] = V.z / zMin() < 2.05 ? [c.x, c.y] : [V.x + CW / 2 / V.z, V.y + CH / 2 / V.z];
  flyTo(x, y, z0);
}

function drawLabels() {
  const armies = armyViews();
  const bl = regionBlend(V.z, zMin()), minor = bl >= 0.5;
  let html = '';
  // 兵力城防那一行會把名牌拉寬：只有旁邊放得下（或選取中）才顯示，免得名牌疊成一片、點不到下面的城
  const shown = S.cities.filter(c => c.kind === 'city' || minor).map(c => [c.id, ...l2s(c.x, c.y)]);
  const roomy = (c, px, py) => shown.every(([id, x, y]) => id === c.id || Math.abs(x - px) > 120 || Math.abs(y - py) > 26);
  for (const c of S.cities) {
    const picked = pickMode && pickMode.set.has(c.id);
    if (c.kind !== 'city' && !minor && c.id !== sel && !picked) continue;
    let [px, py] = l2s(c.x, c.y);
    py += (c.kind !== 'city' ? 16 : c.size === '大' ? 21 : c.size === '中' ? 18 : 14.5) * nodeScale(bl, V.z) + 1;
    if (px < -50 || py < -20 || px > CW + 50 || py > CH + 10) continue;
    // 州郡圖上的城池資訊牌：多一行兵力與城防
    const info = bl >= 0.9 && c.kind !== 'port' && (c.id === sel || roomy(c, ...l2s(c.x, c.y))) ? !seesCity(c.id) ? '<span class="cinfo fogged"><b>兵</b>？</span>' : `<span class="cinfo"><b>兵</b>${fmtK(c.troops)}<s style="--w:${Math.round(Math.min(1, c.wall / Math.max(1, R.capOf(c))) * 100)}%"></s></span>` : '';
    html += `<div data-id="${c.id}" class="clabel k-${c.kind} ${c.owner === S.player ? 'mine' : ''} ${sel === c.id ? 'sel' : ''} ${picked ? 'pick' : ''} ${info ? 'info' : ''}" style="left:${px.toFixed(1)}px;top:${py.toFixed(1)}px">${c.kind === 'city' ? `<i style="background:${A.facColor(c.owner)};color:${c.owner === 'gong' ? '#2b2118' : '#fff'}">${c.owner ? A.FAC_GLYPH[c.owner] : '－'}</i>` : ''}${c.name}${info}</div>`;
  }
  $('maplabels').innerHTML = html;
  drawPlaques(armies, bl);
  const pb = $('pickbar');
  if (pickMode) { pb.classList.remove('hidden'); $('pick-title').textContent = pickMode.title; } else pb.classList.add('hidden');
  document.body.classList.toggle('picking', !!pickMode);
  const fb = $('followbar'), fa = follow != null && AR.armyOf(S, follow);
  if (fa && !pickMode) {
    fb.classList.remove('hidden');
    $('follow-title').textContent = `跟拍・${AR.leaderOf(S, fa).name}軍${fa.path.length ? `　往${R.city(S, fa.dest).name}` : ''}`;
  } else fb.classList.add('hidden');
  $('mapwrap').querySelector('[data-mz="follow"]').classList.toggle('sel', follow != null);
  $('mapwrap').querySelector('[data-mz="night"]').textContent = night ? '☀' : '☾';
}

// 部隊頭像牌：武將頭像＋姓名兵力，元素重複使用（行軍時每幀更新位置不閃爍）
const plaqueEls = new Map();
let plaqueHits = [];
// 運糧隊與盜賊（地圖上的小圖示）
function convoyViews() {
  return (S.convoys || []).filter(seesArmy).map(v => { const p = AR.armyXY(S, v); return { id: v.id, x: p.x, y: p.y, fid: v.faction, sel: selArmy === v.id, mine: v.faction === S.player, foe: AR.hostile(S, S.player, v.faction) }; });
}
function banditViews() {
  return (S.bandits || []).filter(b => seesCity(b.city)).map(b => { const c = R.city(S, b.city); return { x: c.x, y: c.y, troops: b.troops, kind: c.kind }; });
}
function drawPlaques(armies, bl) {
  const box = $('plaques'), seen = new Set();
  plaqueHits = [];
  for (const a of armies) {
    const compact = bl < 0.3;
    if (compact && !(a.fid === S.player || a.sel || a.hover)) continue;
    let [px, py] = l2s(a.x, a.y);
    py -= 16.5 * (0.65 + 0.35 * bl) * (2.8 + 1.4 * bl);
    if (px < -60 || py < -10 || px > CW + 60 || py > CH + 80) continue;
    seen.add(a.id);
    let el = plaqueEls.get(a.id);
    if (!el) {
      el = document.createElement('div'); el.className = 'aplq';
      el.innerHTML = '<img alt=""><div class="nm"><span></span><em></em></div>';
      box.appendChild(el); plaqueEls.set(a.id, el);
    }
    const ar = AR.armyOf(S, a.id), ld = ar && AR.leaderOf(S, ar);
    const src = ld ? A.portrait(ld, a.fid) : '';
    const img = el.firstChild; if (img.getAttribute('src') !== src) img.setAttribute('src', src);
    const nm = el.lastChild;
    if (nm.firstChild.textContent !== a.name) nm.firstChild.textContent = a.name;
    const tt = fmtK(a.troops); if (nm.lastChild.textContent !== tt) nm.lastChild.textContent = tt;
    el.style.setProperty('--fc', A.facColor(a.fid));
    el.className = `aplq${a.fid === S.player ? ' mine' : ''}${a.sel ? ' sel' : ''}${a.hover ? ' hov' : ''}${compact ? ' compact' : ''}`;
    el.style.transform = `translate(${px.toFixed(1)}px,${py.toFixed(1)}px) translate(-50%,-100%)`;
    // 點擊範圍：頭像圓心
    const r = compact ? 15 : 22;
    plaqueHits.push({ id: a.id, x: px, y: py - (compact ? 19 : 35), r });
  }
  for (const [id, el] of plaqueEls) if (!seen.has(id)) { el.remove(); plaqueEls.delete(id); }
}
const fmtK = n => n >= 10000 ? `${(n / 10000).toFixed(n >= 100000 ? 0 : 1)}萬` : n >= 1000 ? `${Math.round(n / 1000)}千` : `${Math.round(n)}`;

// ---------- 跟拍 ----------
// 剩餘月數
function etaMonths(a) {
  if (!a.path.length) return 0;
  // 依路段地形、編制與行軍方式估算（不含天候）
  return Math.max(0.03, AR.etaDays(S, a) / AR.DAYS);
}
// 下一支「即將交戰」的部隊：優先我軍與來犯敵軍，其次全天下最快抵達敵城者
function nextFollow(exclude) {
  const cand = S.armies.filter(a => a.path.length && a.id !== exclude && seesArmy(a));
  if (!cand.length) return S.armies.find(a => a.id !== exclude && seesArmy(a)) || null;
  const score = a => {
    const dc = R.city(S, a.dest);
    const battle = dc.owner !== a.faction && !(dc.owner && R.atPeace(S, a.faction, dc.owner));
    return etaMonths(a) - (a.faction === S.player || isThreat(a) ? 3 : 0) - (battle ? 1.5 : 0);
  };
  return cand.sort((a, b) => score(a) - score(b))[0];
}
function setFollow(id, quiet) {
  follow = id;
  if (id != null) { selArmy = id; sel = null; renderPanel(); if (!quiet) toast(`鏡頭跟隨${AR.leaderOf(S, AR.armyOf(S, id)).name}軍`); }
  labelsDirty = true;
}
function followCam(dt) {
  let a = AR.armyOf(S, follow);
  if (!a) {
    const n = nextFollow(follow);
    if (!n) { follow = null; labelsDirty = true; return; }
    setFollow(n.id, marchStep >= 0); a = n;
  }
  const d = disp.get(a.id) || AR.armyXY(S, a);
  if (V.z < zMin() * 2.2) V.z += (zMin() * 2.4 - V.z) * (1 - Math.exp(-dt / 400));
  const tx = d.x - CW / 2 / V.z, ty = d.y - CH / 2 / V.z, k = 1 - Math.exp(-dt / 220);
  // 夠近就直接對齊，鏡頭停住後靜態層才能快取
  const near = Math.hypot(tx - V.x, ty - V.y) < 0.02;
  V.x += (tx - V.x) * (near ? 1 : k); V.y += (ty - V.y) * (near ? 1 : k);
  clampView(V, CW, CH);
}

// 指標操作：拖曳、雙指縮放、點選
const ptrs = new Map();
let drag = null, pinch = null;
const wrapXY = e => { const r = $('mapwrap').getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
$('mapwrap').addEventListener('pointerdown', e => {
  if (e.target.closest('.mapui') || !S) return;
  $('mapwrap').setPointerCapture(e.pointerId);
  ptrs.set(e.pointerId, wrapXY(e));
  if (ptrs.size === 1) drag = { p: wrapXY(e), l: s2l(...wrapXY(e)), moved: false };
  else if (ptrs.size === 2) {
    const [a, b] = [...ptrs.values()];
    const [plx, ply] = s2l((a[0] + b[0]) / 2, (a[1] + b[1]) / 2);
    pinch = { d: Math.hypot(a[0] - b[0], a[1] - b[1]) || 1, z: V.z, lx: plx, ly: ply };
    if (drag) drag.moved = true;
  }
});
$('mapwrap').addEventListener('pointermove', e => {
  if (!ptrs.has(e.pointerId)) { if (e.pointerType === 'mouse' && S) hoverAt(e); return; }
  ptrs.set(e.pointerId, wrapXY(e));
  if (pinch && ptrs.size >= 2) {
    const [a, b] = [...ptrs.values()];
    const d = Math.hypot(a[0] - b[0], a[1] - b[1]) || 1, mx = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2;
    V.z = pinch.z * d / pinch.d; clampView(V, CW, CH);
    pinTo(pinch.lx, pinch.ly, mx, my);
    renderMap();
  } else if (drag) {
    const [x, y] = wrapXY(e);
    const dx = x - drag.p[0], dy = y - drag.p[1];
    if (!drag.moved && Math.hypot(dx, dy) > 6) { drag.moved = true; if (follow != null) { follow = null; labelsDirty = true; } }
    if (drag.moved) { pinTo(drag.l[0], drag.l[1], x, y); renderMap(); }
  }
});
const ptrEnd = e => {
  if (!ptrs.has(e.pointerId)) return;
  ptrs.delete(e.pointerId);
  if (ptrs.size < 2) pinch = null;
  if (ptrs.size === 1) { const p = [...ptrs.values()][0]; drag = { p, l: s2l(...p), moved: true }; return; }
  if (ptrs.size === 0) {
    if (drag && !drag.moved && e.type === 'pointerup') mapTap(...wrapXY(e), e.pointerType !== 'mouse');
    drag = null;
  }
};
$('mapwrap').addEventListener('pointerup', ptrEnd);
$('mapwrap').addEventListener('pointerleave', () => { hoverCity = hoverArmy = null; $('maptip').classList.add('hidden'); });

// 據點點選判定：城池圖示跟地圖一起縮放，拉遠時很小，所以判定比圖示寬鬆：
// 1) 點在圖示外框或城名牌上（外擴 pad）就算；2) 否則取最近的據點，手指 34px、滑鼠 22px 內都吸附。
// 同時命中多個時取離據點中心最近的。只算畫面上看得到的據點（天下圖不含關港）。
const SNAP = { touch: 34, mouse: 22 };
function cityHit(sx, sy, touch, only = null) {
  const bl = regionBlend(V.z, zMin()), k = nodeScale(bl, V.z), pad = touch ? 8 : 3;
  const vis = c => only ? only.has(c.id) : (bl >= 0.5 || c.kind === 'city' || c.id === sel);
  const lab = new Map(), wr = $('mapwrap').getBoundingClientRect();
  for (const el of $('maplabels').children) {
    const r = el.getBoundingClientRect();
    lab.set(+el.dataset.id, [r.left - wr.left, r.top - wr.top, r.right - wr.left, r.bottom - wr.top]);
  }
  const inBox = (b, x, y) => b && x >= b[0] - pad && x <= b[2] + pad && y >= b[1] - pad && y <= b[3] + pad;
  let best = null, bd = Infinity, near = null, nd = touch ? SNAP.touch : SNAP.mouse;
  for (const c of S.cities) {
    if (!vis(c)) continue;
    const [px, py] = l2s(c.x, c.y), d = Math.hypot(px - sx, py - sy), nb = nodeBox(c);
    const icon = [px - nb.hw * k, py + nb.top * k, px + nb.hw * k, py + nb.bot * k];
    if ((inBox(icon, sx, sy) || inBox(lab.get(c.id), sx, sy)) && d < bd) { bd = d; best = c; }
    if (d < nd) { nd = d; near = c; }
  }
  return best || near;
}
// 滑鼠停留：據點發光、顯示小卡
function nearAt(sx, sy) {
  const sd = ([px, py]) => Math.hypot(px - sx, py - sy);
  let best = null, bd = 18;
  for (const p of plaqueHits) if (Math.hypot(p.x - sx, p.y - sy) < p.r + 2) return { army: p.id };
  for (const a of armyViews()) { const d = sd(armyAt(a)); if (d < bd) { bd = d; best = { army: a.id }; } }
  if (best) return best;
  const c = cityHit(sx, sy, false);
  return c ? { city: c.id } : null;
}
function hoverAt(e) {
  const tip = $('maptip');
  if (e.target.closest('.mapui')) { tip.classList.add('hidden'); hoverCity = hoverArmy = null; return; }
  const [sx, sy] = wrapXY(e);
  const h = nearAt(sx, sy);
  hoverCity = h && h.city || null; hoverArmy = h && h.army || null;
  $('mapwrap').classList.toggle('hovering', !!h);
  let html;
  if (!h) {
    const [lx, ly] = s2l(sx, sy), hx = hexHere(S, lx, ly);
    if (!hx || hx.b === 'sea') { tip.classList.add('hidden'); return; }
    if (regionBlend(V.z, zMin()) < 0.5) {
      if (!hx.zhou) { tip.classList.add('hidden'); return; }
      html = `<b>${hx.zhou}</b><div>${BIOME[hx.b].n}</div><div class="muted">點一下進入州郡圖</div>`;
    } else {
    const TN = TERRAINS[BIOME[hx.b].move];
    html = `<b>${BIOME[hx.b].n}</b>${hx.owner ? facTag(hx.owner) : ''}<div>${hx.zhou || ''}${hx.river ? `・臨${hx.river}` : ''}</div>`
      + (TN && hx.b !== 'lake' ? `<div>行軍速度 ×${TN.mul}・疲勞 ×${TN.hard}</div>` : '<div>需乘船</div>');
    }
  } else if (h.army) {
    const a = AR.armyOf(S, h.army), ld = AR.leaderOf(S, a), st = armyStatus(a);
    html = `<b>${esc(ld.name)}軍</b> ${facTag(a.faction)}<div>兵 ${fmt(R.armyTroops(a))}・${a.units.length} 將</div>
      <div><span class="st st-${st.k}">${st.t}</span> ${a.path.length ? `往${R.city(S, a.dest).name}・約 ${Math.ceil(etaMonths(a))} 個月` : '待命中'}</div>`;
  } else if (h) {
    const c = R.city(S, h.city), gs = c.owner ? R.gensIn(S, c.id, c.owner).length : 0, ars = armiesAt(c.id).length;
    const ch = hexHere(S, c.x, c.y);
    html = `<b>${c.name}</b> ${facTag(c.owner)}<div>${zhouOfCity(c)}・${KIND_TAG(c)}・${ch ? BIOME[ch.b].n : TERRAIN[c.terrain]}</div><div>${intelTxt(c.id) || `兵 ${fmt(c.troops)}・城防 ${c.wall}・武將 ${gs}`}${ars ? `・部隊 ${ars}` : ''}</div>`;
  }
  tip.innerHTML = html;
  tip.classList.remove('hidden');
  const w = tip.offsetWidth, hh = tip.offsetHeight;
  tip.style.left = Math.min(CW - w - 6, sx + 14) + 'px';
  tip.style.top = (sy + 14 + hh > CH - 34 ? sy - hh - 10 : sy + 14) + 'px';
}
$('mapwrap').addEventListener('pointercancel', ptrEnd);
$('mapwrap').addEventListener('wheel', e => { if (!S) return; e.preventDefault(); zoomAt(...wrapXY(e), Math.exp(-e.deltaY * 0.0015)); }, { passive: false });
window.addEventListener('resize', () => { if (S && $('screen-game').classList.contains('active')) { drawMap(); renderIntel(); } });

$('minimap').addEventListener('pointerdown', e => {
  e.stopPropagation();
  const r = e.currentTarget.getBoundingClientRect(), cv = e.currentTarget;
  const [x, y] = minimapToMap((e.clientX - r.left) / r.width * cv.width, (e.clientY - r.top) / r.height * cv.height, cv.width, cv.height);
  flyTo(x, y, V.z, 300);
});
$('mapwrap').addEventListener('click', e => {
  const b = e.target.closest('[data-mz]');
  if (!b || !S) return;
  const k = b.dataset.mz;
  if (k === 'world') goWorld();
  else if (k === 'region') goRegion();
  else if (k === 'in') zoomAt(CW / 2, CH / 2, 1.4);
  else if (k === 'out') zoomAt(CW / 2, CH / 2, 1 / 1.4);
  else if (k === 'home') { const c = R.city(S, sel || (R.citiesOf(S, S.player)[0] || {}).id || 1); centerOn(c.x, c.y); drawMap(); }
  else if (k === 'cancel' && pickMode) { const pm = pickMode; pickMode = null; drawMap(); sheetFor(); if (pm.onCancel) pm.onCancel(); }
  else if (k === 'follow') {
    if (follow != null) { follow = null; labelsDirty = true; return; }
    const n = (selArmy && AR.armyOf(S, selArmy)) || nextFollow();
    if (!n) { toast('目前地圖上沒有部隊'); return; }
    setFollow(n.id);
  } else if (k === 'unfollow') { follow = null; labelsDirty = true; }
  else if (k === 'more') { b.parentElement.classList.toggle('open'); }
  else if (k === 'mini') { document.body.classList.toggle('mm-on'); b.classList.toggle('sel', document.body.classList.contains('mm-on')); }
  else if (k === 'night') {
    night = !night; SV.store('pxqx.night', night ? '1' : '0'); labelsDirty = true;
    toast(night ? '入夜・城郭燈火通明' : '天明');
  } else if (k === 'intel') {
    intelOpen = !intelOpen; renderIntel();
  }
});

function mapTap(sx, sy, touch = false) {
  if (busy) return;
  const [lx, ly] = s2l(sx, sy);
  const near = (list, at, r) => {
    let best = null, bd = r;
    for (const o of list) { const [px, py] = at(o), d = Math.hypot(px - sx, py - sy); if (d < bd) { bd = d; best = o; } }
    return best;
  };
  if (pickMode) {
    const c = cityHit(sx, sy, true, pickMode.set);
    if (c) { const pm = pickMode; pickMode = null; drawMap(); sheetFor(); pm.onPick(c.id); }
    return;
  }
  const av = near([...armyViews(), ...convoyViews()], armyAt, touch ? 24 : 18);
  if (av) { selArmy = selArmy === av.id ? null : av.id; if (selArmy) sel = null; if (follow != null && selArmy) follow = selArmy; sheetFor(); renderMap(); renderPanel(); renderIntel(); return; }
  const c = cityHit(sx, sy, touch);
  // 天下圖點空地：拉近進入該處的州郡圖
  if (!c && regionBlend(V.z, zMin()) < 0.5 && zhouAt(lx, ly)) { flyTo(lx, ly, zMin() * REGION_Z); return; }
  // 手機：州郡圖點空地顯示該格地形
  if (!c && isNarrow()) {
    const hx = hexHere(S, lx, ly);
    if (hx && hx.b !== 'sea') { const TN = TERRAINS[BIOME[hx.b].move]; toast(`${hx.zhou || ''}・${BIOME[hx.b].n}${hx.river ? `・臨${hx.river}` : ''}${TN && hx.b !== 'lake' ? `・行軍 ×${TN.mul}` : ''}`, 1800); }
  }
  selArmy = null;
  sel = c ? (sel === c.id ? null : c.id) : null;
  sheetFor();
  renderMap(); renderPanel();
}

function enterPick(title, set, onPick, onCancel) {
  if (!set.size) { toast('沒有可以前往的地點'); if (onCancel) onCancel(); return; }
  pickMode = { title, set, onPick, onCancel };
  if (isNarrow()) setSheet('min');
  drawMap();
}

// ---------- 軍情看板（地圖左上） ----------
let intelOpen = window.innerWidth >= 700;
const ST_ORDER = { threat: 0, mine: 1, other: 2 };
function armyStatus(a) {
  const dc = R.city(S, a.dest);
  if (a.ambush && !a.path.length && !a.edge) return { k: 'idle', t: '伏兵' };
  if (a.icpt) return { k: 'attack', t: '迎擊' };
  if (!a.path.length) return { k: 'idle', t: '駐留' };
  if (isThreat(a)) return { k: 'threat', t: '來犯' };
  if (a.edge && AR.armyXY(S, a).water) return { k: 'water', t: '渡江' };
  if (!a.edge && a.at === a.origin && a.last === a.origin) return { k: 'muster', t: '出陣' };
  if (dc.owner === a.faction) return { k: 'back', t: '回師' };
  if (!dc.owner || !R.atPeace(S, a.faction, dc.owner)) return { k: 'attack', t: '進攻' };
  return { k: 'march', t: '行軍' };
}
function renderIntel() {
  if (!S) return;
  const box = $('intel');
  const threats = S.armies.filter(a => isThreat(a) && seesArmy(a)).length;
  $('intel-btn').innerHTML = `軍情${threats ? `<em>${threats}</em>` : ''}`;
  $('intel-btn').classList.toggle('sel', intelOpen);
  box.classList.toggle('hidden', !intelOpen);
  if (!intelOpen) return;
  const list = S.armies.filter(seesArmy).map(a => ({ a, g: isThreat(a) ? 'threat' : a.faction === S.player ? 'mine' : 'other' }))
    .sort((x, y) => ST_ORDER[x.g] - ST_ORDER[y.g] || etaMonths(x.a) - etaMonths(y.a));
  const alive = Object.values(S.factions).filter(f => f.alive);
  const total = S.cities.length;
  const share = alive.map(f => ({ f, n: R.citiesOf(S, f.id).length })).sort((a, b) => b.n - a.n);
  const neutral = S.cities.filter(c => !c.owner).length;
  const mine = list.filter(x => x.g === 'mine').length;
  box.innerHTML = `<div class="ih"><b>天下大勢</b><span class="muted">${R.seasonName(S)}</span></div>
    <div class="share">${share.map(({ f, n }) => `<i style="flex:${n};background:${A.facColor(f.id)}" title="${esc(f.name)} ${n}"></i>`).join('')}<i style="flex:${neutral};background:#56616e" title="中立 ${neutral}"></i></div>
    <div class="slegend">${share.slice(0, 4).map(({ f, n }) => `<span><i style="background:${A.facColor(f.id)}"></i>${esc(f.name)} ${Math.round(n / total * 100)}%</span>`).join('')}</div>
    <div class="ih"><b>軍情看板</b><span class="muted">我軍 ${mine}・來犯 ${threats}・${fogOn() ? '視野內' : '天下'} ${list.length}</span></div>
    <div class="ilist">${list.length ? list.map(({ a, g }) => {
      const ld = AR.leaderOf(S, a), st = armyStatus(a), eta = etaMonths(a);
      const from = a.edge ? R.city(S, a.edge.from).name : R.city(S, a.at).name;
      return `<div class="irow ${g} ${selArmy === a.id ? 'on' : ''}" data-ar="${a.id}"><i class="fg" style="background:${A.facColor(a.faction)};color:${a.faction === 'gong' ? '#2b2118' : '#fff'}">${A.FAC_GLYPH[a.faction] || '－'}</i>
        <span class="nm">${esc(ld.name)}</span><span class="rt">${from}${a.path.length ? `→${R.city(S, a.dest).name}` : ''}</span>
        <span class="st st-${st.k}">${st.t}</span><span class="eta">${a.path.length ? `${Math.ceil(eta)}月` : ''}</span><span class="tr">${fmt(R.armyTroops(a))}</span></div>`;
    }).join('') : '<div class="muted" style="padding:4px">天下暫無兵馬調動</div>'}</div>`;
}
$('intel').addEventListener('click', e => {
  const r = e.target.closest('[data-ar]');
  if (!r || !S) return;
  const a = AR.armyOf(S, +r.dataset.ar); if (!a) return;
  selArmy = a.id; sel = null;
  if (follow != null) follow = a.id; else { const p = disp.get(a.id) || AR.armyXY(S, a); centerOn(p.x, p.y); }
  sheetFor();
  renderMap(); renderPanel(); renderIntel();
  if (window.innerWidth < 700) { intelOpen = false; renderIntel(); }
});

// ---------- 時間軸（地圖下方） ----------
const MONTHS = ['正', '二', '三', '四', '五', '六', '七', '八', '九', '十', '冬', '臘'];
function hist(turn) { S.hist = S.hist || {}; return S.hist[turn] = S.hist[turn] || { b: 0, c: 0 }; }
function renderTimeline() {
  if (!S) return;
  const y0 = S.turn - S.month;
  const me = R.fac(S, S.player);
  const marks = {};
  const add = (turn, m) => { if (turn >= y0 && turn < y0 + 12) (marks[turn - y0] = marks[turn - y0] || []).push(m); };
  add(y0 + 8, { k: 'harvest', t: '秋收' });
  if (S.coalition) add(S.coalition.untilTurn, { k: 'coal', t: `${S.coalition.name}期滿` });
  for (const [fid, until] of Object.entries(me.truce || {})) if (until > S.turn && S.factions[fid] && S.factions[fid].alive) add(until, { k: 'truce', t: `與${facName(fid)}停戰期滿` });
  let html = `<span class="ty">${S.year}</span>`;
  for (let m = 0; m < 12; m++) {
    const turn = y0 + m, h = (S.hist || {})[turn], mk = marks[m] || [];
    const cls = m < S.month ? 'past' : m === S.month ? 'now' : 'fut';
    const tip = [...mk.map(x => x.t), h && h.b ? `戰事 ${h.b}` : '', h && h.c ? `易主 ${h.c}` : ''].filter(Boolean).join('、');
    html += `<div class="tm ${cls}" data-tm="${m}" title="${MONTHS[m]}月${tip ? '：' + tip : ''}">
      ${m === S.month && marchStep >= 0 ? `<i class="prog" style="width:${marchStep / AR.DAYS * 100}%"></i>` : ''}
      <span>${MONTHS[m]}</span>${h && h.b ? `<b class="bt">${h.b}</b>` : ''}${mk.map(x => `<u class="mk ${x.k}"></u>`).join('')}</div>`;
  }
  $('timeline').innerHTML = html;
}
$('timeline').addEventListener('click', e => {
  const c = e.target.closest('[data-tm]');
  if (!c || !S || busy) return;
  const m = +c.dataset.tm, label = `${S.year} 年 ${m + 1} 月`;
  const lines = S.log.filter(l => l.t === label);
  const y0 = S.turn - S.month, me = R.fac(S, S.player), up = [];
  if (m === 8) up.push('九月秋收：各城依農田收穫糧食');
  if (S.coalition && S.coalition.untilTurn === y0 + m) up.push(`${S.coalition.name}約期屆滿`);
  for (const [fid, until] of Object.entries(me.truce || {})) if (until === y0 + m && until > S.turn && S.factions[fid].alive) up.push(`與${facName(fid)}的停戰到期`);
  openModal(`<button class="btn small close-x" data-a="close">✕</button><h3>${S.year} 年 ${MONTHS[m]}月</h3>
    ${up.map(t => `<div class="note">${esc(t)}</div>`).join('')}
    ${lines.length ? lines.map(l => `<div class="logline ${l.kind}">${esc(l.text)}</div>`).join('') : `<div class="muted">${m > S.month ? '尚未到來' : '這個月沒有重大消息'}</div>`}`);
});

// ---------- 面板 ----------
const KIND_TAG = c => c.kind === 'city' ? `${c.size}城` : KIND_NAME[c.kind];
function armiesAt(id) { return S.armies.filter(a => !a.edge && a.at === id); }

// ---------- 手機版資訊抽屜：收起（只剩標題）／半開（標題＋指令）／全開 ----------
const WIDE_MQ = matchMedia('(orientation: landscape) and (min-width: 700px)');
const isNarrow = () => !WIDE_MQ.matches;
const SHEET_STEPS = ['min', 'peek', 'full'];
let sheet = 'peek';
function setSheet(s) {
  sheet = s;
  const el = $('sheet');
  for (const k of SHEET_STEPS) el.classList.toggle('s-' + k, k === s);
  $('sheet-hint').textContent = s === 'full' ? '▼ 收起' : '▲ 詳情';
}
// 依選取狀態調整：點到據點或部隊時至少半開，點空白處就收起讓出地圖
function sheetFor() {
  if (!isNarrow()) return;
  if (sel || selArmy) { if (sheet === 'min') setSheet('peek'); }
  else setSheet('min');
}
{
  const h = $('sheet-handle');
  let y0 = null;
  h.addEventListener('pointerdown', e => { y0 = e.clientY; h.setPointerCapture(e.pointerId); });
  h.addEventListener('pointercancel', () => { y0 = null; });
  h.addEventListener('pointerup', e => {
    if (y0 == null) return;
    const dy = e.clientY - y0, i = SHEET_STEPS.indexOf(sheet);
    y0 = null;
    if (dy < -20) setSheet(SHEET_STEPS[Math.min(2, i + 1)]);
    else if (dy > 20) setSheet(SHEET_STEPS[Math.max(0, i - 1)]);
    else setSheet(sheet === 'peek' ? 'full' : 'peek');
  });
}

let panelKey = '';
function renderPanel() {
  const p = $('panel');
  if (selArmy && !AR.targetOf(S, selArmy)) selArmy = null;
  const key = `${sel}|${selArmy}`;
  if (key !== panelKey) { panelKey = key; requestAnimationFrame(() => { p.scrollTop = 0; }); }
  if (selArmy) { const u = AR.targetOf(S, selArmy); p.innerHTML = u.convoy ? convoyHtml(u) : armyHtml(u); return; }
  if (!sel) { p.innerHTML = overviewHtml(); return; }
  const c = R.city(S, sel);
  const mine = HE.canCommandCity(S, c.id), ours = c.owner === S.player;
  const gens = c.owner ? R.gensIn(S, c.id, c.owner) : [];
  const cap = R.capOf(c), tcap = R.troopCapOf(c);
  const free = mine ? S.generals.filter(g => g.city === c.id && g.status === 'free') : [];
  const known = seesCity(c.id);
  let html = `<div class="ph"><h2>${c.name}</h2>${facTag(c.owner)}<span class="tag" style="background:#344255">${KIND_TAG(c)}</span><span class="muted">${TERRAIN[c.terrain]}</span></div>`;
  if (!known) {
    const it = FG.intelOf(S, c.id, sight());
    html += `<div class="note fog">🌫 <b>不在視野內</b>：${it.troops == null ? '沒有這裡的情報。' : `${it.age} 個月前探得兵力約 ${fmt(Math.round(it.troops / 500) * 500)}、城防 ${it.wall}、武將 ${it.gens} 人，現在可能已經不同。`}<br><span class="muted">己方據點與部隊只看得到一站以內（烽燧每級多一站）。用「計略」的<b>斥候</b>或<b>細作</b>可以探明遠處。</span></div>`;
  } else html += `
    <div class="stats">
      <span>兵力</span>${bar(c.troops, tcap, 'red')}<span>${fmt(c.troops)}</span>
      ${c.kind === 'city' ? `<span>農田</span>${bar(c.farm, cap)}<span>${c.farm}/${cap}</span>` : ''}
      ${c.kind !== 'pass' ? `<span>市集</span>${bar(c.market, cap, 'gold')}<span>${c.market}/${cap}</span>` : ''}
      <span>城防</span>${bar(c.wall, cap, 'blue')}<span>${c.wall}/${cap}</span>
      <span>民心</span>${bar(c.order, 100)}<span>${c.order}</span>
      ${c.owner ? `<span>治安</span>${bar(SE.secOf(c), 100, SE.secOf(c) < 40 ? 'red' : SE.secOf(c) < 60 ? 'gold' : 'blue')}<span>${Math.round(SE.secOf(c))}</span>` : ''}
    </div>`;
  if (known && !ours && FG.spyAt(S, S.player, c.id)) html += `<div class="note">🕵 我方細作潛伏中，還有 ${FG.spyAt(S, S.player, c.id).until - S.turn} 個月。</div>`;
  if (known && c.burn > 0) html += `<div class="note warn">🔥 城破不久，城內外還有焦土與殘垣，約 ${c.burn} 個月後復原。</div>`;
  const bd = known ? SE.banditAt(S, c.id) : null, corps = ours ? CP.corpsOf(S, c.id) : null;
  if (bd) html += `<div class="note warn">🏴 <b>${esc(bd.name)}</b> 約 ${fmt(bd.troops)} 人盤踞城外：每月劫掠金錢、民心 -2、農商受損${ours ? `；人數超過守軍兩倍、民心又低於 ${SE.SEC.riseOrder} 時會爆發<b>民變</b>奪城` : ''}。</div>`;
  if (corps) html += `<div class="note">🚩 <b>${esc(corps.name)}</b>（${esc(R.gen(S, corps.leader).name)}）・方針「${CP.AIMS[corps.aim].name}」：月底由軍團長調度城中待命的武將，不耗你的軍令。<button class="btn small" data-pa="corps">軍團</button></div>`;
  if (known) { const bs = FC.bldList(c); html += `<div class="bld-row"><span class="muted">設施 ${FC.usedSlots(c)}/${FC.slotsOf(c)}</span>${bs.length ? bs.map(n => `<span class="bld">${n}</span>`).join('') : '<span class="muted">尚未建設</span>'}</div>`; }
  if (c.kind === 'pass') html += `<div class="muted">關卡易守難攻，無法開墾與經商。</div>`;
  if (c.kind === 'port') html += `<div class="muted">港口可經水路與其他港口往來，部隊乘船行進較快。</div>`;
  if (mine) {
    const dis = S.orders <= 0 ? 'disabled' : '';
    const ok = { farm: c.kind === 'city', market: c.kind !== 'pass' };
    html += `<div class="actions">
      <button class="btn red" data-pa="muster" ${dis}>出陣<small>令 1</small></button>
      <button class="btn" data-pa="ambush" ${dis} title="在城外埋伏，敵軍經過附近時突襲，對方第一回合混亂">伏兵<small>令 1</small></button>
      <button class="btn" data-pa="transfer" ${dis}>移動<small>令 1</small></button>
      ${['draft', 'farm', 'market', 'wall', 'govern', 'search'].map(a => { const A_ = R.ACTIONS[a]; return `<button class="btn" data-pa="${a}" ${dis || (ok[a] === false ? 'disabled' : '')}>${A_.name}<small>令 1${A_.gold ? `・金 ${A_.gold}` : ''}</small></button>`; }).join('')}
      <button class="btn" data-pa="scheme" ${dis}>計略<small>令 1・金 100+</small></button>
      <button class="btn" data-pa="build" ${dis}>建設<small>令 1・金 ${Math.round(FC.BLD_COST[1] * 0.75)}+</small></button>
      <button class="btn" data-pa="patrol" ${dis} title="提高治安；有盜賊時順手驅散一些">巡察<small>令 1</small></button>
      ${bd ? `<button class="btn red" data-pa="suppress" ${dis}>討伐<small>令 1</small></button><button class="btn" data-pa="pacify" ${dis}>招安<small>令 1・金 ${SE.pacifyCost(bd)}</small></button>` : ''}
      ${S.hero ? '' : '<button class="btn" data-pa="reward">賞賜<small>金 100</small></button>'}
    </div>`;
    if (S.hero && !S.hero.fief.includes(c.id)) html += `<div class="note">你以${HE.heroRank(S).name}身分駐在此城，只能指揮自己${HE.heroRank(S).fief ? '' : `；出陣最多帶 ${fmt(HE.SOLO_TROOPS)} 兵`}。</div>`;
    else if (!corps) html += `<div class="row deleg"><span class="muted">委任</span><span class="seg">${[['', '不委任'], ...Object.entries(CT.POLICIES).map(([k, v]) => [k, v.name])].map(([k, n]) => `<button class="btn small ${(c.policy || '') === k ? 'sel' : ''}" data-pa="pol:${k}" title="${k ? CT.POLICIES[k].desc : '全部親自下令'}">${n}</button>`).join('')}</span></div>
      ${c.policy ? `<div class="muted">月底時城中仍待命的武將會依「${CT.POLICIES[c.policy].name}」自動執行內政（不耗軍令，金保留 ${CT.DELEGATE_RESERVE}）。</div>` : ''}`;
    if (S.orders <= 0) html += `<div class="note">本月軍令已用完，請按「結束本月」。</div>`;
  } else if (ours) {
    html += `<div class="note">此城由主公${esc(R.gen(S, R.fac(S, S.player).ruler).name)}治理${S.hero.rank ? '' : '；累積功績受封後，才能調度城池'}。</div>`;
  } else {
    const peace = c.owner && R.atPeace(S, S.player, c.owner);
    if (peace) html += `<div class="note">與${facName(c.owner)}${R.fac(S, S.player).alliance[c.owner] ? '同盟中' : '停戰中'}，無法出征。</div>`;
    else if (bestSource(c.id)) html += `<div class="actions"><button class="btn red" data-pa="attackthis" ${S.orders <= 0 ? 'disabled' : ''}>出征此地</button></div>`;
    if (c.owner) html += `<div class="muted" style="margin-top:6px">與我方關係：${R.fac(S, S.player).relations[c.owner] || 0}</div>`;
  }
  const here = armiesAt(c.id).filter(seesArmy);
  if (!known) { p.innerHTML = html; return; }
  if (here.length) html += `<div class="sec">駐留部隊</div><div class="glist">${here.map(armyRow).join('')}</div>`;
  html += `<div class="sec">武將（${gens.length}）</div><div class="glist">${gens.map(g => genRow(g, mine)).join('') || '<span class="muted">無武將駐守</span>'}</div>`;
  if (free.length) html += `<div class="sec">在野人才</div><div class="glist">${free.map(g => genRow(g, false)).join('')}</div><div class="muted">可用「訪賢」再次登用。</div>`;
  p.innerHTML = html;
}

function armyRow(a) {
  const ld = AR.leaderOf(S, a);
  const where = a.edge ? `${R.city(S, a.edge.from).name}→${R.city(S, a.edge.to).name}` : R.city(S, a.at).name;
  return `<div class="grow" data-ar="${a.id}">${portraitImg(ld, 32)}<div><div class="nm">${esc(ld.name)}軍</div><div class="st"><span>${facName(a.faction)}</span><span>兵 ${fmt(R.armyTroops(a))}</span></div></div>
    <span class="muted">${where}${a.path.length ? `<br>往 ${R.city(S, a.dest).name}` : ''}</span></div>`;
}

function genRow(g, showDone, extra = '', hl = null) {
  const isRuler = g.faction && R.fac(S, g.faction).ruler === g.id;
  const st = k => `<span class="${hl && hl.stat === k ? 'hl' : ''}">${STAT_NAME[k]}${g[k]}</span>`;
  return `<div class="grow ${extra}" data-g="${g.id}">${portraitImg(g)}<div><div class="nm">${isRuler ? '👑' : ''}${esc(g.name)}</div>
    <div class="st">${st('str')}${st('int')}${st('pol')}${st('cha')}</div></div>
    ${hl && hl.preview ? `<span class="pv">${hl.preview}</span>` : showDone ? `<span class="done">${genState(g)}</span>` : ''}</div>`;
}
// 武將狀態：出陣中／赴任中（剩幾個月）／已行動／待命
const genState = g => g.army ? '出陣中' : g.travel ? (g.travel.left > 1 ? `赴任中・${g.travel.left} 個月` : '赴任中') : g.acted ? '已行動' : '待命';
const genWhere = g => g.army ? `${AR.leaderOf(S, AR.armyOf(S, g.army)).name}軍` : g.travel ? `${R.city(S, g.travel.from).name}→${R.city(S, g.travel.to).name}途中` : g.city ? R.city(S, g.city).name : '－';

// 武將扮演：主角的官位、功績與封地
function heroHtml() {
  const g = HE.heroGen(S), rk = HE.heroRank(S), nx = HE.nextRank(S), m = HE.merit(S), ind = HE.canIndependence(S);
  return `<div class="hero-box"><div class="ph">${portraitImg(g, 40)}<div><h2>${esc(g.name)}</h2><div class="muted">${esc(R.fac(S, S.player).name)}麾下・<b>${rk.name}</b></div></div></div>
    <div class="stats"><span>功績</span>${nx ? bar(m, nx.merit, 'gold') : '<span></span>'}<span>${m}${nx ? ` / ${nx.merit}` : ''}</span>
    <span>所在</span><span>${g.army ? '出陣中' : g.travel ? '赴任途中' : R.city(S, g.city).name}</span><span></span>
    <span>封地</span><span>${S.hero.fief.map(id => R.city(S, id).name).join('、') || '無'}</span><span></span></div>
    <div class="muted">${rk.desc}。${nx ? `功績滿 ${nx.merit} 升為${nx.name}。` : ''}內政、作戰、施計都會累積功績，親自攻下據點另加 ${HE.CAPTURE_MERIT}。</div>
    ${S.hero.rank >= HE.INDEP_RANK ? `<div class="actions"><button class="btn red" data-pa="indep" ${ind.ok ? '' : 'disabled'}>起兵自立${ind.ok ? '' : `<small>${esc(ind.msg)}</small>`}</button></div>` : ''}</div>`;
}

function overviewHtml() {
  const f = R.fac(S, S.player);
  const cs = R.citiesOf(S, S.player);
  const ars = AR.armiesOf(S, S.player);
  const foes = S.armies.filter(a => a.faction !== S.player && !R.atPeace(S, S.player, a.faction) && R.city(S, a.dest).owner === S.player && seesArmy(a));
  return `${S.hero ? heroHtml() : ''}<div class="ph"><h2>${esc(f.name)}軍</h2>${facTag(S.player)}</div>
    <div class="stats"><span>據點</span><span>${cs.length} / ${S.cities.length}</span><span></span>
    <span>總兵力</span><span>${fmt(R.totalTroops(S, S.player))}</span><span></span>
    <span>武將</span><span>${R.gensOf(S, S.player).length}</span><span></span>
    <span>軍令</span><span>${S.orders} / ${R.calcOrders(S, S.player)}</span><span></span>
    <span>爵位</span><span>${esc(R.rankTitle(S, S.player))}${S.emperor === S.player ? '・奉天子' : ''}</span><span></span>
    <span>名望</span><span>${RF.fameOf(S, S.player)}（每月 +${RF.fameGain(S, S.player)}）</span><span><button class="btn small" data-pa="reform">制度 ${Object.keys(f.reforms || {}).length}/${Object.keys(RF.REFORMS).length}</button></span></div>
    ${foes.length ? `<div class="sec" style="color:var(--cinnabar)">⚠ 來犯敵軍</div><div class="glist">${foes.map(armyRow).join('')}</div>` : ''}
    ${ars.length ? `<div class="sec">出陣部隊</div><div class="glist">${ars.map(armyRow).join('')}</div>` : ''}
    ${(() => { const bs = (S.bandits || []).filter(b => R.city(S, b.city).owner === S.player); return bs.length ? `<div class="sec" style="color:var(--cinnabar)">🏴 盜賊</div><div class="glist">${bs.map(b => `<div class="grow" data-cc="${b.city}"><b>${R.city(S, b.city).name}</b><span class="muted">${esc(b.name)}</span><span>${fmt(b.troops)} 人</span><span class="done">治安 ${Math.round(SE.secOf(R.city(S, b.city)))}</span></div>`).join('')}</div>` : ''; })()}
    ${S.hero ? '' : `<div class="sec">軍團</div><div class="row"><button class="btn small" data-pa="corps">軍團編制</button><span class="muted">${CP.corpsList(S).length ? CP.corpsList(S).map(k => `${esc(k.name)}（${esc(R.gen(S, k.leader).name)}・${CP.AIMS[k.aim].name}・${k.cities.length} 城）`).join('　') : '把後方或一條戰線交給軍團長自動處理，不耗軍令'}</span></div>`}
    <div class="sec">我方據點</div>
    ${S.hero ? '' : `<div class="row"><span class="muted">委任</span><button class="btn small" data-pa="polall:bal">全部委任（均衡）</button><button class="btn small" data-pa="polall:">全部解除</button><span class="muted">${cs.filter(c => c.policy).length} / ${cs.length} 城委任中</span></div>`}
    <div class="glist">${cs.map(c => `<div class="grow" data-cc="${c.id}"><b>${c.name}</b><span class="muted">${KIND_TAG(c)}${CP.corpsOf(S, c.id) ? `・${esc(CP.corpsOf(S, c.id).name)}` : c.policy ? `・委任${CT.POLICIES[c.policy].name}` : ''}</span>
      <span>兵 ${fmt(c.troops)}</span><span class="done">${R.gensIn(S, c.id, S.player).filter(g => !g.acted).length} 人待命</span></div>`).join('')}</div>
    <div class="sec">時令</div><div class="stats">
      <span>季節</span><span>${['春', '夏', '秋', '冬'][S.season]}${S.season === 3 ? '・行軍減速兩成' : ''}</span><span></span>
      <span>秋收</span><span>${S.month === 8 ? '本月' : `${(8 - S.month + 12) % 12} 個月後`}</span><span></span>
      <span>軍糧</span><span>出陣部隊每月耗 ${fmt(ars.reduce((t, a) => t + R.armyTroops(a) * AR.FOOD_RATE, 0))}</span><span></span></div>
    <div class="note">點地圖上的據點或部隊查看詳情。右上角可<b>跟拍</b>部隊、切換<b>晝夜</b>；地圖下方時間軸可查看各月大事。</div>`;
}

function armyHtml(a) {
  const mine = a.faction === S.player && (!S.hero || a.units.some(u => HE.commandable(S, R.gen(S, u.genId))));
  const ld = AR.leaderOf(S, a);
  const tot = R.armyTroops(a);
  const from = a.edge ? a.edge.to : a.at;
  const days = AR.etaDays(S, a);
  const foodM = tot ? a.food / (tot * AR.FOOD_RATE) : 99;
  const td = a.today, fat = Math.round(a.fat || 0), mode = AR.MODES[a.mode || 'normal'];
  const wNow = WEATHER[AR.armyWeather(S, a, 0)];
  const where = a.edge ? `${R.city(S, a.edge.from).name} 往 ${R.city(S, a.edge.to).name} 途中` : `駐留${R.city(S, a.at).name}`;
  let html = `<div class="ph"><h2>${esc(ld.name)}軍</h2>${facTag(a.faction)}</div>
    <div class="stats"><span>位置</span><span>${where}</span><span></span>
    <span>目的地</span><span>${a.path.length ? `${R.city(S, a.dest).name}（約 ${Math.max(1, Math.ceil(days))} 日）` : '待命'}</span><span></span>
    <span>兵力</span><span>${fmt(tot)}</span><span></span>
    <span>行軍</span><span>${mode.name}・日行約 ${Math.round(AR.armyPace(a))} 里（平地）</span><span></span>
    <span>疲勞</span>${bar(fat, 100, fat >= 70 ? 'red' : fat >= 40 ? 'gold' : '')}<span>${fat}</span>
    <span>天候</span><span>${wNow.icon} ${wNow.name}${td ? `・上月末${td.rest ? '休整' : `日行 ${td.li} 里`}${td.t ? `（${TERRAINS[td.t].name}）` : ''}` : ''}</span><span></span>
    ${mine ? `<span>糧草</span><span>${fmt(a.food)}（約 ${foodM < 1 ? `${Math.max(0, Math.round(foodM * 30))} 日` : `${foodM.toFixed(1)} 個月`}）</span><span></span>` : ''}</div>
    ${a.path.length ? terrainBar(a.edge ? a.edge.from : a.at, a.path) : ''}`;
  if (a.icpt && (mine || a.faction === S.player)) { const t0 = AR.targetOf(S, a.icpt); html += `<div class="note">⚔ ${t0 && t0.convoy ? '劫糧' : '迎擊'}中：追擊${t0 ? (t0.convoy ? `${esc(facName(t0.faction))}的運糧隊` : `${esc(facName(t0.faction))}軍${esc(AR.leaderOf(S, t0).name)}`) : '敵軍'}，剩約 ${Math.max(0, Math.round(a.icptLeft || 0))} 日；追上就打野戰，不攻城。</div>`; }
  if (AR.lurking(a) && (mine || a.faction === S.player)) html += `<div class="note">🌿 伏兵中：敵軍行經${esc(R.city(S, a.at).name)}附近時突襲（剩 ${a.ambush} 個月）。入城即解除。</div>`;
  if (!mine && AR.hostile(S, S.player, a.faction) && !S.over) html += `<div class="actions"><button class="btn red" data-pa="icpt" ${S.orders <= 0 ? 'disabled' : ''}>迎擊<small>令 1</small></button></div><div class="muted">從附近的己方據點出兵追上它打野戰；追擊 ${AR.ICPT_DAYS} 日內未追上就回城。</div>`;
  if (mine) {
    const atOwn = !a.edge && R.city(S, a.at).owner === S.player;
    html += `<div class="actions">
      <button class="btn red" data-pa="reroute">改變目的地</button>
      ${a.path.length ? `<button class="btn" data-pa="halt">${a.edge ? '在下一據點停下' : '原地待命'}</button>` : ''}
      ${atOwn ? `<button class="btn" data-pa="enter">入城</button>` : `<button class="btn" data-pa="recall">撤回</button>`}
    </div>
    <div class="row"><span class="muted">行軍方式</span><span class="seg">${Object.entries(AR.MODES).map(([k, m]) => `<button class="btn small ${(a.mode || 'normal') === k ? 'sel' : ''}" data-pa="mode:${k}" title="${m.desc}">${m.name}</button>`).join('')}</span></div>
    <div class="muted">${mode.desc}。疲勞越高，戰鬥時攻擊越弱、受創越重。</div>`;
    if (fat >= 70) html += `<div class="note">⚠ 士卒疲憊，建議改為緩行或入城休整再戰。</div>`;
    const cv = SP.convoyFor(S, a.id);
    if (cv) html += `<div class="note">🛒 運糧隊在路上：糧 ${fmt(cv.food)}，約 ${SP.convoyEta(S, cv)} 日後送到。被敵軍攔到就會被劫走。</div>`;
    else html += `<div class="row"><button class="btn small" data-pa="supply">催糧</button><span class="muted">請後方運糧（不耗軍令）。隨軍最多帶 ${SP.CARRY_MONTHS} 個月的糧；糧草剩不到半個月時${S.opt.supply === false ? '不會' : '會'}自動運補。</span><button class="btn small" data-pa="autosupply">${S.opt.supply === false ? '開啟' : '關閉'}自動運補</button></div>`;
    if (foodM < 1 && !cv) html += `<div class="note">⚠ 糧草即將耗盡，斷糧後士兵每月逃散一成半。</div>`;
  }
  html += `<div class="sec">武將</div><div class="glist">${a.units.map(u => {
    const g = R.gen(S, u.genId);
    return `<div class="grow" data-g="${g.id}">${portraitImg(g)}<div><div class="nm">${esc(g.name)}</div><div class="st"><span>勇${g.str}</span><span>謀${g.int}</span></div></div><span class="muted">${u.elite ? EL.ELITES[u.elite].name : T.TYPES[u.type].name}</span><b>${fmt(u.troops)}</b></div>`;
  }).join('')}</div>`;
  return html;
}

// 運糧隊面板
function convoyHtml(v) {
  const a = AR.armyOf(S, v.to), mine = v.faction === S.player;
  const where = v.edge ? `${R.city(S, v.edge.from).name} 往 ${R.city(S, v.edge.to).name} 途中` : `在${R.city(S, v.at).name}`;
  let html = `<div class="ph"><h2>運糧隊</h2>${facTag(v.faction)}</div>
    <div class="stats"><span>位置</span><span>${where}</span><span></span>
    <span>送往</span><span>${a ? `${esc(AR.leaderOf(S, a).name)}軍（約 ${SP.convoyEta(S, v)} 日）` : '—'}</span><span></span>
    ${mine ? `<span>糧草</span><span>${fmt(v.food)}</span><span></span>` : ''}</div>`;
  if (mine) html += `<div class="note">運糧隊沒有護衛，被敵軍部隊攔到就會被劫走。派兵沿途護送，或先掃清糧道上的敵軍。</div>`;
  else if (AR.hostile(S, S.player, v.faction) && !S.over) html += `<div class="actions"><button class="btn red" data-pa="icpt" ${S.orders <= 0 ? 'disabled' : ''}>劫糧<small>令 1</small></button></div><div class="muted">從附近的己方據點出兵攔截；追上就奪走七成糧草，對方部隊斷糧後每月逃散一成半。</div>`;
  return html;
}

$('panel').addEventListener('click', e => {
  if (busy) return;
  if (isNarrow() && sheet === 'min') { setSheet('peek'); return; }
  const ar = e.target.closest('[data-ar]');
  if (ar) { selArmy = +ar.dataset.ar; sel = null; const a = AR.armyOf(S, selArmy); const p = AR.armyXY(S, a); centerOn(p.x, p.y); renderMap(); renderPanel(); return; }
  const cc = e.target.closest('[data-cc]');
  if (cc) { sel = +cc.dataset.cc; selArmy = null; const c = R.city(S, sel); centerOn(c.x, c.y); renderMap(); renderPanel(); return; }
  const a = e.target.closest('[data-pa]')?.dataset.pa;
  if (a) { panelAction(a); return; }
  const g = e.target.closest('[data-g]');
  if (g) openGeneral(+g.dataset.g);
});

function needOrder() {
  if (S.orders <= 0) { toast('軍令不足'); return false; }
  return true;
}

function panelAction(a) {
  if (a === 'corps') { openCorps(); return; }
  if (a === 'reform') { openReform(); return; }
  if (selArmy) { armyAction(a, AR.targetOf(S, selArmy)); return; }
  if (a === 'indep') {
    const fief = S.hero.fief.map(id => R.city(S, id).name).join('、');
    choose('起兵自立？', `<p>帶著封地（${esc(fief)}）與城中武將脫離${esc(R.fac(S, S.player).name)}，自立為一方諸侯。舊主將視你為死敵。</p>`, [{ label: '起兵自立', cls: 'red' }, { label: '再想想' }], { closable: true }).then(k => {
      if (k !== 0) return;
      const r = HE.independence(S);
      toast(r.msg, 5000); if (r.ok) { AU.sfx('horn'); S.orders = R.calcOrders(S, S.player); achToast(); }
      renderAll();
    });
    return;
  }
  if (a.startsWith('polall:')) {
    const k = a.slice(7) || null;
    for (const c of R.citiesOf(S, S.player)) c.policy = k;
    toast(k ? `所有城池改為委任「${CT.POLICIES[k].name}」` : '已解除所有委任'); renderAll(); return;
  }
  const c = R.city(S, sel);
  if (a.startsWith('pol:')) { c.policy = a.slice(4) || null; renderPanel(); return; }
  if (a === 'muster') { if (needOrder()) openMuster(c.id, null); return; }
  if (a === 'ambush') { if (needOrder()) openMuster(c.id, c.id, { kind: 'ambush' }); return; }
  if (a === 'attackthis') {
    if (!needOrder()) return;
    const src = bestSource(c.id);
    if (!src) { toast('附近沒有可以出陣的據點'); return; }
    openMuster(src, c.id); return;
  }
  if (a === 'reward') { openReward(c.id); return; }
  if (a === 'transfer') { if (needOrder()) openTransfer(c.id); return; }
  if (a === 'scheme') { if (needOrder()) openScheme(c.id); return; }
  if (a === 'build') { if (needOrder()) openBuild(c.id); return; }
  if (a === 'patrol' || a === 'suppress' || a === 'pacify') { if (needOrder()) pickSecurity(c.id, a); return; }
  if (!needOrder()) return;
  pickGeneral(c.id, a);
}

// 能最快抵達目標、且有待命武將與兵力的己方據點
function bestSource(to) {
  let best = null, bm = Infinity;
  for (const c of R.citiesOf(S, S.player)) {
    if (c.troops < 500 || !R.gensIn(S, c.id, S.player).some(g => !g.acted)) continue;
    const p = AR.findPath(S, S.player, c.id, to);
    if (!p) continue;
    const m = AR.pathMonths(S, S.player, c.id, p);
    if (m < bm) { bm = m; best = c.id; }
  }
  return best;
}

function reachableFrom(fromIds, fid = S.player) {
  const set = new Set();
  for (const c of S.cities) {
    if (fromIds.includes(c.id)) continue;
    if (fromIds.some(f => AR.findPath(S, fid, f, c.id))) set.add(c.id);
  }
  return set;
}

function armyAction(act, a) {
  if (!a) return;
  // 玩家親自下達行軍指令時，取消迎擊與伏兵
  if (['reroute', 'halt', 'recall'].includes(act)) { a.icpt = null; a.icptLeft = 0; a.ambush = 0; }
  if (act === 'supply') { const r = SP.sendConvoy(S, a); toast(r.msg, 3500); if (r.ok) R.log(S, r.msg); renderAll(); return; }
  if (act === 'autosupply') { S.opt.supply = S.opt.supply === false; toast(S.opt.supply ? '已開啟自動運補' : '已關閉自動運補：糧草要自己催'); renderPanel(); return; }
  if (act === 'icpt') {
    if (!needOrder()) return;
    const set = new Set(R.citiesOf(S, S.player).filter(c => R.gensIn(S, c.id, S.player).some(g => !g.acted && !g.travel && HE.commandable(S, g)) && c.troops >= 100 && AR.canIntercept(S, S.player, c.id, a.id).ok).map(c => c.id));
    if (!set.size) { toast('附近沒有可以出兵迎擊的據點'); return; }
    const tid = a.id;
    enterPick(a.convoy ? '劫糧：選擇出兵的己方據點' : `迎擊${AR.leaderOf(S, a).name}軍：選擇出兵的己方據點`, set, id => openMuster(id, null, { kind: 'icpt', target: tid }), () => renderAll());
    return;
  }
  if (act.startsWith('mode:')) { a.mode = act.slice(5); toast(`改為${AR.MODES[a.mode].name}`); renderAll(); return; }
  if (act === 'reroute') {
    const ends = a.edge ? [a.edge.from, a.edge.to] : [a.at];
    const set = new Set(reachableFrom(ends));
    if (a.edge) ends.forEach(id => set.add(id));
    enterPick(`${AR.leaderOf(S, a).name}軍：選擇新的目的地`, set, id => {
      const r = AR.reroute(S, a, id);
      toast(r.msg); renderAll();
    }, () => renderAll());
  } else if (act === 'halt') {
    if (a.edge) { a.path = [a.edge.to]; a.dest = a.edge.to; } else { a.path = []; a.dest = a.at; }
    toast('部隊將停下待命'); renderAll();
  } else if (act === 'enter') {
    const r = AR.disband(S, a); toast(r.msg);
    if (r.ok) { sel = a.at; selArmy = null; }
    renderAll();
  } else if (act === 'recall') {
    const own = R.citiesOf(S, S.player).map(c => c.id);
    let best = null, bm = Infinity;
    for (const id of own) {
      const ends = a.edge ? [a.edge.from, a.edge.to] : [a.at];
      for (const f of ends) { const p = AR.findPath(S, S.player, f, id); if (p) { const m = AR.pathMonths(S, S.player, f, p); if (m < bm) { bm = m; best = id; } } }
    }
    if (best == null) { toast('找不到可以撤回的據點'); return; }
    const r = AR.reroute(S, a, best); toast(r.ok ? `撤回${R.city(S, best).name}` : r.msg); renderAll();
  }
}

const ACT_STAT = { farm: 'pol', market: 'pol', wall: 'pol', draft: 'cha', govern: 'pol', search: 'cha' };
const STAT_NAME = { str: '勇', int: '謀', pol: '治', cha: '德' };

function pickGeneral(cid, act) {
  const c = R.city(S, cid);
  const A_ = R.ACTIONS[act];
  const st = ACT_STAT[act];
  const gens = R.gensIn(S, cid, S.player).filter(g => HE.commandable(S, g)).sort((x, y) => y[st] - x[st]);
  openModal(`<button class="btn small close-x" data-a="close">✕</button><h3>${A_.name}・${c.name}</h3>
    <div class="note">${A_.desc}${A_.gold ? `（花費金 ${A_.gold}）` : ''}。依「${STAT_NAME[st]}」決定效果，請選擇負責的武將：</div>
    <div class="glist">${gens.map(g => genRow(g, true, g.acted ? 'dis' : '', { stat: st, preview: g.acted ? '' : R.actionPreview(S, cid, g, act) })).join('')}</div>`,
  (a, el) => {
    const gid = +el.closest('[data-g]')?.dataset.g;
    if (!gid) return;
    const r = R.doCityAction(S, S.player, cid, gid, act);
    if (!r.ok) { toast(r.msg); return; }
    S.orders--;
    closeModal(); toast(r.msg, 3500); R.log(S, r.msg);
    renderAll();
  }, { dock: true });
  $('modal-box').querySelectorAll('.grow').forEach(el => el.setAttribute('data-a', 'g'));
}

// ---------- 治安：巡察、討伐、招安 ----------
function pickSecurity(cid, kind) {
  const c = R.city(S, cid), b = SE.banditAt(S, cid);
  const K = {
    patrol: { name: '巡察', stat: 'str', desc: '帶兵巡視城郊，提高治安；有盜賊時順手驅散一些。治安越低越容易冒出盜賊。', pv: g => `治安 +${SE.patrolGain(g)}`, run: g => SE.patrol(S, S.player, cid, g) },
    suppress: { name: '討伐', stat: 'str', desc: b ? `出兵剿滅${b.name}（約 ${fmt(b.troops)} 人）。打贏可收編降眾、奪回贓物，治安 +20；打輸折損一成半兵力。` : '', pv: g => `勝算 ${SE.suppressChance(S, cid, g)}%`, run: g => SE.suppress(S, S.player, cid, g) },
    pacify: { name: '招安', stat: 'cha', desc: b ? `花金 ${SE.pacifyCost(b)} 收編${b.name}：成功後六成賊眾編入守軍；不成則白花一半的錢。` : '', pv: g => `成功率 ${SE.pacifyChance(S, cid, g)}%`, run: g => SE.pacify(S, S.player, cid, g) },
  }[kind];
  const gens = R.gensIn(S, cid, S.player).filter(g => HE.commandable(S, g) && !g.travel).sort((x, y) => y[K.stat] - x[K.stat]);
  openModal(`<button class="btn small close-x" data-a="close">✕</button><h3>${K.name}・${c.name}</h3>
    <div class="note">${K.desc} 請選擇負責的武將：</div>
    <div class="glist">${gens.map(g => genRow(g, true, g.acted ? 'dis' : '', { stat: K.stat, preview: g.acted ? '' : K.pv(g) })).join('') || '<span class="muted">城中沒有可以派遣的武將</span>'}</div>`,
  (a, el) => {
    const gid = +el.closest('[data-g]')?.dataset.g;
    if (!gid) return;
    const r = K.run(gid);
    if (!r.ok) { toast(r.msg); return; }
    S.orders--;
    closeModal(); toast(r.msg, 5000); R.log(S, r.msg, r.win === false ? 'warn' : r.win ? 'good' : '');
    AU.sfx(r.win === false ? 'thud' : r.win ? 'up' : 'click');
    renderAll();
  }, { dock: true });
  $('modal-box').querySelectorAll('.grow').forEach(el => el.setAttribute('data-a', 'g'));
}

// ---------- 移動（調動武將） ----------
// 先在地圖上選己方目的地，再勾選要移動的武將；路程越遠赴任越久
function openTransfer(from) {
  const src = R.city(S, from);
  const avail = R.gensIn(S, from, S.player).filter(g => !g.acted && HE.commandable(S, g));
  if (!avail.length) { toast(`${src.name}沒有待命的武將`); return; }
  const set = new Set(R.citiesOf(S, S.player).filter(c => c.id !== from && AR.transferRoute(S, S.player, from, c.id)).map(c => c.id));
  if (!set.size) { toast('沒有可以前往的己方據點'); return; }
  const picked = new Set();
  const draw = to => {
    const t = R.city(S, to), rt = AR.transferRoute(S, S.player, from, to);
    const here = R.gensIn(S, to, S.player).length;
    const eta = rt.months > 1 ? `約 ${Math.ceil(rt.days)} 日・<b>${rt.months} 個月</b>後抵達，途中無法執行指令` : `約 ${Math.max(1, Math.ceil(rt.days))} 日・本月內抵達，下個月即可行動`;
    openModal(`<button class="btn small close-x" data-a="close">✕</button><h3>移動・${src.name} → ${t.name}</h3>
      <div class="row"><b>${t.name}</b><span class="muted">${KIND_TAG(t)}・兵 ${fmt(t.troops)}・現有武將 ${here} 人</span><button class="btn small" data-a="dest">更改</button></div>
      ${terrainBar(from, rt.path)}
      <div class="note">${eta}。武將輕騎赴任，不帶兵；要調兵請用「出陣」並以己方據點為目的地。</div>
      <div class="sec">選擇武將（可多選）</div>
      <div class="glist">${avail.map(g => genRow(g, false, picked.has(g.id) ? 'sel' : '', { preview: picked.has(g.id) ? '✓ 移動' : '' })).join('')}</div>
      <div class="foot sticky"><button class="btn red big" data-a="go" ${picked.size ? '' : 'disabled'}>移動 ${picked.size || ''} 人（軍令 1）</button></div>`,
    (a, el) => {
      if (a === 'g') { const id = +el.dataset.g; if (picked.has(id)) picked.delete(id); else picked.add(id); draw(to); }
      else if (a === 'dest') { if (isNarrow()) closeModal(); enterPick(`${src.name}移動：點選目的地`, set, draw, isNarrow() ? () => draw(to) : null); }
      else if (a === 'go') {
        if (!needOrder()) return;
        const r = AR.transfer(S, S.player, from, to, [...picked]);
        if (!r.ok) { toast(r.msg); return; }
        S.orders--;
        closeModal(); toast(r.msg, 3500); R.log(S, r.msg);
        renderAll();
      }
    }, { dock: true });
    $('modal-box').querySelectorAll('.glist .grow').forEach(el => el.setAttribute('data-a', 'g'));
  };
  enterPick(`${src.name}移動武將：點選己方目的地`, set, draw, null);
}

// ---------- 計略 ----------
// 由城中謀略最高的待命武將，對兩站內的敵城、敵將或敵軍施計
let schemeKind = 'rumor', schemeGen = null;
function openScheme(cid, kind = schemeKind) {
  schemeKind = kind;
  const c = R.city(S, cid), f = R.fac(S, S.player);
  const avail = R.gensIn(S, cid, S.player).filter(g => !g.acted && !g.travel && HE.commandable(S, g)).sort((a, b) => b.int - a.int);
  if (!avail.length) { toast(`${c.name}沒有待命的武將`); return; }
  const g = avail.find(x => x.id === schemeGen) || avail[0];
  if ((kind === 'scout' || kind === 'spy') && !fogOn()) kind = schemeKind = 'rumor';
  const K = IN.SCHEMES[kind];
  const ts = IN.schemeTargets(S, S.player, cid, kind).map(t => ({ t, p: IN.schemeChance(S, S.player, g, t) })).sort((a, b) => b.p - a.p);
  const row = ({ t, p }) => {
    if (kind === 'scout' || kind === 'spy') { const x = R.city(S, t.id); return `<div class="grow" data-a="t" data-t="${t.id}"><div><div class="nm">${esc(x.name)}</div><div class="st"><span>${facName(x.owner)}</span><span>${KIND_TAG(x)}</span><span class="muted">${intelTxt(x.id) || '目前看得到'}</span></div></div><span class="pv">${p}%</span></div>`; }
    if (kind === 'rumor') { const x = R.city(S, t.id); return `<div class="grow" data-a="t" data-t="${t.id}"><div><div class="nm">${esc(x.name)}</div><div class="st"><span>${facName(t.fid)}</span><span>民心 ${x.order}</span><span>兵 ${fmt(x.troops)}</span></div></div><span class="pv">${p}%</span></div>`; }
    if (kind === 'fake') { const a = AR.armyOf(S, t.id), ld = AR.leaderOf(S, a); return `<div class="grow" data-a="t" data-t="${t.id}">${portraitImg(ld, 32)}<div><div class="nm">${esc(ld.name)}軍</div><div class="st"><span>${facName(t.fid)}</span><span>兵 ${fmt(R.armyTroops(a))}</span>${a.dest ? `<span>往 ${R.city(S, a.dest).name}</span>` : ''}</div></div><span class="pv">${p}%</span></div>`; }
    const x = R.gen(S, t.id), bd = IN.bondsOf(S, x).filter(b => b.g.faction === S.player && IN.goodBond(b.k));
    return `<div class="grow" data-a="t" data-t="${t.id}">${portraitImg(x)}<div><div class="nm">${esc(x.name)}</div><div class="st"><span>${facName(t.fid)}・${R.city(S, x.city).name}</span><span>忠 ${x.loyalty}</span><span class="muted">${x.pers}</span>${bd.length ? `<span class="hl">${bd[0].k}：${esc(bd[0].g.name)}</span>` : ''}</div></div><span class="pv">${p}%</span></div>`;
  };
  openModal(`<button class="btn small close-x" data-a="close">✕</button><h3>計略・${c.name}</h3>
    <div class="seg row">${Object.entries(IN.SCHEMES).filter(([k]) => fogOn() || (k !== 'scout' && k !== 'spy')).map(([k, x]) => `<button class="btn small ${k === kind ? 'sel' : ''}" data-a="kind" data-k="${k}">${x.name}</button>`).join('')}</div>
    <div class="note">${K.desc}（金 ${K.gold}、軍令 1）。範圍：${K.range === 3 ? '三' : '兩'}站以內。${kind === 'scout' ? '成功率看施計者的謀略' : '成功率主要比雙方謀略'}${kind === 'poach' ? '，對方忠誠越低、我方君主德越高越容易；與我方有交情者更願意來' : ''}。</div>
    <div class="row"><span class="muted">施計者</span><select id="sch-gen">${avail.map(x => `<option value="${x.id}" ${x === g ? 'selected' : ''}>${esc(x.name)}（謀 ${x.int}${x.trait === '鬼謀' ? '・鬼謀' : ''}）</option>`).join('')}</select><span class="muted">金 ${fmt(f.gold)}</span></div>
    <div class="glist">${ts.map(row).join('') || '<span class="muted">範圍內沒有可以施計的目標</span>'}</div>`,
  (a, el) => {
    if (a === 'kind') { openScheme(cid, el.dataset.k); return; }
    if (a !== 't') return;
    if (!needOrder()) return;
    const t = ts.find(x => String(x.t.id) === el.dataset.t);
    if (!t) return;
    const r = IN.doScheme(S, S.player, g.id, t.t);
    if (!r.ok) { toast(r.msg); return; }
    S.orders--;
    AU.sfx(r.win ? 'coin' : 'thud');
    if (r.win) { AC.bump(S, 'schemes'); achToast(); }
    closeModal(); toast(r.msg, 4000); R.log(S, r.msg, r.win ? '' : 'warn');
    renderAll();
  }, { dock: true });
  const sg = document.getElementById('sch-gen');
  if (sg) sg.addEventListener('change', () => { schemeGen = +sg.value; openScheme(cid, kind); });
}

// ---------- 城內設施 ----------
let buildGen = null;
function openBuild(cid) {
  const c = R.city(S, cid), f = R.fac(S, S.player);
  const avail = R.gensIn(S, cid, S.player).filter(g => !g.acted && !g.travel && HE.commandable(S, g)).sort((a, b) => b.pol - a.pol);
  if (!avail.length) { toast(`${c.name}沒有待命的武將`); return; }
  const g = avail.find(x => x.id === buildGen) || avail[0];
  const rows = Object.entries(FC.BLD).filter(([, B]) => B.kinds.includes(c.kind)).map(([k, B]) => {
    const lvl = FC.bl(c, k), cb = FC.canBuild(c, k), cost = cb.ok ? R.buildCost(c, k, g) : 0;
    const why = !cb.ok ? cb.msg : f.gold < cost ? '金不足' : '';
    return `<div class="grow bld-opt ${why ? 'off' : ''}" data-a="b" data-k="${k}">${GA.artImg(GA.bldArt(k), 'bld-art', 56)}<div><div class="nm">${B.name}${lvl ? `<span class="lv">${lvl} 級</span>` : ''}</div><div class="st"><span>${B.desc}</span></div></div><span class="pv">${why ? `<span class="muted">${esc(why)}</span>` : `${lvl ? '擴建' : '興建'}・金 ${cost}`}</span></div>`;
  }).join('');
  openModal(`<button class="btn small close-x" data-a="close">✕</button><h3>建設・${c.name}</h3>
    <div class="note">每座據點有 ${FC.slotsOf(c)} 個建設格（已用 ${FC.usedSlots(c)}），設施可擴建到 ${FC.BLD_MAX} 級。由一名待命武將主持、耗軍令 1；政治越高越省金。城池易主時設施一併移交。</div>
    <div class="row"><span class="muted">主持者</span><select id="bld-gen">${avail.map(x => `<option value="${x.id}" ${x === g ? 'selected' : ''}>${esc(x.name)}（治 ${x.pol}）</option>`).join('')}</select><span class="muted">金 ${fmt(f.gold)}</span></div>
    <div class="glist">${rows}</div>`,
  (a, el) => {
    if (a !== 'b') return;
    if (!needOrder()) return;
    const r = R.doBuild(S, S.player, cid, g.id, el.dataset.k);
    if (!r.ok) { toast(r.msg); return; }
    S.orders--;
    AU.sfx('up');
    AC.bump(S, 'builds'); achToast();
    closeModal(); toast(r.msg, 3500); R.log(S, r.msg);
    renderAll();
  }, { dock: true });
  const sg = document.getElementById('bld-gen');
  if (sg) sg.addEventListener('change', () => { buildGen = +sg.value; openBuild(cid); });
}

function openReward(cid) {
  const gens = R.gensIn(S, cid, S.player).filter(g => g.id !== R.fac(S, S.player).ruler);
  openModal(`<button class="btn small close-x" data-a="close">✕</button><h3>賞賜（金 100，不耗軍令）</h3>
    <div class="glist">${gens.map(g => `<div class="grow" data-a="g" data-g="${g.id}">${portraitImg(g)}<b>${esc(g.name)}</b><span>忠誠 ${g.loyalty}</span><span class="muted">${g.pers}</span></div>`).join('') || '<span class="muted">此城沒有可賞賜的武將</span>'}</div>`,
  (a, el) => {
    const gid = +el.dataset.g; if (!gid) return;
    const r = R.reward(S, S.player, gid);
    toast(r.msg); openReward(cid); renderTop();
  }, { dock: true });
}

// ---------- 出陣設定 ----------
// 路線地形條：各地形里數比例＋渡河
function terrainBar(from, path) {
  if (!path || !path.length) return '';
  const { li, rivers } = AR.routeSummary(from, path);
  const tot = Object.values(li).reduce((a, x) => a + x, 0) || 1;
  const order = ['plain', 'hill', 'forest', 'marsh', 'mountain', 'plank', 'water'];
  const parts = order.filter(k => li[k] > 0);
  return `<div class="tbar">${parts.map(k => `<i style="flex:${li[k]};background:${TERRAINS[k].color}" title="${TERRAINS[k].name}"></i>`).join('')}</div>
    <div class="tlegend">${parts.map(k => `<span><u style="background:${TERRAINS[k].color}"></u>${TERRAINS[k].name} ${fmt(li[k])} 里</span>`).join('')}
    ${rivers.length ? `<span>渡河：${rivers.map(r => `${r.river}${r.ford ? '（渡口）' : ''}`).join('、')}</span>` : ''}<span class="muted">共 ${fmt(tot)} 里</span></div>`;
}

function openMuster(from, dest, task = null) {
  const src = R.city(S, from);
  const icpt = task && task.kind === 'icpt', amb = task && task.kind === 'ambush';
  if (icpt) { const c = AR.canIntercept(S, S.player, from, task.target); if (!c.ok) { toast(c.msg); return; } dest = c.aim; }
  if (amb) dest = from;
  const avail = R.gensIn(S, from, S.player).filter(g => !g.acted && HE.commandable(S, g));
  if (!avail.length) { toast(`${src.name}沒有待命的武將`); return; }
  const cap = Math.min(src.troops, HE.troopLimit(S, from));
  if (src.troops < 100) { toast(`${src.name}兵力不足`); return; }
  const st = { dest, cfg: new Map(), food: 0, foodManual: false, mode: 'normal', form: null };
  const elites = EL.elitesOf(S, S.player);
  const total = () => [...st.cfg.values()].reduce((a, v) => a + v.troops, 0);
  const path = () => (st.dest ? AR.findPath(S, S.player, from, st.dest) : null);
  const unitsNow = () => [...st.cfg.entries()].map(([genId, v]) => ({ genId, ...v }));
  const days = () => { const p = path(); return p ? AR.pathDays(S, S.player, from, p, unitsNow().filter(u => u.troops > 0), st.mode) : 0; };
  const months = () => days() / AR.DAYS;
  const foodCap = () => Math.min(R.fac(S, S.player).food, SP.carryCap(total()));
  const autoFood = () => { st.food = st.foodManual ? Math.min(st.food, foodCap()) : Math.min(foodCap(), Math.ceil(total() * AR.FOOD_RATE * (months() + 1) / 10) * 10); };
  const rebalance = () => {
    const n = st.cfg.size; if (!n) return;
    const per = Math.floor(Math.min(src.troops * 0.8, cap) / n / 100) * 100;
    for (const v of st.cfg.values()) v.troops = v.elite ? Math.min(per, EL.ELITE_MAX) : per;
  };
  const add = g => { st.cfg.set(g.id, { type: B.prefType(S, g), troops: 0 }); rebalance(); };
  avail.sort((a, b) => b.str - a.str).slice(0, Math.min(3, avail.length)).forEach(add);
  autoFood();
  const draw = () => {
    const t = R.city(S, st.dest || from);
    const m = months();
    const tgt = icpt && AR.armyOf(S, task.target);
    const destHtml = icpt ? (tgt ? `<b>${esc(facName(tgt.faction))}軍・${esc(AR.leaderOf(S, tgt).name)}</b><span class="muted">兵 ${fmt(R.armyTroops(tgt))}・正往${R.city(S, tgt.dest).name}</span>` : '<span class="muted">敵軍已離去</span>')
      : amb ? `<b>${src.name}附近</b><span class="muted">至多埋伏 ${AR.AMBUSH_MONTHS} 個月，敵軍經過時突襲</span>`
      : st.dest
      ? `<b>${t.name}</b>${t.owner === S.player ? '' : facTag(t.owner)}<span class="muted">約 ${Math.max(1, Math.ceil(days()))} 日${t.owner && t.owner !== S.player && !seesCity(t.id) ? '・守軍不明' : t.owner && t.owner !== S.player ? `・守軍 ${fmt(t.troops)}・城防 ${t.wall}` : !t.owner ? `・守軍 ${fmt(t.troops)}` : ''}</span>`
      : '<span class="muted">尚未選擇</span>';
    const f = R.fac(S, S.player);
    const step = !st.dest ? 0 : total() < 100 ? 1 : 2;
    const steps = [icpt ? '選目標' : amb ? '選埋伏處' : '選目的地', '配將與兵力', '確認出發'].map((t, i) => `<span class="${i < step ? 'ok' : i === step ? 'now' : ''}"><i>${i < step ? '✓' : i + 1}</i>${t}</span>`).join('<u></u>');
    openModal(`<button class="btn small close-x" data-a="close">✕</button><h3>${icpt ? '迎擊' : amb ? '伏兵' : '出陣'}・${src.name}</h3>
      <div class="steps">${steps}</div>
      <div class="sec">① ${icpt ? '迎擊目標' : amb ? '埋伏處' : '目的地'}</div>
      <div class="row">${destHtml}${icpt || amb ? '' : `<button class="btn small" data-a="dest">${st.dest ? '更改' : '在地圖上選擇'}</button>`}</div>
      ${st.dest && !amb ? terrainBar(from, path()) : ''}
      <div class="row"><span>行軍方式</span><span class="seg">${Object.entries(AR.MODES).map(([k, md]) => `<button class="btn small ${st.mode === k ? 'sel' : ''}" data-a="mode" data-v="${k}">${md.name}</button>`).join('')}</span></div>
      ${(() => { const ok = EL.formsFor(unitsNow(), S); if (!st.form || !ok.includes(st.form)) st.form = ok.includes('yulin') ? 'yulin' : 'none'; return `<div class="row"><span>陣形</span><span class="seg">${Object.entries(EL.FORMS).map(([k, fm]) => `<button class="btn small ${st.form === k ? 'sel' : ''}" data-a="form" data-v="${k}" ${ok.includes(k) ? '' : 'disabled'} title="${fm.desc}${fm.int ? `（主將謀 ${fm.int} 以上）` : ''}">${fm.name}</button>`).join('')}</span></div><div class="muted">${EL.FORMS[st.form].desc}${st.form === 'none' ? '' : '。'}主將謀略越高可用的陣形越多。</div>`; })()}
      <div class="muted">${AR.MODES[st.mode].desc}。日行約 ${Math.round(AR.basePace(unitsNow().filter(u => u.troops > 0)) * AR.MODES[st.mode].mul)} 里（平地；衝車、輜重最慢，全騎兵最快；兩萬人以上縱隊拉長變慢）。</div>
      <div class="muted">${icpt ? `迎擊部隊會追著目標走，追上就打野戰，不會攻城；${AR.ICPT_DAYS} 日內追不上或目標退走就回城。` : amb ? '伏兵留在城外不動；敵軍行經附近時由我方先手突襲，對方部分部隊第一回合陷入混亂。智謀高的主將較適合。' : '抵達敵方或中立據點時攻城；路上遇到敵軍會打野戰。目的地是己方據點則抵達後入城。'}</div>
      <div class="sec">② 武將與兵力（最多 5 位）</div>
      <div class="glist">${avail.map(g => {
        const c = st.cfg.get(g.id);
        if (!c) return `<div class="grow" data-a="add" data-g="${g.id}">${portraitImg(g, 32)}<b>${esc(g.name)}</b><span>勇${g.str} 謀${g.int}</span><span class="muted">${g.trait}</span><span class="done">＋ 加入</span></div>`;
        return `<div class="unitcfg">${portraitImg(g, 40)}<div>
          <div class="row" style="margin:0"><b>${esc(g.name)}</b><span class="muted">勇${g.str} 謀${g.int} ${g.trait}</span><button class="btn small" data-a="rm" data-g="${g.id}">移除</button></div>
          <div class="row" style="margin:2px 0"><span class="seg">${Object.entries(T.TYPES).map(([k, ty]) => `<button class="btn ${c.type === k && !c.elite ? 'sel' : ''}" data-a="type" data-g="${g.id}" data-v="${k}">${ty.name}</button>`).join('')}</span>
            ${elites.length ? `<span class="seg">${elites.map(k => { const e = EL.ELITES[k], other = [...st.cfg.entries()].some(([id, v]) => id !== g.id && v.elite); return `<button class="btn small elite ${c.elite === k ? 'sel' : ''}" data-a="elite" data-g="${g.id}" data-v="${k}" ${other ? 'disabled' : ''} title="${e.desc}">${e.name}</button>`; }).join('')}</span>` : ''}</div>
          ${c.elite ? `<div class="muted">${EL.ELITES[c.elite].name}：${EL.ELITES[c.elite].desc}（每支部隊限一隊，上限 ${fmt(EL.ELITE_MAX)} 人）</div>` : ''}
          <div class="row" style="margin:0"><input type="range" min="0" max="${c.elite ? Math.min(cap, EL.ELITE_MAX) : cap}" step="100" value="${c.troops}" data-i="tr${g.id}" style="flex:1"><b id="tr${g.id}">${fmt(c.troops)}</b></div>
        </div></div>`;
      }).join('')}</div>
      <div class="sec">③ 糧草與出發</div>
      <div class="note">出陣兵力 <b id="tot">${fmt(total())}</b> / 城內 ${fmt(src.troops)}${cap < src.troops ? `（非封地最多 ${fmt(cap)}）` : ''}<br>
        攜帶糧草 <b id="food">${fmt(st.food)}</b>（每月耗 <span id="fpm">${fmt(total() * AR.FOOD_RATE)}</span>，現有 ${fmt(f.food)}；隨軍最多帶 ${SP.CARRY_MONTHS} 個月，不夠時後方會派運糧隊）
        <input type="range" min="0" max="${foodCap()}" step="10" value="${st.food}" data-i="food" style="width:100%">
        ${S.season === 3 ? '<br>⚠ 冬季北方與山區常下雪，行軍緩慢、易生凍傷' : S.month >= 4 && S.month <= 8 ? '<br>⚠ 夏秋之際南方有瘴癘' : ''}</div>
      <div class="foot"><button class="btn red big" data-a="go" ${st.dest && (!icpt || tgt) ? '' : 'disabled'}>${icpt ? '出城迎擊！' : amb ? '埋伏！' : '出陣！'}（軍令 1）</button></div>`,
    (a, el) => {
      const gid = +el.dataset.g;
      if (a === 'add') { if (st.cfg.size >= 5) { toast('最多 5 位武將'); return; } add(R.gen(S, gid)); autoFood(); draw(); }
      else if (a === 'rm') { st.cfg.delete(gid); rebalance(); autoFood(); draw(); }
      else if (a === 'type') { const c = st.cfg.get(gid); c.type = el.dataset.v; c.elite = null; autoFood(); draw(); }
      else if (a === 'elite') { const c = st.cfg.get(gid), k = el.dataset.v; c.elite = c.elite === k ? null : k; if (c.elite) { c.type = EL.ELITES[k].base; c.troops = Math.min(c.troops, EL.ELITE_MAX); } autoFood(); draw(); }
      else if (a === 'form') { st.form = el.dataset.v; draw(); }
      else if (a === 'mode') { st.mode = el.dataset.v; autoFood(); draw(); }
      else if (a === 'dest') {
        if (isNarrow()) closeModal();
        const set = reachableFrom([from]);
        enterPick(`${src.name}出陣：點選目的地`, set, id => { st.dest = id; autoFood(); draw(); }, isNarrow() ? draw : null);
      } else if (a === 'input:food') { st.food = +el.value; st.foodManual = true; $('food').textContent = fmt(st.food); }
      else if (a.startsWith('input:tr')) {
        const id = +a.slice(8); const c = st.cfg.get(id);
        const others = [...st.cfg.entries()].filter(([k]) => k !== id).reduce((x, [, v]) => x + v.troops, 0);
        c.troops = Math.min(+el.value, cap - others);
        el.value = c.troops; $('tr' + id).textContent = fmt(c.troops);
        autoFood();
        $('tot').textContent = fmt(total()); $('food').textContent = fmt(st.food); $('fpm').textContent = fmt(total() * AR.FOOD_RATE);
        const fr = $('modal-box').querySelector('[data-i=food]'); if (fr) { fr.max = foodCap(); fr.value = st.food; }
      } else if (a === 'go') {
        if (!needOrder()) return;
        const units = [...st.cfg.entries()].filter(([, v]) => v.troops > 0).map(([genId, v]) => ({ genId, ...v }));
        if (!units.length || total() < 100) { toast('請分配兵力'); return; }
        const fm = EL.formsFor(units, S).includes(st.form) ? st.form : 'none';
        const r = icpt ? AR.intercept(S, S.player, from, units, st.food, task.target, st.mode, fm)
          : amb ? AR.ambush(S, S.player, from, units, st.food, st.mode, fm)
          : AR.muster(S, S.player, from, units, st.food, st.dest, st.mode, fm);
        if (!r.ok) { toast(r.msg); return; }
        S.orders--;
        closeModal(); toast(r.msg, 3500); R.log(S, r.msg);
        selArmy = r.army.id; sel = null;
        renderAll();
      }
    }, { dock: true });
  };
  // 先在地圖上選目的地，再開面板配兵
  if (!st.dest) {
    enterPick(`${src.name}出陣：① 點選目的地`, reachableFrom([from]), id => { st.dest = id; autoFood(); draw(); }, null);
    return;
  }
  draw();
}

// ---------- 舌戰 ----------
// 我方謀略最高（同分看德）的武將出面
function bestTalker(fid) { return R.gensOf(S, fid).filter(g => g.status === 'active').sort((a, b) => b.int - a.int || b.cha - a.cha)[0]; }
function runDebate(gA, gD, title, intro) {
  return new Promise(res => {
    const deb = DB.createDebate(S, gA, gD);
    const draw = () => {
      const hint = DB.debateHint(deb);
      openModal(`<div class="duel debate"><h3>${esc(title)}</h3>
        <div class="vs"><div>${portraitImg(gA, 96)}<div><b>${esc(gA.name)}</b> 謀${gA.int} 德${gA.cha}</div><div class="hp">${bar(deb.hpA, 100, 'blue')}</div></div>
        <b class="vsx">對</b>
        <div>${portraitImg(gD, 96)}<div><b>${esc(gD.name)}</b> 謀${gD.int} 德${gD.cha}</div><div class="hp">${bar(deb.hpD, 100, 'blue')}</div></div></div>
        <div class="note">${deb.last ? esc(deb.last.txt) : esc(intro || '')}<br><span class="muted">引經剋譬喻、譬喻剋詰問、詰問剋引經。謀略高出 5 以上能看穿對方下一步。</span>${hint ? `<br><b>${esc(hint)}</b>` : ''}</div>
        ${deb.over ? `<p><b>${deb.winner === 'a' ? `${esc(gA.name)}辯勝！` : deb.winner === 'd' ? `${esc(gD.name)}辯勝……` : '不分勝負'}</b></p>
          <div class="foot" style="justify-content:center"><button class="btn red" data-a="end">繼續</button></div>`
        : `<div class="moves row" style="justify-content:center">${Object.entries(DB.ARGS).map(([k, n]) => `<button class="btn" data-a="m" data-k="${k}">${n}</button>`).join('')}<button class="btn small" data-a="auto">交給${esc(gA.name)}</button></div>
           <div class="muted">第 ${deb.round + 1} / ${DB.ROUNDS} 合</div>`}</div>`,
      (a, el) => {
        if (a === 'end') { closeModal(); if (deb.winner === 'a') { AC.bump(S, 'debates'); achToast(); } res(deb); return; }
        if (a === 'm' && !deb.over) { DB.debateRound(S, deb, el.dataset.k); AU.sfx(deb.last && deb.last.txt.startsWith('我方') ? 'coin' : 'page'); draw(); }
        if (a === 'auto' && !deb.over) { while (!deb.over) DB.debateRound(S, deb, deb.ia >= deb.id + 5 ? DB.counterOf(deb.plan) : Object.keys(DB.ARGS)[Math.floor(R.rand(S) * 3)]); draw(); }
      });
    };
    draw();
  });
}
// 成就解鎖提示
function achToast() { const cx = CX.syncCodex(S); if (cx.it + cx.ev > 0) toast(`📖 圖鑑新收錄：${[cx.it ? `寶物 ${cx.it}` : '', cx.ev ? `劇情 ${cx.ev}` : ''].filter(Boolean).join('、')}`, 2500); for (const a of AC.checkAch(S)) { AU.sfx('up'); toast(`🏆 成就解鎖：${a.name}・${a.desc}`, 6000, 'news'); } }

async function handleCaptives(ids) {
  for (const id of ids) {
    const g = R.gen(S, id);
    if (g.status !== 'captive') continue;
    const se = ST.captiveEvent(S, S.player, id);
    if (se) { await storyScene({ ...se, kind: 'choose' }); continue; }
    const p = R.persuadeChance(S, S.player, g);
    const isRuler = Object.values(S.factions).some(f => f.alive && f.ruler === g.id);
    const k = await choose('處置俘虜', `<div class="captive">${portraitImg(g, 64)}<div><b style="font-size:18px">${esc(g.name)}</b>
      ${g.faction ? facTag(g.faction) : ''}<div>勇${g.str} 謀${g.int} 治${g.pol} 德${g.cha}</div><div class="muted">${g.trait}・${g.pers}</div></div></div>
      ${isRuler ? '<div class="note">對方是一方君主，不會投降。</div>' : `<div class="note">勸降成功率約 ${p}%</div>`}`,
    [{ label: '勸降', cls: 'gold', disabled: isRuler }, { label: '舌戰勸降', disabled: isRuler }, { label: '釋放' }, { label: '處斬', cls: 'red' }]);
    if (k === 1) {
      const me = bestTalker(S.player);
      const deb = await runDebate(me, g, `舌戰勸降・${g.name}`, `${me.name}出面勸說${g.name}。駁倒對方則必定歸降，辯輸則對方拒降、只好釋放；不分勝負則照常勸降。`);
      let r;
      if (deb.winner === 'a') { g.status = 'active'; g.faction = S.player; g.loyalty = 65 + Math.round(R.rand(S) * 15); g.acted = true; g.captor = null; const own = R.citiesOf(S, S.player); if (R.city(S, g.city).owner !== S.player) g.city = own[0].id; r = { msg: `${g.name}被說服，歸降了！` }; }
      else if (deb.winner === 'd') r = R.handleCaptive(S, S.player, id, 'release');
      else r = R.handleCaptive(S, S.player, id, 'persuade');
      toast(r.msg, 3500); R.log(S, r.msg); continue;
    }
    const r = R.handleCaptive(S, S.player, id, ['persuade', null, 'release', 'execute'][k]);
    toast(r.msg, 3500); R.log(S, r.msg);
  }
}

// ---------- 行軍中的戰鬥 ----------
const unitsDesc = units => units.map(u => `${esc(R.gen(S, u.genId).name)}（${u.elite ? EL.ELITES[u.elite].name : T.TYPES[u.type].name} ${fmt(u.troops)}）`).join('、');

function addFx(x, y, kind) { fx.push({ x, y, kind, t0: performance.now() }); }
async function battleHook(kind, plan, ctx) {
  const atk = plan.faction;
  const node = kind === 'siege' ? R.city(S, plan.to) : null;
  { const p = node || AR.armyXY(S, ctx.a); addFx(p.x, p.y, kind); hist(S.turn).b++; }
  const def = kind === 'siege' ? node.owner : plan.defFaction;
  const side = atk === S.player ? 'A' : def === S.player ? 'D' : null;
  if (tut && kind === 'siege' && side === 'A' && plan.to === tut.target) tut.ok.battle = true;
  if (!side || (S.hero && !HE.heroInBattle(S, kind, plan))) return T.autoBattle(S, T.createTactical(S, plan));
  // 鏡頭移到戰場
  if (node) { sel = node.id; selArmy = null; centerOn(node.x, node.y); }
  else { const p = AR.armyXY(S, ctx.a); selArmy = ctx.a.faction === S.player ? ctx.a.id : ctx.d.id; sel = null; centerOn(p.x, p.y); }
  renderAll();
  let title, body;
  const atkTot = plan.units.reduce((a, u) => a + u.troops, 0);
  if (kind === 'siege') {
    const dg = def ? R.defendersIn(S, node.id, def) : [];
    title = side === 'A' ? `兵臨${node.name}` : `⚠ 敵軍來襲・${node.name}`;
    body = `<p>${facTag(atk)} 軍抵達${KIND_TAG(node)}<b>${node.name}</b>${def ? `（${facName(def)}）` : '（中立）'}。</p>
      <p>攻方：${unitsDesc(plan.units)}・共 ${fmt(atkTot)}${plan.fat >= 30 ? `・疲勞 ${Math.round(plan.fat)}` : ''}<br>守方：守軍 ${fmt(node.troops)}・城防 ${node.wall}・守將 ${dg.length ? dg.map(g => esc(g.name)).join('、') : '無'}</p>`;
  } else {
    const defTot = plan.defUnits.reduce((a, u) => a + u.troops, 0);
    title = plan.water ? '江上遭遇敵軍' : '遭遇敵軍';
    body = `<p>${facTag(atk)} 軍與 ${facTag(def)} 軍在${esc(plan.name)}相遇，展開${plan.water ? '水戰' : '野戰'}！</p>
      <p>${facName(atk)}：${unitsDesc(plan.units)}・共 ${fmt(atkTot)}${plan.fat >= 30 ? `・疲勞 ${Math.round(plan.fat)}` : ''}<br>${facName(def)}：${unitsDesc(plan.defUnits)}・共 ${fmt(defTot)}${plan.defFat >= 30 ? `・疲勞 ${Math.round(plan.defFat)}` : ''}</p>
      ${plan.day != null ? `<p class="muted">${R.seasonName(S)}第 ${plan.day + 1} 日</p>` : ''}`;
  }
  AU.sfx(side === 'A' ? 'horn' : 'march');
  // 野戰、攻城、水戰都可選即時會戰（試玩版）
  const rt = true;
  const opts = rt ? [{ label: '即時會戰', cls: 'red' }, { label: '棋盤指揮' }, { label: '自動交戰' }] : [{ label: '親自指揮', cls: 'red' }, { label: '自動交戰' }];
  let k = await choose(title, body + (rt ? '<p class="muted">即時會戰：兩軍同時行動，可隨時暫停下令（試玩版）。</p>' : ''), opts);
  if (!rt && k === 1) k = 2;
  let res;
  if (k === 0 && rt) { res = await runRealtime(plan, side); show('screen-game'); AU.music(mapTrack()); }
  else if (k <= 1) { AU.music('battle'); res = await runBattle(plan, side); show('screen-game'); AU.music(mapTrack()); }
  else {
    res = T.autoBattle(S, T.createTactical(S, plan));
    const won = res.winner === side;
    AU.sfx(res.draw ? 'thud' : won ? 'win' : 'lose');
    toast(res.draw ? '勝負未分，雙方收兵' : won ? '我軍獲勝！' : '我軍敗退……', 3500);
  }
  renderAll();
  return res;
}

async function captivesHook(ids) {
  const mine = ids.filter(id => R.gen(S, id).captor === S.player);
  if (mine.length && S.hero) for (const m of R.aiHandleCaptives(S, S.player, mine)) R.log(S, m);
  else if (mine.length) await handleCaptives(mine);
  for (const id of ids) {
    const g = R.gen(S, id);
    if (g.status !== 'captive' || g.captor === S.player) continue;
    if (g.captor && R.fac(S, g.captor).alive) { if (!ST.aiCaptive(S, g.captor, id)) R.aiHandleCaptives(S, g.captor, [id]); }
    else R.freeCaptive(S, g);
  }
}

// ---------- 月末 ----------
$('bottombar').addEventListener('click', e => {
  const a = e.target.closest('[data-act]')?.dataset.act;
  if (!a || busy) return;
  if (a === 'endturn') endTurn();
  if (a === 'fast') openFast();
  if (a === 'generals') openGenerals();
  if (a === 'diplomacy') { if (S.hero) toast('外交由主公定奪；起兵自立或繼承君位後才能主持外交'); else openDiplomacy(); }
  if (a === 'log') openChronicle('log');
  if (a === 'story') openChronicle();
});
$('btn-menu').addEventListener('click', () => { if (!busy) openMenu(); });
$('tb-fac').addEventListener('click', e => { if (e.target.closest('[data-chal]') && !busy) openChalInfo(); });

// 快轉：連續結束數個月；有戰報、劇情、事件要你看，或敵軍來犯時就停下
async function fastForward(n) {
  for (let i = 0; i < n; i++) {
    const a0 = attn;
    await endTurn(true);
    if (!S || S.over || !$('screen-game').classList.contains('active')) return;
    if (attn !== a0) { if (i + 1 < n) toast(`推進了 ${i + 1} 個月：有事發生，先停下來`, 3500); return; }
    if (S.armies.some(a => isThreat(a) && seesArmy(a))) { toast(`推進了 ${i + 1} 個月：敵軍來犯，先停下來`, 3500); return; }
  }
  toast(`推進了 ${n} 個月`, 3000);
}
function openFast() {
  const cs = R.citiesOf(S, S.player), auto = cs.filter(c => c.policy || CP.corpsOf(S, c.id)).length;
  choose('連續推進', `<p>連續結束數個月，不必每個月按一次。期間有重要軍報、劇情、事件，或敵軍來犯時會自動停下。</p>
    <p class="muted">${auto} / ${cs.length} 座據點已委任或編入軍團，推進期間會自動處理；其餘據點的武將會閒著。</p>`,
  [{ label: '3 個月', cls: 'red' }, { label: '6 個月' }, { label: '12 個月' }], { closable: true }).then(k => { if (k >= 0) fastForward([3, 6, 12][k]); });
}

async function endTurn(auto = false) {
  if (pickMode) { pickMode = null; drawMap(); }
  if (S.orders > 0 && !auto) {
    const k = await choose('結束本月？', `<p>還有 ${S.orders} 點軍令沒有使用。</p>`, [{ label: '結束本月', cls: 'red' }], { closable: true });
    if (k !== 0) return;
  }
  busy = true;
  $('btn-end').disabled = true;
  document.body.classList.add('marching');
  const marker = S.log[0];
  CT.delegateMonth(S, S.player);
  CP.corpsMonth(S, S.player);
  if (S.hero) {
    // 主公（電腦）治理其餘城池；玩家可指揮的武將本月不再被調用
    for (const g of R.gensOf(S, S.player)) if (HE.commandable(S, g)) g.acted = true;
    aiMilitary(S, S.player);
  }
  const order = Object.keys(S.factions).filter(id => id !== S.player).sort(() => R.rand(S) - 0.5);
  for (const fid of order) {
    if (!R.fac(S, fid).alive || S.over) continue;
    aiMilitary(S, fid);
  }
  renderAll();
  const now0 = performance.now();
  for (const f of fx) f.fade = now0;
  if (S.armies.length) {
    marchStep = 0; renderTimeline();
    const ev = await AR.marchMonth(S, {
      battle: battleHook,
      captives: captivesHook,
      frame: async step => { marchStep = step + 1; labelsDirty = true; renderTop(); renderTimeline(); renderIntel(); await wait(38); },
    });
    for (const e of ev) if (e.kind === 'capture') {
      const c = R.city(S, e.node); addFx(c.x, c.y, 'capture'); hist(S.turn).c++; if (e.faction === S.player) AU.sfx('drum');
      if (S.hero && e.faction === S.player && HE.heroGen(S).city === e.node) { S.hero.bonus += HE.CAPTURE_MERIT; R.log(S, `${HE.heroGen(S).name}攻下${c.name}，功績 +${HE.CAPTURE_MERIT}。`, 'good'); }
    }
    for (const e of ev) if (e.kind === 'raid') { addFx(e.x, e.y, 'field'); if (e.faction === S.player) AU.sfx('win'); else if (e.from === S.player) AU.sfx('thud'); }
    await wait(250);
  }
  marchStep = -1;
  document.body.classList.remove('marching');
  if (!S.over) { R.endMonthEconomy(S); R.advanceMonth(S); AU.sfx('gong'); }
  renderAll();
  await chalCheck(!!S.over);
  if (S.over) { busy = false; $('btn-end').disabled = false; gameOver(); return; }
  // 月報
  const news = [];
  for (const l of S.log) { if (l === marker) break; news.push(l); }
  const imp = news.filter(l => l.kind === 'big' || l.kind === 'warn' || l.kind === 'good');
  // 快轉時只有大事與警訊才停下來報告
  if (imp.length && (!auto || imp.some(l => l.kind === 'big' || l.kind === 'warn'))) {
    if (imp.some(l => l.kind === 'good')) AU.sfx('up');
    await choose(`${R.seasonName(S)}・軍報`, `<div>${imp.slice(0, 14).map(l => `<div class="logline ${l.kind}">${esc(l.text)}</div>`).join('')}</div>
      ${news.length > imp.length ? `<div class="muted">其他消息 ${news.length - imp.length} 則，可在「史冊・軍報」查看。</div>` : ''}`, [{ label: '確定', cls: 'red' }]);
  }
  // 歷史劇情
  await runStory(ST.storyMonth(S));
  renderAll();
  await chalCheck(!!S.over);
  if (S.over) { busy = false; $('btn-end').disabled = false; gameOver(); return; }
  // 事件
  const ev = R.rollEvent(S);
  if (ev) {
    sel = ev.city.id; selArmy = null; renderAll();
    const auto = S.hero && !HE.canCommandCity(S, ev.city.id);
    const k = auto ? (ev.ev.ai ? ev.ev.ai(S, ev.city, R.fac(S, S.player)) : R.fac(S, S.player).gold >= 500 ? 0 : 1) : await choose(`事件：${ev.ev.title}`, `<div class="note">${esc(ev.ev.text(ev.city))}</div>`, ev.ev.choices.map(c => ({ label: c.label })));
    R.applyEvent(S, S.player, ev, k);
    R.log(S, `${ev.city.name}${ev.ev.title}：${ev.ev.choices[k].label}`);
  }
  // 商人獻寶
  const offer = S.hero ? null : IT.merchantOffer(S);
  if (offer) {
    const k = await choose('商人獻寶', `<p>有商人帶來一件稀世珍寶，開價 <b>${offer.price}</b> 金（現有 ${fmt(R.fac(S, S.player).gold)}）。</p>
      <div class="note it-note">${itemArt(offer.item, 72)}<b>${offer.item.name}</b>（${offer.item.kind}）：${IT.bonusText(offer.item)}<br><span class="muted">${esc(offer.item.desc)}</span></div>`, [{ label: `買下（金 ${offer.price}）`, cls: 'red' }, { label: '婉拒' }]);
    if (k === 0) { const r = IT.buy(S, S.player, offer.item.id, offer.price); toast(r.msg, 4000); if (r.ok) { R.log(S, r.msg, 'good'); AU.sfx('up'); } }
  }
  for (const pr of aiProposals(S)) {
    const f = R.fac(S, pr.from);
    const k = S.hero ? 0 : await choose('使者來訪', `<p>${esc(f.name)}遣使前來，提議${pr.kind === 'truce' ? '停戰一年' : '締結同盟'}。</p>`, [{ label: '接受', cls: 'red' }, { label: '婉拒' }]);
    if (k === 0) {
      if (pr.kind === 'truce') { f.truce[S.player] = S.turn + 12; R.fac(S, S.player).truce[f.id] = S.turn + 12; }
      else { f.alliance[S.player] = true; R.fac(S, S.player).alliance[f.id] = true; }
      R.log(S, `與${f.name}${pr.kind === 'truce' ? '停戰' : '結盟'}。`);
    } else R.changeRel(S, f.id, S.player, -5);
  }
  saveSlot('auto', true);
  busy = false;
  $('btn-end').disabled = false;
  renderAll();
  achToast();
}

// ---------- 歷史劇情 ----------
const SRC_NAME = { y: '演義', z: '正史', b: '演義・正史' };
const seal = ev => `<span class="sseal ${ev.src}">${SRC_NAME[ev.src]}</span>`;
function lineHtml([who, tx], i) {
  const g = who && S.generals.find(x => x.name === who);
  const d = `style="animation-delay:${i * 0.35}s;animation-fill-mode:backwards"`;
  if (!who) return `<div class="sline narr" ${d}><div class="tx">${esc(tx)}</div></div>`;
  return `<div class="sline" ${d}>${g ? portraitImg(g, 52) : ''}<div><div class="who">${esc(who)}</div><div class="tx">「${esc(tx)}」</div></div></div>`;
}
function storyHead(ev) {
  const art = storyArt(ev.id);
  return `${art ? `<img class="story-art" src="${art}" alt="">` : ''}<div class="story-head"><h3>${esc(ev.title)}</h3>${seal(ev)}<span class="yr">${R.seasonName(S)}・第${'一二三四五六'[ev.ch - 1]}章 ${esc(ST.CHAPTERS[ev.ch])}</span></div>`;
}
function focusOn(c) {
  const f = c && c.fid && S.factions[c.fid] && R.fac(S, c.fid).alive ? c.fid : null;
  const r = f && R.gen(S, R.fac(S, f).ruler);
  const cc = r && !r.army && r.city != null ? R.city(S, r.city) : f && R.citiesOf(S, f)[0];
  if (cc) { sel = cc.id; selArmy = null; centerOn(cc.x, cc.y); renderAll(); }
}

// 點他國事件通知打開史冊；月結或抉擇視窗進行中（busy）時不切換，以免蓋掉等待回應的視窗
function newsClick() {
  if (busy) { toast('請先處理目前的視窗，再到「史冊」查看', 2200); return false; }
  openChronicle('rec');
}
async function runStory(list) {
  const news = [];
  for (const it of list) {
    if (it.kind === 'news') { news.push(it); continue; }
    AU.sfx('page');
    await storyScene(it);
    renderAll();
    if (S.over) return;
  }
  // 他國的劇情只做通知，不打斷操作；點通知或打開「史冊」可回顧完整內容
  news.forEach(({ ev, res }, i) => setTimeout(() => toast(`【${ev.title}】${res.txt}`, 7000, 'news', newsClick), i * 900));
  chronBadge();
}

async function storyScene(it) {
  AU.music('story');
  try { await storyScene0(it); } finally { if (S && !S.over) AU.music(mapTrack()); }
}
async function storyScene0(it) {
  const { ev, c } = it;
  focusOn(c);
  const lines = ev.lines(S, ST.helpers(S), c);
  const body = storyHead(ev) + lines.map(lineHtml).join('');
  if (it.kind === 'watch') {
    await choose('', `${body}<div class="sres">${esc(it.res.txt)}</div>`, [{ label: '繼續', cls: 'red' }]);
    return;
  }
  const opts = ST.choicesFor(S, ev, c);
  const k = await new Promise(res => {
    openModal(`${body}<div style="margin-top:12px">${opts.map(({ ch, i }) => {
      const p = ST.chanceOf(S, ev, c, ch);
      return `<button class="btn schoice ${ch.hist ? 'gold' : ''}" data-a="c${i}"><b>${esc(ch.t)}</b> ${ch.hist ? '<span class="sseal hist">史實</span>' : ''}${p != null && p < 100 ? ` <span class="muted">成功率 ${p}%</span>` : ''}${ch.d ? `<span class="d">${esc(ch.d)}</span>` : ''}</button>`;
    }).join('')}</div>`, a => { if (a[0] === 'c') { closeModal(); res(+a.slice(1)); } });
  });
  const ch = ev.choices[k];
  const r = {};
  const d = ST.duelOf(S, ev, c, ch);
  if (d) r.win = await storyDuel(d[0], d[1]);
  const out = ST.resolve(S, ev, c, k, r);
  renderAll();
  await choose('', `${storyHead(ev)}<div class="sres">${r.win === true ? '<b>成功！</b>' : r.win === false ? '<b>失敗……</b>' : ''}${esc(out.txt)}</div>`, [{ label: '繼續', cls: 'red' }]);
}

// 劇情單挑：玩家操作甲方
function storyDuel(a, d) {
  return new Promise(res => {
    const duel = B.createDuel(S, a, d);
    const qi = v => `<div class="qi${v >= B.QI_MAX ? ' full' : ''}">氣 ${v} / ${B.QI_MAX}${bar(v, B.QI_MAX, 'gold')}</div>`;
    const face = g => g.pseudo ? `<div class="pseudo">${['劉備', '關羽', '張飛'].map(n => portraitImg(S.generals.find(x => x.name === n), 56)).join('')}</div>` : portraitImg(g, 96);
    const draw = () => {
      const hint = B.duelHint(S, duel);
      openModal(`<div class="duel"><h3>單挑！</h3>
        <div class="vs"><div>${face(a)}<div><b>${esc(a.name)}</b> 勇${a.str}</div><div class="hp">${bar(duel.hpA, 100, 'red')}</div>${qi(duel.qiA)}</div>
        <b class="vsx">對</b>
        <div>${face(d)}<div><b>${esc(d.name)}</b> 勇${d.str}</div><div class="hp">${bar(duel.hpD, 100, 'red')}</div>${qi(duel.qiD)}</div></div>
        <div class="note">${duel.last ? esc(duel.last.txt) : '攻剋奇、奇剋守、守剋攻。智謀較高者能看穿對手的架勢。'}${hint && !duel.over ? `<br><b>${esc(hint)}</b>` : ''}</div>
        ${duel.over ? `<p><b>${duel.winner === 'a' ? `${esc(a.name)}獲勝！` : duel.winner === 'd' ? `${esc(d.name)}獲勝……` : '不分勝負'}</b></p>
          <div class="foot" style="justify-content:center"><button class="btn red" data-a="end">繼續</button></div>`
        : `<div class="moves row" style="justify-content:center">${Object.entries(B.DUEL_MOVES).map(([k, n]) => `<button class="btn" data-a="${k}">${n}</button>`).join('')}<button class="btn red heavy${duel.qiA >= B.QI_MAX ? ' pulse' : ''}" data-a="${B.DUEL_HEAVY}" ${duel.qiA >= B.QI_MAX ? '' : 'disabled'}>重擊</button></div>
           <div class="muted">守 +${B.QI_DEF} 氣、攻勝 +${B.QI_ATK_WIN} 氣，氣滿可重擊</div>
           <div class="muted">第 ${duel.round + 1} / 6 合</div>`}</div>`,
      x => {
        if (x === 'end') { closeModal(); res(duel.winner === 'a'); return; }
        if ((B.DUEL_MOVES[x] || x === B.DUEL_HEAVY) && !duel.over) { B.duelRound(S, duel, x); draw(); }
      });
    };
    draw();
  });
}

// 史冊：大事記（已發生的劇情）、章節（全部劇情）、軍報（所有紀錄）
let chronTab = 'rec', logKind = 'all', chronSeen = 0;
function chronBadge() {
  const n = S && S.story ? S.story.rec.length - chronSeen : 0;
  const b = document.querySelector('#bottombar [data-act=story]');
  if (b) b.innerHTML = `史冊${n > 0 ? `<small class="badge">${n > 99 ? '99+' : n}</small>` : ''}`;
}
function openChronicle(tab) {
  if (tab) chronTab = tab;
  document.querySelectorAll('#toast .toast.news').forEach(t => t.remove());
  chronSeen = S.story.rec.length; chronBadge();
  const tabs = [['rec', '大事記'], ['ch', '章節'], ['log', '軍報']];
  let html = `<button class="btn small close-x" data-a="close">✕</button><h3>史冊</h3>
    <div class="ctabs seg">${tabs.map(([k, t]) => `<button class="btn ${chronTab === k ? 'on' : ''}" data-a="tab" data-v="${k}">${t}</button>`).join('')}</div>`;
  if (chronTab === 'rec') html += chronRecent();
  else if (chronTab === 'ch') html += chronChapters();
  else html += chronLog();
  openModal(html, (a, b) => {
    if (a === 'tab') openChronicle(b.dataset.v);
    else if (a === 'kind') { logKind = b.dataset.v; openChronicle('log'); }
  });
}
// 已發生的劇情，新的在上，含當時的抉擇與結果
function chronRecent() {
  const evs = Object.fromEntries(ST.STORY.map(e => [e.id, e]));
  if (!S.story.rec.length) return `<p class="muted">${S.opt.story === 'off' ? '本局關閉了歷史劇情。' : '還沒有發生歷史事件。事件發生後會記在這裡，可以隨時回頭查看。'}</p>`;
  return `<div class="muted">共 ${S.story.rec.length} 件，新的在上。<span class="sseal">演義</span> 出自《三國演義》，<span class="sseal z">正史</span> 出自陳壽《三國志》。</div>
    <div class="crec">${S.story.rec.map(r => { const ev = evs[r.id] || { title: r.id };
      return `<div class="ci">${storyArt(r.id) ? `<img class="story-art thumb" src="${storyArt(r.id)}" alt="" loading="lazy">` : ''}<div class="ch1"><span class="t">${esc(r.t)}</span>${ev.ch ? seal(ev) : ''}<b>${esc(ev.title)}</b>${r.hist ? '' : '<span class="sseal b">改變歷史</span>'}</div>
        ${r.c ? `<div class="cc">抉擇：${esc(r.c)}</div>` : ''}<div class="cx">${esc(r.txt)}</div></div>`; }).join('')}</div>`;
}
function chronChapters() {
  const rec = Object.fromEntries(S.story.rec.map(r => [r.id, r]));
  const t = S.year * 12 + S.month;
  let html = '';
  if (S.opt.story === 'off') html += '<p class="muted">本局關閉了歷史劇情。</p>';
  html += `<div class="muted">已發生 ${S.story.rec.length} / ${ST.STORY.length}。</div><div class="chron">`;
  for (let ch = 1; ch < ST.CHAPTERS.length; ch++) {
    html += `<div class="ch">第${'一二三四五六'[ch - 1]}章　${ST.CHAPTERS[ch]}</div>`;
    for (const ev of ST.STORY.filter(e => e.ch === ch)) {
      const r = rec[ev.id];
      if (r) html += `<div class="it"><span class="t">${esc(r.t)}</span>${seal(ev)}<b>${esc(ev.title)}</b><span>${r.hist ? '' : '<span class="sseal b">改變歷史</span> '}${esc(r.txt)}</span></div>`;
      else {
        const past = ev.y && t > (ev.y[1] + (S.opt.story === 'yanyi' ? 2 : 0)) * 12 + 11;
        const pre = S.story.pre && S.story.pre[ev.id];
        html += `<div class="it locked"><span class="t">${ev.y ? ev.y[0] + ' 年' : ''}</span>${seal(ev)}<span>${pre ? esc(ev.title) + '（開局前）' : past || S.story.done[ev.id] ? esc(ev.title) + '（此局未發生）' : '？？？'}</span></div>`;
      }
    }
  }
  return html + '</div>';
}
// 所有紀錄（戰事、外交、劇情），可依類別篩選
function chronLog() {
  const kinds = [['all', '全部'], ['big', '要事'], ['story', '劇情'], ['good', '成長'], ['warn', '警訊']];
  const list = S.log.filter(l => logKind === 'all' || l.kind === logKind);
  return `<div class="ctabs seg sm">${kinds.map(([k, t]) => `<button class="btn small ${logKind === k ? 'on' : ''}" data-a="kind" data-v="${k}">${t}</button>`).join('')}</div>
    ${list.length ? list.map(l => `<div class="logline ${l.kind}"><span class="t">${l.t}</span>${esc(l.text)}</div>`).join('') : '<p class="muted">沒有這類紀錄。</p>'}
    <div class="muted" style="margin-top:6px">保留最近 120 則。</div>`;
}

// ---------- 戰鬥畫面 ----------
function runBattle(plan, mySide) {
  return runTactical({
    S, R, A, esc, fmt, bar, show, toast, choose, openModal, closeModal, facName, portraitImg,
    portraitSrc: g => A.portrait(g, g.faction || g.captor),
  }, plan, mySide);
}

// 即時會戰：第一次才載入 three.js；瀏覽器不支援 WebGL 時改用棋盤
async function runRealtime(plan, mySide, opts = {}) {
  try {
    const M = await import('./rtbattleui.js');
    return await M.runRT({ S, R, A, AC, esc, fmt, show, toast, choose, facName, portraitSrc: g => A.portrait(g, g.faction || g.captor) }, plan, mySide, opts);
  } catch (e) {
    console.warn('即時會戰無法啟動，改用棋盤', e);
    toast('這台裝置無法顯示即時會戰，改用棋盤指揮', 3500);
    if (opts.demo) { show('screen-game'); return null; }
    AU.music('battle');
    return runBattle(plan, mySide);
  }
}
// 試玩：我方最強五將對上最強的鄰國，打完不影響本局
async function rtDemo(siege) {
  if (busy) return;
  busy = true;
  try { await rtDemoRun(siege); } finally { busy = false; }
}
// siege：true 攻城、'water' 水戰、其他野戰
async function rtDemoRun(siege) {
  const strongest = fid => S.generals.filter(g => g.faction === fid && g.status === 'active').sort((a, b) => (b.str + b.int / 3) - (a.str + a.int / 3)).slice(0, 5);
  const mine = strongest(S.player);
  const foe = Object.values(S.factions).filter(f => f.id !== S.player && R.citiesOf(S, f.id).length).sort((a, b) => strongest(b.id).reduce((x, g) => x + g.str, 0) - strongest(a.id).reduce((x, g) => x + g.str, 0))[0];
  if (!mine.length || !foe) { toast('沒有可出戰的武將', 2500); return; }
  const types = list => list.map((g, i) => (i === list.length - 1 && list.length >= 4 ? 'bow' : B.prefType(S, g) === 'bow' && i === 0 ? 'spear' : B.prefType(S, g)));
  const plan = { field: true, terrain: 'P', faction: S.player, defFaction: foe.id, seed: 1 + Math.floor(Math.random() * 999), name: '平原',
    units: mine.map((g, i) => ({ genId: g.id, troops: 5000, type: types(mine)[i] })), defUnits: strongest(foe.id).map((g, i, l) => ({ genId: g.id, troops: 5000, type: types(l)[i] })) };
  if (siege === 'water') {
    // 水戰：雙方換乘戰船，第三隊改火船
    Object.assign(plan, { water: true, terrain: 'R', name: '長江' });
    plan.units.forEach((u, i) => { if (i === 2) u.type = 'siege'; });
  } else if (siege) {
    // 攻城：打敵國守將最多的城，帶一隊衝車
    const c = R.citiesOf(S, foe.id).sort((a, b) => S.generals.filter(g => g.city === b.id && g.status === 'active').length - S.generals.filter(g => g.city === a.id && g.status === 'active').length || b.troops - a.troops)[0];
    Object.assign(plan, { field: false, to: c.id, name: c.name });
    delete plan.defUnits; delete plan.terrain;
    plan.units.forEach((u, i) => { u.troops = 6000; if (i === 2) u.type = 'siege'; });
  }
  const rng = S.rng;
  await runRealtime(plan, 'A', { demo: true });
  S.rng = rng;
  show('screen-game'); AU.music(mapTrack()); renderAll();
}


function gameOver() {
  const win = S.over === 'win';
  localStorage.removeItem('pxqx.auto');
  AU.music(win ? 'win' : 'lose'); AU.sfx(win ? 'win' : 'lose');
  if (S.chal && WK.evalChallenge(S) === 'done') WK.awardChallenge(S.chal.id, S.chal.week);
  const fresh = AC.checkAch(S), rt = AC.rating(S);
  const tbl = `<div class="rating"><div class="grade g-${rt.grade}">${rt.grade}</div><table class="dtable">
    <tr><td>${win ? '統一用時' : '征戰年數'}</td><td>${rt.years} 年</td></tr><tr><td>最大版圖</td><td>${rt.maxCities} 個據點</td></tr><tr><td>麾下武將</td><td>${rt.gens} 人</td></tr>
    <tr><td>計略成功／單挑勝／舌戰勝</td><td>${rt.st.schemes}／${rt.st.duels}／${rt.st.debates}</td></tr><tr><td>勸降歸附</td><td>${rt.st.annex}</td></tr><tr><td>總分</td><td><b>${fmt(rt.score)}</b></td></tr></table></div>
    ${fresh.length ? `<div class="note">🏆 本局新成就：${fresh.map(a => a.name).join('、')}</div>` : ''}`;
  const endPic = `<img class="end-art" src="${GA.endArt(win ? 'win' : S.hero ? 'hero' : 'lose')}" alt="" decoding="async">`;
  choose(win ? '天下一統！' : S.hero ? '壯志未酬' : '勢力覆滅', endPic + (win
    ? `<p>${R.seasonName(S)}，${esc(R.fac(S, S.player).name)}平定群雄，一統天下！</p>`
    : S.hero ? `<p>${R.seasonName(S)}，${esc(HE.heroGen(S).name)}的征途到此為止……</p>` : `<p>${R.seasonName(S)}，你的勢力失去了最後一座城池……</p>`) + tbl,
  [{ label: '分享戰報', cls: 'red' }, { label: '回到標題' }]).then(async k => {
    if (k === 0) await openReport(win ? 'win' : 'lose', { over: true });
    initTitle();
  });
}

// ---------- 分享戰報 ----------
// 圖卡畫在 canvas 上，可下載 PNG；文字可複製、用系統分享（navigator.share）或開 Threads 發文
const loadImg = src => new Promise(res => {
  if (!src) { res(null); return; }
  const im = new Image(); const to = setTimeout(() => res(null), 4000);
  im.onload = () => { clearTimeout(to); res(im); }; im.onerror = () => { clearTimeout(to); res(null); };
  im.src = src;
});
async function copyText(text) {
  try { if (navigator.clipboard && window.isSecureContext) { await navigator.clipboard.writeText(text); return true; } } catch { /* 改用舊方法 */ }
  try {
    const ta = document.createElement('textarea'); ta.value = text; ta.setAttribute('readonly', ''); ta.style.cssText = 'position:fixed;top:0;left:0;opacity:0';
    document.body.appendChild(ta); ta.select(); ta.setSelectionRange(0, text.length);
    const ok = document.execCommand('copy'); ta.remove(); return ok;
  } catch { return false; }
}
// outcome：win／lose／settle／chal；回傳 Promise，關閉戰報時 resolve('close'|'end')
async function openReport(outcome, { over = false } = {}) {
  const d = RP.reportData(S, outcome, { title: (WK.earnedTitles()[0] || {}).title || '' });
  const text = RP.shareText(d), textNoUrl = RP.shareText(d, false);
  const cv = document.createElement('canvas'); cv.width = RP.CARD_W; cv.height = RP.CARD_H;
  const pf = g => A.portrait(g, S.player);
  const [ruler, ...top] = await Promise.all([d.rulerId ? loadImg(pf(R.gen(S, d.hero ? S.hero.gid : d.rulerId))) : null, ...d.top.map(g => loadImg(pf(R.gen(S, g.id))))]);
  try { if (document.fonts && document.fonts.ready) await document.fonts.ready; } catch { /* 字型 */ }
  RP.drawReport(cv.getContext('2d'), d, { ruler, top });
  const png = cv.toDataURL('image/png');
  const blob = await new Promise(r => { try { cv.toBlob(b => r(b), 'image/png'); } catch { r(null); } });
  const fname = RP.reportFileName(d);
  return new Promise(resolve => {
    const done = v => { closeModal(); resolve(v); };
    openModal(`${over ? '' : '<button class="btn small close-x" data-a="close">✕</button>'}<h3>戰報・${esc(d.outcomeText)}</h3>
      <img class="report-img" src="${png}" alt="戰報圖卡：${esc(d.faction)} ${esc(d.outcomeText)}">
      <div class="share-btns">
        <button class="btn red" data-a="share">分享</button>
        <button class="btn" data-a="dl">下載圖片</button>
        <button class="btn" data-a="copy">複製文字</button>
        <button class="btn" data-a="threads">發到 Threads</button>
      </div>
      <textarea class="share-text" readonly rows="6" aria-label="分享文字">${esc(text)}</textarea>
      <div class="muted">手機也可以長按圖卡儲存。發到 Threads 會先複製文字，圖片請另外附上。</div>
      <div class="foot">${over ? '<button class="btn red" data-a="end">回到標題</button>'
        : outcome === 'settle' ? '<button class="btn red" data-a="back">繼續遊戲</button><button class="btn danger" data-a="end">結束本局</button>' : '<button class="btn red" data-a="back">繼續遊戲</button>'}</div>`,
    async a => {
      if (a === 'back') done('close');
      if (a === 'end') {
        if (!over) { const k = await choose('結束本局？', '<p>回到標題畫面。自動存檔保留到上個月，之後仍可「繼續遊戲」。</p>', [{ label: '結束本局', cls: 'danger' }], { closable: true }); if (k !== 0) { resolve('close'); return; } initTitle(); }
        done('end');
      }
      if (a === 'dl') {
        const href = blob ? URL.createObjectURL(blob) : png;
        const el = document.createElement('a'); el.href = href; el.download = fname;
        document.body.appendChild(el); el.click(); el.remove();
        if (blob) setTimeout(() => URL.revokeObjectURL(href), 10000);
        toast('已下載戰報圖片');
      }
      if (a === 'copy') toast(await copyText(text) ? '已複製戰報文字（含遊戲網址）' : '無法自動複製，請長按下方文字複製', 4000);
      if (a === 'threads') {
        // 先開視窗（避免被擋），再複製文字
        window.open(`https://www.threads.net/intent/post?text=${encodeURIComponent(text)}`, '_blank', 'noopener');
        if (await copyText(text)) toast('已複製戰報文字；在 Threads 可再附上下載的圖卡', 4000);
      }
      if (a === 'share') {
        try {
          const file = blob && typeof File === 'function' ? new File([blob], fname, { type: 'image/png' }) : null;
          if (file && navigator.canShare && navigator.canShare({ files: [file] })) { await navigator.share({ files: [file], title: '三國傳戰報', text }); return; }
          if (navigator.share) { await navigator.share({ title: '三國傳戰報', text: textNoUrl, url: RP.GAME_URL }); return; }
        } catch (e) { if (e && e.name === 'AbortError') return; }
        toast(await copyText(text) ? '這個瀏覽器不支援系統分享，已改為複製文字' : '無法分享，請長按下方文字複製', 4500);
      }
    });
  });
}

// ---------- 武將一覽 ----------
// ---------- 寶物 ----------
const itemChip = it => `<span class="item k-${{ 兵器: 'w', 坐騎: 'h', 書冊: 'b', 珍寶: 't' }[it.kind]}" title="${esc(it.desc)}">${it.name}</span>`;
const itemArt = (it, size = 44) => GA.artImg(GA.itemArt(it.id), 'it-art', size);
const itemLine = it => `<b>${it.name}</b><span class="muted">${it.kind}</span><span class="up">${IT.bonusText(it)}</span>`;
function openItems(tab = 'mine') {
  const fid = S.player, store = IT.treasury(S, fid), lord = !S.hero;
  const held = IT.ITEMS.map(it => ({ it, w: IT.whereabouts(S, it) })).filter(x => x.w.g && x.w.fid === fid);
  const all = IT.ITEMS.map(it => ({ it, w: IT.whereabouts(S, it) }));
  const where = w => w.g ? `${esc(w.g.name)}${w.fid ? `（${esc(facName(w.fid))}）` : '（在野）'}` : w.store ? `${esc(facName(w.fid))}庫藏` : `流落民間・傳聞在${R.city(S, w.wild).name}一帶`;
  const body = tab === 'mine' ? `
    <div class="sec">庫藏（${store.length}）</div>
    <div class="glist">${store.map(it => `<div class="grow item-row">${itemArt(it)}<div>${itemLine(it)}<div class="muted">${esc(it.desc)}</div></div>${lord ? `<button class="btn small red" data-a="give" data-i="${it.id}">賞賜</button>` : ''}</div>`).join('') || '<span class="muted">庫藏是空的。俘獲持有寶物的敵將、在傳聞的城池「訪賢」、或向商人購買，都能得到寶物。</span>'}</div>
    <div class="sec">麾下武將持有（${held.length}）</div>
    <div class="glist">${held.map(({ it, w }) => `<div class="grow item-row">${itemArt(it)}${portraitImg(w.g, 32)}<div>${itemLine(it)}<div class="muted">${esc(w.g.name)}・忠誠 ${w.g.loyalty}</div></div>${lord ? `<button class="btn small" data-a="take" data-i="${it.id}">收回</button>` : ''}</div>`).join('') || '<span class="muted">還沒有人持有寶物</span>'}</div>`
    : `<div class="muted">天下名品共 ${all.length} 件。流落民間的，派武將到傳聞的城池「訪賢」有機會尋獲（謀、德越高越容易）。</div>
    <div class="glist">${all.map(({ it, w }) => `<div class="grow item-row ${w.fid === fid ? 'own' : ''}">${itemArt(it)}<div>${itemLine(it)}<div class="muted">${where(w)}</div></div></div>`).join('')}</div>`;
  openModal(`<button class="btn small close-x" data-a="close">✕</button><h3>寶物</h3>
    <div class="row"><span class="seg"><button class="btn small ${tab === 'mine' ? 'sel' : ''}" data-a="tab" data-v="mine">我方</button><button class="btn small ${tab === 'all' ? 'sel' : ''}" data-a="tab" data-v="all">天下名品</button></span>
    <span class="muted">每人每類（兵器、坐騎、書冊、珍寶）各持一件；賞賜不耗軍令。</span></div>${body}`,
  (a, el) => {
    if (a === 'tab') openItems(el.dataset.v);
    if (a === 'give') openGive(el.dataset.i);
    if (a === 'take') { const r = IT.take(S, fid, el.dataset.i); toast(r.msg, 3500); if (r.ok) R.log(S, r.msg); openItems('mine'); renderAll(); }
  });
}
function openGive(id) {
  const it = IT.itemById(id), key = Object.entries(it.b).sort((a, b) => b[1] - a[1])[0][0];
  const gens = R.gensOf(S, S.player).sort((a, b) => b[key] - a[key]);
  openModal(`<button class="btn small close-x" data-a="back">✕</button><h3>賞賜・${it.name}</h3>
    <div class="note it-note">${itemArt(it, 72)}${it.kind}：${IT.bonusText(it)}。<span class="muted">${esc(it.desc)}</span><br>賞給臣下可提高忠誠；對方已有同類寶物時，舊的收回庫藏。</div>
    <div class="glist">${gens.map(g => { const old = IT.itemsOf(S, g).find(o => o.kind === it.kind); return `<div class="grow" data-a="g" data-g="${g.id}">${portraitImg(g)}<div><div class="nm">${R.fac(S, S.player).ruler === g.id ? '👑' : ''}${esc(g.name)}</div>
      <div class="st"><span class="${key === 'str' ? 'hl' : ''}">勇${g.str}</span><span class="${key === 'int' ? 'hl' : ''}">謀${g.int}</span><span class="${key === 'pol' ? 'hl' : ''}">治${g.pol}</span><span class="${key === 'cha' ? 'hl' : ''}">德${g.cha}</span></div></div>
      <span class="muted">忠${g.loyalty}${old ? `<br>現持${old.name}` : ''}</span></div>`; }).join('')}</div>`,
  (a, el) => {
    if (a === 'back') { openItems('mine'); return; }
    const gid = +el.closest('[data-g]')?.dataset.g; if (!gid) return;
    const r = IT.give(S, S.player, id, gid);
    toast(r.msg, 4000); if (r.ok) { R.log(S, r.msg); AU.sfx('up'); }
    openItems('mine'); renderAll();
  });
}

// ---------- 軍團 ----------
function openCorps() {
  if (S.hero) { toast('扮演武將時不能編組軍團'); return; }
  const list = CP.corpsList(S), fid = S.player;
  const card = k => {
    const L = R.gen(S, k.leader), rep = k.rep && k.rep.turn >= S.turn - 1 ? k.rep : null;
    return `<div class="corps"><div class="captive">${portraitImg(L, 56)}<div><h3>${esc(k.name)}</h3><div class="muted">軍團長 <b>${esc(L.name)}</b>（勇${L.str} 謀${L.int} 德${L.cha}）・每月可下 ${CP.corpsOrders(S, k)} 道軍團令</div>
      <div class="row" style="margin:4px 0 0"><span class="seg">${Object.entries(CP.AIMS).map(([a, v]) => `<button class="btn small ${k.aim === a ? 'sel' : ''}" data-a="aim" data-k="${k.id}" data-v="${a}" title="${v.desc}">${v.name}</button>`).join('')}</span></div></div></div>
      <div class="muted">${CP.AIMS[k.aim].desc}。</div>
      <div class="bld-row">${k.cities.map(id => `<span class="bld">${R.city(S, id).name}</span>`).join('')}</div>
      ${rep ? `<div class="muted">上月：${rep.went.length ? esc(rep.went.join('；')) : `完成 ${rep.acts} 項內政`}${rep.gold ? `・花費金 ${rep.gold}` : ''}</div>` : ''}
      <div class="row"><button class="btn small" data-a="cities" data-k="${k.id}">調整據點</button><button class="btn small" data-a="leader" data-k="${k.id}">換軍團長</button><button class="btn small danger" data-a="disband" data-k="${k.id}">解散</button></div></div>`;
  };
  openModal(`<button class="btn small close-x" data-a="close">✕</button><h3>軍團（${list.length} / ${CP.CORPS_MAX}）</h3>
    <div class="note">把一批據點交給軍團長：每個月底，他會調度這些城裡<b>還待命</b>的武將做內政、徵兵、調兵，方針為「進攻」時還會自己出兵攻城，打下的城併入軍團。<b>不耗你的軍令</b>，但花的是同一個國庫（金會保留 ${CP.CORPS_RESERVE}）。你仍然可以親自指揮軍團的城。</div>
    ${list.map(card).join('') || '<div class="muted">還沒有軍團。領地一大，把後方或次要戰線交給軍團，就能專心打主要的一路。</div>'}
    ${list.length < CP.CORPS_MAX ? '<div class="foot"><button class="btn red" data-a="new">新編軍團</button></div>' : ''}`,
  (a, el) => {
    const id = +el.dataset.k;
    if (a === 'new') pickCorpsLeader(null);
    if (a === 'aim') { CP.setCorps(S, fid, id, { aim: el.dataset.v }); openCorps(); renderAll(); }
    if (a === 'leader') pickCorpsLeader(id);
    if (a === 'cities') pickCorpsCities(id, CP.corpsById(S, id).leader, new Set(CP.corpsById(S, id).cities), CP.corpsById(S, id).aim);
    if (a === 'disband') { const r = CP.disbandCorps(S, id); toast(r.msg); openCorps(); renderAll(); }
  });
}
function pickCorpsLeader(id) {
  const k = id ? CP.corpsById(S, id) : null;
  const gens = R.gensOf(S, S.player).filter(g => CP.leaderOk(S, S.player, g, k)).sort((a, b) => b.str + b.int + b.cha - (a.str + a.int + a.cha));
  openModal(`<button class="btn small close-x" data-a="back">✕</button><h3>${k ? `${esc(k.name)}・換軍團長` : '新編軍團 ① 選軍團長'}</h3>
    <div class="note">謀、勇越高，出兵的判斷越準；德 80 以上每月多一道軍團令。軍團長不必親自在軍團的城裡。</div>
    <div class="glist">${gens.map(g => `<div class="grow" data-a="g" data-g="${g.id}">${portraitImg(g)}<div><div class="nm">${esc(g.name)}</div><div class="st"><span>勇${g.str}</span><span>謀${g.int}</span><span>治${g.pol}</span><span>德${g.cha}</span></div></div><span class="muted">${genWhere(g)}<br>忠${g.loyalty}</span></div>`).join('') || '<span class="muted">沒有可任命的武將</span>'}</div>`,
  (a, el) => {
    if (a === 'back') { openCorps(); return; }
    const gid = +el.closest('[data-g]')?.dataset.g; if (!gid) return;
    if (k) { const r = CP.setCorps(S, S.player, id, { leader: gid }); toast(r.msg); openCorps(); renderAll(); }
    else pickCorpsCities(null, gid, new Set(), 'guard');
  });
}
function pickCorpsCities(id, leader, set, aim) {
  const k = id ? CP.corpsById(S, id) : null;
  const cs = R.citiesOf(S, S.player).filter(c => !CP.corpsOf(S, c.id) || CP.corpsOf(S, c.id) === k);
  const draw = () => openModal(`<button class="btn small close-x" data-a="back">✕</button><h3>${k ? `${esc(k.name)}・調整據點` : `新編軍團 ② 選據點與方針（軍團長 ${esc(R.gen(S, leader).name)}）`}</h3>
    ${k ? '' : `<div class="row"><span class="muted">方針</span><span class="seg">${Object.entries(CP.AIMS).map(([a, v]) => `<button class="btn small ${aim === a ? 'sel' : ''}" data-a="aim" data-v="${a}">${v.name}</button>`).join('')}</span></div><div class="muted">${CP.AIMS[aim].desc}。</div>`}
    <div class="row"><button class="btn small" data-a="all">全選</button><button class="btn small" data-a="none">全不選</button><span class="muted">已選 ${set.size} 座</span></div>
    <div class="glist">${cs.map(c => `<div class="grow ${set.has(c.id) ? 'sel' : ''}" data-a="c" data-c="${c.id}"><b>${set.has(c.id) ? '☑' : '☐'} ${c.name}</b><span class="muted">${KIND_TAG(c)}</span><span>兵 ${fmt(c.troops)}</span><span class="done">${R.gensIn(S, c.id, S.player).length} 將</span></div>`).join('') || '<span class="muted">沒有可編入的據點</span>'}</div>
    <div class="foot"><button class="btn red" data-a="ok" ${set.size ? '' : 'disabled'}>${k ? '確定' : '編成軍團'}</button></div>`,
  (a, el) => {
    if (a === 'back') { openCorps(); return; }
    if (a === 'aim') { aim = el.dataset.v; draw(); }
    if (a === 'all') { cs.forEach(c => set.add(c.id)); draw(); }
    if (a === 'none') { set.clear(); draw(); }
    if (a === 'c') { const cid = +el.dataset.c; if (set.has(cid)) set.delete(cid); else set.add(cid); draw(); }
    if (a === 'ok') {
      const r = k ? CP.setCorps(S, S.player, id, { cities: [...set] }) : CP.createCorps(S, S.player, leader, [...set], aim);
      toast(r.msg, 4000); if (r.ok) { R.log(S, r.msg); AU.sfx('drum'); }
      openCorps(); renderAll();
    }
  });
  draw();
}

// ---------- 制度改革 ----------
function openReform() {
  const f = R.fac(S, S.player), lord = !!S.hero;
  const card = ([k, x]) => {
    const on = RF.has(S, S.player, k), can = RF.canAdopt(S, S.player, k);
    return `<div class="rf ${on ? 'on' : can.ok ? 'can' : ''}"><b>${on ? '✓ ' : ''}${x.name}</b><span class="good">＋${x.good}</span><span class="bad">－${x.bad}</span>
      ${on ? `<small>已推行</small>` : lord ? `<small>名望 ${x.cost}</small>` : `<button class="btn small ${can.ok ? 'red' : ''}" data-a="adopt" data-k="${k}" ${can.ok ? '' : 'disabled'}>推行・名望 ${x.cost}</button>${can.ok ? '' : `<small>${can.msg}</small>`}`}</div>`;
  };
  openModal(`<button class="btn small close-x" data-a="close">✕</button><h3>制度改革</h3>
    <div class="note">名望 <b>${RF.fameOf(S, S.player)}</b>（每月 +${RF.fameGain(S, S.player)}：城池越多、爵位越高、奉迎天子都會增加；攻下一座城 +3）。制度一旦推行就長期有效、不能廢除，每一條都有代價。${lord ? '<br>你是武將身分，制度由主公決定。' : ''}</div>
    <div class="rf-tree">${RF.BRANCHES.map(b => `<div class="rf-col"><h4>${b}</h4>${Object.entries(RF.REFORMS).filter(([, x]) => x.branch === b).map(card).join('<i class="rf-arrow">▼</i>')}</div>`).join('')}</div>
    <div class="muted">其他勢力也會推行制度：${Object.values(S.factions).filter(x => x.alive && x.id !== S.player && Object.keys(x.reforms || {}).length).map(x => `${esc(x.name)}（${Object.keys(x.reforms).map(k => RF.REFORMS[k].name).join('、')}）`).join('；') || '目前還沒有'}</div>`,
  (a, el) => {
    if (a !== 'adopt') return;
    const r = RF.adopt(S, S.player, el.dataset.k);
    toast(r.msg, 4000);
    if (r.ok) { AU.sfx('up'); if (el.dataset.k === 'shangshu') S.orders++; achToast(); renderAll(); }
    openReform();
  });
}

// ---------- 家族：婚姻、子嗣、立嗣 ----------
function openFamily() {
  const f = R.fac(S, S.player), g = R.gen(S, f.ruler), lord = !!S.hero;
  const why = FA.canWed(S, S.player);
  const kids = FA.kidsOf(S, g.id), grown = FA.grownKids(S, g).filter(x => x.status !== 'dead');
  const others = Object.values(S.factions).filter(x => x.alive && x.id !== S.player);
  const cands = FA.heirCandidates(S, S.player);
  const wedHtml = g.spouse
    ? `<p>夫人：<b>${esc(g.spouse.name)}</b>${g.spouse.from ? `（${esc(R.fac(S, g.spouse.from).name)}宗室，聯姻）` : ''}</p>`
    : why ? `<p class="muted">${esc(why)}，暫時不能成婚。</p>`
      : lord ? `<p class="muted">主公尚未成婚。</p>`
        : `<p>尚未成婚。成婚後每年有機會得子，子女 ${R.ADULT} 歲成年後出仕，能力承自父親。</p>
        <div class="row"><button class="btn ${f.gold >= FA.FAM.WED_COST ? 'red' : ''}" data-a="wed" ${f.gold >= FA.FAM.WED_COST ? '' : 'disabled'}>納娶・金 ${FA.FAM.WED_COST}</button><span>迎娶民間女子，名望 +2</span></div>
        <div class="sec">與他國聯姻（聘禮金 ${FA.FAM.ALLY_COST}）</div>
        <div class="muted">成功後關係 +${FA.FAM.ALLY_GAIN}、${FA.FAM.ALLY_TRUCE / 12} 年內互不侵犯、名望 +4，所生子女資質略高。關係要有 ${FA.FAM.ALLY_REL} 以上才談得成；失敗會折損一半聘禮。</div>
        <div class="fam-ally">${others.map(x => { const p = FA.allyWedChance(S, S.player, x.id), ok = p > 0 && f.gold >= FA.FAM.ALLY_COST;
          return `<button class="btn small" data-a="ally" data-f="${x.id}" ${ok ? '' : 'disabled'}>${esc(x.name)}<small>${p > 0 ? `成功率 ${p}%` : `關係 ${f.relations[x.id] || 0}`}</small></button>`; }).join('')}</div>`;
  openModal(`<button class="btn small close-x" data-a="close">✕</button><h3>家族</h3>
    <div class="fam-head">${portraitImg(g, 56)}<div><b>${esc(g.name)}</b>　${S.year - g.born} 歲<br><span class="muted">${esc(R.rankTitle(S, S.player))}</span></div></div>
    <div class="sec">婚姻</div>${wedHtml}
    <div class="sec">子嗣</div>
    ${kids.length || grown.length ? `<div class="fam-kids">${grown.map(k => `<div class="fam-kid on">${portraitImg(k, 40)}<div><b>${esc(k.name)}</b>　${S.year - k.born} 歲<br><span class="muted">勇${k.str} 謀${k.int} 治${k.pol} 德${k.cha}${k.faction === S.player ? '' : '・不在本國'}</span></div></div>`).join('')}
      ${kids.map(k => `<div class="fam-kid"><div class="fam-baby">${S.year - k.born}</div><div><b>${esc(k.name)}</b>　${S.year - k.born} 歲<br><span class="muted">${FA.talentOf(k)}・${k.born + R.ADULT} 年成年</span></div></div>`).join('')}</div>`
      : '<p class="muted">還沒有子嗣。</p>'}
    <div class="sec">立嗣</div>
    <p class="muted">君主身故時由嗣子繼位；沒有立嗣就照子嗣、兄弟的順序。目前：<b>${f.heir ? esc(f.heir) : '未立'}</b></p>
    ${lord ? '' : `<div class="fam-ally">${cands.map(k => `<button class="btn small ${f.heir === k.name ? 'sel' : ''}" data-a="heir" data-g="${k.id}">${esc(k.name)}<small>勇${k.str} 謀${k.int} 治${k.pol} 德${k.cha}</small></button>`).join('') || '<span class="muted">本國沒有君主的親族可立。</span>'}${f.heir ? '<button class="btn small" data-a="heir" data-g="0">取消立嗣</button>' : ''}</div>`}`,
  (a, el) => {
    let r = null;
    if (a === 'wed') r = FA.wed(S, S.player);
    if (a === 'ally') r = FA.allyWed(S, S.player, el.dataset.f);
    if (a === 'heir') r = FA.setHeir(S, S.player, +el.dataset.g);
    if (!r) return;
    toast(r.msg, 5000);
    if (r.ok) { AU.sfx(a === 'heir' ? 'up' : 'win'); achToast(); }
    renderAll(); openFamily();
  });
}

// ---------- 自創武將（存在本機，開新局時加入自己的勢力） ----------
const loadCustoms = () => { try { const a = JSON.parse(localStorage.getItem('pxqx.custom') || '[]'); return Array.isArray(a) ? a.map(FA.cleanCustom).filter(Boolean).slice(0, FA.FAM.CUSTOM_MAX) : []; } catch { return []; } };
function openCustom(edit = null) {
  const list = loadCustoms(), F = FA.FAM, KS = [['str', '勇'], ['int', '謀'], ['pol', '治'], ['cha', '德']];
  const save = l => SV.store('pxqx.custom', JSON.stringify(l));
  if (edit == null) {
    openModal(`<button class="btn small close-x" data-a="close">✕</button><h3>自創武將</h3>
      <div class="note">最多 ${F.CUSTOM_MAX} 位。勾選「登場」的武將會在<b>開新局時加入你的勢力</b>（每週挑戰與新手教學除外）。能力共 ${F.CUSTOM_POINTS} 點，每項 ${F.STAT_MIN}～${F.STAT_MAX}。</div>
      <div class="fam-kids">${list.map((d, i) => `<div class="fam-kid ${d.on ? 'on' : ''}"><div class="fam-baby">${esc(d.name[0])}</div><div><b>${esc(d.name)}</b>　${esc(d.trait)}<br><span class="muted">勇${d.str} 謀${d.int} 治${d.pol} 德${d.cha}</span></div>
        <span class="fam-ops"><button class="btn small ${d.on ? 'sel' : ''}" data-a="on" data-i="${i}">${d.on ? '登場' : '不登場'}</button><button class="btn small" data-a="edit" data-i="${i}">修改</button><button class="btn small danger" data-a="del" data-i="${i}">刪除</button></span></div>`).join('') || '<p class="muted">還沒有自創武將。</p>'}</div>
      ${list.length < F.CUSTOM_MAX ? '<div class="row"><button class="btn red" data-a="add">新增武將</button></div>' : ''}`,
    (a, el) => {
      const i = +el.dataset.i;
      if (a === 'add') openCustom(-1);
      if (a === 'edit') openCustom(i);
      if (a === 'on') { list[i].on = !list[i].on; save(list); openCustom(); }
      if (a === 'del') { list.splice(i, 1); save(list); openCustom(); }
    });
    return;
  }
  const d = edit >= 0 ? { ...list[edit] } : { name: '', str: 75, int: 75, pol: 75, cha: 75, trait: '鐵壁', on: true };
  const draw = () => {
    const left = F.CUSTOM_POINTS - KS.reduce((n, [k]) => n + d[k], 0);
    openModal(`<button class="btn small close-x" data-a="back">✕</button><h3>${edit >= 0 ? '修改' : '新增'}自創武將</h3>
      <div class="row"><span>姓名</span><input id="cu-name" class="cu-in" maxlength="4" value="${esc(d.name)}" placeholder="最多四個字"></div>
      ${KS.map(([k, n]) => `<div class="row cu-row"><span>${n}</span><button class="btn small" data-a="dec" data-k="${k}">－5</button><b>${d[k]}</b><button class="btn small" data-a="inc" data-k="${k}" ${left >= 5 && d[k] + 5 <= F.STAT_MAX ? '' : 'disabled'}>＋5</button><i class="cu-bar"><i style="width:${d[k]}%"></i></i></div>`).join('')}
      <div class="muted">剩餘點數 <b>${left}</b></div>
      <div class="sec">天賦</div><div class="fam-ally">${Object.entries(TRAITS).map(([k, x]) => `<button class="btn small ${d.trait === k ? 'sel' : ''}" data-a="trait" data-k="${k}">${k}<small>${esc(x.desc)}</small></button>`).join('')}</div>
      <div class="row"><button class="btn red" data-a="ok">儲存</button><button class="btn" data-a="back">取消</button></div>`,
    (a, el) => {
      const inp = document.getElementById('cu-name'); if (inp) d.name = inp.value;
      const k = el.dataset.k;
      if (a === 'dec') { d[k] = Math.max(F.STAT_MIN, d[k] - 5); draw(); }
      if (a === 'inc') { d[k] = Math.min(F.STAT_MAX, d[k] + 5); draw(); }
      if (a === 'trait') { d.trait = k; draw(); }
      if (a === 'back') openCustom();
      if (a === 'ok') {
        const c = FA.cleanCustom(d);
        if (!c) { toast('請輸入姓名'); return; }
        if (GENERALS.some(g => g.name === c.name) || list.some((x, i) => x.name === c.name && i !== edit)) { toast('已經有同名的武將'); return; }
        if (edit >= 0) list[edit] = c; else list.push(c);
        save(list); openCustom();
      }
    });
  };
  draw();
}

// ---------- 列傳圖鑑（跨局累積） ----------
let codexTab = 'g';
function openCodex(tab = codexTab, pick = null) {
  codexTab = tab;
  const d = CX.loadCodex();
  if (S) CX.syncCodex(S, d);
  const st = CX.codexStats(d);
  const tabs = [['g', `武將 ${st.g2}/${st.gN}`], ['it', `寶物 ${st.it}/${st.itN}`], ['ev', `劇情 ${st.ev}/${st.evN}`]];
  let body = '';
  if (tab === 'g' && pick) {
    const g0 = GENERALS.find(g => g.name === pick), lv = d.g[pick] || 0;
    const live = S && lv >= 2 ? S.generals.find(g => g.name === pick) : null, g = live || g0;
    const kin = Object.entries(IN.staticBonds(pick));
    body = `<div class="captive">${portraitImg(g0, 96)}<div><h3>${esc(pick)}</h3><span class="muted">${g0.born}～${g0.died}${g0.violent ? '（死於非命）' : ''}</span>
      <div class="muted">${lv >= 2 ? '曾在你麾下' : '聞名'}</div></div></div>
      <div class="note bio">${esc(BIOS[pick] || '')}</div>
      ${lv >= 2 ? `<div class="stats"><span>勇</span>${bar(g.str, 100, 'red')}<span>${g.str}</span><span>謀</span>${bar(g.int, 100, 'blue')}<span>${g.int}</span><span>治</span>${bar(g.pol, 100)}<span>${g.pol}</span><span>德</span>${bar(g.cha, 100, 'gold')}<span>${g.cha}</span></div>
        <div class="note"><b>天賦・${g.trait}</b>：${TRAITS[g.trait].desc}<br><b>性格・${g.pers}</b>：${PERSONALITIES[g.pers]}</div>` : '<div class="note">能力、天賦與性格要等他在你麾下效力過才會記錄。</div>'}
      ${kin.length ? `<div class="note"><b>人物關係</b>：${kin.map(([n, k]) => `<span class="bond ${k === '宿敵' ? 'foe' : ''}">${k}・${esc(n)}</span>`).join(' ')}</div>` : ''}
      ${live ? `<div class="note"><b>本局</b>：${live.rec ? `${live.rec.b} 戰 ${live.rec.w} 勝` : '尚未出戰'}・功績 ${live.exp || 0}${IT.itemsOf(S, live).length ? `・持有 ${IT.itemsOf(S, live).map(x => x.name).join('、')}` : ''}</div>` : ''}
      <div class="row"><button class="btn" data-a="tab" data-k="g">返回名冊</button></div>`;
  } else if (tab === 'g') {
    body = `<div class="muted">金框：曾在你麾下（解鎖能力）；一般：這幾局裡曾經登場；灰色：尚未遇見。</div>
      <div class="cx-grid">${GENERALS.map(g => { const lv = d.g[g.name] || 0; return `<div class="cx-g lv${lv}" ${lv ? `data-a="gen" data-n="${esc(g.name)}"` : ''}>${lv ? portraitImg(g, 48) : '<i class="cx-q">？</i>'}<span>${lv ? esc(g.name) : '？？？'}</span></div>`; }).join('')}</div>`;
  } else if (tab === 'it') {
    body = `<div class="muted">曾經收進你的寶物庫、或由你的臣下持有的寶物。</div>
      <div class="glist">${IT.ITEMS.map(it => d.it[it.id] ? `<div class="grow item-row">${itemArt(it, 64)}<div>${itemChip(it)}<span class="muted">${it.kind}・${IT.bonusText(it)}</span><div class="muted">${esc(it.desc || '')}</div></div></div>` : `<div class="grow item-row lock"><i class="it-art it-q">？</i><div><span class="item">？？？</span><span class="muted">${it.kind}・尚未取得</span></div></div>`).join('')}</div>`;
  } else {
    body = `<div class="muted">親身經歷、或在你的時代發生過的歷史劇情。</div>
      ${ST.CHAPTERS.slice(1).map((nm, i) => { const evs = ST.STORY.filter(e => e.ch === i + 1); return `<div class="sec">第${'一二三四五六'[i]}章 ${nm}（${evs.filter(e => d.ev[e.id]).length}/${evs.length}）</div><div class="cx-evs">${evs.map(e => `<span class="cx-ev ${d.ev[e.id] ? 'on' : ''}">${d.ev[e.id] && storyArt(e.id) ? `<img src="${storyArt(e.id)}" alt="" loading="lazy">` : ''}${d.ev[e.id] ? esc(e.title) : '？？？'}</span>`).join('')}</div>`; }).join('')}`;
  }
  openModal(`<button class="btn small close-x" data-a="close">✕</button><h3>列傳圖鑑<small class="muted">　收錄 ${st.pct}%</small></h3>
    <div class="seg row">${tabs.map(([k, n]) => `<button class="btn small ${k === tab ? 'sel' : ''}" data-a="tab" data-k="${k}">${n}</button>`).join('')}</div>${body}`,
  (a, el) => {
    if (a === 'tab') openCodex(el.dataset.k);
    if (a === 'gen') openCodex('g', el.dataset.n);
  });
}

function openGenerals() {
  const gens = R.gensOf(S, S.player).sort((a, b) => b.str + b.int - a.str - a.int);
  openModal(`<button class="btn small close-x" data-a="close">✕</button><h3>我方武將（${gens.length}）</h3>
    <div class="row"><button class="btn small" data-a="items">寶物（庫藏 ${IT.treasury(S, S.player).length}）</button>${S.hero ? '' : `<button class="btn small" data-a="corps">軍團（${CP.corpsList(S).length}）</button>`}</div>
    <div class="note">官職：${CT.officeSummary(S, S.player).map(o => `<b>${o.k}</b> ${o.hs.map(g => esc(g.name)).join('、') || '—'}（${o.hs.length}/${o.n}）`).join('　')}<br><span class="muted">點武將可任免官職；名額隨爵位增加。${Object.entries(CT.OFFICES).map(([k, o]) => `${k}：${o.desc}`).join('；')}。</span></div>
    <div class="glist">${gens.map(g => `<div class="grow" data-a="g" data-g="${g.id}">${portraitImg(g)}<div><div class="nm">${esc(g.name)}</div>
      <div class="st"><span>勇${g.str}</span><span>謀${g.int}</span><span>治${g.pol}</span><span>德${g.cha}</span>${g.grown ? `<span class="up">▲${g.grown}</span>` : ''}${g.office ? `<span class="bond">${g.office}</span>` : ''}${IT.itemsOf(S, g).map(itemChip).join('')}</div></div>
      <div class="muted">${genWhere(g)}<br>忠${g.loyalty}</div><span class="done">${genState(g)}</span></div>`).join('')}</div>`,
  (a, el) => { if (a === 'g') openGeneral(+el.dataset.g, true); if (a === 'items') openItems(); if (a === 'corps') openCorps(); });
}

function openGeneral(id, back) {
  const g = R.gen(S, id);
  const isRuler = g.faction && R.fac(S, g.faction).ruler === g.id;
  openModal(`<button class="btn small close-x" data-a="${back ? 'back' : 'close'}">✕</button>
    <div class="captive">${portraitImg(g, 96)}<div><h3>${isRuler ? '👑' : ''}${esc(g.name)}</h3>${g.faction ? facTag(g.faction) : '<span class="tag" style="background:#4a5666">在野</span>'}
    <div class="muted">${genWhere(g)}${g.faction === S.player ? `・忠誠 ${g.loyalty}` : ''}</div></div></div>
    <div class="stats"><span>勇</span>${bar(g.str, 100, 'red')}<span>${g.str}</span><span>謀</span>${bar(g.int, 100, 'blue')}<span>${g.int}</span>
    <span>治</span>${bar(g.pol, 100)}<span>${g.pol}</span><span>德</span>${bar(g.cha, 100, 'gold')}<span>${g.cha}</span></div>
    ${BIOS[g.name] ? `<div class="note bio">${esc(BIOS[g.name])}<br><span class="muted">${g.born}～${g.status === 'dead' ? `${g.diedAt || g.died}（已故）` : '?'}　本局戰績：${g.rec ? `${g.rec.b} 戰 ${g.rec.w} 勝` : '尚未出戰'}</span></div>` : ''}
    <div class="note"><b>天賦・${g.trait}</b>：${TRAITS[g.trait].desc}<br><b>性格・${g.pers}</b>：${PERSONALITIES[g.pers]}</div>
    ${(() => { const its = IT.itemsOf(S, g); return its.length ? `<div class="note"><b>寶物</b>：${its.map(it => `${itemChip(it)}<span class="muted">${IT.bonusText(it)}</span>`).join('　')}<br><span class="muted">能力加成已算在上面的數值裡。</span></div>` : ''; })()}
    ${(() => { const bs = IN.bondsOf(S, g).filter(b => b.g.status !== 'dead' || IN.goodBond(b.k)); return bs.length ? `<div class="note"><b>人物關係</b>：${bs.map(b => `<span class="bond ${b.k === '宿敵' ? 'foe' : ''}">${b.k}・${esc(b.g.name)}${b.g.status === 'dead' ? '（已故）' : ''}</span>`).join(' ')}<br><span class="muted">與交好者同隊出陣攻擊 +10%，對上宿敵攻擊 +15%；招降、登用時交情也有影響。</span></div>` : ''; })()}
    ${!S.hero && g.faction === S.player && !isRuler && g.status === 'active' ? `<div class="note"><b>官職</b>：${g.office ? `${g.office}（${CT.OFFICES[g.office].desc}）` : '無'}
      <div class="row" style="margin:4px 0 0">${Object.keys(CT.OFFICES).map(k => { const n = CT.officeSlots(S, S.player, k), h = CT.holders(S, S.player, k).length; return `<button class="btn small ${g.office === k ? 'sel' : ''}" data-a="office" data-k="${k}" ${g.office === k || h < n ? '' : 'disabled'}>${k} ${h}/${n}</button>`; }).join('')}${g.office ? '<button class="btn small" data-a="office" data-k="">解任</button>' : ''}</div></div>` : g.office ? `<div class="note"><b>官職</b>：${g.office}</div>` : ''}
    <div class="grow-note">功績 ${g.exp || 0}・已成長 ${g.grown || 0}／${R.GROW.cap}${(g.grown || 0) < R.GROW.cap ? `　下一級：${['str', 'int', 'pol', 'cha'].map(k => `${{ str: '勇', int: '謀', pol: '治', cha: '德' }[k]} ${(g.xp && g.xp[k]) || 0}/${R.growNeed(g[k])}`).join('　')}` : '（已達成長上限）'}<br>內政與作戰都會累積功績：開墾經商長治、徵兵長德與勇、作戰與單挑長勇、計策長謀。</div>`,
  (a, el) => {
    if (a === 'back') openGenerals();
    if (a === 'office') {
      const k = el.dataset.k || null;
      const r = CT.appoint(S, S.player, g.id, k === g.office ? null : k);
      toast(r.msg); if (r.ok) R.log(S, r.msg);
      openGeneral(id, back); renderAll();
    }
  });
}

// ---------- 外交 ----------
function openDiplomacy() {
  const me = R.fac(S, S.player);
  const others = Object.values(S.factions).filter(f => f.alive && f.id !== S.player);
  const coal = R.canCallCoalition(S, S.player);
  openModal(`<button class="btn small close-x" data-a="close">✕</button><h3>外交（每項 1 軍令，剩 ${S.orders}）</h3>
    <div class="muted">贈禮 200 金提高關係；關係 0 以上可議停戰、50 以上可結盟。接壤的小勢力（4 城以下）與我方實力懸殊時可勸其歸附。</div>
    ${others.map(f => {
      const rel = me.relations[f.id] || 0;
      const st = me.alliance[f.id] ? '同盟' : (me.truce[f.id] || 0) > S.turn ? `停戰至 ${truceEnd(me.truce[f.id])}` : '敵對';
      const dis = S.orders <= 0 ? 'disabled' : '';
      return `<div class="note"><div class="row" style="margin:0">${facTag(f.id)}<span>${R.citiesOf(S, f.id).length} 城・兵 ${fmt(R.totalTroops(S, f.id))}</span><span class="muted">${f.aiType}</span><b style="margin-left:auto">${st}</b></div>
        <div class="row" style="margin:4px 0 0"><span>關係 ${rel}</span><div style="flex:1">${bar(rel + 100, 200, rel >= 0 ? '' : 'red')}</div></div>
        <div class="row" style="margin:2px 0 0">
          <button class="btn small" data-a="gift" data-f="${f.id}" ${dis}>贈禮</button>
          <button class="btn small" data-a="truce" data-f="${f.id}" ${dis || (rel < 0 || R.atPeace(S, S.player, f.id) ? 'disabled' : '')}>停戰 ${rel >= 0 ? R.truceChance(S, S.player, f.id) + '%' : ''}</button>
          <button class="btn small" data-a="ally" data-f="${f.id}" ${dis || (rel < 50 || me.alliance[f.id] ? 'disabled' : '')}>結盟 ${rel >= 50 ? R.allyChance(S, S.player, f.id) + '%' : ''}</button>
          ${me.alliance[f.id] ? `<button class="btn small red" data-a="break" data-f="${f.id}">斷盟</button>` : ''}
          <button class="btn small" data-a="debate" data-f="${f.id}" ${dis}>舌戰</button>
          ${S.emperor === S.player && CT.edictReady(S, S.player) ? `${CT.edictChance(S, S.player, 'truce', f.id) ? `<button class="btn small" data-a="edict" data-k="truce" data-f="${f.id}" ${dis}>罷兵詔 ${CT.edictChance(S, S.player, 'truce', f.id)}%</button>` : ''}${CT.edictChance(S, S.player, 'outlaw', f.id) ? `<button class="btn small red" data-a="edict" data-k="outlaw" data-f="${f.id}" ${dis}>討伐詔</button>` : ''}` : ''}
          ${CT.outlawed(S, f.id) ? '<b class="muted">朝敵</b>' : ''}
          ${IN.submitChance(S, S.player, f.id) ? `<button class="btn small gold" data-a="submit" data-f="${f.id}" ${dis}>勸降 ${IN.submitChance(S, S.player, f.id)}%</button>` : ''}
        </div></div>`;
    }).join('')}
    ${(() => { const ts = EL.tribesNear(S, S.player); return ts.length ? `<div class="sec">異民族</div>${ts.map(t => { const T_ = EL.TRIBES[t], rel = EL.tribeRel(S, t, S.player), cq = EL.conquerChance(S, S.player, t), el = Object.values(EL.ELITES).filter(e => e.tribe === t).map(e => e.name).join('、');
      return `<div class="note"><div class="row" style="margin:0"><b>${T_.name}</b><span class="muted">鄰接 ${EL.tribeCities(S, t).filter(c => c.owner === S.player).map(c => c.name).join('、')}</span><b style="margin-left:auto">${rel < EL.TRIBE_RAID_BELOW ? '會寇邊' : rel >= EL.TRIBE_FRIEND ? '友好' : '觀望'}</b></div>
        <div class="row" style="margin:4px 0 0"><span>關係 ${rel}</span><div style="flex:1">${bar(rel + 100, 200, rel >= 0 ? '' : 'red')}</div></div>
        <div class="muted">關係低於 ${EL.TRIBE_RAID_BELOW} 會寇掠邊城；${EL.TRIBE_FRIEND} 以上可使用${el}；${EL.TRIBE.lendRel} 以上每年可借兵。</div>
        <div class="row" style="margin:2px 0 0"><button class="btn small" data-a="tgift" data-t="${t}" ${S.orders <= 0 ? 'disabled' : ''}>懷柔（金 ${EL.TRIBE.giftGold}）</button>
          <button class="btn small red" data-a="tconq" data-t="${t}" ${S.orders <= 0 || !cq.p ? 'disabled' : ''}>征討 ${cq.p ? cq.p + '%' : `（需 ${fmt(EL.TRIBE.conquerTroops)} 兵）`}</button>
          ${EL.canLend(S, S.player, t) ? `<button class="btn small gold" data-a="tlend" data-t="${t}" ${S.orders <= 0 ? 'disabled' : ''}>借兵</button>` : ''}</div></div>`; }).join('')}` : ''; })()}
    ${S.emperor === S.player ? `<div class="note"><b>天子詔令</b>（每 ${CT.EDICT_GAP} 個月一道，軍令 1）${CT.edictReady(S, S.player) ? '' : `：下一道詔令要等到 ${truceEnd((S.edictTurn || 0) + CT.EDICT_GAP)}`}<br>
      <span class="muted">${Object.values(CT.EDICTS).map(e => `${e.name}（金 ${e.gold}）：${e.desc}`).join('<br>')}</span>
      ${CT.grantable(S, S.player) ? `<div class="row" style="margin:4px 0 0"><button class="btn small gold" data-a="edict" data-k="grant" ${S.orders <= 0 || !CT.edictReady(S, S.player) ? 'disabled' : ''}>請封爵位</button></div>` : ''}</div>` : ''}
    ${coal ? `<div class="note"><b>合縱聯軍</b>：${esc(R.fac(S, coal).name)}勢力過大，可號召諸侯共同討伐（金 300，軍令 1）。<br>
      <button class="btn red small" data-a="coal" ${S.orders <= 0 ? 'disabled' : ''}>發起聯軍</button></div>` : ''}`,
  (a, el) => {
    if (a === 'coal') {
      const r = R.callCoalition(S, S.player);
      toast(r.msg, 3500); if (r.ok) { S.orders--; R.log(S, r.msg); }
      renderAll(); openDiplomacy(); return;
    }
    if (a === 'tgift' || a === 'tconq' || a === 'tlend') {
      if (S.orders <= 0) { toast('軍令不足'); return; }
      const t = el.dataset.t;
      const r = a === 'tgift' ? EL.tribeGift(S, S.player, t) : a === 'tconq' ? EL.tribeConquer(S, S.player, t) : EL.tribeLend(S, S.player, t);
      toast(r.msg, 4000); if (r.ok) { S.orders--; R.log(S, r.msg, a === 'tconq' && !r.win ? 'warn' : ''); if (a === 'tconq') AU.sfx(r.win ? 'win' : 'lose'); }
      renderAll(); openDiplomacy(); return;
    }
    if (a === 'edict') {
      if (S.orders <= 0) { toast('軍令不足'); return; }
      const r = CT.doEdict(S, S.player, el.dataset.k, el.dataset.f);
      toast(r.msg, 4000); if (r.ok) { S.orders--; AU.sfx('gong'); }
      renderAll(); openDiplomacy(); return;
    }
    const f = el.dataset.f; if (!f) return;
    if (a !== 'break' && S.orders <= 0) { toast('軍令不足'); return; }
    if (a === 'debate') {
      const me = bestTalker(S.player), foe = bestTalker(el.dataset.f);
      if (!me || !foe) { toast('沒有可以出面的人'); return; }
      S.orders--; closeModal();
      runDebate(me, foe, `舌戰・${R.fac(S, el.dataset.f).name}`, `${me.name}出使${R.fac(S, el.dataset.f).name}，與${foe.name}當廷辯論。辯勝則關係 +20，辯輸關係 -5。`).then(deb => {
        const d = deb.winner === 'a' ? 20 : deb.winner === 'd' ? -5 : 5;
        R.changeRel(S, S.player, el.dataset.f, d);
        const msg = `${me.name}與${foe.name}舌戰${deb.winner === 'a' ? '獲勝' : deb.winner === 'd' ? '落敗' : '不分勝負'}，與${R.fac(S, el.dataset.f).name}關係 ${d > 0 ? '+' : ''}${d}。`;
        toast(msg, 4000); R.log(S, msg); renderAll(); openDiplomacy();
      });
      return;
    }
    if (a === 'submit') {
      const r = IN.proposeSubmit(S, S.player, f);
      S.orders--; toast(r.msg, 4000); R.log(S, r.msg, r.win ? 'big' : '');
      if (r.win) { AU.sfx('win'); AC.bump(S, 'annex'); achToast(); R.checkVictory(S); }
      renderAll(); if (S.over) { closeModal(); gameOver(); return; } openDiplomacy(); return;
    }
    const r = R.diplomacy(S, S.player, f, a);
    toast(r.msg, 3500);
    if (r.ok) { if (a !== 'break') S.orders--; R.log(S, r.msg); }
    renderAll(); openDiplomacy();
  });
}
function truceEnd(turn) { const t = S.year * 12 + S.month + (turn - S.turn); return `${Math.floor(t / 12)} 年 ${t % 12 + 1} 月`; }

// ---------- 存讀檔 ----------
let quotaWarned = false;   // 自動存檔失敗時，每次開啟遊戲只跳一次視窗
function saveSlot(slot, auto) {
  const r = SV.writeSlot(slot, S);
  if (r.ok) { if (!auto) toast('已存檔'); return true; }
  if (!r.quota) toast('存檔失敗：' + r.msg);
  else if (auto && (quotaWarned || !$('modal').classList.contains('hidden'))) toast('儲存空間已滿，自動存檔失敗', 5000);
  else { quotaWarned = true; openQuota(slot, auto); }
  return false;
}
const slotName = s => (s === 'auto' ? '自動存檔' : '檔案 ' + s);
const slotLabel = s => { const m = SV.slotMeta(s); return m ? `${esc(m.fac)}・${esc(m.date)}` : '（空）'; };

// 儲存空間已滿：讓玩家匯出或刪除舊存檔後重試
function openQuota(slot, auto) {
  const used = SV.SLOTS.filter(s => SV.slotBytes(s));
  openModal(`<button class="btn small close-x" data-a="close">✕</button><h3>儲存空間已滿</h3>
    <p>瀏覽器的儲存空間不足，「${slotName(slot)}」沒有存成功。請刪除不需要的存檔再重試，也可以先把進度匯出成備份檔。</p>
    ${used.map(s => `<div class="row"><span>${slotName(s)}：${slotLabel(s)}（${Math.ceil(SV.slotBytes(s) / 1024)} KB）</span><button class="btn small" data-a="exps" data-s="${s}">匯出</button><button class="btn small danger" data-a="del" data-s="${s}">刪除</button></div>`).join('')}
    <div class="foot"><button class="btn red" data-a="retry">重試存檔</button><button class="btn" data-a="expcur">匯出目前進度</button></div>`,
  (a, el) => {
    if (a === 'exps') exportSave(SV.readSlot(el.dataset.s));
    if (a === 'expcur') exportSave(SV.pack(S));
    if (a === 'del') {
      const s = el.dataset.s;
      choose(`刪除${slotName(s)}？`, `<p>${slotLabel(s)}，刪除後無法復原。</p>`, [{ label: '刪除', cls: 'danger' }], { closable: true })
        .then(k => { if (k === 0) SV.removeSlot(s); openQuota(slot, auto); });
    }
    if (a === 'retry') { const r = SV.writeSlot(slot, S); if (r.ok) { closeModal(); toast('已存檔'); } else toast('儲存空間仍不足，請再刪除其他存檔'); }
  });
}

function enterState(state, msg) {
  S = state; sel = null; tut = null; closeModal(); startGame(false); toast(msg);
}
function loadSlot(slot) {
  const d = SV.readSlot(slot);
  if (!d) { toast('沒有存檔'); return; }
  let state;
  try { state = SV.migrate(d.state); } catch (e) { toast('讀檔失敗：' + e.message, 4000); return; }
  const old = (d.state.version || 0) < SV.SAVE_VERSION;
  enterState(state, `讀取：${d.meta ? `${d.meta.fac}・${d.meta.date}` : slotName(slot)}${old ? '（舊版存檔已升級）' : ''}`);
}

// 匯出／匯入 JSON 備份
function exportSave(data) {
  if (!data || !data.state) { toast('沒有可匯出的存檔'); return; }
  const url = URL.createObjectURL(new Blob([SV.exportText(data)], { type: 'application/json' }));
  const a = document.createElement('a');
  a.href = url; a.download = SV.exportName(data.meta || { fac: '存檔', date: '' });
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
  toast('已匯出備份');
}
function importSave() {
  const inp = document.createElement('input');
  inp.type = 'file'; inp.accept = '.json,application/json';
  inp.addEventListener('change', async () => {
    const file = inp.files[0]; if (!file) return;
    let state;
    try { state = SV.importText(await file.text()); } catch (e) { toast('匯入失敗：' + e.message, 4000); return; }
    if ($('screen-game').classList.contains('active')) {
      const k = await choose('匯入備份？', '<p>目前尚未存檔的進度會遺失。</p>', [{ label: '匯入', cls: 'red' }], { closable: true });
      if (k !== 0) return;
    }
    enterState(state, `已匯入：${R.fac(state, state.player).name}・${R.seasonName(state)}`);
  });
  inp.click();
}

function openLoadMenu() {
  openModal(`<button class="btn small close-x" data-a="close">✕</button><h3>讀取存檔</h3>
    ${SV.SLOTS.map(s => { const dis = SV.slotMeta(s) ? '' : 'disabled'; return `<div class="row"><button class="btn" data-a="load" data-s="${s}" ${dis}>${slotName(s)}</button><button class="btn small" data-a="exps" data-s="${s}" ${dis}>匯出</button><span>${slotLabel(s)}</span></div>`; }).join('')}
    <div class="row"><button class="btn" data-a="import">匯入備份</button></div>`,
  (a, el) => {
    if (a === 'load') loadSlot(el.dataset.s);
    if (a === 'exps') exportSave(SV.readSlot(el.dataset.s));
    if (a === 'import') importSave();
  });
}

function openMenu() {
  openModal(`<button class="btn small close-x" data-a="close">✕</button><h3>選單</h3>
    <div class="sec">存檔</div>${[1, 2, 3].map(s => `<div class="row"><button class="btn" data-a="save" data-s="${s}">存到檔案 ${s}</button><span>${slotLabel(s)}</span></div>`).join('')}
    <div class="sec">備份</div><div class="row"><button class="btn" data-a="export">匯出備份</button><button class="btn" data-a="import">匯入備份</button><span>JSON 檔，可換裝置或瀏覽器續玩</span></div>
    <div class="sec">聲音</div>
    <div class="row vol"><label>音效</label><input type="range" id="vol-sfx" min="0" max="100" value="${Math.round(AU.volume('sfx') * 100)}"><label>配樂</label><input type="range" id="vol-bgm" min="0" max="100" value="${Math.round(AU.volume('bgm') * 100)}"></div>
    <div class="sec">戰鬥演出</div><div class="row"><span class="seg"><button class="btn small ${cutOn() ? 'sel' : ''}" data-a="cut" data-v="on">開啟</button><button class="btn small ${cutOn() ? '' : 'sel'}" data-a="cut" data-v="off">關閉</button></span><span>單挑、計策、名將必殺、特殊兵種衝鋒的過場；加速或委任時自動略過</span></div>
    <div class="sec">經營</div><div class="row"><button class="btn" data-a="items">寶物</button><button class="btn" data-a="corps">軍團</button><button class="btn" data-a="fast">連續推進</button><button class="btn" data-a="reform">制度</button><button class="btn" data-a="family">家族</button><button class="btn" data-a="codex">圖鑑</button><span>寶物、軍團、一次推進數個月、制度改革、列傳圖鑑</span></div>
    <div class="sec">戰爭迷霧</div><div class="row"><span class="seg"><button class="btn small ${fogOn() ? 'sel' : ''}" data-a="fog" data-v="on">開啟</button><button class="btn small ${fogOn() ? '' : 'sel'}" data-a="fog" data-v="off">關閉</button></span><span>開啟時，遠處的敵軍與城池情報要靠斥候、細作、烽燧才看得到</span></div>
    <div class="sec">即時會戰</div><div class="row"><button class="btn red" data-a="rtdemo">試玩即時會戰</button><span>我方最強五將對上最強的敵國，在平原上即時廝殺；打完不影響本局</span></div>
    <div class="row"><button class="btn red" data-a="rtwater">試玩即時水戰</button><span>雙方換乘艨艟、走舸、樓船與火船，在江上看風向用火</span></div>
    <div class="row"><button class="btn red" data-a="rtsiege">試玩即時攻城</button><span>帶衝車與雲梯攻打最強敵國守將最多的城</span></div>
    <div class="sec">戰報</div><div class="row"><button class="btn" data-a="report">結算戰報</button><span>整理目前戰況成圖卡，可下載、分享到 Threads</span></div>
    <div class="sec">其他</div><div class="row"><button class="btn" data-a="loadm">讀取存檔</button><button class="btn" data-a="help">玩法說明</button><button class="btn danger" data-a="title">回到標題</button></div>`,
  (a, el) => {
    if (a === 'save' && saveSlot(el.dataset.s)) openMenu();
    if (a === 'loadm') openLoadMenu();
    if (a === 'items') openItems();
    if (a === 'corps') openCorps();
    if (a === 'fast') { closeModal(); openFast(); }
    if (a === 'reform') openReform();
    if (a === 'family') openFamily();
    if (a === 'codex') openCodex();
    if (a === 'cut') { SV.store('pxqx.cut', el.dataset.v); openMenu(); }
    if (a === 'fog') { S.opt.fog = el.dataset.v; S.intel = S.intel || {}; renderAll(); openMenu(); }
    if (a === 'report') { closeModal(); openReport('settle'); }
    if (a === 'rtdemo' && !busy) { closeModal(); rtDemo(); }
    if (a === 'rtsiege' && !busy) { closeModal(); rtDemo(true); }
    if (a === 'rtwater' && !busy) { closeModal(); rtDemo('water'); }
    if (a === 'export') exportSave(SV.pack(S));
    if (a === 'import') importSave();
    if (a === 'help') openHelp();
    if (a === 'title') { closeModal(); choose('回到標題？', '<p>尚未存檔的進度會遺失（自動存檔保留到上個月）。</p>', [{ label: '回到標題', cls: 'danger' }], { closable: true }).then(k => { if (k === 0) initTitle(); }); }
  });
  for (const k of ['sfx', 'bgm']) {
    const el = document.getElementById(`vol-${k}`);
    if (el) el.addEventListener('input', () => { AU.setVolume(k, el.value / 100); if (k === 'sfx') AU.sfx('click'); });
  }
}

function openHelp() {
  openModal(`<button class="btn small close-x" data-a="close">✕</button><div class="help"><h3>玩法說明</h3>
    <div class="row"><button class="btn red" data-a="tut">${TU.tutStatus() === 'done' ? '重玩' : '開始'}新手教學（約三分鐘）</button></div>
    <p>扮演一方君主，經營城池、招攬武將、合縱連橫，消滅所有其他勢力即可統一天下。</p>
    <h4>地圖</h4><p>天下有 44 座<b>城池</b>、9 處<b>關卡</b>、10 座<b>港口</b>，以道路（虛線）和水路（藍點線）相連。拖曳移動地圖，滾輪或雙指縮放，右下角按鈕也可縮放。
    關卡位於險要處，城防高、不能開墾經商；港口之間可走水路，速度較快。</p>
    <h4>軍情看板、時間軸、跟拍</h4><p>左上「軍情」列出天下所有部隊的狀態與預計抵達月數，紅色「來犯」是正朝我方據點前進的敵軍，點一列即可定位。發光流動的線是各部隊的行軍路線（橘色為我軍、紅色為來犯）。
    地圖下方時間軸顯示今年各月：金色為本月，紅數字為該月戰事數，黃點為秋收、紅點為聯軍期滿、藍點為停戰期滿，點月份可看當月大事。右上「跟拍」讓鏡頭跟著下一支即將交戰的部隊，☾／☀ 切換晝夜。</p>
    <h4>回合與軍令</h4><p>一個月一回合。每月有若干<b>軍令</b>（君主德越高、城池越多就越多），內政、出陣、外交每個指令花 1 點。每位武將每月只能行動一次。</p>
    <h4>移動武將</h4><p>在己方據點按<b>移動</b>（1 軍令），點選另一座己方據點，再勾選要調過去的武將（可多選）。只能經由己方或和平勢力的據點前往；鄰近據點本月內抵達，路途遙遠則需數個月，赴任途中不能執行指令。武將不帶兵，調兵請用出陣並以己方據點為目的地。</p>
    <h4>出陣與行軍</h4><ul><li>在己方據點按<b>出陣</b>，選最多 5 位武將、兵種與兵力，攜帶糧草，再到地圖上點選目的地（紅圈為可抵達的地點），出陣畫面會顯示路線經過的地形與預計天數。</li>
    <li>按「結束本月」後，所有勢力的部隊同時沿道路前進。部隊只能穿過己方或和平勢力的據點，遇到敵方或中立據點就停下攻城。</li>
    <li>敵我部隊在路上相遇會打<b>野戰</b>（水路上是水戰），沒有城牆，12 回合內分勝負。</li>
    <li>點地圖上的部隊旗幟可以改變目的地、停下或撤回。抵達己方據點會自動入城。</li>
    <li>部隊每月消耗糧草，糧盡士兵會逃散。冬季行軍較慢。</li></ul>
    <h4>軍團與連續推進</h4><ul><li><b>軍團</b>（選單或「武將」頁）：把一批據點交給一位軍團長，選方針「內政／守備／進攻」。每個月底他會調度城裡還待命的武將，不耗你的軍令；方針為進攻時會自己出兵，兵臨城下若發現守軍已增援就收兵，打下的城併入軍團。最多 ${CP.CORPS_MAX} 個軍團，花的是同一個國庫（保留金 ${CP.CORPS_RESERVE}）。軍團長謀、勇越高判斷越準。</li>
      <li><b>連續推進</b>：「結束本月」左邊的 ⏩，一次推進 3、6 或 12 個月；有重要軍報、劇情、事件或敵軍來犯就自動停下。配合委任與軍團，後期不必每座城每個月點一次。</li></ul>
    <h4>寶物</h4><ul><li>天下名品共 ${IT.ITEMS.length} 件：兵器、坐騎加勇，書冊加謀或治，珍寶加德。開局時在史實持有者身上（呂布的方天畫戟與赤兔、關羽的青龍偃月刀……），其餘流落民間。</li>
      <li><b>取得</b>：俘獲持有寶物的敵將會繳獲；到「寶物 → 天下名品」查傳聞地點，派武將去那座城「訪賢」有機會尋獲；偶爾有商人上門兜售；部分劇情也會得到。</li>
      <li><b>賞賜</b>：庫藏的寶物可賞給臣下（不耗軍令），能力立刻提升、忠誠上升；收回則忠誠 -15。每人每類各持一件。名馬的主人戰敗時多半能脫身不被俘；傳國玉璽讓各城民心每季 +1；青囊書延壽五年。</li></ul>
    <h4>治安、盜賊與民變</h4><ul><li>每座據點有<b>治安</b>：駐軍多、民心高、有武將鎮守就會慢慢上升；剛打下來的城 -${SE.SEC.captureLoss}，徵兵 -${SE.SEC.draftLoss}，施政 +${SE.SEC.governGain}。</li>
      <li>治安低於 ${SE.SEC.spawnBelow} 的據點容易冒出<b>盜賊</b>（地圖上的黑旗）：每月劫掠金錢、民心 -2、農商受損，而且越聚越多。駐軍多的城，守軍平日就會把小股盜賊清掉。</li>
      <li><b>巡察</b>提高治安並驅散部分賊眾；<b>討伐</b>打贏可收編降眾、奪回贓物；<b>招安</b>花錢把六成賊眾編入守軍，城裡若有隱居的豪傑還可能跟著出山。</li>
      <li>盜賊超過守軍兩倍、民心又低於 ${SE.SEC.riseOrder} 時可能爆發<b>民變</b>：城池被奪、變成中立。電腦勢力也會遇到，那就是趁虛而入的機會。</li></ul>
    <h4>運糧與劫糧</h4><ul><li>部隊隨軍最多帶 <b>${SP.CARRY_MONTHS} 個月</b>的糧。糧草剩不到半個月時，後方最近的己方據點會自動派出<b>運糧隊</b>（地圖上的糧車），沿己方或友好勢力的據點送到軍前；也可以在部隊面板按「催糧」。</li>
      <li>運糧隊沒有護衛，被敵軍部隊（或伏兵）攔到就會被<b>劫走</b>七成。點敵方的糧車按「劫糧」可以派兵去攔；斷了糧的部隊每月逃散一成半。</li>
      <li>深入敵境、後方沒有相連的己方據點時，運糧隊過不去，只能速戰速決。</li></ul>
    <h4>戰鬥演出與名將必殺</h4><ul><li>單挑、火計、落石、混亂與特殊兵種第一次衝鋒都有短過場；按「加速」或委任時自動略過，也可以在選單關閉。</li>
      <li><b>名將必殺</b>：${Object.keys(SIGS).length} 位名將各有一招，每場戰鬥發動一次。猛將（關羽「青龍偃月」、呂布「天下無雙」等）第一次攻擊敵隊時傷害 +25%；謀士（諸葛亮「借東風」、周瑜「火燒赤壁」等）第一次施放火計或混亂時成功率 +20。敵方名將也會發動。</li></ul>
    <h4>戰爭迷霧與情報</h4><ul><li>開局可選迷霧開或關（遊戲中到選單也能切換）。開啟時，你只看得到<b>己方與盟友據點一站以內</b>、以及己方部隊附近的敵軍；更遠的地方蓋著薄霧，城池只剩上次探得的舊情報，敵軍部隊完全看不到。</li>
      <li><b>烽燧</b>每級讓那座據點多看一站。<b>斥候</b>（計略，金 40）探明三站內的一處，維持 3 個月。<b>細作</b>（計略，金 120）潛伏在一座敵城，12 個月內持續回報那座城與鄰近據點，但每月有機會被查獲。</li>
      <li>埋伏中的敵軍即使在視野內也看不到。電腦勢力不受迷霧限制。</li></ul>
    <h4>制度改革</h4><ul><li>每個勢力每月累積<b>名望</b>（城池、爵位、奉迎天子、攻下城池都會增加），在總覽或選單的「制度」花名望推行。</li>
      <li>三條路線：<b>農政</b>（屯田制、均田制、鹽鐵官營）、<b>軍制</b>（兵戶制、部曲制、武庫）、<b>吏治</b>（唯才是舉或九品官人法二選一，之後是尚書台）。每條制度都有好處與代價，推行後不能廢除。</li>
      <li>電腦勢力也會依個性推行制度。</li></ul>
    <h4>家族與自創武將</h4><p>選單的「家族」可以讓君主<b>成婚</b>：納娶（金 ${FA.FAM.WED_COST}），或與關係 ${FA.FAM.ALLY_REL} 以上的勢力<b>聯姻</b>（聘禮金 ${FA.FAM.ALLY_COST}，成功後關係 +${FA.FAM.ALLY_GAIN}、${FA.FAM.ALLY_TRUCE / 12} 年互不侵犯）。婚後每年有機會得子，子女 ${R.ADULT} 歲成年出仕，能力承自父親；也可以在這裡<b>立嗣</b>。電腦君主同樣會成婚生子。標題畫面的「自創武將」可以設計最多 ${FA.FAM.CUSTOM_MAX} 位武將（能力共 ${FA.FAM.CUSTOM_POINTS} 點），開新局時加入你的勢力。</p>
    <h4>假想劇本</h4><p>選劇本時標示「假想」的三個劇本沒有歷史劇情：<b>英雄集結</b>（各年代的名將同時登場）、<b>隨機天下</b>（群雄各據一座隨機的城）、<b>飛將未亡</b>（呂布守住了下邳，官渡之戰多了一個變數）。</p>
    <h4>配樂</h4><p>配樂共八首，依情境切換：標題、平時、行軍、戰場、單挑、歷史劇情、勝利與敗亡。全部即時合成，不必下載音檔；音量在選單調整。</p>
    <h4>列傳圖鑑</h4><p>標題畫面或選單的「圖鑑」收錄 ${GENERALS.length} 位武將的列傳、${IT.ITEMS.length} 件寶物與 ${ST.STORY.length} 段歷史劇情，<b>跨局累積</b>：武將在你麾下效力過就解鎖能力，寶物進過你的庫房、劇情在你的時代發生過就會收錄。</p>
    <h4>活的城池</h4><p>地圖上的城池會跟著變：農田越多城外田地越多（隨季節變色），市集越熱鬧民居越多，蓋了設施城下會多出小建築，冬天積雪、夜裡點燈；被攻破的城會留下幾個月的焦土與黑煙。</p>
    <h4>迎擊、攔截與伏兵</h4><ul><li><b>迎擊</b>：點地圖上的敵軍部隊按「迎擊」（1 軍令），選一座己方據點出兵。迎擊部隊會一路追著目標，追上就打野戰，不會攻城；45 日內追不上或目標退走就自動回城。電腦也會出城迎擊來犯的部隊，或攔截要搶佔它鄰近中立城的敵軍。</li>
      <li><b>伏兵</b>：城池面板的「伏兵」（1 軍令）讓部隊埋伏在據點外，最多 3 個月；敵軍行經附近時由我方先手，伏兵從兩側與前方殺出，敵方部分部隊第一回合陷入混亂。智謀高的主將較適合。</li>
      <li><b>野戰地形</b>：兩軍在哪裡相遇就在哪種地形開打：平原、丘陵、林地、沼澤、渡口，翻山時是兩側高山夾著的<b>山道</b>。</li>
      <li><b>水戰</b>：在水路上相遇時改乘戰船：槍兵乘<b>艨艟</b>、騎兵乘輕快的<b>走舸</b>、弓兵乘居高射擊的<b>樓船</b>、衝車部隊改成<b>火船</b>（撞上敵船即放火）。每場水戰有風向，順風射擊與火攻較有利，船上起火會順風延燒到下風處。</li></ul>
    <h4>行軍的細節</h4><ul>
    <li><b>逐日行軍</b>：每月 30 天逐日計算。步兵常行日行 30 里；全騎兵 50 里；帶衝車 22 里；兩萬人以上縱隊拉長變慢。</li>
    <li><b>地形</b>：平原 ×1、丘陵 ×0.75、林地 ×0.7、沼澤 ×0.5、山地 ×0.45、棧道 ×0.3。官道 ×1.2，山徑 ×0.7。選取部隊時路線會依地形上色。</li>
    <li><b>渡河</b>：有渡口半天，無渡口 1～2 天；大雨漲水時無渡口的河過不去。水路順流（往東）快、逆流慢。</li>
    <li><b>天候</b>：北方與山區冬天下雪，江南春夏多雨；雨雪都會拖慢行軍，大雪還會凍傷士卒。南方夏秋有瘴癘。</li>
    <li><b>行軍方式</b>：常行每五日休整一日；倍道日夜兼程、速度約兩倍，但疲勞大增並有士兵掉隊；緩行較慢但能恢復疲勞。</li>
    <li><b>疲勞</b>：疲勞高時攻擊減弱、受創加重、計策氣力減少。長途奔襲後最好先休整再攻城。</li>
    <li><b>補給</b>：秋天可就地徵糧，耗糧較少；離己方據點越遠（超過兩站）耗糧越多。</li></ul>
    <h4>內政</h4><ul><li>開墾：提高農田，秋季收穫更多糧。</li><li>商業：提高市集，每季稅收增加。</li><li>修城：守城時減少傷害。</li>
    <li>徵兵：增加兵力，但降低民心。</li><li>施政：提高民心；民心影響收入，過低會發生騷亂。</li><li>訪賢：在城中尋找在野人才。</li></ul>
    <p>每月收稅，九月秋收。士兵每月消耗糧食，糧食不足時士兵會逃散。</p>
    <h4>攻城戰（六角格戰場）</h4><p>戰場左側為攻方陣地，右側是城牆、城門與本陣。
    雙方輪流行動，每回合每支部隊可<b>移動一次，再攻擊、施計、單挑或待機</b>。點我方部隊後，藍格可移動、紅格可攻擊（點兩次確認）。</p>
    <ul><li><b>攻方</b>須在 20 回合內攻破城門、佔領本陣，或擊潰所有守軍。</li><li><b>守方</b>撐過 20 回合，或擊退所有攻方部隊即獲勝。</li>
    <li>兵種：槍兵（穩健）、騎兵（移動遠，衝鋒有加成）、弓兵（射程 2，站在城牆或丘陵上射程 +1）、衝車（專破城門）。</li>
    <li>相剋：<b>槍剋騎、騎剋弓、弓剋槍</b>。林地與丘陵易守、河川難行；敵軍身旁會阻擋移動，多部隊包夾傷害更高。</li>
    <li>計策消耗氣力：火計（林地更易成功）、混亂（敵軍停擺一回合）、鼓舞、落石（須在丘陵或城牆上）。成功率看雙方智謀。</li></ul>
    <h4>武將成長</h4><p>武將執行內政或出戰都會累積<b>功績</b>，某項功績到門檻就提升該項能力：開墾、經商提升治；徵兵提升德與勇；施政提升治與德；訪賢提升德；作戰依攻擊、擊潰敵隊、單挑獲勝提升勇，計策成功提升謀，勝方多得。能力越高，下一級需要的功績越多；每位武將最多成長 12 點。武將詳情可看目前進度。</p>
    <h4>忠誠與人心</h4><p>武將一年以上沒被賞賜、君主德望不足、勢力缺糧時，忠誠每季慢慢下滑（單純被冷落最多降到 50，貴利者 35、野心家 25）。忠誠低於 40 可能出走；<b>野心家</b>忠誠低於 30 時，若坐鎮君主不在的城池，可能<b>據城投敵</b>。忠義之士與君主有交情者不會變心。打勝仗忠誠 +1，敗仗 -1。</p>
    <h4>計略</h4><p>城池面板的<b>計略</b>（軍令 1）由城中待命武將對兩站內的敵方施計，成功率主要比雙方謀略：<b>流言</b>降低敵城民心並使守軍逃散；<b>離間</b>降低敵將忠誠；<b>挖角</b>以重金延攬敵將（對方忠誠越低越容易，忠義之士幾乎不動）；<b>偽報</b>讓敵軍部隊下個月按兵不動。電腦勢力也會對你施計。</p>
    <h4>勸告降伏</h4><p>外交中，接壤且只剩 4 城以下、實力與我方懸殊的勢力會出現<b>勸降</b>按鈕；成功則城池、武將、部隊與金糧一併歸附。電腦大國也會這樣併吞小國。</p>
    <h4>人物關係</h4><p>結義（劉關張）、夫婦、知己、親族、宿敵。與交好者同隊出陣攻擊 +10%，對上宿敵 +15%；俘虜或在野人才與我方有交情時較易招降登用，若交好者在敵方則較難。並肩打贏 6 場的武將會結為知己。</p>
    <h4>委任</h4><p>城池面板可設<b>委任</b>方針（均衡、重農商、徵兵、守備）。月底時，該城仍待命的武將會依方針自動執行內政，不耗軍令、照常花金（至少保留 300 金）。總覽可一鍵全部委任或解除。</p>
    <h4>官職</h4><p>在武將詳情任免官職：<b>軍師</b>（計略與計策 +10%）、<b>將軍</b>（出陣攻擊 +8%）、<b>從事</b>（本人內政效果 +20%）、<b>侍中</b>（全勢力登用招降 +10%）。名額隨爵位增加，奉天子者將軍多一席。任官忠誠 +10，在任期間忠誠每季 +1。</p>
    <h4>天子詔令</h4><p>奉迎天子的勢力每 3 個月可下一道詔令（外交面板）：<b>請封爵位</b>（4 城封公、8 城封王）、<b>勅令罷兵</b>（命某勢力停戰一年）、<b>討伐詔書</b>（宣布朝敵一年：諸侯關係 -15、民心 -5，各方更願意攻打它）。</p>
    <h4>舌戰</h4><p>以謀略與德望交鋒的論辯，五合定勝負：<b>引經剋譬喻、譬喻剋詰問、詰問剋引經</b>。謀略高出 5 以上可看穿對方下一步。處置俘虜時可選「舌戰勸降」（辯勝必降、辯輸只好釋放）；外交中可遣使舌戰（辯勝關係 +20）。</p>
    <h4>每週挑戰</h4><p>標題畫面的「每週挑戰」每週一（台灣時間）換一題，例如「用曹操在 36 個月內攻下鄴城、消滅袁紹」；所有玩家同一週拿到同一題、同一個開局。期限內達成即獲得稱號（記在這台裝置的瀏覽器中），進度顯示在上方的 ⚑。</p>
    <h4>分享戰報</h4><p>一統天下、勢力覆滅或每週挑戰達成時，可產生戰報圖卡（勢力、君主、歷時、城池、名將、評價與稱號）。也可隨時在選單按「結算戰報」。圖卡可下載成 PNG，文字可複製或用手機的系統分享；「發到 Threads」會開啟 Threads 發文並複製文字。</p>
    <h4>成就與評價</h4><p>標題畫面的「成就」記錄跨局解鎖的成就；一局結束時依統一用時、版圖、武將與戰績給出 S～D 評價。</p>
    <h4>特殊兵種與陣形</h4><p>擁有發源城（如北海、平原的青州兵，下邳的陷陣營，許昌的虎豹騎，成都的元戎弩兵）或與異民族交好，即可在出陣時把一位武將的兵種換成<b>特殊兵種</b>（每支部隊限一隊、上限 6,000 人）。出陣時可選<b>陣形</b>：方圓（守）、魚鱗（攻）、鶴翼（包夾）、鋒矢（突進）、雁行（弓兵），主將謀略越高能用的越多。</p>
    <h4>異民族</h4><p>烏桓、鮮卑、羌、山越、南蠻分布在邊陲。關係差時會寇掠鄰近城池；在外交面板可<b>懷柔</b>（送金）、<b>征討</b>（接壤城需 12,000 兵以上，成功則三年不寇邊）、關係好時<b>借兵</b>，並可使用烏桓突騎、鮮卑騎、西涼鐵騎、山越兵、藤甲兵、無當飛軍等特殊兵種。</p>
    <h4>城內設施</h4><p>城池面板的<b>建設</b>可興建兵舍（兵力上限與徵兵 +20%）、糧倉（秋收 +15%）、鑄錢坊（稅收 +15%）、太學（駐城武將每月長謀略與政治）、鍛冶坊（出陣與守城攻擊 +5%）、箭樓（守城受傷 -6%）、烽燧（敵方施計 -12%、異民族寇掠減半）。大城 4 格、中城 3 格、小城與關港 2 格，每項可擴建到 2 級（效果加倍）。</p>
    <h4>武將扮演</h4><p>選擇勢力時把「身分」切到<b>武將</b>，即可扮演一名臣子：一開始只能指揮自己（軍令 1、出陣最多 3,000 兵），內政、作戰、施計與攻城都會累積功績，依序升為太守（受封一城）、都督（三城，可<b>起兵自立</b>）、重臣（五城）。外交、賞賜與官職由主公定奪；主角身故即結束，若繼承君位則轉為君主玩法。</p>
    <h4>聲音與安裝</h4><p>選單可調整音效與配樂音量（設為 0 即關閉）。手機瀏覽器選「加入主畫面」即可像 App 一樣全螢幕開啟，玩過一次之後沒有網路也能玩。</p>
    <h4>單挑</h4><p>與相鄰敵將單挑。攻剋奇、奇剋守、守剋攻，智謀高出 5 以上，能看穿對手最可能的下一招；相近時只能略知一二。猛將好攻、謀士好奇、謹慎者好守，天賦也有影響。敗者部隊大亂，甚至可能被生擒。</p>
    <p><b>氣力</b>：守 +40、以攻取勝 +35，該合落敗則不得氣（守被奇破也一樣）。氣力集滿 100 可使出<b>重擊</b>：必中、傷害約兩倍，並耗盡氣力。敵將氣滿時也會重擊。</p>
    <h4>難度</h4><p>開局可選<b>入門</b>（電腦收入 ×0.8、開局一年半內不主動攻打你、你每月軍令 +1）、<b>普通</b>、<b>困難</b>（電腦收入 ×1.2、更敢打你）、<b>修羅</b>（電腦收入 ×1.45、積極攻打你、你每月軍令 −1）。終局評分依難度加權（入門 ×0.6 到修羅 ×1.6），戰報會註明難度。每週挑戰固定為普通。</p>
    <h4>歷史劇情與史冊</h4><p>開局可選劇情模式：<b>演義</b>（天下大事盡量照《三國演義》走：電腦勢力大致照史實的方向擴張與和戰，例如曹操先取兗州、與袁紹同盟到官渡；劉備寄人籬下時不坐大；孫策平江東。史實上撐到後段的君主被電腦俘虜會放回，劇情裡會死的人物在事件前不會先病逝。你的勢力不受這些限制）、<b>假想</b>（條件成立才發生）、<b>關閉</b>。劇情依年代、誰佔哪座城、哪些人物在場而觸發；你的勢力是主角時可以抉擇，標「史實」的選項是原著走向，其他選項會改寫歷史。有些劇情是單挑或擲骰，成功率看武將的勇、謀、德。按下方「史冊」可回顧已發生的劇情。</p>
    <h4>生卒與登場</h4><p>武將有生卒年：15 歲才登場（投奔親人所在勢力），到了史實卒年前後會病逝，君主死後由子嗣或重臣繼位。戰死、被殺的人物由劇情決定。開局可選壽命「史實／延長／不老」。持有天子的勢力每月多 1 點軍令。</p>
    <h4>爵位與國號</h4><p>勢力有爵位：州牧、公（7 座城池）、王（12 座城池，或由劇情進位，每月軍令 +1）、皇帝（由劇情稱帝，軍令 +2）。曹操進位魏王、劉備稱帝、孫權稱帝等劇情會給勢力國號，名稱顯示為「魏・曹丕」。</p>
    <h4>外交與合縱聯軍</h4><p>贈禮提高關係，關係夠高可停戰、結盟。當某勢力佔有約 4 成城池，其他諸侯會組成<b>合縱聯軍</b>共同討伐。
    弱小時你也可以主動號召聯軍。</p>
    <h4>存檔</h4><p>每月結束自動存檔，資料保存在瀏覽器中。</p></div>`,
  a => { if (a === 'tut') { closeModal(); startTutorial(); } });
}

// 測試用：網址加上 ?debug 時開放內部狀態
if (location.search.includes('debug')) window.__qx = { get S() { return S; }, runRealtime, IT, SE, SP, CP, FG, RF, CX, FA, openFamily, openCustom, openReform, openCodex, openScheme, flyTo, zMin, openItems, openBuild, openCorps, fastForward, endTurn, V, cityHit, handleCaptives, gameOver, renderMap, runBattle, renderAll, R, T, AR, ST, runStory, storyScene, openChronicle, get follow() { return follow; }, get fx() { return fx; },
  get sel() { return sel; }, set sel(v) { sel = v; selArmy = null; renderAll(); }, set selArmy(v) { selArmy = v; sel = null; renderAll(); }, openMuster, pick: id => { const pm = pickMode; pickMode = null; drawMap(); sheetFor(); pm.onPick(id); } };

// 手機：點日期展開／收合本年時間軸
$('tb-date').addEventListener('click', () => { document.body.classList.toggle('tl-on'); });
