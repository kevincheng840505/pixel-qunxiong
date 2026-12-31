# 漢代戟兵樣品 v2：真的一片片札甲、兜鍪、卜字戟，照片級布料與金屬貼圖，自然站姿
import bpy, bmesh, math, random, os, sys
from mathutils import Vector, Matrix, Quaternion
from mathutils.bvhtree import BVHTree
from mathutils.kdtree import KDTree
random.seed(7)
TEX = os.path.expanduser('~/w3d/tex/')
UNIT = os.environ.get('UNIT', 'ji')   # ji 戟兵 / dao 刀盾兵 / nu 弩兵
b = bpy.data.objects['Human']; rig = bpy.data.objects['Human.rig']; sc = bpy.context.scene
BONES = {x.name for x in rig.data.bones}
# MakeHuman 的身形是 shape key，先烘進網格，之後量到的座標才是真的身形
if b.data.shape_keys:
    with bpy.context.temp_override(object=b, active_object=b, selected_objects=[b]):
        bpy.ops.object.shape_key_remove(all=True, apply_mix=True)
def jc(name):
    gi = b.vertex_groups[name].index; pts = [v.co for v in b.data.vertices if any(g.group == gi and g.weight > 0.5 for g in v.groups)]
    return sum(pts, Vector()) / len(pts)
J = {k: jc('joint-' + k) for k in ['head', 'head-2', 'neck', 'spine-1', 'spine-2', 'spine-3', 'pelvis', 'l-knee', 'l-ankle', 'l-shoulder', 'l-elbow', 'l-hand', 'l-upper-leg', 'jaw', 'l-eye']}

def extract(group, name, keep=None):
    o = b.copy(); o.data = b.data.copy(); o.name = name; sc.collection.objects.link(o)
    for m in list(o.modifiers):
        if m.type == 'MASK': o.modifiers.remove(m)
    o.data.materials.clear()
    gi = o.vertex_groups[group].index if group else None
    bm = bmesh.new(); bm.from_mesh(o.data); dl = bm.verts.layers.deform.active
    names = {g.index: g.name for g in o.vertex_groups}
    def dom(v):
        best, bw = None, 0
        for k, w in v[dl].items():
            if names[k] in BONES and w > bw: best, bw = names[k], w
        return best
    kill = [v for v in bm.verts if (gi is not None and (gi not in v[dl] or v[dl][gi] < 0.5)) or (keep and not keep(v, dom(v)))]
    bmesh.ops.delete(bm, geom=kill, context='VERTS')
    bm.to_mesh(o.data); bm.free(); return o
def offset(o, d):
    bm = bmesh.new(); bm.from_mesh(o.data); bm.normal_update()
    for v in bm.verts: v.co += v.normal * (d(v) if callable(d) else d)
    bm.to_mesh(o.data); bm.free()
def finish(o, thick=0.004, sub=1):
    if thick: m = o.modifiers.new('sol', 'SOLIDIFY'); m.thickness = thick; m.offset = 1
    if sub: s = o.modifiers.new('sub', 'SUBSURF'); s.levels = s.render_levels = sub
    # 骨架變形放最後（先在靜止姿勢加厚、細分）
    a = o.modifiers.get('Armature')
    if a: o.modifiers.move(o.modifiers.find('Armature'), len(o.modifiers) - 1)
    for p in o.data.polygons: p.use_smooth = True

# ---------- 材質（Poly Haven CC0 貼圖，三面投影） ----------
def N(nt, t, **kw):
    n = nt.nodes.new(t)
    for k, v in kw.items(): setattr(n, k, v)
    return n
def L(nt, a, b): nt.links.new(a, b)
def img(nt, name, scale, color=True, vec=None):
    p = TEX + name
    if not os.path.exists(p): return None
    t = N(nt, 'ShaderNodeTexImage', projection='BOX', projection_blend=0.3)
    t.image = bpy.data.images.load(p, check_existing=True)
    if not color: t.image.colorspace_settings.name = 'Non-Color'
    if vec is None:
        tc = N(nt, 'ShaderNodeTexCoord'); mp = N(nt, 'ShaderNodeMapping'); mp.inputs['Scale'].default_value = (scale, scale, scale)
        L(nt, tc.outputs['Object'], mp.inputs['Vector']); vec = mp.outputs['Vector']
    L(nt, vec, t.inputs['Vector']); return t
