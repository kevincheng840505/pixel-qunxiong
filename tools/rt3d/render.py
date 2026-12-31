import bpy, sys, math, mathutils, os
argv = sys.argv[sys.argv.index('--')+1:]
out, mode = argv[0], (argv[1] if len(argv) > 1 else 'full')
sc = bpy.context.scene
sc.render.engine = 'CYCLES'; sc.cycles.device = 'CPU'; sc.cycles.samples = int(argv[2]) if len(argv) > 2 else 48; sc.cycles.use_denoising = True
sc.render.resolution_x, sc.render.resolution_y = (900, 1200) if mode != 'head' else (900, 900)
sc.render.film_transparent = False
w = bpy.data.worlds.new('W'); sc.world = w; w.use_nodes = True
bg = w.node_tree.nodes['Background']; et = w.node_tree.nodes.new('ShaderNodeTexEnvironment'); et.image = bpy.data.images.load(os.path.expanduser('~/w3d/tex/hdri.hdr'))
mp = w.node_tree.nodes.new('ShaderNodeMapping'); tc = w.node_tree.nodes.new('ShaderNodeTexCoord'); mp.inputs['Rotation'].default_value[2] = 2.2
w.node_tree.links.new(tc.outputs['Generated'], mp.inputs['Vector']); w.node_tree.links.new(mp.outputs['Vector'], et.inputs['Vector']); w.node_tree.links.new(et.outputs['Color'], bg.inputs['Color']); bg.inputs[1].default_value = 1.0
def light(name, typ, loc, energy, size=1, color=(1,1,1)):
    l = bpy.data.lights.new(name, typ); l.energy = energy; l.color = color
    if typ == 'AREA': l.size = size
    o = bpy.data.objects.new(name, l); sc.collection.objects.link(o); o.location = loc
    d = mathutils.Vector((0, 0, 1.0)) - o.location; o.rotation_euler = d.to_track_quat('-Z', 'Y').to_euler(); return o
sun = bpy.data.lights.new('sun', 'SUN'); sun.energy = 3.2; sun.angle = 0.05; sun.color = (1, 0.93, 0.82); so = bpy.data.objects.new('sun', sun); sc.collection.objects.link(so); so.rotation_euler = (math.radians(50), 0, math.radians(35))
light('rim', 'AREA', (-1.2, 2.8, 2.6), 250, 2, (1, 0.97, 0.9))
# ground
bpy.ops.mesh.primitive_plane_add(size=20); g = bpy.context.object
gm = bpy.data.materials.new('G'); gm.use_nodes = True; gm.node_tree.nodes['Principled BSDF'].inputs['Base Color'].default_value = (0.22, 0.19, 0.15, 1); gm.node_tree.nodes['Principled BSDF'].inputs['Roughness'].default_value = 0.9; g.data.materials.append(gm); g.is_shadow_catcher = True
cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam')); sc.collection.objects.link(cam); sc.camera = cam
H = max([1.0] + [(o.matrix_world @ mathutils.Vector(v)).z for o in bpy.data.objects if o.type=='MESH' and o.name!='Plane' for v in o.bound_box if o.name not in ('ji',)])
print('HEIGHT', H)
yaw = float(argv[3]) if len(argv) > 3 else -0.35
if mode == 'head': tgt = mathutils.Vector((0, 0, H - 0.12)); dist = 0.9; cam.data.lens = 85
else: tgt = mathutils.Vector((0, 0, H * 0.58)); dist = 3.6; cam.data.lens = 50
cam.location = tgt + mathutils.Vector((math.sin(yaw) * dist, -math.cos(yaw) * dist, 0.15 if mode=='head' else 0.35))
cam.rotation_euler = (tgt - cam.location).to_track_quat('-Z', 'Y').to_euler()
sc.view_settings.look = 'AgX - Medium High Contrast' if 'AgX - Medium High Contrast' in [x for x in ['AgX - Medium High Contrast']] else 'None'
sc.render.filepath = out
bpy.ops.render.render(write_still=True)
