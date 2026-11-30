# 群雄誌 建築模型（Blender 無介面程式化建模）
# 產出 img/models/*.glb：大中小城各兩款、關、港、村落；每種 hi/lo 兩級細節。
# 用法：python3 tools/blender_buildings.py img/models [preview.png]
#   （需要 pip 版 bpy：pip install --target <dir> bpy，再設 PYTHONPATH）
# 座標：Blender X = 遊戲 x（東），Blender -Y = 遊戲 y（南），Z = 高。一單位 = 地圖一格。
# 每個模型含兩個材質：body（頂點色）與 ink（外擴反面殼，當墨線）；另有空物件 flag 標記旗桿位置。
import bpy, bmesh, math, random, sys, os, json

OUT = sys.argv[sys.argv.index('--') + 1] if '--' in sys.argv else sys.argv[1]
PREVIEW = None
rest = sys.argv[sys.argv.index('--') + 2:] if '--' in sys.argv else sys.argv[2:]
if rest: PREVIEW = rest[0]
os.makedirs(OUT, exist_ok=True)

def lin(h):
    h = h.lstrip('#'); c = [int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)]
    return tuple(x / 12.92 if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4 for x in c)

# 設色山水調子：牆是赭灰、屋瓦是花青墨灰、柱是朱、粉牆米白
P = {k: lin(v) for k, v in dict(
    wall='#bfae8c', wallDk='#9a8a6c', wallTop='#d8cbac', brick='#8f8574', gate='#2a221b',
    tile='#5b6a70', tileDk='#3f4a50', tileLt='#728086', ridge='#343d42', thatch='#b49a68', thatchDk='#8f774c',
    red='#a4442e', redDk='#76301f', plaster='#e6dcc6', plasterDk='#cfc2a6', wood='#7d5b3a', woodDk='#56402a',
    pave='#b9aa88', paveDk='#a69675', earth='#a99470', court='#c7b996', stone='#9d9585', stoneDk='#7a7264',
    rock='#837a69', rockDk='#6a6254', water='#7f9ea0', green='#5f7a58', greenDk='#4a6247', gold='#c9a35a',
    sail='#e8dcc2', field='#a7ab7a', straw='#c6ad74').items()}

