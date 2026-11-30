# 群雄誌 部隊模型（Blender 無介面建模）：寫實比例的步卒與騎馬主將
# 身體用 Skin 修改器沿骨架長出肌肉輪廓，再細分、減面；盔甲、兵器另外加上。
# 產出 img/models/unit_*.glb，每個含兩個材質：body（頂點色）與 tab（白色頂點色，遊戲裡染勢力色）。
# 用法：python3 tools/blender_units.py <輸出資料夾> [預覽.png]
# 座標：Blender -Y 為前方（遊戲 +Z），Z 為高；人高約 1.75，輸出時縮成遊戲單位。
import bpy, bmesh, math, sys, os
from mathutils import Vector, Matrix

OUT = sys.argv[1]; PREVIEW = sys.argv[2] if len(sys.argv) > 2 else None
os.makedirs(OUT, exist_ok=True)
SCALE = 0.5            # 1.75 m → 約 0.88 遊戲單位

def lin(h):
    h = h.lstrip('#'); c = [int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)]
    return tuple(x / 12.92 if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4 for x in c)
C = {k: lin(v) for k, v in dict(
    skin='#c99a72', cloth='#3b3530', clothLt='#5a5046', iron='#4a4c50', ironLt='#7c7f84', lacquer='#2e2622',
    leather='#6e4a2c', wood='#6b4a2a', bronze='#a9803e', white='#ffffff', horse='#6b4630', horseDk='#3d2a1e',
    mane='#231a14', hoof='#2a2420', saddle='#5a2a1e', plume='#a8302a', gold='#c9a35a').items()}

def clear():
    for ob in list(bpy.data.objects): bpy.data.objects.remove(ob, do_unlink=True)
    for me in list(bpy.data.meshes): bpy.data.meshes.remove(me)

MATS = {}
def mats():
    if MATS: return MATS
    for name in ('body', 'tab'):
        m = bpy.data.materials.new(name); m.use_nodes = True
        nt = m.node_tree; bsdf = nt.nodes.get('Principled BSDF')
        vc = nt.nodes.new('ShaderNodeVertexColor'); vc.layer_name = 'Col'
        nt.links.new(vc.outputs['Color'], bsdf.inputs['Base Color'])
        bsdf.inputs['Roughness'].default_value = 0.75
        MATS[name] = m
    return MATS

def paint(ob, col, tab=False):
    """整個物件填單色，指定材質"""
    me = ob.data
    if 'Col' not in me.color_attributes: me.color_attributes.new('Col', 'FLOAT_COLOR', 'CORNER')
    a = me.color_attributes['Col']
    for d in a.data: d.color = (*col, 1.0)
    me.materials.clear(); me.materials.append(mats()['tab' if tab else 'body'])
    return ob

def link(me, name='part'):
    ob = bpy.data.objects.new(name, me); bpy.context.collection.objects.link(ob); return ob

def apply_mods(ob):
    dg = bpy.context.evaluated_depsgraph_get()
    me = bpy.data.meshes.new_from_object(ob.evaluated_get(dg))
    ob.modifiers.clear(); old = ob.data; ob.data = me; bpy.data.meshes.remove(old)
    return ob

def skin_body(joints, edges, radii, subdiv=1, name='skin'):
    """joints: {名: (x,y,z)}；edges: [(a,b)]；radii: {名: (rx, ry)}"""
    names = list(joints)
    me = bpy.data.meshes.new(name)
    me.from_pydata([joints[n] for n in names], [(names.index(a), names.index(b)) for a, b in edges], [])
    ob = link(me, name)
    md = ob.modifiers.new('skin', 'SKIN'); md.use_smooth_shade = True; md.branch_smoothing = 0.6
    sv = me.skin_vertices[0].data
    for i, n in enumerate(names):
        r = radii.get(n, (0.05, 0.05)); sv[i].radius = r
    sv[0].use_root = True
    if subdiv:
        sd = ob.modifiers.new('sub', 'SUBSURF'); sd.levels = subdiv; sd.render_levels = subdiv
    return apply_mods(ob)

def prim(kind, loc, scale=(1, 1, 1), rot=(0, 0, 0), **kw):
    bm = bmesh.new()
    if kind == 'sphere': bmesh.ops.create_uvsphere(bm, u_segments=kw.get('seg', 10), v_segments=kw.get('ring', 7), radius=1)
    elif kind == 'cyl': bmesh.ops.create_cone(bm, cap_ends=True, segments=kw.get('seg', 8), radius1=kw.get('r1', 1), radius2=kw.get('r2', 1), depth=1)
    elif kind == 'cube': bmesh.ops.create_cube(bm, size=1)
    me = bpy.data.meshes.new(kind); bm.to_mesh(me); bm.free()
    ob = link(me, kind)
    ob.location = loc; ob.scale = scale; ob.rotation_euler = rot
    return ob

