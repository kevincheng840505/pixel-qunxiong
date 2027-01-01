// 即時會戰的 3D 士兵：Blender 做的模型（tools/rt3d/），動作烘成頂點動畫貼圖（VAT）。
// 一個兵種一次繪製呼叫：每個兵只送位置、朝向、動作格數、陣營色，骨架動畫在顯卡上播。
// 兩種畫法：
//   寫實（示範模式 demo.html 用）：albedo／normal／ORM 三張烘焙貼圖＋PBR
//   無雙風（即時會戰用，style 'toon'）：一張 <n>-toon.webp 色塊貼圖（A 通道是材質代碼：陣營布、鐵甲）＋分階明暗＋輪廓光，
//     <n>-sty.bin 讓肩甲、兵器桿、馬鎧沿法線加粗（tools/rt3d/stylize.py 產生，模型本身沒有重烘）
import * as THREE from './vendor/three.module.min.js';

const loadTex = (url, srgb) => new Promise((ok, ng) => new THREE.TextureLoader().load(url, t => {
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4; ok(t);
}, undefined, ng));
const bin = url => fetch(url).then(r => { if (!r.ok) throw new Error(url); return r.arrayBuffer(); });
const json = url => fetch(url).then(r => { if (!r.ok) throw new Error(url); return r.json(); });

// 一組幾何與頂點動畫：img/rt3d/<base>-{meta.json,mesh.bin,vat.bin}
// vat.bin：每格一列、每頂點一格 RGBA16UI；RGB＝位置（量化到包圍盒 lo–hi），A＝法線八面體編碼（各 8 位元）
async function loadGeo(B) {
  const meta = await fetch(B + 'meta.json').then(r => { if (!r.ok) throw new Error(B); return r.json(); });
  const [mesh, vat] = await Promise.all([bin(B + 'mesh.bin'), bin(B + 'vat.bin')]);
  const nv = meta.nvert, uv = new Float32Array(mesh, 0, nv * 2), vid = new Float32Array(mesh, nv * 8, nv);
  const idx = meta.idx32 ? new Uint32Array(mesh, nv * 12, meta.nidx) : new Uint16Array(mesh, nv * 12, meta.nidx);
  const tv = new THREE.DataTexture(new Uint16Array(vat), meta.w, meta.frames, THREE.RGBAIntegerFormat, THREE.UnsignedShortType);
  tv.internalFormat = 'RGBA16UI'; tv.magFilter = tv.minFilter = THREE.NearestFilter; tv.generateMipmaps = false; tv.needsUpdate = true;
  return { meta, uv, vid, idx, tv };
}
// 無雙風的附加資料：每頂點加粗量、主將盔纓與披風的掛點
// sty.bin：前半每頂點加粗量、後半每頂點頭部權重（各 1 byte）
const loadSty = B => Promise.all([bin(B + 'sty.bin'), json(B + 'sty.json')]).then(([b, j]) => {
  const n = b.byteLength / 2;
  return { ...j, scale: j.infl, infl: new Uint8Array(b, 0, n), head: new Uint8Array(b, n, n) };
});
// 載入一個兵種：近景模型（<name>-*）、遠景減面模型（<name>1-*，各有自己的貼圖）。
// farOnly（手機）：只載減面模型，近景也用它，省下載量與顯卡
// name 可寫成 'gen:cav'：貼圖用 gen、模型與動作借用 cav（主將只換馬色，不必再下載一份）
const GEO = new Map();
const geoOnce = B => { if (!GEO.has(B)) GEO.set(B, loadGeo(B).catch(e => { GEO.delete(B); throw e; })); return GEO.get(B); };
export async function loadUnit(name, farOnly = false, style = 'pbr') {
  const [tn, gn = tn] = name.split(':');
  const toon = style === 'toon';
  const tex = toon ? B => loadTex(B + 'toon.webp', true).then(map => ({ map, toon: true }))
    : B => Promise.all([loadTex(B + 'albedo.webp', true), loadTex(B + 'normal.webp'), loadTex(B + 'orm.webp')]).then(([map, normalMap, orm]) => ({ map, normalMap, orm }));
  const near = sfx => Promise.all([geoOnce(`img/rt3d/${gn}${sfx}-`), tex(`img/rt3d/${tn}${sfx}-`), toon ? loadSty(`img/rt3d/${gn}${sfx}-`) : null])
    .then(([g, t, sty]) => ({ ...g, ...t, sty }));
  const [u0, u1] = await Promise.all([farOnly ? null : near(''), near('1').catch(e => { if (farOnly) throw e; return null; })]);
  if (!u0) return { ...u1, lod1: null };
  return { ...u0, lod1: u1 };
}

