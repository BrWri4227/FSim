"""Turns one exported jet into its baked asset set. Run through scripts/bake-jets.mjs.

Everything is built in the game's own axes (nose -Z, +X starboard, +Y up, metres),
so nothing is converted on the way in or out.
"""
import json
import math
import os
import sys

import bpy
import numpy as np
from mathutils import Matrix, Vector

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import *  # noqa: E402,F403

work, blend, out = sys.argv[sys.argv.index('--') + 1:]
SIZE = 2048
src = json.load(open(os.path.join(work, 'jet.json')))
UP, AFT = src['seat']
WIDE = src['wide']
to_seat = Matrix.Translation((0, -UP, -AFT))

with bpy.data.libraries.load(blend) as (have, want):
    want.objects = have.objects
occupant = [o for o in want.objects if o]
for o in occupant:
    scene.collection.objects.link(o)

# ── Airframe from the game ───────────────────────────────────────────────────

airframe, painted = [], set()
for m in src['meshes']:
    # Everything is worked on round the F-16's seat, where the pilot is.
    mat4 = to_seat @ Matrix(np.array(m['matrix']).reshape(4, 4).T.tolist())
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
        stretch = np.ptp(np.array(m['position']).reshape(-1, 3)[:, 2]) / 2.7
        ob.data.transform(Matrix.Diagonal((1, 1, stretch, 1)))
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

# ── Nozzles ──────────────────────────────────────────────────────────────────


def ring_mesh(rows, closed=True):
    n = len(rows[0])
    faces = [(j * n + i, j * n + (i + 1) % n, (j + 1) * n + (i + 1) % n, (j + 1) * n + i) for j in range(len(rows) - 1) for i in range(n if closed else n - 1)]
    me = bpy.data.meshes.new('ring')
    me.from_pydata([v for r in rows for v in r], [], faces)
    return link('ring', me, 'nozzle')


def round_nozzle(spec):
    """Overlapping petals inside and out; `smooth` is a plain fan duct with its core."""
    style, petals = src['nozzle']['style'], src['nozzle']['petals']
    r_in, r_out, length = spec['rIn'], spec['rOut'], spec['len']
    twin = len(src['nozzles']) > 1
    steps = 10 if not twin else 6
    # (radius, depth, groove) of a unit nozzle; the exit plane is z = 0.
    prof = [(1.0, -1.0, 0), (1.02, -0.95, 0), (1.02, -0.875, 0), (0.981, -0.8625, 0.004), (1.0, -0.625, 0.014),
            (1.02, -0.45, 0.016), (1.02, -0.2, 0.016), (1.0, 0.0, 0.014), (0.963, 0.0, 0.010), (0.935, -0.1, 0.012),
            (0.92, -0.31, 0.012), (0.952, -0.575, 0.010)]
    if style == 'smooth':
        petals, steps = 1, 40
        prof = [(r, z, 0) for r, z, _ in prof]
    n = petals * steps
    rows = []
    for r, z, g in prof:
        rr0 = r * (r_out + (r_in - r_out) * -z)
        row = []
        for i in range(n):
            f = (i % steps) / steps
            d = min(f, 1 - f) * 2  # 0 at the seam, 1 mid-petal
            rr = rr0 - g * (1 - min(1, d / 0.34)) + g * 0.35 * min(1, d)
            a = 2 * math.pi * i / n
            back = 0
            if z == 0.0 and style == 'petals':
                back = 0.012 * (1 - min(1, d / 0.34))
            elif z >= -0.1 and style == 'serrated':
                back = 0.10 * (1 - d) * (1 + z * 10)  # saw-tooth trailing edge
            row.append((rr * math.cos(a), rr * math.sin(a), z * length - back))
        rows.append(row)
    obs = [ring_mesh(rows)]
    depth = -0.5 * length
    if style == 'smooth':
        # Turbofan: core exhaust and its plug inside the duct.
        core = [(0.62, -0.95), (0.60, -0.4), (0.54, -0.08), (0.51, -0.08), (0.5, -0.5)]
        plug = [(0.30, -0.6), (0.27, -0.15), (0.16, 0.12), (0.01, 0.3)]
        for shape in (core, plug):
            obs.append(ring_mesh([[(r * r_out * math.cos(2 * math.pi * i / 28), r * r_out * math.sin(2 * math.pi * i / 28), z * length) for i in range(28)] for r, z in shape]))
    else:
        # Flame holder just ahead of the glowing disc.
        k = r_out / 0.46
        for r in (0.13, 0.27):
            bpy.ops.mesh.primitive_torus_add(major_radius=r * k, minor_radius=0.012, major_segments=20 if twin else 32, minor_segments=4 if twin else 6, location=(0, 0, depth))
            obs.append(bpy.context.active_object)
        spokes = 6 if twin else 10
        for i in range(spokes):
            a = 2 * math.pi * i / spokes
            obs.append(box((0.3 * k, 0.012, 0.02), (0.245 * k * math.cos(a), 0.245 * k * math.sin(a), depth), (0, 0, a), bev=0))
    return obs


