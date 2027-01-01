# 即時會戰的「無雙風」貼圖：把寫實烘焙貼圖（albedo＋ORM）整理成乾淨的色塊，並標出要換成陣營色的布料。
# 不動模型與頂點動畫（沒有重烘 Blender），只讀 img/rt3d/<n>-{meta.json,mesh.bin,vat.bin,albedo.webp,orm.webp}，輸出：
#   <n>-toon.webp  RGBA：RGB＝乾淨底色；A＝材質代碼（255 其他、215 鐵甲、175 陣營深色布、135 陣營主色布）
#                  代碼都用高 alpha：WebP 會改掉全透明像素的 RGB，瀏覽器對低 alpha 也會損失 RGB 精度
#                  陣營布的 RGB 是明暗（灰階），遊戲裡乘上陣營色
#   <n>-sty.bin    每個網格頂點 2 byte（前半 nvert 個、後半 nvert 個）：
#                  沿法線加粗多少（0–255 → 0–INFL 公尺；肩甲、兵器桿、馬鎧）、頭部權重（0–255，遊戲裡以頸為中心縮小頭，拉長頭身比）
#   <n>-sty.json   加粗的比例尺、頸部樞紐頂點、主將盔纓與披風要掛在哪幾個頂點
# 用法（repo 根目錄）：python3 tools/rt3d/stylize.py ji ji1 dao dao1 nu nu1 cav cav1 gen gen1 ram ram1
# 依據休息姿勢（idle 第 0 格）的位置與網格的連通塊判斷部位：兵器（離身體遠、高過頭）、肩、馬身、馬鞍、頭頂。
import sys, json
import numpy as np
from PIL import Image, ImageFilter
from scipy import ndimage

D = 'img/rt3d/'
INFL = 0.064
A_PLAIN, A_MET, A_DARK, A_MAIN = 1.0, 215 / 255, 175 / 255, 135 / 255

def load(n):
    m = json.load(open(D + n + '-meta.json')); nv = m['nvert']
    mesh = np.fromfile(D + n + '-mesh.bin', np.uint8)
    uv = np.frombuffer(mesh[:nv * 8].tobytes(), np.float32).reshape(-1, 2)
    vid = np.frombuffer(mesh[nv * 8:nv * 12].tobytes(), np.float32).astype(int)
    isz = 4 if m['idx32'] else 2
    idx = np.frombuffer(mesh[nv * 12:nv * 12 + m['nidx'] * isz].tobytes(), np.uint32 if m['idx32'] else np.uint16).astype(int)
    vat = np.fromfile(D + n + '-vat.bin', '<u2').reshape(m['frames'], m['w'], 4)
    lo, hi = np.array(m['lo']), np.array(m['hi'])
    rest = lo + vat[m['clips']['idle']['row'], :, :3] / 65535 * (hi - lo)
    al = np.asarray(Image.open(D + n + '-albedo.webp').convert('RGB')).astype(np.float32) / 255
    orm = np.asarray(Image.open(D + n + '-orm.webp').convert('RGB')).astype(np.float32) / 255
    return m, uv, vid, idx, rest, al, orm

def components(nw, vid, idx):
    par = np.arange(nw)
    def f(a):
        while par[a] != a:
            par[a] = par[par[a]]; a = par[a]
        return a
    for a, b, c in vid[idx].reshape(-1, 3):
        ra = f(a); par[f(b)] = ra; par[f(c)] = ra
    return np.array([f(i) for i in range(nw)])

# 部位代碼
BODY, WEAPON, SHOULDER, HORSE, BARD, SADDLE, SHIELD, WOOD = range(8)

