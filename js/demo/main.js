// 3D 直式示範模式：demo.html。與遊戲完全分開（只讀 js/rt3d.js 與 img/rt3d 的士兵模型）。
// 畫面只由「第幾格」決定：同一格、同一組開關，每次輸出都一樣。
//   ?g1=0&g2=1   各組開關（預設全開）
//   ?f=120       停在第 120 格
//   ?cmp=g2      左右對照：左邊關掉這一組、右邊打開
//   ?cap=1       截圖用（不顯示操作列）    ?w=720 改輸出寬度（高度跟著 9:16）
import * as THREE from '../vendor/three.module.min.js';
import { LOCK, GROUPS } from './lock.js';
import { makeHero } from './hero.js';
import { buildScene } from './scene.js';
import { makeMaterials, groundFlat, groundPBR, U_T, texReady } from './mats.js';
import * as C from './cards.js';

const Q = new URLSearchParams(location.search);
const state = Object.fromEntries(GROUPS.map(g => [g.key, Q.get(g.key) !== '0']));
const W = +Q.get('w') || LOCK.w, Hh = Math.round(W * 16 / 9), FRAMES = LOCK.fps * LOCK.dur;
let cmp = Q.get('cmp') || '';

const cv = document.getElementById('cv');
const renderer = new THREE.WebGLRenderer({ canvas: cv, antialias: true, preserveDrawingBuffer: true });
renderer.setPixelRatio(1); renderer.setSize(W, Hh, false);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.0;
renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFShadowMap;

const scene = new THREE.Scene();
// 陰天：整片灰白天空、地平線較亮；霧色 = 地平線色
const SKY_TOP = new THREE.Color('#b9bfc4'), SKY_HZ = new THREE.Color('#d3d4cf'), GND = new THREE.Color('#6d6250');
scene.fog = new THREE.Fog(SKY_HZ, 20, 420);
{
  const c = document.createElement('canvas'); c.width = 4; c.height = 256; const g = c.getContext('2d'), gr = g.createLinearGradient(0, 0, 0, 256);
  gr.addColorStop(0, '#' + SKY_TOP.getHexString()); gr.addColorStop(0.75, '#' + SKY_HZ.getHexString()); gr.addColorStop(1, '#' + SKY_HZ.getHexString());
  g.fillStyle = gr; g.fillRect(0, 0, 4, 256);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; scene.background = t;
}
// 環境光：天空到地面的漸層（PMREM）→ 金屬、漆面有東西可反射
{
  const es = new THREE.Scene(), g = new THREE.SphereGeometry(10, 32, 16), P = g.attributes.position, col = new Float32Array(P.count * 3), c = new THREE.Color();
  for (let i = 0; i < P.count; i++) { const y = P.getY(i) / 10; if (y >= 0) c.copy(SKY_HZ).lerp(SKY_TOP, Math.pow(y, 0.6)); else c.copy(SKY_HZ).lerp(GND, Math.min(1, -y * 4)); col.set([c.r, c.g, c.b], i * 3); }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  es.add(new THREE.Mesh(g, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide })));
  const pm = new THREE.PMREMGenerator(renderer); scene.environment = pm.fromScene(es, 0.04).texture; pm.dispose();
}
const hemi = new THREE.HemisphereLight('#e2e5e8', '#706652', 1.15); scene.add(hemi);
const sun = new THREE.DirectionalLight('#f2efe8', 0.55);  // 雲後的太陽：很弱、陰影很柔
sun.position.set(-18, 60, -6); sun.target.position.set(0, 0, 18);
sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048); sun.shadow.radius = 6; sun.shadow.bias = -0.0006; sun.shadow.normalBias = 0.03;
Object.assign(sun.shadow.camera, { left: -40, right: 40, top: 40, bottom: -40, near: 1, far: 160 });
scene.add(sun, sun.target);

const cam = new THREE.PerspectiveCamera(50, W / Hh, 0.1, 1500);
cam.filmGauge = LOCK.cam.film; cam.setFocalLength(LOCK.cam.focal);
cam.rotation.set(THREE.MathUtils.degToRad(LOCK.cam.pitchDeg), Math.PI, 0, 'YXZ');  // 相機預設看 -z，轉半圈看主角前進的 +z