def pbr(name, tex, scale, tint=(1, 1, 1), tint_mix=1.0, rough_mul=1.0, metal=None, nstr=1.0, sheen=0.0, var=False):
    m = bpy.data.materials.new(name); m.use_nodes = True; nt = m.node_tree; bs = nt.nodes['Principled BSDF']
    tc = N(nt, 'ShaderNodeTexCoord'); mp = N(nt, 'ShaderNodeMapping'); mp.inputs['Scale'].default_value = (scale,) * 3
    L(nt, tc.outputs['Object'], mp.inputs['Vector']); v = mp.outputs['Vector']
    d = img(nt, tex + '_diff.jpg', scale, True, v)
    col = d.outputs['Color'] if d else None
    if col is None: bs.inputs['Base Color'].default_value = (*tint, 1)
    if tint != (1, 1, 1) and col is not None:
        # 去色後上色：保留紋理明暗
        bw = N(nt, 'ShaderNodeRGBToBW'); L(nt, col, bw.inputs[0])
        g = N(nt, 'ShaderNodeMath', operation='MULTIPLY'); g.inputs[1].default_value = 2.2; L(nt, bw.outputs[0], g.inputs[0])
        mx = N(nt, 'ShaderNodeMix', data_type='RGBA', blend_type='MULTIPLY'); mx.inputs['Factor'].default_value = 1
        mx.inputs[7].default_value = (*tint, 1); L(nt, g.outputs[0], mx.inputs[6])
        mx2 = N(nt, 'ShaderNodeMix', data_type='RGBA'); mx2.inputs['Factor'].default_value = tint_mix; L(nt, col, mx2.inputs[6]); L(nt, mx.outputs[2], mx2.inputs[7])
        col = mx2.outputs[2]
    if var and col is not None:
        # 每片札的明暗略有不同（頂點色 R 存亂數）
        ca = N(nt, 'ShaderNodeVertexColor'); ca.layer_name = 'var'
        mr = N(nt, 'ShaderNodeMapRange'); mr.inputs['To Min'].default_value = 0.7; mr.inputs['To Max'].default_value = 1.15; L(nt, ca.outputs['Color'], mr.inputs['Value'])
        mx3 = N(nt, 'ShaderNodeMix', data_type='RGBA', blend_type='MULTIPLY'); mx3.inputs['Factor'].default_value = 1; L(nt, col, mx3.inputs[6]); L(nt, mr.outputs[0], mx3.inputs[7]); col = mx3.outputs[2]
    if col: L(nt, col, bs.inputs['Base Color'])
    r = img(nt, tex + '_rough.jpg', scale, False, v)
    if r:
        rm = N(nt, 'ShaderNodeMath', operation='MULTIPLY'); rm.inputs[1].default_value = rough_mul; L(nt, r.outputs['Color'], rm.inputs[0]); L(nt, rm.outputs[0], bs.inputs['Roughness'])
    a = img(nt, tex + '_arm.jpg', scale, False, v)
    if metal is None and a:
        sp = N(nt, 'ShaderNodeSeparateColor'); L(nt, a.outputs['Color'], sp.inputs[0]); L(nt, sp.outputs['Blue'], bs.inputs['Metallic'])
    elif metal is not None: bs.inputs['Metallic'].default_value = metal
    n = img(nt, tex + '_nor.jpg', scale, False, v)
    if n:
        nm = N(nt, 'ShaderNodeNormalMap'); nm.inputs['Strength'].default_value = nstr; L(nt, n.outputs['Color'], nm.inputs['Color']); L(nt, nm.outputs['Normal'], bs.inputs['Normal'])
    bs.inputs['Sheen Weight'].default_value = sheen
    return m
M_ROBE = pbr('robe', 'rough_linen', 5, (0.12, 0.012, 0.008), 1.0, 1.05, 0, 1.3, 0.1)
M_PANTS = pbr('pants', 'poly_wool_herringbone', 8, (0.1, 0.085, 0.07), 1.0, 1.0, 0, 0.8, 0.3)
M_WRAP = pbr('wrap', 'hessian_230', 10, (0.36, 0.31, 0.23), 0.8, 1.0, 0, 1.2, 0.2)
def spiral(m):
    nt = m.node_tree; bs = nt.nodes['Principled BSDF']
    tc = N(nt, 'ShaderNodeTexCoord'); wv = N(nt, 'ShaderNodeTexWave', wave_type='BANDS', bands_direction='DIAGONAL'); wv.inputs['Scale'].default_value = 28; wv.inputs['Distortion'].default_value = 1.5
    L(nt, tc.outputs['Object'], wv.inputs['Vector'])
    mr = N(nt, 'ShaderNodeMapRange'); mr.inputs['From Min'].default_value = 0.0; mr.inputs['From Max'].default_value = 0.25; L(nt, wv.outputs['Fac'], mr.inputs['Value'])
    bp = N(nt, 'ShaderNodeBump'); bp.inputs['Strength'].default_value = 0.6; bp.inputs['Distance'].default_value = 0.003; L(nt, mr.outputs[0], bp.inputs['Height'])
    old = bs.inputs['Normal'].links[0].from_socket if bs.inputs['Normal'].links else None
    if old: L(nt, old, bp.inputs['Normal'])
    L(nt, bp.outputs['Normal'], bs.inputs['Normal'])
