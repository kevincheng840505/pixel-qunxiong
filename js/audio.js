// 音效與配樂：全部以 Web Audio 即時合成，不載入任何音檔。
// 瀏覽器規定要在使用者第一次點擊後才能發聲，所以第一次 pointerdown 時才建立 AudioContext。
// 配樂有八首（標題、治世、出師、陷陣、陣前、青史、凱旋、殘陽），依情境切換：五聲音階的撥弦與笛、低音持續音、戰鼓。

const LS = { sfx: 'pxqx.sfx', bgm: 'pxqx.bgm' };
const num = (v, d) => { const n = parseFloat(v); return Number.isFinite(n) ? Math.min(1, Math.max(0, n)) : d; };
const vol = { sfx: num(localStorage.getItem(LS.sfx), 0.7), bgm: num(localStorage.getItem(LS.bgm), 0.4) };

let ctx = null, master, sfxBus, bgmBus, verbS, verbB, noiseBuf;
const verbOf = bus => (bus === bgmBus ? verbB : verbS);
let mode = null, want = null, timer = null, next = 0, step = 0, phrase = [], last = 7;

function ensure() {
  if (ctx) { if (ctx.state === 'suspended') ctx.resume(); return ctx; }
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return null;
  ctx = new AC();
  master = ctx.createDynamicsCompressor();
  master.threshold.value = -14; master.ratio.value = 4;
  master.connect(ctx.destination);
  sfxBus = ctx.createGain(); sfxBus.gain.value = vol.sfx; sfxBus.connect(master);
  bgmBus = ctx.createGain(); bgmBus.gain.value = vol.bgm; bgmBus.connect(master);
  // 殘響：以衰減雜訊當脈衝響應，讓撥弦與鼓聲有空間感
  const len = ctx.sampleRate * 2.4, ir = ctx.createBuffer(2, len, ctx.sampleRate);
  for (let ch = 0; ch < 2; ch++) { const d = ir.getChannelData(ch); for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3); }
  // 音效與配樂各有一組殘響，殘響也經過各自的音量控制
  const mkVerb = bus => { const v = ctx.createConvolver(); v.buffer = ir; const w = ctx.createGain(); w.gain.value = 0.28; v.connect(w); w.connect(bus); return v; };
  verbS = mkVerb(sfxBus); verbB = mkVerb(bgmBus);
  noiseBuf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
  const nd = noiseBuf.getChannelData(0); for (let i = 0; i < nd.length; i++) nd[i] = Math.random() * 2 - 1;
  return ctx;
}

export function unlock() {
  if (!ensure()) return;
  if (want && mode !== want) startMusic(want);
}
if (typeof document !== 'undefined') {
  document.addEventListener('pointerdown', unlock, { capture: true });
  document.addEventListener('keydown', unlock, { capture: true });
  document.addEventListener('visibilitychange', () => {
    if (!ctx) return;
    if (document.hidden) ctx.suspend(); else ctx.resume();
  });
}

export const volume = k => vol[k];
export function setVolume(k, v) {
  vol[k] = num(v, vol[k]);
  try { localStorage.setItem(LS[k], String(vol[k])); } catch { /* 空間不足時不存 */ }
  if (!ctx) return;
  (k === 'sfx' ? sfxBus : bgmBus).gain.setTargetAtTime(vol[k], ctx.currentTime, 0.05);
  if (k === 'bgm' && vol.bgm === 0) stopMusic();
  else if (k === 'bgm' && want && !mode) startMusic(want);
}

// ---------- 基本音源 ----------
function env(g, t, a, peak, d) {
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(peak, t + a);
  g.gain.exponentialRampToValueAtTime(0.0001, t + a + d);
}
function tone(bus, t, freq, { type = 'sine', a = 0.005, peak = 0.2, d = 0.4, to = null, wet = false } = {}) {
  const o = ctx.createOscillator(), g = ctx.createGain();
  o.type = type; o.frequency.setValueAtTime(freq, t);
  if (to) o.frequency.exponentialRampToValueAtTime(to, t + a + d);
  env(g, t, a, peak, d);
  o.connect(g); g.connect(bus); if (wet) g.connect(verbOf(bus));
  o.start(t); o.stop(t + a + d + 0.05);
}
function noise(bus, t, { a = 0.002, peak = 0.2, d = 0.1, type = 'bandpass', f = 2000, f2 = null, q = 1, wet = false } = {}) {
  const src = ctx.createBufferSource(), flt = ctx.createBiquadFilter(), g = ctx.createGain();
  src.buffer = noiseBuf; src.loop = true;
  flt.type = type; flt.frequency.setValueAtTime(f, t); flt.Q.value = q;
  if (f2) flt.frequency.exponentialRampToValueAtTime(f2, t + a + d);
  env(g, t, a, peak, d);
  src.connect(flt); flt.connect(g); g.connect(bus); if (wet) g.connect(verbOf(bus));
  src.start(t, Math.random() * 0.5); src.stop(t + a + d + 0.05);
}
// 撥弦：基音加少量泛音、快起慢收；偶爾滑音（吟猱）
function pluck(bus, t, f, peak = 0.16, d = 2.4, slide = false) {
  tone(bus, t, f, { peak, d, wet: true, to: slide ? f * 1.06 : null });
  tone(bus, t, f * 2, { peak: peak * 0.3, d: d * 0.5, wet: true });
  tone(bus, t, f * 3, { peak: peak * 0.08, d: d * 0.25 });
  noise(bus, t, { peak: peak * 0.25, d: 0.03, f: f * 6, q: 3 });
}
function drum(bus, t, peak = 0.5, f = 95) {
  tone(bus, t, f, { peak, d: 0.45, to: f * 0.45, wet: true });
  noise(bus, t, { peak: peak * 0.35, d: 0.08, type: 'lowpass', f: 600 });
}

