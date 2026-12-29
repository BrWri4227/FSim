"""Bakes the munition atlas: rounded edges, panel relief and soft shadowing. Run through scripts/bake-jets.mjs.

The shapes and their atlas layout come from the game and stay as they are; only
textures are written.
"""
import json
import os
import sys

import bpy
import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import *  # noqa: E402,F403

work, out = sys.argv[sys.argv.index('--') + 1:]
src = json.load(open(os.path.join(work, 'munitions.json')))
SIZE = src['size']


def raw(name, channels):
    # The game's first row is at the top of the picture, Blender's at the bottom.
    a = np.fromfile(os.path.join(work, name), dtype=np.uint8).reshape(SIZE, SIZE, channels)
    return a[::-1].astype(np.float32) / 255


def image(name, grey):
    img = bpy.data.images.new(name, SIZE, SIZE, float_buffer=True, is_data=True)
    rgba = np.ones((SIZE, SIZE, 4), dtype=np.float32)
    rgba[:, :, :3] = grey
    img.pixels.foreach_set(rgba.reshape(-1))
    return img


# ── Shapes, far enough apart that none shades another ────────────────────────

obs = []
for i, m in enumerate(src['meshes']):
    pos = np.array(m['position'], dtype=np.float64).reshape(-1, 3)
    idx = np.array(m['index']).reshape(-1, 3)
    tri = pos[idx]
    idx = idx[np.linalg.norm(np.cross(tri[:, 1] - tri[:, 0], tri[:, 2] - tri[:, 0]), axis=1) > 1e-10]
    me = bpy.data.meshes.new(m['name'])
    me.from_pydata((pos + [i * 12.0, 0, 0]).tolist(), [], idx.tolist())
    me.update()
    loops = idx.reshape(-1)
    uv = np.array(m['uv'], dtype=np.float32).reshape(-1, 2)[loops]
    uv[:, 1] = 1 - uv[:, 1]
    me.uv_layers.new(name='atlas').data.foreach_set('uv', uv.reshape(-1))
    me.polygons.foreach_set('use_smooth', [True] * len(me.polygons))
    nor = np.array(m['normal'], dtype=np.float64).reshape(-1, 3)
    nor /= np.maximum(np.linalg.norm(nor, axis=1, keepdims=True), 1e-9)
    me.normals_split_custom_set(nor[loops].tolist())
    obs.append(link(m['name'], me, 'munition'))
only(obs)
bpy.ops.object.join()
whole = bpy.context.view_layer.objects.active
stage('shapes')

# ── Bake ─────────────────────────────────────────────────────────────────────

normal = target('normal', (0.5, 0.5, 1, 1), SIZE)
ao = target('ao', (1, 1, 1, 1), SIZE)
mat = material('munition')
mat.use_nodes = True
t = mat.node_tree
into = t.nodes.new('ShaderNodeTexImage')
bsdf = next(n for n in t.nodes if n.type == 'BSDF_PRINCIPLED')
tex, bump, edge = t.nodes.new('ShaderNodeTexImage'), t.nodes.new('ShaderNodeBump'), t.nodes.new('ShaderNodeBevel')
tex.image, tex.interpolation = image('height', raw('height.raw', 1)), 'Cubic'
bump.inputs['Distance'].default_value = 0.0035
# Rounds every hard corner and fillets the fin roots, as real edges are.
edge.samples, edge.inputs['Radius'].default_value = 8, 0.004
t.links.new(tex.outputs['Color'], bump.inputs['Height'])
t.links.new(edge.outputs['Normal'], bump.inputs['Normal'])
t.links.new(bump.outputs['Normal'], bsdf.inputs['Normal'])


def bake(kind, img, samples, **kw):
    into.image = img
    t.nodes.active = into
    scene.cycles.samples = samples
    only([whole])
    bpy.ops.object.bake(type=kind, margin=4, use_clear=False, target='IMAGE_TEXTURES', **kw)


bake('NORMAL', normal, 14, normal_space='TANGENT')
stage('normals')
scene.world.light_settings.distance = 0.3
bake('AO', ao, 48)
stage('shadowing')

# ── Pack and save ────────────────────────────────────────────────────────────

a = pixels(ao)[:, 0].clip(0, 1).reshape(SIZE, SIZE)
n = pixels(normal).reshape(SIZE, SIZE, 4)
# Flat colours are shared by many small parts, so nothing baked belongs on them.
for x, y, w, h in src['swatches']:
    rows = slice(SIZE - y - h, SIZE - y)
    a[rows, x:x + w] = 1
    n[rows, x:x + w] = (0.5, 0.5, 1, 1)
normal.pixels.foreach_set(n.reshape(-1))

surface = raw('surface.raw', 2)
orm = np.ones((SIZE, SIZE, 4), dtype=np.float32)
orm[:, :, 0] = a ** 1.3
# Dirt collects where it is sheltered, and dulls it.
orm[:, :, 1] = np.clip(surface[:, :, 0] + 0.22 * (1 - a), 0, 1)
orm[:, :, 2] = surface[:, :, 1]
packed = target('orm', (1, 1, 1, 1), SIZE)
packed.pixels.foreach_set(orm.reshape(-1))

colour = np.ones((SIZE, SIZE, 4), dtype=np.float32)
colour[:, :, :3] = raw('paint.raw', 4)[:, :, :3] * (1 - 0.22 * (1 - a[:, :, None]))
paint = bpy.data.images.new('paint_src', SIZE, SIZE, is_data=True)
paint.pixels.foreach_set(colour.reshape(-1))

save(paint, out, 'paint', 90)
save(normal, out, 'normal', 92)
save(packed, out, 'orm', 88)
tris = sum(len(m['index']) // 3 for m in src['meshes'])
json.dump({'shapeHash': src['shapeHash'], 'paintHash': src['paintHash'], 'triangles': tris}, open(os.path.join(out, 'manifest.json'), 'w'), indent=2)
stage('done')
print('TRIANGLES', tris)
