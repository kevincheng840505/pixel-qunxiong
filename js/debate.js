// 舌戰：以謀略與德望交鋒的論辯。引經剋譬喻、譬喻剋詰問、詰問剋引經。
// 謀略高出 5 以上可看穿對方下一步論法；五合內駁倒對方或論點較多者勝。
import { rand, clamp } from './rules.js';

export const ARGS = { cite: '引經', press: '詰問', parable: '譬喻' };
const BEATS = { cite: 'parable', parable: 'press', press: 'cite' };
export const ROUNDS = 5;
const LINES = {
  cite: ['援引《春秋》大義', '徵引聖賢之言', '舉《尚書》為證'],
  press: ['步步進逼，厲聲詰問', '抓住破綻，連聲質問', '反問其言前後矛盾'],
  parable: ['以古喻今，娓娓道來', '借物設喻，眾人動容', '講述一段往事作比'],
};

export function createDebate(s, a, d) {
  const deb = { a: a.id, d: d.id, ia: a.int, id: d.int, pa: a.pol, pd: d.pol, ca: a.cha, cd: d.cha, hpA: 100, hpD: 100, round: 0, over: false, winner: null, last: null, plan: null };
  deb.plan = pickFor(s, deb, 'd');
  return deb;
}

// 各人偏好：學識（治）好引經、謀略好詰問、德望好譬喻
function pickFor(s, deb, side) {
  const [i, p, c] = side === 'a' ? [deb.ia, deb.pa, deb.ca] : [deb.id, deb.pd, deb.cd];
  const w = { cite: 20 + p, press: 20 + i, parable: 20 + c };
  let r = rand(s) * (w.cite + w.press + w.parable);
  for (const k of ['cite', 'press', 'parable']) { r -= w[k]; if (r <= 0) return k; }
  return 'press';
}

// 玩家（a 方）能否看穿對方下一手
export function debateHint(deb) {
  if (deb.over) return '';
  if (deb.ia >= deb.id + 5) return `看穿了：對方準備${ARGS[deb.plan]}`;
  if (deb.ia >= deb.id - 5) return `對方似乎${deb.plan === 'press' ? '咄咄逼人' : deb.plan === 'cite' ? '翻檢典籍' : '神色從容'}……`;
  return '';
}

const say = (s, k) => LINES[k][Math.floor(rand(s) * LINES[k].length)];
const hit = (iw, il, cw) => Math.round(16 + Math.max(0, iw - il) * 0.45 + cw * 0.06);

export function debateRound(s, deb, move) {
  if (deb.over || !ARGS[move]) return deb;
  const foe = deb.plan || pickFor(s, deb, 'd');
  let txt;
  if (BEATS[move] === foe) {
    const d = hit(deb.ia, deb.id, deb.ca);
    deb.hpD = clamp(deb.hpD - d, 0, 100);
    txt = `我方${say(s, move)}（${ARGS[move]}），破了對方的${ARGS[foe]}，對方論點 -${d}`;
  } else if (BEATS[foe] === move) {
    const d = hit(deb.id, deb.ia, deb.cd);
    deb.hpA = clamp(deb.hpA - d, 0, 100);
    txt = `對方${say(s, foe)}（${ARGS[foe]}），駁倒我方的${ARGS[move]}，我方論點 -${d}`;
  } else {
    const da = 5 + Math.round(deb.id / 20), dd = 5 + Math.round(deb.ia / 20);
    deb.hpA = clamp(deb.hpA - da, 0, 100); deb.hpD = clamp(deb.hpD - dd, 0, 100);
    txt = `雙方皆以${ARGS[move]}相對，各有所失（我 -${da}、彼 -${dd}）`;
  }
  deb.round++;
  deb.last = { a: move, d: foe, txt };
  if (deb.hpA <= 0 || deb.hpD <= 0 || deb.round >= ROUNDS) {
    deb.over = true;
    deb.winner = Math.abs(deb.hpA - deb.hpD) < 3 ? null : deb.hpA > deb.hpD ? 'a' : 'd';
  } else deb.plan = pickFor(s, deb, 'd');
  return deb;
}

// 自動進行（電腦或玩家選「交給他」）：看得穿就出剋招，否則依自己的偏好
export function autoDebate(s, a, d) {
  const deb = createDebate(s, a, d);
  while (!deb.over) {
    const counter = Object.keys(BEATS).find(k => BEATS[k] === deb.plan);
    debateRound(s, deb, deb.ia >= deb.id + 5 ? counter : pickFor(s, deb, 'a'));
  }
  return deb;
}
export const counterOf = m => Object.keys(BEATS).find(k => BEATS[k] === m);
