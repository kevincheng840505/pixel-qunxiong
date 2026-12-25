// 名品寶物：兵器、坐騎、書冊、珍寶。規則層，不碰畫面。
// 狀態 s.items[id] = { g: 持有武將 id, f: 所屬勢力（庫藏或持有者的勢力）, at: 流落民間時所在據點, b: 已加在武將身上的能力 }
import { gen, city, fac, citiesOf, gensOf, chance, pick, clamp, log, rand } from './rules.js';
import { CITIES } from './data.js';

export const KINDS = { 兵器: '兵器', 坐騎: '坐騎', 書冊: '書冊', 珍寶: '珍寶' };
const STAT = { str: '勇', int: '謀', pol: '治', cha: '德' };

// own：[起始年, 武將]（由早到晚；開局時取年份已到、人還在世的最後一位）；at：無人持有時流落的據點
export const ITEMS = [
  { id: 'qinglong', name: '青龍偃月刀', kind: '兵器', b: { str: 5 }, own: [[184, '關羽']], at: '河東', desc: '重八十二斤的大刀，又名冷豔鋸。' },
  { id: 'shemao', name: '丈八蛇矛', kind: '兵器', b: { str: 5 }, own: [[184, '張飛']], at: '北平', desc: '矛頭彎曲如蛇，長一丈八。' },
  { id: 'fangtian', name: '方天畫戟', kind: '兵器', b: { str: 6 }, own: [[184, '呂布']], at: '晉陽', desc: '呂布的畫戟，轅門射戟射的就是它。' },
  { id: 'shuanggu', name: '雌雄雙股劍', kind: '兵器', b: { str: 3, cha: 2 }, own: [[184, '劉備']], at: '北平', desc: '劉備起兵時所鑄的一對長劍。' },
  { id: 'yitian', name: '倚天劍', kind: '兵器', b: { str: 4, cha: 1 }, own: [[190, '曹操'], [220, '曹丕'], [226, '曹叡']], at: '陳留', desc: '曹操的佩劍，與青釭劍成對。' },
  { id: 'qinggang', name: '青釭劍', kind: '兵器', b: { str: 4 }, own: [[208, '趙雲']], at: '譙', desc: '削鐵如泥，長坂坡上為趙雲所得。' },
  { id: 'qixing', name: '七星寶刀', kind: '兵器', b: { str: 2, cha: 2 }, own: [[184, '王允']], at: '長安', desc: '刀身嵌七寶，曹操曾借它行刺董卓。' },
  { id: 'guding', name: '古錠刀', kind: '兵器', b: { str: 4 }, own: [[184, '孫堅'], [192, '孫策'], [200, '孫權']], at: '吳', desc: '孫家世代相傳的寶刀。' },
  { id: 'shuangji', name: '雙鐵戟', kind: '兵器', b: { str: 4 }, own: [[189, '典韋']], at: '陳留', desc: '一雙重八十斤的鐵戟。' },
  { id: 'sizhao', name: '思召劍', kind: '兵器', b: { str: 2, cha: 2 }, own: [[190, '袁紹']], at: '南皮', desc: '袁紹夢中所得之劍，劍上有「思召」二字。' },
  { id: 'baodiao', name: '寶雕弓', kind: '兵器', b: { str: 3 }, own: [[184, '黃忠']], at: '長沙', desc: '能開二石之力，百發百中。' },
  { id: 'hutou', name: '虎頭湛金槍', kind: '兵器', b: { str: 4 }, own: [[184, '馬騰'], [211, '馬超']], at: '武威', desc: '西涼馬家的金槍。' },
  { id: 'yajiao', name: '涯角槍', kind: '兵器', b: { str: 4 }, own: [[191, '趙雲']], at: '北平', desc: '長九尺，取「海角天涯無對」之意。' },
  { id: 'sanjian', name: '三尖兩刃刀', kind: '兵器', b: { str: 3 }, own: [[190, '紀靈']], at: '壽春', desc: '重五十斤的三尖刀。' },
  { id: 'tieji', name: '鐵脊蛇矛', kind: '兵器', b: { str: 3 }, own: [[184, '程普']], at: '北平', desc: '程普慣用的長矛。' },
  { id: 'chitu', name: '赤兔', kind: '坐騎', b: { str: 2 }, sp: 'escape', own: [[189, '呂布'], [199, '關羽']], at: '武威', desc: '日行千里，渡水登山如履平地。「人中呂布，馬中赤兔」。' },
  { id: 'dilu', name: '的盧', kind: '坐騎', b: { cha: 1 }, sp: 'escape', own: [[201, '劉備']], at: '襄陽', desc: '相傳妨主，卻曾一躍三丈飛過檀溪。' },
  { id: 'jueying', name: '絕影', kind: '坐騎', b: { str: 1 }, sp: 'escape', own: [[190, '曹操']], at: '譙', desc: '快得連影子都追不上。' },
  { id: 'zhuahuang', name: '爪黃飛電', kind: '坐騎', b: { cha: 3 }, own: [[196, '曹操'], [220, '曹丕']], at: '許昌', desc: '曹操閱兵、出獵時的坐騎，氣派非凡。' },
  { id: 'dawan', name: '大宛馬', kind: '坐騎', b: { str: 2 }, sp: 'escape', own: [], at: '武威', desc: '西域良駒，汗出如血。' },
  { id: 'sunzi', name: '孫子兵法', kind: '書冊', b: { int: 5 }, own: [], at: '吳', desc: '孫武所著十三篇，兵家之祖。' },
  { id: 'mengde', name: '孟德新書', kind: '書冊', b: { int: 3 }, own: [[200, '曹操']], at: '陳留', desc: '曹操仿孫子十三篇所作的兵書。' },
  { id: 'taiping', name: '太平要術', kind: '書冊', b: { int: 4, cha: 2 }, own: [], at: '鄴', desc: '南華老仙傳給張角的三卷天書。' },
  { id: 'dunjia', name: '遁甲天書', kind: '書冊', b: { int: 5 }, own: [], at: '廬江', desc: '左慈在峨嵋山石壁中所得。' },
  { id: 'qingnang', name: '青囊書', kind: '書冊', b: { pol: 2 }, sp: 'life', own: [[184, '華佗']], at: '譙', desc: '華佗畢生醫術所載。持有者延壽五年。' },
  { id: 'zuozhuan', name: '春秋左氏傳', kind: '書冊', b: { pol: 3, int: 1 }, own: [[250, '杜預']], at: '洛陽', desc: '關羽夜讀、杜預成癖的那部書。' },
  { id: 'liutao', name: '六韜', kind: '書冊', b: { int: 3, pol: 1 }, own: [], at: '長安', desc: '相傳為姜太公所著的兵書。' },
  { id: 'sanlue', name: '三略', kind: '書冊', b: { int: 2, pol: 2 }, own: [], at: '下邳', desc: '黃石公在下邳圯上授予張良。' },
  { id: 'bingfa24', name: '兵法二十四篇', kind: '書冊', b: { int: 4 }, own: [[207, '諸葛亮'], [234, '姜維']], at: '成都', desc: '諸葛亮平生所學，臨終傳給姜維。' },
  { id: 'lunyu', name: '論語', kind: '書冊', b: { pol: 4 }, own: [[184, '孔融']], at: '北海', desc: '孔門世代相傳的古本。' },
  { id: 'yuxi', name: '傳國玉璽', kind: '珍寶', b: { cha: 5 }, sp: 'seal', own: [[191, '孫堅'], [192, '孫策'], [195, '袁術'], [199, '曹操'], [220, '曹丕'], [226, '曹叡'], [249, '司馬師'], [255, '司馬昭'], [265, '司馬炎']], at: '洛陽', desc: '「受命於天，既壽永昌」。持有者的勢力每季各城民心 +1。' },
  { id: 'baiyu', name: '白羽扇', kind: '珍寶', b: { int: 2, cha: 2 }, own: [[207, '諸葛亮']], at: '新野', desc: '羽扇綸巾，談笑間指揮若定。' },
];
// 劇情事件發生後得到的寶物：[事件, 寶物, 武將]
const STORY_ITEMS = [['tanxi', 'dilu', '劉備'], ['changban', 'qinggang', '趙雲'], ['qianli', 'chitu', '關羽'], ['sangu', 'baiyu', '諸葛亮']];
const byId = Object.fromEntries(ITEMS.map(i => [i.id, i]));
export const itemById = id => byId[id];
export const bonusText = it => Object.entries(it.b).map(([k, v]) => `${STAT[k]} +${v}`).join('、') + (it.sp === 'escape' ? '、戰敗不被俘' : it.sp === 'life' ? '、延壽五年' : it.sp === 'seal' ? '、各城民心每季 +1' : '');
const worth = it => Object.values(it.b).reduce((a, v) => a + v, 0) + (it.sp ? 3 : 0);
export const priceOf = it => 300 + worth(it) * 90;

