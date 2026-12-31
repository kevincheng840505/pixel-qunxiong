# 戟兵動作：走、跑、待機（CMU 動捕轉骨架，右臂固定握戟），刺擊、倒地（關鍵格手調）
import bpy, sys, math
from mathutils import Matrix, Vector, Quaternion
sys.path.insert(0, '/root/w3d'); import retarget as R
sc = bpy.context.scene; rig = bpy.data.objects['Human.rig']; pb = rig.pose.bones
import os
UNIT = os.environ.get('UNIT', 'ji')
HOLD = ['clavicle_r', 'upperarm_r', 'lowerarm_r', 'hand_r'] + (['clavicle_l', 'upperarm_l', 'lowerarm_l', 'hand_l'] if UNIT in ('dao', 'nu') else [])
# outfit2 擺好的握戟姿勢（骨架空間矩陣）
bpy.context.view_layer.update()
hold = {n: pb[n].matrix.copy() for n in HOLD}
def fix_hold(p): p.matrix = hold[p.name]
fixed = {n: fix_hold for n in HOLD}
for n in R.ORDER: pb[n].matrix_basis = Matrix.Identity(4)
CLIPS = {}
def clip(name, bvh, f0, f1, n, skip=HOLD, fx=fixed):
    src = R.import_bvh(bvh)
    act = R.retarget(rig, src, f0, f1, n, name, skip=skip, fixed=fx)
    bpy.data.objects.remove(src)
    CLIPS[name] = (act, n)
clip('walk', '/root/mh/cmu/data/007/07_01.bvh', 131, 261, 24)
clip('run', '/root/mh/cmu/data/009/09_01.bvh', 37, 125, 16)
clip('idle', '/root/mh/cmu/data/077/77_02.bvh', 200, 296, 24, skip=HOLD + ['neck_01', 'head'])
print('CLIPS', {k: v[1] for k, v in CLIPS.items()})

# ---------- 手調動作 ----------
ji = bpy.data.objects['ji']
def upd(): bpy.context.view_layer.update()
def reset():
    for n in R.ORDER: pb[n].matrix_basis = Matrix.Identity(4)
    upd()
def aimb(name, d):
    p = pb[name]; m = p.matrix.copy(); y = (m.to_3x3() @ Vector((0, 1, 0))).normalized()
    q = y.rotation_difference(d.normalized()); nm = q.to_matrix().to_4x4() @ m.to_3x3().to_4x4(); nm.translation = m.translation
    p.matrix = nm; upd()
def rotb(name, axis, ang):
    p = pb[name]; m = p.matrix.copy(); nm = Matrix.Rotation(ang, 4, axis) @ m.to_3x3().to_4x4(); nm.translation = m.translation; p.matrix = nm; upd()
def ik(side, target, pole, a1='upperarm_', a2='lowerarm_'):
    """兩節解析 IK：把末端放到 target（骨架空間），中間關節朝 pole 方向"""
    up, lo = pb[a1 + side], pb[a2 + side]
    a = up.bone.length; b = lo.bone.length
    s = up.head.copy(); d = target - s; L = min(d.length, (a + b) * 0.999)
    cosA = (a * a + L * L - b * b) / (2 * a * L); A = math.acos(max(-1, min(1, cosA)))
    dn = d.normalized(); pl = (pole - dn * pole.dot(dn)).normalized()
    elbow = s + (dn * math.cos(A) + pl * math.sin(A)) * a
    aimb(a1 + side, elbow - s); aimb(a2 + side, target - pb[a2 + side].head)
# 戟杆在右手骨空間的方向（握戟姿勢時是直立）
reset()
FOOT0 = {k: pb['foot_' + k].head.copy() for k in 'lr'}
FOOTDIR = {k: (pb['foot_' + k].tail - pb['foot_' + k].head) for k in 'lr'}
for n in HOLD: pb[n].matrix = hold[n]; upd()
hm = pb['hand_r'].matrix.to_3x3()
pole_w = (rig.matrix_world.inverted().to_3x3() @ (ji.matrix_world.to_3x3() @ Vector((0, 0, 1)))).normalized()
pole_local = hm.inverted() @ pole_w
grip_off = hm.inverted() @ ((rig.matrix_world.inverted() @ ji.matrix_world.translation) - pb['hand_r'].head)
def point_ji(d):
    p = pb['hand_r']; m = p.matrix.copy(); cur = (m.to_3x3() @ pole_local).normalized()
    q = cur.rotation_difference(d.normalized()); nm = q.to_matrix().to_4x4() @ m.to_3x3().to_4x4(); nm.translation = m.translation; p.matrix = nm; upd()
def key(act, f):
    for n in R.ORDER:
        pb[n].keyframe_insert('rotation_quaternion', frame=f)
    pb['pelvis'].keyframe_insert('location', frame=f)
