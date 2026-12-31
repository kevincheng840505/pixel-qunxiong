# 衝車：木架、實心木輪、生皮蓋頂的車棚，棚內吊一根鐵頭撞木。動作：待機、推進（輪轉）、撞擊（撞木擺盪）、毀壞。
# 用法：blender -b --python ram.py -- OUTDIR     → 輸出與 export.py 相同格式（topack.py 可直接用，加參數 nometal）
import bpy, bmesh, sys, os, json, math
import numpy as np
from mathutils import Vector, Matrix, Quaternion
argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
OUT = argv[0] if argv else '/root/w3d/out-ram'; os.makedirs(OUT + '/lod1', exist_ok=True)
bpy.ops.wm.read_factory_settings(use_empty=True)
sc = bpy.context.scene; TEXD = '/root/w3d/tex/'
def upd(): bpy.context.view_layer.update()

def pbr(name, tex, scale, tint=(1, 1, 1), metal=0.0, rough=None, sat=1.0):
    m = bpy.data.materials.new(name); m.use_nodes = True; nt = m.node_tree; bs = nt.nodes['Principled BSDF']
    tc = nt.nodes.new('ShaderNodeTexCoord'); mp = nt.nodes.new('ShaderNodeMapping'); mp.inputs['Scale'].default_value = (scale, scale, scale)
    nt.links.new(tc.outputs['Object'], mp.inputs['Vector'])
    def im(sfx, col):
        n = nt.nodes.new('ShaderNodeTexImage'); n.image = bpy.data.images.load(TEXD + f'{tex}_{sfx}.jpg', check_existing=True)
        if not col: n.image.colorspace_settings.name = 'Non-Color'
        n.projection = 'BOX'; n.projection_blend = 0.25
        nt.links.new(mp.outputs['Vector'], n.inputs['Vector']); return n
    d = im('diff', True); mx = nt.nodes.new('ShaderNodeMix'); mx.data_type = 'RGBA'; mx.blend_type = 'MULTIPLY'; mx.inputs['Factor'].default_value = 1
    nt.links.new(d.outputs['Color'], mx.inputs[6]); mx.inputs[7].default_value = (*tint, 1); hs = nt.nodes.new('ShaderNodeHueSaturation'); hs.inputs['Saturation'].default_value = sat; nt.links.new(mx.outputs[2], hs.inputs['Color']); nt.links.new(hs.outputs['Color'], bs.inputs['Base Color'])
    r = im('rough', False); nt.links.new(r.outputs['Color'], bs.inputs['Roughness'])
    if rough is not None: nt.links.remove(bs.inputs['Roughness'].links[0]); bs.inputs['Roughness'].default_value = rough
    n = im('nor', False); nm = nt.nodes.new('ShaderNodeNormalMap'); nt.links.new(n.outputs['Color'], nm.inputs['Color']); nt.links.new(nm.outputs['Normal'], bs.inputs['Normal'])
    bs.inputs['Metallic'].default_value = metal
    m['metal'] = metal; return m
WOOD = pbr('wood', 'dark_wood', 2.0, (0.7, 0.68, 0.64), sat=0.45)
WOOD2 = pbr('wood2', 'dark_wood', 3.0, (0.55, 0.53, 0.5), sat=0.45)
HIDE = pbr('hide', 'brown_leather', 0.7, (0.62, 0.52, 0.42), sat=0.7)
IRON = pbr('iron', 'metal_plate', 2.0, (0.55, 0.53, 0.5), metal=1.0, rough=0.45)
ROPE = pbr('rope', 'hessian_230', 4.0, (0.8, 0.7, 0.5))

PARTS = []   # (object, bone)
def box(name, size, loc, mat, bone='root', rot=(0, 0, 0)):
    bpy.ops.mesh.primitive_cube_add(size=1, location=loc, rotation=rot); o = bpy.context.object; o.name = name; o.scale = size
    bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
    bev = o.modifiers.new('b', 'BEVEL'); bev.width = min(size) * 0.12; bev.segments = 1
    bpy.ops.object.modifier_apply(modifier='b')
    o.data.materials.append(mat); PARTS.append((o, bone)); return o
def cyl(name, r, depth, loc, rot, mat, bone='root', v=12, r2=None):
    if r2 is None: bpy.ops.mesh.primitive_cylinder_add(radius=r, depth=depth, vertices=v, location=loc, rotation=rot)
    else: bpy.ops.mesh.primitive_cone_add(radius1=r, radius2=r2, depth=depth, vertices=v, location=loc, rotation=rot)
    o = bpy.context.object; o.name = name; o.data.materials.append(mat); PARTS.append((o, bone)); return o