// ---------- 音效 ----------
const SFX = {
  click: t => { noise(sfxBus, t, { peak: 0.08, d: 0.03, type: 'highpass', f: 2500 }); tone(sfxBus, t, 880, { peak: 0.05, d: 0.04 }); },
  page: t => noise(sfxBus, t, { a: 0.04, peak: 0.12, d: 0.22, f: 900, f2: 2600, q: 0.7 }),
  gong: t => { for (const [m, p] of [[1, 0.22], [1.48, 0.1], [2.1, 0.07], [2.76, 0.05], [3.3, 0.03]]) tone(sfxBus, t, 98 * m, { a: 0.01, peak: p, d: 2.8, to: 98 * m * 0.985, wet: true }); },
  drum: t => drum(sfxBus, t, 0.6),
  march: t => { drum(sfxBus, t, 0.45); drum(sfxBus, t + 0.28, 0.3); drum(sfxBus, t + 0.56, 0.55); },
  horn: t => {
    for (const [m, p] of [[1, 0.13], [1.5, 0.07]]) {
      const o = ctx.createOscillator(), f = ctx.createBiquadFilter(), g = ctx.createGain();
      o.type = 'sawtooth'; o.frequency.setValueAtTime(174 * m, t); o.frequency.linearRampToValueAtTime(196 * m, t + 0.25);
      f.type = 'lowpass'; f.frequency.value = 1100;
      g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(p, t + 0.18);
      g.gain.setValueAtTime(p, t + 0.8); g.gain.exponentialRampToValueAtTime(0.0001, t + 1.3);
      o.connect(f); f.connect(g); g.connect(sfxBus); g.connect(verbS); o.start(t); o.stop(t + 1.4);
    }
  },
  clash: t => {
    noise(sfxBus, t, { peak: 0.3, d: 0.18, f: 3200, q: 2 });
    tone(sfxBus, t, 1870, { type: 'square', peak: 0.03, d: 0.3 });
    tone(sfxBus, t, 2630, { type: 'square', peak: 0.02, d: 0.22 });
  },
  arrow: t => noise(sfxBus, t, { a: 0.01, peak: 0.16, d: 0.18, f: 5000, f2: 1400, q: 4 }),
  thud: t => { tone(sfxBus, t, 70, { peak: 0.4, d: 0.3, to: 40 }); noise(sfxBus, t, { peak: 0.15, d: 0.15, type: 'lowpass', f: 300 }); },
  fire: t => {
    noise(sfxBus, t, { a: 0.15, peak: 0.12, d: 0.9, type: 'lowpass', f: 500 });
    for (let i = 0; i < 14; i++) noise(sfxBus, t + Math.random() * 0.9, { peak: 0.1 + Math.random() * 0.1, d: 0.02, type: 'highpass', f: 1800 + Math.random() * 2000 });
  },
  buff: t => { drum(sfxBus, t, 0.35, 120); drum(sfxBus, t + 0.14, 0.35, 120); },
  gate: t => { drum(sfxBus, t, 0.7, 60); noise(sfxBus, t, { peak: 0.3, d: 0.5, type: 'lowpass', f: 900, f2: 200 }); },
  win: t => { SFX.horn(t); drum(sfxBus, t + 0.9, 0.5); drum(sfxBus, t + 1.15, 0.5); drum(sfxBus, t + 1.4, 0.7); },
  lose: t => { for (const [m, p] of [[1, 0.2], [1.19, 0.08], [2.02, 0.05]]) tone(sfxBus, t, 73 * m, { a: 0.02, peak: p, d: 3, to: 73 * m * 0.95, wet: true }); },
  coin: t => { tone(sfxBus, t, 1568, { peak: 0.06, d: 0.15 }); tone(sfxBus, t + 0.07, 2093, { peak: 0.06, d: 0.25 }); },
  up: t => { pluck(sfxBus, t, 293.7, 0.12, 0.8); pluck(sfxBus, t + 0.09, 440, 0.12, 1); },
};
let lastAt = {};
export function sfx(name) {
  if (!ctx || vol.sfx === 0 || !SFX[name]) return;
  const now = ctx.currentTime;
  // 同一音效 50ms 內不重疊，避免連續事件疊成爆音
  if (lastAt[name] && now - lastAt[name] < 0.05) return;
  lastAt[name] = now;
  SFX[name](now + 0.01);
}

