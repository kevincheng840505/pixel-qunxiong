// 存檔：瘦身、版本遷移、驗證、匯出匯入。遷移與驗證不碰畫面，可在 Node 測試。
import { CITIES, GENERALS, FACTIONS, EXTRA_FACTIONS } from './data.js';
import * as R from './rules.js';
import { STORY } from './story.js';
import { sanitizeChal } from './challenge.js';
import { ITEMS, initItems } from './items.js';
import { AIMS } from './corps.js';
import { REFORMS } from './reform.js';

export const SAVE_VERSION = R.SAVE_VERSION;
export const SLOTS = ['auto', 1, 2, 3];
const LOG_KEEP = 60;       // 存檔只保留最近幾則軍報
const keyOf = slot => `pxqx.${slot}`;
const clone = o => JSON.parse(JSON.stringify(o));

// ---------- 靜態欄位：由 data.js 重建，不寫進存檔 ----------
const CITY_STATIC = ['name', 'kind', 'size', 'x', 'y', 'terrain'];
const GEN_STATIC = ['name', 'trait', 'pers', 'look', 'born', 'died', 'violent', 'kin'];
const pickKeys = (o, keys) => Object.fromEntries(keys.map(k => [k, o[k]]));
const omit = (o, keys) => Object.fromEntries(Object.entries(o).filter(([k]) => !keys.includes(k)));

// 存檔前瘦身：裁剪軍報與過期紀錄、移除可重建的欄位；不改動傳入的狀態
export function slim(state) {
  const s = clone(state);
  s.log = s.log.slice(0, LOG_KEEP);
  s.cities = s.cities.map(c => omit(c, CITY_STATIC));
  s.generals = s.generals.map(g => (g.id > GENERALS.length ? g : omit(g, GEN_STATIC)));   // 子嗣與自創武將沒有原始資料，整筆保留
  for (const f of Object.values(s.factions)) {
    for (const k in f.relations) if (!f.relations[k]) delete f.relations[k];   // 0 為預設值
    for (const k in f.truce) if (f.truce[k] <= s.turn) delete f.truce[k];      // 已到期
  }
  // 時間軸只顯示今年
  if (s.hist) for (const t of Object.keys(s.hist)) if (+t < s.turn - s.month) delete s.hist[t];
  delete s.day;            // 行軍中的暫存
  return s;
}

// ---------- 版本遷移 ----------
// 每個函式把該版本升到下一版；新增版本時在這裡加一項，並把 rules.js 的 SAVE_VERSION 加一。
export const MIGRATIONS = {
  // v1（24 城、按季回合、沒有部隊）：地圖與回合制不同，把進度搬到新局上
  1: fromV1,
  // v2、v3 沒有公開過
  2: s => { s.version = 4; },
  3: s => { s.version = 4; },
  // v4 → v5：歷史劇情、武將生卒、新勢力、天子
  4: s => {
    s.opt = s.opt || { story: 'yanyi', life: 'hist' };
    if (s.emperor === undefined) s.emperor = s.factions.dong && s.factions.dong.alive ? 'dong' : null;
    s.story = s.story || { done: {}, flags: {}, rec: [] };
    markPastStory(s);
    s.version = 5;
  },
  // v5 → v6：爵位與國號、第四～六章（新武將與南中城池由 normalize 補上）
  5: s => {
    for (const f of Object.values(s.factions)) { f.realm = f.realm || ''; f.rank = f.rank || 0; }
    markPastStory(s);
    s.version = 6;
  },
  // v6 → v7：缺糧月數、合縱盟約
  6: s => {
    for (const f of Object.values(s.factions)) { f.hunger = f.hunger || 0; f.pact = f.pact || {}; }
    s.version = 7;
  },
  // v7 → v8：每週挑戰（舊存檔一律沒有進行中的挑戰）
  7: s => {
    s.chal = null;
    s.version = 8;
  },
  // v8 → v9：寶物、治安與盜賊、運糧隊、軍團（寶物依存檔當下的年代配發，由 normalize 補上）
  8: s => {
    s.bandits = []; s.convoys = []; s.corps = [];
    s.version = 9;
  },
  // v9 → v10：戰爭迷霧（舊存檔預設關閉，可到選單開啟）、制度改革（名望從 0 開始）、戰火餘燼
  9: s => {
    s.opt = { ...s.opt, fog: 'off' };
    for (const f of Object.values(s.factions)) { f.fame = 0; f.reforms = {}; }
    s.scouts = []; s.spies = []; s.intel = {};
    s.version = 10;
  },
  // v10 → v11：婚姻子嗣、自創武將、假想劇本的生卒年（都是可有可無的新欄位）
  10: s => { s.fam = { kids: [] }; s.version = 11; },
};

