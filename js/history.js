// 史實引導：演義模式下，電腦勢力大致照史實的方向發展，讓後段劇情（官渡、赤壁、入川……）真的會發生。
// 只影響電腦勢力：玩家勢力不受限制，涉及玩家的停戰／開戰也不強制。假想與關閉模式完全不作用。不碰畫面。
import { fac, citiesOf, atPeace, changeRel, troopCapOf } from './rules.js';
import { cityId } from './data.js';

// 每條方針：f 勢力、y 年份（含頭尾）、go 史實上的進取目標、cap 據點上限（到了就不再擴張）、
// guard 保底城數（城數不超過此數時給予補給，鄰國也較少來犯）、peace 須維持和平的勢力、war 史實上開戰的勢力
export const AGENDA = [
  // 曹操：兗州起家 → 徐州、許昌 → 官渡滅袁 → 南下荊州 → 關中、漢中
  { f: 'cao', y: [190, 196], go: ['濮陽', '陳留', '許昌', '譙', '小沛', '下邳', '倉亭津', '白馬津'], guard: 3, peace: ['yuans', 'liu'] },
  { f: 'cao', y: [197, 199], go: ['宛', '汝南', '小沛', '下邳', '壽春', '許昌', '廣陵'], guard: 4, peace: ['yuans'] },
  { f: 'cao', y: [200, 207], go: ['鄴', '南皮', '平原', '北海', '晉陽', '上黨', '薊', '北平', '井陘關', '倉亭津', '白馬津'], guard: 5, war: ['yuans', 'tan'] },
  { f: 'cao', y: [208, 210], go: ['新野', '襄陽', '江陵', '宛', '上庸'], guard: 8 },
  { f: 'cao', y: [211, 219], go: ['潼關', '長安', '天水', '安定', '武威', '散關', '漢中', '陽平關', '合肥'], guard: 8 },
  // 袁紹：河北霸主，與曹操同盟至 199 年；袁譚接續
  { f: 'yuans', y: [190, 199], go: ['鄴', '南皮', '平原', '晉陽', '上黨', '井陘關', '薊', '北平', '北海'], guard: 3, peace: ['cao'] },
  { f: 'yuans', y: [200, 202], go: ['濮陽', '陳留', '白馬津', '倉亭津'], cap: 12, guard: 4 },
  { f: 'gong', y: [190, 199], go: ['薊', '北平', '平原', '南皮'], cap: 5, war: ['yuans'] },
  // 孫氏：孫堅取荊南、孫策平江東、孫權破黃祖、聯劉抗曹、白衣渡江
  { f: 'sun', y: [190, 193], go: ['長沙', '武陵', '零陵', '桂陽', '襄陽'], cap: 6, guard: 2, peace: ['yuanh'] },
  { f: 'sun', y: [194, 206], go: ['廬江', '柴桑', '豫章', '秣陵', '吳', '會稽', '京口', '句章港', '濡須口', '巴丘'], cap: 12, guard: 3 },
  { f: 'sun', y: [207, 218], go: ['江夏', '夏口', '合肥', '江陵', '長沙', '桂陽'], cap: 16, guard: 5, peace: ['liu'] },
  { f: 'sun', y: [219, 222], go: ['江陵', '江津', '夷陵關', '武陵', '零陵', '長沙'], guard: 6, war: ['liu'] },
  { f: 'yuanh', y: [190, 198], go: ['壽春', '廬江', '汝南', '宛'], cap: 7, peace: ['sun'] },
  // 劉備：寄人籬下時不坐大，赤壁後取荊南、入川、定漢中
  { f: 'liu', y: [190, 207], go: ['小沛', '下邳', '新野'], cap: 3, guard: 1, peace: ['gong'] },
  { f: 'liu', y: [196, 207], peace: ['biao'] },
  { f: 'liu', y: [208, 211], go: ['武陵', '長沙', '桂陽', '零陵', '江陵', '永安'], guard: 2, peace: ['sun'] },
  { f: 'liu', y: [212, 218], go: ['江州', '梓潼', '成都', '劍閣', '漢中', '陽平關', '上庸'], guard: 4, peace: ['sun'], war: ['yan'] },
  // 守成的地方勢力：守住本州，不吞併天下
  { f: 'dong', y: [190, 199], go: ['長安', '洛陽', '弘農', '潼關', '武關', '河東'], cap: 10 },
  { f: 'biao', y: [190, 208], go: ['襄陽', '江陵', '江夏', '新野', '武陵', '長沙'], cap: 10 },
  { f: 'yan', y: [190, 214], go: ['成都', '梓潼', '江州', '永安', '劍閣', '越巂', '建寧'], cap: 8 },
  { f: 'tao', y: [190, 196], go: ['下邳', '廣陵', '小沛'], cap: 4 },
  { f: 'ma', y: [190, 214], go: ['武威', '天水', '安定', '散關'], cap: 6 },
  { f: 'zl', y: [190, 216], go: ['漢中', '陽平關'], cap: 3 },
  { f: 'lu', y: [194, 198], go: ['濮陽', '下邳', '小沛'], cap: 5 },
  { f: 'meng', y: [223, 227], go: ['建寧', '越巂', '永昌'], cap: 4 },
];