L, Wd, ZB = 6.0, 1.0, 0.62          # 長、半寬、底樑高
# 底架
for sx in (-1, 1): box('beam', (0.2, L, 0.22), (sx * Wd, 0, ZB), WOOD)
for y in (-2.7, -0.9, 0.9, 2.7): box('cross', (2 * Wd + 0.2, 0.18, 0.16), (0, y, ZB + 0.08), WOOD)
# 立柱、上樑
for sx in (-1, 1):
    for y in (-2.8, -1.4, 0, 1.4, 2.8): box('post', (0.15, 0.15, 1.15), (sx * Wd, y, ZB + 0.68), WOOD)
    box('plate', (0.18, L, 0.16), (sx * Wd, 0, ZB + 1.28), WOOD)
box('ridge', (0.2, L + 0.2, 0.2), (0, 0, 2.75), WOOD)
# 生皮屋頂（兩坡，下緣垂到柱外）
for sx in (-1, 1):
    bm = bmesh.new(); top = 2.86; ex = Wd + 0.32; zb = ZB + 1.0
    vs = []
    for y in (-L / 2 - 0.15, L / 2 + 0.15):
        vs += [bm.verts.new((0, y, top)), bm.verts.new((sx * ex, y, zb))]
    bm.faces.new((vs[0], vs[1], vs[3], vs[2]) if sx > 0 else (vs[0], vs[2], vs[3], vs[1]))
    bmesh.ops.subdivide_edges(bm, edges=bm.edges[:], cuts=4, use_grid_fill=True)
    me = bpy.data.meshes.new('roof'); bm.to_mesh(me); bm.free(); o = bpy.data.objects.new('roof', me); sc.collection.objects.link(o)
    # 皮面略為下垂起伏
    for v in o.data.vertices: v.co.z -= 0.05 * math.sin(abs(v.co.x) / ex * math.pi) * (1 + 0.4 * math.sin(v.co.y * 2.1))
    s_ = o.modifiers.new('s', 'SOLIDIFY'); s_.thickness = 0.04
    bpy.context.view_layer.objects.active = o; bpy.ops.object.select_all(action='DESELECT'); o.select_set(True); bpy.ops.object.modifier_apply(modifier='s')
    o.data.materials.append(HIDE); PARTS.append((o, 'root'))
# 輪子（實心木輪＋鐵箍）
WH = []
for i, (sx, y) in enumerate(((-1, -2.0), (1, -2.0), (-1, 2.0), (1, 2.0))):
    x = sx * (Wd + 0.22)
    cyl('wheel', 0.48, 0.16, (x, y, 0.48), (0, math.pi / 2, 0), WOOD2, f'wh{i}', v=16)
    bpy.ops.mesh.primitive_torus_add(major_radius=0.48, minor_radius=0.03, major_segments=16, minor_segments=4, location=(x, y, 0.48), rotation=(0, math.pi / 2, 0))
    t = bpy.context.object; t.data.materials.append(IRON); PARTS.append((t, f'wh{i}'))
    cyl('hub', 0.1, 0.3, (x, y, 0.48), (0, math.pi / 2, 0), WOOD, f'wh{i}', v=8)
    WH.append(Vector((x, y, 0.48)))
# 撞木（吊在屋脊下）、鐵撞頭、吊繩
ZL = 1.25
cyl('log', 0.17, 5.6, (0, -0.8, ZL), (math.pi / 2, 0, 0), WOOD2, 'log', v=10)
cyl('head', 0.2, 0.55, (0, -3.85, ZL), (-math.pi / 2, 0, 0), IRON, 'log', v=10, r2=0.07)
for y in (-1.6, 0.8):
    cyl('rope', 0.025, 2.75 - ZL, (0, y, (2.75 + ZL) / 2), (0, 0, 0), ROPE, 'log', v=5)
    cyl('band', 0.19, 0.1, (0, y, ZL), (math.pi / 2, 0, 0), IRON, 'log', v=10)

# ---------- 骨架 ----------
ad = bpy.data.armatures.new('ramrig'); rig = bpy.data.objects.new('ramrig', ad); sc.collection.objects.link(rig)
bpy.context.view_layer.objects.active = rig; bpy.ops.object.mode_set(mode='EDIT')
e = ad.edit_bones.new('root'); e.head = (0, 0, 0); e.tail = (0, 0, 1)
for i, c in enumerate(WH):
    b = ad.edit_bones.new(f'wh{i}'); b.head = c; b.tail = c + Vector((0.3 if c.x > 0 else -0.3, 0, 0)); b.parent = e
b = ad.edit_bones.new('log'); b.head = (0, -0.4, 2.75); b.tail = (0, -0.4, ZL); b.parent = e
bpy.ops.object.mode_set(mode='OBJECT')
# 合併：每個零件整塊綁一根骨頭
for o, bn in PARTS:
    o.vertex_groups.clear(); g = o.vertex_groups.new(name=bn); g.add(range(len(o.data.vertices)), 1.0, 'REPLACE')
