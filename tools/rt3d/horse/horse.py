# 寫實馬：匯入 CC BY 馬模型（Objaverse/Sketchfab "Horse" by sevketkabatas6153），
# 換上自己的骨架（四腿各四節、脊椎、頸、頭、尾），自動權重，程序化步態（walk、gallop）、待機、倒地。
# 用法：blender -b --python horse.py -- OUT.blend
import bpy, sys, math
from mathutils import Vector, Matrix
from mathutils.geometry import intersect_point_line
argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
OUTB = argv[0] if argv else '/root/w3d/horse/horse.blend'
for o in list(bpy.data.objects): bpy.data.objects.remove(o)
bpy.ops.import_scene.gltf(filepath='/root/w3d/horse/horse_src.glb')
sc = bpy.context.scene
S = 0.34   # 原始單位 → 公尺：鬐甲高約 1.42 m
# 套用靜止姿勢、拿掉原本的骨架
src_arm = [o for o in sc.objects if o.type == 'ARMATURE'][0]
src_arm.data.pose_position = 'REST'
bpy.context.view_layer.update(); dg = bpy.context.evaluated_depsgraph_get()
meshes = []
for o in [x for x in sc.objects if x.type == 'MESH']:
    if o.name == 'Icosphere': continue
    me = bpy.data.meshes.new_from_object(o.evaluated_get(dg), preserve_all_data_layers=True, depsgraph=dg)
    me.transform(Matrix.Scale(S, 4) @ o.matrix_world)
    nm = {'_0': 'horse_hair', '_1': 'horse_body', '_2': 'horse_eye'}[o.name[-2:]]
    ob = bpy.data.objects.new(nm, me); sc.collection.objects.link(ob); meshes.append(ob)
for o in list(sc.objects):
    if o not in meshes: bpy.data.objects.remove(o)
for a in list(bpy.data.actions): bpy.data.actions.remove(a)
# 眼睛面數太多：減面
eye = bpy.data.objects['horse_eye']
m = eye.modifiers.new('d', 'DECIMATE'); m.ratio = 0.08
bpy.context.view_layer.objects.active = eye; eye.select_set(True); bpy.ops.object.modifier_apply(modifier='d')

# ---------- 骨架（原始單位的座標 × S） ----------
V = lambda x, y, z: Vector((x, y, z)) * S
B = {}  # name: (head, tail, parent)
B['root'] = (V(0, 1.3, 3.45), V(0, 0.2, 3.5), None)
B['spine'] = (V(0, 0.2, 3.5), V(0, -1.1, 3.62), 'root')
B['neck1'] = (V(0, -1.1, 3.62), V(0, -2.0, 3.85), 'spine')
B['neck2'] = (V(0, -2.0, 3.85), V(0, -2.75, 4.3), 'neck1')
B['head'] = (V(0, -2.75, 4.3), V(0, -3.85, 3.3), 'neck2')
B['tail1'] = (V(0, 2.4, 3.65), V(0, 2.85, 2.9), 'root')
B['tail2'] = (V(0, 2.85, 2.9), V(0, 3.0, 1.6), 'tail1')
B['tail3'] = (V(0, 3.0, 1.6), V(0, 3.05, 0.5), 'tail2')
for sx, s in ((1, 'L'), (-1, 'R')):
    f = [V(0.58 * sx, -1.6, 3.2), V(0.62 * sx, -1.18, 2.1), V(0.67 * sx, -1.0, 1.15), V(0.66 * sx, -0.88, 0.5), V(0.7 * sx, -0.9, 0.03)]
    for i, n in enumerate(['f_up', 'f_fore', 'f_can', 'f_pas']):
        B[f'{n}.{s}'] = (f[i], f[i + 1], 'spine' if i == 0 else f"{['f_up', 'f_fore', 'f_can'][i - 1]}.{s}")
    h = [V(0.45 * sx, 1.55, 3.35), V(0.45 * sx, 1.05, 2.3), V(0.42 * sx, 1.75, 1.4), V(0.48 * sx, 1.38, 0.5), V(0.47 * sx, 1.4, 0.03)]
    for i, n in enumerate(['h_up', 'h_gas', 'h_can', 'h_pas']):
        B[f'{n}.{s}'] = (h[i], h[i + 1], 'root' if i == 0 else f"{['h_up', 'h_gas', 'h_can'][i - 1]}.{s}")
