"""The F-16 pilot: sculpted from distance fields, then reduced to a light mesh.

Game axes throughout (nose -Z, +X starboard = the pilot's right, +Y up, metres).
Proportions are a real seated adult: 26 cm from head centre to shoulder, 48 cm
shoulder to hip, reclined 25 degrees, right hand on the side stick, left on the throttle.
"""
import math

import bpy
import numpy as np
import openvdb as vdb

HEAD = np.array((0.0, 0.945, -3.235))

# ── Distance fields ──────────────────────────────────────────────────────────


class Grid:
    def __init__(self, lo, hi, step):
        self.lo, self.step = np.array(lo), step
        n = [int(round((b - a) / step)) + 1 for a, b in zip(lo, hi)]
        self.x, self.y, self.z = np.meshgrid(*[np.linspace(a, a + step * (k - 1), k, dtype=np.float32) for a, k in zip(lo, n)], indexing='ij', sparse=True)
        self.shape = tuple(n)

    def capsule(self, a, b, ra, rb=None, squash=None):
        """Tapered capsule from a to b."""
        rb = ra if rb is None else rb
        d = np.subtract(b, a, dtype=np.float64)
        px, py, pz = self.x - a[0], self.y - a[1], self.z - a[2]
        t = np.clip((px * d[0] + py * d[1] + pz * d[2]) / float(d @ d), 0, 1)
        return np.sqrt((px - t * d[0]) ** 2 + (py - t * d[1]) ** 2 + (pz - t * d[2]) ** 2) - (ra + (rb - ra) * t)

    def chain(self, pts, r):
        d = None
        for a, b in zip(pts, pts[1:]):
            c = self.capsule(a, b, r)
            d = c if d is None else np.minimum(d, c)
        return d

    def _local(self, c, tilt):
        px, py, pz = self.x - c[0], self.y - c[1], self.z - c[2]
        k, s = math.cos(tilt), math.sin(tilt)
        return px, py * k + pz * s, pz * k - py * s

    def ellipsoid(self, c, r, tilt=0.0):
        """`tilt` leans the shape's top aft, radians."""
        px, py, pz = self._local(c, tilt)
        k0 = np.sqrt((px / r[0]) ** 2 + (py / r[1]) ** 2 + (pz / r[2]) ** 2)
        k1 = np.sqrt((px / r[0] ** 2) ** 2 + (py / r[1] ** 2) ** 2 + (pz / r[2] ** 2) ** 2)
        return k0 * (k0 - 1) / np.maximum(k1, 1e-6)

    def box(self, c, half, tilt=0.0, r=0.008):
        q = [np.abs(p) - (h - r) for p, h in zip(self._local(c, tilt), half)]
        out = np.sqrt(sum(np.maximum(v, 0) ** 2 for v in q))
        return out + np.minimum(np.maximum(np.maximum(q[0], q[1]), q[2]), 0) - r

    def noise(self, freq, seed=1):
        return value_noise(self.x * freq[0], self.y * freq[1], self.z * freq[2], seed)

    def mesh(self, d):
        g = vdb.FloatGrid(1.0)
        g.copyFromArray(np.ascontiguousarray(np.broadcast_to(d, self.shape) / self.step, dtype=np.float32))
        p, t, q = g.convertToPolygons(0.0, 0.0)
        return p * self.step + self.lo, t, q


_rand = np.random.default_rng(16).random((3, 64, 64, 64), dtype=np.float32)


def value_noise(x, y, z, seed=1):
    lat = _rand[seed % 3]
    x, y, z = np.broadcast_arrays(x, y, z)
    i = [np.floor(v).astype(np.int32) for v in (x, y, z)]
    f = [v - k for v, k in zip((x, y, z), i)]
    f = [v * v * (3 - 2 * v) for v in f]
    out = 0
    for a in (0, 1):
        for b in (0, 1):
            for c in (0, 1):
                w = (f[0] if a else 1 - f[0]) * (f[1] if b else 1 - f[1]) * (f[2] if c else 1 - f[2])
                out = out + w * lat[(i[0] + a) & 63, (i[1] + b) & 63, (i[2] + c) & 63]
    return out


