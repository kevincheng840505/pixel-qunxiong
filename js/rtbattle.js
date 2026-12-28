// 即時會戰（試玩版）：規則層，不碰畫面。
// 沿用 tactics.js 建好的戰場（武將、兵力、兵種、精兵、陣形、疲勞），改成兩軍同時行動：
// 部隊在平面上移動、接敵就持續廝殺；看士氣決勝負，側翼與背後受襲、騎兵衝鋒、友軍潰逃都會打擊士氣。
// 世界座標：x 為兩軍對峙方向（攻方在左、守方在右），z 為縱深；1 單位約 2 公尺。
import * as T from './tactics.js';
import { chance, clamp } from './rules.js';
import { sigOf, SIG_TAC } from './signature.js';
import { ELITES, FORMS } from './elite.js';

export const STEP = 0.1;              // 模擬一步 0.1 秒（遊戲時間）
export const LIMIT = 180;             // 三分鐘未分勝負：天色已晚，各自收兵
export const HALF_X = 66, HALF_Z = 40;  // 戰場範圍
const EXCH = 10;                       // 一次「交鋒」的秒數：棋盤一次攻擊的傷害攤在這段時間內
const BOW_RANGE = 44, BOW_CD = 3;
const CELL_X = 7, CELL_Z = 6.6;

// 兵種：移速（單位/秒）、轉向（弧度/秒）、隊形間距（橫、縱）
export const KINDS = {
  spear: { speed: 2.6, turn: 0.9, sx: 1.3, sz: 1.45 },
  cav:   { speed: 6.4, turn: 2.2, sx: 2.0, sz: 3.0 },
  bow:   { speed: 2.4, turn: 1.0, sx: 1.35, sz: 1.5 },
  siege: { speed: 1.5, turn: 0.6, sx: 1.8, sz: 2.0 },
};
const TERRAIN_SPEED = { plain: 1, forest: 0.6, hill: 0.75, mountain: 0.3, river: 0.45 };
export const RT_TACTICS = {
  fire:    { name: '火計', cost: 30, range: 52, desc: '在敵陣放火，燒十二秒' },
  confuse: { name: '混亂', cost: 25, range: 52, desc: '敵隊八秒內無法作戰' },
  rouse:   { name: '鼓舞', cost: 20, range: 0, desc: '提振自身與附近友軍士氣，收攏潰兵' },
};

// 六角格 ↔ 世界座標（棋盤的佈陣與地形直接搬過來）
export const hexXZ = (q, r) => ({ x: (q + 0.5 * (r & 1) - 7.75) * CELL_X, z: (r - 5) * CELL_Z });
export function tileXZ(b, x, z) {
  const r = clamp(Math.round(z / CELL_Z + 5), 0, T.ROWS - 1);
  const q = clamp(Math.round(x / CELL_X + 7.75 - 0.5 * (r & 1)), 0, T.COLS - 1);
  return T.tileAt(b, q, r);
}

