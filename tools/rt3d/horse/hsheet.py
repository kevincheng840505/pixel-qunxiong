import bpy, sys, math
from mathutils import Vector
a = sys.argv[sys.argv.index('--') + 1:]; name, out = a[0], a[1]
sc = bpy.context.scene; rig = bpy.data.objects['horse_rig']
act = bpy.data.actions[name]; rig.animation_data.action = act
if act.slots: rig.animation_data.action_slot = act.slots[0]
cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam')); sc.collection.objects.link(cam); sc.camera = cam
c = Vector((0, 0.1, 0.85)); yaw = float(a[2]) if len(a) > 2 else 0.0
cam.location = c + Vector((math.cos(yaw) * 5.2, math.sin(yaw) * 5.2, 0.6)); cam.rotation_euler = (c - cam.location).to_track_quat('-Z', 'Y').to_euler()
sc.render.engine = 'CYCLES'; sc.cycles.samples = 8; w = bpy.data.worlds.new('w'); sc.world = w; w.use_nodes = True; w.node_tree.nodes['Background'].inputs[1].default_value = 1.0
sun = bpy.data.objects.new('sun', bpy.data.lights.new('sun', 'SUN')); sun.data.energy = 4; sun.rotation_euler = (0.8, 0.3, 0.6); sc.collection.objects.link(sun)
bpy.ops.mesh.primitive_plane_add(size=20); 
sc.render.resolution_x, sc.render.resolution_y = 400, 300
f0, f1 = act.frame_range
for i in range(6):
    sc.frame_set(int(f0 + (f1 - f0) * i / 6)); sc.render.filepath = f'{out}-{i}.png'; bpy.ops.render.render(write_still=True)