def blend(a, b, k):
    h = np.clip(0.5 + 0.5 * (b - a) / k, 0, 1)
    return b + (a - b) * h - k * h * (1 - h)


def carve(a, b, k):
    return -blend(-a, b, k)


# ── Colour (linear) ──────────────────────────────────────────────────────────

def lin(h):
    c = [((h >> s) & 255) / 255 for s in (16, 8, 0)]
    return [v / 12.92 if v <= 0.04045 else ((v + 0.055) / 1.055) ** 2.4 for v in c]


SUIT, VEST, STRAP, GLOVE = lin(0x5a6048), lin(0x494f3c), lin(0x77765f), lin(0x4a4a3e)
SHELL, TRIM, MASK, HOSE, SKIN = lin(0x9aa0a2), lin(0x1b1c1d), lin(0x33383a), lin(0x26292a), lin(0xb98a6a)
METAL, BOOT, PATCH, COLLAR, GSUIT = lin(0x8a8c8c), lin(0x2a2622), lin(0x2f3f63), lin(0x565b45), lin(0x50563f)


class Sculpt:
    """Union of parts that remembers which part owns each point, for colour."""

    def __init__(self, grid):
        self.g, self.d, self.parts = grid, None, []

    def add(self, d, colour):
        d = np.broadcast_to(d, self.g.shape).astype(np.float32)
        self.own = np.zeros(self.g.shape, np.uint8) if self.d is None else np.where(d < self.d, len(self.parts), self.own).astype(np.uint8)
        self.d = d if self.d is None else np.minimum(self.d, d)
        self.parts.append(colour)

    def build(self, name, shade=None):
        p, tris, quads = self.g.mesh(self.d)
        me = bpy.data.meshes.new(name)
        me.from_pydata(p.tolist(), [], [t[::-1] for t in tris.tolist()] + [q[::-1] for q in quads.tolist()])
        me.polygons.foreach_set('use_smooth', [True] * len(me.polygons))
        # Interpolate ownership between grid points so colour edges are clean.
        q = (p - self.g.lo) / self.g.step
        k = np.clip(np.floor(q).astype(int), 0, np.array(self.g.shape) - 2)
        f = np.clip(q - k, 0, 1)
        col = np.ones((len(p), 4), np.float32)
        col[:, :3] = 0
        table = np.array(self.parts, np.float32)
        for c in np.ndindex(2, 2, 2):
            w = np.prod(np.where(c, f, 1 - f), axis=1)
            col[:, :3] += w[:, None] * table[self.own[k[:, 0] + c[0], k[:, 1] + c[1], k[:, 2] + c[2]]]
        col[:, :3] *= (0.86 + 0.28 * value_noise(p[:, 0] * 45, p[:, 1] * 45, p[:, 2] * 45))[:, None]
        if shade:
            shade(p, col)
        me.color_attributes.new('paint', 'FLOAT_COLOR', 'POINT').data.foreach_set('color', col.reshape(-1))
        ob = bpy.data.objects.new(name, me)
        bpy.context.scene.collection.objects.link(ob)
        return ob


# ── Body ─────────────────────────────────────────────────────────────────────

LEAN = math.radians(25)