class Mesh:
    """收集頂點、面與每面顏色，最後一次建成 Blender 網格"""
    def __init__(s): s.v = []; s.f = []; s.c = []
    def poly(s, pts, col):
        i = len(s.v); s.v += pts; s.f.append(tuple(range(i, i + len(pts)))); s.c.append(col)
    def quad_strip(s, rows, col, close=False):
        """rows: list of list of points（網格），依序連成四邊形"""
        for a, b in zip(rows, rows[1:]):
            n = len(a) if close else len(a) - 1
            for k in range(n):
                k2 = (k + 1) % len(a)
                s.poly([a[k], a[k2], b[k2], b[k]], col)
    # 長方體（可旋轉、可收分），z0 為底
    def box(s, cx, cy, z0, w, d, h, col, rot=0.0, taper=0.0, top=None, bottom=False):
        cs, sn = math.cos(rot), math.sin(rot)
        def P_(x, y, z): return (cx + x * cs - y * sn, cy + x * sn + y * cs, z)
        tw, td = w / 2 - taper, d / 2 - taper
        B = [P_(-w / 2, -d / 2, z0), P_(w / 2, -d / 2, z0), P_(w / 2, d / 2, z0), P_(-w / 2, d / 2, z0)]
        Tt = [P_(-tw, -td, z0 + h), P_(tw, -td, z0 + h), P_(tw, td, z0 + h), P_(-tw, td, z0 + h)]
        for k in range(4):
            s.poly([B[k], B[(k + 1) % 4], Tt[(k + 1) % 4], Tt[k]], col)
        s.poly(Tt, top or col)
        if bottom: s.poly(B[::-1], col)
    # 沿線段的牆（外側收分）
    def wall(s, x0, y0, x1, y1, z0, h, t, col, batter=0.12, top=None):
        L = math.hypot(x1 - x0, y1 - y0); a = math.atan2(y1 - y0, x1 - x0)
        s.box((x0 + x1) / 2, (y0 + y1) / 2, z0, L + t, t, h, col, a, taper=0, top=top)
        # 收分用一塊斜面補在外側
        if batter > 0:
            nx, ny = -math.sin(a), math.cos(a)
            for sg in (-1, 1):
                ox, oy = nx * sg * (t / 2), ny * sg * (t / 2); bx, by = nx * sg * (t / 2 + batter), ny * sg * (t / 2 + batter)
                s.poly([(x0 + bx, y0 + by, z0), (x1 + bx, y1 + by, z0), (x1 + ox, y1 + oy, z0 + h * 0.85), (x0 + ox, y0 + oy, z0 + h * 0.85)][::sg], col)
    def cyl(s, cx, cy, z0, r0, r1, h, col, seg=10, cap=True):
        A = [(cx + r0 * math.cos(2 * math.pi * k / seg), cy + r0 * math.sin(2 * math.pi * k / seg), z0) for k in range(seg)]
        B = [(cx + r1 * math.cos(2 * math.pi * k / seg), cy + r1 * math.sin(2 * math.pi * k / seg), z0 + h) for k in range(seg)]
        s.quad_strip([A, B], col, close=True)
        if cap and r1 > 1e-4: s.poly(B, col)
    # 中式屋頂：反宇曲面＋翼角起翹。kind='hip' 廡殿／'xie' 歇山／'gable' 懸山（民居）
    def roof(s, cx, cy, z0, w, d, h, col, rot=0.0, kind='hip', lift=0.25, n=6, ridge=True, rcol=None, thick=0.05):
        cs, sn = math.cos(rot), math.sin(rot)
        a, b = w / 2, d / 2
        def hgt(x, y):
            ex, ey = a - abs(x), b - abs(y)
            if kind == 'gable': t = ey / b
            elif kind == 'xie':
                t = min(ey / b, ex / (b * 0.55)) if abs(x) > a - b * 0.55 else ey / b
            else: t = min(ex, ey) / b
            t = max(0.0, min(1.0, t))
            z = h * (t ** 1.55)                                  # 簷口平緩、近脊陡
            cx_ = max(0.0, (abs(x) / a - 0.55) / 0.45); cy_ = max(0.0, (abs(y) / b - 0.55) / 0.45)
            if kind != 'gable': z += lift * h * (cx_ * cy_) ** 1.6   # 翼角起翹
            return z
        def P_(x, y, z): return (cx + x * cs - y * sn, cy + x * sn + y * cs, z0 + z)
        nx_ = max(2, int(n * w / d)) if w > d else n; ny_ = n
        xs = [-a + 2 * a * i / nx_ for i in range(nx_ + 1)]; ys = [-b + 2 * b * j / ny_ for j in range(ny_ + 1)]
        # 讓網格線落在脊線轉折處，曲面才不會被平均掉
        top = [[P_(x, y, hgt(x, y)) for x in xs] for y in ys]
        s.quad_strip(top, col)
        bot = [[P_(x, y, hgt(x, y) - thick) for x in xs] for y in ys]
        s.quad_strip([r[::-1] for r in bot], P['tileDk'] if col in (P['tile'], P['tileLt']) else col)
        # 簷口側邊
        edge = [top[0], [r[-1] for r in top], top[-1][::-1], [r[0] for r in top][::-1]]
        edgeb = [bot[0], [r[-1] for r in bot], bot[-1][::-1], [r[0] for r in bot][::-1]]
        for et, eb in zip(edge, edgeb):
            for k in range(len(et) - 1): s.poly([eb[k], eb[k + 1], et[k + 1], et[k]], P['tileDk'])
        if ridge and kind != 'gable' or kind == 'gable' and ridge:
            rl = (w - d) if kind == 'hip' else (w - d * 0.55 * 2 if kind == 'xie' else w)
            rl = max(rl, w * 0.25)
            s.box(cx, cy, z0 + h - 0.02, rl + 0.06, 0.07, 0.07, rcol or P['ridge'], rot)
            for sg in (-1, 1):   # 鴟吻
                ex = sg * rl / 2
                s.box(cx + ex * cs, cy + ex * sn, z0 + h, 0.07, 0.09, 0.12, rcol or P['ridge'], rot)
    # 殿堂：台基、柱廊、屋身、屋頂；tiers 層數（重簷／樓閣）
    def hall(s, cx, cy, z0, w, d, col_body=None, tiers=1, kind='xie', rot=0.0, base=0.12, detail=True):
        cs, sn = math.cos(rot), math.sin(rot)
        if base > 0: s.box(cx, cy, z0, w + 0.18, d + 0.18, base, P['stone'], rot, top=P['pave'])
        z = z0 + base; ww, dd = w, d
        for t in range(tiers):
            hb = 0.34 if t == 0 else 0.26
            s.box(cx, cy, z, ww * 0.84, dd * 0.78, hb, col_body or P['red'], rot, top=P['red'])
            if detail:  # 白壁（門窗格）
                s.box(cx, cy, z + hb * 0.25, ww * 0.85, dd * 0.6, hb * 0.5, P['plaster'], rot)
                for k in range(-2, 3):   # 簷柱
                    px = k / 2 * ww * 0.42
                    for sy in (-1, 1):
                        py = sy * dd * 0.39
                        s.box(cx + px * cs - py * sn, cy + px * sn + py * cs, z, 0.045, 0.045, hb, P['redDk'], rot)
            rh = 0.34 * min(1.4, max(0.7, dd / 0.8))
            last = t == tiers - 1
            s.roof(cx, cy, z + hb - 0.02, ww * 1.22, dd * 1.32, rh if last else rh * 0.6, P['tile'], rot,
                   kind=kind if last else 'hip', lift=0.35, n=6 if detail else 3, ridge=last)
            z += hb + (rh * 0.45 if not last else 0); ww *= 0.78; dd *= 0.78
        return z
    def house(s, cx, cy, z0, w, d, rot, roofcol=None, wallcol=None, thatch=False, detail=True):
        h = 0.22
        s.box(cx, cy, z0, w, d, h, wallcol or P['plaster'], rot)
        s.roof(cx, cy, z0 + h - 0.01, w * 1.18, d * 1.35, 0.2 if not thatch else 0.24,
               roofcol or (P['thatch'] if thatch else P['tile']), rot, kind='gable' if thatch else 'xie',
               lift=0.0 if thatch else 0.18, n=3 if detail else 2, ridge=not thatch, thick=0.04)
    def tree(s, cx, cy, z0, r, rnd, detail=True):
        s.cyl(cx, cy, z0, 0.03, 0.03, r * 0.8, P['woodDk'], seg=5)
        s.blob(cx, cy, z0 + r * 1.1, r, P['green'] if rnd.random() > 0.4 else P['greenDk'], rnd, seg=6 if detail else 4)
    def blob(s, cx, cy, cz, r, col, rnd, seg=6, sz=0.85, noise=0.18):
        rings = []
        for i in range(seg - 1, 0, -1):     # 由下往上，面才朝外
            ph = math.pi * i / seg
            rings.append([(cx + r * math.sin(ph) * math.cos(2 * math.pi * k / seg) * (1 + (rnd.random() - .5) * noise),
                           cy + r * math.sin(ph) * math.sin(2 * math.pi * k / seg) * (1 + (rnd.random() - .5) * noise),
                           cz + r * sz * math.cos(ph)) for k in range(seg)])
        top, bot = (cx, cy, cz + r * sz), (cx, cy, cz - r * sz)
        for k in range(seg): s.poly([top, rings[-1][k], rings[-1][(k + 1) % seg]], col)
        s.quad_strip(rings, col, close=True)
        for k in range(seg): s.poly([bot, rings[0][(k + 1) % seg], rings[0][k]], col)
    def rock(s, cx, cy, z0, r, h, rnd, col=None, seg=7):
        """山崖：不規則多面錐，頂部收窄"""
        lv = 4; rings = []
        for i in range(lv):
            t = i / (lv - 1); rr = r * (1 - t * 0.78)
            rings.append([(cx + rr * (1 + (rnd.random() - .5) * 0.5) * math.cos(2 * math.pi * (k + rnd.random() * 0.3) / seg),
                           cy + rr * (1 + (rnd.random() - .5) * 0.5) * math.sin(2 * math.pi * (k + rnd.random() * 0.3) / seg),
                           z0 + h * t * (1 + (rnd.random() - .5) * 0.15)) for k in range(seg)])
        for i, (A, B) in enumerate(zip(rings, rings[1:])):
            for k in range(seg):
                c = col or (P['rock'] if (k + i) % 3 else P['rockDk'])
                s.poly([A[k], A[(k + 1) % seg], B[(k + 1) % seg], B[k]], c)
        s.poly(rings[-1], P['greenDk'])
    # 城垛：沿牆頂外緣的小方塊
    def crenels(s, x0, y0, x1, y1, z, step=0.34, col=None):
        L = math.hypot(x1 - x0, y1 - y0); n = max(2, round(L / step)); a = math.atan2(y1 - y0, x1 - x0)
        for i in range(n + 1):
            t = i / n; s.box(x0 + (x1 - x0) * t, y0 + (y1 - y0) * t, z, 0.13, 0.08, 0.1, col or P['wallTop'], a)

    def to_object(s, name):
        me = bpy.data.meshes.new(name); me.from_pydata(s.v, [], s.f); me.validate(); me.update()
        attr = me.color_attributes.new('Col', 'FLOAT_COLOR', 'CORNER')
        for poly in me.polygons:
            col = s.c[poly.index] if poly.index < len(s.c) else (1, 1, 1)
            for li in poly.loop_indices: attr.data[li].color = (*col, 1.0)
        # 合併重複點，面法線保持平直（低多邊形畫風）
        bm = bmesh.new(); bm.from_mesh(me); bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5)
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces); bm.to_mesh(me); bm.free()
        me.shade_flat() if hasattr(me, 'shade_flat') else None
        ob = bpy.data.objects.new(name, me); bpy.context.collection.objects.link(ob)
        return ob