spiral(M_WRAP)
M_SHOE = pbr('shoe', 'brown_leather', 6, (0.09, 0.06, 0.045), 0.9, 1.0, 0, 1.0)
def ironmat(name, base=(0.16, 0.155, 0.15)):
    m = bpy.data.materials.new(name); m.use_nodes = True; nt = m.node_tree; bs = nt.nodes['Principled BSDF']
    tc = N(nt, 'ShaderNodeTexCoord')
    no = N(nt, 'ShaderNodeTexNoise'); no.inputs['Scale'].default_value = 180; no.inputs['Detail'].default_value = 10; L(nt, tc.outputs['Object'], no.inputs['Vector'])
    no2 = N(nt, 'ShaderNodeTexNoise'); no2.inputs['Scale'].default_value = 30; no2.inputs['Detail'].default_value = 6; L(nt, tc.outputs['Object'], no2.inputs['Vector'])
    ca = N(nt, 'ShaderNodeVertexColor'); ca.layer_name = 'var'
    v = N(nt, 'ShaderNodeMapRange'); v.inputs['To Min'].default_value = 0.75; v.inputs['To Max'].default_value = 1.2; L(nt, ca.outputs['Color'], v.inputs['Value'])
    rust = N(nt, 'ShaderNodeMapRange'); rust.inputs['From Min'].default_value = 0.58; rust.inputs['From Max'].default_value = 0.72; L(nt, no2.outputs['Fac'], rust.inputs['Value'])
    c1 = N(nt, 'ShaderNodeMix', data_type='RGBA'); c1.inputs[6].default_value = (*base, 1); c1.inputs[7].default_value = (0.2, 0.11, 0.06, 1); L(nt, rust.outputs[0], c1.inputs['Factor'])
    c2 = N(nt, 'ShaderNodeMix', data_type='RGBA', blend_type='MULTIPLY'); c2.inputs['Factor'].default_value = 1; L(nt, c1.outputs[2], c2.inputs[6]); L(nt, v.outputs[0], c2.inputs[7])
    L(nt, c2.outputs[2], bs.inputs['Base Color'])
    mt = N(nt, 'ShaderNodeMath', operation='SUBTRACT'); mt.inputs[0].default_value = 0.95; L(nt, rust.outputs[0], mt.inputs[1]); L(nt, mt.outputs[0], bs.inputs['Metallic'])
    ro = N(nt, 'ShaderNodeMapRange'); ro.inputs['To Min'].default_value = 0.3; ro.inputs['To Max'].default_value = 0.62; L(nt, no.outputs['Fac'], ro.inputs['Value'])
    ro2 = N(nt, 'ShaderNodeMath', operation='MAXIMUM'); L(nt, ro.outputs[0], ro2.inputs[0]); L(nt, rust.outputs[0], ro2.inputs[1]); L(nt, ro2.outputs[0], bs.inputs['Roughness'])
    bp = N(nt, 'ShaderNodeBump'); bp.inputs['Strength'].default_value = 0.25; bp.inputs['Distance'].default_value = 0.0008; L(nt, no.outputs['Fac'], bp.inputs['Height']); L(nt, bp.outputs['Normal'], bs.inputs['Normal'])
    return m
M_IRON = ironmat('iron')
M_HELM = ironmat('helm', (0.18, 0.175, 0.17))
M_BLADE = pbr('blade', 'metal_plate', 4, (0.55, 0.55, 0.56), 0.5, 0.55, 1.0, 0.6)
M_LACE = pbr('lace', 'leather_red_02', 14, (0.1, 0.018, 0.012), 1.0, 1.0, 0, 1.0)
M_BELT = pbr('belt', 'brown_leather', 8, (0.07, 0.05, 0.035), 0.9, 1.0, 0, 1.0)
M_POLE = pbr('pole', 'dark_wood', 3, (0.05, 0.018, 0.012), 0.9, 0.45, 0, 0.6)
M_COLLAR = pbr('collar', 'rough_linen', 8, (0.62, 0.57, 0.47), 1.0, 1.0, 0, 1.0, 0.2)
M_TASSEL = pbr('tassel', 'hessian_230', 20, (0.45, 0.04, 0.03), 1.0, 1.0, 0, 1.5)
def put(o, m): o.data.materials.clear(); o.data.materials.append(m)

kz, az = J['l-knee'].z, J['l-ankle'].z
TORSO = {'pelvis', 'spine_01', 'spine_02', 'spine_03', 'clavicle_l', 'clavicle_r', 'neck_01'}
ARM = {'upperarm_l', 'upperarm_r', 'lowerarm_l', 'lowerarm_r'}
LEG = {'thigh_l', 'thigh_r', 'calf_l', 'calf_r'}
FOOT = {'foot_l', 'foot_r', 'ball_l', 'ball_r'}
neckz, pz = J['neck'].z, J['pelvis'].z

# ---------- 衣物 ----------
top = extract('helper-tights', 'robe_top', lambda v, d: (d in TORSO or d in ARM) and v.co.z > pz - 0.06 and v.co.z < neckz + 0.0)
offset(top, lambda v: 0.007 + 0.016 * min(1, max(0, (abs(v.co.x) - 0.22) / 0.2))); put(top, M_ROBE); finish(top)
sk = extract('helper-skirt', 'robe_skirt', lambda v, d: v.co.z > kz - 0.07)
offset(sk, lambda v: 0.012 + 0.03 * max(0, (pz - v.co.z) / (pz - kz))); put(sk, M_ROBE); finish(sk)
pants = extract('helper-tights', 'pants', lambda v, d: d in LEG and kz - 0.05 < v.co.z < pz)
offset(pants, 0.004); put(pants, M_PANTS); finish(pants)
wrap = extract('helper-tights', 'legwrap', lambda v, d: d in LEG and az + 0.03 < v.co.z <= kz + 0.03)
offset(wrap, lambda v: 0.007 + 0.006 * max(0, (v.co.z - az) / (kz - az))); put(wrap, M_WRAP); finish(wrap)
shoe = extract('helper-tights', 'shoes', lambda v, d: d in FOOT or v.co.z <= az + 0.05)
offset(shoe, lambda v: 0.008 if v.co.z < 0.02 else 0.006); put(shoe, M_SHOE); finish(shoe)
col = extract('helper-tights', 'collar', lambda v, d: d in TORSO and neckz - 0.035 < v.co.z < neckz + 0.0)
offset(col, 0.009); put(col, M_COLLAR); finish(col)

# ---------- 札甲（逐排切身體斷面，取凸包外擴成整齊的圈，再一片片排上） ----------
tights = extract('helper-tights', 'tights_ref')
TK = KDTree(len(tights.data.vertices))
for v in tights.data.vertices: TK.insert(v.co, v.index)
TK.balance()
TG = [g.name for g in tights.vertex_groups]
def weights_at(p):
    co, i, d = TK.find(p)
    return {TG[g.group]: g.weight for g in tights.data.vertices[i].groups if TG[g.group] in BONES}
