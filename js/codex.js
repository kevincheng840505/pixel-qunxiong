// 列傳圖鑑：武將、寶物、歷史劇情的收錄進度，跨局保存在 localStorage（pxqx.codex）。
// 武將分兩級：1＝聞名（這一局曾在世上活動）、2＝曾在你麾下（解鎖能力與本局戰績）。
import { GENERALS } from './data.js';
import { ITEMS } from './items.js';
import { STORY } from './story.js';

const KEY = 'pxqx.codex';
const store = () => (typeof localStorage === 'undefined' ? null : localStorage);

export function loadCodex() {
  let d = null;
  try { d = JSON.parse((store() && store().getItem(KEY)) || 'null'); } catch { d = null; }
  if (!d || typeof d !== 'object') d = {};
  for (const k of ['g', 'it', 'ev']) if (!d[k] || typeof d[k] !== 'object') d[k] = {};
  return d;
}
function saveCodex(d) { try { if (store()) store().setItem(KEY, JSON.stringify(d)); } catch { /* 空間不足就算了 */ } }

// 把這一局的見聞記進圖鑑；回傳新收錄的數量 { g, it, ev }
export function syncCodex(s, d = loadCodex()) {
  const add = { g: 0, it: 0, ev: 0 };
  if (!s || !s.player) return add;
  let dirty = false;
  for (const g of s.generals) {
    const lv = g.faction === s.player && (g.status === 'active') ? 2 : (g.status === 'active' || g.status === 'captive' || g.status === 'free') ? 1 : 0;
    if (lv > (d.g[g.name] || 0)) { if (lv === 2) add.g++; d.g[g.name] = lv; dirty = true; }
  }
  for (const it of ITEMS) {
    const e = s.items && s.items[it.id];
    if (e && e.f === s.player && !d.it[it.id]) { d.it[it.id] = 1; add.it++; dirty = true; }
  }
  for (const r of (s.story && s.story.rec) || []) if (!d.ev[r.id]) { d.ev[r.id] = 1; add.ev++; dirty = true; }
  if (dirty) saveCodex(d);
  return add;
}

export function codexStats(d = loadCodex()) {
  const g2 = GENERALS.filter(g => d.g[g.name] === 2).length, g1 = GENERALS.filter(g => d.g[g.name] >= 1).length;
  const it = ITEMS.filter(x => d.it[x.id]).length, ev = STORY.filter(x => d.ev[x.id]).length;
  const total = GENERALS.length + ITEMS.length + STORY.length;
  return { g1, g2, gN: GENERALS.length, it, itN: ITEMS.length, ev, evN: STORY.length, pct: Math.round((g2 + it + ev) / total * 100) };
}
