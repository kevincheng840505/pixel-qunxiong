// 婚姻、子嗣與自創武將：新增的武將接在 s.generals 後面（id 大於原始資料的人數）。不碰畫面。
// 君主可以成婚（納娶或與他國聯姻），婚後逐年可能得子；子女 15 歲成年出仕，能力承自父親。
import { rand, randInt, chance, clamp, gen, fac, city, citiesOf, gensOf, log, ADULT } from './rules.js';
import { TRAITS } from './data.js';

export const FAM = {
  WED_COST: 200,        // 納娶
  ALLY_COST: 400,       // 聯姻的聘禮
  ALLY_REL: 10,         // 聯姻至少要有的關係
  ALLY_GAIN: 40,        // 聯姻成功後關係 +
  ALLY_TRUCE: 36,       // 聯姻後互不侵犯的月數
  KID_MAX: 4, KID_PCT: 34, FATHER_MAX_AGE: 62, WED_AGE: 16,
  CUSTOM_MAX: 4, CUSTOM_POINTS: 300, STAT_MIN: 20, STAT_MAX: 95,
};
const GIVEN = '承 安 平 昭 毅 朗 弘 肅 恪 謙 景 熙 懿 沖 彰 植 據 霸 登 和 休 奮 亮 瞻 尚 紹 封 禪 永 理 邕 統 恭 興 苞 襲 抗 凱 胤 績 純 寔 楷 岱 邈 靖 嵩 綝 峻 融'.split(' ');
const BRIDES = '王 李 張 劉 陳 楊 趙 吳 周 徐 孫 馬 朱 胡 郭 何 高 林 鄭 謝 卞 甄 糜 甘 步 潘 樊 杜 鄒 蔡'.split(' ');
const TRAIT_KEYS = Object.keys(TRAITS);
const pick = (s, list) => list[randInt(s, 0, list.length - 1)];

export const famOf = s => (s.fam = s.fam && typeof s.fam === 'object' ? s.fam : { kids: [] });
export const ageOf = (s, g) => s.year - g.born;
export const isExtra = g => !!g.x;
const surname = name => (/^(司馬|諸葛|夏侯|公孫|太史|皇甫|令狐|歐陽|上官|淳于|鍾離)/.test(name) ? name.slice(0, 2) : name.slice(0, 1));

// 加一名新武將（子嗣或自創）。回傳武將物件
export function addGeneral(s, o) {
  const g = {
    id: s.generals.length + 1, name: o.name, faction: o.faction || null, city: o.city,
    str: o.str, int: o.int, pol: o.pol, cha: o.cha, trait: TRAITS[o.trait] ? o.trait : '鐵壁', pers: o.pers || '忠義', look: o.look || '',
    born: o.born, died: o.died, violent: false, kin: o.kin || null, lock: 0,
    status: o.faction ? 'active' : 'hidden', loyalty: o.loyalty ?? 90, acted: false, exp: 0, home: o.faction || null, x: o.x || 'kid',
  };
  s.generals.push(g);
  return g;
}