def regions(n, m, rest, root):
    """每個頂點動畫頂點（vid）的部位與加粗量"""
    nw = len(rest)
    reg = np.full(nw, BODY); infl = np.zeros(nw)
    if n.startswith('ram'):
        return np.full(nw, WOOD), infl, {}, np.zeros(nw)
    horse = np.ptp(rest[:, 2]) > 2.0
    dy = 0.55 if horse else 0.0
    y1 = rest[:, 1] - dy                 # 換算成步兵的高度
    u, inv = np.unique(root, return_inverse=True)
    lo = np.array([rest[inv == k].min(0) for k in range(len(u))]); hi = np.array([rest[inv == k].max(0) for k in range(len(u))])
    cnt = np.bincount(inv)
    # 身體軸心：頭盔（頭頂附近）的 x、z
    top = (y1 > 1.45) & (y1 < 1.8) & (np.abs(rest[:, 0] + 0.1) < 0.25) & (np.abs(rest[:, 2]) < 0.35)
    cx, cz = (rest[top, 0].mean(), rest[top, 2].mean()) if top.any() else (0.0, 0.0)
    for k in range(len(u)):
        s = inv == k; l, h = lo[k], hi[k]
        l1, h1 = l[1] - dy, h[1] - dy
        if horse and h[1] < 1.6 and (l[1] < 0.6 or h[2] > 0.75 or l[2] < -0.5):
            reg[s] = HORSE
        elif horse and cnt[k] > 40 and l[1] > 1.1 and h[1] < 1.45 and np.ptp([l[0], h[0]]) > 0.55:
            reg[s] = SADDLE
        else:
            # 兵器：細長的桿、高過頭頂的部分、離身體軸心遠的小件；盾：身前一大片
            c = (l + h) / 2; ext = h - l
            thin = ext[1] > 0.6 and max(ext[0], ext[2]) < 0.3
            far = np.hypot(c[0] - cx, c[2] - cz) > 0.3
            if cnt[k] < 400 and (thin or l1 > 1.78 or (far and cnt[k] < 120 and l1 > 0.75) or (not horse and h[2] - cz > 0.42 and cnt[k] < 150)):
                reg[s] = WEAPON
            elif not horse and cnt[k] > 150 and h[2] - cz > 0.35 and ext[2] < 0.2:
                reg[s] = SHIELD
    # 肩：肩膀高度、離軸心夠遠的身體頂點（含上臂頂端）
    lat = np.abs(rest[:, 0] - cx)
    sh = (reg == BODY) & (y1 > 1.18) & (y1 < 1.52) & (lat > 0.1)
    w = np.clip((lat - 0.1) / 0.08, 0, 1) * np.clip(1 - np.abs(y1 - 1.38) / 0.16, 0, 1)
    reg[sh & (w > 0.15)] = SHOULDER
    infl = np.where(reg == SHOULDER, 0.045 * np.clip(w * 1.6, 0, 1), infl)
    # 兵器桿加粗（遠處才看得出輪廓）
    infl = np.where(reg == WEAPON, 0.016, infl)
    if horse:
        # 馬身：胸、腹、臀披馬鎧（只主將）；一般騎兵只有鞍下的障泥
        hz, hy = rest[:, 2], rest[:, 1]
        bard = (reg == HORSE) & (hy > np.where(hz > 0.55, 0.92, 1.0)) & (hy < 1.5) & (hz > -0.8) & (hz < 1.05)
        if n.startswith('gen'):
            reg[bard] = BARD; infl = np.where(reg == BARD, 0.022, infl)
        else:
            pad = (reg == HORSE) & (hy > 1.02) & (hy < 1.5) & (hz > -0.5) & (hz < 0.4)
            reg[pad] = BARD; infl = np.where(reg == BARD, 0.012, infl)
        infl = np.where(reg == SADDLE, 0.018, infl)
    # 頭：頸部以上、靠近身體軸心（含頭盔、不含兵器）；樞紐取頸根的一點
    head = np.zeros(nw)
    hsel = np.isin(reg, [BODY, SHOULDER]) & (np.hypot(rest[:, 0] - cx, rest[:, 2] - cz) < 0.24)
    head[hsel] = np.clip((y1[hsel] - 1.41) / 0.07, 0, 1)
    anc = {}
    neck = np.where(hsel)[0]
    anc['neck'] = int(neck[np.argmin(np.hypot(np.hypot(rest[neck, 0] - cx, rest[neck, 2] - cz), (y1[neck] - 1.43) * 2))])
    # 主將：盔纓掛在頭頂最高點、披風掛在兩肩後
    if n.startswith('gen'):
        cand = np.where((reg == BODY) & (np.abs(rest[:, 0] - cx) < 0.08) & (np.abs(rest[:, 2] - cz) < 0.1))[0]
        anc['plume'] = int(cand[np.argmax(rest[cand, 1])])
        for side, key in ((-1, 'capeL'), (1, 'capeR')):
            c = np.where(np.isin(reg, [BODY, SHOULDER]) & (np.abs(y1 - 1.42) < 0.06) & ((rest[:, 0] - cx) * side > 0.1) & ((rest[:, 0] - cx) * side < 0.2))[0]
            c = c[np.argsort(rest[c, 2])][:max(1, len(c) // 6)]          # 背面（z 最小）
            anc[key] = int(c[np.argmin(np.abs(np.abs(rest[c, 0] - cx) - 0.16))])
    anc['rest'] = {k: rest[v].round(4).tolist() for k, v in anc.items()}
    return reg, infl, anc, head

def texel_class(al, orm):
    """原貼圖每個像素的材質：0 布（紅）、1 鐵、2 皮膚、3 深色（靴、髮、皮革）、4 淺色布（褲、行縢）、5 褐（木、皮）、6 白（白馬）"""
    mx, mn = al.max(-1), al.min(-1); s = (mx - mn) / np.maximum(mx, 1e-3)
    r, g, b = al[..., 0], al[..., 1], al[..., 2]
    cls = np.full(mx.shape, 5, np.uint8)
    cls[(s < 0.3) & (mx > 0.28)] = 4
    cls[(s < 0.1) & (mx > 0.5)] = 6
    cls[(r > g * 1.18) & (g > b * 1.02) & (s > 0.2) & (s < 0.62) & (mx > 0.5)] = 2
    cls[mx < 0.2] = 3
    cls[(r > g * 1.55) & (s > 0.35) & (mx > 0.16)] = 0
    cls[orm[..., 2] > 0.5] = 1
    # 去掉碎點：取 5×5 眾數
    return np.asarray(Image.fromarray(cls).filter(ImageFilter.ModeFilter(5)))

def raster(m, uv, vid, idx, rest, reg, H, root):
    """把每個三角形畫進 UV 空間：每個像素屬於哪個部位、休息姿勢的位置（做紋樣用）"""
    R = np.full((H, H), -1, np.int16); POS = np.zeros((H, H, 3), np.float32); CID = np.full((H, H), -1, np.int32)
    T = idx.reshape(-1, 3)
    pu = np.stack([uv[:, 0] * H - 0.5, (1 - uv[:, 1]) * H - 0.5], -1)
    q = pu[T]; area = np.abs(np.cross(q[:, 1] - q[:, 0], q[:, 2] - q[:, 0]))
    for t in T[np.argsort(-area)]:
        a, b, c = pu[t]
        x0, y0 = np.floor(np.minimum(np.minimum(a, b), c)).astype(int); x1, y1 = np.ceil(np.maximum(np.maximum(a, b), c)).astype(int)
        x0, y0 = max(x0 - 1, 0), max(y0 - 1, 0); x1, y1 = min(x1 + 1, H - 1), min(y1 + 1, H - 1)
        if x1 < x0 or y1 < y0: continue
        X, Y = np.meshgrid(np.arange(x0, x1 + 1), np.arange(y0, y1 + 1))
        d = (b[1] - c[1]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[1] - c[1])
        if abs(d) < 1e-9: continue
        w0 = ((b[1] - c[1]) * (X - c[0]) + (c[0] - b[0]) * (Y - c[1])) / d
        w1 = ((c[1] - a[1]) * (X - c[0]) + (a[0] - c[0]) * (Y - c[1])) / d
        w2 = 1 - w0 - w1
        # 保守光柵化：像素中心離三角形 0.75 像素內都算（很小的 UV 島也會畫到，不會被鄰島的顏色蓋掉）
        inside = (w0 >= 0) & (w1 >= 0) & (w2 >= 0)
        for p0, p1 in ((a, b), (b, c), (c, a)):
            ev = p1 - p0; tt = np.clip(((X - p0[0]) * ev[0] + (Y - p0[1]) * ev[1]) / max(ev @ ev, 1e-9), 0, 1)
            inside |= np.hypot(X - p0[0] - tt * ev[0], Y - p0[1] - tt * ev[1]) < 0.75
        if not inside.any(): continue
        rv = reg[vid[t]]; r = np.bincount(rv).argmax()
        p = w0[..., None] * rest[vid[t[0]]] + w1[..., None] * rest[vid[t[1]]] + w2[..., None] * rest[vid[t[2]]]
        ys, xs = Y[inside], X[inside]
        R[ys, xs] = r; POS[ys, xs] = p[inside]; CID[ys, xs] = root[vid[t[0]]]
    return R, POS, CID

def compose(n, al, orm, R, POS, CID, horse):
    H = al.shape[0]
    cls = texel_class(al, orm)
    # 以網格連通塊為單位整理材質：大半是鐵的整塊當鐵甲，鐵很少的塊把零星的鐵點併回主要材質（去掉碎點）
    ok = CID >= 0
    ids, inv = np.unique(CID[ok], return_inverse=True)
    hist = np.zeros((len(ids), 7)); np.add.at(hist, (inv, cls[ok]), 1)
    frac = hist / np.maximum(hist.sum(1, keepdims=True), 1)
    main = np.argmax(np.where(np.arange(7) == 1, -1, hist), 1)
    c2 = cls[ok].copy()
    allm = frac[:, 1] > 0.5
    c2[allm[inv] & np.isin(c2, [0, 3, 4, 5])] = 1
    fewm = frac[:, 1] < 0.35
    sel = fewm[inv] & (c2 == 1); c2[sel] = main[inv][sel]
    cls = cls.copy(); cls[ok] = c2
    ao = ndimage.gaussian_filter(orm[..., 0], 1.5)
    lum = ndimage.gaussian_filter(al.mean(-1), 2.0)
    shade = np.clip(0.62 + 0.38 * ao, 0, 1)          # 明暗只留大塊的 AO，去掉髒污細節
    rgb = np.zeros((H, H, 3), np.float32); A = np.full((H, H), A_PLAIN, np.float32)
    C = lambda *v: np.array(v, np.float32)
    y = POS[..., 1] - (0.55 if horse else 0)
    # 底色：依原材質換成乾淨的色
    pal = {0: C(1, 1, 1), 1: C(0.66, 0.68, 0.72), 2: C(0.95, 0.76, 0.62), 3: C(0.16, 0.13, 0.12), 4: C(1, 1, 1), 5: C(0.46, 0.3, 0.18), 6: C(0.93, 0.92, 0.9)}
    for k, c in pal.items():
        s = cls == k; rgb[s] = c
    A[cls == 0] = A_MAIN; A[cls == 4] = A_DARK; A[cls == 1] = A_MET
    # 深淺：布與鐵跟著 AO，皮膚、深色只略微
    rgb *= np.where(np.isin(cls, [0, 1, 4, 6]), shade, 0.85 + 0.15 * ao)[..., None]
    # 鐵甲：每 6 公分一列甲片，列與列之間一條暗線（遠看像札甲的橫紋）
    band = np.abs(((y * 16.0) % 1.0) - 0.5) < 0.09
    met = (cls == 1) & (R != 5)
    rgb[met & band] *= 0.62
    # 布：每塊布的下緣一圈金邊（下襬、袖口），胸前一條金色束帶
    gold = C(0.98, 0.78, 0.3)
    hem = (cls == 0) & (y > 0.42) & (y < 0.5)
    belt = (np.isin(cls, [0, 1])) & (y > 0.96) & (y < 1.02) & (R == BODY)
    rgb[hem | belt] = gold * shade[hem | belt][..., None]; A[hem | belt] = A_PLAIN
    # 部位覆蓋
    sel = R == WEAPON
    wood = sel & (cls != 1)
    rgb[wood] = C(0.22, 0.12, 0.08) * (0.9 + 0.1 * ao[wood])[..., None]; A[wood] = A_PLAIN   # 黑漆桿
    rgb[sel & (cls == 1)] = C(0.86, 0.88, 0.92); A[sel & (cls == 1)] = A_MET        # 亮鋼刃
    tas = sel & (cls == 0); A[tas] = A_MAIN; rgb[tas] = 1.0                                 # 戟上的纓：陣營色
    sel = R == SHIELD                                                                    # 盾面：陣營色，中間金色紋
    rgb[sel] = shade[sel][..., None]; A[sel] = A_MAIN
    ring = sel & (np.abs(np.hypot(POS[..., 0] - 0.11, y - 1.16) - 0.16) < 0.025)
    rgb[ring] = gold; A[ring] = A_PLAIN
    sel = R == SHOULDER                                                                  # 肩甲：陣營色，下緣金邊
    rgb[sel] = shade[sel][..., None]; A[sel] = A_MAIN
    edge = sel & (y < 1.27); rgb[edge] = gold * shade[edge][..., None]; A[edge] = A_PLAIN
    if horse:
        hy, hz = POS[..., 1], POS[..., 2]
        sel = R == HORSE                                                                  # 馬：乾淨的毛色（白馬、棗紅），鬃尾深色
        white = np.mean(al[sel]) > 0.45 if sel.any() else False
        coat = C(0.94, 0.93, 0.9) if white else C(0.5, 0.27, 0.15)
        rgb[sel] = coat * shade[sel][..., None]; A[sel] = A_PLAIN
        dark = sel & (lum < (0.3 if white else 0.2))
        rgb[dark] = C(0.18, 0.15, 0.14) if not white else C(0.75, 0.74, 0.72);
        sel = R == BARD                                                                  # 馬鎧／障泥：陣營色、金邊、甲片列
        rgb[sel] = shade[sel][..., None]; A[sel] = A_MAIN
        low = np.where(hz > 0.55, 0.97, 1.06) + 0.035 * np.sin(hz * 14.0)
        rows = sel & (np.abs(((hy * 12.0) % 1.0) - 0.5) < 0.08)
        rgb[rows] *= 0.7
        edge = sel & (hy < low); rgb[edge] = gold * shade[edge][..., None]; A[edge] = A_PLAIN
        sel = R == SADDLE
        rgb[sel] = C(0.55, 0.12, 0.08) * shade[sel][..., None]; A[sel] = A_PLAIN
        gsad = sel & (hy > 1.34); rgb[gsad] = gold; A[gsad] = A_PLAIN
    if n.startswith('ram'):
        # 衝車：木頭、生皮車棚，顏色乾淨一點
        rgb = np.where((cls == 1)[..., None], C(0.5, 0.5, 0.52), np.where((lum > 0.42)[..., None], C(0.72, 0.58, 0.4), C(0.4, 0.26, 0.15))) * shade[..., None]
        A[:] = A_PLAIN; A[cls == 1] = A_MET
    # 三角形以外的像素（UV 島之間）：取最近的有效像素，貼圖縮小時邊緣才不會滲進灰底
    miss = R < 0
    if miss.any():
        _, (iy, ix) = ndimage.distance_transform_edt(miss, return_indices=True)
        rgb = rgb[iy, ix]; A = A[iy, ix]
    return np.concatenate([np.clip(rgb, 0, 1), A[..., None]], -1)

def run(n):
    m, uv, vid, idx, rest, al, orm = load(n)
    root = components(m['w'], vid, idx)
    reg, infl, anc, head = regions(n, m, rest, root)
    H = al.shape[0]
    R, POS, CID = raster(m, uv, vid, idx, rest, reg, H, root)
    horse = np.ptp(rest[:, 2]) > 2.0
    out = compose(n, al, orm, R, POS, CID, horse)
    Image.fromarray((out * 255 + 0.5).astype(np.uint8), 'RGBA').save(D + n + '-toon.webp', quality=82, method=6, exact=True)
    q = lambda v: np.clip(np.round(v), 0, 255).astype(np.uint8)
    np.concatenate([q(infl[vid] / INFL * 255), q(head[vid] * 255)]).tofile(D + n + '-sty.bin')
    # 頭縮小的比例：士兵 0.88（頭身比約 7.5→8.3），主將 0.92（盔纓另外加高）；衝車沒有頭
    hs = 1.0 if n.startswith('ram') else 0.92 if n.startswith('gen') else 0.88
    json.dump({'infl': INFL, 'headScale': hs, **anc}, open(D + n + '-sty.json', 'w'))
    print(n, 'regions', {k: int((reg == i).sum()) for i, k in enumerate(['body', 'weapon', 'shoulder', 'horse', 'bard', 'saddle', 'shield', 'wood'])}, 'head', int((head > 0.5).sum()), 'anchors', {k: v for k, v in anc.items() if k != 'rest'})

if __name__ == '__main__':
    for n in sys.argv[1:]: run(n)
