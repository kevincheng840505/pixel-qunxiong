// 分享戰報：一局結束（統一、滅亡、玩家結算、挑戰達成）時整理戰報資料、分享文字，並畫成圖卡。
// reportData／shareText 不碰畫面，可在 Node 測試；drawReport 只用傳入的 2D context。
import * as R from './rules.js';
import { scenarioById } from './scenario.js';
import { ensureStats, rating } from './achieve.js';
import { chalById } from './challenge.js';
import { diffOf } from './difficulty.js';
import { heroGen, heroRank } from './hero.js';
import { facColor } from './art.js';

export const GAME_URL = 'https://kevincheng840505.github.io/pixel-qunxiong/';
export const OUTCOMES = { win: '天下一統', lose: '勢力覆滅', hero: '壯志未酬', settle: '階段結算', chal: '挑戰達成' };
export const CARD_W = 1080, CARD_H = 1350;   // 4:5，Threads／IG 直式貼文

export const durationText = m => (m < 12 ? `${m} 個月` : m % 12 ? `${Math.floor(m / 12)} 年 ${m % 12} 個月` : `${m / 12} 年`);
const statSum = g => g.str + g.int + g.pol + g.cha;

// outcome：win／lose／settle／chal；opt.title 為玩家目前的稱號（可省略）
export function reportData(s, outcome, opt = {}) {
  const sc = scenarioById(s.scenario || '190');
  const f = R.fac(s, s.player), ruler = R.gen(s, f.ruler);
  const st = ensureStats(s), rt = rating(s);
  const months = Math.max(0, (s.year * 12 + s.month) - (sc.year * 12 + sc.month));
  const gens = R.gensOf(s, s.player);
  // 名將：功績（累積經驗）高者優先，同分看四項能力總和
  const top = [...gens].sort((a, b) => (b.exp || 0) - (a.exp || 0) || statSum(b) - statSum(a)).slice(0, 3)
    .map(g => ({ id: g.id, name: g.name, str: g.str, int: g.int, pol: g.pol, cha: g.cha, grown: g.grown || 0, office: g.office || '' }));
  const ch = s.chal && chalById(s.chal.id);
  const kind = outcome === 'lose' && s.hero ? 'hero' : outcome;
  return {
    outcome: kind, outcomeText: OUTCOMES[kind] || OUTCOMES.settle,
    fid: s.player, faction: f.name, ruler: ruler ? ruler.name : '', rulerId: ruler ? ruler.id : null,
    hero: s.hero ? { name: heroGen(s).name, rank: heroRank(s).name } : null,
    scnYear: sc.year, scnTitle: sc.title, diff: diffOf(s).name,
    start: `${sc.year} 年 ${sc.month + 1} 月`, end: R.seasonName(s), months, duration: durationText(months),
    cities: R.citiesOf(s, s.player).length, maxCities: Math.max(st.maxCities || 0, R.citiesOf(s, s.player).length), total: s.cities.length,
    gens: gens.length, top,
    duels: st.duels || 0, schemes: st.schemes || 0, debates: st.debates || 0,
    grade: rt.grade, score: rt.score,
    chal: ch ? { name: ch.name, title: ch.title, done: !!s.chal.done, failed: !!s.chal.failed, week: s.chal.week } : null,
    title: opt.title || (ch && s.chal.done ? ch.title : ''),
    url: GAME_URL,
  };
}