def hull2(pts):
    pts = sorted(set((round(x, 5), round(y, 5)) for x, y in pts))
    if len(pts) < 3: return pts
    def cr(o, a, b): return (a[0]-o[0])*(b[1]-o[1]) - (a[1]-o[1])*(b[0]-o[0])
    lo, up = [], []
    for p in pts:
        while len(lo) >= 2 and cr(lo[-2], lo[-1], p) <= 0: lo.pop()
        lo.append(p)
    for p in reversed(pts):
        while len(up) >= 2 and cr(up[-2], up[-1], p) <= 0: up.pop()
        up.append(p)
    return lo[:-1] + up[:-1]
def ring(src, o, ax, t, grow, keep=None):
    """src 在平面 o+ax*t 的斷面凸包，往外擴 grow；回傳 [(3D點, 外法向)]，逆時針"""
    ax = ax.normalized(); e1 = ax.orthogonal().normalized(); e2 = ax.cross(e1)
    bm = bmesh.new(); bm.from_mesh(src.data)
    res = bmesh.ops.bisect_plane(bm, geom=bm.verts[:] + bm.edges[:] + bm.faces[:], plane_co=o + ax * t, plane_no=ax)
    c = o + ax * t
    pts = [((v.co - c).dot(e1), (v.co - c).dot(e2)) for v in res['geom_cut'] if isinstance(v, bmesh.types.BMVert) and (keep is None or keep(v.co))]
    bm.free()
    h = hull2(pts)
    if len(h) < 3: return []
    # 重新等距取樣、平滑
    P = [Vector((x, y)) for x, y in h]
    per = sum((P[i] - P[i - 1]).length for i in range(len(P)))
    n = max(12, int(per / 0.004)); out = []
    seg = [(P[i - 1], P[i]) for i in range(len(P))]
    acc = 0; si = 0; L0 = [(a - b).length for a, b in seg]
    for k in range(n):
        s_ = k * per / n
        while si < len(seg) - 1 and acc + L0[si] < s_: acc += L0[si]; si += 1
        a, bq = seg[si]; f = (s_ - acc) / L0[si] if L0[si] else 0
        out.append(a.lerp(bq, min(1, f)))
    for it in range(6):
        out = [(out[i - 1] + out[i] * 2 + out[(i + 1) % len(out)]) / 4 for i in range(len(out))]
    cen = sum(out, Vector((0, 0))) / len(out)
    R = []
    for i, q in enumerate(out):
        tg = (out[(i + 1) % len(out)] - out[i - 1]).normalized(); nrm = Vector((tg.y, -tg.x))
        if nrm.dot(q - cen) < 0: nrm = -nrm
        q2 = q + nrm * grow
        R.append((c + e1 * q2.x + e2 * q2.y, (e1 * nrm.x + e2 * nrm.y).normalized()))
    return R
def plates_on(rings, ax, pw, ph, thick, tilt, name, mat, skip=None, lift_step=0.0015):
    out = bmesh.new(); var = out.loops.layers.color.new('var'); dl = out.verts.layers.deform.verify()
    groups = sorted(BONES); gi = {g: i for i, g in enumerate(groups)}
    up = ax.normalized(); count = 0
    for ri, R in enumerate(rings):
        if not R: continue
        per = sum((R[i][0] - R[i - 1][0]).length for i in range(len(R)))
        npl = max(4, int(per / (pw * 0.8)))
        step = len(R) / npl; off = (ri % 2) * 0.5
        for k in range(npl):
            j = int((k + off) * step) % len(R)
            p, nrm = R[j]
            if skip and skip(p, nrm): continue
            tan = (R[(j + 1) % len(R)][0] - R[j - 1][0]).normalized()
            z = nrm; yv = (up - z * up.dot(z)).normalized(); xv = yv.cross(z)
            basis = Matrix((xv, yv, z)).transposed().to_4x4()
            M = Matrix.Translation(p + z * (ri * lift_step) - yv * ph * 0.3) @ basis @ Matrix.Rotation(tilt + random.uniform(-0.01, 0.01), 4, 'X') @ Matrix.Rotation(random.uniform(-0.008, 0.008), 4, 'Z')
            wts = weights_at(p); r = random.random(); vs = []
            for (x, y, zz) in [(-1, -1, 0), (1, -1, 0), (1, 0.82, 0), (-1, 0.82, 0), (-1, -1, 1), (1, -1, 1), (1, 0.82, 1), (-1, 0.82, 1), (0.55, 1, 1), (-0.55, 1, 1), (0.55, 1, 0), (-0.55, 1, 0)]:
                vv = out.verts.new(M @ Vector((x * pw / 2, y * ph / 2, zz * thick)))
                for g, w in wts.items(): vv[dl][gi[g]] = w
                vs.append(vv)
            for f in [(0, 1, 5, 4), (1, 2, 6, 5), (3, 0, 4, 7), (0, 3, 11, 10, 2, 1), (4, 5, 6, 8, 9, 7), (2, 10, 8, 6), (10, 11, 9, 8), (11, 3, 7, 9)]:
                try:
                    fc = out.faces.new([vs[i] for i in f])
                    for lp in fc.loops: lp[var] = (r, r, r, 1)
                except ValueError: pass
            count += 1
    o = bpy.data.objects.new(name, bpy.data.meshes.new(name)); sc.collection.objects.link(o)
    for g in groups: o.vertex_groups.new(name=g)
    out.to_mesh(o.data); out.free(); put(o, mat)
    am = o.modifiers.new('Armature', 'ARMATURE'); am.object = rig
    m = o.modifiers.new('bev', 'BEVEL'); m.width = 0.0006; m.segments = 1; o.modifiers.move(o.modifiers.find('bev'), 0)
    print(name, 'plates', count); return o