const cityId = name => { const c = CITIES.find(x => x.name === name); return c ? c.id : 1; };
const st = (s, id) => s.items[id];

// 開局（或舊存檔升級）：依年代分給史實持有者，其餘流落民間
export function initItems(s) {
  if (s.items) return;
  s.items = {};
  for (const it of ITEMS) {
    s.items[it.id] = { g: null, f: null, at: cityId(it.at), b: null };
    const cand = it.own.filter(([y]) => y <= s.year).reverse();
    for (const [, name] of cand) {
      const g = s.generals.find(x => x.name === name);
      if (!g || !['active', 'hidden', 'free'].includes(g.status)) continue;
      // 同類已有一件就不再配（例如曹操的倚天劍與青釭劍）
      if (itemsOf(s, g).some(x => x.kind === it.kind)) continue;
      equip(s, it.id, g);
      break;
    }
  }
}

export const itemsOf = (s, g) => (s.items ? ITEMS.filter(it => s.items[it.id] && s.items[it.id].g === g.id) : []);
export const treasury = (s, fid) => (s.items ? ITEMS.filter(it => s.items[it.id] && !s.items[it.id].g && s.items[it.id].f === fid) : []);
export const holds = (s, g, sp) => !!g && itemsOf(s, g).some(it => it.sp === sp);
export const escapes = (s, g) => holds(s, g, 'escape') && chance(s, 75);
export const lifeBonus = (s, g) => (holds(s, g, 'life') ? 5 : 0);