bpy.ops.object.select_all(action='DESELECT')
for o, _ in PARTS: o.select_set(True)
OB = PARTS[0][0]; bpy.context.view_layer.objects.active = OB; bpy.ops.object.join(); OB.name = 'RAM'
# 合併後原點是第一根樑的位置；套用位置，讓頂點座標以地面中心為原點
bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT'); bpy.ops.mesh.quads_convert_to_tris()
bpy.ops.mesh.remove_doubles(threshold=0.0001)
bpy.ops.object.mode_set(mode='OBJECT')
es = OB.modifiers.new('es', 'EDGE_SPLIT'); es.split_angle = math.radians(35); bpy.ops.object.modifier_apply(modifier='es')
bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT')
OB.data.uv_layers.new(name='bake'); OB.data.uv_layers.active = OB.data.uv_layers['bake']
bpy.ops.uv.smart_project(angle_limit=math.radians(60), island_margin=0.004, scale_to_bounds=True); bpy.ops.uv.pack_islands(margin=0.004)
bpy.ops.object.mode_set(mode='OBJECT')
for p in OB.data.polygons: p.use_smooth = True
print('RAM tris', len(OB.data.polygons), 'verts', len(OB.data.vertices))
# ---------- 烘焙（自身烘自身）----------
sc.render.engine = 'CYCLES'; sc.cycles.device = 'CPU'; sc.cycles.samples = 24
bk = sc.render.bake; bk.use_selected_to_active = False; bk.margin = 6
TN = []
for m in OB.data.materials:
    tn = m.node_tree.nodes.new('ShaderNodeTexImage'); m.node_tree.nodes.active = tn; TN.append(tn)
bpy.ops.object.select_all(action='DESELECT'); OB.select_set(True); bpy.context.view_layer.objects.active = OB
def bake(kind, name, cs='Non-Color', **kw):
    img = bpy.data.images.new(name, 1024, 1024, alpha=False); img.colorspace_settings.name = cs
    for tn in TN: tn.image = img
    bpy.ops.object.bake(type=kind, uv_layer='bake', **kw)
    img.filepath_raw = f'{OUT}/{name}.png'; img.file_format = 'PNG'; img.save()
    img.scale(512, 512); img.filepath_raw = f'{OUT}/lod1/{name}.png'; img.save()
bake('DIFFUSE', 'albedo', cs='sRGB', pass_filter={'COLOR'})
bake('NORMAL', 'normal', normal_space='TANGENT')
bake('ROUGHNESS', 'rough')
sc.cycles.samples = 64; bake('AO', 'ao'); sc.cycles.samples = 24
for m in OB.data.materials:
    nt = m.node_tree; bs = nt.nodes['Principled BSDF']; v = m.get('metal', 0.0)
    e_ = nt.nodes.new('ShaderNodeEmission'); e_.inputs[0].default_value = (v, v, v, 1); nt.links.new(e_.outputs[0], nt.nodes['Material Output'].inputs[0])
bake('EMIT', 'metal')

# ---------- 動作 ----------
rig.animation_data_create(); pb = rig.pose.bones
for p in pb: p.rotation_mode = 'QUATERNION'
def clip(name, n, fn):
    act = bpy.data.actions.new(name); act.use_fake_user = True; rig.animation_data.action = act
    for f in range(1, n + 1):
        for p in pb: p.matrix_basis = Matrix.Identity(4)
        fn((f - 1) / (n - 1)); upd()
        for p in pb: p.keyframe_insert('rotation_quaternion', frame=f); p.keyframe_insert('location', frame=f)
def wheels(a):
    for i in range(4): pb[f'wh{i}'].rotation_quaternion = Quaternion((0, 1, 0), a if WH[i].x > 0 else -a)
def swing(a): pb['log'].rotation_quaternion = Quaternion((1, 0, 0), a)
def sm(x): x = max(0, min(1, x)); return x * x * (3 - 2 * x)
clip('idle', 25, lambda t: swing(0.02 * math.sin(t * math.tau)))
def walk(t): wheels(-t * math.tau); swing(0.06 * math.sin(t * math.tau * 2)); pb['root'].location = (0, 0.015 * math.sin(t * math.tau * 4), 0)
clip('walk', 33, walk)
clip('run', 17, walk)
def atk(t):
    # 往後拉（0–0.4）→ 猛撞（0.4–0.55）→ 回彈（0.55–1）
    a = 0.5 * sm(t / 0.4) if t < 0.4 else 0.5 - 0.85 * sm((t - 0.4) / 0.15) if t < 0.55 else -0.35 * (1 - sm((t - 0.55) / 0.45))
    swing(a); pb['root'].location = (0, 0, 0.02 * math.sin(min(1, t * 2) * math.pi) * (1 if t > 0.5 else 0))
