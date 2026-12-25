// 戰爭迷霧與情報：離己方據點、部隊太遠的地方，看不到敵軍部隊，城池只剩上次探得的舊情報。
// 視野來源：己方與盟友據點（烽燧每級多看一站）、己方部隊、斥候（短期）、細作（長期）。
// 只影響玩家看到的畫面與情報；電腦勢力不受迷霧限制。規則層，不碰畫面。
import { ADJ, city, fac, citiesOf, gensIn, defendersIn } from './rules.js';
import { bl } from './facility.js';

export const FOG = {
  sight: 1,          // 據點視野（站）
  armySight: 1,      // 部隊視野
  scoutSight: 1,     // 斥候抵達處再往外看幾站
  scoutMonths: 3,    // 斥候回報維持幾個月
  spyMonths: 12,     // 細作潛伏幾個月
  spyFound: 6,       // 細作每月被查獲的機率（%），烽燧每級 +6
  stale: 12,         // 舊情報超過幾個月就當作不明
};

export const fogOn = s => !!(s.opt && s.opt.fog === 'on');

function spread(out, from, depth) {
  const q = [[from, 0]];
  out.add(from);
  const seen = new Set([from]);
  while (q.length) {
    const [x, d] = q.shift();
    if (d >= depth) continue;
    for (const y of ADJ[x]) if (!seen.has(y)) { seen.add(y); out.add(y); q.push([y, d + 1]); }
  }
}

// fid 目前看得到的據點（Set<id>）
export function sightOf(s, fid) {
  const out = new Set(), f = fac(s, fid);
  for (const c of s.cities) {
    if (c.owner === fid) spread(out, c.id, FOG.sight + bl(c, 'beacon'));
    else if (c.owner && f && f.alliance && f.alliance[c.owner]) spread(out, c.id, 0);
  }
  for (const a of s.armies || []) {
    if (a.faction !== fid) continue;
    for (const n of a.edge ? [a.edge.from, a.edge.to] : [a.at]) spread(out, n, FOG.armySight);
  }
  for (const v of s.scouts || []) if (v.f === fid && v.until > s.turn) spread(out, v.c, FOG.scoutSight);
  for (const v of s.spies || []) if (v.f === fid && v.until > s.turn) spread(out, v.c, 1);
  return out;
}

const friendly = (s, fid, o) => o === fid || !!(fac(s, fid) && fac(s, fid).alliance && fac(s, fid).alliance[o]);

// 部隊（或運糧隊）是否在 fid 的視野內。埋伏中的敵軍一律看不到
export function armySeen(s, fid, a, sight = null) {
  if (friendly(s, fid, a.faction)) return true;
  if (!fogOn(s)) return true;
  if (a.ambush && !a.edge && !(a.path && a.path.length)) return false;
  const set = sight || sightOf(s, fid);
  return a.edge ? set.has(a.edge.from) || set.has(a.edge.to) : set.has(a.at);
}

export const spyAt = (s, fid, cid) => (s.spies || []).find(v => v.f === fid && v.c === cid && v.until > s.turn) || null;

function snapshot(s, c) {
  return { t: c.troops, w: c.wall, g: c.owner ? defendersIn(s, c.id, c.owner).length : 0, o: c.owner || null, at: s.turn };
}

// 把現在看得到的據點記進情報簿（s.intel[cid]）
export function observe(s, fid = s.player) {
  if (!fogOn(s) || !fid) return;
  s.intel = s.intel || {};
  const set = sightOf(s, fid);
  for (const id of set) s.intel[id] = snapshot(s, city(s, id));
}

// 玩家對某據點的了解：{ seen, troops, wall, gens, age }；完全沒有情報時 troops 等為 null
export function intelOf(s, cid, sight = null) {
  const c = city(s, cid);
  if (!fogOn(s) || (sight || sightOf(s, s.player)).has(cid)) return { seen: true, troops: c.troops, wall: c.wall, gens: c.owner ? defendersIn(s, c.id, c.owner).length : 0, age: 0 };
  const m = s.intel && s.intel[cid];
  if (!m || s.turn - m.at > FOG.stale || m.o !== (c.owner || null)) return { seen: false, troops: null, wall: null, gens: null, age: null };
  return { seen: false, troops: m.t, wall: m.w, gens: m.g, age: s.turn - m.at };
}

// 派斥候：短期照亮目標一帶
export function addScout(s, fid, cid) {
  s.scouts = (s.scouts || []).filter(v => !(v.f === fid && v.c === cid));
  s.scouts.push({ f: fid, c: cid, until: s.turn + FOG.scoutMonths });
  if (fid === s.player) observe(s, fid);
}
// 安插細作：長期照亮該城與鄰近據點
export function addSpy(s, fid, cid) {
  s.spies = (s.spies || []).filter(v => !(v.f === fid && v.c === cid));
  s.spies.push({ f: fid, c: cid, until: s.turn + FOG.spyMonths });
  if (fid === s.player) observe(s, fid);
}

// 每月：清掉過期的斥候與細作、細作可能被查獲、更新情報簿
export function fogTick(s, rnd, log) {
  if (s.scouts) s.scouts = s.scouts.filter(v => v.until > s.turn);
  if (s.spies) {
    s.spies = s.spies.filter(v => {
      if (v.until <= s.turn) { if (v.f === s.player && log) log(s, `潛伏在${city(s, v.c).name}的細作任期已滿，撤回了。`); return false; }
      const c = city(s, v.c);
      if (c.owner === v.f) return false;
      if (rnd() * 100 < FOG.spyFound + 6 * bl(c, 'beacon') && gensIn(s, c.id, c.owner || '').length) {
        if (v.f === s.player && log) log(s, `潛伏在${c.name}的細作被查獲了。`, 'warn');
        return false;
      }
      return true;
    });
  }
  observe(s);
}