ad = bpy.data.armatures.new('horse_rig'); rig = bpy.data.objects.new('horse_rig', ad); sc.collection.objects.link(rig)
bpy.context.view_layer.objects.active = rig; bpy.ops.object.mode_set(mode='EDIT')
for n, (h, t, p) in B.items():
    e = ad.edit_bones.new(n); e.head, e.tail = h, t
    e.align_roll(Vector((1, 0, 0)))
for n, (h, t, p) in B.items():
    if p: ad.edit_bones[n].parent = ad.edit_bones[p]; ad.edit_bones[n].use_connect = (ad.edit_bones[p].tail - h).length < 1e-4
bpy.ops.object.mode_set(mode='OBJECT')

# ---------- 權重：離骨段的距離（腿只給同側、同前後的那條腿） ----------
SEG = {n: (h, t) for n, (h, t, p) in B.items()}
BELLY = 2.35 * S
def allowed(n, p):
    if n.startswith(('f_', 'h_')):
        side = 1 if n.endswith('.L') else -1
        if p.x * side < -0.03: return False
        front = n.startswith('f_')
        if front and p.y > -0.1 * S * 3: return False
        if not front and p.y < 0.2 * S * 3: return False
        return True
    if n.startswith('tail'): return p.y > 2.2 * S
    return True
for ob in meshes:
    ob.vertex_groups.clear(); vg = {n: ob.vertex_groups.new(name=n) for n in B}
    for v in ob.data.vertices:
        p = v.co; ds = []
        for n, (h, t) in SEG.items():
            if not allowed(n, p): continue
            q, k = intersect_point_line(p, h, t); k = max(0, min(1, k)); q = h + (t - h) * k
            d = (p - q).length
            # 腿下半段只給腿骨；身體下緣以上的點不要被腿的下段拉走
            if n.startswith(('f_fore', 'f_can', 'f_pas', 'h_gas', 'h_can', 'h_pas')) and p.z > BELLY: continue
            ds.append((d, n))
        ds.sort(); ds = ds[:3]
        sig = 0.12
        ws = [(math.exp(-(d / sig) ** 2) + 1e-6, n) for d, n in ds]
        if ds[0][0] < 1e-4 or len(ws) == 1: ws = [(1, ds[0][1])]
        tot = sum(w for w, n in ws)
        for w, n in ws: vg[n].add([v.index], w / tot, 'REPLACE')
    md = ob.modifiers.new('arm', 'ARMATURE'); md.object = rig
    ob.parent = rig
for ob in meshes:
    for p in ob.data.polygons: p.use_smooth = True

# ---------- 動作 ----------
pb = rig.pose.bones
for p in pb: p.rotation_mode = 'QUATERNION'
def upd(): bpy.context.view_layer.update()
def reset():
    for p in pb: p.matrix_basis = Matrix.Identity(4)
    upd()
def rotb(name, axis, ang):
    p = pb[name]; m = p.matrix.copy(); nm = Matrix.Rotation(ang, 4, axis) @ m.to_3x3().to_4x4(); nm.translation = m.translation; p.matrix = nm; upd()
X = Vector((1, 0, 0)); Y = Vector((0, 1, 0)); Z = Vector((0, 0, 1))
def key(f):
    for p in pb: p.keyframe_insert('rotation_quaternion', frame=f)
    pb['root'].keyframe_insert('location', frame=f)
def leg(s, front, sw, k1, k2, k3):
    """sw：整條腿前後擺（負＝往前）；k1–k3：各關節屈曲"""
    if front:
        rotb(f'f_up.{s}', X, sw); rotb(f'f_fore.{s}', X, -k1 * 0.3); rotb(f'f_can.{s}', X, k1); rotb(f'f_pas.{s}', X, k2)
    else:
        rotb(f'h_up.{s}', X, sw); rotb(f'h_gas.{s}', X, k1 * 0.6); rotb(f'h_can.{s}', X, -k1); rotb(f'h_pas.{s}', X, k2)
