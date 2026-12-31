# 騎兵預覽：-- outprefix clip(idle/walk/run/attack/death) yaw
import bpy, sys, math
from mathutils import Vector
a = sys.argv[sys.argv.index('--') + 1:]; out, clips = a[0], a[1].split(','); yaw = float(a[2]) if len(a) > 2 else 0.0
sc = bpy.context.scene; hr = bpy.data.objects['horse_rig']; rg = bpy.data.objects['Human.rig']
hr.data.pose_position = 'POSE'; rg.data.pose_position = 'POSE'
import json
for clip in clips:
    ca, ha = json.loads(sc['CAV'])[clip]
    for o, n in ((rg, ca), (hr, ha)):
        act = bpy.data.actions[n]; o.animation_data.action = act
        if act.slots: o.animation_data.action_slot = act.slots[0]
    cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam')); sc.collection.objects.link(cam); sc.camera = cam
    c = Vector((0, -0.2, 1.3))
    cam.location = c + Vector((math.cos(yaw) * 5.5, math.sin(yaw) * 5.5, 0.7)); cam.rotation_euler = (c - cam.location).to_track_quat('-Z', 'Y').to_euler()
    sc.render.engine = 'CYCLES'; sc.cycles.samples = 10; w = bpy.data.worlds.new('w'); sc.world = w; w.use_nodes = True; w.node_tree.nodes['Background'].inputs[1].default_value = 1.0
    sun = bpy.data.objects.new('sun', bpy.data.lights.new('sun', 'SUN')); sun.data.energy = 4; sun.rotation_euler = (0.8, 0.3, 0.6); sc.collection.objects.link(sun)
    if clip == clips[0]: bpy.ops.mesh.primitive_plane_add(size=20)
    sc.render.resolution_x, sc.render.resolution_y = 400, 360
    f0, f1 = bpy.data.actions[ca].frame_range
    for i in range(4):
        sc.frame_set(int(f0 + (f1 - f0) * i / 4)); sc.render.filepath = f'{out}-{clip}-{i}.png'; bpy.ops.render.render(write_still=True)
