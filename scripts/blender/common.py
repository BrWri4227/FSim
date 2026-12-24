"""Small modelling and baking helpers shared by the aircraft bakes."""
import math
import os
import time

import bpy
import numpy as np
from mathutils import Vector

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
scene.render.engine = 'CYCLES'
scene.world = bpy.data.worlds.new('w')
# CPU on purpose: baking ambient occlusion on the GPU took minutes, not seconds.
scene.cycles.device = 'CPU'

started = time.time()


def stage(name):
    print(f'STAGE {name} {time.time() - started:.0f}s', flush=True)


def material(name):
    return bpy.data.materials.get(name) or bpy.data.materials.new(name)


def link(name, mesh, mat, matrix=None):
    ob = bpy.data.objects.new(name, mesh)
    scene.collection.objects.link(ob)
    if matrix is not None:
        ob.matrix_world = matrix
    mesh.materials.clear()
    mesh.materials.append(material(mat))
    return ob


def only(obs):
    bpy.ops.object.select_all(action='DESELECT')
    for o in obs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = obs[0]


def apply_modifiers(ob):
    only([ob])
    bpy.ops.object.convert(target='MESH')
    return ob


def bevel(ob, width, segments=2):
    m = ob.modifiers.new('b', 'BEVEL')
    m.width, m.segments, m.limit_method, m.angle_limit = width, segments, 'ANGLE', math.radians(40)
    m.harden_normals = False
    return ob


def smooth(ob, angle=40):
    only([ob])
    bpy.ops.object.shade_smooth_by_angle(angle=math.radians(angle))
    return ob


def join(name, obs, mat):
    for o in obs:
        apply_modifiers(o)
    only(obs)
    bpy.ops.object.join()
    ob = bpy.context.view_layer.objects.active
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    ob.name = name
    ob.data.materials.clear()
    ob.data.materials.append(material(mat))
    return ob


def box(size, at, rot=(0, 0, 0), bev=0.012, seg=2):
    bpy.ops.mesh.primitive_cube_add(size=1, location=at, rotation=rot)
    ob = bpy.context.active_object
    ob.scale = size
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    return bevel(ob, bev, seg) if bev else ob


def ball(r, at, scale=(1, 1, 1), rot=(0, 0, 0), seg=24, rings=14):
    bpy.ops.mesh.primitive_uv_sphere_add(radius=r, location=at, rotation=rot, segments=seg, ring_count=rings)
    ob = bpy.context.active_object
    ob.scale = scale
    return ob


def tube(points, r, res=6):
    c = bpy.data.curves.new('c', 'CURVE')
    c.dimensions, c.bevel_depth, c.bevel_resolution, c.resolution_u, c.use_fill_caps = '3D', r, res // 3, 4, True
    s = c.splines.new('BEZIER')
    s.bezier_points.add(len(points) - 1)
    for bp, p in zip(s.bezier_points, points):
        bp.co = p
        bp.handle_left_type = bp.handle_right_type = 'AUTO'
    ob = bpy.data.objects.new('c', c)
    scene.collection.objects.link(ob)
    return apply_modifiers(ob)


def limb(a, b, ra, rb):
    a, b = Vector(a), Vector(b)
    bpy.ops.mesh.primitive_cone_add(radius1=ra, radius2=rb, depth=(b - a).length, vertices=16, location=(a + b) / 2)
    ob = bpy.context.active_object
    ob.rotation_mode = 'QUATERNION'
    ob.rotation_quaternion = (b - a).to_track_quat('Z', 'Y')
    return ob


def target(name, colour, size):
    img = bpy.data.images.new(name, size, size, float_buffer=True, is_data=True)
    img.pixels.foreach_set(np.tile(np.array(colour, dtype=np.float32), size * size))
    return img


def pixels(img):
    a = np.empty(img.size[0] * img.size[1] * 4, dtype=np.float32)
    img.pixels.foreach_get(a)
    return a.reshape(-1, 4)



def save(img, out, name, quality):
    # 8-bit copy without any view transform.
    flat = bpy.data.images.new(name, *img.size, is_data=True)
    flat.pixels.foreach_set(pixels(img).reshape(-1))
    flat.file_format = 'WEBP'
    flat.save(filepath=os.path.join(out, name + '.webp'), quality=quality)


def shade_parts(parts):
    """Small parts carry their shadowing per vertex instead of in a texture."""
    scene.world.light_settings.distance = 0.35
    for ob in parts:
        ob.data.color_attributes.new('ao', 'FLOAT_COLOR', 'POINT')
        ob.data.color_attributes.active_color_index = 0
    only(parts)
    scene.cycles.samples = 128
    bpy.ops.object.bake(type='AO', target='VERTEX_COLORS')


def export(obs, path):
    """Write the objects as they stand, in the game's axes."""
    only(obs)
    bpy.ops.export_scene.gltf(filepath=path, export_format='GLB', use_selection=True, export_yup=False,
                              export_apply=False, export_materials='EXPORT', export_image_format='NONE', export_vertex_color='ACTIVE',
                              export_all_vertex_colors=False, export_animations=False)
    tris = 0
    for ob in obs:
        ob.data.calc_loop_triangles()
        tris += len(ob.data.loop_triangles)
    return tris