def body(crouch=0.0, twist=0.0, lean=0.0, stance=0.0):
    p = pb['pelvis']; p.location = Vector((0, 0, 0)); upd()
    # 下蹲：骨盆往下，大腿前傾、小腿後收
    if crouch:
        p.location = p.bone.matrix_local.to_3x3().inverted() @ Vector((0, 0, -crouch)); upd()
    # 腳踩在地上（兩節 IK），左腳在前、右腳在後
    for s, sg in (('l', 1), ('r', -1)):
        fwd = stance * (1 if s == 'l' else -0.7)
        r0 = FOOT0[s]
        ik(s, Vector((r0.x + 0.03 * sg, r0.y - fwd, r0.z)), Vector((0, -1, 0.2)), 'thigh_', 'calf_')
        aimb('foot_' + s, FOOTDIR[s])
    if twist: rotb('spine_01', Vector((0, 0, 1)), twist)
    if lean: rotb('spine_02', Vector((1, 0, 0)), lean)
def stab(f, rh, lh, d, crouch=0.12, twist=0.0, lean=0.0, stance=0.25):
    reset(); body(crouch, twist, lean, stance)
    ik('r', rh, Vector((-1, 0.3, -0.6)))
    point_ji(d)
    # 左手握在戟杆上：右手握點往前 0.45 m
    from mathutils.geometry import intersect_point_line
    A = rig.matrix_world.inverted() @ (ji.matrix_world @ Vector((0, 0, -1))); B = rig.matrix_world.inverted() @ (ji.matrix_world @ Vector((0, 0, 1)))
    hr = pb['hand_r'].head; pr, _ = intersect_point_line(hr, A, B); axis = (B - A).normalized()
    pl = pr + axis * 0.38; off = Vector((0.0, 0.0, 0.0))
    ik('l', pl + off, Vector((1, 0, -0.8)))
    key(None, f)
if UNIT == 'nu':
    from mathutils.geometry import intersect_point_line
    def shoot(f, rh, d, crouch=0.05, twist=0.0, lean=0.0, stance=0.2):
        reset(); body(crouch, twist, lean, stance)
        ik('r', rh, Vector((-1, 0.6, -0.6)))
        point_ji(d)
        # 弓要保持水平：繞弩臂轉到弩的上方朝上
        for _ in range(2):
            M3 = rig.matrix_world.inverted().to_3x3() @ ji.matrix_world.to_3x3()
            fw = (M3 @ Vector((0, 0, 1))).normalized(); up = (M3 @ Vector((0, 1, 0))); up = (up - fw * up.dot(fw)).normalized()
            want = Vector((0, 0, 1)); want = (want - fw * want.dot(fw)).normalized()
            ang = up.angle(want); sg = 1 if up.cross(want).dot(fw) > 0 else -1
            hp2 = pb['hand_r']; m = hp2.matrix.copy(); nm = Matrix.Rotation(sg * ang, 4, fw) @ m.to_3x3().to_4x4(); nm.translation = m.translation; hp2.matrix = nm; upd()
        # 左手托在弩臂前段
        fw = (rig.matrix_world.inverted().to_3x3() @ (ji.matrix_world.to_3x3() @ Vector((0, 0, 1)))).normalized()
        o = rig.matrix_world.inverted() @ ji.matrix_world.translation
        ik('l', o + fw * 0.26 + Vector((0.02, 0, -0.05)), Vector((1, 0.3, -0.8)))
        key(None, f)
    act = bpy.data.actions.new('attack'); rig.animation_data.action = act
    # 端弩 → 舉到肩頭瞄準 → 放箭後座 → 放下
    R0 = hold['hand_r'].translation.copy(); D0 = Vector((0.03, -1.0, 0.1)); RA = Vector((-0.16, -0.24, 1.36)); DA = Vector((0.0, -1.0, 0.03))
    shoot(1, R0, D0)
    shoot(6, RA, DA, 0.06, 0.12)
    shoot(10, RA, DA, 0.06, 0.12)
    shoot(12, RA + Vector((0, 0.06, 0.02)), Vector((0.0, -1.0, 0.16)), 0.06, 0.12, -0.05)
    shoot(17, RA + Vector((0, 0.02, -0.02)), DA, 0.06, 0.1)
    shoot(25, R0, D0)