// 繁體中文分享文字；withUrl=false 時給 navigator.share 的 text（網址另外傳）
export function shareText(d, withUrl = true) {
  // 勢力名多半就是君主名；有國號（如「魏・曹丕」）時才另註君主
  const who = d.hero ? `${d.hero.name}（${d.hero.rank}，效力${d.faction}）` : d.faction.includes(d.ruler) ? d.faction : `${d.faction}（君主 ${d.ruler}）`;
  const lines = [
    `【三國傳・戰報】${d.outcomeText}！`,
    `${who}，${d.scnYear} 年「${d.scnTitle}」開局${d.diff && d.diff !== '普通' ? `（${d.diff}難度）` : ''}`,
    `歷時 ${d.duration}（${d.start} → ${d.end}），據有 ${d.cities} 座城池、麾下武將 ${d.gens} 人`,
  ];
  if (d.top.length) lines.push(`麾下名將：${d.top.map(g => g.name).join('、')}`);
  lines.push(`評價 ${d.grade}・${d.score.toLocaleString('en-US')} 分`);
  if (d.chal) lines.push(d.chal.done ? `每週挑戰「${d.chal.name}」達成，獲得稱號「${d.chal.title}」` : d.chal.failed ? `每週挑戰「${d.chal.name}」未竟全功` : `正在挑戰：${d.chal.name}`);
  else if (d.title) lines.push(`稱號：${d.title}`);
  lines.push('你也來逐鹿天下 #三國傳 #三國 #策略遊戲');
  if (withUrl) lines.push(d.url);
  return lines.join('\n');
}
export const reportFileName = d => `三國傳戰報-${d.hero ? d.hero.name : d.faction}-${d.end}.png`.replace(/[\s\\/:*?"<>|]+/g, '');

// ---------- 圖卡 ----------
const SERIF = '"Noto Serif TC", "Songti TC", "STSong", "PMingLiU", "Source Han Serif TC", serif';
const SANS = '"Noto Sans TC", "PingFang TC", "Microsoft JhengHei", "Heiti TC", system-ui, sans-serif';
const GRADE_COLOR = { S: '#f0c15a', A: '#e88b4a', B: '#7fb3ff', C: '#a7adb6', D: '#8a919c' };

// imgs：{ ruler: Image|null, top: [Image|null] }（載入失敗就省略畫像）
export function drawReport(ctx, d, imgs = {}) {
  const W = CARD_W, H = CARD_H, fc = facColor(d.fid);
  const font = (px, w = 700, fam = SANS) => { ctx.font = `${w} ${px}px ${fam}`; };
  const text = (t, x, y, align = 'left', color = '#e3e6ea') => { ctx.fillStyle = color; ctx.textAlign = align; ctx.fillText(t, x, y); };
  const fit = (t, max) => { let s = String(t); while (s.length > 1 && ctx.measureText(s).width > max) s = s.slice(0, -2) + '…'; return s; };
  const round = (x, y, w, h, r) => { ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r); ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath(); };
  const portrait = (img, x, y, s) => {
    ctx.save(); round(x, y, s, s, 14); ctx.fillStyle = '#252a32'; ctx.fill();
    if (img) { ctx.clip(); try { ctx.drawImage(img, x, y, s, s); } catch { /* 畫像載入失敗 */ } }
    ctx.restore(); ctx.strokeStyle = fc; ctx.lineWidth = 4; round(x, y, s, s, 14); ctx.stroke();
  };
  ctx.textBaseline = 'alphabetic';
  // 底：深墨色漸層 + 勢力色光暈 + 遠山
  const bg = ctx.createLinearGradient(0, 0, 0, H); bg.addColorStop(0, '#0d1117'); bg.addColorStop(1, '#161b22');
  ctx.fillStyle = bg; ctx.fillRect(0, 0, W, H);
  const glow = ctx.createRadialGradient(W * 0.8, 140, 20, W * 0.8, 140, 620); glow.addColorStop(0, fc + '55'); glow.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = glow; ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = 'rgba(255,255,255,0.035)';
  ctx.beginPath(); ctx.moveTo(0, 520);
  for (let x = 0; x <= W; x += 60) ctx.lineTo(x, 470 - Math.abs(Math.sin(x / 170)) * 120 - (x % 180 === 0 ? 30 : 0));
  ctx.lineTo(W, 560); ctx.lineTo(0, 560); ctx.closePath(); ctx.fill();
  ctx.strokeStyle = '#3a414c'; ctx.lineWidth = 3; round(28, 28, W - 56, H - 56, 22); ctx.stroke();
  // 標頭
  font(44, 900, SERIF); text('三國傳', 72, 112, 'left', '#ffffff');
  const tw = ctx.measureText('三國傳').width;
  font(30, 500); text('戰報', 72 + tw + 16, 110, 'left', '#a7adb6');
  font(26, 500); text(`${d.scnYear} 年・${d.scnTitle}${d.diff && d.diff !== '普通' ? `・${d.diff}` : ''}`, W - 72, 108, 'right', '#a7adb6');
  // 結局
  font(112, 900, SERIF);
  const oc = d.outcome === 'win' || d.outcome === 'chal' ? '#f0c15a' : d.outcome === 'settle' ? '#9cc3ff' : '#ff9b94';
  text(d.outcomeText, 72, 262, 'left', oc);
  // 君主
  portrait(imgs.ruler, 72, 318, 176);
  font(64, 900, SERIF); text(fit(d.hero ? d.hero.name : d.ruler, 560), 280, 390, 'left', '#ffffff');
  font(32, 600); text(fit(d.hero ? `${d.hero.rank}・效力${d.faction}` : d.faction === d.ruler ? `${d.cities} 城之主` : d.faction, 720), 280, 444, 'left', '#d9e1ea');
  font(28, 500); text(`${d.start} → ${d.end}`, 280, 488, 'left', '#a7adb6');
  // 數據格
  const cells = [['歷時', d.duration], ['城池', `${d.cities} 座`], ['武將', `${d.gens} 人`], ['最大版圖', `${d.maxCities} 座`]];
  const cw = (W - 144 - 3 * 18) / 4;
  cells.forEach(([k, v], i) => {
    const x = 72 + i * (cw + 18), y = 548;
    ctx.fillStyle = 'rgba(255,255,255,0.05)'; round(x, y, cw, 132, 16); ctx.fill();
    font(24, 500); text(k, x + cw / 2, y + 44, 'center', '#8a919c');
    font(v.length > 6 ? 30 : 40, 800); text(fit(v, cw - 16), x + cw / 2, y + 104, 'center', '#ffffff');
  });
  // 名將
  font(28, 700); text('麾下名將', 72, 748, 'left', '#a7adb6');
  if (!d.top.length) { font(30, 500); text('——', 72, 812, 'left', '#8a919c'); }
  d.top.forEach((g, i) => {
    const y = 776 + i * 120;
    portrait((imgs.top || [])[i], 72, y, 96);
    font(40, 800, SERIF); text(g.name, 192, y + 50, 'left', '#ffffff');
    font(26, 500); text(`勇 ${g.str}　謀 ${g.int}　治 ${g.pol}　德 ${g.cha}${g.office ? `　${g.office}` : ''}`, 192, y + 88, 'left', '#a7adb6');
  });
  // 評價
  const gx = W - 72 - 220, gy = 760;
  ctx.fillStyle = 'rgba(255,255,255,0.05)'; round(gx, gy, 220, 300, 20); ctx.fill();
  font(26, 600); text('評價', gx + 110, gy + 50, 'center', '#a7adb6');
  font(150, 900, SERIF); text(d.grade, gx + 110, gy + 210, 'center', GRADE_COLOR[d.grade] || '#ffffff');
  font(28, 700); text(`${d.score.toLocaleString('en-US')} 分`, gx + 110, gy + 270, 'center', '#d9e1ea');
  // 挑戰／稱號
  const by = 1186;   // 名將三列畫到約 1110，橫幅放在其下、頁尾之上
  if (d.chal || d.title) {
    ctx.fillStyle = 'rgba(240,193,90,0.12)'; round(72, by - 50, W - 144, 84, 16); ctx.fill();
    ctx.strokeStyle = 'rgba(240,193,90,0.7)'; ctx.lineWidth = 2; round(72, by - 50, W - 144, 84, 16); ctx.stroke();
    font(30, 700);
    const msg = d.chal ? (d.chal.done ? `每週挑戰達成・稱號「${d.chal.title}」` : d.chal.failed ? `每週挑戰：${d.chal.name}（未竟）` : `挑戰中：${d.chal.name}`) : `稱號「${d.title}」`;
    text(fit(msg, W - 200), W / 2, by + 2, 'center', '#ffd98a');
  }
  // 頁尾
  font(26, 500); text('網頁即玩・免安裝', 72, H - 84, 'left', '#a7adb6');
  font(26, 600); text(d.url.replace(/^https:\/\//, ''), W - 72, H - 84, 'right', '#9cc3ff');
}
