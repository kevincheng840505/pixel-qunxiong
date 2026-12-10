# 設色山水地形烘焙：讀 tools/export_geo.mjs 的取樣，輸出
#   img/map/height.png   地形高度（RG 兩通道 16 位元，每單位 2 格）
#   img/map/shanshui.webp 設色山水底色（每單位 6 像素，2880×1800）
# 用法：node tools/export_geo.mjs build/geo 4 && python3 tools/bake_shanshui.py build/geo img/map
import json, math, sys
import numpy as np
from PIL import Image, ImageDraw, ImageFilter

SRC, OUT = sys.argv[1], sys.argv[2]
M = json.load(open(f'{SRC}/meta.json'))
N, nx, ny, BI = M['N'], M['nx'], M['ny'], M['BI']
E = np.fromfile(f'{SRC}/elev.f32', np.float32).reshape(ny, nx)
B = np.fromfile(f'{SRC}/biome.u8', np.uint8).reshape(ny, nx)
SEA = np.fromfile(f'{SRC}/sea.u8', np.uint8).reshape(ny, nx).astype(np.float32)
bi = {n: i for i, n in enumerate(BI)}

def blur(a, r):
    if r <= 0: return a
    k = np.ones(2 * r + 1, np.float32) / (2 * r + 1)
    a = np.apply_along_axis(lambda m: np.convolve(np.pad(m, r, mode='edge'), k, 'valid'), 0, a)
    return np.apply_along_axis(lambda m: np.convolve(np.pad(m, r, mode='edge'), k, 'valid'), 1, a)

def noise_at(f, seed, X, Y):
    """平滑值雜訊；X, Y 以格為單位，f 為格點間距"""
    g = np.random.default_rng(seed).random((int(Y.max() / f) + 4, int(X.max() / f) + 4)).astype(np.float32)
    X = np.clip(X / f + 1, 0, g.shape[1] - 2.001); Y = np.clip(Y / f + 1, 0, g.shape[0] - 2.001)
    i = X.astype(np.int32); j = Y.astype(np.int32); u = X - i; v = Y - j
    u = u * u * (3 - 2 * u); v = v * v * (3 - 2 * v)
    return (g[j, i] * (1 - u) + g[j, i + 1] * u) * (1 - v) + (g[j + 1, i] * (1 - u) + g[j + 1, i + 1] * u) * v

YY, XX = np.mgrid[0:ny, 0:nx].astype(np.float32)
vn = lambda f, s: noise_at(f, s, XX, YY)

# ---------- 河湖遮罩 ----------
def river_mask(n, w, h, extra=0.0):
    im = Image.new('L', (w, h), 0); d = ImageDraw.Draw(im)
    for r in M['rivers']:
        pts = [(x * n, y * n) for x, y in r['pts']]
        d.line(pts, fill=255, width=max(1, int(round((r['w'] * 0.22 + 0.44 + extra) * n))), joint='curve')
    for L in M['lakes']:
        d.ellipse([(L['x'] - L['rx']) * n, (L['y'] - L['ry']) * n, (L['x'] + L['rx']) * n, (L['y'] + L['ry']) * n], fill=255)
    return np.asarray(im, np.float32) / 255
RV = blur(river_mask(N, nx, ny), 1)

# ---------- 高度：山脊多重分形＋座標扭曲＋熱侵蝕 ----------
H = 0.2 + 5.2 * np.maximum(0, E - 0.12) ** 1.3
wx = XX + (vn(60, 71) - .5) * 50; wy = YY + (vn(60, 73) - .5) * 50
rid = np.zeros_like(H); amp = 1.0; wgt = np.ones_like(H)
for f, sd in [(48, 1), (22, 2), (10, 3), (4.5, 4)]:
    n = noise_at(f, sd, wx, wy); r_ = (1 - np.abs(n * 2 - 1)) ** 2 * wgt
    wgt = np.clip(r_ * 1.6, 0, 1); rid += r_ * amp; amp *= 0.5