def seg_cyl(a, b, r1, r2=None, seg=8):
    """兩點之間的圓柱（兵器桿、弓臂等）"""
    a, b = Vector(a), Vector(b); d = b - a
    ob = prim('cyl', (a + b) / 2, (1, 1, d.length), seg=seg, r1=r1, r2=r2 if r2 is not None else r1)
    ob.rotation_mode = 'QUATERNION'; ob.rotation_quaternion = Vector((0, 0, 1)).rotation_difference(d.normalized())
    return ob

def join(obs, name):
    bpy.ops.object.select_all(action='DESELECT')
    bpy.context.view_layer.objects.active = obs[0]
    for o in obs: o.select_set(True)
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    bpy.ops.object.join()
    ob = bpy.context.view_layer.objects.active; ob.name = name
    return ob

# ---------------- 人 ----------------
def human(pose='spear', seated=False, armor='lamellar', ox=0.0, oy=0.0, oz=0.0, general=False):
    """回傳零件物件列表。pose: spear 持矛 / shield 刀盾 / bow 弓手 / halberd 主將持戟"""
    P = lambda x, y, z: (x + ox, y + oy, z + oz)
    J = {'pelvis': P(0, 0, 0.98), 'spine': P(0, 0.01, 1.18), 'chest': P(0, 0.0, 1.38), 'neck': P(0, -0.01, 1.54)}
    R = {'pelvis': (0.15, 0.11), 'spine': (0.13, 0.1), 'chest': (0.17, 0.11), 'neck': (0.055, 0.055)}
    E = [('pelvis', 'spine'), ('spine', 'chest'), ('chest', 'neck')]
    # 手臂：依持兵器姿勢
    arms = {
        'spear':  {'R': [(0.2, 0.0, 1.45), (0.25, -0.1, 1.2), (0.2, -0.3, 1.12)], 'L': [(-0.2, 0.0, 1.45), (-0.22, -0.12, 1.22), (-0.12, -0.34, 1.2)]},
        'shield': {'R': [(0.2, 0.0, 1.45), (0.27, 0.02, 1.2), (0.28, -0.12, 1.0)], 'L': [(-0.2, 0.0, 1.45), (-0.26, -0.14, 1.24), (-0.16, -0.3, 1.24)]},
        'bow':    {'R': [(0.2, 0.0, 1.45), (0.2, 0.05, 1.33), (0.08, -0.06, 1.42)], 'L': [(-0.2, 0.0, 1.45), (-0.24, -0.3, 1.42), (-0.24, -0.58, 1.42)]},
        'halberd':{'R': [(0.2, 0.0, 1.45), (0.3, -0.06, 1.22), (0.3, -0.2, 1.08)], 'L': [(-0.2, 0.0, 1.45), (-0.26, -0.12, 1.2), (-0.18, -0.3, 1.1)]},
    }[pose]
    for s in 'LR':
        sh, el, wr = arms[s]
        J[f'sh{s}'], J[f'el{s}'], J[f'wr{s}'] = P(*sh), P(*el), P(*wr)
        R[f'sh{s}'], R[f'el{s}'], R[f'wr{s}'] = (0.075, 0.075), (0.055, 0.055), (0.04, 0.04)
        E += [('chest', f'sh{s}'), (f'sh{s}', f'el{s}'), (f'el{s}', f'wr{s}')]
        sx = 1 if s == 'R' else -1
        if seated:   # 騎乘：大腿往前張開跨在馬背兩側
            hp, kn, an, ft = (0.12 * sx, 0, 0.95), (0.32 * sx, -0.26, 0.82), (0.36 * sx, -0.16, 0.4), (0.36 * sx, -0.28, 0.36)
        else:
            st = 0.06 if s == 'L' else -0.04   # 前後腳錯開
            hp, kn, an, ft = (0.1 * sx, 0, 0.93), (0.11 * sx, st - 0.03, 0.5), (0.12 * sx, st, 0.08), (0.12 * sx, st - 0.12, 0.04)
        J[f'hp{s}'], J[f'kn{s}'], J[f'an{s}'], J[f'ft{s}'] = P(*hp), P(*kn), P(*an), P(*ft)
        R[f'hp{s}'], R[f'kn{s}'], R[f'an{s}'], R[f'ft{s}'] = (0.1, 0.1), (0.068, 0.068), (0.048, 0.048), (0.045, 0.045)
        E += [('pelvis', f'hp{s}'), (f'hp{s}', f'kn{s}'), (f'kn{s}', f'an{s}'), (f'an{s}', f'ft{s}')]
    parts = [paint(skin_body(J, E, R, 1, 'body'), C['cloth'])]
    # 頭、手
    parts.append(paint(prim('sphere', P(0, -0.02, 1.66), (0.085, 0.095, 0.11)), C['skin']))
    for s in 'LR': parts.append(paint(prim('sphere', J[f'wr{s}'], (0.04, 0.04, 0.045), seg=6, ring=4), C['skin']))
    # 鎧甲：胸甲（札甲）＋肩甲
    parts.append(paint(prim('cyl', P(0, 0.0, 1.3), (0.2, 0.135, 0.36), seg=10, r1=1, r2=0.92), C['lacquer'] if armor == 'lamellar' else C['leather']))
    for s in (-1, 1): parts.append(paint(prim('sphere', P(0.21 * s, 0, 1.44), (0.09, 0.09, 0.065), seg=8, ring=5), C['iron']))
    # 罩袍下擺（勢力色）
    skirt = prim('cyl', P(0, 0.0, 0.9 if not seated else 1.0), (0.2, 0.15, 0.32 if not seated else 0.16), seg=10, r1=1.25, r2=0.95)
    parts.append(paint(skirt, C['white'], tab=True))
    # 腰帶
    parts.append(paint(prim('cyl', P(0, 0, 1.1), (0.185, 0.125, 0.045), seg=10), C['leather']))
    # 頭盔：鐵盔＋頂纓
    parts.append(paint(prim('sphere', P(0, -0.01, 1.71), (0.1, 0.11, 0.085), seg=10, ring=6), C['ironLt'] if not general else C['gold']))
    parts.append(paint(prim('cyl', P(0, 0.0, 1.66), (0.11, 0.115, 0.05), seg=10, r1=1, r2=0.95), C['iron']))   # 護頸
    if general:
        parts.append(paint(seg_cyl(P(0, 0, 1.78), P(0, 0.06, 1.98), 0.02, 0.05, 6), C['plume']))
        cape = prim('cube', P(0, 0.17, 1.12 if not seated else 1.2), (0.36, 0.03, 0.62 if not seated else 0.45), rot=(-0.18, 0, 0))
        parts.append(paint(cape, C['white'], tab=True))
    else:
        parts.append(paint(seg_cyl(P(0, 0, 1.78), P(0, 0.02, 1.86), 0.012, 0.03, 5), C['plume']))
    # 兵器
    if pose == 'spear':
        a, b = Vector(P(0.2, 0.25, 0.25)), Vector(P(0.13, -0.75, 2.35))
        parts.append(paint(seg_cyl(a, b, 0.016, None, 6), C['wood']))
        d = (b - a).normalized(); parts.append(paint(seg_cyl(b, b + d * 0.2, 0.03, 0.0, 6), C['ironLt']))
    elif pose == 'shield':
        parts.append(paint(prim('cyl', P(-0.2, -0.36, 1.12), (0.2, 0.2, 0.03), rot=(math.radians(80), 0, math.radians(-15)), seg=14), C['white'], tab=True))
        parts.append(paint(prim('cyl', P(-0.205, -0.385, 1.12), (0.05, 0.05, 0.03), rot=(math.radians(80), 0, math.radians(-15)), seg=8), C['bronze']))
        parts.append(paint(seg_cyl(P(0.28, -0.12, 0.98), P(0.36, -0.55, 1.32), 0.02, 0.008, 5), C['ironLt']))
    elif pose == 'bow':
        pts = [P(-0.24, -0.6, 1.42 + 0.55 * t) for t in (-1, -0.5, 0, 0.5, 1)]
        bend = [0, -0.07, -0.1, -0.07, 0]
        for k in range(4):
            a = Vector(pts[k]) + Vector((0, bend[k], 0)); b = Vector(pts[k + 1]) + Vector((0, bend[k + 1], 0))
            parts.append(paint(seg_cyl(a, b, 0.013, 0.013, 5), C['wood']))
        parts.append(paint(seg_cyl(P(0.12, 0.15, 1.05), P(0.18, 0.2, 1.55), 0.06, 0.07, 8), C['leather']))   # 箭壺
    elif pose == 'halberd':
        a, b = Vector(P(0.3, 0.3, 0.6)), Vector(P(0.3, -0.85, 2.6))
        parts.append(paint(seg_cyl(a, b, 0.02, None, 6), C['lacquer']))
        d = (b - a).normalized(); parts.append(paint(seg_cyl(b, b + d * 0.32, 0.035, 0.0, 6), C['ironLt']))
        side = prim('cube', tuple(b - d * 0.05 + Vector((0.08, 0, 0))), (0.16, 0.015, 0.09)); parts.append(paint(side, C['ironLt']))
        parts.append(paint(prim('sphere', tuple(b - d * 0.12), (0.03, 0.03, 0.06), seg=6, ring=4), C['plume']))
    # 靴
    for s in 'LR': parts.append(paint(prim('sphere', J[f'ft{s}'], (0.05, 0.09, 0.045), seg=8, ring=5), C['lacquer']))
    return parts