function equip(s, id, g) {
  const it = byId[id], x = st(s, id);
  if (x.g) unequip(s, id);
  x.g = g.id; x.f = g.faction || null; x.at = null; x.b = { ...it.b };
  for (const k in x.b) g[k] += x.b[k];
}
function unequip(s, id) {
  const x = st(s, id);
  const g = x.g && gen(s, x.g);
  if (g && x.b) for (const k in x.b) g[k] -= x.b[k];
  x.g = null; x.b = null;
}
function toTreasury(s, id, fid) { unequip(s, id); const x = st(s, id); x.f = fid; x.at = null; }
function toWild(s, id, cid) { unequip(s, id); const x = st(s, id); x.f = null; x.at = cid || pick(s, s.cities).id; }

// 賞賜庫藏的寶物給麾下武將：同類舊物收回庫藏；忠誠上升
export function give(s, fid, id, gid) {
  const it = byId[id], x = it && st(s, id), g = gen(s, gid);
  if (!it || x.g || x.f !== fid) return { ok: false, msg: '庫藏中沒有這件寶物' };
  if (!g || g.faction !== fid || g.status !== 'active') return { ok: false, msg: '無法賞賜給這名武將' };
  const old = itemsOf(s, g).find(o => o.kind === it.kind);
  if (old) toTreasury(s, old.id, fid);
  equip(s, id, g);
  const ruler = fac(s, fid).ruler === g.id;
  const add = ruler || old ? 0 : Math.round(clamp(6 + worth(it) * 2, 8, 22) * (g.pers === '貴利' ? 1.5 : 1));
  if (add) { g.loyalty = clamp(g.loyalty + add, 0, 100); g.rewarded = s.turn; }
  return { ok: true, msg: `${ruler ? `${g.name}取用了${it.name}` : `將${it.name}賞賜給${g.name}`}（${bonusText(it)}）${add ? `，忠誠 +${add}` : ''}${old ? `；${old.name}收回庫藏` : ''}。` };
}
// 收回：非君主忠誠下降
export function take(s, fid, id) {
  const it = byId[id], x = it && st(s, id), g = x && x.g && gen(s, x.g);
  if (!g || g.faction !== fid || g.status !== 'active') return { ok: false, msg: '無法收回' };
  const ruler = fac(s, fid).ruler === g.id;
  toTreasury(s, id, fid);
  if (!ruler) g.loyalty = clamp(g.loyalty - 15, 0, 100);
  return { ok: true, msg: `收回了${g.name}的${it.name}${ruler ? '' : '，忠誠 -15'}。` };
}

// 俘獲敵將時繳獲其寶物
export function seize(s, fid, g) {
  const got = itemsOf(s, g);
  for (const it of got) toTreasury(s, it.id, fid);
  if (got.length && (fid === s.player || g.faction === s.player)) log(s, `${fac(s, fid).name}從${g.name}身上繳獲了${got.map(i => i.name).join('、')}。`, fid === s.player ? 'good' : 'warn');
  return got;
}

// 訪賢時順帶尋訪流落此地的寶物；找到回傳訊息，否則 null
export function searchItem(s, fid, cid, g) {
  if (!s.items) return null;
  const here = ITEMS.filter(it => { const x = st(s, it.id); return !x.g && !x.f && x.at === cid; });
  if (!here.length || !chance(s, 12 + g.int * 0.18 + g.cha * 0.1)) return null;
  const it = pick(s, here);
  toTreasury(s, it.id, fid);
  return `${g.name}在${city(s, cid).name}尋訪時，得到了${it.name}（${bonusText(it)}）！已收入庫藏。`;
}

