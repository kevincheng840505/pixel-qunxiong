import bpy, math, mathutils, sys, os
argv = sys.argv[sys.argv.index('--')+1:]
sc = bpy.context.scene
cam = sc.camera
cam.data.lens = 40
tgt = mathutils.Vector((0, 1.6, 0.9)); yaw = -0.55; dist = 9.5
cam.location = tgt + mathutils.Vector((math.sin(yaw) * dist, -math.cos(yaw) * dist, 4.8))
cam.rotation_euler = (tgt - cam.location).to_track_quat('-Z', 'Y').to_euler()
sc.render.resolution_x, sc.render.resolution_y = 1600, 900
sc.render.filepath = argv[0]
bpy.ops.render.render(write_still=True)