# ---------------- 馬 ----------------
def horse():
    J = {'tail0': (0, 0.95, 1.3), 'rump': (0, 0.72, 1.3), 'back': (0, 0.1, 1.3), 'wither': (0, -0.5, 1.36), 'chest': (0, -0.75, 1.3),
         'neck1': (0, -0.92, 1.62), 'neck2': (0, -1.08, 1.86), 'poll': (0, -1.18, 1.96), 'muzzle': (0, -1.48, 1.7)}
    R = {'tail0': (0.2, 0.2), 'rump': (0.4, 0.4), 'back': (0.4, 0.4), 'wither': (0.4, 0.4), 'chest': (0.34, 0.34),
         'neck1': (0.22, 0.22), 'neck2': (0.17, 0.17), 'poll': (0.13, 0.13), 'muzzle': (0.1, 0.1)}
    E = [('tail0', 'rump'), ('rump', 'back'), ('back', 'wither'), ('wither', 'chest'), ('chest', 'neck1'), ('neck1', 'neck2'), ('neck2', 'poll'), ('poll', 'muzzle')]
    # 四腿：前腿微抬（行進姿態）
    legs = {'FL': [(-0.17, -0.62, 1.12), (-0.17, -0.74, 0.6), (-0.16, -0.84, 0.32), (-0.16, -0.78, 0.06)],
            'FR': [(0.17, -0.62, 1.12), (0.17, -0.64, 0.6), (0.16, -0.64, 0.28), (0.16, -0.66, 0.04)],
            'HL': [(-0.18, 0.7, 1.12), (-0.18, 0.86, 0.72), (-0.16, 0.72, 0.3), (-0.16, 0.75, 0.04)],
            'HR': [(0.18, 0.7, 1.12), (0.18, 0.9, 0.72), (0.16, 0.82, 0.34), (0.16, 0.92, 0.08)]}
    for k, pts in legs.items():
        for i, p in enumerate(pts):
            J[f'{k}{i}'] = p; R[f'{k}{i}'] = [(0.17, 0.17), (0.09, 0.09), (0.065, 0.065), (0.07, 0.07)][i]
        E += [('wither' if k[0] == 'F' else 'rump', f'{k}0'), (f'{k}0', f'{k}1'), (f'{k}1', f'{k}2'), (f'{k}2', f'{k}3')]
    parts = [paint(skin_body(J, E, R, 1, 'horse'), C['horse'])]
    for k, pts in legs.items(): parts.append(paint(prim('cyl', (pts[3][0], pts[3][1], pts[3][2] - 0.02), (0.055, 0.06, 0.06), seg=8), C['hoof']))
    # 鬃毛、尾、耳
    parts.append(paint(prim('cube', (0, -0.98, 1.84), (0.05, 0.36, 0.14), rot=(math.radians(-50), 0, 0)), C['mane']))
    parts.append(paint(seg_cyl((0, 1.0, 1.32), (0, 1.2, 0.72), 0.07, 0.03, 6), C['mane']))
    for s in (-1, 1): parts.append(paint(seg_cyl((0.06 * s, -1.16, 2.02), (0.07 * s, -1.12, 2.14), 0.03, 0.0, 5), C['horse']))
    # 鞍、韉（韉用勢力色）
    parts.append(paint(prim('cyl', (0, -0.05, 1.64), (0.27, 0.32, 0.07), seg=12), C['saddle']))
    parts.append(paint(prim('cube', (0, -0.03, 1.42), (0.72, 0.62, 0.36)), C['white'], tab=True))
    # 轡頭
    parts.append(paint(prim('cyl', (0, -1.42, 1.72), (0.09, 0.1, 0.03), rot=(math.radians(60), 0, 0), seg=10), C['leather']))
    return parts

