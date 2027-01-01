// 材質：每種「真實材質」各有兩個版本
//   flat：上一版（單一底色、統一粗糙度、全部非金屬）— 第二組關掉時用
//   pbr ：第二組（基礎色＋法線＋粗糙度貼圖；反光寬度依材質；只有裸鐵 metalness=1）
// 地面另有一個以世界座標採樣的著色器（主角往前走時紋路固定在地上）。
import * as THREE from '../vendor/three.module.min.js';

export const U_T = { value: 0 };
// 主角腳下的接觸陰影（陰天沒有明確的投影，只有腳底與身體下方一圈暗）：由 hero.js 每格更新
export const CONTACT = { body: { value: new THREE.Vector4() }, f0: { value: new THREE.Vector4() }, f1: { value: new THREE.Vector4() } };
const CONTACT_GLSL = `
  uniform vec4 uBody, uF0, uF1;
  float footAO(vec4 f, vec3 p){ vec2 d = (p.xz - f.xy) / vec2(0.09, 0.16); float h = f.z; return 0.55 * exp(-dot(d, d) / (1.0 + h * 30.0)) * (1.0 - smoothstep(0.0, 0.2, h)); }
  float contactAO(vec3 p){ vec2 d = (p.xz - uBody.xy) / vec2(0.42, 0.55); float a = 0.32 * exp(-dot(d, d)); return clamp(1.0 - a - footAO(uF0, p) - footAO(uF1, p), 0.0, 1.0); }
`;
function contact(sh) {
  Object.assign(sh.uniforms, { uBody: CONTACT.body, uF0: CONTACT.f0, uF1: CONTACT.f1 });
  if (!sh.vertexShader.includes('varying vec3 vWP;')) {
    sh.vertexShader = 'varying vec3 vWP;\n' + sh.vertexShader.replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\n vWP = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    sh.fragmentShader = 'varying vec3 vWP;\n' + sh.fragmentShader;
  }
  sh.fragmentShader = CONTACT_GLSL + sh.fragmentShader.replace('#include <aomap_fragment>', '#include <aomap_fragment>\n reflectedLight.indirectDiffuse *= contactAO(vWP); reflectedLight.directDiffuse *= contactAO(vWP);');
}   // 時間軸秒數（由第幾格決定，不看實際時鐘）
const TL = new THREE.TextureLoader();
const cache = {}, pending = [];
export const texReady = () => Promise.all(pending);
function T(name, srgb, rep = 1) {
  const key = name + rep;
  if (!cache[key]) {
    let t; pending.push(new Promise(ok => { t = TL.load(`img/demo/tex/${name}.webp`, ok, undefined, e => { console.warn('載入失敗', name); ok(); }); }));
    t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; t.repeat.set(rep, rep);
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    cache[key] = t;
  }
  return cache[key];
}
const set = (n, m) => ({ map: T(n + '_diff', true, m), normalMap: T(n + '_nor', false, m), roughnessMap: T(n + '_rough', false, m) });

