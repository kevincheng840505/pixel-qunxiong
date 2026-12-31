# 動作接觸表：每個動作取 6 格算圖
import bpy, sys, math, mathutils
argv = sys.argv[sys.argv.index('--')+1:]
sc = bpy.context.scene; rig = bpy.data.objects['Human.rig']
name, n, out = argv[4], int(argv[5]), argv[6]
rig.animation_data.action = bpy.data.actions[name]
sc.render.resolution_x, sc.render.resolution_y = 360, 600
sc.cycles.samples = 12
cam = sc.camera; tgt = mathutils.Vector((0, 0, 1.0)); yaw = float(argv[7]) if len(argv) > 7 else -1.2; dist = 4.6
cam.data.lens = 50; cam.location = tgt + mathutils.Vector((math.sin(yaw) * dist, -math.cos(yaw) * dist, 0.4)); cam.rotation_euler = (tgt - cam.location).to_track_quat('-Z', 'Y').to_euler()
for i in range(6):
    sc.frame_set(1 + round(i * n / 6))
    sc.render.filepath = f'{out}-{i}.png'; bpy.ops.render.render(write_still=True)
