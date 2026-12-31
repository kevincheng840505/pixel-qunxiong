import bpy, os, sys
from bl_ext.user_default.mpfb.services.humanservice import HumanService
from bl_ext.user_default.mpfb.services.locationservice import LocationService
from bl_ext.user_default.mpfb.services.targetservice import TargetService
bpy.ops.wm.read_factory_settings(use_empty=True)
UD = LocationService.get_user_data()
macro = TargetService.get_default_macro_info_dict()
macro.update(gender=1.0, age=0.58, muscle=0.72, weight=0.45, proportions=0.65, height=0.6)
macro['race'] = {'asian': 0.92, 'caucasian': 0.05, 'african': 0.03}
bm = HumanService.create_human(macro_detail_dict=macro)
HumanService.add_builtin_rig(bm, 'game_engine')
HumanService.set_character_skin(os.path.join(UD, 'skins/middleage_asian_male/middleage_asian_male.mhmat'), bm, skin_type='ENHANCED_SSS')
for typ, f in [('Eyes', 'eyes/high-poly/high-poly.mhclo'), ('Eyebrows', 'eyebrows/eyebrow001/eyebrow001.mhclo'), ('Eyelashes', 'eyelashes/eyelashes01/eyelashes01.mhclo'), ('Teeth', 'teeth/teeth_base/teeth_base.mhclo')]:
    p = os.path.join(UD, f)
    if os.path.exists(p): HumanService.add_mhclo_asset(p, bm, asset_type=typ, subdiv_levels=0, material_type='MAKESKIN')
    else: print('MISSING', p)
print('OBJS', [(o.name, o.type, len(o.data.vertices) if o.type=='MESH' else 0) for o in bpy.data.objects])
bpy.ops.wm.save_as_mainfile(filepath=os.path.expanduser('~/w3d/human.blend'))
