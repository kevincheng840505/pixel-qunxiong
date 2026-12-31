# 遊戲用戟兵：低面數模型＋一張烘焙貼圖（顏色、法線、AO/粗糙/金屬）＋頂點動畫貼圖（VAT）
# 用法：blender -b human.blend --python outfit2.py --python anim.py --python export.py -- OUTDIR
import bpy, bmesh, sys, os, json, math
import numpy as np
from mathutils import Matrix, Vector

argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
OUT = argv[0] if argv else '/root/w3d/out'
os.makedirs(OUT, exist_ok=True)
TEX = 1024
sc = bpy.context.scene; rig = bpy.data.objects['Human.rig']
rig.animation_data.action = None
rig.data.pose_position = 'REST'
for pb in rig.pose.bones: pb.matrix_basis = Matrix.Identity(4)
bpy.context.view_layer.update()
CAV = json.loads(sc['CAV']) if 'CAV' in sc else None
HX = 2.5   # 騎兵：烘焙時把馬移開，免得和站著的騎手重疊；輸出時再移回來
if CAV:
    hr = bpy.data.objects['horse_rig']; hr.location.x = HX; hr.data.pose_position = 'REST'
    hr.animation_data.action = None
    for p_ in hr.pose.bones: p_.matrix_basis = Matrix.Identity(4)
    bpy.context.view_layer.update()
HORSE = {'horse_body': 2600, 'horse_hair': 700, 'saddle': 220, 'zhangni': 160} if CAV else {}
dg = bpy.context.evaluated_depsgraph_get()

def from_eval(o, name, mods_off=()):
    saved = []
    for m in o.modifiers:
        if m.type in mods_off: saved.append((m, m.show_viewport)); m.show_viewport = False
    bpy.context.view_layer.update(); d = bpy.context.evaluated_depsgraph_get()
    me = bpy.data.meshes.new_from_object(o.evaluated_get(d), preserve_all_data_layers=True, depsgraph=d)
    for m, v in saved: m.show_viewport = v
    me.transform(o.matrix_world); ob = bpy.data.objects.new(name, me); sc.collection.objects.link(ob)
    return ob

def apply_mod(ob, typ, **kw):
    m = ob.modifiers.new(typ, typ)
    for k, v in kw.items(): setattr(m, k, v)
    bpy.context.view_layer.objects.active = ob
    for o in bpy.context.selected_objects: o.select_set(False)
    ob.select_set(True)
    bpy.ops.object.modifier_apply(modifier=m.name)

def tri_count(ob): return sum(len(p.vertices) - 2 for p in ob.data.polygons)
def decimate(ob, target, **kw):
    t = tri_count(ob)
    if t > target: apply_mod(ob, 'DECIMATE', ratio=target / t, use_collapse_triangulate=True, **kw)

ARM = {'cuirass': ['cuirass', 'cuirass_lace'], 'pauldron_l': ['pauldron_l'], 'pauldron_r': ['pauldron_r'], 'helmet': ['helmet_lam', 'crown', 'Sphere']}
CLOTH = {'robe_top': 300, 'robe_skirt': 240, 'pants': 160, 'legwrap': 200, 'shoes': 160, 'collar': 48, 'belt': 64}
ARMT = {'cuirass': 560, 'pauldron_l': 150, 'pauldron_r': 150, 'helmet': 340}
EXTRA = json.loads(sc['EXTRA']) if 'EXTRA' in sc else {}   # 主將的披風、紅纓等（權重照樣從人體轉）
HIGH_NAMES = list(EXTRA) + ['Human', 'Human.eyebrow001', 'Human.high-poly', 'belt', 'collar', 'crown', 'cuirass', 'cuirass_lace', 'cuirass_lining', 'helmet_lam',
              'legwrap', 'pants', 'pauldron_l', 'pauldron_r', 'robe_skirt', 'robe_top', 'shoes', 'Sphere', 'ji'] + (['shield'] if 'shield' in bpy.data.objects else []) + list(HORSE) + (['horse_eye'] if CAV else [])
body = bpy.data.objects['Human']

# ---------- 高模（烘焙來源）：套用所有修改器，靜止姿勢 ----------
high = [from_eval(bpy.data.objects[n], 'H_' + n) for n in HIGH_NAMES]

