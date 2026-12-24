"""Turns the exported F-16 into the baked asset set. Run through scripts/bake-f16.mjs.

Everything is built in the game's own axes (nose -Z, +X starboard, +Y up, metres),
so nothing is converted on the way in or out.
"""
import json
import math
import os
import sys
import time

import bpy
import numpy as np
from mathutils import Matrix, Vector

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import f16_pilot  # noqa: E402

work, out = sys.argv[sys.argv.index('--') + 1:]
SIZE = 2048
src = json.load(open(os.path.join(work, 'f16.json')))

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


# ── Airframe from the game ───────────────────────────────────────────────────

airframe, painted = [], set()
for m in src['meshes']:
    mat4 = Matrix(np.array(m['matrix']).reshape(4, 4).T.tolist())
    if 'WingtipRail' in m['name']:
        # Launcher: bevelled body, seeker-end fairing, launch shoe and fittings.
        obs = [box((0.085, 0.10, 2.3), (0, 0, 0.0), bev=0.018, seg=3)]
        bpy.ops.mesh.primitive_cone_add(radius1=0.052, radius2=0.012, depth=0.26, vertices=20, location=(0, 0, -1.22), rotation=(math.pi, 0, 0))
        obs.append(bpy.context.active_object)
        bpy.ops.mesh.primitive_cone_add(radius1=0.048, radius2=0.03, depth=0.2, vertices=20, location=(0, 0, 1.25))
        obs.append(bpy.context.active_object)
        obs += [box((0.10, 0.028, 0.34), (0, 0, z), bev=0.006) for z in (-0.72, 0.05, 0.82)]
        obs += [box((0.028, 0.115, 1.5), (0, 0, 0.1), bev=0.005)]
        ob = smooth(join(m['name'], obs, 'accent'))
        while ob.data.uv_layers:
            ob.data.uv_layers.remove(ob.data.uv_layers[0])
        ob.matrix_world = mat4
        airframe.append(ob)
        continue
    me = bpy.data.meshes.new(m['name'])
    pos = np.array(m['position'], dtype=np.float64).reshape(-1, 3)
    idx = np.array(m['index']).reshape(-1, 3)
    tri = pos[idx]
    keep = np.linalg.norm(np.cross(tri[:, 1] - tri[:, 0], tri[:, 2] - tri[:, 0]), axis=1) > 1e-9
    idx = idx[keep]
    me.from_pydata(pos.tolist(), [], idx.tolist())
    me.update()
    loops = idx.reshape(-1)
    if m['uv']:
        layer = me.uv_layers.new(name='paint')
        layer.data.foreach_set('uv', np.array(m['uv'], dtype=np.float64).reshape(-1, 2)[loops].astype(np.float32).reshape(-1))
        painted.add(m['name'])
    me.polygons.foreach_set('use_smooth', [True] * len(me.polygons))
    nor = np.array(m['normal'], dtype=np.float64).reshape(-1, 3)
    nor /= np.maximum(np.linalg.norm(nor, axis=1, keepdims=True), 1e-9)
    # Keep the game's own shading normals; the baked map is relative to them.
    me.normals_split_custom_set(nor[loops].tolist())
    airframe.append(link(m['name'], me, 'skin' if m['uv'] else 'accent', mat4))

# ── Nozzle: 15 overlapping petals, inside and out ────────────────────────────

PETALS, STEPS = 15, 10


def nozzle():
    # (radius, z, groove depth); the exit plane is z = 0.
    prof = [(0.525, -0.80, 0), (0.535, -0.76, 0), (0.535, -0.70, 0), (0.515, -0.69, 0.004), (0.518, -0.50, 0.014),
            (0.512, -0.36, 0.016), (0.488, -0.16, 0.016), (0.462, 0.0, 0.014), (0.445, 0.0, 0.010), (0.432, -0.08, 0.012),
            (0.425, -0.25, 0.012), (0.44, -0.46, 0.010)]
    n = PETALS * STEPS
    verts, faces = [], []
    for r, z, g in prof:
        for i in range(n):
            f = (i % STEPS) / STEPS
            d = min(f, 1 - f) * 2  # 0 at the seam, 1 mid-petal
            rr = r - g * (1 - min(1, d / 0.28)) + g * 0.35 * min(1, d)
            a = 2 * math.pi * i / n
            zz = z - (0.012 * (1 - min(1, d / 0.3)) if z == 0.0 else 0)
            verts.append((rr * math.cos(a), rr * math.sin(a), zz))
    for j in range(len(prof) - 1):
        for i in range(n):
            k = (i + 1) % n
            faces.append((j * n + i, j * n + k, (j + 1) * n + k, (j + 1) * n + i))
    me = bpy.data.meshes.new('nozzle')
    me.from_pydata(verts, [], faces)
    obs = [link('nozzle', me, 'nozzle')]
    # Flame holder just ahead of the glowing disc.
    for r in (0.13, 0.27):
        bpy.ops.mesh.primitive_torus_add(major_radius=r, minor_radius=0.012, major_segments=32, minor_segments=6, location=(0, 0, -0.40))
        obs.append(bpy.context.active_object)
    for i in range(10):
        a = 2 * math.pi * i / 10
        obs.append(box((0.3, 0.012, 0.02), (0.245 * math.cos(a), 0.245 * math.sin(a), -0.40), (0, 0, a), bev=0))
    ob = smooth(join('EngineNozzle', obs, 'nozzle'), 35)
    ob.location = (0, 0, 6.6)
    return ob