mount = np.clip((H - 0.35) / 2.2, 0, 1) ** 0.8
hills = np.clip(vn(40, 77) * 1.6 - 0.7, 0, 1) * (1 - mount)
H = H * (0.55 + 0.45 * (1 - mount)) + rid * mount * 4.2 + rid * hills * 0.6 + (vn(8, 9) - .5) * .25 * (0.2 + mount)
for _ in range(30):
    for dy, dx in [(0, 1), (1, 0), (0, -1), (-1, 0)]:
        d = H - np.roll(np.roll(H, dy, 0), dx, 1) - 0.5
        H = H - np.where(d > 0, d * 0.1, 0)
# 太高的山壓縮一下（西部高原）
H = np.where(H > 6, 6 + (H - 6) * 0.35, H).astype(np.float32)
# 河道下切、海岸平順入海
H = H - RV * np.clip(H - 0.05, 0, None) * 0.9 - RV * 0.35
sea = blur(SEA, 4) + (vn(14, 95) - .5) * 0.5 + (vn(4, 96) - .5) * 0.2; s = np.clip((sea - 0.3) / 0.4, 0, 1); s = s * s * (3 - 2 * s)
H = H + (-1.2 - H) * s
SEAS = s.astype(np.float32)
# 據點周圍整平（與已移除的 js/map3d.js 模型尺寸對應，見 docs/3d-map.md）
for c in M['cities']:
    ci, cj = int(round(c['x'] * N)), int(round(c['y'] * N)); R = int(7 * N)
    j0, j1, i0, i1 = max(0, cj - R), min(ny, cj + R + 1), max(0, ci - R), min(nx, ci + R + 1)
    d = np.hypot(XX[j0:j1, i0:i1] / N - c['x'], YY[j0:j1, i0:i1] / N - c['y'])
    # 整平半徑依模型大小（tools/blender_buildings.py：大城含護城河約 4.3、中城 3.5、小城 2.8）
    rf = {'大': 4.4, '中': 3.6, '小': 3.0}.get(c.get('size'), 3.0) if c['kind'] == 'city' else 2.8 if c['kind'] == 'port' else 1.6
    w = np.clip((rf + 1.8 - d) / 1.8, 0, 1); w = w * w * (3 - 2 * w)
    hc = max(0.22, float(H[cj, ci]))
    if c['kind'] == 'port': w = np.where(H[j0:j1, i0:i1] < 0, 0, w)
    H[j0:j1, i0:i1] += (hc - H[j0:j1, i0:i1]) * w

# 高度圖：每單位 2 格，16 位元編碼在 R、G
H = H.astype(np.float32)
HN = 2; hs = Image.fromarray(H, 'F').resize((M['W'] * HN + 1, M['H'] * HN + 1), Image.BILINEAR)
ha = np.asarray(hs, np.float32); v = np.clip((ha + 2) / 14 * 65535, 0, 65535).astype(np.uint32)
Image.fromarray(np.stack([(v >> 8).astype(np.uint8), (v & 255).astype(np.uint8), np.zeros_like(v, np.uint8)], -1), 'RGB').save(f'{OUT}/height.png', optimize=True)

# ---------- 設色：每單位 6 像素 ----------
K = 6; W2, H2 = M['W'] * K, M['H'] * K
up = lambda a: np.asarray(Image.fromarray(a.astype(np.float32), 'F').resize((W2, H2), Image.BICUBIC), np.float32)
Hc = up(H); Bc = np.asarray(Image.fromarray(B).resize((W2, H2), Image.NEAREST))
RVc = np.clip(blur(river_mask(K, W2, H2, 0.5), 2), 0, 1); SEAc = np.clip(up(SEAS), 0, 1)
Y2, X2 = np.mgrid[0:H2, 0:W2].astype(np.float32)
vk = lambda f, s: noise_at(f, s, X2, Y2)        # f 以 6 倍像素為單位
Hc = Hc + (vk(5, 91) - .5) * 0.12 * np.clip(Hc / 2, 0, 1)   # 細部起伏，只影響光影
gy, gx = np.gradient(Hc * K)
slope = np.clip(np.hypot(gx, gy) / 1.2, 0, 1)
# 西北來光的山體明暗
lx, ly, lz = -0.62, -0.52, 0.58; nz = 1 / np.sqrt(gx * gx + gy * gy + 1)
shade = np.clip((-gx * lx - gy * ly + lz) * nz, 0, 1)
ao = np.clip((blur(Hc, 9) - Hc) * 0.8, 0, 0.5)
curv = Hc - blur(Hc, 4)