def body(z=0.0, pitch=0.0, neck=0.0, head=0.0, tail=0.0, yaw=0.0):
    r = pb['root']; r.location = Vector((0, 0, 0)); upd()
    if z: r.location = r.bone.matrix_local.to_3x3().inverted() @ Vector((0, 0, z)); upd()
    if pitch: rotb('root', X, pitch)
    if neck: rotb('neck1', X, neck)
    if head: rotb('head', X, head)
    if tail: rotb('tail1', X, tail); rotb('tail2', Z, yaw)
TAU = math.tau
def gait(name, n, phases, A, K1, K2, bob, pitch, neck):
    act = bpy.data.actions.new(name); rig.animation_data_create(); rig.animation_data.action = act
    for f in range(n + 1):
        t = f / n
        reset()
        body(bob * math.sin(TAU * 2 * t) if name == 'walk' else bob * math.sin(TAU * t), pitch * math.sin(TAU * t), neck * math.sin(TAU * t + 1.0), -neck * 0.5 * math.sin(TAU * t + 1.0), 0.15 + 0.05 * math.sin(TAU * t), 0.05 * math.sin(TAU * t))
        for (s, front), ph in phases.items():
            u = TAU * (t - ph)
            sw = -A * math.cos(u)                # 往前（負）→ 往後
            fl = max(0.0, math.sin(u)) ** 1.2   # 腿往前收的那半圈屈膝
            leg(s, front, sw, K1 * fl, K2 * fl + 0.1 * (1 - fl) * (-1 if front else 1) * 0, 0)
        key(f + 1)
    return act
gait('walk', 32, {('L', False): 0.0, ('L', True): 0.25, ('R', False): 0.5, ('R', True): 0.75}, 0.28, 0.9, 0.6, 0.02, 0.02, 0.06)
gait('run', 16, {('L', False): 0.0, ('R', False): 0.1, ('L', True): 0.38, ('R', True): 0.48}, 0.55, 1.6, 1.0, 0.07, 0.07, 0.12)
# 待機：低頭、甩尾、重心換腳
act = bpy.data.actions.new('idle'); rig.animation_data.action = act
for f in range(25):
    t = f / 24; reset(); body(0, 0, 0.12 + 0.05 * math.sin(TAU * t), 0.05 * math.sin(TAU * t * 2), 0.15 + 0.15 * math.sin(TAU * t), 0.25 * math.sin(TAU * t))
    leg('R', False, 0, 0.25 * (0.5 + 0.5 * math.sin(TAU * t)), 0, 0)
    key(f + 1)
# 倒地：前腿跪下、側翻倒地
act = bpy.data.actions.new('death'); rig.animation_data.action = act
for f, (kn, roll, drop, pit) in [(1, (0, 0, 0, 0)), (6, (0.8, 0.05, 0.25, 0.18)), (12, (1.6, 0.4, 0.55, 0.22)), (18, (1.8, 1.25, 0.9, 0.05)), (22, (1.6, 1.48, 0.98, 0.0)), (25, (1.5, 1.5, 0.98, 0.0))]:
    reset(); r = pb['root']
    rotb('root', X, pit); rotb('root', Y, roll)
    r.location = r.bone.matrix_local.to_3x3().inverted() @ Vector((0.0, 0, -drop * 0.55)); upd()
    for s in 'LR':
        leg(s, True, -0.2 * kn, 1.2 * kn, 0.4 * kn, 0); leg(s, False, 0.3 * kn, 0.6 * kn, 0.3 * kn, 0)
    rotb('neck1', X, -0.3 * min(1, roll))
    key(f)
for a_ in bpy.data.actions: a_.use_fake_user = True; a_.name = 'H_' + a_.name
# 骨頭、權重群組都加 H_ 前綴，之後和人的骨架放在一起不會撞名
rig.animation_data.action = None
for b_ in rig.data.bones: b_.name = 'H_' + b_.name
import re
for a_ in bpy.data.actions:
    fcs = [f for l in a_.layers for st in l.strips for cb in st.channelbags for f in cb.fcurves] if hasattr(a_, 'layers') and a_.layers else list(a_.fcurves)
    for f in fcs:
        if 'pose.bones["H_' not in f.data_path: f.data_path = re.sub(r'pose\.bones\["([^"]+)"\]', r'pose.bones["H_\1"]', f.data_path)
rig.animation_data.action = bpy.data.actions['H_walk']
bpy.ops.wm.save_as_mainfile(filepath=OUTB)
print('HORSE READY', len(B), [len(o.data.vertices) for o in meshes])