Z = Vector((0, 0, 1))
PH, PW = 0.06, 0.025
torso = extract('helper-tights', 'torso_ref', lambda v, d: d in TORSO and abs(v.co.x) < 0.2)
z0, z1 = pz - 0.06, neckz - 0.09
rs = []
t = z1
while t > z0: rs.append(ring(torso, Vector((0, 0, 0)), Z, t, 0.026)); t -= PH * 0.7
cu = plates_on(rs[::-1], Z, PW, PH, 0.0022, 0.06, 'cuirass', M_IRON)
# 甲帶（每排上緣一道紅皮條）
def laces(rings, ax, h, name):
    bm = bmesh.new(); dl = bm.verts.layers.deform.verify(); groups = sorted(BONES); gi = {g: i for i, g in enumerate(groups)}
    for ri, R in enumerate(rings):
        if not R: continue
        vs = []
        for p, nrm in R[::3]:
            wts = weights_at(p)
            a = bm.verts.new(p + nrm * (0.0032 + ri * 0.0015) + ax * (h * 0.24)); c = bm.verts.new(p + nrm * (0.0032 + ri * 0.0015) + ax * (h * 0.2))
            for vv in (a, c):
                for g, w in wts.items(): vv[dl][gi[g]] = w
            vs.append((a, c))
        for i in range(len(vs)):
            a, c = vs[i - 1], vs[i]
            if (a[0].co - c[0].co).length < 0.05: bm.faces.new((a[0], c[0], c[1], a[1]))
    o = bpy.data.objects.new(name, bpy.data.meshes.new(name)); sc.collection.objects.link(o)
    for g in groups: o.vertex_groups.new(name=g)
    bm.to_mesh(o.data); bm.free(); put(o, M_LACE)
    am = o.modifiers.new('Armature', 'ARMATURE'); am.object = rig; return o
laces(rs[::-1], Z, PH, 'cuirass_lace')
# 內襯
inner = extract('helper-tights', 'cuirass_lining', lambda v, d: d in TORSO and z0 - 0.01 < v.co.z < z1 + 0.03 and abs(v.co.x) < 0.2)
offset(inner, 0.016); put(inner, M_LACE); finish(inner, 0.003, 1)
# 披膊
def pauldron(side):
    sgn = 1 if side == 'l' else -1
    s0 = Vector((J['l-shoulder'].x * sgn, J['l-shoulder'].y, J['l-shoulder'].z)); e0 = Vector((J['l-elbow'].x * sgn, J['l-elbow'].y, J['l-elbow'].z))
    ax = (s0 - e0).normalized()
    arm = extract('helper-tights', 'arm_ref', lambda v, d: d in {'upperarm_' + side})
    rr = [ring(arm, s0, ax, -(0.0 + i * 0.042), 0.028) for i in range(4)]
    o = plates_on(rr[::-1], ax, 0.028, 0.056, 0.0022, 0.07, 'pauldron_' + side, M_IRON)
    bpy.data.objects.remove(arm); return o
pauldron('l'); pauldron('r')
belt = extract('helper-tights', 'belt', lambda v, d: abs(v.co.z - (J['spine-3'].z - 0.03)) < 0.022 and d in TORSO)
offset(belt, 0.032); put(belt, M_BELT); finish(belt, 0.006, 1)

# ---------- 兜鍪：頂上覆一塊圓頂，往下一圈圈豎長札，前面留出臉 ----------
head = extract('body', 'head_ref', lambda v, d: v.co.z > neckz - 0.05 and Vector((v.co.x, v.co.y)).length < 0.14)
hz = max(v.co.z for v in head.data.vertices); ez = J['l-eye'].z
hc = Vector((0, -0.005, 0))
hrings, hts = [], []
t = hz - 0.04
while t > neckz + 0.0:
    hrings.append(ring(head, hc, Z, t, 0.012 + max(0, (ez - t)) * 0.05)); hts.append(t); t -= 0.034
def face(p, nrm):
    return p.z < ez + 0.055 and nrm.y < -0.42
print('HR', round(hz,3), round(ez,3), [ (round(t,3), len(r)) for t, r in zip(hts, hrings)])
plates_on(hrings[::-1], Z, 0.022, 0.06, 0.002, 0.03, 'helmet_lam', M_HELM, skip=face, lift_step=0.0011)
# 頂盔：最上一圈封頂成圓頂，頂上一顆小鈕
top = hrings[0]
bm = bmesh.new(); ap = Vector((0, -0.005, hz + 0.018))
cv = [bm.verts.new(p + n * 0.006 + Vector((0, 0, 0.004))) for p, n in top[::2]]
mid = [bm.verts.new(p.lerp(ap, 0.5) + n * 0.004 + Vector((0, 0, 0.026))) for p, n in top[::2]]
apv = bm.verts.new(ap)
for i in range(len(cv)):
    bm.faces.new((cv[i - 1], cv[i], mid[i], mid[i - 1])); bm.faces.new((mid[i - 1], mid[i], apv))