// 真實材質表：底色（flat 版用）、PBR 貼圖組、每張貼圖幾公尺一格、粗糙度倍率、金屬度、色調
export const KINDS = {
  earth:   { label: '夯土（城牆、女牆）', flat: '#a08c72', tex: 'rammed_earth', m: 3.5, rough: 1.0, tint: '#f4ece0' },
  plaster: { label: '白灰牆（門樓牆面）', flat: '#d8d2c4', tex: 'lime_plaster', m: 6, rough: 0.95, tint: '#ffffff', nscale: 0.4 },
  timber:  { label: '原木（柱、樑、橋、柵、車、拒馬）', flat: '#7a5a3c', tex: 'rough_wood', m: 1.2, rough: 0.85, tint: '#d8c2a8' },
  plank:   { label: '木板（城門板、橋面、車廂）', flat: '#6e5034', tex: 'weathered_brown_planks', m: 2.0, rough: 0.9, tint: '#e0cdb4' },
  lacquer: { label: '朱漆木（門樓柱）', flat: '#8a2c20', lacquer: '#7e2116', rough: 0.42, coat: 0.6 },
  black:   { label: '黑漆木（匾框）', flat: '#1f1916', lacquer: '#191412', rough: 0.38, coat: 0.7 },
  tile:    { label: '灰陶瓦（屋頂）', flat: '#5a5856', tex: 'grey_roof_tiles', m: 2.2, rough: 0.8, tint: '#c8c6c4' },
  tileEnd: { label: '瓦當、脊（陶）', flat: '#4c4a48', tex: 'rock_surface', m: 0.6, rough: 0.7, tint: '#86817c' },
  bark:    { label: '樹皮（柳）', flat: '#5e5244', tex: 'bark_willow', m: 1.0, rough: 0.95, tint: '#d0c4b4' },
  bark2:   { label: '樹皮（槐、桑）', flat: '#4e4236', tex: 'chinese_hackberry_bark', m: 1.0, rough: 0.95, tint: '#c8b8a6' },
  thatch:  { label: '茅草（草棚頂、草垛）', flat: '#a48a52', tex: 'thatch_roof_angled', m: 1.6, rough: 1.0, tint: '#efe0c0' },
  stone:   { label: '石（井欄、墊石、碎石）', flat: '#8a8680', tex: 'rock_surface', m: 1.4, rough: 0.78, tint: '#d6d0c8' },
  pottery: { label: '灰陶（甕、罐）', flat: '#6c645c', tex: 'rock_surface', m: 3.0, rough: 0.55, tint: '#9a9088', nscale: 0.25 },
  iron:    { label: '裸鐵（門環、車輪鐵箍、戟）', flat: '#4a4846', tex: 'rusty_metal_02', m: 0.8, rough: 0.9, metal: 1.0, tint: '#b8b0a8' },
  rope:    { label: '麻繩', flat: '#8c7650', tex: 'rough_wood', m: 0.3, rough: 1.0, tint: '#d8c098' },
  leaf:    { label: '樹葉（槐、榆）', flat: '#ffffff', card: true, rough: 0.62, wind: 0.04 },
  leaf2:   { label: '樹葉（桑）', flat: '#ffffff', card: true, rough: 0.55, wind: 0.04 },
  willow:  { label: '柳葉', flat: '#ffffff', card: true, rough: 0.6, wind: 0.22 },
  grass:   { label: '草', flat: '#ffffff', card: true, rough: 0.8, wind: 0.06 },
  grass2:  { label: '枯草', flat: '#ffffff', card: true, rough: 0.9, wind: 0.05 },
  banner:  { label: '絹旗（城上「漢」字旗）', flat: '#ffffff', card: true, cloth: true, rough: 0.85, wind: 0.14 },
  wineflag:{ label: '麻布酒旗', flat: '#ffffff', card: true, cloth: true, rough: 0.95, wind: 0.1 },
  plaque:  { label: '城門匾（黑漆、金字）', flat: '#ffffff', card: true, rough: 0.35, coatCard: true },
  notice:  { label: '告示板（木牌墨字）', flat: '#ffffff', card: true, rough: 0.82, nmap: 'weathered_brown_planks' },
  far:     { label: '遠山（只受霧影響）', flat: '#8e958f', farOnly: true },
};

// 遠處的法線與高光收斂：距離 12–70 公尺把法線強度降到 15%、粗糙度往上拉，避免遠處細紋閃爍
// （?fade=0 可關掉，只給閃爍檢查用）
const NOFADE = typeof location !== 'undefined' && new URLSearchParams(location.search).get('fade') === '0';
const FADE_EXPR = NOFADE ? '0.0' : 'smoothstep(12.0, 70.0, length(vViewPosition))';
const FADE = `
  float dFade = ${FADE_EXPR};`;