# ── Cockpit: a real opening in the fuselage, with a tub, seat and pilot in it ─

fuselage = next(o for o in airframe if o.name == 'Fuselage')
# Half-width of the opening along the canopy, inside the glass.
OUTLINE = [(-5.02, 0.0), (-5.0, 0.15), (-4.93, 0.24), (-4.75, 0.315), (-4.5, 0.365), (-4.2, 0.395), (-3.8, 0.405), (-3.3, 0.40), (-2.95, 0.375), (-2.78, 0.33), (-2.70, 0.22), (-2.68, 0.0)]
FLOOR = -0.30


def loop(scale=1.0):
    right = [(w * scale, z) for z, w in OUTLINE]
    return right + [(-x, z) for x, z in right[-2:0:-1]]


def width_at(z):
    for (za, wa), (zb, wb) in zip(OUTLINE, OUTLINE[1:]):
        if za <= z <= zb:
            return wa + (wb - wa) * (z - za) / (zb - za)
    return 0


def sill_height(x, z):
    hit, at, _, _ = fuselage.ray_cast(Vector((x, 3, z)), Vector((0, -1, 0)))
    return at.y if hit else 0.5


rim = [(x, sill_height(x, z), z) for x, z in loop()]
nose_y = rim[0][1]


def cut_opening():
    ring = loop()
    n = len(ring)
    me = bpy.data.meshes.new('cutter')
    me.from_pydata([(x, y, z) for y in (0.2, 1.5) for x, z in ring], [],
                   [tuple(range(n)), tuple(range(2 * n - 1, n - 1, -1))] + [(i + n, (i + 1) % n + n, (i + 1) % n, i) for i in range(n)])
    cutter = link('cutter', me, 'skin')
    only([cutter])
    bpy.ops.object.mode_set(mode='EDIT')
    bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.mesh.normals_make_consistent(inside=False)
    bpy.ops.object.mode_set(mode='OBJECT')
    original = fuselage.copy()
    original.data = fuselage.data.copy()
    scene.collection.objects.link(original)
    only([fuselage])
    bpy.ops.object.mode_set(mode='EDIT')
    bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.mesh.remove_doubles(threshold=0.0001)
    bpy.ops.object.mode_set(mode='OBJECT')
    m = fuselage.modifiers.new('cut', 'BOOLEAN')
    m.operation, m.solver, m.object = 'DIFFERENCE', 'EXACT', cutter
    m.use_hole_tolerant = True
    apply_modifiers(fuselage)
    # Drop the cutter's own walls and floor; the tub replaces them.
    me = fuselage.data
    bpy.ops.object.mode_set(mode='EDIT')
    bpy.ops.mesh.select_all(action='DESELECT')
    bpy.ops.object.mode_set(mode='OBJECT')
    drop = 0
    for p in me.polygons:
        inside = p.center.y > 0.15 and -5.03 < p.center.z < -2.67 and all(abs(me.vertices[v].co.x) <= width_at(me.vertices[v].co.z) + 0.002 for v in p.vertices)
        p.select = inside and p.center.y < sill_height_original(original, p.center) - 0.004
        drop += p.select
    bpy.ops.object.mode_set(mode='EDIT')
    bpy.ops.mesh.delete(type='FACE')
    bpy.ops.object.mode_set(mode='OBJECT')
    # Take the shading normals back from the uncut body.
    t = fuselage.modifiers.new('n', 'DATA_TRANSFER')
    t.object, t.use_loop_data, t.data_types_loops, t.loop_mapping = original, True, {'CUSTOM_NORMAL'}, 'POLYINTERP_NEAREST'
    apply_modifiers(fuselage)
    fuselage.data.materials.clear()
    fuselage.data.materials.append(material('skin'))
    bpy.data.objects.remove(original)
    bpy.data.objects.remove(cutter)
    print('OPENING removed', drop, 'faces; fuselage now', len(fuselage.data.polygons))