cm = bpy.data.meshes.new('crown'); bm.to_mesh(cm); bm.free()
crown = bpy.data.objects.new('crown', cm); sc.collection.objects.link(crown); put(crown, M_HELM)
crown.vertex_groups.new(name='head'); crown.vertex_groups['head'].add(list(range(len(cm.vertices))), 1.0, 'REPLACE')
am = crown.modifiers.new('Armature', 'ARMATURE'); am.object = rig; finish(crown, 0.003, 2)
bpy.ops.mesh.primitive_uv_sphere_add(radius=0.012, location=ap + Vector((0, 0, 0.006))); kn = bpy.context.object; put(kn, M_HELM)
kn.vertex_groups.new(name='head').add(list(range(len(kn.data.vertices))), 1.0, 'REPLACE'); kn.modifiers.new('Armature', 'ARMATURE').object = rig
for o in (tights, torso, head): bpy.data.objects.remove(o)

# ---------- 姿勢：雙臂自然下垂，右手握戟 ----------
bpy.context.view_layer.objects.active = rig
pb = rig.pose.bones
def aim(name, d, roll_up=None):
    p = pb[name]; bpy.context.view_layer.update()
    m = p.matrix.copy(); y = (m.to_3x3() @ Vector((0, 1, 0))).normalized()
    q = y.rotation_difference(d.normalized())
    nm = (q.to_matrix().to_4x4() @ m.to_3x3().to_4x4()); nm.translation = m.translation
    p.matrix = nm; bpy.context.view_layer.update()
if UNIT == 'nu':
    # 雙手端弩於腰前，弩口朝前
    aim('upperarm_r', Vector((-0.12, 0.12, -1)))
    aim('lowerarm_r', Vector((0.1, -1.0, 0.12)))
    aim('hand_r', Vector((0.05, -1.0, 0.0)))
    aim('upperarm_l', Vector((0.12, -0.25, -1)))
    aim('lowerarm_l', Vector((-0.45, -1.0, 0.25)))
    aim('hand_l', Vector((-0.2, -1.0, 0.0)))
elif UNIT == 'dao':
    # 左臂平舉持盾、右手持刀斜指前上
    aim('upperarm_l', Vector((0.3, -0.25, -1)))
    aim('lowerarm_l', Vector((-0.1, -1.0, 0.08)))
    aim('hand_l', Vector((-0.05, -1.0, 0.0)))
    aim('upperarm_r', Vector((-0.22, -0.1, -1)))
    aim('lowerarm_r', Vector((-0.05, -0.85, -0.45)))
    aim('hand_r', Vector((0.0, -1.0, -0.2)))
else:
    aim('upperarm_l', Vector((0.18, 0.02, -1)))
    aim('lowerarm_l', Vector((0.08, -0.25, -1)))
    aim('upperarm_r', Vector((-0.2, -0.05, -1)))
    aim('lowerarm_r', Vector((-0.02, -1.0, 0.25)))
    aim('hand_r', Vector((-0.0, -1.0, 0.15)))
for f in ['index', 'middle', 'ring', 'pinky']:
    for i, a in [(1, 1.2), (2, 1.3), (3, 0.9)]:
        for s, amt in [('r', 1.0), ('l', 1.0 if UNIT in ('dao', 'nu') else 0.35)]:
            p = pb[f'{f}_0{i}_{s}']; p.rotation_mode = 'XYZ'; p.rotation_euler = (a * amt, 0, 0)
for i, a in [(1, 0.3), (2, 0.6), (3, 0.5)]:
    p = pb[f'thumb_0{i}_r']; p.rotation_mode = 'XYZ'; p.rotation_euler = (a, 0, 0)
bpy.context.view_layer.update()

# ---------- 卜字戟 ----------
def ji():
    parts = []
    def add(o, m): put(o, m); parts.append(o); return o
    bpy.ops.mesh.primitive_cylinder_add(vertices=16, radius=0.015, depth=2.45, location=(0, 0, 1.225)); add(bpy.context.object, M_POLE)
    # 刺：細長雙刃，菱形斷面
    bm = bmesh.new()
    prof = [(0, 0.0), (0.016, 0.03), (0.014, 0.2), (0, 0.27)]
    rings = []
    for (w, h) in prof:
        rings.append([bm.verts.new((w, 0, 2.45 + 0.05 + h)), bm.verts.new((0, w * 0.22 + 0.002, 2.45 + 0.05 + h)), bm.verts.new((-w, 0, 2.45 + 0.05 + h)), bm.verts.new((0, -(w * 0.22 + 0.002), 2.45 + 0.05 + h))])
    for a, c in zip(rings, rings[1:]):
        for i in range(4): bm.faces.new((a[i], a[(i + 1) % 4], c[(i + 1) % 4], c[i]))
    # 援：橫出、微上揚的刃，連著往下的胡
    yz = 2.45 - 0.02
    pts = [(0.012, yz + 0.035), (0.23, yz + 0.085), (0.25, yz + 0.07), (0.035, yz - 0.0), (0.022, yz - 0.15), (0.0, yz - 0.15)]
    top = [bm.verts.new((x, 0.0045, z)) for x, z in pts]; bot = [bm.verts.new((x, -0.0045, z)) for x, z in pts]
    bm.faces.new(top); bm.faces.new(bot[::-1])
    for i in range(len(pts)): bm.faces.new((top[i], top[(i + 1) % len(pts)], bot[(i + 1) % len(pts)], bot[i]))
    me = bpy.data.meshes.new('jihead'); bm.to_mesh(me); bm.free()
    o = bpy.data.objects.new('jihead', me); sc.collection.objects.link(o); add(o, M_BLADE)
    # 銎（套杆的筒）
    bpy.ops.mesh.primitive_cylinder_add(vertices=12, radius=0.019, depth=0.16, location=(0, 0, 2.44)); add(bpy.context.object, M_HELM)
    # 鐏
    bpy.ops.mesh.primitive_cone_add(vertices=12, radius1=0.012, radius2=0.018, depth=0.1, location=(0, 0, 0.05)); add(bpy.context.object, M_HELM)
    # 紅纓
    for k in range(28):
        a = k / 28 * math.tau; r = 0.018 + random.random() * 0.012; ln = 0.1 + random.random() * 0.05
        bpy.ops.mesh.primitive_cylinder_add(vertices=4, radius=0.0035, depth=ln, location=(math.cos(a) * r, math.sin(a) * r, 2.37 - ln / 2))
        st = bpy.context.object; st.rotation_euler = (math.sin(a) * 0.35, -math.cos(a) * 0.35, 0); add(st, M_TASSEL)
    bpy.ops.object.select_all(action='DESELECT')
    for p in parts: p.select_set(True)
    bpy.context.view_layer.objects.active = parts[0]; bpy.ops.object.join()
    o = bpy.context.object; o.name = 'ji'
    for p in o.data.polygons: p.use_smooth = False
    return o
