# 騎兵：戟兵騎上寫實馬（無馬鐙，漢代高橋前的低鞍＋障泥）。
# 用法：blender -b human.blend --python cav.py --python export.py -- OUT   （cav.py 自己先跑 outfit2 與 anim）
import bpy, sys, math, os
from mathutils import Vector, Matrix
exec(open('/root/w3d/outfit2.py').read()); exec(open('/root/w3d/anim.py').read())   # 共用 pbr/put/aimb/ik/point_ji/key
HB = '/root/w3d/horse/horse.blend'
with bpy.data.libraries.load(HB, link=False) as (src, dst):
    dst.objects = list(src.objects); dst.actions = [n for n in src.actions if n.startswith('H_')]
for o in dst.objects: sc.collection.objects.link(o)
for a in bpy.data.actions:
    if a.name.startswith('H_'): a.use_fake_user = True
hr = bpy.data.objects['horse_rig']; hb_ = bpy.data.objects['horse_body']
hr.data.pose_position = 'REST'; upd()
# 馬背最高點（鞍座）
top = max((v.co for v in hb_.data.vertices if abs(v.co.x) < 0.06 and abs(v.co.y - 0.02) < 0.08), key=lambda c: c.z)
SEAT = Vector((0, 0.03, top.z + 0.05))
print('SEAT', SEAT)

# ---------- 鞍與障泥（縮包在馬背上） ----------
M_SAD = pbr('saddle', 'brown_leather', 6, (0.08, 0.035, 0.02), 0.9, 0.8, 0, 1.0)
M_CLOTH = pbr('zhangni', 'rough_linen', 4, (0.1, 0.012, 0.01), 1.0, 1.0, 0, 1.2, 0.1)
def wrap_part(name, verts_fn, mat, off, thick):
    bm = bmesh.new(); grid = verts_fn(bm)
    me = bpy.data.meshes.new(name); bm.to_mesh(me); bm.free()
    o = bpy.data.objects.new(name, me); sc.collection.objects.link(o); put(o, mat)
    sw = o.modifiers.new('sw', 'SHRINKWRAP'); sw.target = hb_; sw.wrap_method = 'PROJECT'; sw.use_negative_direction = True; sw.use_positive_direction = True; sw.offset = off
    so = o.modifiers.new('so', 'SOLIDIFY'); so.thickness = thick; so.offset = 1
    bpy.context.view_layer.objects.active = o; bpy.ops.object.select_all(action='DESELECT'); o.select_set(True)
    bpy.ops.object.modifier_apply(modifier='sw'); bpy.ops.object.modifier_apply(modifier='so')
    for p in o.data.polygons: p.use_smooth = True
    return o
def saddle_verts(bm):
    nx, ny = 10, 8; rows = []
    for j in range(ny + 1):
        y = -0.24 + 0.5 * j / ny; row = []
        for i in range(nx + 1):
            a = (i / nx - 0.5) * 2.2   # 從背脊往兩側彎下
            row.append(bm.verts.new((math.sin(a) * 0.36, y, SEAT.z - 0.05 + 0.25 * math.cos(a) - 0.25)))
        rows.append(row)
    for j in range(ny):
        for i in range(nx): bm.faces.new((rows[j][i], rows[j][i + 1], rows[j + 1][i + 1], rows[j + 1][i]))
    return rows
sad = wrap_part('saddle', saddle_verts, M_SAD, 0.015, 0.035)
# 鞍前後的低橋（實心木板，只高出座面幾公分）
for y0 in (-0.24, 0.26):
    bpy.ops.mesh.primitive_cylinder_add(radius=0.19, depth=0.035, vertices=20, location=(0, y0, SEAT.z - 0.1), rotation=(math.pi / 2, 0, 0))
    t = bpy.context.object; put(t, M_SAD)
    bm = bmesh.new(); bm.from_mesh(t.data); bmesh.ops.delete(bm, geom=[v for v in bm.verts if v.co.y < -0.001], context='VERTS'); bm.to_mesh(t.data); bm.free()
    t.scale = (1, 1, 0.8 if y0 < 0 else 0.6)
    bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
    bpy.context.view_layer.objects.active = sad; bpy.ops.object.select_all(action='DESELECT'); t.select_set(True); sad.select_set(True); bpy.ops.object.join()