# ---------------- 組裝、減面、輸出 ----------------
def finalize(parts, name, ratio):
    ob = join(parts, name)
    # 減面：保持輪廓，三角面數控制在每人約 600 以內
    if ratio < 1:
        md = ob.modifiers.new('dec', 'DECIMATE'); md.ratio = ratio
        apply_mods(ob)
    bm = bmesh.new(); bm.from_mesh(ob.data); bmesh.ops.recalc_face_normals(bm, faces=bm.faces); bm.to_mesh(ob.data); bm.free()
    ob.scale = (SCALE, SCALE, SCALE)
    bpy.ops.object.select_all(action='DESELECT'); ob.select_set(True); bpy.context.view_layer.objects.active = ob
    bpy.ops.object.transform_apply(scale=True)
    for p in ob.data.polygons: p.use_smooth = True
    return ob

def export(ob, path):
    bpy.ops.object.select_all(action='DESELECT'); ob.select_set(True)
    kw = dict(filepath=path, export_format='GLB', use_selection=True, export_yup=True, export_apply=True,
              export_normals=True, export_texcoords=False, export_materials='EXPORT')
    try: bpy.ops.export_scene.gltf(**kw, export_vertex_color='ACTIVE')
    except TypeError: bpy.ops.export_scene.gltf(**kw, export_colors=True)