const VS_HEAD = `
precision highp usampler2D;
attribute float vid; attribute vec4 iXf; attribute vec4 iAnim; attribute float iDark;
uniform usampler2D uVat; uniform vec3 uLo; uniform vec3 uSpan;
varying float vDark;
uvec4 vatAt(float fr){ return texelFetch(uVat, ivec2(int(vid + 0.5), int(fr + 0.5)), 0); }
uvec4 vatAtV(float v, float fr){ return texelFetch(uVat, ivec2(int(v + 0.5), int(fr + 0.5)), 0); }
vec3 vatPos(uvec4 t){ return uLo + vec3(t.xyz) / 65535.0 * uSpan; }
vec3 vatNrm(uvec4 t){ vec2 e = vec2(float(t.w >> 8u), float(t.w & 255u)) / 255.0 * 2.0 - 1.0; vec3 n = vec3(e, 1.0 - abs(e.x) - abs(e.y));
  if (n.z < 0.0) n.xy = (1.0 - abs(n.yx)) * vec2(n.x >= 0.0 ? 1.0 : -1.0, n.y >= 0.0 ? 1.0 : -1.0); return normalize(n); }
vec3 rotY(vec3 p, float a){ float c = cos(a), s = sin(a); return vec3(p.x * c + p.z * s, p.y, -p.x * s + p.z * c); }
`;

// 分階明暗：背光、半明、受光三階（無雙風）
let GRAD = null;
const gradMap = () => {
  if (!GRAD) { GRAD = new THREE.DataTexture(new Uint8Array([118, 196, 255]), 3, 1, THREE.RedFormat); GRAD.magFilter = GRAD.minFilter = THREE.NearestFilter; GRAD.needsUpdate = true; }
  return GRAD;
};
// 無雙風片段著色器：貼圖 A 通道解碼（陣營主色布／深色布／鐵甲）、陣亡淡出（網點）、輪廓光、鐵甲亮點
const TOON_MAP = `
  vec4 tx = texture2D(map, vMapUv);
  if (vTeam.a < 0.999) { float hh = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))); if (hh > vTeam.a) discard; }
  // A 通道：1.0 其他、0.84 鐵甲、0.69 陣營深色布、0.53 陣營主色布（見 tools/rt3d/stylize.py）
  float wMain = 1.0 - smoothstep(0.57, 0.63, tx.a);
  float wDark = smoothstep(0.6, 0.65, tx.a) * (1.0 - smoothstep(0.73, 0.78, tx.a));
  float wMet = smoothstep(0.78, 0.82, tx.a) * (1.0 - smoothstep(0.89, 0.93, tx.a));
  vec3 tcol = tx.rgb * mix(vec3(1.0), vTeam.rgb, wMain) * mix(vec3(1.0), vTeam.rgb * 0.45 + 0.03, wDark);
  diffuseColor.rgb *= tcol * vDark;`;
const TOON_LIGHT = `
  vec3 vdir = normalize(vViewPosition);
  float rimK = smoothstep(0.58, 0.92, 1.0 - clamp(dot(normal, vdir), 0.0, 1.0));
  outgoingLight += uRim * rimK * (0.4 + 0.6 * diffuseColor.rgb);
  #if NUM_DIR_LIGHTS > 0
    float spK = pow(max(dot(normal, normalize(directionalLights[0].direction + vdir)), 0.0), 36.0);
    outgoingLight += wMet * smoothstep(0.3, 0.45, spK) * 0.6 * directionalLights[0].color;
  #endif
  #include <opaque_fragment>`;
// 頭身比：以頸根（uNeck 頂點，跟著動作走）為中心把頭、頭盔縮成 uHead 倍
const HEAD_FN = `vec3 headScale(vec3 p, float w){ if (w <= 0.0 || uHead == 1.0) return p;
  vec3 nk = mix(vatPos(vatAtV(uNeck, iAnim.x)), vatPos(vatAtV(uNeck, iAnim.y)), iAnim.z); return nk + (p - nk) * mix(1.0, uHead, w); }
`;
function toonMaterial(map, extra = {}) {
  const m = new THREE.MeshToonMaterial({ map, gradientMap: gradMap(), side: THREE.DoubleSide, ...extra });
  m.userData.rim = { value: new THREE.Color('#ffe6c0').multiplyScalar(0.55) };
  return m;
}
const toonFrag = (sh, rim, mapCode = TOON_MAP) => {
  sh.uniforms.uRim = rim;
  sh.fragmentShader = 'varying float vDark; varying vec4 vTeam; uniform vec3 uRim;\n' + sh.fragmentShader
    .replace('#include <map_fragment>', mapCode)
    .replace('#include <opaque_fragment>', TOON_LIGHT);
};