def cloth_verts(bm):
    rows = []
    for j in range(7):
        z = SEAT.z - 0.16 - 0.42 * j / 6; row = []
        for i in range(9):
            y = -0.3 + 0.62 * i / 8
            row.append([bm.verts.new((sx * 0.5, y, z)) for sx in (-1, 1)])
        rows.append(row)
    for s in range(2):
        for j in range(6):
            for i in range(8):
                f = (rows[j][i][s], rows[j][i + 1][s], rows[j + 1][i + 1][s], rows[j + 1][i][s])
                bm.faces.new(f if s else f[::-1])
    return rows
zn = wrap_part('zhangni', cloth_verts, M_CLOTH, 0.03, 0.012)
for o in (sad, zn):
    o.vertex_groups.clear(); g = o.vertex_groups.new(name='H_spine'); g.add(range(len(o.data.vertices)), 1.0, 'REPLACE')
    md = o.modifiers.new('arm', 'ARMATURE'); md.object = hr; o.parent = hr   # 跟著馬一起移動（export 會把馬移開烘焙）

# ---------- 騎姿 ----------
# 騎手跟著馬背（H_spine）上下起伏與俯仰：每一格先取馬在該格的姿勢，再擺騎手
P0 = pb['pelvis'].bone.head_local.copy()
hr.data.pose_position = 'POSE'
def hseat(hact, f):
    a = bpy.data.actions[hact]; hr.animation_data.action = a
    if a.slots: hr.animation_data.action_slot = a.slots[0]
    sc.frame_set(f); upd()
    sp = hr.pose.bones['H_spine']; M = hr.matrix_world @ sp.matrix @ sp.bone.matrix_local.inverted()
    return M @ SEAT, M.to_quaternion()
def seat(tgt, q):
    p = pb['pelvis']; p.location = Vector((0, 0, 0)); upd()
    d = (rig.matrix_world.inverted() @ (tgt + Vector((0, 0, 0.1)))) - P0
    p.location = p.bone.matrix_local.to_3x3().inverted() @ d; upd()
    ax, an = q.to_axis_angle()
    if abs(an) > 1e-4: rotb('pelvis', ax, an)
    for s, sg in (('l', 1), ('r', -1)):
        aimb('thigh_' + s, q @ Vector((0.6 * sg, -0.55, -0.6)))
        aimb('calf_' + s, q @ Vector((0.18 * sg, 0.12, -1)))
        aimb('foot_' + s, q @ Vector((0.08 * sg, -1, -0.7)))
HACT = None
def rider(f, lean=0.1, rh=Vector((-0.24, -0.12, 0.3)), d=Vector((0.05, -0.25, 1)), sway=0.0, head=0.0, slump=0.0, side=0.0):
    tgt, q = hseat(HACT, f)
    reset(); seat(tgt, q)
    X, Y = q @ Vector((1, 0, 0)), q @ Vector((0, 1, 0))
    if lean: rotb('spine_01', X, lean * 0.5); rotb('spine_02', X, lean * 0.5)
    if sway: rotb('spine_02', Y, sway)
    if side: rotb('spine_01', Y, side * 0.5); rotb('spine_02', Y, side * 0.5)
    if slump: rotb('spine_03', Y, slump); rotb('neck_01', X, slump * 0.6)
    if head: rotb('neck_01', X, head)
    base = pb['pelvis'].head
    ik('r', base + q @ rh, q @ Vector((-1, 0.3, -0.6))); point_ji(q @ d)
    ik('l', base + q @ Vector((0.12, -0.38, 0.2 - slump * 0.2)), q @ Vector((1, 0, -0.8)))   # 左手握韁
    key(None, f)
def clip_r(name, hact, n, fn):
    global HACT; HACT = hact
    act = bpy.data.actions.new('C_' + name); act.use_fake_user = True; rig.animation_data.action = act
    for f in range(1, n + 1): fn(f, (f - 1) / (n - 1))
TAU = math.tau
hp = hr.pose.bones
def hrot(n, axis, ang):
    p = hp[n]; m = p.matrix.copy(); nm = Matrix.Rotation(ang, 4, axis) @ m.to_3x3().to_4x4(); nm.translation = m.translation; p.matrix = nm; upd()
def hkey(f):
    for p in hp: p.keyframe_insert('rotation_quaternion', frame=f); p.keyframe_insert('location', frame=f)