// 當時還沒有這些劇情的存檔：年代已過的視為開局前發生，避免一次湧出
function markPastStory(s) {
  s.story.pre = s.story.pre || {};
  for (const ev of STORY) if (ev.y && ev.y[1] < s.year && !s.story.done[ev.id]) { s.story.done[ev.id] = true; s.story.pre[ev.id] = true; }
}

function fromV1(old) {
  const s = R.newGame(old.player, old.rng);
  const id2 = id => { const c = old.cities[id - 1]; return c ? CITIES.findIndex(x => x.name === c.name) + 1 : 0; };
  s.year = old.year; s.season = old.season; s.month = old.season * 3; s.turn = old.turn * 3;
  s.over = old.over || null;
  s.log = old.log || [];
  s.coalition = old.coalition ? { ...old.coalition, untilTurn: old.coalition.untilTurn * 3 } : null;
  for (const c of s.cities) {
    const o = old.cities.find(x => x.name === c.name);
    c.owner = o ? o.owner : null;
    if (o) for (const k of ['troops', 'farm', 'market', 'wall', 'order']) c[k] = o[k];
  }
  for (const f of Object.values(s.factions)) {
    const o = old.factions[f.id];
    if (!o) { f.alive = false; f.relations = {}; f.truce = {}; continue; }
    for (const k of ['name', 'gold', 'food', 'alive', 'ruler']) f[k] = o[k];
    f.relations = { ...o.relations };
    f.alliance = { ...o.alliance };
    f.truce = Object.fromEntries(Object.entries(o.truce || {}).map(([k, t]) => [k, t * 3]));
  }
  for (const g of s.generals) {
    const o = old.generals[g.id - 1];
    if (o) {
      for (const k of ['faction', 'status', 'loyalty', 'acted', 'exp', 'captor', 'str', 'int', 'pol', 'cha']) if (o[k] !== undefined) g[k] = o[k];
      g.city = id2(o.city) || g.city;
    }
    g.army = null;
    if (g.status !== 'active') continue;
    // 舊版沒有的武將，或所在據點已非己方：移到勢力的第一座城
    const own = g.faction && s.factions[g.faction] && s.factions[g.faction].alive ? R.citiesOf(s, g.faction) : [];
    if (!own.length) { g.status = 'hidden'; g.faction = null; }
    else if (!own.some(c => c.id === g.city)) g.city = own[0].id;
  }
  s.emperor = s.factions.dong.alive ? 'dong' : null;
  markPastStory(s);
  s.version = SAVE_VERSION;
  return s;
}

const fail = msg => { throw new Error(msg); };