# ---------- 環首刀與盾（刀盾兵） ----------
M_SHIELD = pbr('shield', 'dark_wood', 2, (0.2, 0.022, 0.016), 0.85, 0.55, 0, 0.7)
M_LACQ = pbr('lacq', 'dark_wood', 3, (0.012, 0.01, 0.01), 0.95, 0.4, 0, 0.5)
def dao():
    parts = []
    def add(o, m): put(o, m); parts.append(o); return o
    # 刀身：單面刃、直身，約 0.8 m，原點在握把中間，刀尖朝 +Z
    bm = bmesh.new(); L0, L1 = 0.1, 0.9
    sec = lambda z, w, t: [bm.verts.new((0, -t, z)), bm.verts.new((w, 0, z)), bm.verts.new((0, t, z)), bm.verts.new((-0.006, 0, z))]
    rs = [sec(L0, 0.032, 0.0045), sec(L1 - 0.08, 0.03, 0.004), sec(L1, 0.0, 0.002)]
    for a, c in zip(rs, rs[1:]):
        for i in range(4): bm.faces.new((a[i], a[(i + 1) % 4], c[(i + 1) % 4], c[i]))
    bm.faces.new(rs[0][::-1])
    me = bpy.data.meshes.new('daob'); bm.to_mesh(me); bm.free()
    o = bpy.data.objects.new('daob', me); sc.collection.objects.link(o); add(o, M_BLADE)
    # 握把纏繩、環首
    bpy.ops.mesh.primitive_cylinder_add(vertices=10, radius=0.016, depth=0.2, location=(0.012, 0, -0.0)); add(bpy.context.object, M_LACE)
    bpy.ops.mesh.primitive_torus_add(major_radius=0.03, minor_radius=0.006, major_segments=16, minor_segments=6, location=(0.012, 0, -0.13), rotation=(math.pi / 2, 0, 0)); add(bpy.context.object, M_HELM)
    bpy.ops.mesh.primitive_cube_add(size=1, location=(0.012, 0, 0.105)); g = bpy.context.object; g.scale = (0.06, 0.03, 0.012); add(g, M_HELM)
    bpy.ops.object.select_all(action='DESELECT')
    for p in parts: p.select_set(True)
    bpy.context.view_layer.objects.active = parts[0]; bpy.ops.object.join()
    bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
    o = bpy.context.object; o.name = 'ji'
    return o
def shield():
    # 漢盾：上窄下寬略呈弧面的木盾，外髹紅漆、黑漆鑲邊；原點在背後握把，盾面朝 -Y
    bm = bmesh.new(); nx, nz = 8, 12; W0, W1, H = 0.42, 0.5, 0.8
    grid = []
    for j in range(nz + 1):
        z = -H / 2 + H * j / nz; w = W1 + (W0 - W1) * j / nz
        row = []
        for i in range(nx + 1):
            u = i / nx - 0.5; x = u * w; y = -0.035 - 0.06 * (1 - (2 * u) ** 2) * 0.5
            row.append(bm.verts.new((x, y, z)))
        grid.append(row)
    for j in range(nz):
        for i in range(nx):
            f = bm.faces.new((grid[j][i], grid[j][i + 1], grid[j + 1][i + 1], grid[j + 1][i]))
            f.material_index = 1 if (i in (0, nx - 1) or j in (0, nz - 1)) else 0
    me = bpy.data.meshes.new('shield'); bm.to_mesh(me); bm.free()
    o = bpy.data.objects.new('shield', me); sc.collection.objects.link(o)
    me.materials.append(M_SHIELD); me.materials.append(M_LACQ)
    so = o.modifiers.new('s', 'SOLIDIFY'); so.thickness = 0.018; so.offset = 1
    for p in me.polygons: p.use_smooth = True
    bpy.context.view_layer.objects.active = o; bpy.ops.object.select_all(action='DESELECT'); o.select_set(True)
    bpy.ops.object.modifier_apply(modifier='s')
    return o
def palm_of(side):
    hb = pb['hand_' + side]; mid = pb['middle_01_' + side]
    return rig.matrix_world @ (hb.head.lerp(mid.head, 0.75))
