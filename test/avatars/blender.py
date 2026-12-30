# A figure made in Blender, for the reader of avatars to meet a file that this
# repository's own code did not write (test/avatars/blender.glb, and
# server/tests/test_avatar.py, "one made in Blender").
#
# It is made the way someone following a tutorial might: boxes joined into one
# mesh, an armature, Ctrl-P "With Automatic Weights", three materials, three
# actions keyed at a few frames with Blender's own curves between them and
# pushed down into the NLA, and File > Export > glTF 2.0 with one box ticked
# that is not ticked as it comes: Include > Custom Properties, which is what
# carries an action's "speed".
#
#   blender -b --factory-startup --python test/avatars/blender.py -- OUT.glb extras
#
# No test runs this: Blender is not something the tests may ask for. The file
# it wrote on 28 December 2026 with Blender 5.3.1 is kept beside it. Run it
# again when a new Blender is to be tried, and check what it writes with
#
#   cd server && uv run python -m wwwad_server.avatar OUT.glb
#
# The words after OUT.glb are each a way a real file may differ, and
# docs/AVATARS.md ("A figure from Blender") says what the reader made of each:
#
#   extras          tick Custom Properties, so that "speed" is written
#   smooth          Shade Smooth
#   default-scene   leave Blender's own camera and light in the scene
#   texture         a picture on the shirt, kept inside the file
#   shapekey        a shape key, and an action that moves it
#   turned          the armature turned and made half size, and that never applied
#   no-nla          the actions not pushed down, only kept
#   from-zero       tick Animation > "Set all glTF Animation starting at 0"
#   draco           tick Data > Compression: refused
#   curves          untick Animation > Sampling Animations: refused
#   separate        Format: glTF Separate, and so OUT.gltf: refused
import sys
import math
import bpy
from mathutils import Quaternion, Vector

args = sys.argv[sys.argv.index('--') + 1:]
out = args[0]

flags = set(args[1:])
extras = 'extras' in flags
smooth = 'smooth' in flags
if 'default-scene' in flags:
    # Blender as it opens: a camera, a light and a cube. Only the cube goes.
    bpy.data.objects.remove(bpy.data.objects['Cube'])
else:
    bpy.ops.object.select_all(action='SELECT')
    bpy.ops.object.delete()

# ---- the armature: Blender's own axes, z up, the figure facing -y ----
BONES = [
    # name, parent, head, tail
    ('hips', None, (0, 0, 0.95), (0, 0, 1.10)),
    ('spine', 'hips', (0, 0, 1.10), (0, 0, 1.45)),
    ('head', 'spine', (0, 0, 1.45), (0, 0, 1.75)),
]
for side, x in (('L', 1), ('R', -1)):
    BONES += [
        ('upper_arm.' + side, 'spine', (0.24 * x, 0, 1.42), (0.24 * x, 0, 1.12)),
        ('forearm.' + side, 'upper_arm.' + side, (0.24 * x, 0, 1.12), (0.24 * x, 0, 0.82)),
        ('thigh.' + side, 'hips', (0.10 * x, 0, 0.95), (0.10 * x, 0, 0.50)),
        ('shin.' + side, 'thigh.' + side, (0.10 * x, 0, 0.50), (0.10 * x, 0, 0.06)),
    ]

arm_data = bpy.data.armatures.new('Armature')
arm = bpy.data.objects.new('Armature', arm_data)
bpy.context.collection.objects.link(arm)
bpy.context.view_layer.objects.active = arm
bpy.ops.object.mode_set(mode='EDIT')
for name, parent, head, tail in BONES:
    b = arm_data.edit_bones.new(name)
    b.head, b.tail = head, tail
    if parent:
        b.parent = arm_data.edit_bones[parent]
bpy.ops.object.mode_set(mode='OBJECT')


