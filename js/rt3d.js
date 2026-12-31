// 即時會戰的 3D 士兵：Blender 做的寫實模型（tools/rt3d/），動作烘成頂點動畫貼圖（VAT）。
// 一個兵種一次繪製呼叫：每個兵只送位置、朝向、動作格數，骨架動畫在顯卡上播。
import * as THREE from './vendor/three.module.min.js';

const loadTex = (url, srgb) => new Promise((ok, ng) => new THREE.TextureLoader().load(url, t => {
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4; ok(t);
}, undefined, ng));
const bin = url => fetch(url).then(r => { if (!r.ok) throw new Error(url); return r.arrayBuffer(); });

// 一組幾何與頂點動畫：img/rt3d/<base>-{meta.json,mesh.bin,vat-pos.bin,vat-nrm.bin}
async function loadGeo(B) {
  const meta = await fetch(B + 'meta.json').then(r => { if (!r.ok) throw new Error(B); return r.json(); });
  const [mesh, pos, nrm] = await Promise.all([bin(B + 'mesh.bin'), bin(B + 'vat-pos.bin'), bin(B + 'vat-nrm.bin')]);
  const nv = meta.nvert, uv = new Float32Array(mesh, 0, nv * 2), vid = new Float32Array(mesh, nv * 8, nv);
  const idx = meta.idx32 ? new Uint32Array(mesh, nv * 12, meta.nidx) : new Uint16Array(mesh, nv * 12, meta.nidx);
  const H = meta.frames * meta.rpf;
  const tp = new THREE.DataTexture(new Uint16Array(pos), meta.w, H, THREE.RGBAFormat, THREE.HalfFloatType);
  const tn = new THREE.DataTexture(new Uint8Array(nrm), meta.w, H, THREE.RGBAFormat, THREE.UnsignedByteType);
  for (const t of [tp, tn]) { t.magFilter = t.minFilter = THREE.NearestFilter; t.generateMipmaps = false; t.needsUpdate = true; }
  return { meta, uv, vid, idx, tp, tn };
}
// 載入一個兵種：近景模型、遠景減面模型（ji1-*，可缺）、共用一套貼圖
export async function loadUnit(name) {
  const B = `img/rt3d/${name}-`;
  const [g0, g1, map, normalMap, orm] = await Promise.all([
    loadGeo(B), loadGeo(`img/rt3d/${name}1-`).catch(() => null),
    loadTex(B + 'albedo.webp', true), loadTex(B + 'normal.webp'), loadTex(B + 'orm.webp')]);
  const tex = { map, normalMap, orm };
  return { ...g0, ...tex, lod1: g1 && { ...g1, ...tex } };
}

const VS_HEAD = `
attribute float vid; attribute vec4 iXf; attribute vec4 iAnim; attribute float iDark;
uniform sampler2D uVatP; uniform sampler2D uVatN; uniform int uW; uniform int uRPF;
varying float vDark;
vec3 vatGet(sampler2D t, float fr){ int v = int(vid + 0.5); int f = int(fr + 0.5); return texelFetch(t, ivec2(v - (v / uW) * uW, f * uRPF + v / uW), 0).xyz; }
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
      Object.assign(sh.uniforms, { uVatP: { value: U.tp }, uVatN: { value: U.tn }, uW: { value: U.meta.w }, uRPF: { value: U.meta.rpf } });
      sh.vertexShader = VS_HEAD + sh.vertexShader
        .replace('#include <beginnormal_vertex>', `
          float vYaw = 1.5707963 - iXf.w;
          vec3 objectNormal = rotY(normalize(mix(vatGet(uVatN, iAnim.x), vatGet(uVatN, iAnim.y), iAnim.z) * 2.0 - 1.0), vYaw);
          vec3 vatP = rotY(mix(vatGet(uVatP, iAnim.x), vatGet(uVatP, iAnim.y), iAnim.z), vYaw) * iAnim.w + iXf.xyz;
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