// 一群同兵種的士兵
export class Crowd {
  constructor(scene, U, max) {
    this.U = U; this.max = max; this.n = 0; this.toon = !!U.toon; this.gear = [];
    const g = new THREE.InstancedBufferGeometry();
    g.setIndex(new THREE.BufferAttribute(U.idx, 1));
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(U.uv.length / 2 * 3), 3));
    g.setAttribute('uv', new THREE.BufferAttribute(U.uv, 2));
    g.setAttribute('vid', new THREE.BufferAttribute(U.vid, 1));
    const ia = (k, n) => { const a = new THREE.InstancedBufferAttribute(new Float32Array(max * n), n); a.setUsage(THREE.DynamicDrawUsage); g.setAttribute(k, a); return a; };
    this.xf = ia('iXf', 4); this.an = ia('iAnim', 4); this.dk = ia('iDark', 1); this.tm = ia('iTeam', 4);
    g.instanceCount = 0; this.geo = g;
    const lo = U.meta.lo, hi = U.meta.hi;
    const vatU = { uVat: { value: U.tv }, uLo: { value: new THREE.Vector3(...lo) }, uSpan: { value: new THREE.Vector3(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]) } };
    this.vatU = vatU;
    let m;
    if (this.toon) {
      const ok = U.sty && U.sty.infl && U.sty.infl.length === U.vid.length;
      g.setAttribute('aInfl', new THREE.BufferAttribute(ok ? U.sty.infl : new Uint8Array(U.vid.length), 1, true));
      g.setAttribute('aHead', new THREE.BufferAttribute(ok ? U.sty.head : new Uint8Array(U.vid.length), 1, true));
      Object.assign(vatU, { uHead: { value: ok && U.sty.headScale || 1 }, uNeck: { value: ok && U.sty.neck != null ? U.sty.neck : 0 } });
      m = toonMaterial(U.map);
      m.onBeforeCompile = sh => {
        Object.assign(sh.uniforms, vatU, { uInfl: { value: U.sty ? U.sty.scale || 0 : 0 } });
        sh.vertexShader = VS_HEAD + 'attribute vec4 iTeam; attribute float aInfl; attribute float aHead; uniform float uInfl; uniform float uHead; uniform float uNeck; varying vec4 vTeam;\n' + HEAD_FN + sh.vertexShader
          .replace('#include <beginnormal_vertex>', `
            float vYaw = 1.5707963 - iXf.w;
            uvec4 tA = vatAt(iAnim.x), tB = vatAt(iAnim.y);
            vec3 nLoc = normalize(mix(vatNrm(tA), vatNrm(tB), iAnim.z));
            vec3 objectNormal = rotY(nLoc, vYaw);
            vec3 pLoc = headScale(mix(vatPos(tA), vatPos(tB), iAnim.z) + nLoc * aInfl * uInfl, aHead);
            vec3 vatP = rotY(pLoc, vYaw) * iAnim.w + iXf.xyz;
            vDark = iDark; vTeam = iTeam;`)
          .replace('#include <begin_vertex>', 'vec3 transformed = vatP;');
        toonFrag(sh, m.userData.rim);
      };
      m.customProgramCacheKey = () => 'rt3d-toon';
    } else {
      m = new THREE.MeshStandardMaterial({
        map: U.map, normalMap: U.normalMap, aoMap: U.orm, roughnessMap: U.orm, metalnessMap: U.orm,
        roughness: 1, metalness: 0.65, aoMapIntensity: 1, envMapIntensity: 1.6, color: 0xf2eee8, side: THREE.DoubleSide,
      });
      m.onBeforeCompile = sh => {
        Object.assign(sh.uniforms, vatU);
        sh.vertexShader = VS_HEAD + sh.vertexShader
          .replace('#include <beginnormal_vertex>', `
            float vYaw = 1.5707963 - iXf.w;
            uvec4 tA = vatAt(iAnim.x), tB = vatAt(iAnim.y);
            vec3 objectNormal = rotY(normalize(mix(vatNrm(tA), vatNrm(tB), iAnim.z)), vYaw);
            vec3 vatP = rotY(mix(vatPos(tA), vatPos(tB), iAnim.z), vYaw) * iAnim.w + iXf.xyz;
            vDark = iDark;`)
          .replace('#include <begin_vertex>', 'vec3 transformed = vatP;');
        sh.fragmentShader = 'varying float vDark;\n' + sh.fragmentShader
          .replace('#include <color_fragment>', '#include <color_fragment>\n diffuseColor.rgb *= vDark;');
      };
    }
    this.mesh = new THREE.Mesh(g, m); this.mesh.frustumCulled = false;
    scene.add(this.mesh);
  }
  // 主將的附加裝備（盔纓、披風）：頂點跟著模型上的掛點走，和本體共用每個兵的位置與動作
  addGear(scene, geo) {
    if (!this.toon) return;
    const g = new THREE.InstancedBufferGeometry();
    g.index = geo.index;
    for (const k in geo.attributes) g.setAttribute(k, geo.attributes[k]);
    for (const [k, a] of [['iXf', this.xf], ['iAnim', this.an], ['iDark', this.dk], ['iTeam', this.tm]]) g.setAttribute(k, a);
    g.instanceCount = 0;
    const m = toonMaterial(null, { vertexColors: true });
    const time = this.time || (this.time = { value: 0 });
    m.onBeforeCompile = sh => {
      Object.assign(sh.uniforms, this.vatU, { uTime: time });
      sh.vertexShader = VS_HEAD + 'attribute vec4 iTeam; attribute vec3 aAnc; attribute float aFlex; attribute float aTeamW; attribute float aHeadW; uniform float uTime; uniform float uHead; uniform float uNeck; varying vec4 vTeam; varying float vTeamW;\n'
        + HEAD_FN + sh.vertexShader
        .replace('#include <beginnormal_vertex>', `
          float vYaw = 1.5707963 - iXf.w;
          vec3 pA = mix(vatPos(vatAtV(aAnc.x, iAnim.x)), vatPos(vatAtV(aAnc.x, iAnim.y)), iAnim.z);
          vec3 pB = mix(vatPos(vatAtV(aAnc.y, iAnim.x)), vatPos(vatAtV(aAnc.y, iAnim.y)), iAnim.z);
          float sw = sin(uTime * 3.1 + iXf.x * 0.7 + position.y * 2.0) * aFlex;
          vec3 off = position + vec3(sw * 0.05, 0.0, sw * 0.07);
          vec3 objectNormal = rotY(normal, vYaw);
          vec3 vatP = rotY(headScale(mix(pA, pB, aAnc.z), aHeadW) + off, vYaw) * iAnim.w + iXf.xyz;
          vDark = iDark; vTeam = iTeam; vTeamW = aTeamW;`)
        .replace('#include <begin_vertex>', 'vec3 transformed = vatP;');
      toonFrag(sh, m.userData.rim, `
        if (vTeam.a < 0.999) { float hh = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))); if (hh > vTeam.a) discard; }
        float wMet = 0.0;
        diffuseColor.rgb *= vDark;`);
      sh.fragmentShader = 'varying float vTeamW;\n' + sh.fragmentShader.replace('#include <color_fragment>', '#include <color_fragment>\n diffuseColor.rgb *= mix(vec3(1.0), vTeam.rgb, vTeamW);');
    };
    m.customProgramCacheKey = () => 'rt3d-gear';
    const mesh = new THREE.Mesh(g, m); mesh.frustumCulled = false; scene.add(mesh);
    this.gear.push({ g, mesh });
  }
  begin() { this.n = 0; }
  // clip：idle/walk/run/attack/death；ph：迴圈動作的相位（0–1 一圈），單次動作的進度（0–1）
  // team：陣營色（THREE.Color，線性）；fade：1 顯示、0 完全淡出（陣亡後）
  add(x, y, z, yaw, sc, clip, ph, dark = 1, team = null, fade = 1) {
    if (this.n >= this.max) return;
    const c = this.U.meta.clips[clip], i = this.n++;
    let f = ph * (c.loop ? c.n : c.n - 1);
    if (c.loop) f -= Math.floor(f / c.n) * c.n; else f = Math.max(0, Math.min(c.n - 1, f));
    const a = Math.floor(f), b = c.loop ? (a + 1) % c.n : Math.min(c.n - 1, a + 1);
    this.xf.setXYZW(i, x, y, z, yaw);
    this.an.setXYZW(i, c.row + a, c.row + b, f - a, sc);
    this.dk.setX(i, dark);
    if (team) this.tm.setXYZW(i, team.r, team.g, team.b, fade); else this.tm.setXYZW(i, 0.55, 0.09, 0.07, fade);
  }
  end(t = 0) {
    this.geo.instanceCount = this.n;
    for (const a of [this.xf, this.an, this.dk, this.tm]) { a.needsUpdate = true; }
    for (const G of this.gear) G.g.instanceCount = this.n;
    if (this.time) this.time.value = t;
  }
  dispose() {
    this.mesh.removeFromParent(); this.geo.dispose(); this.mesh.material.dispose();
    for (const G of this.gear) { G.mesh.removeFromParent(); G.g.dispose(); G.mesh.material.dispose(); }
  }
}
// 動作片段的長度（秒）
export const clipSec = (U, clip) => { const c = U.meta.clips[clip]; return c.n / c.fps; };