def flat_nozzle(spec):
    """Inside of a two-dimensional vectoring nozzle: duct liner and side walls.

    The painted outer flaps are flapSkin() in F22ARaptorExterior.ts; both share the
    hinge line, the arrowhead edge and the wedge.
    """
    w, h_in, h_out, length = spec['w'], spec['hIn'], spec['hOut'], spec['len']
    hinge, chevron = -0.6 * length, 0.22 * length
    outer = lambda z: h_in + (h_out - h_in) * max(0, (z - hinge) / -hinge)
    edge = 0.90 * w
    # Columns with narrow grooves between the liner's tiles.
    cols = [(-edge, 0)]
    for c in (-0.55, -0.18, 0.18, 0.55):
        cols += [(c * w - 0.007, 0), (c * w, 0.009), (c * w + 0.007, 0)]
    cols = sorted(cols + [(0, 0), (edge, 0)])
    # Converging to the throat, then opening to the edge: (share of the way aft, half-height, groove).
    rows = [(-0.68, 0.175, 0), (-0.5, 0.15, 0), (-0.4, 0.153, 0), (-0.385, 0.1535, 0.009), (-0.37, 0.154, 0), (-0.2, 0.163, 0), (-0.185, 0.164, 0.009), (-0.17, 0.165, 0), (0.0, 0.178, 0)]
    obs = []
    for s in (-1, 1):
        grid = []
        for t, y, dip in rows:
            row = []
            for x, d in cols:
                end = -chevron * abs(x) / w - 0.004
                z = t * length if t < -0.45 else -0.5 * length + (end + 0.5 * length) * (t + 0.5) / 0.5
                row.append((x, s * (y + max(d, dip)), z))
            grid.append(row)
        ob = ring_mesh(grid, closed=False)
        # Shadowing is baked along the normals, so they must face the duct.
        if ob.data.polygons[0].normal.y * s > 0:
            ob.data.flip_normals()
        obs.append(ob)
        # Side wall with a pointed edge, just under the flaps.
        side = [(-0.85 * length, h_in - 0.085), (hinge, h_in - 0.085), (-chevron - 0.012, outer(-chevron) - 0.08), (-0.09 * length, 0)]
        side += [(z, -y) for z, y in side[2::-1]]
        n = len(side)
        me = bpy.data.meshes.new('wall')
        me.from_pydata([(s * x, y, z) for x in (0.865 * w, 0.985 * w) for z, y in side], [],
                       [tuple(range(n)), tuple(range(2 * n - 1, n - 1, -1))] + [(i + n, (i + 1) % n + n, (i + 1) % n, i) for i in range(n)])
        wall = link('wall', me, 'nozzle')
        only([wall])
        bpy.ops.object.mode_set(mode='EDIT')
        bpy.ops.mesh.select_all(action='SELECT')
        bpy.ops.mesh.normals_make_consistent(inside=False)
        bpy.ops.object.mode_set(mode='OBJECT')
        obs.append(bevel(wall, 0.006, 2))
    return obs


def nozzle(spec):
    obs = flat_nozzle(spec) if spec['flat'] else round_nozzle(spec)
    ob = smooth(join(spec['name'], obs, 'nozzle'), 35)
    ob.matrix_world = to_seat @ Matrix.Translation(spec['at'])
    return ob


# ── Cockpit: a real opening in the fuselage, with a tub for the pilot to sit in ─

