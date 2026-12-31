# 把 CMU 動作捕捉（BVH）轉到 MakeHuman game_engine 骨架上，取一個完整步態循環，做成原地循環的動作
import bpy, math, sys
from mathutils import Matrix, Quaternion, Vector
MAP = {'Hips': 'pelvis', 'LowerBack': 'spine_01', 'Spine': 'spine_02', 'Spine1': 'spine_03', 'Neck': 'neck_01', 'Head': 'head',
       'LeftShoulder': 'clavicle_l', 'LeftArm': 'upperarm_l', 'LeftForeArm': 'lowerarm_l', 'LeftHand': 'hand_l',
       'RightShoulder': 'clavicle_r', 'RightArm': 'upperarm_r', 'RightForeArm': 'lowerarm_r', 'RightHand': 'hand_r',
       'LeftUpLeg': 'thigh_l', 'LeftLeg': 'calf_l', 'LeftFoot': 'foot_l', 'LeftToeBase': 'ball_l',
       'RightUpLeg': 'thigh_r', 'RightLeg': 'calf_r', 'RightFoot': 'foot_r', 'RightToeBase': 'ball_r'}
ORDER = ['pelvis', 'spine_01', 'spine_02', 'spine_03', 'neck_01', 'head', 'clavicle_l', 'upperarm_l', 'lowerarm_l', 'hand_l', 'clavicle_r', 'upperarm_r', 'lowerarm_r', 'hand_r', 'thigh_l', 'calf_l', 'foot_l', 'ball_l', 'thigh_r', 'calf_r', 'foot_r', 'ball_r']

def import_bvh(path):
    before = set(bpy.data.objects)
    bpy.ops.import_anim.bvh(filepath=path, global_scale=0.056444, rotate_mode='NATIVE', axis_forward='-Z', axis_up='Y', update_scene_fps=False, update_scene_duration=False)
    src = [o for o in bpy.data.objects if o not in before][0]
    return src

def retarget(rig, src, f0, f1, nout, name, skip=(), fixed=None, loop=True, keep_root=False):
    """f0..f1：來源的影格範圍；nout：輸出影格數；skip：不套動作的骨（例如握戟的右臂）；fixed：{骨名: 姿勢矩陣}"""
    sc = bpy.context.scene
    inv = {v: k for k, v in MAP.items()}
    Rs = {s: (src.matrix_world @ src.data.bones[s].matrix_local).to_quaternion() for s in MAP}
    Rt = {t: (rig.matrix_world @ rig.data.bones[t].matrix_local).to_quaternion() for t in ORDER}
    # 走路方向：起點到終點的水平位移
    # 面向：左髖減右髖 叉乘 上方（取整段平均），轉到朝 -Y
    F = Vector()
    for f in range(f0, f1 + 1, max(1, (f1 - f0) // 8)):
        sc.frame_set(f)
        l = src.matrix_world @ src.pose.bones['LeftUpLeg'].head; r = src.matrix_world @ src.pose.bones['RightUpLeg'].head
        F += (l - r).cross(Vector((0, 0, 1)))
    F.z = 0
    Qf = F.normalized().rotation_difference(Vector((0, -1, 0)))
    # 來源靜止姿勢的骨向 → 目標參考姿勢（把目標的 A 字擺成跟來源一樣）
    Rref = {}
    for t in ORDER:
        s = inv[t]
        sb = src.data.bones[s]; tb = rig.data.bones[t]
        sd = (src.matrix_world.to_3x3() @ (sb.tail_local - sb.head_local)).normalized()
        sd = Qf @ sd
        td = (rig.matrix_world.to_3x3() @ (tb.tail_local - tb.head_local)).normalized()
        Rref[t] = td.rotation_difference(sd) @ Rt[t]
    # 腿長比，用來縮放骨盆上下起伏
    sh = (src.matrix_world @ src.data.bones['LeftUpLeg'].head_local).z - (src.matrix_world @ src.data.bones['LeftFoot'].head_local).z
    th = (rig.matrix_world @ rig.data.bones['thigh_l'].head_local).z - (rig.matrix_world @ rig.data.bones['foot_l'].head_local).z
    ratio = th / sh
    act = bpy.data.actions.new(name); rig.animation_data_create(); rig.animation_data.action = act
    pb = rig.pose.bones
    for t in ORDER: pb[t].rotation_mode = 'QUATERNION'
    sc.frame_set(f0); hz0 = (src.matrix_world @ src.pose.bones['Hips'].head)
    samples = []
    for k in range(nout):
        f = f0 + (f1 - f0) * k / (nout if loop else nout - 1)
        fi = int(f); fr = f - fi
        sc.frame_set(fi, subframe=fr)
        pose = {}
        for t in ORDER:
            s = inv[t]
            Ps = (src.matrix_world @ src.pose.bones[s].matrix).to_quaternion()
            pose[t] = Qf @ Ps @ Rs[s].inverted() @ Qf.inverted() @ Rref[t]
        hp = src.matrix_world @ src.pose.bones['Hips'].head
        off = Qf @ ((hp - hz0) * ratio)
        if not keep_root: off.x = off.y = 0
        samples.append((pose, off))
    if loop:
        # 首尾接縫：最後幾格往第一格過渡
        pass
    rest_head = rig.data.bones['pelvis'].head_local.copy()
    for k, (pose, off) in enumerate(samples):
        for t in ORDER: pb[t].matrix_basis = Matrix.Identity(4)
        bpy.context.view_layer.update()
        for t in ORDER:
            if t in skip: continue
            p = pb[t]; m = p.matrix.copy()
            nm = Matrix.LocRotScale(m.translation, (rig.matrix_world.to_quaternion().inverted() @ pose[t]), None)
            p.matrix = nm; bpy.context.view_layer.update()
        if fixed:
            for t, fn in fixed.items(): fn(pb[t]); bpy.context.view_layer.update()
        p = pb['pelvis']; p.location = p.location + (p.bone.matrix_local.to_3x3().inverted() @ (rig.matrix_world.to_3x3().inverted() @ off))
        for t in ORDER:
            pb[t].keyframe_insert('rotation_quaternion', frame=k + 1)
        pb['pelvis'].keyframe_insert('location', frame=k + 1)
        for t in (fixed or {}): pass
    return act
