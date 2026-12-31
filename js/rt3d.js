// 即時會戰的 3D 士兵：Blender 做的寫實模型（tools/rt3d/），動作烘成頂點動畫貼圖（VAT）。
// 一個兵種一次繪製呼叫：每個兵只送位置、朝向、動作格數，骨架動畫在顯卡上播。
import * as THREE from './vendor/three.module.min.js';

const loadTex = (url, srgb) => new Promise((ok, ng) => new THREE.TextureLoader().load(url, t => {
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4; ok(t);
}, undefined, ng));
const bin = url => fetch(url).then(r => { if (!r.ok) throw new Error(url); return r.arrayBuffer(); });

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
// 載入一個兵種：近景模型（<name>-*）、遠景減面模型（<name>1-*，各有自己的貼圖）。
// farOnly（手機）：只載減面模型，近景也用它，省下載量與顯卡
// name 可寫成 'gen:cav'：貼圖用 gen、模型與動作借用 cav（主將只換馬色，不必再下載一份）
const GEO = new Map();
const geoOnce = B => { if (!GEO.has(B)) GEO.set(B, loadGeo(B).catch(e => { GEO.delete(B); throw e; })); return GEO.get(B); };
export async function loadUnit(name, farOnly = false) {
  const [tn, gn = tn] = name.split(':');
  const tex = B => Promise.all([loadTex(B + 'albedo.webp', true), loadTex(B + 'normal.webp'), loadTex(B + 'orm.webp')]).then(([map, normalMap, orm]) => ({ map, normalMap, orm }));
  const near = sfx => Promise.all([geoOnce(`img/rt3d/${gn}${sfx}-`), tex(`img/rt3d/${tn}${sfx}-`)]).then(([g, t]) => ({ ...g, ...t }));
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
vec3 vatPos(uvec4 t){ return uLo + vec3(t.xyz) / 65535.0 * uSpan; }
vec3 vatNrm(uvec4 t){ vec2 e = vec2(float(t.w >> 8u), float(t.w & 255u)) / 255.0 * 2.0 - 1.0; vec3 n = vec3(e, 1.0 - abs(e.x) - abs(e.y));
  if (n.z < 0.0) n.xy = (1.0 - abs(n.yx)) * vec2(n.x >= 0.0 ? 1.0 : -1.0, n.y >= 0.0 ? 1.0 : -1.0); return normalize(n); }
vec3 rotY(vec3 p, float a){ float c = cos(a), s = sin(a); return vec3(p.x * c + p.z * s, p.y, -p.x * s + p.z * c); }
`;

// 一群同兵種的士兵
export class Crowd {
  constructor(scene, U, max) {
    this.U = U; this.max = max; this.n = 0;
    const g = new THREE.InstancedBufferGeometry();
    g.setIndex(new THREE.BufferAttribute(U.idx, 1));
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(U.uv.length / 2 * 3), 3));
    g.setAttribute('uv', new THREE.BufferAttribute(U.uv, 2));
    g.setAttribute('vid', new THREE.BufferAttribute(U.vid, 1));
    const ia = (k, n) => { const a = new THREE.InstancedBufferAttribute(new Float32Array(max * n), n); a.setUsage(THREE.DynamicDrawUsage); g.setAttribute(k, a); return a; };
    this.xf = ia('iXf', 4); this.an = ia('iAnim', 4); this.dk = ia('iDark', 1);
    g.instanceCount = 0; this.geo = g;
    const m = new THREE.MeshStandardMaterial({
      map: U.map, normalMap: U.normalMap, aoMap: U.orm, roughnessMap: U.orm, metalnessMap: U.orm,
      roughness: 1, metalness: 0.65, aoMapIntensity: 1, envMapIntensity: 1.6, color: 0xf2eee8, side: THREE.DoubleSide,
    });
    m.onBeforeCompile = sh => {
      const lo = U.meta.lo, hi = U.meta.hi;
      Object.assign(sh.uniforms, { uVat: { value: U.tv }, uLo: { value: new THREE.Vector3(...lo) }, uSpan: { value: new THREE.Vector3(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]) } });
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
    this.mesh = new THREE.Mesh(g, m); this.mesh.frustumCulled = false;
    scene.add(this.mesh);
  }
  begin() { this.n = 0; }
  // clip：idle/walk/run/attack/death；ph：迴圈動作的相位（0–1 一圈），單次動作的進度（0–1）
  add(x, y, z, yaw, sc, clip, ph, dark = 1) {
    if (this.n >= this.max) return;
    const c = this.U.meta.clips[clip], i = this.n++;
    let f = ph * (c.loop ? c.n : c.n - 1);
    if (c.loop) f -= Math.floor(f / c.n) * c.n; else f = Math.max(0, Math.min(c.n - 1, f));
    const a = Math.floor(f), b = c.loop ? (a + 1) % c.n : Math.min(c.n - 1, a + 1);
    this.xf.setXYZW(i, x, y, z, yaw);
    this.an.setXYZW(i, c.row + a, c.row + b, f - a, sc);
    this.dk.setX(i, dark);
  }
  end() {
    this.geo.instanceCount = this.n;
    for (const a of [this.xf, this.an, this.dk]) { a.needsUpdate = true; }
  }
  dispose() { this.mesh.removeFromParent(); this.geo.dispose(); this.mesh.material.dispose(); }
}
// 動作片段的長度（秒）
export const clipSec = (U, clip) => { const c = U.meta.clips[clip]; return c.n / c.fps; };