def tris(ob): return sum(len(p.vertices) - 2 for p in ob.data.polygons)

UNITS = {
    'unit_spear': lambda: human('spear'),
    'unit_shield': lambda: human('shield'),
    'unit_bow': lambda: human('bow', armor='leather'),
    'unit_general': lambda: horse() + human('halberd', seated=True, oz=0.72, oy=-0.05, general=True),
}
RATIO = {'unit_spear': 0.5, 'unit_shield': 0.5, 'unit_bow': 0.5, 'unit_general': 0.45}
for name, fn in UNITS.items():
    clear(); ob = finalize(fn(), name, RATIO[name])
    export(ob, f'{OUT}/{name}.glb'); print(name, tris(ob), 'tris')

if PREVIEW:
    clear()
    obs = []
    lay = [('unit_general', 0, 0)] + [('unit_spear', -0.7 + 0.45 * (i % 4), 1.0 + 0.5 * (i // 4)) for i in range(8)] + \
          [('unit_shield', 1.4 + 0.45 * (i % 2), 0.2 + 0.5 * (i // 2)) for i in range(4)] + [('unit_bow', -1.6 + 0.45 * (i % 2), 0.3 + 0.5 * (i // 2)) for i in range(4)]
    for name, x, y in lay:
        ob = finalize(UNITS[name](), name, RATIO[name]); ob.location = (x, y, 0); obs.append(ob)
    g = prim('cube', (0, 0, -0.05), (12, 12, 0.1)); paint(g, lin('#c8bc98'))
    for o in obs + [g]:
        for p in o.data.polygons: p.use_smooth = o is not g
    sc = bpy.context.scene; sc.render.engine = 'CYCLES'; sc.cycles.samples = 48; sc.cycles.device = 'CPU'
    sc.render.resolution_x, sc.render.resolution_y = 1400, 900
    cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam')); bpy.context.collection.objects.link(cam)
    cam.location = (3.4, -5.0, 3.2); cam.rotation_euler = (math.radians(56), 0, math.radians(34)); cam.data.lens = 60; sc.camera = cam
    sun = bpy.data.objects.new('sun', bpy.data.lights.new('sun', 'SUN')); sun.data.energy = 3.5; sun.rotation_euler = (math.radians(45), math.radians(-20), math.radians(-35))
    bpy.context.collection.objects.link(sun)
    sc.world = sc.world or bpy.data.worlds.new('w'); sc.world.use_nodes = True
    sc.world.node_tree.nodes['Background'].inputs['Color'].default_value = (*lin('#cfc3a6'), 1); sc.world.node_tree.nodes['Background'].inputs['Strength'].default_value = 0.8
    # 預覽時把勢力色材質染成藍色
    MATS['tab'].node_tree.nodes['Principled BSDF'].inputs['Base Color'].default_value = (*lin('#2f55a4'), 1)
    for l in list(MATS['tab'].node_tree.links):
        if l.to_socket.name == 'Base Color': MATS['tab'].node_tree.links.remove(l)
    sc.view_settings.view_transform = 'Standard'
    sc.render.filepath = PREVIEW; bpy.ops.render.render(write_still=True); print('preview', PREVIEW)