// ---------- 配樂 ----------
// 每種情境一首曲子：各有調式、速度、主奏樂器與幾句寫好的主題。
// 主題句之間穿插即興的走句，所以聽得出旋律但不會一成不變。
const BASE = 146.83;   // D
const SCALES = {
  gong: [1, 9 / 8, 5 / 4, 3 / 2, 5 / 3],        // 宮調：明亮開闊
  yu: [1, 6 / 5, 4 / 3, 3 / 2, 9 / 5],          // 羽調：蒼涼肅殺
  shang: [1, 9 / 8, 4 / 3, 3 / 2, 16 / 9],      // 商調：行進、堅毅
};
// 主題用音階級數寫（0 = 低八度宮音，5 = 中音宮，10 = 高音宮），_ 是休止
const _ = null;
export const TRACKS = {
  title: { name: '大江東去', scale: 'gong', beat: 0.72, lead: 'flute', drone: true, drum: null, density: 0.5,
    motifs: [[5, _, 7, 8, _, 10, 9, 8, _, 7, 5, _, _], [8, 9, 10, _, 12, 10, 9, _, 8, 7, 8, _, _], [5, 7, 8, _, 7, 5, 4, _, 3, 4, 5, _, _]] },
  map: { name: '治世', scale: 'gong', beat: 0.6, lead: 'pluck', drone: true, drum: null, density: 0.55,
    motifs: [[5, 7, 8, 7, 5, _, 4, 5, _, _], [8, _, 7, 8, 10, 9, 8, _, 7, _, 5, _], [3, 4, 5, _, 7, 5, 4, 3, _, 5, _, _], [10, 9, 8, 7, _, 8, 5, _, _]] },
  march: { name: '出師', scale: 'shang', beat: 0.46, lead: 'pluck', drone: false, bass: true, drum: [1, 0, 0.5, 0, 1, 0, 0.5, 0.5], density: 0.6,
    motifs: [[5, 5, 7, 8, _, 8, 7, 5, 7, _, _], [8, 8, 9, 10, _, 9, 8, 7, 8, _, _], [5, 7, 8, 10, 8, 7, 5, _, 4, 5, _, _]] },
  battle: { name: '陷陣', scale: 'yu', beat: 0.38, lead: 'pluck', drone: false, bass: true, drum: [1, 0, 0, 1, 1, 0, 1, 0, 1, 0, 0, 1, 1, 0.6, 1, 0.6], density: 0.45,
    motifs: [[5, _, 5, 7, 8, _, 7, 5, _, _], [8, 8, _, 10, 9, 8, 7, _, 8, _], [10, _, 9, 8, _, 7, 8, 5, _, _]] },
  duel: { name: '陣前', scale: 'yu', beat: 0.3, lead: 'pluck', drone: false, bass: true, drum: [1, 0.5, 0, 1, 0, 0.5, 1, 0.5], density: 0.5,
    motifs: [[5, 7, 5, 8, 5, 7, 5, _], [10, 9, 8, 7, 8, 9, 10, _], [5, 5, 8, 8, 7, 7, 5, _]] },
  story: { name: '青史', scale: 'yu', beat: 0.85, lead: 'flute', drone: true, drum: null, density: 0.45,
    motifs: [[8, _, 7, 5, _, 4, 5, _, _, _], [5, 7, 8, _, 10, 8, _, 7, _, _], [10, _, 9, 8, 7, _, 5, _, _, _]] },
  win: { name: '凱旋', scale: 'gong', beat: 0.42, lead: 'flute', drone: false, bass: true, drum: [1, 0, 1, 0, 1, 0.5, 1, 0], density: 0.7,
    motifs: [[5, 7, 8, 10, _, 10, 9, 10, 12, _, _], [8, 10, 12, 10, 8, 10, _, 8, 7, 8, _, _]] },
  lose: { name: '殘陽', scale: 'yu', beat: 1.0, lead: 'flute', drone: true, drum: null, density: 0.35,
    motifs: [[8, _, 7, _, 5, _, _, 4, _, 5, _, _, _], [5, _, 4, 3, _, _, 5, _, _, _]] },
};
let scale = SCALES.gong;
const noteF = i => BASE * scale[((i % 5) + 5) % 5] * Math.pow(2, Math.floor(i / 5));
// 笛：正弦加一點三角波，慢起、帶顫音
function flute(bus, t, f, peak = 0.1, d = 1.2) {
  const o = ctx.createOscillator(), o2 = ctx.createOscillator(), g = ctx.createGain(), lfo = ctx.createOscillator(), lg = ctx.createGain();
  o.type = 'sine'; o2.type = 'triangle'; o.frequency.setValueAtTime(f * 2, t); o2.frequency.setValueAtTime(f * 2, t);
  lfo.frequency.value = 5.2; lg.gain.setValueAtTime(0, t); lg.gain.linearRampToValueAtTime(f * 0.012, t + 0.35);
  lfo.connect(lg); lg.connect(o.frequency); lg.connect(o2.frequency);
  g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(peak, t + 0.09); g.gain.setValueAtTime(peak, t + d * 0.6); g.gain.exponentialRampToValueAtTime(0.0001, t + d);
  const g2 = ctx.createGain(); g2.gain.value = 0.25;
  o.connect(g); o2.connect(g2); g2.connect(g); g.connect(bus); g.connect(verbOf(bus));
  noise(bus, t, { a: 0.03, peak: peak * 0.12, d: 0.12, f: f * 4, q: 1.5 });
  for (const n of [o, o2, lfo]) { n.start(t); n.stop(t + d + 0.05); }
}