# ---- materials: a Principled BSDF each, in one colour ----
def material(name, rgb):
    m = bpy.data.materials.new(name)
    if not m.node_tree:
        m.use_nodes = True      # Blender before 5.0: a material has no nodes until asked
    bsdf = m.node_tree.nodes.get('Principled BSDF')
    bsdf.inputs['Base Color'].default_value = (*rgb, 1)
    if name == 'shirt' and 'texture' in flags:
        # A picture on the shirt, kept inside the file.
        img = bpy.data.images.new('check', 64, 64)
        px = []
        for y in range(64):
            for x in range(64):
                on = (x // 8 + y // 8) % 2
                px += [1.0, 1.0 * on, 0.2, 1.0]
        img.pixels = px
        img.pack()
        tex = m.node_tree.nodes.new('ShaderNodeTexImage')
        tex.image = img
        m.node_tree.links.new(tex.outputs['Color'], bsdf.inputs['Base Color'])
    return m


SKIN = material('skin', (0.80, 0.55, 0.40))
SHIRT = material('shirt', (0.10, 0.30, 0.60))
TROUSERS = material('trousers', (0.15, 0.15, 0.18))

# ---- the mesh: a box about each bone, cut across so it can bend ----
BOXES = {
    'hips': (0.34, 0.20, SHIRT), 'spine': (0.38, 0.22, SHIRT), 'head': (0.22, 0.22, SKIN),
    'upper_arm': (0.10, 0.10, SHIRT), 'forearm': (0.09, 0.09, SKIN),
    'thigh': (0.15, 0.15, TROUSERS), 'shin': (0.12, 0.12, TROUSERS),
}
parts = []
for name, parent, head, tail in BONES:
    w, d, mat = BOXES[name.split('.')[0]]
    h = abs(tail[2] - head[2])
    mid = ((head[0] + tail[0]) / 2, 0, (head[2] + tail[2]) / 2)
    bpy.ops.mesh.primitive_cube_add(size=1, location=mid)
    ob = bpy.context.active_object
    ob.scale = (w, d, h)
    bpy.ops.object.transform_apply(scale=True)
    ob.data.materials.append(mat)
    parts.append(ob)
# Feet, so it stands on the ground and has a front.
for x in (0.10, -0.10):
    bpy.ops.mesh.primitive_cube_add(size=1, location=(x, -0.06, 0.03))
    ob = bpy.context.active_object
    ob.scale = (0.11, 0.26, 0.06)
    bpy.ops.object.transform_apply(scale=True)
    ob.data.materials.append(TROUSERS)
    parts.append(ob)
# A nose, so its front can be told in a picture.
bpy.ops.mesh.primitive_cube_add(size=1, location=(0, -0.13, 1.60))
ob = bpy.context.active_object
ob.scale = (0.05, 0.06, 0.05)
bpy.ops.object.transform_apply(scale=True)
ob.data.materials.append(SKIN)
parts.append(ob)

bpy.ops.object.select_all(action='DESELECT')
for ob in parts:
    ob.select_set(True)
bpy.context.view_layer.objects.active = parts[0]
bpy.ops.object.join()
body = bpy.context.active_object
body.name = 'Body'
bpy.ops.object.mode_set(mode='EDIT')
bpy.ops.mesh.select_all(action='SELECT')
bpy.ops.mesh.subdivide(number_cuts=1)
bpy.ops.object.mode_set(mode='OBJECT')
if smooth:
    bpy.ops.object.shade_smooth()

# ---- skin it: Ctrl-P, With Automatic Weights ----
bpy.ops.object.select_all(action='DESELECT')
body.select_set(True)
arm.select_set(True)
bpy.context.view_layer.objects.active = arm
bpy.ops.object.parent_set(type='ARMATURE_AUTO')
print('GROUPS', [(g.name) for g in body.vertex_groups])
most = max(len([g for g in v.groups if g.weight > 0]) for v in body.data.vertices)
print('MOST BONES TO A POINT', most, 'POINTS', len(body.data.vertices))

# ---- where it sees from: an Empty called "eyes", put between where its eyes
# would be and made a child of the head bone (Ctrl-P, Bone), so that it goes
# with the head. The reader takes where it is as the figure stands.
bpy.ops.object.empty_add(type='PLAIN_AXES', location=(0, -0.11, 1.64))
eyes = bpy.context.active_object
eyes.name = 'eyes'
bpy.ops.object.select_all(action='DESELECT')
eyes.select_set(True)
arm.select_set(True)
bpy.context.view_layer.objects.active = arm
arm_data.bones.active = arm_data.bones['head']
bpy.ops.object.parent_set(type='BONE', keep_transform=True)
print('EYES', eyes.parent_type, eyes.parent_bone, tuple(round(v, 3) for v in eyes.matrix_world.translation))

if 'shapekey' in flags:
    body.shape_key_add(name='Basis')
    k = body.shape_key_add(name='Puff')
    for i, v in enumerate(body.data.vertices):
        k.data[i].co = v.co * 1.05
if 'turned' in flags:
    # Left as many files are: the armature object itself turned and
    # scaled, and that never applied. What Blender shows is a figure
    # half as tall facing along x, and that is what should be read.
    arm.scale = (0.5, 0.5, 0.5)
    arm.rotation_euler = (0, 0, math.radians(90))

# ---- three actions, keyed at a few frames ----
FPS = 24
bpy.context.scene.render.fps = FPS
X = Vector((1, 0, 0))


def swing(angle):
    return Quaternion(X, angle)


def action(name, frames, pose, speed=None):
    # frames: the frame numbers keyed; pose(i) -> {bone: quaternion}
    act = bpy.data.actions.new(name)
    if speed is not None:
        act['speed'] = speed
    arm.animation_data_create()
    arm.animation_data.action = act
    for i, f in enumerate(frames):
        for bone, q in pose(i).items():
            pb = arm.pose.bones[bone]
            pb.rotation_quaternion = q
            pb.keyframe_insert('rotation_quaternion', frame=f)
    return act


def stride(reach, bend):
    def pose(i):
        s = (1, 0, -1, 0, 1)[i]           # forward, passing, back, passing, forward
        lift = (0, 1, 0, 0, 0)[i], (0, 0, 0, 1, 0)[i]
        return {
            'thigh.L': swing(reach * s), 'thigh.R': swing(-reach * s),
            'shin.L': swing(-bend * lift[0]), 'shin.R': swing(-bend * lift[1]),
            'upper_arm.L': swing(-reach * 0.7 * s), 'upper_arm.R': swing(reach * 0.7 * s),
            'forearm.L': swing(bend * 0.3), 'forearm.R': swing(bend * 0.3),
            'spine': swing(0.03 * reach),
        }
    return pose


def breathe(i):
    a = (0, 0.03, 0)[i]
    return {'spine': swing(a), 'head': swing(-a),
            'thigh.L': swing(0), 'thigh.R': swing(0), 'shin.L': swing(0), 'shin.R': swing(0),
            'upper_arm.L': swing(0), 'upper_arm.R': swing(0),
            'forearm.L': swing(0), 'forearm.R': swing(0)}


acts = [
    action('stand', (1, 37, 73), breathe),
    action('walk', (1, 7, 13, 19, 25), stride(0.45, 0.6), speed=1.4),
    action('run', (1, 5, 9, 13, 17), stride(0.8, 1.2), speed=3.5),
]
# What a person does so that Blender keeps an action that is not the
# current one: push each down into the NLA as a track of its own.
if 'no-nla' in flags:
    # Left as data only, each kept by a fake user, the last one current.
    for act in acts:
        act.use_fake_user = True
else:
    arm.animation_data.action = None
    for act in acts:
        track = arm.animation_data.nla_tracks.new()
        track.name = act.name
        track.strips.new(act.name, 1, act)
if 'shapekey' in flags:
    body.data.shape_keys.animation_data_create()
    sk = bpy.data.actions.new('walk-puff')
    body.data.shape_keys.animation_data.action = sk
    kb = body.data.shape_keys.key_blocks['Puff']
    for f, val in ((1, 0.0), (13, 1.0), (25, 0.0)):
        kb.value = val
        kb.keyframe_insert('value', frame=f)
for pb in arm.pose.bones:
    pb.rotation_quaternion = (1, 0, 0, 0)

# ---- File > Export > glTF 2.0, as it comes ----
kw = {'filepath': out, 'export_format': 'GLB'}
if extras:
    kw['export_extras'] = True
if 'draco' in flags:
    kw['export_draco_mesh_compression_enable'] = True
if 'curves' in flags:
    kw['export_force_sampling'] = False
if 'separate' in flags:
    kw['export_format'] = 'GLTF_SEPARATE'
if 'from-zero' in flags:
    kw['export_anim_slide_to_zero'] = True
bpy.ops.export_scene.gltf(**kw)
print('WROTE', out)