// ---------- 自創武將 ----------
// 檢查並整理一筆自創武將資料；不合格回傳 null
export function cleanCustom(d) {
  if (!d || typeof d.name !== 'string') return null;
  const name = d.name.trim().replace(/[<>&"'\s]/g, '').slice(0, 4);
  if (!name) return null;
  const st = ['str', 'int', 'pol', 'cha'].map(k => clamp(Math.round(+d[k] || FAM.STAT_MIN), FAM.STAT_MIN, FAM.STAT_MAX));
  let over = st.reduce((a, b) => a + b, 0) - FAM.CUSTOM_POINTS;
  for (let i = 0; over > 0 && i < 400; i++) { const k = i % 4; if (st[k] > FAM.STAT_MIN) { st[k]--; over--; } }
  return { name, str: st[0], int: st[1], pol: st[2], cha: st[3], trait: TRAITS[d.trait] ? d.trait : '鐵壁', on: d.on !== false };
}
// 開局時讓自創武將加入玩家勢力（與現有武將同名者略過）
export function addCustoms(s, fid, list) {
  const home = citiesOf(s, fid)[0], out = [];
  if (!home) return out;
  const ruler = gen(s, fac(s, fid).ruler), cid = ruler && city(s, ruler.city).owner === fid ? ruler.city : home.id;
  for (const raw of (list || []).slice(0, FAM.CUSTOM_MAX)) {
    const d = cleanCustom(raw);
    if (!d || !d.on || s.generals.some(g => g.name === d.name)) continue;
    const born = s.year - 20 - out.length * 2;
    out.push(addGeneral(s, { ...d, faction: fid, city: cid, born, died: born + 72, loyalty: 100, x: 'custom' }));
  }
  if (out.length) log(s, `${out.map(g => g.name).join('、')}前來投效，願為主公效力。`, 'big');
  return out;
}

// ---------- 婚姻 ----------
export const kidsOf = (s, gid) => famOf(s).kids.filter(k => k.parent === gid);
// 已成年的子女（含史實上的子嗣）
export const grownKids = (s, g) => s.generals.filter(x => x.kin === g.name && x.born > g.born + 12 && x.status !== 'unborn');
const kidCount = (s, g) => kidsOf(s, g.id).length + s.generals.filter(x => x.kin === g.name && x.born > g.born + 12).length;

export function canWed(s, fid) {
  const f = fac(s, fid), g = f && gen(s, f.ruler);
  if (!g || !f.alive) return '沒有君主';
  if (g.name === '貂蟬' || g.name === '孫尚香' || g.name === '祝融') return '這位君主不能納娶';
  if (g.spouse) return `已與${g.spouse.name}成婚`;
  if (ageOf(s, g) < FAM.WED_AGE) return `未滿 ${FAM.WED_AGE} 歲`;
  return null;
}
export function wed(s, fid) {
  const f = fac(s, fid), why = canWed(s, fid);
  if (why) return { ok: false, msg: why };
  if (f.gold < FAM.WED_COST) return { ok: false, msg: `金不足（需要 ${FAM.WED_COST}）` };
  const g = gen(s, f.ruler);
  f.gold -= FAM.WED_COST;
  g.spouse = { name: `${pick(s, BRIDES)}氏`, from: null, at: s.turn };
  f.fame = (f.fame || 0) + 2;
  const msg = `${g.name}迎娶${g.spouse.name}，府中張燈結綵。`;
  log(s, msg, fid === s.player ? 'big' : '');
  return { ok: true, msg };
}
export function allyWedChance(s, a, b) {
  const fa = fac(s, a), fb = fac(s, b), g = gen(s, fa.ruler);
  const rel = fa.relations[b] || 0;
  if (rel < FAM.ALLY_REL) return 0;
  const big = citiesOf(s, b).length - citiesOf(s, a).length;
  return clamp(Math.round(25 + rel * 0.8 + (g ? g.cha : 50) / 5 - Math.max(0, big) * 4 + (fb.alliance[a] ? 20 : 0)), 5, 95);
}
// 與他國聯姻：娶對方宗室之女。成功後關係大增並互不侵犯
export function allyWed(s, a, b) {
  const fa = fac(s, a), fb = fac(s, b), why = canWed(s, a);
  if (why) return { ok: false, msg: why };
  if (!fb || !fb.alive || a === b) return { ok: false, msg: '對象不存在' };
  if ((fa.relations[b] || 0) < FAM.ALLY_REL) return { ok: false, msg: `關係不足（需要 ${FAM.ALLY_REL} 以上）` };
  if (fa.gold < FAM.ALLY_COST) return { ok: false, msg: `金不足（聘禮需要 ${FAM.ALLY_COST}）` };
  const g = gen(s, fa.ruler), rb = gen(s, fb.ruler), p = allyWedChance(s, a, b);
  if (!chance(s, p)) {
    fa.gold -= Math.round(FAM.ALLY_COST / 2);
    fa.relations[b] -= 5; fb.relations[a] -= 5;
    const msg = `${fb.name}婉拒了聯姻，聘禮折損一半。`;
    if (a === s.player || b === s.player) log(s, msg);
    return { ok: false, tried: true, msg };
  }
  fa.gold -= FAM.ALLY_COST; fb.gold += Math.round(FAM.ALLY_COST / 2);
  g.spouse = { name: `${rb ? surname(rb.name) : pick(s, BRIDES)}氏`, from: b, at: s.turn };
  fa.relations[b] = clamp((fa.relations[b] || 0) + FAM.ALLY_GAIN, -100, 100); fb.relations[a] = fa.relations[b];
  const until = s.turn + FAM.ALLY_TRUCE;
  fa.truce[b] = Math.max(fa.truce[b] || 0, until); fb.truce[a] = Math.max(fb.truce[a] || 0, until);
  fa.fame = (fa.fame || 0) + 4;
  const msg = `${g.name}迎娶${fb.name}宗室之女${g.spouse.name}，兩家結為秦晉之好，${Math.round(FAM.ALLY_TRUCE / 12)} 年內互不侵犯。`;
  log(s, msg, a === s.player || b === s.player ? 'big' : '');
  return { ok: true, msg };
}

// ---------- 子嗣 ----------
function kidName(s, father) {
  const sn = surname(father.name), used = new Set([...s.generals.map(g => g.name), ...famOf(s).kids.map(k => k.name)]);
  for (let i = 0; i < 60; i++) { const n = sn + pick(s, GIVEN); if (!used.has(n)) return n; }
  for (let i = 0; i < 200; i++) { const n = sn + pick(s, GIVEN) + pick(s, GIVEN); if (!used.has(n)) return n; }
  return `${sn}氏子${famOf(s).kids.length + 1}`;
}
function birth(s, father, fid) {
  const noble = father.spouse && father.spouse.from ? 3 : 0;
  const inherit = v => clamp(Math.round(v * 0.62 + 24 + noble + randInt(s, -12, 14)), 20, 97);
  const kid = {
    name: kidName(s, father), born: s.year, parent: father.id, fid,
    str: inherit(father.str), int: inherit(father.int), pol: inherit(father.pol), cha: inherit(father.cha),
    trait: chance(s, 45) ? father.trait : pick(s, TRAIT_KEYS), pers: chance(s, 50) ? father.pers : pick(s, ['忠義', '野心', '貴名', '貴利']),
  };
  famOf(s).kids.push(kid);
  if (fid === s.player) log(s, `${father.spouse.name}為${father.name}生下一子，取名${kid.name}。`, 'big');
  return kid;
}
// 天資的文字描述（不直接給數字，成年才見分曉）
export function talentOf(k) {
  const best = [['str', '好武'], ['int', '聰慧'], ['pol', '沉穩'], ['cha', '得人緣']].sort((a, b) => k[b[0]] - k[a[0]])[0];
  const sum = k.str + k.int + k.pol + k.cha;
  return `${best[1]}・${sum >= 320 ? '天資過人' : sum >= 280 ? '資質不凡' : sum >= 240 ? '中人之資' : '資質平平'}`;
}
function comeOfAge(s, k) {
  const father = gen(s, k.parent);
  const fid = father && father.status === 'active' && father.faction && fac(s, father.faction).alive ? father.faction : (fac(s, k.fid) && fac(s, k.fid).alive ? k.fid : null);
  const own = fid ? citiesOf(s, fid) : [];
  const cid = father && father.status === 'active' && !father.army && fid && city(s, father.city).owner === fid ? father.city : own.length ? own[0].id : (father ? father.city : 1);
  const g = addGeneral(s, { ...k, faction: own.length ? fid : null, city: cid, died: k.born + 48 + randInt(s, 0, 26), kin: father ? father.name : null, loyalty: 95, x: 'kid' });
  if (own.length) log(s, `${g.name}長大成人，開始為${fac(s, fid).name}效力。`, fid === s.player ? 'big' : '');
  return g;
}

// 每年正月呼叫一次：生育、成年；電腦君主自行納娶
export function famTick(s) {
  const fam = famOf(s);
  for (const f of Object.values(s.factions)) {
    if (!f.alive) continue;
    const g = gen(s, f.ruler);
    if (!g || g.status !== 'active') continue;
    if (f.id !== s.player && !g.spouse && !canWed(s, f.id) && f.gold >= FAM.WED_COST * 3 && chance(s, 25)) wed(s, f.id);
    if (g.spouse && s.turn - g.spouse.at >= 9 && ageOf(s, g) <= FAM.FATHER_MAX_AGE && kidCount(s, g) < FAM.KID_MAX && chance(s, FAM.KID_PCT)) birth(s, g, f.id);
  }
  const grown = fam.kids.filter(k => s.year - k.born >= ADULT);
  if (grown.length) { fam.kids = fam.kids.filter(k => !grown.includes(k)); for (const k of grown) comeOfAge(s, k); }
}

// 立嗣：指定繼承人（必須是本國在任武將）
export function setHeir(s, fid, gid) {
  const f = fac(s, fid), g = gid && gen(s, gid);
  if (!g) { f.heir = null; return { ok: true, msg: '已取消立嗣。' }; }
  if (g.status !== 'active' || g.faction !== fid || g.id === f.ruler) return { ok: false, msg: '只能立本國的在任武將為嗣' };
  f.heir = g.name;
  return { ok: true, msg: `立${g.name}為嗣。` };
}
export const heirCandidates = (s, fid) => { const r = gen(s, fac(s, fid).ruler); return gensOf(s, fid).filter(g => g.id !== (r && r.id) && r && (g.kin === r.name || (r.kin && g.kin === r.kin) || g.name === r.kin)); };
void rand;