def sill_height_original(ob, c):
    hit, at, _, _ = ob.ray_cast(Vector((c.x, 3, c.z)), Vector((0, -1, 0)))
    return at.y if hit else 9


def hood():
    # Coaming: sweeps from the panel's brow down to the nose, edge to edge.
    rows, cols = 9, 13
    verts = []
    for i in range(rows):
        t = i / (rows - 1)
        z = -4.13 - t * (4.985 - 4.13)
        w = width_at(z) * 0.985
        for j in range(cols):
            a = math.pi * j / (cols - 1)
            x = w * math.cos(a)
            edge = float(np.interp(z, *zip(*sorted((p[2], p[1]) for p in rim if p[0] >= 0)))) + 0.002
            top = max(edge, 0.695 + (nose_y + 0.004 - 0.695) * (t * t * (3 - 2 * t)))
            verts.append((x, edge + (top - edge) * math.sin(a) ** 0.45, z))
    faces = [(i * cols + j, i * cols + j + 1, (i + 1) * cols + j + 1, (i + 1) * cols + j) for i in range(rows - 1) for j in range(cols - 1)]
    # Lip under the brow, so its edge has thickness from the pilot's side.
    n = len(verts)
    verts += [(x * 0.97, y - 0.03, z - 0.02) for x, y, z in verts[:cols]]
    faces += [(j, n + j, n + j + 1, j + 1) for j in range(cols - 1)]
    me = bpy.data.meshes.new('hood')
    me.from_pydata(verts, [], faces)
    ob = link('hood', me, 'tub')
    only([ob])
    bpy.ops.object.mode_set(mode='EDIT')
    bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.mesh.normals_make_consistent(inside=False)
    bpy.ops.object.mode_set(mode='OBJECT')
    up = sum(p.normal.y * p.area for p in me.polygons[:(rows - 1) * (cols - 1)])
    if up < 0:
        me.flip_normals()
    return ob