export function music(m) {
  want = m;
  if (!ctx) return;
  if (m === mode) return;
  if (!m || vol.bgm === 0) { stopMusic(); return; }
  startMusic(m);
}
export const wanted = () => want;
export const nowPlaying = () => (mode && TRACKS[mode] ? TRACKS[mode].name : '');
function stopMusic() {
  clearInterval(timer); timer = null; mode = null;
}
function startMusic(m) {
  stopMusic();
  if (!ctx || vol.bgm === 0 || !TRACKS[m]) return;
  mode = m; step = 0; phrase = []; next = ctx.currentTime + 0.25; scale = SCALES[TRACKS[m].scale]; last = 7; bar = 0;
  timer = setInterval(schedule, 120);
  schedule();
}
let bar = 0;
function newPhrase() {
  const st = TRACKS[mode];
  bar++;
  // 三句裡有兩句是主題（偶爾移高一級），其餘即興
  if (bar % 3 !== 0) {
    const m = st.motifs[Math.floor(Math.random() * st.motifs.length)], up = Math.random() < 0.2 ? 1 : 0;
    last = 5;
    return m.map(n => (n === null ? null : n + up));
  }
  const n = 4 + Math.floor(Math.random() * 5), out = [];
  for (let i = 0; i < n; i++) {
    last = Math.max(3, Math.min(12, last + [-2, -1, -1, 1, 1, 2, 0][Math.floor(Math.random() * 7)]));
    out.push(Math.random() < st.density ? last : null);
  }
  last = Math.random() < 0.5 ? 5 : 8; out.push(last, null, null);
  return out;
}
function schedule() {
  if (!mode || !ctx) return;
  const st = TRACKS[mode];
  while (next < ctx.currentTime + 0.4) {
    const t = next;
    if (!phrase.length) phrase = newPhrase();
    const n = phrase.shift();
    if (n !== null && n !== undefined) {
      if (st.lead === 'flute') flute(bgmBus, t, noteF(n), 0.085, st.beat * (phrase[0] === null ? 2.1 : 1.15));
      else pluck(bgmBus, t, noteF(n), 0.13, st.drum ? 1.2 : 2.6, Math.random() < 0.15);
      if (st.lead === 'flute' && step % 4 === 0) pluck(bgmBus, t, noteF(n - 5), 0.07, 2.2);   // 笛聲底下墊一點琴
    }
    if (st.drone && step % 16 === 0) {
      tone(bgmBus, t, BASE / 2, { a: 1.5, peak: 0.05, d: st.beat * 15, wet: true });
      tone(bgmBus, t, BASE / 2 * scale[3], { a: 2, peak: 0.025, d: st.beat * 14, wet: true });
    }
    if (st.drum) {
      const v = st.drum[step % st.drum.length];
      if (v) drum(bgmBus, t, 0.22 * v, step % 8 === 0 ? 80 : 105);
    }
    if (st.bass && step % 4 === 0) pluck(bgmBus, t, BASE / 2 * (step % 16 < 8 ? 1 : 3 / 4), 0.12, 0.8);
    step++;
    next += st.beat;
  }
}