paper = np.array([0.88, 0.83, 0.70]); ochre = np.array([0.74, 0.60, 0.42]); green = np.array([0.56, 0.67, 0.55])
blue = np.array([0.5, 0.62, 0.66]); ink = np.array([0.16, 0.15, 0.14])
hn = np.clip(Hc / 6.0, 0, 1)[..., None]
t = np.clip((hn - 0.1) * 5, 0, 1) * 0.7 * np.clip(slope * 3, 0.3, 1)[..., None]; base = paper * (1 - t) + ochre * t
m1 = np.clip((hn - 0.22) / 0.25, 0, 1); base = base * (1 - m1) + green * m1
m2 = np.clip((hn - 0.5) / 0.35, 0, 1) * 0.85; base = base * (1 - m2) + blue * m2
low = (hn < 0.12)
flat = np.isin(Bc, [bi['plain'], bi['paddy'], bi['steppe']])[..., None] & low
fl = paper * 0.92 + np.array([-0.07, -0.01, -0.05]) * np.clip(vk(60, 81) * 1.6 - 0.4, 0, 1)[..., None] + np.array([0.0, -0.02, -0.04]) * vk(18, 82)[..., None]
base = np.where(flat, fl, base)
paddy = np.isin(Bc, [bi['paddy']])[..., None] & low
base = np.where(paddy, base * 0.85 + green * 0.15, base)
dry = np.isin(Bc, [bi['desert'], bi['loess']])[..., None]
base = np.where(dry, base * 0.8 + ochre * 0.2 * np.array([1.05, 1.0, 0.9]), base)
fo = np.isin(Bc, [bi['forest'], bi['jungle']])[..., None]; base = np.where(fo, base * 0.72 + green * 0.28, base)
marsh = np.isin(Bc, [bi['marsh']])[..., None]; base = np.where(marsh, base * 0.8 + np.array([0.55, 0.64, 0.58]) * 0.2, base)
C = base * (0.9 + 0.12 * vk(15, 83)[..., None] + 0.06 * vk(3.6, 85)[..., None])
# 田畦：平地上淡淡的方格
fx_ = (X2 / (K * 0.9) + vk(30, 87) * 3) % 1; fy_ = (Y2 / (K * 0.7) + vk(30, 89) * 3) % 1
plot = ((np.minimum(fx_, 1 - fx_) < 0.04) | (np.minimum(fy_, 1 - fy_) < 0.05)) & (vk(20, 88) > 0.45)
C = np.where((plot[..., None] & flat), C * 0.93, C)
# 皴法：沿坡向拉長的墨紋
st = noise_at(1.2 * K / 4, 55, X2 / 1.0 + gx * 18, Y2 / 4.0 + gy * 18)
cun = np.clip(st - 0.3, 0, 1)[..., None] * np.clip(slope * 1.6, 0, 1)[..., None]
C = C * (1 - cun * 0.75) + ink * cun * 0.75
C = C * (0.8 + 0.3 * shade[..., None] ** 0.8)
C = C * (1 - np.clip(ao * 1.1, 0, 0.4)[..., None])
ridge = np.clip(-curv * 1.6, 0, 1)[..., None] * np.clip(slope * 2, 0, 1)[..., None]; C = C * (1 - ridge * 0.35)
# 水：淡石青，河岸描一道淡墨
wm = np.clip(np.maximum(RVc, SEAc), 0, 1)[..., None]
C = C * (1 - wm) + np.where(SEAc[..., None] > 0.5, np.array([0.62, 0.70, 0.70]), np.array([0.46, 0.6, 0.64])) * wm
edge = np.clip(RVc * 4 - 0.3, 0, 1) * np.clip(1 - RVc * 1.6, 0, 1) * (1 - SEAc); C = C * (1 - edge[..., None] * 0.35)
# 紙紋
C = C * (0.96 + 0.05 * np.random.default_rng(7).random((H2, W2, 1)))
img = Image.fromarray((np.clip(C, 0, 1) * 255).astype(np.uint8), 'RGB').filter(ImageFilter.GaussianBlur(0.5))
img.save(f'{OUT}/shanshui.webp', quality=86, method=6)
print('baked', H.min(), H.max(), img.size)