fuselage = next(o for o in airframe if o.name in ('Fuselage', 'ForwardFuselage'))
# Ray casts and cuts read the mesh's own coordinates, so move those to the seat too.
fuselage.data.transform(fuselage.matrix_world)
home = fuselage.matrix_world.inverted()
fuselage.matrix_world = Matrix()
# Half-width of the opening along the canopy, inside the glass.
OUTLINE = [(-5.02, 0.0), (-5.0, 0.15), (-4.93, 0.24), (-4.75, 0.315), (-4.5, 0.365), (-4.2, 0.395), (-3.8, 0.405), (-3.3, 0.40), (-2.95, 0.375), (-2.78, 0.33), (-2.70, 0.22), (-2.68, 0.0)]
OUTLINE = [(z, w * WIDE) for z, w in OUTLINE]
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
    obs.append(tube([(x, y + 0.004, z) for x, y, z in rim[::2]] + [(rim[0][0], rim[0][1] + 0.004, rim[0][2])], 0.016))
    spare = 0.40 * (WIDE - 1)
    for s in (-1, 1):
        obs.append(box((0.115 + spare, 0.42, 1.25), (s * (0.325 + spare / 2), 0.155, -3.72), bev=0.012))  # side console
        for k, (w, d) in enumerate([(0.085, 0.12), (0.085, 0.10), (0.085, 0.15), (0.085, 0.10)]):
            obs.append(box((w, 0.012, d), (s * 0.322, 0.370, -3.25 - k * 0.135 - (0.33 if k > 1 else 0)), bev=0))
        for k in range(6):
            obs.append(box((0.014, 0.022, 0.014), (s * (0.30 + 0.022 * (k % 3)), 0.384, -3.23 - 0.05 * (k // 3)), bev=0))
    # Side stick (starboard) and throttle (port), where the hands are.
    obs += [limb((0.288, 0.37, -3.552), (0.288, 0.475, -3.558), 0.013, 0.016), limb((-0.288, 0.37, -3.552), (-0.288, 0.465, -3.560), 0.012, 0.017)]
    obs.append(box((0.03, 0.02, 0.26), (-0.288, 0.372, -3.60), bev=0.004))
    # Instrument panel, pedestal, glare shield.
    obs.append(box((0.70 * WIDE, 0.40, 0.05), (0, 0.45, -4.20), (-0.18, 0, 0), bev=0.012))
    obs.append(box((0.17, 0.50, 0.30), (0, 0.10, -4.08), (-0.10, 0, 0), bev=0.014))
    obs.append(hood())
    for s in (-1, 1):
        obs.append(box((0.145, 0.145, 0.018), (s * 0.165, 0.475, -4.168), (-0.18, 0, 0), bev=0.006))
    return smooth(join('PilotDeck', obs, 'tub'))


cut_opening()
stage('opening')
deck = tub()
parts = [nozzle(s) for s in src['nozzles']] + [deck]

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


normal = target('normal', (0.5, 0.5, 1, 1), SIZE)
ao = target('ao', (1, 1, 1, 1), SIZE)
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
shade_parts(parts)

a = pixels(ao)[:, 0].clip(0, 1)
n = pixels(normal)
groove = np.clip(1 - (n[:, 2] * 2 - 1), 0, 1)
orm = np.ones((SIZE * SIZE, 4), dtype=np.float32)
orm[:, 0] = a ** 1.25
# Grime collects in corners and joints, so they are rougher.
orm[:, 1] = np.clip(0.52 + 0.28 * (1 - a) + 0.5 * groove, 0, 1)
orm[:, 2] = 0
packed = target('orm', (1, 1, 1, 1), SIZE)
packed.pixels.foreach_set(orm.reshape(-1))
save(normal, out, 'normal', 94)
save(packed, out, 'orm', 88)

w, h = src['paint']
rgba = np.fromfile(os.path.join(work, 'paint.raw'), dtype=np.uint8).reshape(h, w, 4)[::-1].astype(np.float32) / 255
colour = bpy.data.images.new('paint_src', w, h, is_data=True)
colour.pixels.foreach_set(rgba.reshape(-1))
save(colour, out, 'paint', 90)

# ── Export in local mesh space, bake UVs only ────────────────────────────────

fuselage.data.transform(home)
for ob in airframe + parts:
    if ob.name in painted:
        ob.data.uv_layers.remove(ob.data.uv_layers['paint'])
    ob.matrix_world = Matrix()
bpy.data.objects.remove(whole)
tris = export(airframe + parts, os.path.join(out, src['id'] + '.glb'))
json.dump({'sourceHash': src['hash'], 'paintHash': src['paintHash'], 'triangles': tris}, open(os.path.join(out, 'manifest.json'), 'w'), indent=2)
stage('done')
print('TRIANGLES', src['id'], tris, {o.name: len(o.data.loop_triangles) for o in parts})