function mulberry(seed) {
  let a = (seed * 2654435761) >>> 0 || 1;
  return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const other = s => (s === 'A' ? 'D' : 'A');
const angDiff = (a, b) => { let d = b - a; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI; return d; };

// 隊形：名目人數（與畫質無關，畫面依此排兵），寬、縱深
export function formation(type, max) {
  const n = clamp(Math.round(max / 100), 10, 64);
  const k = KINDS[type] || KINDS.spear;
  const cols = type === 'cav' ? Math.ceil(Math.sqrt(n * 1.6)) : Math.ceil(Math.sqrt(n * 2.4));
  return { n, cols, rows: Math.ceil(n / cols), sx: k.sx, sz: k.sz };
}

// ---------- 建立 ----------
// plan 與棋盤野戰相同；回傳的 rb.b 是 tactics 的戰場物件，結束後可直接交給 T.result
export function createRT(s, plan) {
  const b = T.createTactical(s, plan);
  const rb = { b, s, t: 0, over: b.over, winner: b.winner, draw: false, units: [], ev: [], log: [], fires: [], shots: [], rng: mulberry(plan.seed || 7), auto: { A: false, D: true }, aiT: 0, seq: 0 };
  for (const u of b.units) {
    const p = hexXZ(u.q, u.r), f = formation(u.type, u.max);
    const ru = {
      u, id: u.id, side: u.side, x: p.x, z: p.z, face: u.side === 'A' ? 0 : Math.PI, type: u.type, name: u.name, genId: u.genId,
      f, depth: f.rows * f.sz, width: f.cols * f.sx, troops: u.troops, max: u.max,
      morale: 0, morale0: 0, energy: u.energy, state: 'idle', order: { k: 'hold' }, run: 0, moving: false, engaged: [], contactWith: new Set(),
      conf: u.conf ? 8 : 0, sig: sigOf(u.name), sigUsed: false, sigT: 0, bowCd: 1 + (u.id % 3) * 0.7, lastHit: -99, rallied: false, dmgTaken: 0, dmgDealt: 0, kills: 0, hold: false, aiT: 0,
    };
    // 初始士氣：基礎 60，魅力與精兵加成，疲勞扣減；伏擊中的一方驚惶
    const el = u.elite ? ELITES[u.elite] : null;
    ru.morale0 = clamp(60 + (u.cha || 40) / 4 + (el ? 8 : 0) - (u.fat || 0) / 5 - (u.conf ? 15 : 0), 30, 100);
    ru.morale = ru.morale0;
    rb.units.push(ru);
  }
  resize(rb);
  if (b.over) { rb.over = true; rb.winner = b.winner; }
  else note(rb, plan.ambush ? '伏兵四起！' : `兩軍在${b.kind}列陣`);
  return rb;
}

const note = (rb, text, kind = '') => { rb.log.push({ t: rb.t, text, kind }); rb.b.log.push(text); };
export const unitById = (rb, id) => rb.units.find(x => x.id === id);
export const fighting = ru => ru.state !== 'rout' && ru.state !== 'gone' && ru.state !== 'dead';
export const live = (rb, side) => rb.units.filter(x => fighting(x) && (!side || x.side === side));
export const totals = rb => ({ A: rb.units.filter(x => x.side === 'A').reduce((a, x) => a + Math.max(0, x.troops), 0), D: rb.units.filter(x => x.side === 'D').reduce((a, x) => a + Math.max(0, x.troops), 0) });

// 隊形隨兵力折損縮短縱深（畫面也依此從後排補前排）
function resize(rb) {
  for (const ru of rb.units) {
    const alive = Math.max(1, Math.ceil(ru.f.n * Math.max(0, ru.troops) / ru.max));
    ru.depth = Math.max(1, Math.ceil(alive / ru.f.cols)) * ru.f.sz;
    ru.width = Math.min(ru.f.cols, alive) * ru.f.sx;
  }
}
// 隊形在方向 (dx,dz) 上的半徑（長方形的支撐距離）
function extent(ru, dx, dz) {
  const fx = Math.cos(ru.face), fz = Math.sin(ru.face);
  return Math.abs(dx * fx + dz * fz) * ru.depth / 2 + Math.abs(-dx * fz + dz * fx) * ru.width / 2;
}
export function gap(a, e) {
  const dx = e.x - a.x, dz = e.z - a.z, d = Math.hypot(dx, dz) || 0.001;
  return d - extent(a, dx / d, dz / d) - extent(e, -dx / d, -dz / d);
}
// 受襲方位：0 正面、1 側翼、2 背後
export function aspect(target, from) {
  const a = Math.atan2(from.z - target.z, from.x - target.x);
  const d = Math.abs(angDiff(target.face, a));
  return d < Math.PI / 3 ? 0 : d < Math.PI * 2 / 3 ? 1 : 2;
}
const ASPECT_DMG = [1, 1.3, 1.6], ASPECT_MOR = [1, 1.7, 2.4];

// ---------- 傷害 ----------
// 與棋盤 previewDamage 同一套加成（兵種相剋、特技、精兵、陣形、鍛冶、疲勞、宿敵、羈絆），換成「每秒」
const BEATS = { spear: 'cav', cav: 'bow', bow: 'spear' };
function rate(rb, a, e, ranged = false) {
  const b = rb.b, u = a.u, x = e.u, ty = T.TYPES[a.type] || T.TYPES.spear;
  let d = a.troops * 0.085 * (0.55 + u.str / 110) * ty.atk / EXCH;
  if (BEATS[a.type] === e.type) d *= 1.3; else if (BEATS[e.type] === a.type) d *= 0.8;
  if (u.trait === '突擊' && a.type === 'cav') d *= 1.15;
  if (u.trait === '神射' && a.type === 'bow') d *= 1.15;
  d *= T.tdef(b, tileXZ(b, e.x, e.z).t) / (T.TYPES[e.type] || T.TYPES.spear).def;
  if (x.trait === '鐵壁') d *= 0.9;
  if (x.trait === '善守' && e.side === 'D') d *= 0.85;
  const F = FORMS[u.form] || {}, FE = FORMS[x.form] || {};
  d *= (F.atk || 1) * (FE.take || 1);
  if (ranged && F.ranged) d *= F.ranged;
  if (u.elite) d *= ELITES[u.elite].atk || 1;
  if (x.elite) d /= ELITES[x.elite].def || 1;
  if (e.conf > 0) d *= 1.2;
  if (e.state === 'rout') d *= 1.6;
  if (e.hold && !e.moving) d *= 0.85;
  if (u.bondUp) d *= 1.1;
  if (u.office === '將軍') d *= 1.08;
  if (b.forge) d *= 1 + 0.05 * (b.forge[a.side] || 0);
  if (u.foes && x.genId && u.foes.includes(x.genId)) d *= 1.15;
  if (u.fat) d *= 1 - u.fat / 250;
  if (x.fat) d *= 1 + x.fat / 400;
  if (a.sigT > 0) d *= 2.5;
  // 士氣低落時出力下降
  d *= 0.6 + 0.4 * clamp(a.morale / 60, 0, 1);
  return d;
}

function hurt(rb, e, d, from, mor = 1) {
  if (!(e.troops > 0) || d <= 0) return 0;
  const real = Math.min(e.troops, d);
  e.troops -= real; e.dmgTaken += real; e.lastHit = rb.t;
  if (from) { from.dmgDealt += real; }
  // 士氣：損失比例 × 方位係數；騎馬主將坐鎮的部隊較能撐
  const loss = real / e.max * 95 * mor * (e.u.cha >= 85 ? 0.85 : 1);
  e.morale = Math.max(0, e.morale - loss);
  if (e.troops <= 0.5) { e.troops = 0; destroy(rb, e, from); }
  else if (e.morale <= 0 && e.state !== 'rout') rout(rb, e);
  return real;
}

function destroy(rb, e, by) {
  if (e.state === 'dead') return;
  e.state = 'dead'; e.troops = 0;
  if (by) { by.kills += 2; by.u.fs = (by.u.fs || 0) + 2; }
  rb.ev.push({ k: 'dead', id: e.id });
  note(rb, `${e.name}隊全軍覆沒！`, 'bad');
  shock(rb, e, 14);
}
function rout(rb, e) {
  if (e.state === 'rout' || e.state === 'dead' || e.state === 'gone') return;
  e.state = 'rout'; e.order = { k: 'flee' }; e.hold = false; e.sigT = 0;
  rb.ev.push({ k: 'rout', id: e.id });
  note(rb, `${e.name}隊潰逃！`, 'bad');
  for (const x of rb.units) if (x.state !== 'dead' && Math.hypot(x.x - e.x, x.z - e.z) < 30 && fighting(x) && x.side !== e.side) { x.kills += 1; x.u.fs = (x.u.fs || 0) + 1; break; }
  shock(rb, e, 10);
}
// 友軍潰散：附近同袍士氣下挫，敵軍士氣上揚
function shock(rb, e, n) {
  for (const x of rb.units) {
    if (x === e || !fighting(x)) continue;
    const d = Math.hypot(x.x - e.x, x.z - e.z);
    if (d > 22) continue;
    if (x.side === e.side) { x.morale = Math.max(0, x.morale - n * 0.7); if (x.morale <= 0) rout(rb, x); }
    else x.morale = Math.min(100, x.morale + n / 2);
  }
}

// ---------- 指令（玩家與 AI 共用） ----------
export function order(rb, id, o) {
  const ru = unitById(rb, id);
  if (!ru || !fighting(ru) || rb.over) return false;
  if (o.k === 'atk') { const e = unitById(rb, o.id); if (!e || !fighting(e) || e.side === ru.side) return false; }
  if (o.k === 'move') { o.x = clamp(o.x, -HALF_X + 2, HALF_X - 2); o.z = clamp(o.z, -HALF_Z + 2, HALF_Z - 2); }
  ru.order = o; ru.hold = o.k === 'hold';
  return true;
}

export function canSig(rb, ru) {
  if (!ru || !fighting(ru) || !ru.sig || ru.sigUsed || ru.conf > 0 || rb.over) return false;
  if (ru.sig.k === 'tac') return false;   // 謀士必殺：第一次施放火計或混亂時自動觸發
  return ru.engaged.length > 0 || (ru.type === 'bow' && !!bowTarget(rb, ru));
}
export function useSig(rb, id) {
  const ru = unitById(rb, id);
  if (!canSig(rb, ru)) return false;
  ru.sigUsed = true; ru.sigT = 4; ru.u.sig = true;
  ru.morale = Math.min(100, ru.morale + 15);
  const tgt = ru.engaged[0] ? unitById(rb, ru.engaged[0]) : bowTarget(rb, ru);
  if (tgt) { tgt.morale = Math.max(0, tgt.morale - 15); if (tgt.morale <= 0) rout(rb, tgt); }
  rb.ev.push({ k: 'sig', id: ru.id, name: ru.sig.n, line: ru.sig.line, tid: tgt ? tgt.id : null });
  note(rb, `${ru.name}發動「${ru.sig.n}」！`, 'sig');
  return true;
}

export function tacticChance(rb, ru, kind, tgt) {
  if (kind === 'rouse') return 100;
  const ti = tgt ? tgt.u.int : 50;
  let c = kind === 'fire' ? 50 + (ru.u.int - ti) : 45 + (ru.u.int - ti) * 1.2;
  if (ru.sig && ru.sig.k === 'tac' && !ru.sigUsed) c += SIG_TAC;
  if (ru.u.trait === '火計' && kind === 'fire') c += 15;
  return Math.round(clamp(c, 10, 95));
}
// 火計可以點地面（燒那一帶）；混亂要點敵隊
export function canTactic(rb, ru, kind, at) {
  const T2 = RT_TACTICS[kind];
  if (!ru || !fighting(ru) || ru.conf > 0 || rb.over || ru.energy < T2.cost) return false;
  if (kind === 'rouse') return true;
  if (!at) return true;
  return Math.hypot(at.x - ru.x, at.z - ru.z) <= T2.range + 6;
}
export function useTactic(rb, id, kind, at = null) {
  const ru = unitById(rb, id);
  if (!canTactic(rb, ru, kind, at)) return null;
  const T2 = RT_TACTICS[kind];
  let tgt = null;
  if (kind === 'confuse') { tgt = at && at.id ? unitById(rb, at.id) : null; if (!tgt || tgt.side === ru.side || !fighting(tgt)) return null; }
  if (kind === 'fire' && at) tgt = rb.units.filter(x => x.side !== ru.side && fighting(x)).sort((a, c) => Math.hypot(a.x - at.x, a.z - at.z) - Math.hypot(c.x - at.x, c.z - at.z))[0] || null;
  ru.energy -= T2.cost;
  const sigFire = ru.sig && ru.sig.k === 'tac' && !ru.sigUsed && kind !== 'rouse';
  const p = tacticChance(rb, ru, kind, tgt);
  if (sigFire) { ru.sigUsed = true; ru.u.sig = true; rb.ev.push({ k: 'sig', id: ru.id, name: ru.sig.n, line: ru.sig.line, tid: tgt ? tgt.id : null }); note(rb, `${ru.name}發動「${ru.sig.n}」！`, 'sig'); }
  const ok = rb.rng() * 100 < p;
  if (kind === 'rouse') {
    for (const x of rb.units) {
      if (x.side !== ru.side || x.state === 'dead' || x.state === 'gone') continue;
      if (Math.hypot(x.x - ru.x, x.z - ru.z) > 24) continue;
      x.morale = Math.min(100, x.morale + 20); x.conf = 0;
      if (x.state === 'rout' && x.troops > x.max * 0.15) { x.state = 'idle'; x.order = { k: 'hold' }; x.morale = Math.max(x.morale, 35); rb.ev.push({ k: 'rally', id: x.id }); }
    }
    rb.ev.push({ k: 'tac', id: ru.id, tac: 'rouse', ok: true, x: ru.x, z: ru.z });
    note(rb, `${ru.name}擂鼓鼓舞全軍！`, 'good');
    return { ok: true, p };
  }
  if (!ok) { rb.ev.push({ k: 'tac', id: ru.id, tac: kind, ok: false, x: at ? at.x : tgt.x, z: at ? at.z : tgt.z }); note(rb, `${ru.name}的${T2.name}被識破了。`); return { ok: false, p }; }
  ru.u.fi = (ru.u.fi || 0) + 1;
  if (kind === 'fire') {
    const forest = tileXZ(rb.b, at.x, at.z).t === 'forest';
    rb.fires.push({ x: at.x, z: at.z, r: forest ? 10 : 8, t: forest ? 18 : 12, dps: 40 + ru.u.int * 1.1, side: ru.side, by: ru.id });
    rb.ev.push({ k: 'tac', id: ru.id, tac: 'fire', ok: true, x: at.x, z: at.z });
    note(rb, `${ru.name}放火，烈焰沖天！`, 'sig');
  } else {
    tgt.conf = 8; tgt.morale = Math.max(0, tgt.morale - 10);
    rb.ev.push({ k: 'tac', id: ru.id, tac: 'confuse', ok: true, tid: tgt.id, x: tgt.x, z: tgt.z });
    note(rb, `${tgt.name}隊陷入混亂！`, 'good');
  }
  return { ok: true, p };
}

// 全軍撤退：判負
export function retreat(rb, side) {
  if (rb.over) return;
  note(rb, `${side === 'A' ? '攻方' : '守方'}鳴金撤退。`);
  for (const x of rb.units) if (x.side === side && fighting(x)) { x.state = 'rout'; x.order = { k: 'flee' }; }
  end(rb, other(side));
}

// ---------- 模擬一步 ----------
function bowTarget(rb, ru) {
  let best = null, bd = BOW_RANGE;
  const want = ru.order.k === 'atk' ? unitById(rb, ru.order.id) : null;
  if (want && fighting(want) && Math.hypot(want.x - ru.x, want.z - ru.z) <= BOW_RANGE) return want;
  for (const e of rb.units) {
    if (e.side === ru.side || e.state === 'dead' || e.state === 'gone') continue;
    const d = Math.hypot(e.x - ru.x, e.z - ru.z) - (e.state === 'rout' ? -8 : 0);
    if (d < bd) { bd = d; best = e; }
  }
  return best;
}
const speedOf = (rb, ru) => (KINDS[ru.type] || KINDS.spear).speed * (ru.type === 'cav' && tileXZ(rb.b, ru.x, ru.z).t === 'forest' ? 0.5 : TERRAIN_SPEED[tileXZ(rb.b, ru.x, ru.z).t] || 1) * (ru.state === 'rout' ? 1.15 : 1) * (ru.u.fat ? 1 - ru.u.fat / 300 : 1);

function steer(rb, ru, dt) {
  ru.moving = false;
  if (ru.state === 'dead' || ru.state === 'gone') return;
  if (ru.conf > 0) { ru.run = 0; return; }
  const k = KINDS[ru.type] || KINDS.spear;
  let tx = null, tz = null, stopAt = 0.5, faceTo = null;
  const o = ru.order;
  if (ru.state === 'rout') { tx = ru.side === 'A' ? -HALF_X - 40 : HALF_X + 40; tz = ru.z; }
  else if (o.k === 'move') { tx = o.x; tz = o.z; }
  else if (o.k === 'atk') {
    const e = unitById(rb, o.id);
    if (!e || e.state === 'dead' || e.state === 'gone') { ru.order = { k: 'hold' }; }
    else if (ru.type === 'bow' && Math.hypot(e.x - ru.x, e.z - ru.z) <= BOW_RANGE * 0.9) faceTo = e;
    else if (!ru.engaged.includes(e.id)) { tx = e.x; tz = e.z; }
  }
  // 交戰中：除非下令移動或潰逃，原地廝殺並轉向主要對手
  const engaged = ru.engaged.length > 0;
  if (engaged && ru.state !== 'rout' && o.k !== 'move') { tx = null; faceTo = unitById(rb, ru.engaged[0]); }
  if (tx == null && !faceTo && ru.state !== 'rout') {
    // 待命：面向最近的敵軍
    let best = null, bd = 1e9;
    for (const e of rb.units) if (e.side !== ru.side && fighting(e)) { const d = Math.hypot(e.x - ru.x, e.z - ru.z); if (d < bd) { bd = d; best = e; } }
    if (best && bd < 70) faceTo = best;
  }
  let dx = 0, dz = 0, dist = 0;
  if (tx != null) { dx = tx - ru.x; dz = tz - ru.z; dist = Math.hypot(dx, dz); }
  const want = dist > stopAt ? Math.atan2(dz, dx) : faceTo ? Math.atan2(faceTo.z - ru.z, faceTo.x - ru.x) : ru.face;
  const da = angDiff(ru.face, want), turn = k.turn * (ru.state === 'rout' ? 3 : 1) * dt;
  ru.face += clamp(da, -turn, turn);
  if (dist > stopAt) {
    // 轉向還差很多時先原地轉（騎兵邊跑邊轉）
    const align = Math.cos(da);
    const sp = speedOf(rb, ru) * (engaged ? 0.45 : 1) * (ru.type === 'cav' ? Math.max(0.35, align) : Math.max(0, align));
    const step = Math.min(dist, sp * dt);
    ru.x += Math.cos(ru.face) * step; ru.z += Math.sin(ru.face) * step;
    ru.moving = step > 0.01;
    if (ru.moving && sp >= k.speed * 0.8) ru.run += dt; else ru.run = Math.max(0, ru.run - dt * 2);
    if (o.k === 'move' && dist - step <= stopAt) ru.order = { k: 'hold' };
  } else ru.run = Math.max(0, ru.run - dt * 2);
  if (ru.state !== 'rout') { ru.x = clamp(ru.x, -HALF_X, HALF_X); ru.z = clamp(ru.z, -HALF_Z, HALF_Z); }
  else if (Math.abs(ru.x) > HALF_X + 30) { ru.state = 'gone'; rb.ev.push({ k: 'gone', id: ru.id }); }
}

// 自動接敵：步騎在待命時，敵軍靠近就迎上去；弓兵自動放箭
function autoEngage(rb, ru) {
  if (!fighting(ru) || ru.conf > 0 || ru.type === 'bow' || ru.order.k !== 'hold' || ru.engaged.length) return;
  let best = null, bd = ru.hold ? 4 : 14;
  for (const e of rb.units) if (e.side !== ru.side && fighting(e)) { const g = gap(ru, e); if (g < bd) { bd = g; best = e; } }
  if (best) ru.order = { k: 'atk', id: best.id, auto: true };
}

export function step(rb, dt = STEP) {
  if (rb.over) return;
  rb.t += dt;
  // AI
  rb.aiT -= dt;
  if (rb.aiT <= 0) { rb.aiT = 0.5; for (const side of ['A', 'D']) if (rb.auto[side]) ai(rb, side); }
  for (const ru of rb.units) {
    if (ru.conf > 0) ru.conf = Math.max(0, ru.conf - dt);
    if (ru.sigT > 0) ru.sigT = Math.max(0, ru.sigT - dt);
    if (fighting(ru)) ru.energy = Math.min(100, ru.energy + 0.5 * dt);
    autoEngage(rb, ru);
    steer(rb, ru, dt);
  }
  separate(rb);
  // 接觸判定
  for (const ru of rb.units) ru.engaged = [];
  const A = rb.units.filter(x => x.side === 'A' && x.state !== 'dead' && x.state !== 'gone');
  const D = rb.units.filter(x => x.side === 'D' && x.state !== 'dead' && x.state !== 'gone');
  for (const a of A) for (const e of D) {
    const g = gap(a, e), key = e.id;
    if (g < 0.6) {
      if (fighting(a) || fighting(e)) { if (fighting(a)) a.engaged.push(e.id); if (fighting(e)) e.engaged.push(a.id); }
      if (!a.contactWith.has(key)) { a.contactWith.add(key); e.contactWith.add(a.id); impact(rb, a, e); impact(rb, e, a); }
      // 重疊時推開（交戰的兩隊保持在接觸距離）
      if (g < -0.4) { const dx = e.x - a.x, dz = e.z - a.z, d = Math.hypot(dx, dz) || 1, push = Math.min(1.5, -g - 0.4) / 2; const ka = a.type === 'cav' && e.type !== 'cav' ? 0.3 : 0.5; a.x -= dx / d * push * ka * 2; a.z -= dz / d * push * ka * 2; e.x += dx / d * push * (1 - ka) * 2; e.z += dz / d * push * (1 - ka) * 2; }
    } else if (g > 2.5 && a.contactWith.has(key)) { a.contactWith.delete(key); e.contactWith.delete(a.id); }
  }
  // 近戰：各自的傷害平均分給所有接觸中的敵隊
  for (const a of rb.units) {
    if (!fighting(a) || a.conf > 0 || !a.engaged.length) continue;
    const share = 1 / a.engaged.length, ranged = a.type === 'bow' ? 0.6 : 1;
    for (const id of a.engaged) {
      const e = unitById(rb, id);
      if (!e || e.state === 'dead') continue;
      const asp = aspect(e, a);
      const d = rate(rb, a, e) * share * ranged * ASPECT_DMG[asp] * (0.85 + rb.rng() * 0.3) * dt;
      hurt(rb, e, d, a, ASPECT_MOR[asp]);
    }
  }
  // 追擊：潰兵被附近的敵軍砍殺
  for (const e of rb.units) {
    if (e.state !== 'rout') continue;
    for (const a of rb.units) if (a.side !== e.side && fighting(a) && a.conf <= 0 && a.type !== 'bow' && gap(a, e) < 1.5) hurt(rb, e, rate(rb, a, e) * 0.5 * dt, a, 0);
  }
  // 弓弩
  for (const a of rb.units) {
    if (!fighting(a) || a.type !== 'bow' || a.conf > 0) continue;
    a.bowCd -= dt;
    if (a.bowCd > 0 || a.engaged.length || a.moving) continue;
    const e = bowTarget(rb, a);
    if (!e) continue;
    a.bowCd = BOW_CD * (0.9 + rb.rng() * 0.2);
    const flight = 0.8 + Math.hypot(e.x - a.x, e.z - a.z) / 60;
    const dmg = rate(rb, a, e, true) * BOW_CD * 0.9 * ASPECT_DMG[aspect(e, a)] * (e.type === 'cav' ? 0.85 : 1);
    rb.shots.push({ at: rb.t + flight, from: a.id, to: e.id, dmg, mor: 0.8 });
    rb.ev.push({ k: 'volley', id: a.id, tid: e.id, flight });
  }
  for (let i = rb.shots.length - 1; i >= 0; i--) {
    const sh = rb.shots[i];
    if (sh.at > rb.t) continue;
    rb.shots.splice(i, 1);
    const e = unitById(rb, sh.to), a = unitById(rb, sh.from);
    if (e && e.state !== 'dead' && e.state !== 'gone') hurt(rb, e, sh.dmg * (a && a.sigT > 0 ? 1 : 1), a, sh.mor);
  }
  // 火
  for (let i = rb.fires.length - 1; i >= 0; i--) {
    const f = rb.fires[i];
    f.t -= dt;
    if (f.t <= 0) { rb.fires.splice(i, 1); continue; }
    for (const e of rb.units) {
      if (e.state === 'dead' || e.state === 'gone') continue;
      const d = Math.hypot(e.x - f.x, e.z - f.z);
      if (d > f.r + Math.max(e.width, e.depth) / 2) continue;
      hurt(rb, e, f.dps * dt * (e.side === f.side ? 0.5 : 1), e.side === f.side ? null : unitById(rb, f.by), 1.6);
    }
  }
  // 士氣回復與收攏潰兵
  for (const ru of rb.units) {
    if (ru.state === 'dead' || ru.state === 'gone') continue;
    const calm = rb.t - ru.lastHit > 5;
    if (fighting(ru) && calm && !ru.engaged.length) ru.morale = Math.min(ru.morale0, ru.morale + 1.2 * dt);
    if (ru.state === 'rout' && calm) {
      ru.morale += 2.5 * dt;
      if (!ru.rallied && ru.morale >= 25 && ru.troops > ru.max * 0.25 && rb.t - ru.lastHit > 7) { ru.rallied = true; ru.state = 'idle'; ru.order = { k: 'hold' }; rb.ev.push({ k: 'rally', id: ru.id }); note(rb, `${ru.name}收攏潰兵，重整旗鼓。`, 'good'); }
    }
  }
  resize(rb);
  checkEnd(rb);
}

// 接觸瞬間的衝擊：騎兵衝鋒、迎面的槍陣
function impact(rb, a, e) {
  if (!fighting(a) || a.conf > 0) return;
  if (a.type !== 'cav' || a.run < 1.2) return;
  const asp = aspect(e, a);
  const braced = e.type === 'spear' && asp === 0 && fighting(e) && e.conf <= 0;
  const r = rate(rb, a, e);
  if (braced) {
    hurt(rb, e, r * 1.5, a, 0.6);
    hurt(rb, a, rate(rb, e, a) * 3.5, e, 1.2);
    rb.ev.push({ k: 'charge', id: a.id, tid: e.id, braced: true });
    note(rb, `${a.name}隊衝鋒，撞上${e.name}隊的槍陣！`);
  } else {
    hurt(rb, e, r * 3 * ASPECT_DMG[asp], a, 1);
    e.morale = Math.max(0, e.morale - 8 * ASPECT_MOR[asp]);
    if (e.morale <= 0 && e.state !== 'rout' && e.state !== 'dead') rout(rb, e);
    rb.ev.push({ k: 'charge', id: a.id, tid: e.id, braced: false, asp });
    note(rb, `${a.name}隊${asp === 2 ? '自背後' : asp === 1 ? '從側翼' : ''}衝入${e.name}隊！`, 'good');
  }
  a.run = 0;
}

// 同陣營部隊不重疊
function separate(rb) {
  const L = rb.units.filter(x => x.state !== 'dead' && x.state !== 'gone');
  for (let i = 0; i < L.length; i++) for (let j = i + 1; j < L.length; j++) {
    const a = L[i], e = L[j];
    if (a.side !== e.side) continue;
    const g = gap(a, e);
    if (g >= 0.3) continue;
    const dx = e.x - a.x, dz = e.z - a.z, d = Math.hypot(dx, dz) || 1, p = Math.min(1, 0.3 - g) * 0.25;
    a.x -= dx / d * p; a.z -= dz / d * p; e.x += dx / d * p; e.z += dz / d * p;
  }
}

function checkEnd(rb) {
  if (rb.over) return;
  const a = live(rb, 'A').length, d = live(rb, 'D').length;
  if (!a && !d) return end(rb, 'D', true);
  if (!a) return end(rb, 'D');
  if (!d) return end(rb, 'A');
  if (rb.t >= LIMIT) { rb.draw = true; note(rb, '天色已晚，兩軍各自收兵。'); end(rb, 'D'); }
}
function end(rb, w, draw = false) {
  if (rb.over) return;
  rb.over = true; rb.winner = w; if (draw) rb.draw = true;
  rb.ev.push({ k: 'over', winner: w, draw: rb.draw });
  if (!rb.draw) note(rb, w === 'A' ? '攻方大獲全勝！' : '守方擊退了敵軍！');
}

// 寫回棋盤戰場物件：兵力、陣亡、被俘；之後交給 T.result 結算
export function settle(rb) {
  const b = rb.b, s = rb.s;
  for (const ru of rb.units) {
    const u = ru.u;
    u.troops = Math.max(0, Math.round(ru.troops));
    if (ru.state === 'dead' || u.troops <= 0) { u.dead = true; u.troops = 0; }
    if (u.genId && (ru.state === 'dead' || (ru.state === 'rout' && ru.side !== rb.winner && !rb.draw))) {
      if (chance(s, ru.state === 'dead' ? 35 : 15)) { (ru.side === 'A' ? b.capturedA : b.capturedD).push(u.genId); note(rb, `${ru.name}被俘了！`, 'bad'); }
    }
  }
  b.over = true; b.winner = rb.winner; b.draw = rb.draw;
  return T.result(s, b);
}

// ---------- AI ----------
// 每半秒重新判斷：弓兵保持距離放箭、騎兵繞側翼與背後、步兵結陣推進
function ai(rb, side) {
  const mine = live(rb, side), foes = live(rb, other(side));
  if (!foes.length) return;
  const dir = side === 'A' ? 1 : -1;
  const front = foes.reduce((m, e) => (side === 'A' ? Math.min(m, e.x) : Math.max(m, e.x)), side === 'A' ? 1e9 : -1e9);
  for (const ru of mine) {
    if (ru.conf > 0) continue;
    // 必殺：接敵後立刻發動；謀士放火
    if (canSig(rb, ru) && rb.rng() < 0.5) useSig(rb, ru.id);
    if (ru.energy >= RT_TACTICS.rouse.cost && ru.u.int >= 60) {
      const low = mine.filter(x => Math.hypot(x.x - ru.x, x.z - ru.z) < 24 && x.morale < 30).length;
      if (low >= 1 && rb.rng() < 0.12) { useTactic(rb, ru.id, 'rouse'); continue; }
    }
    if (ru.energy >= RT_TACTICS.fire.cost && ru.u.int >= 70 && rb.rng() < 0.15) {
      const t = foes.filter(e => Math.hypot(e.x - ru.x, e.z - ru.z) < RT_TACTICS.fire.range).sort((a, c) => c.troops - a.troops)[0];
      if (t && tacticChance(rb, ru, 'fire', t) >= 45) { useTactic(rb, ru.id, 'fire', { x: t.x, z: t.z }); continue; }
    }
    if (ru.engaged.length && ru.order.k !== 'move') continue;
    const near = (list) => list.slice().sort((a, c) => Math.hypot(a.x - ru.x, a.z - ru.z) - Math.hypot(c.x - ru.x, c.z - ru.z))[0];
    if (ru.type === 'bow') {
      const close = foes.find(e => e.type !== 'bow' && gap(ru, e) < 9);
      if (close) { order(rb, ru.id, { k: 'move', x: ru.x - Math.cos(Math.atan2(close.z - ru.z, close.x - ru.x)) * 14, z: ru.z - Math.sin(Math.atan2(close.z - ru.z, close.x - ru.x)) * 10 }); continue; }
      const t = near(foes);
      if (Math.hypot(t.x - ru.x, t.z - ru.z) > BOW_RANGE * 0.85) order(rb, ru.id, { k: 'atk', id: t.id });
      else if (ru.order.k !== 'atk' || ru.order.id !== t.id) order(rb, ru.id, { k: 'atk', id: t.id });
      continue;
    }
    if (ru.type === 'cav') {
      // 找正在和我軍纏鬥的敵隊，繞到牠背後
      const busy = foes.filter(e => e.engaged.length && e.type !== 'spear');
      const tgt = near(busy.length ? busy : foes.filter(e => e.type === 'bow').length ? foes.filter(e => e.type === 'bow') : foes);
      if (!tgt) continue;
      const bx = tgt.x - Math.cos(tgt.face) * (tgt.depth / 2 + 10), bz = tgt.z - Math.sin(tgt.face) * (tgt.depth / 2 + 10);
      const dBack = Math.hypot(bx - ru.x, bz - ru.z), dT = Math.hypot(tgt.x - ru.x, tgt.z - ru.z);
      const behind = aspect(tgt, ru) >= 1;
      if (!behind && dT < 40 && dBack > 6 && tgt.type === 'spear') order(rb, ru.id, { k: 'move', x: bx, z: clamp(bz, -HALF_Z + 4, HALF_Z - 4) });
      else if (!behind && dT < 30 && dBack > 6 && ru.order.k === 'move') { /* 繼續繞 */ }
      else order(rb, ru.id, { k: 'atk', id: tgt.id });
      continue;
    }
    // 步兵：還遠時整隊前進到敵前，近了就挑最近（優先騎兵）的敵隊
    const cav = foes.filter(e => e.type === 'cav' && gap(ru, e) < 25);
    const t = near(cav.length && ru.type === 'spear' ? cav : foes);
    if ((front - ru.x) * dir > 45 && !rb.auto.rush) order(rb, ru.id, { k: 'move', x: ru.x + dir * 12, z: ru.z * 0.9 + t.z * 0.1 });
    else if (ru.order.k !== 'atk' || ru.order.id !== t.id) order(rb, ru.id, { k: 'atk', id: t.id });
  }
}

// 無畫面跑完整場（雙方都交給 AI），測試與自動交戰用
export function autoRun(rb, maxT = LIMIT + 1) {
  rb.auto.A = rb.auto.D = true;
  while (!rb.over && rb.t < maxT) step(rb);
  return rb;
}