// 史實上要撐到後段的勢力：電腦大國不會勸降併吞它
export function histKeep(s, fid) { return on(s) && ai(s, fid) && agendas(s, fid).some(a => a.guard); }

// 三國鼎立（223～262）：魏蜀吳彼此進攻須付出更大代價，維持三分局面；司馬氏滅蜀、滅吳時解除
const REALMS = ['魏', '蜀', '吳'];
const STALEMATE = [223, 262], STALE_MUL = 1.3;

const on = s => !!s.opt && s.opt.story === 'yanyi';
const ai = (s, fid) => !!fid && fid !== s.player;
const inY = (s, a) => s.year >= a.y[0] && s.year <= a.y[1];
const live = (s, fid) => !!fid && !!s.factions[fid] && fac(s, fid).alive;

function agendas(s, fid) { return AGENDA.filter(a => a.f === fid && inY(s, a)); }

// 本月某勢力的方針彙整（攻擊規劃用）
export function histPlan(s, fid) {
  if (!on(s) || !ai(s, fid)) return null;
  const list = agendas(s, fid);
  if (!list.length) return null;
  const go = new Set(), caps = [];
  for (const a of list) { for (const n of a.go || []) go.add(cityId(n)); if (a.cap) caps.push(a.cap); }
  return { go, cap: caps.length ? Math.min(...caps) : null };
}

// 保底：史實上撐得下去的勢力，若被打到只剩幾座城（電腦勢力時）
export function guarded(s, fid) {
  if (!on(s) || !ai(s, fid)) return false;
  const g = Math.max(0, ...agendas(s, fid).map(a => a.guard || 0));
  return g > 0 && citiesOf(s, fid).length <= g;
}

function stalemate(s, a, b) {
  if (!on(s) || s.year < STALEMATE[0] || s.year > STALEMATE[1] || !a || !b) return false;
  const ra = fac(s, a).realm, rb = fac(s, b).realm;
  return REALMS.includes(ra) && REALMS.includes(rb) && ra !== rb;
}

// 出征評分的調整：回傳 null 表示不出征；否則 { need 需求倍率, score 加分 }
export function histAttack(s, fid, plan, myCount, t) {
  const r = { need: 1, score: 0 };
  if (!on(s)) return r;
  if (plan) {
    if (plan.cap && myCount >= plan.cap) return null;
    if (plan.go.has(t.id)) { r.need *= 0.8; r.score += 0.6; }
    else if (plan.go.size) r.need *= 1.15;
  }
  if (t.owner && guarded(s, t.owner)) r.need *= 1.4;
  if (ai(s, fid) && stalemate(s, fid, t.owner)) r.need *= STALE_MUL;
  return r;
}

// 每月：維持史實上的和戰、扶持瀕危的史實勢力
export function histTick(s) {
  if (!on(s)) return;
  for (const a of AGENDA) {
    if (!inY(s, a) || !live(s, a.f)) continue;
    const f = fac(s, a.f);
    for (const o of a.peace || []) {
      if (!live(s, o) || !ai(s, a.f) || !ai(s, o)) continue;
      const g = fac(s, o);
      const until = s.turn + 3;
      f.truce[o] = Math.max(f.truce[o] || 0, until); g.truce[a.f] = Math.max(g.truce[a.f] || 0, until);
      if ((f.relations[o] || 0) < 20) changeRel(s, a.f, o, 5);
    }
    for (const o of a.war || []) {
      if (!live(s, o) || !ai(s, a.f) || !ai(s, o)) continue;
      const g = fac(s, o);
      if (f.alliance[o]) { delete f.alliance[o]; delete g.alliance[a.f]; }
      if (atPeace(s, a.f, o)) { f.truce[o] = 0; g.truce[a.f] = 0; }
      if ((f.relations[o] || 0) > -40) changeRel(s, a.f, o, -10);
    }
  }
  // 被電腦俘虜而暫緩繼位的君主：若仍未獲釋，在此放回
  for (const f of Object.values(s.factions)) {
    if (!f.alive) continue;
    const r = s.generals[f.ruler - 1];
    if (r && r.status === 'captive' && r.captor !== s.player && citiesOf(s, f.id).length) {
      r.status = 'active'; r.captor = null; r.army = null; r.faction = f.id; r.city = citiesOf(s, f.id)[0].id;
    }
  }
  // 保底補給：糧餉與都城補兵
  for (const f of Object.values(s.factions)) {
    if (!f.alive || !guarded(s, f.id)) continue;
    const cs = citiesOf(s, f.id);
    f.gold += 60 * cs.length; f.food += 500 * cs.length;
    const main = cs.sort((x, y) => y.troops - x.troops)[0];
    if (main) main.troops = Math.max(main.troops, Math.min(troopCapOf(main), main.troops + 400));
  }
}