hd = bpy.data.actions.new('H_death2'); hd.use_fake_user = True; hr.animation_data.action = hd
PIV = Vector((0.42, 0, 0))
def ease(x): x = max(0, min(1, x)); return x * x * (3 - 2 * x)
for f in range(1, 26):
    t = (f - 1) / 24
    for p in hp: p.matrix_basis = Matrix.Identity(4)
    upd()
    buck = ease(t / 0.3); roll = 1.5 * ease((t - 0.2) / 0.55) ** 1.6 + 0.06 * math.sin(max(0, t - 0.75) / 0.25 * math.pi)
    sink = 0.12 * buck * (1 - ease((t - 0.3) / 0.3))
    r = hp['H_root']; M = Matrix.Translation(PIV) @ Matrix.Rotation(roll, 4, 'Y') @ Matrix.Translation(-PIV) @ Matrix.Translation((0, 0, -sink))
    r.matrix = M @ r.bone.matrix_local; upd()
    for sd in ('L', 'R'):
        hrot('H_f_fore.' + sd, M.to_3x3() @ Vector((1, 0, 0)), -0.6 * buck * (1 - ease((t - 0.4) / 0.4)))
    hrot('H_neck1', M.to_3x3() @ Vector((1, 0, 0)), -0.25 * buck)
    hrot('H_neck1', M.to_3x3() @ Vector((0, 1, 0)), 0.5 * ease((t - 0.55) / 0.4))
    hkey(f)
clip_r('idle', 'H_idle', 25, lambda f, t: rider(f, 0.08, sway=0.03 * math.sin(TAU * t), head=0.05 * math.sin(TAU * t)))
clip_r('walk', 'H_walk', 33, lambda f, t: rider(f, 0.1, sway=0.04 * math.sin(TAU * t)))
clip_r('run', 'H_run', 17, lambda f, t: rider(f, 0.35 + 0.05 * math.sin(TAU * t), Vector((-0.24, -0.15, 0.32)), Vector((0.0, -1, 0.55))))
def atk(f, t):
    # 戟前端平舉 → 後拉 → 前刺 → 收回
    ks = [(0.0, Vector((-0.24, -0.1, 0.32)), Vector((0, -1, 0.5)), 0.35), (0.3, Vector((-0.26, 0.14, 0.4)), Vector((0, -1, 0.35)), 0.25),
          (0.5, Vector((-0.14, -0.48, 0.25)), Vector((0.05, -1, -0.12)), 0.5), (0.7, Vector((-0.15, -0.45, 0.25)), Vector((0.05, -1, -0.1)), 0.5), (1.0, Vector((-0.24, -0.1, 0.32)), Vector((0, -1, 0.5)), 0.35)]
    for (t0, r0, d0, l0), (t1, r1, d1, l1) in zip(ks, ks[1:]):
        if t0 <= t <= t1:
            u = (t - t0) / (t1 - t0); u = u * u * (3 - 2 * u)
            return rider(f, l0 + (l1 - l0) * u, r0.lerp(r1, u), d0.lerp(d1, u))
clip_r('attack', 'H_run', 17, atk)
clip_r('death', 'H_death2', 25, lambda f, t: rider(f, 0.1 - 0.3 * ease(t / 0.5), Vector((-0.3, 0.05, 0.25)), Vector((-0.3, -0.5, 0.6)), slump=0.3 * ease(t / 0.5), side=0.7 * ease((t - 0.5) / 0.4)))
rig.animation_data.action = bpy.data.actions['C_idle']
hr.data.pose_position = 'REST'
CAV = {'idle': ('C_idle', 'H_idle'), 'walk': ('C_walk', 'H_walk'), 'run': ('C_run', 'H_run'), 'attack': ('C_attack', 'H_run'), 'death': ('C_death', 'H_death2')}
import json as _j; bpy.context.scene['CAV'] = _j.dumps(CAV)
print('CAV READY')
# 主將（GEN=1）：白馬
if os.environ.get('GEN'):
    for on in ('horse_body', 'horse_hair'):
        for m in bpy.data.objects[on].data.materials:
            nt = m.node_tree; bs = nt.nodes['Principled BSDF']; inp = bs.inputs['Base Color']
            if not inp.links: continue
            src = inp.links[0].from_socket
            # 白馬：原貼圖只留一點明暗細節，底色換成灰白（直接提亮會變成斑點）
            mx = nt.nodes.new('ShaderNodeMix'); mx.data_type = 'RGBA'; mx.inputs['Factor'].default_value = 0.97
            nt.links.new(src, mx.inputs[6]); mx.inputs[7].default_value = (0.78, 0.76, 0.72, 1) if on == 'horse_body' else (0.86, 0.84, 0.8, 1)
            nt.links.new(mx.outputs[2], inp)
    print('GEN white horse')