# ---------- 低模 ----------
def build_low(k, sfx):
    low = []
    hb = from_eval(body, 'L_body' + sfx); decimate(hb, int(950 * k)); low.append(hb)
    for n, t in list(CLOTH.items()) + list(EXTRA.items()):
        o = bpy.data.objects[n]; ob = from_eval(o, 'L_' + n + sfx, mods_off=('SOLIDIFY', 'SUBSURF')); decimate(ob, int(t * k)); low.append(ob)
    for n, parts in ARM.items():
        obs = [from_eval(bpy.data.objects[p], 'L_' + p + sfx) for p in parts]
        bpy.ops.object.select_all(action='DESELECT')
        for o in obs: o.select_set(True)
        bpy.context.view_layer.objects.active = obs[0]
        if len(obs) > 1: bpy.ops.object.join()
        ob = obs[0]; ob.name = 'L_' + n + sfx
        apply_mod(ob, 'REMESH', mode='VOXEL', voxel_size=0.009)
        decimate(ob, int(ARMT[n] * k)); low.append(ob)
    # 權重：全部從人體轉過來（鎧甲、衣服跟著最近的骨頭動）
    from mathutils.kdtree import KDTree
    BONES = {b.name for b in rig.data.bones}
    bgi = {vg.index: vg.name for vg in body.vertex_groups if vg.name in BONES}
    bw = []; kd = KDTree(len(body.data.vertices))
    for v in body.data.vertices:
        kd.insert(body.matrix_world @ v.co, v.index)
        bw.append({bgi[g.group]: g.weight for g in v.groups if g.group in bgi and g.weight > 0.001})
    kd.balance()
    for ob in low:
        ob.vertex_groups.clear(); vgs = {}
        for v in ob.data.vertices:
            acc = {}; tot = 0
            for co, i, d in kd.find_n(ob.matrix_world @ v.co, 6):
                w = 1 / (d + 0.004); tot += w
                for n, x in bw[i].items(): acc[n] = acc.get(n, 0) + x * w
            for n, x in acc.items():
                if n not in vgs: vgs[n] = ob.vertex_groups.new(name=n)
                vgs[n].add([v.index], x / tot, 'REPLACE')
    # 馬、鞍：沿用馬骨架自己的權重（按頂點序號複製，減面前）
    for n, t in HORSE.items():
        o = bpy.data.objects[n]; ob = from_eval(o, 'L_' + n + sfx, mods_off=('SOLIDIFY', 'SUBSURF'))
        ob.vertex_groups.clear(); src = {g.index: g.name for g in o.vertex_groups}; vgs = {}
        assert len(ob.data.vertices) == len(o.data.vertices), n
        for v in o.data.vertices:
            for ge in v.groups:
                nm = src[ge.group]
                if nm not in vgs: vgs[nm] = ob.vertex_groups.new(name=nm)
                vgs[nm].add([v.index], ge.weight, 'REPLACE')
        decimate(ob, int(t * k)); low.append(ob)
    # 戟：整支跟右手
    ji = from_eval(bpy.data.objects['ji'], 'L_ji' + sfx); ji.vertex_groups.clear()
    g = ji.vertex_groups.new(name='hand_r'); g.add(range(len(ji.data.vertices)), 1.0, 'REPLACE'); low.append(ji)
    if 'shield' in bpy.data.objects:
        sh = from_eval(bpy.data.objects['shield'], 'L_shield' + sfx); sh.vertex_groups.clear()
        g = sh.vertex_groups.new(name='hand_l'); g.add(range(len(sh.data.vertices)), 1.0, 'REPLACE'); low.append(sh)

    bpy.ops.object.select_all(action='DESELECT')
    for o in low: o.select_set(True)
    bpy.context.view_layer.objects.active = low[0]; bpy.ops.object.join()
    LOW = low[0]; LOW.name = 'LOW' + sfx
    me = LOW.data
    for i in range(len(me.materials) - 1, -1, -1): me.materials.pop(index=i)
    # 清掉不用的權重群組
    used = set()
    for v in me.vertices:
        for ge in v.groups:
            if ge.weight > 0.001: used.add(ge.group)
    for vg in list(LOW.vertex_groups):
        if vg.index not in used and vg.name != 'hand_r': LOW.vertex_groups.remove(vg)
    # 每個頂點最多 4 根骨頭
    bpy.context.view_layer.objects.active = LOW; LOW.select_set(True)
    bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.mesh.quads_convert_to_tris()
    bpy.ops.uv.smart_project(angle_limit=math.radians(60), island_margin=0.004, scale_to_bounds=True)
    bpy.ops.uv.pack_islands(margin=0.004)
    bpy.ops.object.mode_set(mode='OBJECT')
    bpy.ops.object.vertex_group_limit_total(limit=4); bpy.ops.object.vertex_group_normalize_all(lock_active=False)
    print('LOW tris', len(me.polygons), 'verts', len(me.vertices))
    nw = sum(1 for v in me.vertices if any(g.weight > 0.01 for g in v.groups))
    print('WCHK groups', len(LOW.vertex_groups), 'weighted verts', nw, 'body groups', len(body.vertex_groups), [vg.name for vg in body.vertex_groups][:8])

    return LOW
