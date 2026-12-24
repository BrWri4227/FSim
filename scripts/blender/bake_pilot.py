"""Sculpts and bakes the pilot, seat and cockpit fittings every jet shares.

Run through scripts/bake-jets.mjs. Everything stands where it does in the F-16
(nose -Z, +X starboard, +Y up, metres); each jet moves the set to its own seat.
Also saves the parts as a .blend, so each jet can use them to shade its cockpit.
"""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import *  # noqa: E402,F403
import pilot  # noqa: E402

blend, out = sys.argv[sys.argv.index('--') + 1:]


def hud():
    """Glare-shield box, combiner frame and glass posts."""
    obs = [box((0.20, 0.075, 0.30), (0, 0.710, -4.40), (-0.08, 0, 0), bev=0.018, seg=3)]
    for s in (-1, 1):
        obs.append(box((0.010, 0.19, 0.045), (s * 0.092, 0.835, -4.36), (-0.30, 0, 0), bev=0.003, seg=1))
    obs.append(box((0.194, 0.008, 0.04), (0, 0.925, -4.332), (-0.30, 0, 0), bev=0.002, seg=1))
    return smooth(join('CockpitHud', obs, 'tub'))


def screens():
    obs = [box((0.118, 0.118, 0.006), (s * 0.165, 0.475, -4.157), (-0.18, 0, 0), bev=0) for s in (-1, 1)]
    obs.append(box((0.09, 0.03, 0.006), (0, 0.555, -4.150), (-0.18, 0, 0), bev=0))
    return join('CockpitScreens', obs, 'visor')


def seat():
    t = pilot.LEAN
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


hi = [pilot.body(), pilot.head()]
figure = join('PilotFigure', [pilot.decimated(hi[0], 'lowBody', 4500), pilot.decimated(hi[1], 'lowHead', 3500)], 'pilot')
figure.data.validate(clean_customdata=False)
glass = pilot.visor()
visor = pilot.decimated(glass, 'visorLow', 420)
bpy.data.objects.remove(glass)
visor.name = 'PilotVisor'
visor.data.materials.append(material('visor'))
stage('sculpt')
parts = [hud(), screens(), seat(), visor, handle()]
for o in hi:
    o.hide_render = True
shade_parts(parts)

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
save(p_colour, out, 'color', 90)
save(p_normal, out, 'normal', 90)
for o in hi:
    bpy.data.objects.remove(o)
stage('pilot maps')
print('TRIANGLES', export(parts + [figure], os.path.join(out, 'pilot.glb')))
bpy.data.libraries.write(blend, set(parts + [figure]))