// 商人獻寶：玩家金足夠時，偶爾有商人兜售流落民間的寶物
export function merchantOffer(s, fid = s.player, pct = 5) {
  if (!s.items || !chance(s, pct)) return null;
  const wild = ITEMS.filter(it => { const x = st(s, it.id); return !x.g && !x.f; });
  if (!wild.length) return null;
  const it = pick(s, wild), price = priceOf(it);
  if (fac(s, fid).gold < price) return null;
  return { item: it, price };
}
export function buy(s, fid, id, price) {
  const f = fac(s, fid), x = st(s, id);
  if (f.gold < price || x.g || x.f) return { ok: false, msg: '買不成了' };
  f.gold -= price; toTreasury(s, id, fid);
  return { ok: true, msg: `以 ${price} 金買下${byId[id].name}，已收入庫藏。` };
}

// 每月整理：持有者去世、被俘、勢力滅亡時的歸屬；玉璽的民心；電腦勢力分配庫藏
export function itemTick(s) {
  if (!s.items) initItems(s);
  for (const it of ITEMS) {
    if (!s.items[it.id]) s.items[it.id] = { g: null, f: null, at: cityId(it.at), b: null };   // 之後版本新增的寶物
    const x = st(s, it.id);
    if (x.g) {
      const g = gen(s, x.g);
      if (g.status === 'dead' || g.status === 'unborn') {
        const heir = x.f && fac(s, x.f).alive ? x.f : null;
        if (heir) { toTreasury(s, it.id, heir); if (heir === s.player) log(s, `${g.name}的遺物${it.name}收歸庫藏。`); }
        else toWild(s, it.id, g.city);
      } else if (g.status === 'captive' && g.captor && fac(s, g.captor).alive) seize(s, g.captor, g);
      else x.f = g.faction || null;
    } else if (x.f && !fac(s, x.f).alive) toWild(s, it.id, null);
  }
  // 劇情：玉璽依劇情旗標易主；演義中的得寶橋段（事件發生後、寶物仍在民間、人還在世）
  const st0 = s.story || {}, fl = st0.flags && st0.flags.yuxi, yx = st(s, 'yuxi');
  if (typeof fl === 'string' && yx.sf !== fl && s.factions[fl] && fac(s, fl).alive) {
    yx.sf = fl; toTreasury(s, 'yuxi', fl);
    if (fl === s.player) log(s, '傳國玉璽已收入庫藏。', 'good');
  }
  for (const [ev, id, name] of STORY_ITEMS) {
    const x = st(s, id);
    if (x.ev || !st0.done || !st0.done[ev] || (st0.pre && st0.pre[ev])) continue;
    x.ev = 1;
    const g = s.generals.find(o => o.name === name);
    if (x.g || x.f || !g || g.status !== 'active') continue;
    const old = itemsOf(s, g).find(o => o.kind === byId[id].kind);
    if (old) toTreasury(s, old.id, g.faction);
    equip(s, id, g);
    if (g.faction === s.player) log(s, `${g.name}得到了${byId[id].name}（${bonusText(byId[id])}）。`, 'good');
  }
  if (s.month % 3 === 0) {
    const x = st(s, 'yuxi'), fid = x.g ? gen(s, x.g).faction : x.f;
    if (fid && fac(s, fid).alive) for (const c of citiesOf(s, fid)) c.order = clamp(c.order + 1, 0, 100);
  }
  for (const f of Object.values(s.factions)) if (f.alive && (f.id !== s.player || s.hero)) aiItems(s, f.id);
}

// 電腦：庫藏的寶物分給最合適的人（珍寶歸君主）
export function aiItems(s, fid) {
  for (const it of treasury(s, fid)) {
    const key = Object.entries(it.b).sort((a, b) => b[1] - a[1])[0][0];
    const gs = gensOf(s, fid).filter(g => !itemsOf(s, g).some(o => o.kind === it.kind));
    if (!gs.length) continue;
    const g = it.kind === '珍寶' ? gs.find(x => x.id === fac(s, fid).ruler) || gs.sort((a, b) => b[key] - a[key])[0] : gs.sort((a, b) => b[key] - a[key] + (rand(s) - 0.5))[0];
    give(s, fid, it.id, g.id);
  }
}

// 圖鑑：每件寶物目前的下落（玩家只知道自己的與已知持有者）
export function whereabouts(s, it) {
  const x = st(s, it.id);
  if (x.g) { const g = gen(s, x.g); return { g, fid: g.faction }; }
  if (x.f) return { fid: x.f, store: true };
  return { wild: x.at };
}