function antiShimmer(sh) {
  sh.fragmentShader = sh.fragmentShader
    .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>' + FADE + '\n roughnessFactor = mix(roughnessFactor, max(roughnessFactor, 0.9), dFade);')
    // normal_fragment_maps 在這時還沒展開，要先換成原文再改
    .replace('#include <normal_fragment_maps>', THREE.ShaderChunk.normal_fragment_maps.replace('mapN.xy *= normalScale;', 'mapN.xy *= normalScale * (1.0 - 0.85 * dFade);'));
}
// 風：草、葉、柳條、旗布依 uv.y 擺動（時間由時間軸給，畫面可重現）
function wind(sh, amp, kind) {
  sh.uniforms.uT = U_T;
  const w = kind === 'grass' ? 'uv.y * uv.y' : kind === 'leaf' ? '1.0' : 'pow(1.0 - uv.y, 1.4)';
  sh.vertexShader = 'uniform float uT;\n' + sh.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
    #ifdef USE_INSTANCING
      vec3 ip = (instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
    #else
      vec3 ip = vec3(0.0);
    #endif
    float ww = ${w} * ${amp.toFixed(3)};
    float ph = uT * 1.7 + ip.x * 0.31 + ip.z * 0.23 + position.y * 0.6;
    transformed.x += ww * (sin(ph) + 0.35 * sin(ph * 2.3 + 1.0));
    transformed.z += ww * 0.6 * cos(ph * 0.8 + 0.5);`);
}
function hook(m, k, K) {
  m.onBeforeCompile = sh => {
    if (K.wind) wind(sh, K.wind, k);
    if (m.userData.pbr) antiShimmer(sh);
  };
  m.customProgramCacheKey = () => k + (m.userData.pbr ? 'p' : 'f');
}

export function makeMaterials(cardMaps) {
  const flat = {}, pbr = {};
  for (const [k, K] of Object.entries(KINDS)) {
    const card = cardMaps[k];
    const common = { side: K.card ? THREE.DoubleSide : THREE.FrontSide, alphaTest: K.card ? 0.5 : 0, alphaToCoverage: !!K.card };
    // 上一版：只有底色，粗糙度一律 0.9、非金屬
    const f = new THREE.MeshStandardMaterial({ color: K.flat, roughness: 0.9, metalness: 0, ...common });
    if (card) f.map = card;
    f.userData.pbr = false; hook(f, k, K); flat[k] = f;
    let p;
    if (K.farOnly) p = f;
    else if (K.lacquer) {
      // 漆：底層較粗、上面一層亮漆 → 窄而亮的高光
      p = new THREE.MeshPhysicalMaterial({ color: K.lacquer, roughness: K.rough, metalness: 0, clearcoat: K.coat, clearcoatRoughness: 0.18,
        normalMap: T('rough_wood_nor', false, 1 / 1.2), normalScale: new THREE.Vector2(0.35, 0.35), ...common });
    } else if (K.card) {
      const P = K.cloth || K.coatCard ? THREE.MeshPhysicalMaterial : THREE.MeshStandardMaterial;
      p = new P({ map: card, color: '#ffffff', roughness: K.rough, metalness: 0, ...common });
      if (K.cloth) { p.sheen = 0.6; p.sheenRoughness = 0.7; p.sheenColor = new THREE.Color('#ffe8d8'); p.normalMap = T('fabric_pattern_05_nor', false, 3); p.normalScale = new THREE.Vector2(0.6, 0.6); p.roughnessMap = T('fabric_pattern_05_rough', false, 3); }
      if (K.coatCard) { p.clearcoat = 0.6; p.clearcoatRoughness = 0.2; }
      if (K.nmap) { p.normalMap = T(K.nmap + '_nor', false, 1); p.normalScale = new THREE.Vector2(0.7, 0.7); }
    } else {
      p = new THREE.MeshStandardMaterial({ ...set(K.tex, 1 / K.m), color: K.tint, roughness: K.rough, metalness: K.metal || 0, ...common });
      if (K.metal) p.metalnessMap = null;
      if (K.nscale) p.normalScale = new THREE.Vector2(K.nscale, K.nscale);
    }
    p.userData.pbr = true; hook(p, k, K); pbr[k] = p;
  }
  return { flat, pbr };
}

// ---------- 地面 ----------
// 上一版：頂點顏色（路、草、壕溝各一色）
export function groundFlat() { const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, metalness: 0 }); m.onBeforeCompile = contact; m.customProgramCacheKey = () => 'groundFlat'; return m; }
// 第二組：路面夯土＋車轍＋碎石、路肩稀疏草地、隍底乾裂土，三組貼圖都用世界座標 (x, z) 採樣
export function groundPBR() {
  const S = n => [T(n + '_diff', true), T(n + '_nor', false), T(n + '_rough', false)];
  const [rd, rn, rr] = S('brown_mud_dry'), [gd, gn, gr] = S('sparse_grass'), [dd, dn, dr] = S('dry_ground_01');
  const m = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 1, metalness: 0, vertexColors: false });
  m.userData.pbr = true;
  m.onBeforeCompile = sh => {
    Object.assign(sh.uniforms, { tRd: { value: rd }, tRn: { value: rn }, tRr: { value: rr }, tGd: { value: gd }, tGn: { value: gn }, tGr: { value: gr }, tDd: { value: dd }, tDn: { value: dn }, tDr: { value: dr } });
    sh.vertexShader = 'varying vec3 vWP; varying vec3 vWN;\n' + sh.vertexShader.replace('#include <worldpos_vertex>', `#include <worldpos_vertex>
      vWP = (modelMatrix * vec4(transformed, 1.0)).xyz; vWN = normalize(mat3(modelMatrix) * objectNormal);`);
    sh.fragmentShader = `varying vec3 vWP; varying vec3 vWN;
      uniform sampler2D tRd, tRn, tRr, tGd, tGn, tGr, tDd, tDn, tDr;
      float h21(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float vn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
        return mix(mix(h21(i), h21(i + vec2(1, 0)), f.x), mix(h21(i + vec2(0, 1)), h21(i + vec2(1, 1)), f.x), f.y); }
      float fbm(vec2 p){ return 0.55 * vn(p) + 0.3 * vn(p * 2.3 + 7.1) + 0.15 * vn(p * 5.1 + 3.3); }
      vec3 gCol; vec3 gNrm; float gRgh;
      void groundSample(){
        vec2 w = vWP.xz;
        // 兩種尺度混合，打散重複感
        vec2 uR = w / 3.0, uG = w / 4.0, uD = w / 3.5;
        float n = fbm(w * 0.35), n2 = fbm(w * 1.7 + 11.0);
        float road = 1.0 - smoothstep(2.3, 3.1, abs(vWP.x) + (n - 0.5) * 0.9);
        road *= step(vWP.z, 33.6) + step(42.5, vWP.z);
        float ditch = smoothstep(-0.25, -0.9, vWP.y);
        // 車轍：兩條被輪子壓實的溝；中間是人畜踩出來的淺色帶
        float rut = exp(-pow((abs(vWP.x) - 0.82) / 0.16, 2.0)) * road;
        float mid = exp(-pow(vWP.x / 0.45, 2.0)) * road;
        vec3 cR = texture2D(tRd, uR).rgb, cG = texture2D(tGd, uG).rgb, cD = texture2D(tDd, uD).rgb;
        vec3 cR2 = texture2D(tRd, uR * 0.37 + 0.3).rgb;
        cR = mix(cR, cR2, 0.35) * vec3(1.04, 1.0, 0.94);
        cR *= 1.0 - 0.18 * rut; cR = mix(cR, cR * 1.12, mid * 0.6);
        // 路肩上的裸土塊
        float bare = smoothstep(0.55, 0.7, n2) * (1.0 - road);
        cG = mix(cG, cR * 0.92, bare * 0.8);
        vec3 nR = texture2D(tRn, uR).xyz * 2.0 - 1.0, nG = texture2D(tGn, uG).xyz * 2.0 - 1.0, nD = texture2D(tDn, uD).xyz * 2.0 - 1.0;
        nR.xy *= 1.0 - 0.7 * rut;     // 壓實的車轍較平
        float rR = texture2D(tRr, uR).r, rG = texture2D(tGr, uG).r, rD = texture2D(tDr, uD).r;
        rR = mix(rR, rR * 0.82, rut);
        gCol = mix(mix(cG, cR, road), cD, ditch);
        gNrm = normalize(mix(mix(nG, nR, road), nD, ditch));
        gRgh = mix(mix(rG, rR, road), rD, ditch);
      }
    ` + sh.fragmentShader
      .replace('#include <map_fragment>', 'groundSample();\n diffuseColor.rgb *= gCol;')
      .replace('#include <roughnessmap_fragment>', `float roughnessFactor = roughness * gRgh;
        float dFade = ${FADE_EXPR};
        roughnessFactor = mix(roughnessFactor, max(roughnessFactor, 0.92), dFade);`)
      .replace('#include <normal_fragment_maps>', `{
        vec3 Nw = normalize(vWN), Tw = normalize(vec3(1.0, 0.0, 0.0) - Nw * Nw.x), Bw = cross(Tw, Nw);
        vec3 tn = gNrm; tn.xy *= 1.0 - 0.85 * dFade;
        vec3 nw = normalize(Tw * tn.x + Bw * tn.y + Nw * tn.z);
        normal = normalize((viewMatrix * vec4(nw, 0.0)).xyz);
      }`);
    contact(sh);
  };
  m.customProgramCacheKey = () => 'groundPBR';
  return m;
}