LOW = build_low(1.0, '')
LOW1 = build_low(0.42, '1')
me = LOW.data
if os.environ.get('DBG'): sys.exit(0)

# ---------- 烘焙 ----------
sc.render.engine = 'CYCLES'; sc.cycles.device = 'CPU'; sc.cycles.samples = 24
bk = sc.render.bake; bk.use_selected_to_active = True; bk.cage_extrusion = 0.025; bk.max_ray_distance = 0.06; bk.margin = 6
# 馬減面後和高模差得較多，射線太短會打不到而烘成黑斑
if CAV: bk.cage_extrusion = 0.045; bk.max_ray_distance = 0.12
TN = {}
for L_, nm in ((LOW, ''), (LOW1, '1')):
    bm = bpy.data.materials.new('bake' + nm); bm.use_nodes = True; L_.data.materials.append(bm)
    tn = bm.node_tree.nodes.new('ShaderNodeTexImage'); bm.node_tree.nodes.active = tn; TN[nm] = (L_, tn)
os.makedirs(OUT + '/lod1', exist_ok=True)
def bake(kind, name, cs='Non-Color', **kw):
    for nm, (L_, tn) in TN.items():
        size = TEX if not nm else TEX // 2
        img = bpy.data.images.new(name + nm, size, size, alpha=False, float_buffer=False); img.colorspace_settings.name = cs
        tn.image = img
        bpy.ops.object.select_all(action='DESELECT')
        for h in high: h.select_set(True)
        L_.select_set(True); bpy.context.view_layer.objects.active = L_
        bpy.ops.object.bake(type=kind, **kw)
        img.filepath_raw = f'{OUT}/{"lod1/" if nm else ""}{name}.png'; img.file_format = 'PNG'; img.save()
bake('DIFFUSE', 'albedo', cs='sRGB', pass_filter={'COLOR'})
bake('NORMAL', 'normal', normal_space='TANGENT')
bake('ROUGHNESS', 'rough')
sc.cycles.samples = 64; bake('AO', 'ao'); sc.cycles.samples = 24
# 金屬：把高模材質暫時換成黑白自發光
METAL = {'iron', 'helm', 'blade'}
def emat(v):
    m = bpy.data.materials.new('e%d' % v); m.use_nodes = True; nt = m.node_tree; nt.nodes.clear()
    e = nt.nodes.new('ShaderNodeEmission'); e.inputs[0].default_value = (v, v, v, 1); o = nt.nodes.new('ShaderNodeOutputMaterial')
    nt.links.new(e.outputs[0], o.inputs[0]); return m
E1, E0 = emat(1), emat(0)
for h in high:
    for i, m in enumerate(h.data.materials): h.data.materials[i] = E1 if m and m.name.split('.')[0] in METAL else E0
bake('EMIT', 'metal')