def body():
    g = Grid((-0.40, -0.17, -4.32), (0.40, 0.86, -2.98), 0.0045)
    s = Sculpt(g)
    # Cloth: broad folds everywhere plus tight ones where the suit bunches.
    ridge = 1 - np.abs(g.noise((16, 34, 24), 1) * 2 - 1)
    fine = 1 - np.abs(g.noise((38, 70, 52), 2) * 2 - 1)
    fold = 0.0075 * ridge ** 2 + 0.003 * fine ** 2 - 0.003

    chest = g.ellipsoid((0, 0.585, -3.20), (0.172, 0.155, 0.118), LEAN)
    torso = blend(chest, g.ellipsoid((0, 0.42, -3.27), (0.158, 0.155, 0.115), LEAN), 0.06)
    torso = blend(torso, g.ellipsoid((0, 0.26, -3.36), (0.182, 0.115, 0.145), LEAN), 0.05)
    torso = blend(torso, g.capsule((-0.15, 0.693, -3.155), (0.15, 0.693, -3.155), 0.062), 0.06)
    torso = blend(torso, g.capsule((0, 0.70, -3.16), (0, 0.80, -3.185), 0.066, 0.058), 0.04)
    limbs = None
    for sx in (-1, 1):
        sh, el, wr = (sx * 0.187, 0.683, -3.16), (sx * 0.272, 0.44, -3.20), (sx * 0.288, 0.415, -3.455)
        arm = blend(g.capsule(sh, el, 0.066, 0.051), g.capsule(el, wr, 0.052, 0.036), 0.025)
        leg = blend(g.capsule((sx * 0.095, 0.235, -3.40), (sx * 0.135, 0.35, -3.82), 0.09, 0.07), g.capsule((sx * 0.135, 0.35, -3.82), (sx * 0.12, 0.0, -4.08), 0.067, 0.05), 0.03)
        both = np.minimum(arm, leg)
        limbs = both if limbs is None else np.minimum(limbs, both)
    suit = blend(torso, limbs, 0.035)
    s.add(suit - fold, SUIT)

    # G-suit over the thighs with its lacing, and the zip line of the suit.
    for sx in (-1, 1):
        thigh = g.capsule((sx * 0.10, 0.25, -3.46), (sx * 0.133, 0.345, -3.80), 0.094, 0.077)
        s.add(np.maximum(thigh, np.maximum(-3.78 - g.z, g.z + 3.50)) - 0.4 * fold, GSUIT)
        s.add(g.box((sx * 0.112, 0.385, -3.63), (0.045, 0.012, 0.075), 0.25, 0.006), VEST)
        s.add(g.capsule((sx * 0.12, -0.02, -4.07), (sx * 0.12, -0.085, -4.20), 0.05, 0.042), BOOT)

    # Survival vest: a padded layer that hugs the torso, with pockets.
    wrap = np.maximum(torso - 0.017 - 0.35 * fold, np.maximum(np.maximum(0.335 - g.y, g.y - 0.665), np.abs(g.x) - 0.155))
    opening = np.maximum(np.abs(g.x) - 0.022, g.z + 3.24)
    vest = carve(wrap, -opening, 0.012)
    s.add(vest, VEST)
    for sx in (-1, 1):
        s.add(g.box((sx * 0.088, 0.475, -3.383), (0.045, 0.052, 0.022), LEAN * 0.8, 0.010) - 0.2 * fold, VEST)
        s.add(g.box((sx * 0.088, 0.512, -3.387), (0.047, 0.018, 0.024), LEAN * 0.8, 0.007), COLLAR)
        s.add(g.box((sx * 0.092, 0.372, -3.405), (0.040, 0.036, 0.020), LEAN * 0.6, 0.009), VEST)
    # Life-preserver collar: a horseshoe behind the neck and down the chest.
    horseshoe = None
    for sx in (-1, 1):
        c = g.chain([(0, 0.775, -3.085), (sx * 0.075, 0.768, -3.105), (sx * 0.112, 0.735, -3.18), (sx * 0.107, 0.66, -3.275), (sx * 0.098, 0.575, -3.325)], 0.027)
        horseshoe = c if horseshoe is None else np.minimum(horseshoe, c)
    s.add(horseshoe - 0.4 * fold, COLLAR)

    # Harness webbing lies on whatever is under it, so it is cut from an offset skin.
    skin = np.minimum(np.minimum(torso, vest), horseshoe)
    front = g.z + 3.10
    for sx in (-1, 1):
        lean_in = sx * (0.062 + 0.10 * np.clip(g.y - 0.45, 0, 0.3))
        s.add(np.maximum(np.maximum(skin - 0.0125, np.abs(g.x - lean_in) - 0.021), np.maximum(0.33 - g.y, g.y - 0.84)), STRAP)
    s.add(np.maximum(np.maximum(skin - 0.0135, np.abs(g.y - 0.60) - 0.017), np.maximum(front, np.abs(g.x) - 0.11)), STRAP)
    # Lap belt: a slanted band round the hips, clear of the thighs.
    s.add(np.maximum(np.maximum(torso - 0.022, np.abs((g.y - 0.315) * 0.80 + (g.z + 3.46) * 0.60) - 0.022), front), STRAP)
    s.add(g.box((0, 0.60, -3.352), (0.024, 0.022, 0.016), LEAN, 0.004), METAL)
    s.add(g.box((0, 0.335, -3.505), (0.032, 0.026, 0.014), 0.2, 0.005), METAL)
    for sx in (-1, 1):
        s.add(g.box((sx * 0.092, 0.715, -3.262), (0.020, 0.024, 0.010), 0.5, 0.004), METAL)

    # Gloved hands closed around the grips.
    for sx in (-1, 1):
        wx = sx * 0.288
        palm = blend(g.ellipsoid((wx + sx * 0.012, 0.425, -3.52), (0.022, 0.042, 0.045)), g.capsule((wx, 0.416, -3.45), (wx, 0.418, -3.49), 0.038, 0.032), 0.02)
        for k in range(4):
            y = 0.452 - k * 0.0195
            pts = [(wx + sx * 0.020, y, -3.545), (wx + sx * 0.008, y - 0.002, -3.585), (wx - sx * 0.020, y - 0.004, -3.588), (wx - sx * 0.032, y - 0.005, -3.560)]
            palm = blend(palm, g.chain(pts, 0.0098), 0.005)
        thumb = g.chain([(wx - sx * 0.006, 0.455, -3.515), (wx - sx * 0.022, 0.474, -3.54), (wx - sx * 0.016, 0.480, -3.565)], 0.0108)
        s.add(blend(palm, thumb, 0.008), GLOVE)
        s.add(np.maximum(g.capsule((wx, 0.4155, -3.445), (wx, 0.4165, -3.475), 0.0425), np.abs(g.z + 3.46) - 0.012), VEST)
        # Shoulder patch.
        s.add(np.maximum(g.capsule((sx * 0.187, 0.683, -3.16), (sx * 0.272, 0.44, -3.20), 0.0705, 0.0555), np.hypot(g.y - 0.60, g.z + 3.185) - 0.030), PATCH)
    return s.build('hiBody')