def to_bone(o, bone):
    bpy.context.view_layer.update()
    mw = o.matrix_world.copy(); o.parent = rig; o.parent_type = 'BONE'; o.parent_bone = bone; o.matrix_world = mw
M_BRONZE = pbr('bronze', 'rusty_metal_02', 6, (0.42, 0.28, 0.12), 0.75, 0.6, 1.0, 0.5)
def tube(bm, pts, r0, r1, seg=8):
    rings = []
    for k, p in enumerate(pts):
        t = k / (len(pts) - 1); r = r0 + (r1 - r0) * abs(2 * t - 1)
        d = (pts[min(k + 1, len(pts) - 1)] - pts[max(k - 1, 0)]).normalized()
        a = d.orthogonal().normalized(); b2 = d.cross(a)
        rings.append([bm.verts.new(p + (a * math.cos(j / seg * math.tau) + b2 * math.sin(j / seg * math.tau)) * r) for j in range(seg)])
    for A, C in zip(rings, rings[1:]):
        for j in range(seg): bm.faces.new((A[j], A[(j + 1) % seg], C[(j + 1) % seg], C[j]))
def nu():
    # 漢弩：木臂、銅弩機（懸刀在下）、髹漆弓、弦扣在牙上、臂上一支箭；原點在弩機（手握處），弩口朝 +Z、上方 +Y
    parts = []
    def add(o, m): put(o, m); parts.append(o); return o
    def box(c, d, m):
        bpy.ops.mesh.primitive_cube_add(size=1, location=c); o = bpy.context.object; o.scale = d; return add(o, m)
    box((0, 0.0, 0.14), (0.04, 0.045, 0.74), M_POLE)
    box((0, 0.03, 0.0), (0.034, 0.03, 0.13), M_BRONZE)
    box((0, -0.06, 0.02), (0.012, 0.09, 0.022), M_BRONZE)
    bm = bmesh.new()
    pts = [Vector((x, 0.0, 0.5 - 0.13 * (x / 0.55) ** 2)) for x in [i / 10 * 1.1 - 0.55 for i in range(11)]]
    tube(bm, pts, 0.019, 0.009)
    me = bpy.data.meshes.new('prod'); bm.to_mesh(me); bm.free(); o = bpy.data.objects.new('prod', me); sc.collection.objects.link(o); add(o, M_LACQ)
    bm = bmesh.new()
    for sx in (-1, 1): tube(bm, [Vector((sx * 0.545, 0.0, 0.37)), Vector((sx * 0.02, 0.035, 0.03))], 0.002, 0.002, 4)
    me = bpy.data.meshes.new('str'); bm.to_mesh(me); bm.free(); o = bpy.data.objects.new('str', me); sc.collection.objects.link(o); add(o, M_WRAP)
    bm = bmesh.new(); tube(bm, [Vector((0, 0.03, 0.02)), Vector((0, 0.03, 0.56))], 0.004, 0.004, 5)
    me = bpy.data.meshes.new('bolt'); bm.to_mesh(me); bm.free(); o = bpy.data.objects.new('bolt', me); sc.collection.objects.link(o); add(o, M_POLE)
    bpy.ops.mesh.primitive_cone_add(vertices=6, radius1=0.008, depth=0.04, location=(0, 0.03, 0.58)); add(bpy.context.object, M_BRONZE)
    bpy.ops.object.select_all(action='DESELECT')
    for p in parts: p.select_set(True)
    bpy.context.view_layer.objects.active = parts[0]; bpy.ops.object.join()
    bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
    o = bpy.context.object; o.name = 'ji'
    for p in o.data.polygons: p.use_smooth = False
    return o
if UNIT == 'nu':
    w = nu()
    d = Vector((0.03, -1.0, 0.1)).normalized()
    w.rotation_mode = 'QUATERNION'; w.rotation_quaternion = d.to_track_quat('Z', 'Y')
    w.location = palm_of('r') + Vector((0, 0, 0.02)); to_bone(w, 'hand_r')
elif UNIT == 'dao':
    w = dao()
    d = Vector((-0.04, -0.6, 0.8)).normalized()
    w.rotation_mode = 'QUATERNION'; w.rotation_quaternion = Vector((0, 0, 1)).rotation_difference(d) @ Quaternion(Vector((0, 0, 1)), math.radians(-90))
    w.location = palm_of('r'); to_bone(w, 'hand_r')
    sh = shield(); sh.rotation_euler = (0, 0, math.radians(-12))
    sh.location = palm_of('l') + Vector((0.0, 0.0, 0.0)); to_bone(sh, 'hand_l')
else:
    w = ji()
    # 杆穿過右手掌心，直立、略向前傾
    hb = pb['hand_r']; mid = pb['middle_01_r']
    palm = rig.matrix_world @ (hb.head.lerp(mid.head, 0.75))
    palm += (rig.matrix_world.to_3x3() @ (hb.matrix.to_3x3() @ Vector((0, 0, 1)))).normalized() * 0.0
    w.rotation_euler = (math.radians(-4), math.radians(3), math.radians(90))
    w.location = palm + Vector((0, 0, 0.25))
    bpy.context.view_layer.update()
    mw = w.matrix_world.copy(); w.parent = rig; w.parent_type = 'BONE'; w.parent_bone = 'hand_r'; w.matrix_world = mw
grp = b.data.materials[0].node_tree.nodes['Human.body']
grp.inputs['colorMixIn'].default_value = (0.55, 0.33, 0.2, 1); grp.inputs['colorMixInStrength'].default_value = 0.3; grp.inputs['Roughness'].default_value = 0.5
print('READY')