# ---------- 頂點動畫（VAT）----------
# 遠景用 LOD1：同一套 UV 與權重，減面到約 1/4
rig.data.pose_position = 'POSE'
CLIPS = [('idle', 2, True), ('walk', 1, True), ('run', 1, True), ('attack', 2, False), ('death', 2, False)]
def export_vat(OB, OUTD):
    os.makedirs(OUTD, exist_ok=True)
    me = OB.data
    arm = OB.modifiers.new('arm', 'ARMATURE'); arm.object = rig
    if CAV:
        a2 = OB.modifiers.new('arm2', 'ARMATURE'); a2.object = hr; hr.data.pose_position = 'POSE'
        hn = {g.index for g in OB.vertex_groups if g.name.startswith('H_')}
        hmask = np.array([any(ge.group in hn and ge.weight > 0 for ge in v.groups) for v in me.vertices])
        print('HORSE verts', int(hmask.sum()))
    uvl = me.uv_layers.active.data; keymap = {}; vid, uvs, idx = [], [], []
    for p in me.polygons:
        for li in p.loop_indices:
            v = me.loops[li].vertex_index; u = tuple(round(c, 5) for c in uvl[li].uv)
            k = (v, u)
            if k not in keymap: keymap[k] = len(vid); vid.append(v); uvs.append(u)
            idx.append(keymap[k])
    NV = len(me.vertices); W = 1024; RPF = (NV + W - 1) // W
    pos, nrm, meta, row = [], [], {}, 0
    lo, hi = np.full(3, 1e9), np.full(3, -1e9)
    for name, step, loop in CLIPS:
        act = bpy.data.actions[CAV[name][0] if CAV else name]; rig.animation_data.action = act
        if hasattr(rig.animation_data, 'action_slot') and act.slots: rig.animation_data.action_slot = act.slots[0]
        if CAV:
            ha = bpy.data.actions[CAV[name][1]]; hr.animation_data.action = ha
            if ha.slots: hr.animation_data.action_slot = ha.slots[0]
        f0, f1 = int(act.frame_range[0]), int(act.frame_range[1])
        frames = list(range(f0, f1 + (0 if loop else 1), step))
        for f in frames:
            sc.frame_set(f); d = bpy.context.evaluated_depsgraph_get(); ev = OB.evaluated_get(d); m2 = ev.to_mesh()
            co = np.empty(NV * 3, np.float32); m2.vertices.foreach_get('co', co); co = co.reshape(-1, 3)
            nn = np.empty(NV * 3, np.float32); m2.vertices.foreach_get('normal', nn); nn = nn.reshape(-1, 3)
            ev.to_mesh_clear()
            if CAV: co[hmask, 0] -= HX
            co = np.stack([co[:, 0], co[:, 2], -co[:, 1]], 1); nn = np.stack([nn[:, 0], nn[:, 2], -nn[:, 1]], 1)
            lo = np.minimum(lo, co.min(0)); hi = np.maximum(hi, co.max(0))
            pos.append(co); nrm.append(nn)
        meta[name] = {'row': row, 'n': len(frames), 'fps': 30 / step, 'loop': loop}; row += len(frames)
    NF = row
    def pack(frames):
        a = np.zeros((NF * RPF * W, 4), np.float32)
        for i, fr in enumerate(frames): a[i * RPF * W: i * RPF * W + NV, :3] = fr
        return a
    pack(pos).astype(np.float16).tofile(f'{OUTD}/vat-pos.bin')
    N = pack(nrm); N = np.clip(np.round((N * 0.5 + 0.5) * 255), 0, 255).astype(np.uint8); N[:, 3] = 255; N.tofile(f'{OUTD}/vat-nrm.bin')
    uv = np.array(uvs, np.float32); vi = np.array(vid, np.float32); i32 = len(vid) >= 65536; ix = np.array(idx, np.uint32 if i32 else np.uint16)
    with open(f'{OUTD}/mesh.bin', 'wb') as fh: fh.write(uv.tobytes()); fh.write(vi.tobytes()); fh.write(ix.tobytes())
    json.dump({'nv': NV, 'nvert': len(vid), 'nidx': len(idx), 'idx32': i32, 'w': W, 'rpf': RPF, 'frames': NF, 'clips': meta,
               'min': lo.round(3).tolist(), 'max': hi.round(3).tolist(), 'tris': len(idx) // 3}, open(f'{OUTD}/meta.json', 'w'), indent=1)
    print('EXPORT', OUTD, NV, len(vid), len(idx) // 3, NF)
export_vat(LOW, OUT)
export_vat(LOW1, OUT + '/lod1')