let hero, M, items = [], gF = groundFlat(), gP = groundPBR();
const reg = {
  groundFlat: gF,
  mat: k => (state.g2 ? M.pbr[k] : M.flat[k]),
  add(mesh, kind, group) { mesh.userData.kind = kind; mesh.userData.group = group; items.push(mesh); scene.add(mesh); },
};
function apply(S) {
  for (const m of items) {
    const { kind, group } = m.userData;
    m.visible = group === 'base' ? !S.g1 : group === 'g1' ? S.g1 : true;
    m.material = kind === 'ground' ? (S.g2 ? gP : gF) : (S.g2 ? M.pbr[kind] : M.flat[kind]);
  }
}
function placeCam(t) {
  const z = LOCK.hero.z0 + hero.speed * t;  // 鏡頭用平均速度，不跟著每一步的頓挫晃
  cam.position.set(LOCK.hero.x, LOCK.cam.height, z - LOCK.cam.back);
  sun.position.set(-18, 60, z - 6); sun.target.position.set(0, 0, z + 18);
}
function renderFrame(f) {
  f = ((f % FRAMES) + FRAMES) % FRAMES;
  const t = f / LOCK.fps;
  U_T.value = t; hero.update(t); placeCam(t);
  if (cmp && state[cmp] !== undefined) {
    renderer.setScissorTest(true);
    for (const [on, x] of [[false, 0], [true, W / 2]]) {
      apply({ ...state, [cmp]: on });
      renderer.setScissor(x, 0, W / 2, Hh); renderer.setViewport(0, 0, W, Hh);
      renderer.render(scene, cam);
    }
    renderer.setScissorTest(false);
  } else { apply(state); renderer.render(scene, cam); }
  return f;
}

const ready = (async () => {
  await C.loadFont();
  const cards = {
    leaf: C.leafCluster(LOCK.seed, 98), leaf2: C.leafCluster(LOCK.seed + 1, 84), willow: C.willowStrand(LOCK.seed),
    grass: C.grassTuft(LOCK.seed, 0), grass2: C.grassTuft(LOCK.seed + 2, 1),
    banner: C.bannerTex('漢'), wineflag: C.wineFlag(), plaque: C.plaqueTex(), notice: C.noticeTex(),
  };
  M = makeMaterials(cards);
  hero = await makeHero(scene, LOCK);
  buildScene(reg, LOCK, cards);
  apply(state);
  // 等貼圖都載完
  await texReady();
  renderer.compile(scene, cam);
  return true;
})();

// 截圖腳本用
window.__demo = {
  ready, FRAMES, LOCK, GROUPS,
  set(S) { Object.assign(state, S); }, setCmp(k) { cmp = k || ''; },
  render(f) { return renderFrame(f); },
  shot(type = 'image/png', q) { return cv.toDataURL(type, q); },
  items: () => items.map(m => ({ k: m.userData.kind, g: m.userData.group, v: m.visible, n: m.count, mat: m.material?.type, vtx: m.geometry.attributes.position?.count, y: m.isInstancedMesh ? m.instanceMatrix.array[13] : m.position.y })),
  stats() { return { cam: cam.position.toArray(), speed: hero.speed, h2: hero.at(2), calls: renderer.info.render.calls, tris: renderer.info.render.triangles, items: items.length }; },
};

// ---------- 操作列 ----------
const cap = Q.get('cap') === '1';
let playing = !cap && !Q.has('f'), f0 = +Q.get('f') || 0, start = performance.now(), last = -1;
ready.then(() => {
  document.body.classList.toggle('cap', cap);
  if (cap) { renderFrame(f0); document.body.dataset.ready = '1'; return; }
  const ui = document.getElementById('ui');
  ui.innerHTML = GROUPS.map(g => `<label title="${g.note}"><input type="checkbox" data-k="${g.key}" ${state[g.key] ? 'checked' : ''}> ${g.name}</label>`).join('')
    + `<label>對照 <select id="cmp"><option value="">不對照</option>${GROUPS.map(g => `<option value="${g.key}" ${cmp === g.key ? 'selected' : ''}>${g.name}（左關右開）</option>`).join('')}</select></label>`
    + `<div class="row"><button id="pp">${playing ? '暫停' : '播放'}</button><input id="sl" type="range" min="0" max="${FRAMES - 1}" value="${f0}"><span id="fn"></span></div>`;
  ui.addEventListener('change', e => {
    const k = e.target.dataset.k; if (k) state[k] = e.target.checked;
    if (e.target.id === 'cmp') cmp = e.target.value;
    last = -1;
  });
  const sl = document.getElementById('sl'), fn = document.getElementById('fn'), pp = document.getElementById('pp');
  pp.onclick = () => { playing = !playing; pp.textContent = playing ? '暫停' : '播放'; f0 = +sl.value; start = performance.now(); };
  sl.oninput = () => { playing = false; pp.textContent = '播放'; f0 = +sl.value; last = -1; };
  const loop = () => {
    const f = playing ? (f0 + Math.floor((performance.now() - start) * LOCK.fps / 1000)) % FRAMES : f0;
    if (f !== last) { renderFrame(f); last = f; sl.value = f; fn.textContent = `第 ${f} 格／${(f / LOCK.fps).toFixed(2)} 秒`; }
    requestAnimationFrame(loop);
  };
  loop();
});