// 把任何版本的存檔升到目前版本；無法處理時丟出帶說明的 Error
export function migrate(raw) {
  if (!raw || typeof raw !== 'object') fail('存檔內容不完整');
  let s = clone(raw);
  if (!Array.isArray(s.cities) || !Array.isArray(s.generals) || !s.factions || !s.player) fail('存檔內容不完整');
  // 早於版本欄位的存檔以是否有部隊判斷
  s.version = Number.isInteger(s.version) && s.version > 0 ? s.version : Array.isArray(s.armies) ? 4 : 1;
  if (s.version > SAVE_VERSION) fail('這份存檔來自較新的遊戲版本，請重新整理網頁後再試');
  while (s.version < SAVE_VERSION) {
    const v = s.version;
    s = MIGRATIONS[v](s) || s;
    if (s.version <= v) fail(`存檔遷移失敗（版本 ${v}）`);
  }
  normalize(s);
  validate(s);
  s.orders = Number.isFinite(s.orders) ? s.orders : R.calcOrders(s, s.player);
  return s;
}

// 子嗣與自創武將：存檔裡是整筆資料，逐欄檢查
function cleanExtras(list) {
  if (list.length > 300) fail('存檔與遊戲資料不符');
  const num = (v, a, b, d) => (Number.isFinite(v) ? R.clamp(Math.round(v), a, b) : d);
  return list.map((g, i) => {
    if (!g || g.id !== GENERALS.length + i + 1 || typeof g.name !== 'string' || !g.name || g.name.length > 8) fail('存檔與遊戲資料不符');
    return { lock: 0, home: null, exp: 0, acted: false, violent: false, kin: null, look: '', pers: '忠義', trait: '鐵壁', ...g,
      name: g.name.replace(/[<>&"']/g, ''), str: num(g.str, 1, 130, 50), int: num(g.int, 1, 130, 50), pol: num(g.pol, 1, 130, 50), cha: num(g.cha, 1, 130, 50),   // 寶物加成已算在能力裡，所以上限放寬
      born: num(g.born, 100, 400, 190), died: num(g.died, 100, 500, 260), x: g.x === 'custom' ? 'custom' : 'kid' };
  });
}

// 補回瘦身時移除、或之後版本新增的資料
function normalize(s) {
  const extras = cleanExtras(s.generals.slice(GENERALS.length));
  s.generals = s.generals.slice(0, GENERALS.length);
  if (s.cities.length > CITIES.length) fail('存檔與遊戲資料不符');
  // id 必須對得上；名稱若有存也要相同
  for (const [list, base] of [[s.cities, CITIES], [s.generals, GENERALS]]) list.forEach((o, i) => { if (!o || o.id !== i + 1 || (o.name !== undefined && o.name !== base[i].name)) fail('存檔與遊戲資料不符'); });
  // 靜態欄位一律以目前資料為準；武將的 lock（隱居年份）劇情會改，有存就用存檔的
  s.cities = CITIES.map((b, i) => (s.cities[i] ? { ...s.cities[i], ...pickKeys(b, CITY_STATIC) } : { ...b, owner: null }));
  // 先補勢力，再補武將（武將要看勢力是否存在）
  const defs = [...FACTIONS, ...EXTRA_FACTIONS], ids = defs.map(f => f.id);
  for (const d of defs) {
    const f = s.factions[d.id] = {
      name: d.name, gold: d.gold, food: d.food, alive: false, aiType: d.aiType, ruler: null, realm: '', rank: 0, hunger: 0,
      ...s.factions[d.id], id: d.id,
    };
    for (const k of ['relations', 'truce', 'alliance', 'pact']) f[k] = { ...f[k] };
    for (const o of ids) if (o !== d.id && f.relations[o] === undefined) f.relations[o] = 0;
  }
  s.generals = GENERALS.map((b, i) => {
    const g = s.generals[i];
    if (g) return { lock: b.lock, home: b.faction, ...g, ...pickKeys(b, GEN_STATIC) };
    const status = b.born + R.ADULT > s.year ? 'unborn' : b.died < s.year ? 'dead' : 'hidden';
    return { ...b, status, home: b.faction, faction: null, loyalty: 0, acted: false, exp: 0 };
  });
  s.generals.push(...extras);
  // 假想劇本改過的生卒年（靜態欄位會被原始資料蓋回去，這裡再套一次）
  if (s.life && typeof s.life === 'object') for (const [id, v] of Object.entries(s.life)) { const g = s.generals[id - 1]; if (g && Array.isArray(v)) { if (Number.isFinite(v[0])) g.born = v[0]; if (Number.isFinite(v[1])) g.died = v[1]; } } else delete s.life;
  s.fam = s.fam && typeof s.fam === 'object' && Array.isArray(s.fam.kids) ? { kids: s.fam.kids.filter(k => k && typeof k.name === 'string' && Number.isFinite(k.born)).slice(0, 200) } : { kids: [] };
  s.armies = s.armies || [];
  s.armySeq = Math.max(s.armySeq || 0, ...s.armies.map(a => a.id));
  for (const a of s.armies) {
    a.mode = a.mode || 'normal'; a.fat = a.fat || 0; a.path = a.path || [];
    if (a.today === undefined) a.today = null;
    const e = a.edge && R.edgeOf(a.edge.from, a.edge.to);
    if (e) a.edge.prog = R.clamp(a.edge.prog || 0, 0, e.len);
  }
  s.log = Array.isArray(s.log) ? s.log : [];
  s.bonds = s.bonds && typeof s.bonds === 'object' ? s.bonds : {};
  s.opt = { story: 'yanyi', life: 'hist', ...s.opt };
  if (!['easy', 'normal', 'hard', 'extreme'].includes(s.opt.diff)) s.opt.diff = 'normal';
  s.story = { ...s.story };
  s.story.done = s.story.done || {}; s.story.flags = s.story.flags || {}; s.story.rec = s.story.rec || [];
  s.month = Number.isInteger(s.month) ? s.month : (s.season || 0) * 3;
  s.season = Math.floor(s.month / 3);
  s.chal = sanitizeChal(s.chal);
  // 寶物：缺的補上、多的丟掉；持有者或勢力不存在就流落民間
  const cityOk = id => Number.isInteger(id) && id >= 1 && id <= CITIES.length;
  const genOk = id => Number.isInteger(id) && id >= 1 && id <= s.generals.length;   // 含子嗣與自創武將
  if (!s.items || typeof s.items !== 'object') { delete s.items; initItems(s); }
  else {
    const old = s.items; s.items = {};
    for (const it of ITEMS) {
      const x = old[it.id] && typeof old[it.id] === 'object' ? old[it.id] : {};
      const g = genOk(x.g) ? x.g : null, f = typeof x.f === 'string' && s.factions[x.f] ? x.f : null;
      const b = g && x.b && typeof x.b === 'object' ? Object.fromEntries(['str', 'int', 'pol', 'cha'].filter(k => Number.isFinite(x.b[k])).map(k => [k, x.b[k]])) : null;
      s.items[it.id] = { g, f, at: !g && !f ? (cityOk(x.at) ? x.at : CITIES.findIndex(c => c.name === it.at) + 1 || 1) : null, b, ...(x.sf ? { sf: String(x.sf) } : {}), ...(x.ev ? { ev: 1 } : {}) };
    }
  }
  // 治安、盜賊、運糧隊、軍團
  for (const c of s.cities) if (c.sec != null && !Number.isFinite(c.sec)) delete c.sec;
  s.bandits = (Array.isArray(s.bandits) ? s.bandits : []).filter(b => b && cityOk(b.city) && Number.isFinite(b.troops) && b.troops > 0)
    .map(b => ({ id: +b.id || 0, city: b.city, troops: Math.round(b.troops), name: typeof b.name === 'string' ? b.name.slice(0, 8) : '盜賊', age: +b.age || 0, loot: +b.loot || 0 }));
  s.banditSeq = Math.max(+s.banditSeq || 0, ...s.bandits.map(b => b.id));
  s.convoys = (Array.isArray(s.convoys) ? s.convoys : []).filter(v => v && Number.isInteger(v.id) && typeof v.faction === 'string' && s.factions[v.faction] && Number.isFinite(v.food)
    && s.armies.some(a => a.id === v.to) && Array.isArray(v.path) && v.path.every(cityOk) && cityOk(v.origin) && (v.edge ? !!R.edgeOf(v.edge.from, v.edge.to) && Number.isFinite(v.edge.prog) : cityOk(v.at)));
  for (const v of s.convoys) { v.convoy = true; v.dest = cityOk(v.dest) ? v.dest : v.origin; }
  s.armySeq = Math.max(s.armySeq, ...s.convoys.map(v => v.id));
  s.corps = (Array.isArray(s.corps) ? s.corps : []).filter(k => k && Number.isInteger(k.id) && genOk(k.leader) && Array.isArray(k.cities) && AIMS[k.aim])
    .map(k => ({ id: k.id, name: typeof k.name === 'string' ? k.name.slice(0, 8) : '軍團', leader: k.leader, cities: k.cities.filter(cityOk), aim: k.aim, rep: null }));
  s.corpsSeq = Math.max(+s.corpsSeq || 0, ...s.corps.map(k => k.id));
  for (const a of s.armies) if (a.corps != null && !s.corps.some(k => k.id === a.corps)) a.corps = null;
  // 戰爭迷霧、制度改革、戰火餘燼、本局戰績
  s.opt.fog = s.opt.fog === 'off' ? 'off' : 'on';
  const facIn = id => typeof id === 'string' && Object.hasOwn(s.factions, id);
  const watch = list => (Array.isArray(list) ? list : []).filter(v => v && facIn(v.f) && cityOk(v.c) && Number.isFinite(v.until)).map(v => ({ f: v.f, c: v.c, until: v.until }));
  s.scouts = watch(s.scouts); s.spies = watch(s.spies);
  const intel = {};
  if (s.intel && typeof s.intel === 'object') for (const [k, m] of Object.entries(s.intel)) {
    if (cityOk(+k) && m && ['t', 'w', 'g', 'at'].every(x => Number.isFinite(m[x]))) intel[+k] = { t: m.t, w: m.w, g: m.g, o: facIn(m.o) ? m.o : null, at: m.at };
  }
  s.intel = intel;
  for (const f of Object.values(s.factions)) {
    f.fame = Number.isFinite(f.fame) ? Math.max(0, f.fame) : 0;
    f.reforms = f.reforms && typeof f.reforms === 'object' ? Object.fromEntries(Object.entries(f.reforms).filter(([k, v]) => REFORMS[k] && Number.isFinite(v))) : {};
  }
  for (const c of s.cities) { if (Number.isFinite(c.burn) && c.burn > 0) c.burn = Math.min(12, Math.round(c.burn)); else delete c.burn; }
  for (const g of s.generals) { if (g.rec && Number.isFinite(g.rec.b) && Number.isFinite(g.rec.w)) g.rec = { b: g.rec.b, w: g.rec.w }; else delete g.rec; }
}

// 檢查載入的資料不會讓遊戲當掉，並濾掉能被當成 HTML 的字元（匯入的檔案可能來自別人）
const HTML_CHARS = /[<>"`]/;
function validate(s) {
  const bad = () => fail('存檔內容有誤');
  const num = (o, ...keys) => { for (const k of keys) if (!Number.isFinite(o[k])) bad(); };
  const cityOk = id => Number.isInteger(id) && id >= 1 && id <= CITIES.length;
  const genOk = id => Number.isInteger(id) && id >= 1 && id <= s.generals.length;   // 含子嗣與自創武將
  const facOk = id => id == null || (typeof id === 'string' && Object.hasOwn(s.factions, id));
  (function walk(o) {
    if (o && typeof o === 'object') for (const [k, v] of Object.entries(o)) {
      if (HTML_CHARS.test(k)) bad();
      if (typeof v === 'string') o[k] = v.replace(/[<>"`]/g, ''); else walk(v);
    }
  })(s);
  num(s, 'rng', 'year', 'month', 'turn');
  if (s.month < 0 || s.month > 11) bad();
  if (Object.keys(s.factions).length !== FACTIONS.length + EXTRA_FACTIONS.length) bad();
  if (!facOk(s.player) || !facOk(s.emperor) || (s.coalition && !(s.coalition.target && facOk(s.coalition.target)))) bad();
  for (const f of Object.values(s.factions)) {
    num(f, 'gold', 'food');
    if (f.alive && !genOk(f.ruler)) bad();
    for (const m of [f.relations, f.truce, f.alliance, f.pact]) for (const k of Object.keys(m)) if (!facOk(k)) bad();
  }
  if (!s.player || s.over || !s.cities.some(c => c.owner === s.player)) bad();   // 已分勝負的局不能續玩
  for (const c of s.cities) { num(c, 'troops', 'farm', 'market', 'wall', 'order'); if (!facOk(c.owner)) bad(); }
  for (const g of s.generals) {
    num(g, 'str', 'int', 'pol', 'cha', 'loyalty');
    if (!facOk(g.faction) || !facOk(g.captor)) bad();
    if (g.status === 'active' && (!g.faction || (g.army ? !s.armies.some(a => a.id === g.army) : !cityOk(g.city)))) bad();
  }
  for (const a of s.armies) {
    num(a, 'id', 'food');
    if (!a.faction || !facOk(a.faction) || !Array.isArray(a.units) || !a.units.length || !Array.isArray(a.path)) bad();
    if (a.units.some(u => !genOk(u.genId) || !Number.isFinite(u.troops))) bad();
    if (a.edge ? !R.edgeOf(a.edge.from, a.edge.to) : !cityOk(a.at)) bad();
    if (!cityOk(a.dest) || !cityOk(a.last) || a.path.some(id => !cityOk(id))) bad();
  }
  if (s.log.some(l => !l || typeof l.text !== 'string') || !Array.isArray(s.story.rec)) bad();
}

// ---------- 讀寫瀏覽器儲存空間 ----------
export const metaOf = s => ({ date: R.seasonName(s), fac: R.fac(s, s.player).name, at: Date.now() });
export const pack = s => ({ meta: metaOf(s), state: slim(s) });

const isQuota = e => !!e && (e.name === 'QuotaExceededError' || e.name === 'NS_ERROR_DOM_QUOTA_REACHED' || e.code === 22 || e.code === 1014);
// 寫入 localStorage；回傳 { ok, quota, msg }，不丟例外
export function store(key, value) {
  try { localStorage.setItem(key, value); return { ok: true }; } catch (e) { return { ok: false, quota: isQuota(e), msg: e.message }; }
}
export const writeSlot = (slot, s) => store(keyOf(slot), JSON.stringify(pack(s)));
export function readSlot(slot) {
  try { return JSON.parse(localStorage.getItem(keyOf(slot))); } catch { return null; }
}
export const slotMeta = slot => { const d = readSlot(slot); return (d && d.meta) || null; };
export const slotBytes = slot => (localStorage.getItem(keyOf(slot)) || '').length * 2;   // UTF-16
export const removeSlot = slot => localStorage.removeItem(keyOf(slot));

// ---------- 匯出／匯入 ----------
const APP = 'sanguozhuan';
export const exportText = data => JSON.stringify({ app: APP, ...data });
export const exportName = meta => `三國傳-${meta.fac}-${meta.date}.json`.replace(/[\s\\/:*?"<>|]+/g, '');
export function importText(text) {
  let d;
  try { d = JSON.parse(text); } catch { fail('這不是 JSON 備份檔'); }
  if (!d || d.app !== APP || !d.state) fail('這不是三國傳的備份檔');
  return migrate(d.state);
}