// 主將的盔纓與披風（模型座標，公尺×模型比例）：sty.json 記著掛點（頭頂、兩肩後）
// 盔纓：金色座＋往後飄的長纓（陣營色）；披風：兩肩之間往下、往後垂的一片布（陣營色，金邊）
export function heroGear(U) {
  const S = U.sty; if (!S || S.plume == null) return [];
  const out = [];
  {
    // 盔纓：沿一條往上再往後彎的曲線，截面是六角形，中間粗兩頭細
    const P = [], N = [], C = [], A = [], F = [], T = [], I = [];
    const seg = 8, rad = 6;
    // 從盔頂原有的小纓裡面長出來（-0.12），往上 0.55、往後彎 0.32
    const ctr = k => { const v = k / seg; return [0, -0.12 + v * 0.57, -v * v * 0.32]; };
    for (let k = 0; k <= seg; k++) {
      const v = k / seg, c = ctr(k), r = k === 0 ? 0.045 : 0.03 + Math.sin(Math.min(1, v * 1.1) * Math.PI) * 0.06;
      for (let j = 0; j < rad; j++) {
        const a = j / rad * Math.PI * 2, nx = Math.cos(a), nz = Math.sin(a);
        P.push(c[0] + nx * r, c[1], c[2] + nz * r); N.push(nx, 0.2, nz);
        const gold = k === 0; C.push(...(gold ? [1.0, 0.78, 0.3] : [1.25, 1.2, 1.2])); T.push(gold ? 0 : 1);
        A.push(S.plume, S.plume, 0); F.push(v * v * 0.8);
      }
    }
    for (let k = 0; k < seg; k++) for (let j = 0; j < rad; j++) { const a = k * rad + j, b = k * rad + (j + 1) % rad; I.push(a, b, a + rad, b, b + rad, a + rad); }
    out.push(gearGeo(P, N, C, A, F, T, I, 1));
  }
  if (S.capeL != null && S.capeR != null) {
    // 披風：上緣在兩肩之間，往下約 1 公尺、往後外擴成梯形；下緣一道金邊
    const P = [], N = [], C = [], A = [], F = [], T = [], I = [];
    const US = [0, 0.25, 0.5, 0.75, 1], VS = [0, 0.15, 0.3, 0.45, 0.6, 0.75, 0.88, 0.9, 1], L = 1.05, nu = US.length;
    for (const v of VS) for (const u of US) {
      P.push((u - 0.5) * (0.08 + v * 0.5), -v * L, -0.05 - v * 0.42 - Math.sin(u * Math.PI) * 0.06 * v); N.push(0, 0.35, -1);
      const edge = v > 0.89;
      C.push(...(edge ? [1.0, 0.78, 0.3] : [0.85, 0.85, 0.85])); T.push(edge ? 0 : 1);
      A.push(S.capeL, S.capeR, u); F.push(v * 1.1);
    }
    for (let k = 0; k < VS.length - 1; k++) for (let j = 0; j < nu - 1; j++) { const a = k * nu + j; I.push(a, a + nu, a + 1, a + 1, a + nu, a + nu + 1); }
    out.push(gearGeo(P, N, C, A, F, T, I));
  }
  return out;
}
function gearGeo(P, N, C, A, F, T, I, headW = 0) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(C, 3));
  g.setAttribute('aAnc', new THREE.Float32BufferAttribute(A, 3));
  g.setAttribute('aFlex', new THREE.Float32BufferAttribute(F, 1));
  g.setAttribute('aTeamW', new THREE.Float32BufferAttribute(T, 1));
  g.setAttribute('aHeadW', new THREE.Float32BufferAttribute(new Float32Array(T.length).fill(headW), 1));
  g.setIndex(I);
  g.computeVertexNormals();
  return g;
}
