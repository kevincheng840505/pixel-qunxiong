# 一隊戟兵：把整個角色做成集合實例，排成方陣，從遊戲的斜上方視角拍
import bpy, math, random, mathutils
random.seed(3)
sc = bpy.context.scene
col = bpy.data.collections.new('soldier')
for o in list(sc.collection.objects):
    if o.type in ('MESH', 'ARMATURE') and o.name not in ('Plane',):
        sc.collection.objects.unlink(o); col.objects.link(o)
for r in range(4):
    for c in range(7):
        if r == 0 and c == 3: continue
        e = bpy.data.objects.new(f's{r}{c}', None); e.instance_type = 'COLLECTION'; e.instance_collection = col
        e.location = (c * 0.95 - 2.85 + random.uniform(-0.08, 0.08), r * 1.05 + random.uniform(-0.08, 0.08), 0); e.rotation_euler = (0, 0, random.uniform(-0.08, 0.08))
        sc.collection.objects.link(e)
sc.collection.children.link(col); col.hide_render = False
# 原件留在第一排中間