def tub():
    n = len(rim)
    inner = loop(0.985)
    # Sill lip, wall, floor.
    verts = [(x, y + 0.004, z) for x, y, z in rim] + [(x, rim[i][1] - 0.02, z) for i, (x, z) in enumerate(inner)] + [(x * 0.9, FLOOR, z) for x, z in inner]
    faces = [(j * n + i, j * n + (i + 1) % n, (j + 1) * n + (i + 1) % n, (j + 1) * n + i) for j in range(2) for i in range(n)]
    faces.append(tuple(range(2 * n, 3 * n)))
    me = bpy.data.meshes.new('tub')
    me.from_pydata(verts, [], faces)
    obs = [link('tub', me, 'tub')]
    obs.append(tube([(x, y + 0.004, z) for x, y, z in rim[::2]] + [(rim[0][0], rim[0][1] + 0.004, rim[0][2])], 0.011))
    for s in (-1, 1):
        obs.append(box((0.115, 0.42, 1.25), (s * 0.325, 0.155, -3.72), bev=0.012))  # side console
        for k, (w, d) in enumerate([(0.085, 0.12), (0.085, 0.10), (0.085, 0.15), (0.085, 0.10)]):
            obs.append(box((w, 0.012, d), (s * 0.322, 0.370, -3.25 - k * 0.135 - (0.33 if k > 1 else 0)), bev=0))
        for k in range(6):
            obs.append(box((0.014, 0.022, 0.014), (s * (0.30 + 0.022 * (k % 3)), 0.384, -3.23 - 0.05 * (k // 3)), bev=0))
    # Side stick (starboard) and throttle (port), where the hands are.
    obs += [limb((0.288, 0.37, -3.552), (0.288, 0.475, -3.558), 0.013, 0.016), limb((-0.288, 0.37, -3.552), (-0.288, 0.465, -3.560), 0.012, 0.017)]
    obs.append(box((0.03, 0.02, 0.26), (-0.288, 0.372, -3.60), bev=0.004))
    # Instrument panel, pedestal, glare shield and head-up display.
    obs.append(box((0.70, 0.40, 0.05), (0, 0.45, -4.20), (-0.18, 0, 0), bev=0.012))
    obs.append(box((0.17, 0.50, 0.30), (0, 0.10, -4.08), (-0.10, 0, 0), bev=0.014))
    obs.append(hood())
    obs.append(box((0.20, 0.075, 0.30), (0, 0.710, -4.40), (-0.08, 0, 0), bev=0.018, seg=3))
    for s in (-1, 1):
        obs.append(box((0.145, 0.145, 0.018), (s * 0.165, 0.475, -4.168), (-0.18, 0, 0), bev=0.006))
        obs.append(box((0.010, 0.19, 0.045), (s * 0.092, 0.835, -4.36), (-0.30, 0, 0), bev=0.003, seg=1))
    obs.append(box((0.194, 0.008, 0.04), (0, 0.925, -4.332), (-0.30, 0, 0), bev=0.002, seg=1))
    return smooth(join('PilotDeck', obs, 'tub'))


def screens():
    obs = [box((0.118, 0.118, 0.006), (s * 0.165, 0.475, -4.157), (-0.18, 0, 0), bev=0) for s in (-1, 1)]
    obs.append(box((0.09, 0.03, 0.006), (0, 0.555, -4.150), (-0.18, 0, 0), bev=0))
    return join('CockpitScreens', obs, 'visor')


def seat():
    t = f16_pilot.LEAN
    up, aft = Vector((0, math.cos(t), math.sin(t))), Vector((0, -math.sin(t), math.cos(t)))
    hip = Vector((0, 0.17, -3.27))
    at = lambda x, u, a: tuple(hip + Vector((x, 0, 0)) + up * u + aft * a)
    rot = (t, 0, 0)
    obs = [
        box((0.38, 0.66, 0.05), at(0, 0.36, 0.035), rot, bev=0.014, seg=3),                       # back
        box((0.32, 0.46, 0.05), at(0, 0.33, -0.005), rot, bev=0.022, seg=3),                      # cushion
        box((0.31, 0.21, 0.15), at(0, 0.80, 0.075), rot, bev=0.022, seg=3),                       # headbox
        box((0.21, 0.13, 0.05), at(0, 0.79, -0.015), rot, bev=0.020, seg=3),                      # head pad
        box((0.40, 0.17, 0.46), (0, 0.06, -3.52), (0.12, 0, 0), bev=0.02, seg=3),                 # seat pan
        box((0.34, 0.05, 0.42), (0, 0.155, -3.53), (0.12, 0, 0), bev=0.022, seg=3),
    ]
    for s in (-1, 1):
        obs.append(box((0.03, 0.98, 0.06), at(s * 0.190, 0.46, 0.085), rot, bev=0.006))            # rails
        obs.append(box((0.022, 0.20, 0.40), (s * 0.205, 0.17, -3.50), (0.12, 0, 0), bev=0.010))    # bucket sides
        obs.append(limb(at(s * 0.135, 0.87, 0.02), at(s * 0.135, 0.955, 0.03), 0.013, 0.010))     # canopy breakers
        obs.append(limb(at(s * 0.172, 0.66, -0.02), at(s * 0.172, 0.93, -0.02), 0.016, 0.016))    # pitot tubes
    return smooth(join('PilotSeat', obs, 'seat'))


def handle():
    # Ejection handle, the one bright thing in the cockpit.
    obs = [tube([(-0.045, 0.23, -3.60), (-0.040, 0.315, -3.625), (0.040, 0.315, -3.625), (0.045, 0.23, -3.60)], 0.011)]
    return smooth(join('PilotHandle', obs, 'strap'), 60)


cut_opening()
hi = [f16_pilot.body(), f16_pilot.head()]
figure = join('PilotFigure', [f16_pilot.decimated(hi[0], 'lowBody', 4500), f16_pilot.decimated(hi[1], 'lowHead', 3500)], 'pilot')
figure.data.validate(clean_customdata=False)
glass = f16_pilot.visor()
visor = f16_pilot.decimated(glass, 'visorLow', 420)
bpy.data.objects.remove(glass)
visor.name = 'PilotVisor'
visor.data.materials.append(material('visor'))
stage('pilot')
parts = [nozzle(), tub(), screens(), seat(), visor, handle()]

# ── Unwrap the airframe together and bake ────────────────────────────────────

for ob in airframe:
    ob.data.uv_layers.active = ob.data.uv_layers.new(name='bake')
only(airframe)
bpy.ops.object.mode_set(mode='EDIT')
bpy.ops.mesh.select_all(action='SELECT')
bpy.ops.uv.smart_project(angle_limit=math.radians(62), island_margin=0.0, area_weight=0.3, scale_to_bounds=False)
bpy.ops.uv.select_all(action='SELECT')
bpy.ops.uv.average_islands_scale()
bpy.ops.uv.pack_islands(rotate=True, margin_method='FRACTION', margin=0.003, shape_method='AABB')
bpy.ops.object.mode_set(mode='OBJECT')

stage('unwrap')
w, h = src['height']
raw = np.fromfile(os.path.join(work, 'height.raw'), dtype=np.uint8).astype(np.float32) / 255
height = bpy.data.images.new('height', w, h, float_buffer=True, is_data=True)
rgba = np.ones((w * h, 4), dtype=np.float32)
rgba[:, :3] = raw[:, None]
height.pixels.foreach_set(rgba.reshape(-1))
del rgba, raw


def target(name, colour, size=SIZE):
    img = bpy.data.images.new(name, size, size, float_buffer=True, is_data=True)
    img.pixels.foreach_set(np.tile(np.array(colour, dtype=np.float32), size * size))
    return img


normal = target('normal', (0.5, 0.5, 1, 1))
ao = target('ao', (1, 1, 1, 1))
nodes = {}
for name in ('skin', 'accent'):
    mat = material(name)
    mat.use_nodes = True
    t = mat.node_tree
    nodes[name] = t.nodes.new('ShaderNodeTexImage')
    bsdf = next(n for n in t.nodes if n.type == 'BSDF_PRINCIPLED')
    if name == 'skin':
        uv, tex, bump = t.nodes.new('ShaderNodeUVMap'), t.nodes.new('ShaderNodeTexImage'), t.nodes.new('ShaderNodeBump')
        uv.uv_map, tex.image, tex.interpolation = 'paint', height, 'Cubic'
        bump.inputs['Distance'].default_value = 0.011
        t.links.new(uv.outputs['UV'], tex.inputs['Vector'])
        t.links.new(tex.outputs['Color'], bump.inputs['Height'])
        t.links.new(bump.outputs['Normal'], bsdf.inputs['Normal'])


# Blender rebuilds the whole scene for every baked object, so bake one joined copy.
copies = []
for ob in airframe:
    c = ob.copy()
    c.data = ob.data.copy()
    scene.collection.objects.link(c)
    ob.hide_render = True
    copies.append(c)
only(copies)
bpy.context.view_layer.objects.active = next(c for c in copies if 'paint' in c.data.uv_layers)
bpy.ops.object.join()
whole = bpy.context.view_layer.objects.active
whole.data.uv_layers.active = whole.data.uv_layers['bake']
for o in hi:
    o.hide_render = True


def bake(kind, img, samples, **kw):
    for n in nodes.values():
        n.image = img
        n.id_data.nodes.active = n
    scene.cycles.samples = samples
    only([whole])
    bpy.ops.object.bake(type=kind, margin=6, use_clear=False, target='IMAGE_TEXTURES', **kw)


bake('NORMAL', normal, 16, normal_space='TANGENT')
scene.world.light_settings.distance = 1.1
stage('airframe normals')
bake('AO', ao, 128)

stage('airframe maps')
# Small parts carry their shadowing per vertex instead of in a texture.
scene.world.light_settings.distance = 0.35
for ob in parts:
    ob.data.color_attributes.new('ao', 'FLOAT_COLOR', 'POINT')
    ob.data.color_attributes.active_color_index = 0
only(parts)
scene.cycles.samples = 128
bpy.ops.object.bake(type='AO', target='VERTEX_COLORS')


def pixels(img):
    a = np.empty(img.size[0] * img.size[1] * 4, dtype=np.float32)
    img.pixels.foreach_get(a)
    return a.reshape(-1, 4)


a = pixels(ao)[:, 0].clip(0, 1)
n = pixels(normal)
groove = np.clip(1 - (n[:, 2] * 2 - 1), 0, 1)
orm = np.ones((SIZE * SIZE, 4), dtype=np.float32)
orm[:, 0] = a ** 1.25
# Grime collects in corners and joints, so they are rougher.
orm[:, 1] = np.clip(0.52 + 0.28 * (1 - a) + 0.5 * groove, 0, 1)
orm[:, 2] = 0
packed = target('orm', (1, 1, 1, 1))
packed.pixels.foreach_set(orm.reshape(-1))


def save(img, name, quality):
    # 8-bit copy without any view transform.
    flat = bpy.data.images.new(name, *img.size, is_data=True)
    flat.pixels.foreach_set(pixels(img).reshape(-1))
    flat.file_format = 'WEBP'
    flat.save(filepath=os.path.join(out, name + '.webp'), quality=quality)


# ── Pilot: detailed sculpt onto the light mesh ───────────────────────────────

stage('small parts')
for o in hi:
    o.hide_render = False
only([figure])
bpy.ops.object.shade_smooth()
bpy.ops.object.mode_set(mode='EDIT')
bpy.ops.mesh.select_all(action='SELECT')
bpy.ops.uv.smart_project(angle_limit=math.radians(66), island_margin=0.0)
bpy.ops.uv.select_all(action='SELECT')
bpy.ops.uv.pack_islands(rotate=True, margin_method='FRACTION', margin=0.004, shape_method='AABB')
bpy.ops.object.mode_set(mode='OBJECT')

PILOT = 1024
low_mat, hi_mat = material('pilot'), material('sculpt')
low_mat.use_nodes = hi_mat.use_nodes = True
slot = low_mat.node_tree.nodes.new('ShaderNodeTexImage')
low_mat.node_tree.nodes.active = slot
ht = hi_mat.node_tree
colour, emit = ht.nodes.new('ShaderNodeVertexColor'), ht.nodes.new('ShaderNodeEmission')
colour.layer_name = 'paint'
ht.links.new(colour.outputs['Color'], emit.inputs['Color'])
surface = next(n for n in ht.nodes if n.type == 'OUTPUT_MATERIAL').inputs['Surface']
diffuse = surface.links[0].from_socket
for o in hi:
    o.data.materials.clear()
    o.data.materials.append(hi_mat)


def sculpt_bake(kind, img, samples):
    slot.image = img
    scene.cycles.samples = samples
    only(hi + [figure])
    bpy.context.view_layer.objects.active = figure
    bpy.ops.object.bake(type=kind, use_selected_to_active=True, cage_extrusion=0.012, max_ray_distance=0.03, margin=5, use_clear=False, target='IMAGE_TEXTURES')


p_normal, p_ao, p_colour = target('p_normal', (0.5, 0.5, 1, 1), PILOT), target('p_ao', (1, 1, 1, 1), PILOT), target('p_colour', (0.1, 0.1, 0.1, 1), PILOT)
sculpt_bake('NORMAL', p_normal, 16)
scene.world.light_settings.distance = 0.25
sculpt_bake('AO', p_ao, 128)
ht.links.new(emit.outputs['Emission'], surface)
sculpt_bake('EMIT', p_colour, 4)
c = pixels(p_colour)
c[:, :3] *= 0.25 + 0.75 * pixels(p_ao)[:, :1]
c[:, :3] = np.where(c[:, :3] <= 0.0031308, c[:, :3] * 12.92, 1.055 * np.maximum(c[:, :3], 1e-9) ** (1 / 2.4) - 0.055)
c[:, 3] = 1
p_colour.pixels.foreach_set(c.reshape(-1))
save(p_colour, 'pilot_color', 90)
save(p_normal, 'pilot_normal', 90)
for o in hi:
    bpy.data.objects.remove(o)
parts.append(figure)
stage('pilot maps')

save(normal, 'normal', 94)
save(packed, 'orm', 88)

# ── Export in local mesh space, bake UVs only ────────────────────────────────

tris = 0
for ob in airframe + parts:
    if ob.name in painted:
        ob.data.uv_layers.remove(ob.data.uv_layers['paint'])
    if ob in airframe or ob.name == 'EngineNozzle':
        ob.matrix_world = Matrix()
    ob.data.calc_loop_triangles()
    tris += len(ob.data.loop_triangles)
bpy.data.objects.remove(whole)
only(airframe + parts)
bpy.ops.export_scene.gltf(filepath=os.path.join(out, 'f16c.glb'), export_format='GLB', use_selection=True, export_yup=False,
                          export_apply=False, export_materials='EXPORT', export_image_format='NONE', export_vertex_color='ACTIVE',
                          export_all_vertex_colors=False, export_animations=False)
json.dump({'sourceHash': src['hash'], 'triangles': tris}, open(os.path.join(out, 'manifest.json'), 'w'), indent=2)
print('TRIANGLES', tris, {o.name: len(o.data.loop_triangles) for o in parts})