# ── Head: helmet, visor, mask and hose ───────────────────────────────────────

def _helmet(g):
    x, y, z = HEAD
    shell = g.ellipsoid((x, y + 0.012, z + 0.012), (0.124, 0.130, 0.146))
    lower = g.ellipsoid((x, y - 0.045, z + 0.030), (0.113, 0.085, 0.115))
    d = blend(shell, lower, 0.03)
    for sx in (-1, 1):
        d = blend(d, g.ellipsoid((sx * 0.092, y - 0.040, z + 0.002), (0.038, 0.062, 0.056)), 0.018)
    # Flat bottom edge, higher at the nape.
    d = -blend(-d, (g.y - (y - 0.105)) - 0.0 * g.z, 0.012)
    return d


def _face_cut(g):
    x, y, z = HEAD
    return g.box((x, y - 0.075, z - 0.125), (0.083, 0.098, 0.105), 0.0, 0.045)


def head():
    x, y, z = HEAD
    g = Grid((-0.17, 0.52, -3.46), (0.17, 1.11, -3.04), 0.0024)
    s = Sculpt(g)
    solid, cut = _helmet(g), _face_cut(g)
    shell = np.maximum(-blend(-solid, cut, 0.006), -(solid + 0.016))
    s.add(shell, SHELL)
    # Rolled rubber edge around the face opening.
    s.add(np.sqrt((solid + 0.004) ** 2 + (cut - 0.001) ** 2) - 0.0075, TRIM)
    s.add(np.maximum(np.sqrt((solid + 0.004) ** 2 + (g.y - (y - 0.103)) ** 2) - 0.006, -cut), TRIM)
    # Reflective tape over the crown and visor hardware.
    s.add(np.maximum(np.maximum(solid - 0.0012, np.abs(g.x) - 0.011), y + 0.05 - g.y), lin(0x6b7275))
    s.add(g.box((x, y + 0.112, z - 0.088), (0.020, 0.013, 0.030), -0.75, 0.006), TRIM)
    for sx in (-1, 1):
        s.add(g.box((sx * 0.118, y + 0.012, z - 0.022), (0.010, 0.018, 0.024), 0, 0.006), TRIM)
        s.add(g.box((sx * 0.112, y - 0.052, z - 0.040), (0.012, 0.012, 0.020), 0, 0.004), METAL)
        s.add(np.minimum(g.capsule((sx * 0.046, y - 0.052, z - 0.118), (sx * 0.108, y - 0.052, z - 0.052), 0.0075), g.capsule((sx * 0.046, y - 0.068, z - 0.115), (sx * 0.108, y - 0.060, z - 0.050), 0.005)), HOSE)
    # Face.
    face = blend(g.ellipsoid((x, y - 0.008, z - 0.018), (0.076, 0.104, 0.092)), g.capsule((x, y + 0.012, z - 0.108), (x, y - 0.020, z - 0.121), 0.010, 0.014), 0.016)
    s.add(np.maximum(face, 0.835 - g.y), SKIN)
    s.add(g.capsule((0, 0.76, -3.175), (0, 0.86, -3.20), 0.060, 0.056), SUIT)
    # Oxygen mask: soft cup, hard shell, valve and corrugated hose.
    cup = blend(g.ellipsoid((x, y - 0.058, z - 0.103), (0.049, 0.054, 0.042)), g.capsule((x, y - 0.022, z - 0.112), (x, y - 0.078, z - 0.118), 0.022, 0.034), 0.02)
    s.add(cup, HOSE)
    s.add(blend(g.ellipsoid((x, y - 0.060, z - 0.128), (0.035, 0.041, 0.030)), g.capsule((x, y - 0.066, z - 0.135), (x, y - 0.076, z - 0.163), 0.025, 0.021), 0.014), MASK)
    s.add(np.maximum(g.capsule((x, y - 0.0745, z - 0.158), (x, y - 0.0785, z - 0.171), 0.0245), -(g.z - (z - 0.172))), HOSE)
    path = [(0, y - 0.100, z - 0.148), (0.004, y - 0.145, z - 0.158), (0.020, y - 0.20, z - 0.160), (0.048, y - 0.26, z - 0.148), (0.080, y - 0.32, z - 0.120), (0.105, y - 0.39, z - 0.080)]
    s.add(g.chain(path, 0.0125) - 0.0028 * np.sin(g.y * 2 * math.pi / 0.0125), HOSE)
    return s.build('hiHead')


def visor():
    x, y, z = HEAD
    g = Grid((-0.17, 0.84, -3.45), (0.17, 1.08, -3.14), 0.003)
    solid = g.ellipsoid((x, y + 0.012, z + 0.012), (0.124, 0.130, 0.146)) - 0.009
    low = y - 0.036 + 0.026 * np.exp(-(g.x / 0.030) ** 2)
    band = np.maximum(np.maximum(low - g.y, g.y - (y + 0.074)), g.z - (z - 0.012))
    s = Sculpt(g)
    s.add(-blend(blend(-solid, solid + 0.004, 0.001), -band, 0.004), (0, 0, 0))
    return s.build('PilotVisor')


def decimated(ob, name, tris):
    me = ob.data.copy()
    low = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(low)
    me.calc_loop_triangles()
    m = low.modifiers.new('d', 'DECIMATE')
    m.ratio = tris / len(me.loop_triangles)
    bpy.ops.object.select_all(action='DESELECT')
    low.select_set(True)
    bpy.context.view_layer.objects.active = low
    bpy.ops.object.convert(target='MESH')
    while low.data.color_attributes:
        low.data.color_attributes.remove(low.data.color_attributes[0])
    return low