# 主將：披風（肩到腰，深絳色）＋兜鍪頂上紅纓
if os.environ.get('GEN'):
    rig.data.pose_position = 'REST'; upd()
    hb = bpy.data.objects['Human']; dg_ = bpy.context.evaluated_depsgraph_get(); me_ = hb.evaluated_get(dg_).to_mesh()
    BV = [hb.matrix_world @ v.co for v in me_.vertices]
    def back_y(z, x):   # 身體在 (x, z) 附近最靠後（+y）的位置
        c = [v.y for v in BV if abs(v.z - z) < 0.03 and abs(v.x - x) < 0.04]
        return max(c) if c else None
    zt = max(v.z for v in BV if abs(v.x) < 0.05 and v.y > 0) ; zt = pb['neck_01'].head.z - 0.02
    zb = pb['pelvis'].head.z + 0.02
    bm = bmesh.new(); NX, NZ = 10, 9; rows = []
    for j in range(NZ + 1):
        u = j / NZ; z = zt + (zb - zt) * u; half = 0.17 + 0.13 * u; row = []
        for i in range(NX + 1):
            s_ = i / NX * 2 - 1; x = s_ * half
            by = back_y(z, max(-0.2, min(0.2, x))) or 0.12
            y = by + 0.085 + 0.03 * u - 0.05 * s_ * s_ * (1 - u * 0.5)   # 從背後包到兩肩，下擺稍外飄
            if j == 0: y -= 0.03 * (1 - abs(s_))
            row.append(bm.verts.new((x, y, z - 0.02 * math.sin(s_ * math.pi * 3) * u * 0.3)))
        rows.append(row)
    for j in range(NZ):
        for i in range(NX): bm.faces.new((rows[j][i], rows[j + 1][i], rows[j + 1][i + 1], rows[j][i + 1]))
    cme = bpy.data.meshes.new('cape'); bm.to_mesh(cme); bm.free(); cape = bpy.data.objects.new('cape', cme); sc.collection.objects.link(cape)
    so_ = cape.modifiers.new('so', 'SOLIDIFY'); so_.thickness = 0.008; so_.offset = 1
    bpy.context.view_layer.objects.active = cape; bpy.ops.object.select_all(action='DESELECT'); cape.select_set(True); bpy.ops.object.modifier_apply(modifier='so')
    for p_ in cape.data.polygons: p_.use_smooth = True
    put(cape, pbr('cape', 'rough_linen', 5, (0.42, 0.03, 0.035), 1.0, 0.9, 0, 1.0, 0.25))
    # 紅纓：兜鍪頂上一束
    cr = bpy.data.objects['crown']; top = max((cr.matrix_world @ Vector(c)).z for c in cr.bound_box)
    cx = sum((cr.matrix_world @ Vector(c)).x for c in cr.bound_box) / 8; cy = sum((cr.matrix_world @ Vector(c)).y for c in cr.bound_box) / 8
    bpy.ops.mesh.primitive_cone_add(vertices=10, radius1=0.012, radius2=0.055, depth=0.16, location=(cx, cy + 0.02, top + 0.07), rotation=(-0.35, 0, 0))
    pl = bpy.context.object; pl.name = 'plume'
    bm = bmesh.new(); bm.from_mesh(pl.data)
    for v in bm.verts:
        if v.co.z > 0.05: v.co.x *= 1.15; v.co.y += 0.03
    bm.to_mesh(pl.data); bm.free()
    for p_ in pl.data.polygons: p_.use_smooth = True
    put(pl, pbr('plume', 'rough_linen', 8, (0.55, 0.03, 0.03), 1.0, 1.0, 0, 1.0, 0.4))
    hb.evaluated_get(dg_).to_mesh_clear()
    rig.data.pose_position = 'POSE'
    sc['EXTRA'] = _j.dumps({'cape': 260, 'plume': 60})
    print('GEN cape+plume', len(cape.data.vertices), top)