elif UNIT == 'dao':
    LH = pb['hand_l'].matrix.copy() if False else hold['hand_l']
    def slash(f, rh, d, crouch=0.1, twist=0.0, lean=0.0, stance=0.25):
        reset(); body(crouch, twist, lean, stance)
        ik('r', rh, Vector((-1, 0.4, -0.5)))
        point_ji(d)
        # 盾留在身前
        ik('l', LH.translation, Vector((1, 0, -0.8)))
        m = LH.copy(); m.translation = pb['hand_l'].matrix.translation; pb['hand_l'].matrix = m; upd()
        key(None, f)
    act = bpy.data.actions.new('attack'); rig.animation_data.action = act
    # 舉刀過肩 → 斜劈而下 → 收回
    R0 = Vector((-0.24, -0.12, 1.0)); D0 = Vector((-0.04, -0.6, 0.8))
    slash(1, R0, D0, 0.1, 0.0, 0.0)
    slash(7, Vector((-0.22, 0.02, 1.62)), Vector((0.1, 0.7, 0.7)), 0.08, 0.35, -0.08)
    slash(11, Vector((-0.02, -0.5, 1.12)), Vector((0.15, -0.85, -0.3)), 0.16, -0.25, 0.22)
    slash(15, Vector((0.02, -0.42, 0.92)), Vector((0.25, -0.5, -0.8)), 0.17, -0.3, 0.25)
    slash(25, R0, D0, 0.1, 0.0, 0.0)
else:
    act = bpy.data.actions.new('attack'); rig.animation_data.action = act
    # 準備：戟平端腰間，戟尖朝前略上；刺出：雙手前送、身體前傾；收回
    D0 = Vector((0.08, -1, 0.22)); D1 = Vector((0.04, -1, 0.08))
    stab(1, Vector((-0.2, 0.08, 0.98)), Vector((-0.02, -0.32, 1.08)), D0, 0.12, 0.25, 0.0)
    stab(7, Vector((-0.2, 0.14, 0.98)), Vector((-0.04, -0.26, 1.06)), D0, 0.13, 0.32, -0.05)
    stab(11, Vector((-0.08, -0.32, 1.06)), Vector((0.0, -0.62, 1.16)), D1, 0.16, -0.05, 0.22)
    stab(15, Vector((-0.1, -0.28, 1.05)), Vector((0.0, -0.58, 1.15)), D1, 0.16, -0.02, 0.18)
    stab(25, Vector((-0.2, 0.08, 0.98)), Vector((-0.02, -0.32, 1.08)), D0, 0.12, 0.25, 0.0)
CLIPS['attack'] = (act, 24)
# 倒地：中箭後仰、膝軟、仰倒在地
act = bpy.data.actions.new('death'); rig.animation_data.action = act
def fall(f, back, drop, knee, arms):
    reset(); p = pb['pelvis']
    body(knee, 0, 0, 0.1)
    m = p.matrix.copy(); nm = Matrix.Rotation(back, 4, 'X') @ m.to_3x3().to_4x4(); hp = 0.93; nm.translation = m.translation + Vector((0, hp * math.sin(back), -min(drop, hp * (1 - math.cos(back)) + 0.0))); p.matrix = nm; upd()
    # 腿保持朝下一些，免得穿到地面
    rotb('spine_02', Vector((1, 0, 0)), back * 0.25); rotb('neck_01', Vector((1, 0, 0)), back * 0.3)
    ik('r', Vector((-0.3 - arms * 0.3, 0.1 + back * 0.5, 1.0 - drop + arms * 0.4 * (1 - min(1, back / 1.3)))), Vector((-1, 0, -0.5)))
    ik('l', Vector((0.3 + arms * 0.35, 0.05 + back * 0.5, 1.0 - drop + arms * 0.3 * (1 - min(1, back / 1.3)))), Vector((1, 0, -0.5)))
    if back > 1.0: point_ji(Vector((-0.6, 0.3, -0.12)))
    if back > 1.0 and UNIT == 'dao':
        # 盾平倒在地上
        sh = bpy.data.objects['shield']; n = (rig.matrix_world.inverted().to_3x3() @ (sh.matrix_world.to_3x3() @ Vector((0, -1, 0)))).normalized()
        tgt = Vector((0, 0, 1 if n.z >= 0 else -1)); q = n.rotation_difference(tgt)
        hp2 = pb['hand_l']; m = hp2.matrix.copy(); nm = q.to_matrix().to_4x4() @ m.to_3x3().to_4x4(); nm.translation = m.translation; hp2.matrix = nm; upd()
    key(None, f)
fall(1, 0.0, 0.0, 0.03, 0)
fall(5, 0.25, 0.04, 0.1, 0.4)
fall(11, 0.6, 0.35, 0.3, 0.7)
fall(18, 1.35, 0.72, 0.15, 0.9)
fall(22, 1.5, 0.82, 0.05, 1.0)
fall(25, 1.52, 0.83, 0.05, 1.0)
CLIPS['death'] = (act, 24)
print('CLIPS', {k: v[1] for k, v in CLIPS.items()})
