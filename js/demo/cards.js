// 用畫布畫的貼圖（固定種子）：樹葉、柳條、草叢、旗幟與招牌文字
import * as THREE from '../vendor/three.module.min.js';
import { rng } from './rng.js';

const canvas = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };
const tex = (c, srgb = true) => { const t = new THREE.CanvasTexture(c); if (srgb) t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; return t; };
const hsl = (h, s, l) => `hsl(${h},${s}%,${l}%)`;

// 槐、榆的葉叢：許多小葉片，透明底
export function leafCluster(seed, hue = 95) {
  const R = rng(seed, 'leaf' + hue), c = canvas(512, 512), g = c.getContext('2d');
  g.strokeStyle = 'rgba(70,55,40,0.9)'; g.lineWidth = 3;
  for (let i = 0; i < 9; i++) { g.beginPath(); g.moveTo(256, 500); g.quadraticCurveTo(R.range(100, 412), R.range(250, 400), R.range(40, 472), R.range(40, 300)); g.stroke(); }
  for (let i = 0; i < 520; i++) {
    const a = R() * Math.PI * 2, r = Math.sqrt(R()) * 220, x = 256 + Math.cos(a) * r, y = 240 + Math.sin(a) * r * 0.9;
    g.save(); g.translate(x, y); g.rotate(R() * Math.PI * 2);
    g.fillStyle = hsl(hue + R.range(-14, 14), R.range(30, 50), R.range(20, 40) + (y < 200 ? 6 : 0));
    g.beginPath(); g.ellipse(0, 0, R.range(9, 15), R.range(4, 7), 0, 0, Math.PI * 2); g.fill(); g.restore();
  }
  return tex(c);
}
// 柳條：細枝上交錯的長葉，三條一張
export function willowStrand(seed) {
  const R = rng(seed, 'willow'), c = canvas(128, 512), g = c.getContext('2d');
  for (let s = 0; s < 3; s++) {
    let x = 22 + s * 42 + R.range(-6, 6);
    g.strokeStyle = 'rgba(90,80,45,0.9)'; g.lineWidth = 1.5; g.beginPath(); g.moveTo(x, 0);
    const pts = []; for (let y = 0; y <= 512; y += 16) { x += R.range(-1.6, 1.6); pts.push([x, y]); g.lineTo(x, y); } g.stroke();
    for (const [px, py] of pts) for (let k = 0; k < 3; k++) {
      if (py > 500 - R() * 60) continue;
      const side = (k % 2 ? 1 : -1), ang = side * R.range(0.35, 0.8) + 0.15;
      g.save(); g.translate(px, py + k * 5); g.rotate(ang);
      g.fillStyle = hsl(R.range(78, 98), R.range(35, 55), R.range(28, 46));
      g.beginPath(); g.ellipse(side * 7, 0, R.range(7, 10), 2.2, 0, 0, Math.PI * 2); g.fill(); g.restore();
    }
  }
  return tex(c);
}
// 草叢：從底部散開、帶彎曲的葉片，葉尖略枯
export function grassTuft(seed, dry = 0) {
  const R = rng(seed, 'grass' + dry), c = canvas(256, 256), g = c.getContext('2d');
  for (let i = 0; i < 70; i++) {
    const x0 = 128 + R.range(-40, 40), h = R.range(110, 250), lean = R.range(-90, 90), w = R.range(2.5, 5.5);
    const gr = g.createLinearGradient(0, 256, 0, 256 - h);
    const hue = R.range(62, 88) - dry * 25, l = R.range(24, 36);
    gr.addColorStop(0, hsl(hue, 30, l - 8)); gr.addColorStop(0.7, hsl(hue, 34, l + 4)); gr.addColorStop(1, hsl(hue - 22, 30 + dry * 10, l + 16));
    g.fillStyle = gr; g.beginPath(); g.moveTo(x0 - w, 256);
    g.quadraticCurveTo(x0 + lean * 0.3, 256 - h * 0.6, x0 + lean, 256 - h);
    g.quadraticCurveTo(x0 + lean * 0.3 + w * 0.5, 256 - h * 0.6, x0 + w, 256); g.fill();
  }
  return tex(c);
}
// 旗、匾、告示：font 必須先載入（img/demo/noto-serif-tc-sub.woff2）
const FONT = '"DemoSerif", "Noto Serif TC", serif';
export function bannerTex(ch, bg = '#9a2418', fg = '#16100c') {
  const c = canvas(256, 640), g = c.getContext('2d');
  g.fillStyle = bg; g.fillRect(0, 0, 256, 640);
  g.fillStyle = 'rgba(0,0,0,0.18)'; g.fillRect(0, 0, 256, 18); g.fillRect(0, 0, 14, 640); g.fillRect(242, 0, 14, 640);
  g.fillStyle = fg; g.font = `900 190px ${FONT}`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(ch, 128, 280);
  // 燕尾
  g.globalCompositeOperation = 'destination-out'; g.beginPath(); g.moveTo(0, 640); g.lineTo(128, 560); g.lineTo(256, 640); g.fill();
  return tex(c);
}
export function wineFlag() {
  const c = canvas(256, 512), g = c.getContext('2d');
  g.fillStyle = '#d9d2bf'; g.fillRect(0, 0, 256, 512);
  g.strokeStyle = '#2f4f6a'; g.lineWidth = 18; g.strokeRect(9, 9, 238, 494);
  g.fillStyle = '#1a1612'; g.font = `900 200px ${FONT}`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('酒', 128, 250);
  return tex(c);
}
export function plaqueTex() {
  const c = canvas(768, 320), g = c.getContext('2d');
  g.fillStyle = '#1b1512'; g.fillRect(0, 0, 768, 320);
  g.strokeStyle = '#8a6a32'; g.lineWidth = 16; g.strokeRect(14, 14, 740, 292);
  g.fillStyle = '#d8b46a'; g.font = `900 200px ${FONT}`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('襄陽', 384, 168);
  return tex(c);
}
export function noticeTex() {
  const c = canvas(512, 640), g = c.getContext('2d');
  g.fillStyle = '#c9b48c'; g.fillRect(0, 0, 512, 640);
  g.fillStyle = 'rgba(90,60,30,0.25)'; for (let i = 0; i < 640; i += 128) g.fillRect(0, i, 512, 4);
  g.fillStyle = '#1a120c'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.font = `900 150px ${FONT}`; g.fillText('告示', 256, 120);
  g.font = `900 72px ${FONT}`; g.fillText('城門晨開昏閉', 256, 330); g.fillText('入城者下馬', 256, 470);
  return tex(c);
}
export async function loadFont() {
  try { const f = new FontFace('DemoSerif', 'url(img/demo/noto-serif-tc-sub.woff2)', { weight: '900' }); await f.load(); document.fonts.add(f); } catch (e) { console.warn('font', e); }
}