# ---------------- 城 ----------------
SIZES = {'L': dict(W=6.2, D=5.0, wh=0.78, houses=46, tiers=3, moat=True, ung=True, pagoda=True),
         'M': dict(W=5.0, D=4.1, wh=0.7, houses=30, tiers=2, moat=False, ung=False, pagoda=False),
         'S': dict(W=3.9, D=3.2, wh=0.58, houses=16, tiers=1, moat=False, ung=False, pagoda=False)}

def build_city(sz, var, detail):
    cfg = SIZES[sz]; rnd = random.Random(f'{sz}{var}')
    m = Mesh(); W, D, wh, t = cfg['W'], cfg['D'], cfg['wh'], 0.32
    S, N = -D / 2, D / 2          # Blender -Y 為南
    # 地基（往下延伸遮住地形起伏）
    m.box(0, 0, -1.26, W + 1.4, D + 1.4, 1.2, P['earth'], top=P['earth'])
    if cfg['moat']:
        # 護城河：四段水面，河岸低一點
        for (x, y, w, d) in [(0, S - 0.5, W + 1.4, 0.36), (0, N + 0.5, W + 1.4, 0.36), (-W / 2 - 0.5, 0, 0.36, D + 0.64), (W / 2 + 0.5, 0, 0.36, D + 0.64)]:
            m.box(x, y, -0.05, w, d, 0.08, P['water'])
        m.box(0, S - 0.5, 0, 0.5, 0.42, 0.08, P['wood'])   # 吊橋
    m.box(0, 0, -0.02, W - 0.1, D - 0.1, 0.06, P['paveDk'])
    # 城牆四面＋城垛
    corners = [(-W / 2, S), (W / 2, S), (W / 2, N), (-W / 2, N)]
    for k in range(4):
        (x0, y0), (x1, y1) = corners[k], corners[(k + 1) % 4]
        if k == 0:   # 南牆留門
            m.wall(x0, y0, -0.45, y1, 0, wh, t, P['wall'], top=P['wallTop']); m.wall(0.45, y0, x1, y1, 0, wh, t, P['wall'], top=P['wallTop'])
        else: m.wall(x0, y0, x1, y1, 0, wh, t, P['wall'], top=P['wallTop'])
        if detail:
            ox, oy = (0, -t / 2) if k == 0 else (t / 2, 0) if k == 1 else (0, t / 2) if k == 2 else (-t / 2, 0)
            if k == 0:
                m.crenels(x0, y0 + oy, -0.7, y1 + oy, wh); m.crenels(0.7, y0 + oy, x1, y1 + oy, wh)
            else: m.crenels(x0 + ox, y0 + oy, x1 + ox, y1 + oy, wh)
            # 馬面（牆外凸台）
            L = math.hypot(x1 - x0, y1 - y0); nb = int(L // 1.5)
            for i in range(1, nb):
                u = i / nb; px, py = x0 + (x1 - x0) * u, y0 + (y1 - y0) * u
                if k == 0 and abs(px) < 1.0: continue
                m.box(px + ox * 1.6, py + oy * 1.6, 0, 0.36 if k % 2 == 0 else 0.3, 0.3 if k % 2 == 0 else 0.36, wh, P['wallDk'], top=P['wallTop'])
    # 角樓
    for (x, y) in corners:
        m.box(x, y, 0, 0.62, 0.62, wh + 0.06, P['wallDk'], top=P['wallTop'])
        if detail: m.hall(x, y, wh + 0.06, 0.5, 0.5, base=0, kind='xie', detail=False)
        else: m.roof(x, y, wh + 0.06, 0.6, 0.6, 0.3, P['tile'], n=2)
    # 南門：門台、門洞、城樓
    m.box(0, S, 0, 1.5, t + 0.34, wh + 0.12, P['wallDk'], top=P['wallTop'])
    m.box(0, S - (t + 0.34) / 2 - 0.001, 0, 0.42, 0.01, 0.46, P['gate'])
    m.hall(0, S, wh + 0.12, 1.2, 0.56, tiers=2 if sz != 'S' else 1, kind='xie', base=0.06, detail=detail)
    if cfg['ung']:   # 甕城
        y2 = S - 0.9
        m.wall(-0.9, S, -0.9, y2, 0, wh * 0.9, 0.24, P['wall'], top=P['wallTop']); m.wall(0.9, S, 0.9, y2, 0, wh * 0.9, 0.24, P['wall'], top=P['wallTop'])
        m.wall(-0.9, y2, -0.25, y2, 0, wh * 0.9, 0.24, P['wall'], top=P['wallTop']); m.wall(0.25, y2, 0.9, y2, 0, wh * 0.9, 0.24, P['wall'], top=P['wallTop'])
        m.box(-1.2, y2, 0, 0.5, 0.36, wh * 0.9 + 0.04, P['wallDk']); m.hall(-1.2, y2, wh * 0.9 + 0.04, 0.42, 0.32, base=0, detail=False)
    # 其他三門
    for (x, y, r) in ([(0, N, 0)] if sz == 'S' else [(0, N, 0), (-W / 2, 0, math.pi / 2), (W / 2, 0, math.pi / 2)]):
        m.box(x, y, 0, 1.0 if r == 0 else t + 0.26, t + 0.26 if r == 0 else 1.0, wh + 0.08, P['wallDk'], top=P['wallTop'])
        if detail or sz == 'L': m.hall(x, y, wh + 0.08, 0.8, 0.44, rot=r, base=0, detail=detail)
    # 街道：十字大街
    m.box(0, 0, 0.04, 0.42, D - 0.4, 0.015, P['pave']); m.box(0, 0.1, 0.04, W - 0.4, 0.34, 0.015, P['pave'])
    # 府衙／宮城：北側中央
    py = N - D * 0.28
    pw, pd = W * (0.34 if sz == 'L' else 0.3), D * 0.32
    m.box(0, py, 0.04, pw, pd, 0.06, P['court'])
    if detail:
        for (x0, y0, x1, y1) in [(-pw / 2, py - pd / 2, pw / 2, py - pd / 2), (pw / 2, py - pd / 2, pw / 2, py + pd / 2), (pw / 2, py + pd / 2, -pw / 2, py + pd / 2), (-pw / 2, py + pd / 2, -pw / 2, py - pd / 2)]:
            m.wall(x0, y0, x1, y1, 0.04, 0.2, 0.08, P['red'], batter=0, top=P['tile'])
        m.hall(0, py - pd / 2, 0.04, 0.4, 0.18, base=0, detail=False)   # 宮門
        for sx in (-1, 1): m.hall(sx * pw * 0.3, py - pd * 0.05, 0.06, 0.32, 0.5, rot=math.pi / 2, base=0.04, detail=False)
    m.hall(0, py + pd * 0.1, 0.06, pw * 0.5, pd * 0.42, tiers=cfg['tiers'], kind='hip' if sz == 'L' else 'xie', base=0.16, detail=detail)
    # 鐘鼓樓（十字路口）
    if sz != 'S':
        m.box(0, 0.1, 0.04, 0.6, 0.6, 0.3, P['brick'], top=P['wallTop']); m.hall(0, 0.1, 0.34, 0.46, 0.46, base=0, detail=detail)
    # 塔
    if cfg['pagoda']:
        px_, py_ = W * 0.32, -D * 0.22; r = 0.26; z = 0.04
        m.box(px_, py_, z, 0.7, 0.7, 0.06, P['stone']); z += 0.06
        for i in range(7 if detail else 4):
            m.cyl(px_, py_, z, r, r * 0.95, 0.2, P['plaster'] if detail else P['plasterDk'], seg=8)
            m.roof(px_, py_, z + 0.18, r * 2.6, r * 2.6, 0.1, P['tile'], n=2, lift=0.5, ridge=False, thick=0.03)
            z += 0.24; r *= 0.9
        m.cyl(px_, py_, z, 0.04, 0.0, 0.3, P['gold'], seg=6)
    # 里坊民居：依格子放，避開大街、宮城、塔
    blocks = []
    gx, gy = 0.62, 0.52
    for i in range(int(W // gx)):
        for j in range(int(D // gy)):
            x = -W / 2 + 0.45 + i * gx + (rnd.random() - 0.5) * 0.12; y = S + 0.45 + j * gy + (rnd.random() - 0.5) * 0.1
            if abs(x) > W / 2 - 0.45 or abs(y) > D / 2 - 0.42: continue
            if abs(x) < 0.4 or abs(y - 0.1) < 0.36: continue
            if abs(x) < pw / 2 + 0.25 and abs(y - py) < pd / 2 + 0.25: continue
            if cfg['pagoda'] and math.hypot(x - W * 0.32, y + D * 0.22) < 0.6: continue
            if sz != 'S' and abs(x) < 0.6 and abs(y - 0.1) < 0.6: continue
            if cfg['ung'] and abs(x) < 1.2 and y < S + 0.5: continue
            blocks.append((x, y))
    rnd.shuffle(blocks)
    nh = cfg['houses'] if detail else cfg['houses'] // 2
    for (x, y) in blocks[:nh]:
        if detail and rnd.random() < 0.45:
            # 四合院：主屋＋兩廂
            m.box(x, y, 0.04, 0.54, 0.44, 0.02, P['court'])
            m.house(x, y + 0.13, 0.05, 0.46, 0.16, 0, roofcol=P['tile'])
            for sx in (-1, 1): m.house(x + sx * 0.2, y - 0.05, 0.05, 0.26, 0.12, math.pi / 2, roofcol=P['tileLt'])
        else:
            rot = 0 if rnd.random() < 0.7 else math.pi / 2
            m.house(x, y, 0.04, 0.42 + rnd.random() * 0.12, 0.24, rot, roofcol=P['tile'] if rnd.random() < 0.6 else P['tileLt'],
                    wallcol=P['plaster'] if rnd.random() < 0.7 else P['plasterDk'], detail=detail)
    if detail:
        for (x, y) in blocks[nh:nh + (8 if sz == 'L' else 5)]: m.tree(x, y, 0.04, 0.14, rnd)
        # 城外：門前草市、幾株樹
        for k in range(5 if sz != 'S' else 3):
            x = (rnd.random() - 0.5) * W * 0.8; y = S - 0.75 - rnd.random() * 0.45
            if abs(x) < 0.5 or (cfg['ung'] and abs(x) < 1.5): continue
            m.house(x, y, 0.0, 0.36, 0.2, 0, thatch=True)
        for k in range(6):
            a = rnd.random() * math.pi * 2; rr = max(W, D) / 2 + 0.6 + rnd.random() * 0.4
            x, y = math.cos(a) * rr * W / max(W, D), math.sin(a) * rr * D / max(W, D)
            if y < S and abs(x) < 1.6: continue
            m.tree(x, y, 0.0, 0.16, rnd)
    flag = (W / 2 - 0.25, S + 0.25, wh + 0.95)   # 東南角樓旁
    return m, flag, W

# ---------------- 關 ----------------
def build_pass(var, detail):
    rnd = random.Random(f'pass{var}'); m = Mesh()
    m.box(0, 0, -1.26, 6.0, 2.2, 1.2, P['earth'])
    # 關牆橫跨谷口，兩翼沿山爬升
    m.box(0, 0, 0, 4.6, 0.7, 1.15, P['stone'], top=P['wallTop'])
    m.box(0, -0.351, 0, 0.6, 0.01, 0.72, P['gate'])
    m.box(0, 0.351, 0, 0.6, 0.01, 0.72, P['gate'])
    if detail:
        for sy in (-1, 1): m.crenels(-2.3, sy * 0.33, 2.3, sy * 0.33, 1.15, col=P['wallTop'])
    m.hall(0, 0, 1.15, 1.6, 0.6, tiers=2, kind='xie', base=0.06, detail=detail)
    for sx in (-1, 1):
        m.box(sx * 2.35, 0, 0, 0.8, 0.9, 1.5, P['stoneDk'], top=P['wallTop'])
        m.hall(sx * 2.35, 0, 1.5, 0.62, 0.6, base=0, detail=False)
        # 兩翼爬山牆（階梯）
        for k in range(5 if detail else 3):
            x = sx * (2.9 + k * 0.5); z = 0.2 + k * 0.38
            m.box(x, 0.0 + k * 0.04 * sx, z - 0.2, 0.52, 0.34, 0.95, P['stone'], top=P['wallTop'])
        m.box(sx * 5.2, 0.2, 1.6, 0.5, 0.5, 0.9, P['stoneDk']); m.roof(sx * 5.2, 0.2, 2.5, 0.7, 0.7, 0.3, P['tile'], n=2)
        # 山崖
        for k in range(5 if detail else 3):
            m.rock(sx * (3.4 + k * 0.75 + rnd.random() * 0.3), (rnd.random() - 0.5) * 2.2, -0.3, 0.9 + rnd.random() * 0.6, 1.8 + rnd.random() * 1.6, rnd)
    # 關內營房
    for k in range(4 if detail else 2):
        m.house(-1.2 + k * 0.8, 0.85, 0, 0.5, 0.26, 0, detail=detail)
    if detail:
        for k in range(5): m.tree(-2 + rnd.random() * 4, -0.9 - rnd.random() * 0.4, 0, 0.15, rnd)
    return m, (0.9, 0, 2.6), 5.0

# ---------------- 港 ----------------
def junk(m, x, y, rot, s=1.0, detail=True):
    cs, sn = math.cos(rot), math.sin(rot)
    L, B = 1.25 * s, 0.38 * s
    # 船身：船頭尖、船尾方
    pts = [(-L / 2, -B / 2), (L * 0.32, -B / 2), (L / 2, 0), (L * 0.32, B / 2), (-L / 2, B / 2)]
    R = lambda px, py, z: (x + px * cs - py * sn, y + px * sn + py * cs, z)
    top = [R(px, py, 0.14 * s) for px, py in pts]; bot = [R(px * 0.85, py * 0.6, -0.04) for px, py in pts]
    for k in range(5): m.poly([bot[k], bot[(k + 1) % 5], top[(k + 1) % 5], top[k]], P['woodDk'])
    m.poly(top, P['wood'])
    m.box(x - L * 0.3 * cs, y - L * 0.3 * sn, 0.14 * s, 0.34 * s, 0.3 * s, 0.16 * s, P['wood'], rot)
    if detail: m.roof(x - L * 0.3 * cs, y - L * 0.3 * sn, 0.3 * s, 0.42 * s, 0.36 * s, 0.08 * s, P['thatchDk'], rot, kind='gable', ridge=False, n=2)
    for (mx, hh) in ((0.08, 1.0), (-0.12, 0.7)) if detail else ((0.0, 0.9),):
        px, py = x + mx * L * cs, y + mx * L * sn
        m.box(px, py, 0.14 * s, 0.04, 0.04, hh * s, P['woodDk'], rot)
        # 篷帆（扇形、橫向竹條）
        sw = 0.5 * s * hh
        m.box(px + 0.0, py, 0.32 * s, 0.03, sw, hh * s * 0.68, P['sail'], rot + math.pi / 2 + 0.25)

def build_port(var, detail):
    rnd = random.Random(f'port{var}'); m = Mesh()
    # 陸地在北（+Y），碼頭伸向南（水）
    m.box(0, 1.0, -1.26, 4.4, 2.4, 1.2, P['earth'])
    m.box(0, 0.75, 0, 3.6, 0.1, 0.22, P['stone'], top=P['stone'])     # 石岸
    m.box(-0.6, -0.7, -0.05, 0.6, 2.9, 0.12, P['wood'])                 # 棧橋
    m.box(0.9, -0.2, -0.05, 2.0, 0.5, 0.12, P['wood'])
    if detail:
        for k in range(7): m.box(-0.6 + (0.28 if k % 2 else -0.28), 0.5 - (k // 2) * 0.8, -0.5, 0.08, 0.08, 0.5, P['woodDk'])
    # 倉房、市舶司、望樓、小圍牆
    for k, (x, y) in enumerate([(-1.3, 1.3), (-0.4, 1.4), (0.6, 1.35)]):
        m.house(x, y, 0.0, 0.75, 0.42, 0, roofcol=P['tile'] if k != 1 else P['tileLt'], detail=detail)
    m.hall(1.5, 1.4, 0, 0.55, 0.45, base=0.06, detail=detail)
    m.box(1.65, 0.35, 0, 0.42, 0.42, 1.15, P['wood']); m.box(1.65, 0.35, 1.15, 0.58, 0.58, 0.2, P['red'])
    m.roof(1.65, 0.35, 1.33, 0.86, 0.86, 0.32, P['tile'], lift=0.4, n=3)
    if detail:
        m.wall(-1.9, 1.95, 1.95, 1.95, 0, 0.32, 0.12, P['wall'], batter=0, top=P['wallTop'])
        for k in range(6): m.box(-1.6 + k * 0.42, 0.45, 0.22, 0.24, 0.2, 0.16, P['straw'])   # 貨堆
    # 船
    junk(m, 0.9, -0.85, 0.15, 1.0, detail); junk(m, -1.5, -1.0, -0.5, 0.9, detail)
    if detail: junk(m, 0.2, -1.9, 0.9, 0.8, detail)
    return m, (1.65, 0.35, 2.3), 3.8

# ---------------- 村落 ----------------
def build_village(var, detail):
    rnd = random.Random(f'vil{var}'); m = Mesh()
    m.box(0, 0, -0.86, 2.6, 2.0, 0.8, P['earth'])
    m.box(0.1, 0.0, -0.02, 0.7, 0.55, 0.05, P['court'])    # 打穀場
    if detail:
        for k in range(3): m.cyl(0.1 + (k - 1) * 0.2, 0.02, 0.02, 0.07, 0.0, 0.16, P['straw'], seg=6)   # 草垛
    n = 5 + var % 3
    for k in range(n):
        a = k / n * math.pi * 2 + rnd.random() * 0.5; r = 0.7 + rnd.random() * 0.25
        x, y = math.cos(a) * r * 1.2, math.sin(a) * r * 0.85
        m.house(x, y, 0, 0.42 + rnd.random() * 0.12, 0.24, a + math.pi / 2 if rnd.random() < 0.5 else 0, thatch=rnd.random() < 0.7, detail=detail)
    if var % 2 == 0 and detail:   # 小祠堂
        m.hall(-0.15, 0.62, 0, 0.36, 0.26, base=0.05, detail=False)
    for k in range(6 if detail else 3):
        a = rnd.random() * math.pi * 2; r = 1.0 + rnd.random() * 0.25
        m.tree(math.cos(a) * r * 1.2, math.sin(a) * r * 0.9, 0, 0.16 + rnd.random() * 0.05, rnd, detail)
    return m, (0, 0, 0.8), 2.4

# ---------------- 輸出 ----------------
def clear():
    for ob in list(bpy.data.objects): bpy.data.objects.remove(ob, do_unlink=True)
    for me in list(bpy.data.meshes): bpy.data.meshes.remove(me)

def materials():
    body = bpy.data.materials.get('body') or bpy.data.materials.new('body')
    body.use_nodes = True; nt = body.node_tree
    bsdf = nt.nodes.get('Principled BSDF')
    if not any(n.type == 'VERTEX_COLOR' for n in nt.nodes):
        vc = nt.nodes.new('ShaderNodeVertexColor'); vc.layer_name = 'Col'
        nt.links.new(vc.outputs['Color'], bsdf.inputs['Base Color'])
    bsdf.inputs['Roughness'].default_value = 0.9
    ink = bpy.data.materials.get('ink') or bpy.data.materials.new('ink')
    ink.use_nodes = True; ink.use_backface_culling = True
    ink.node_tree.nodes.get('Principled BSDF').inputs['Base Color'].default_value = (0.03, 0.025, 0.02, 1)
    return body, ink

def finalize(m, name, flag, detail, outline=True):
    body, ink = materials()
    ob = m.to_object(name); ob.data.materials.append(body)
    if detail and outline:
        # 墨線：反面外殼（Solidify 翻轉法線＋材質偏移），遊戲裡只畫背面就成了輪廓線
        ob.data.materials.append(ink)
        md = ob.modifiers.new('ink', 'SOLIDIFY'); md.thickness = 0.016; md.offset = 1.0
        md.use_flip_normals = True; md.use_rim = False; md.material_offset = 1
        md.use_even_offset = False
        bpy.context.view_layer.objects.active = ob
        dg = bpy.context.evaluated_depsgraph_get(); ev = ob.evaluated_get(dg)
        me2 = bpy.data.meshes.new_from_object(ev); ob.modifiers.clear(); old = ob.data; ob.data = me2; bpy.data.meshes.remove(old)
    fl = bpy.data.objects.new('flag', None); fl.location = flag; fl.parent = ob
    bpy.context.collection.objects.link(fl)
    return ob

def export(ob, path):
    bpy.ops.object.select_all(action='DESELECT')
    ob.select_set(True)
    for c in ob.children: c.select_set(True)
    kw = dict(filepath=path, export_format='GLB', use_selection=True, export_yup=True, export_apply=True,
              export_normals=True, export_texcoords=False, export_materials='EXPORT', export_extras=False,
              export_draco_mesh_compression_enable=True, export_draco_mesh_compression_level=10,
              export_draco_position_quantization=14, export_draco_normal_quantization=8, export_draco_color_quantization=8)
    try: bpy.ops.export_scene.gltf(**kw, export_vertex_color='ACTIVE')
    except TypeError: bpy.ops.export_scene.gltf(**kw, export_colors=True)

def tris(ob): return sum(len(p.vertices) - 2 for p in ob.data.polygons)

MODELS = []
for sz in 'LMS':
    for var in (0, 1): MODELS.append((f'city{sz}{var}', lambda d, sz=sz, var=var: build_city(sz, var, d)))
MODELS.append(('pass0', lambda d: build_pass(0, d)))
MODELS.append(('port0', lambda d: build_port(0, d)))
for var in range(4): MODELS.append((f'village{var}', lambda d, var=var: build_village(var, d)))

meta = {}
for name, fn in MODELS:
    for lod, detail in (('hi', True), ('lo', False)):
        clear(); m, flag, w = fn(detail)
        ob = finalize(m, name, flag, detail)
        export(ob, f'{OUT}/{name}_{lod}.glb')
        meta.setdefault(name, {'w': w, 'flag': [flag[0], flag[2], -flag[1]]})[lod] = tris(ob)
        print(name, lod, tris(ob), 'tris')
json.dump(meta, open(f'{OUT}/models.json', 'w'), ensure_ascii=False, indent=1)

# ---------------- 預覽算繪（可選） ----------------
if PREVIEW:
    clear(); body, ink = materials()
    lay = [('cityL0', -8, 4), ('cityM0', 0, 4), ('cityS0', 7, 4), ('pass0', -9, -5), ('port0', 2.5, -4), ('village0', 8, -3), ('village1', 8, -6.5)]
    fns = dict(MODELS)
    for name, x, y in lay:
        m, flag, w = fns[name](True); ob = finalize(m, name, flag, True, outline=False); ob.location = (x, y, 0)
    g = Mesh(); g.box(0, 0, -0.5, 40, 30, 0.5, lin('#d6cbb0')); go = g.to_object('ground'); go.data.materials.append(body)
    sc = bpy.context.scene; sc.render.engine = 'CYCLES'
    if sc.render.engine == 'CYCLES': sc.cycles.samples = 48; sc.cycles.device = 'CPU'
    sc.render.resolution_x, sc.render.resolution_y = 1600, 1000
    cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam')); bpy.context.collection.objects.link(cam)
    cam.location = (0, -19, 17); cam.rotation_euler = (math.radians(47), 0, 0); cam.data.lens = 40; sc.camera = cam
    sun = bpy.data.objects.new('sun', bpy.data.lights.new('sun', 'SUN')); sun.data.energy = 3.2; sun.rotation_euler = (math.radians(40), math.radians(-25), math.radians(-30))
    bpy.context.collection.objects.link(sun)
    sc.world = sc.world or bpy.data.worlds.new('w'); sc.world.use_nodes = True
    sc.world.node_tree.nodes['Background'].inputs['Color'].default_value = (*lin('#cfc3a6'), 1); sc.world.node_tree.nodes['Background'].inputs['Strength'].default_value = 0.9
    sc.view_settings.view_transform = 'Standard'
    sc.render.filepath = PREVIEW; bpy.ops.render.render(write_still=True)
    print('preview', PREVIEW)