clip('attack', 25, atk)
def death(t):
    k = sm(t / 0.8)
    pb['root'].rotation_quaternion = Quaternion((0, 0, 1), 0.22 * k) @ Quaternion((1, 0, 0), -0.1 * k)
    pb['root'].location = (0, -0.35 * k, 0)    # 骨頭朝上：骨頭的 y 是世界的 z
    swing(0.25 * k); wheels(0.3 * k)
clip('death', 25, death)
# 檢查撞木方向：撞擊時撞頭要往前（-y）
rig.animation_data.action = bpy.data.actions['attack']; rig.animation_data.action_slot = bpy.data.actions['attack'].slots[0]
for f in (1, 11, 15):
    sc.frame_set(f); upd(); print('LOGCHK', f, tuple(round(c, 2) for c in (rig.matrix_world @ pb['log'].tail)))

# ---------- 頂點動畫輸出（同 export.py 格式）----------
arm = OB.modifiers.new('arm', 'ARMATURE'); arm.object = rig
CLIPS = [('idle', 2, True), ('walk', 1, True), ('run', 1, True), ('attack', 2, False), ('death', 2, False)]
def export_vat(OUTD, CLIPS=CLIPS):
    me = OB.data; uvl = me.uv_layers['bake'].data; keymap = {}; vid, uv_, idx = [], [], []
    for p in me.polygons:
        for li in p.loop_indices:
            v = me.loops[li].vertex_index; u = tuple(round(c, 5) for c in uvl[li].uv)
            # 平面著色：每個面的頂點各自獨立（法線不共享），用 (頂點, 面) 當鍵
            k = (v, u)
            if k not in keymap: keymap[k] = len(vid); vid.append(v); uv_.append(u)
            idx.append(keymap[k])
    NV = len(me.vertices); W = 1024; RPF = (NV + W - 1) // W
    pos, nrm, meta, row = [], [], {}, 0
    for name, step, loop in CLIPS:
        act = bpy.data.actions[name]; rig.animation_data.action = act
        if act.slots: rig.animation_data.action_slot = act.slots[0]
        f0, f1 = int(act.frame_range[0]), int(act.frame_range[1])
        frames = list(range(f0, f1 + (0 if loop else 1), step))
        for f in frames:
            sc.frame_set(f); d = bpy.context.evaluated_depsgraph_get(); ev = OB.evaluated_get(d); m2 = ev.to_mesh()
            co = np.empty(NV * 3, np.float32); m2.vertices.foreach_get('co', co); co = co.reshape(-1, 3)
            nn = np.empty(NV * 3, np.float32); m2.vertices.foreach_get('normal', nn); nn = nn.reshape(-1, 3)
            ev.to_mesh_clear()
            co = np.stack([co[:, 0], co[:, 2], -co[:, 1]], 1); nn = np.stack([nn[:, 0], nn[:, 2], -nn[:, 1]], 1)
            pos.append(co); nrm.append(nn)
        meta[name] = {'row': row, 'n': len(frames), 'fps': 30 / step, 'loop': loop}; row += len(frames)
    NF = row
    def pack(frames):
        a = np.zeros((NF * RPF * W, 4), np.float32)
        for i, fr in enumerate(frames): a[i * RPF * W: i * RPF * W + NV, :3] = fr
        return a
    pack(pos).astype(np.float16).tofile(f'{OUTD}/vat-pos.bin')
    N = pack(nrm); N = np.clip(np.round((N * 0.5 + 0.5) * 255), 0, 255).astype(np.uint8); N[:, 3] = 255; N.tofile(f'{OUTD}/vat-nrm.bin')
    # mesh.bin：vid 指向 VAT 的列（這裡每個角都是獨立的一列）
    uv = np.array(uv_, np.float32); vv = np.array(vid, np.float32); i32 = len(vid) >= 65536; ix = np.array(idx, np.uint32 if i32 else np.uint16)
    with open(f'{OUTD}/mesh.bin', 'wb') as fh: fh.write(uv.tobytes()); fh.write(vv.tobytes()); fh.write(ix.tobytes())
    json.dump({'nv': NV, 'nvert': len(vid), 'nidx': len(idx), 'idx32': i32, 'w': W, 'rpf': RPF, 'frames': NF, 'clips': meta, 'tris': len(idx) // 3}, open(f'{OUTD}/meta.json', 'w'), indent=1)
    print('EXPORT', OUTD, NV, len(idx) // 3, NF)
export_vat(OUT); export_vat(OUT + '/lod1', [(n, st * 2, lp) for n, st, lp in CLIPS])
bpy.ops.wm.save_as_mainfile(filepath=OUT + '/ram.blend')
