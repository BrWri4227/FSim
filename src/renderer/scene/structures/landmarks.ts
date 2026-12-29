import { sampleTerrainHeightM } from '../TerrainHeight'
import { BRIDGE, DAM } from '../../mission/Excursion'
import { StructureKit, Surface, type P3, type Style } from './StructureKit'

/**
 * The three landmarks. Each is built around its map position with y as real
 * altitude, so a kit mounts at (east, 0, -north).
 */

const CONCRETE: Style = [0xb3afa3, Surface.CONCRETE]
const PALE: Style = [0xc4c2b8, Surface.CONCRETE]
const ROAD: Style = [0x45474b, Surface.ASPHALT]
const PAINT: Style = [0xe9e6da, Surface.PLAIN]
const STEEL: Style = [0x7b858c, Surface.PLAIN]
const DARK: Style = [0x23272b, Surface.PLAIN]
const RAIL: Style = [0xa9afb2, Surface.PLAIN]
const GLASS: Style = [0x24384a, Surface.WINDOW]
const WARM = 0xffd9a0
const RED_LAMP = 0xff3020
const range = (from: number, to: number, step: number) =>
  Array.from({ length: Math.floor((to - from) / step + 1e-6) + 1 }, (_, i) => from + i * step)

// ── Lake Bridge ──────────────────────────────────────────────────────────────

/** Sizes shared by the model and anything that has to agree with it. */
export const BRIDGE_SHAPE = {
  roadY: 78.5, halfWidth: 17.5, trussBottomY: 70,
  /** Towers stand this far either side of the middle. */
  towerX: 500, towerTopY: 214, legZ: 21.5, legWidth: 7,
  /** Where the main cables come down to the deck. */
  anchorX: 960, cableZ: 19, cableLowY: 85,
  /** Viaduct piers on each approach. */
  pierX: [1040, 1120, 1200, 1280],
} as const

/** Main cable height at x metres from the middle of the bridge. */
export function bridgeCableY(x: number): number {
  const { towerX, towerTopY, anchorX, cableLowY, roadY } = BRIDGE_SHAPE
  const d = Math.abs(x)
  if (d <= towerX) return cableLowY + (towerTopY - cableLowY) * (d / towerX) ** 2
  const t = Math.min(1, (d - towerX) / (anchorX - towerX))
  return towerTopY + (roadY + 1 - towerTopY) * t - 72 * t * (1 - t)
}

/** Distance from the middle at which the road runs into the hillside. */
export function bridgePortalX(side: -1 | 1): number {
  for (let x = 1000; x < 1600; x += 5) {
    if (sampleTerrainHeightM(BRIDGE.north, BRIDGE.east + side * x) >= BRIDGE_SHAPE.roadY) return x
  }
  return 1600
}

export function buildBridge(kit: StructureKit): void {
  const B = BRIDGE_SHAPE
  const paint: Style = [0xc2492c, Surface.PLAIN]
  const west = -bridgePortalX(-1), east = bridgePortalX(1)
  const length = east - west, middle = (east + west) / 2

  // Deck: slab, road, walkways and the top and bottom chords of the trusses.
  kit.box(middle, 76.3, 0, length, 2, B.halfWidth * 2, CONCRETE)
  kit.box(middle, 78.3, 0, length, 0.2, 27, ROAD)
  for (const side of [-1, 1]) {
    const z = side * B.halfWidth
    kit.box(middle, 78.3, side * 15.5, length, 0.35, 3.6, PALE)
    kit.box(middle, 75.6, z, length, 1, 1, paint)
    kit.box(middle, B.trussBottomY, z, length, 1, 1, paint)
    kit.box(middle, 78.6, side * 13.7, length, 0.9, 0.35, PALE)
    kit.detail(() => {
      kit.box(middle, 79.7, z, length, 0.12, 0.12, RAIL)
      kit.box(middle, 79.2, z, length, 0.08, 0.08, RAIL)
      let up = true
      for (const x of range(west, east - 12.5, 12.5)) {
        kit.box(x, B.trussBottomY, z, 0.5, 6, 0.6, paint)
        kit.beam([x, up ? 70.5 : 76, z], [x + 12.5, up ? 76 : 70.5, z], 0.5, paint)
        kit.box(x, 78.6, z, 0.12, 1.2, 0.12, RAIL)
        up = !up
      }
    })
  }
  kit.detail(() => {
    for (const x of range(west, east, 25)) kit.box(x, B.trussBottomY + 0.2, 0, 0.7, 0.7, B.halfWidth * 2, paint)
    for (const x of range(west + 6, east - 6, 24)) for (const z of [-6.6, 6.6]) kit.box(x, 78.5, z, 9, 0.05, 0.3, PAINT)
    for (const z of [-0.35, 0.35]) kit.box(middle, 78.5, z, length, 0.05, 0.2, [0xe0b23c, Surface.PLAIN])
    for (const z of [-13, 13]) kit.box(middle, 78.5, z, length, 0.05, 0.2, PAINT)
  })

  // Towers: tapered twin legs tied by portal beams, on a pier in the water.
  for (const side of [-1, 1]) {
    const x = side * B.towerX
    kit.box(x, -20, 0, 34, 27, 66, CONCRETE)
    kit.box(x, 7, 0, 28, 5, 60, PALE)
    for (const s of [-1, 1]) {
      const z = s * B.legZ
      kit.box(x, 12, z, 11, 52, B.legWidth, paint)
      kit.box(x, 64, z, 9.5, 76, 6.4, paint)
      kit.box(x, 140, z, 8, B.towerTopY - 140, 5.6, paint)
      // Recessed-looking stiffeners down the faces, and the cable saddle.
      kit.detail(() => {
        for (const dz of [-1.8, 0, 1.8]) kit.box(x, 14, z + dz, 11.5, 196, 0.45, paint)
      })
      kit.box(x, B.towerTopY, z, 10, 2.5, 7, paint)
      kit.box(x, B.towerTopY - 1, s * B.cableZ, 9, 3, 3, paint)
      kit.lamp(x, B.towerTopY + 4, z, RED_LAMP, 1.4)
      kit.lamp(x + side * 5.6, 130, z, RED_LAMP, 1)
    }
    for (const [y, h] of [[60, 7], [112, 7], [158, 6], [205, 7]] as const) kit.box(x, y, 0, 6.5, h, B.legZ * 2, paint)
    // Cross bracing below the deck only: the road passes between the legs.
    for (const s of [-1, 1]) kit.beam([x, 14, s * 18], [x, 60, -s * 18], 2.4, paint)
  }

  // Main cables and hangers.
  const stations = range(-B.anchorX, B.anchorX, 20)
  for (const z of [-B.cableZ, B.cableZ]) {
    for (let i = 0; i + 1 < stations.length; i++) {
      const a = stations[i]!, b = stations[i + 1]!
      kit.beam([a, bridgeCableY(a), z], [b, bridgeCableY(b), z], 1.5, paint, 7)
    }
    kit.detail(() => {
      for (const x of stations) {
        if (Math.abs(Math.abs(x) - B.towerX) < 8 || bridgeCableY(x) < B.roadY + 4) continue
        kit.beam([x, bridgeCableY(x), z], [x, 76, Math.sign(z) * B.halfWidth], 0.3, STEEL, 4)
      }
    })
  }

  // Anchorages take the cable pull, then a viaduct runs in to each bank.
  for (const side of [-1, 1] as const) {
    kit.box(side * (B.anchorX + 14), -25, 0, 52, 101, 44, CONCRETE)
    for (const z of [-1, 1]) kit.box(side * (B.anchorX + 14), 76, z * 20.5, 44, 7, 5, PALE)
    for (const d of B.pierX) {
      const x = side * d
      const ground = sampleTerrainHeightM(BRIDGE.north, BRIDGE.east + x)
      if (ground > 66) continue
      const foot = Math.min(ground, 0) - 12
      for (const z of [-10, 10]) kit.cylinder(x, foot, z, 3.2, 2.7, 67 - foot, 14, CONCRETE)
      kit.box(x, 66, 0, 7, 4, 36, PALE)
      if (ground < 3) kit.box(x, foot, 0, 13, 6 - foot, 32, CONCRETE)
    }
    // Tunnel mouth where the road meets the hill.
    const mouth = side < 0 ? west : east
    const back = mouth + side * 45
    for (const z of [-1, 1]) {
      kit.box((mouth + back) / 2, 45, z * 22.5, 45, 52, 9, CONCRETE)
      kit.box(mouth + side * 8, 45, z * 34, 6, 44, 16, CONCRETE)
    }
    kit.box((mouth + back) / 2, 91, 0, 45, 8, 54, CONCRETE)
    kit.box(mouth - side * 0.6, 97, 0, 2.4, 3.5, 58, PALE)
    kit.box(mouth + side * 30, 78.5, 0, 1, 12.6, 36, DARK)
    kit.box(mouth + side * 15, 90.3, 0, 26, 0.6, 1.6, [WARM, Surface.LAMP])
  }

  // Street lamps.
  let left = true
  for (const x of range(west + 20, east - 20, 60)) {
    left = !left
    if (Math.abs(Math.abs(x) - B.towerX) < 12) continue
    const s = left ? -1 : 1
    kit.detail(() => {
      kit.beam([x, 78.6, s * 14.2], [x, 89, s * 14.2], 0.3, STEEL)
      kit.beam([x, 89, s * 14.2], [x, 89.6, s * 10.5], 0.22, STEEL)
    })
    kit.lamp(x, 89.4, s * 10.5, WARM, 0.8)
  }
}

// ── South Dam ────────────────────────────────────────────────────────────────

export const DAM_SHAPE = {
  crestY: 90, crestHalf: 9, footY: -30, west: -1000, east: 960,
  /** Horizontal run per metre of drop on the lake (north) and land faces. */
  northSlope: 0.6, southSlope: 0.18,
  spillway: 130,
} as const

export function buildDam(kit: StructureKit): void {
  const D = DAM_SHAPE
  /** Lake face z at a height; `out` stands proud of it. */
  const face = (y: number, out = 0) => -D.crestHalf - D.northSlope * Math.max(0, 80 - y) - out
  const body = (top: number, out: number): Array<[number, number]> => [
    [face(D.footY, out), D.footY], [face(80, out), Math.min(80, top)], [face(80, out), top],
    [D.crestHalf, top], [D.crestHalf, Math.min(80, top)], [D.crestHalf + D.southSlope * (80 - D.footY), D.footY],
  ]
  kit.prism(body(D.crestY, 0), D.west, -D.spillway, CONCRETE)
  kit.prism(body(D.crestY, 0), D.spillway, D.east, CONCRETE)
  kit.prism(body(68, 0), -D.spillway, D.spillway, PALE)

  // Buttress ribs between the poured blocks, and inspection walkways.
  const rib = (x: number, w: number, out: number, top: number = D.crestY) => kit.prism(body(top, out), x - w / 2, x + w / 2, PALE)
  for (const x of range(180, 940, 40)) {
    if (x < D.east) rib(x, 3, 1.6)
    if (-x > D.west) rib(-x, 3, 1.6)
  }
  for (const s of [-1, 1]) {
    rib(s * D.spillway, 7, 5, D.crestY + 4)
    for (const y of [32, 58]) {
      const inner = D.spillway + 4, outer = y === 32 ? 560 : 740
      kit.box(s * (inner + outer) / 2, y, face(y) - 1.8, outer - inner, 0.6, 4.5, PALE)
      kit.rail([[s * inner, y + 0.6, face(y) - 3.8], [s * outer, y + 0.6, face(y) - 3.8]], RAIL, 1.2, 5)
    }
  }

  // Spillway: eight radial gates between piers, a road bridge over them.
  const pitch = D.spillway * 2 / 8
  for (let i = 0; i < 8; i++) {
    const x = -D.spillway + pitch * (i + 0.5)
    const open = i === 2 || i === 5
    kit.box(x, open ? 74 : 67.5, -13, pitch - 4, 13, 1.4, [0x8f3b2c, Surface.CLADDING])
    kit.detail(() => {
      for (const dx of [-7, 0, 7]) kit.box(x + dx, open ? 74 : 67.5, -13.9, 0.8, 13, 0.6, [0x7b3022, Surface.PLAIN])
      kit.box(x, 91, -4, 5, 3.4, 5, STEEL)
    })
    if (open) {
      const white: Style = [0xe6f0f2, Surface.PLAIN]
      const lip = (y: number): P3 => [x, y, face(y) - 0.7]
      const top = lip(68), foot = lip(2), w = pitch / 2 - 3
      const ny = D.northSlope
      kit.quad([x - w, top[1], top[2]], [x + w, top[1], top[2]], [x + w, foot[1], foot[2]], [x - w, foot[1], foot[2]], white, [0, ny, -1])
      kit.box(x, 1, foot[2] - 5, pitch + 4, 2.6, 16, white)
    }
    if (i > 0) kit.prism([[face(2, 1.5), 2], [face(66, 4), 70], [-18, 90], [8, 90], [8, 60]], x - pitch / 2 - 1.8, x - pitch / 2 + 1.8, PALE)
  }
  kit.box(0, 88, 0, D.spillway * 2, 2, 16, PALE)

  // Crest road, parapets and lamps.
  const middle = (D.west + D.east) / 2, length = D.east - D.west
  kit.box(middle, D.crestY, 0, length, 0.15, 11, ROAD)
  for (const z of [-8.4, 8.4]) kit.box(middle, D.crestY, z, length, 1.3, 0.8, PALE)
  kit.detail(() => {
    for (const x of range(D.west, D.east, 20)) kit.box(x, D.crestY + 0.15, 0, 8, 0.04, 0.25, PAINT)
  })
  for (const x of range(-860, 820, 60)) {
    kit.detail(() => kit.beam([x, D.crestY, 7.4], [x, D.crestY + 8, 7.4], 0.25, STEEL))
    kit.lamp(x, D.crestY + 8.2, 7, WARM, 0.8)
  }
  // Lift towers beside the spillway.
  for (const s of [-1, 1]) {
    const x = s * (D.spillway + 16)
    kit.box(x, 50, -14, 14, 58, 16, PALE)
    kit.box(x, 101, -14, 14.4, 3, 16.4, GLASS)
    kit.box(x, 108, -14, 16, 1.2, 18, STEEL)
    kit.lamp(x, 111, -14, RED_LAMP, 1)
  }

  // Powerhouse at the waterline, fed by penstocks down the face.
  const px = 290, pz = -78
  kit.box(px, -25, pz, 220, 32, 44, CONCRETE)
  kit.box(px, 7, pz, 206, 20, 32, PALE)
  kit.box(px, 12, pz - 16.1, 198, 9, 0.4, GLASS)
  kit.box(px, 27, pz, 210, 1.6, 35, STEEL)
  for (const x of range(px - 90, px + 90, 60)) {
    const top: P3 = [x, 60, face(60) - 1], foot: P3 = [x, 24, face(24) - 2]
    kit.beam(top, foot, 7, [0x66737b, Surface.PLAIN], 14)
    kit.box(x, 55, face(60) - 1, 11, 11, 11, PALE)
    kit.detail(() => {
      for (const t of [0.25, 0.5, 0.75]) {
        const y = top[1] + (foot[1] - top[1]) * t
        kit.box(x, y - 1, face(y) - 1.5, 9, 2, 9, CONCRETE)
      }
      kit.box(x, 28.6, pz, 12, 2.5, 8, STEEL)
      kit.box(x, 7, pz - 19, 7, 4.5, 4, STEEL)
      for (const dx of [-2, 0, 2]) kit.cylinder(x + dx, 11.5, pz - 19, 0.3, 0.2, 2.4, 6, CONCRETE)
    })
    kit.lamp(x, 25, pz - 17, WARM, 0.8)
  }
  kit.rail([[px - 109, 7, pz - 21.5], [px + 109, 7, pz - 21.5]], RAIL)
}

/** True where a landmark stands, so no tree grows through its road. */
export function landmarkFootprint(north: number, east: number): boolean {
  const n = north - BRIDGE.north, e = Math.abs(east - BRIDGE.east)
  if (Math.abs(n) < 30 && e < 1400) return true
  const m = north - DAM.north
  return m > -40 && m < 90 && e < 1000
}

// ── Ocean Platform ───────────────────────────────────────────────────────────

export const RIG_SHAPE = {
  legX: 50, legZ: 42, legRadius: 5.5,
  deckY: 73, deckX: 66, deckZ: 56.5,
  derrick: { x: -10, z: 0, y: 86, top: 168, foot: 19 },
  /** Accommodation block, helideck on its roof. */
  quarters: { x: 46, z: 0, w: 34, d: 65, h: 24 },
  helideck: { x: 54, y: 101, z: -22, radius: 17 },
  flare: { from: [-64, 74, 34] as P3, tip: [-118, 122, 60] as P3 },
} as const

export function buildRig(kit: StructureKit): void {
  const R = RIG_SHAPE
  const yellow: Style = [0xf0b32e, Surface.PLAIN]
  const orange: Style = [0xc9572c, Surface.PLAIN]
  const white: Style = [0xe4e6e2, Surface.CLADDING]
  const grey: Style = [0x8d979c, Surface.CLADDING]
  const plate: Style = [0x5d6a63, Surface.ASPHALT]

  // Jacket: four columns with boat landings and X bracing.
  const legs: Array<readonly [number, number]> = [[-1, -1], [1, -1], [1, 1], [-1, 1]]
  for (const [sx, sz] of legs) {
    const x = sx * R.legX, z = sz * R.legZ
    kit.cylinder(x, -25, z, R.legRadius, R.legRadius, 85, 18, yellow)
    kit.cylinder(x, -25, z, R.legRadius + 0.25, R.legRadius + 0.25, 33, 18, [0x5b3a28, Surface.CONCRETE])
    kit.cylinder(x, 54, z, R.legRadius + 1.5, R.legRadius + 1.5, 6, 18, orange)
  }
  legs.forEach(([sx, sz], i) => {
    const [tx, tz] = legs[(i + 1) % 4]!
    const a = (y: number): P3 => [sx * R.legX, y, sz * R.legZ]
    const b = (y: number): P3 => [tx * R.legX, y, tz * R.legZ]
    for (const y of [12, 52]) kit.beam(a(y), b(y), 2.6, yellow, 10)
    kit.beam(a(12), b(52), 2, yellow, 10)
    kit.beam(b(12), a(52), 2, yellow, 10)
  })
  // Drill conductors down through the middle.
  for (const dx of [-15, -10, -5]) for (const dz of [-3, 3]) kit.cylinder(dx, -25, dz, 0.9, 0.9, 86, 10, [0x6e5a44, Surface.PLAIN])

  // Two decks with an open, pipe-filled storey between them.
  kit.box(0, 59.5, 0, 126, 2, 107, orange)
  kit.box(0, 61.5, 0, 124, 0.15, 105, plate)
  kit.box(0, 71, 0, R.deckX * 2, 2, R.deckZ * 2, orange)
  kit.box(0, 73, 0, R.deckX * 2 - 2, 0.15, R.deckZ * 2 - 2, plate)
  for (const x of range(-60, 60, 20)) for (const z of [-51, 51]) kit.box(x, 61, z, 1.4, 10, 1.4, orange)
  for (const z of range(-31, 31, 20.5)) for (const x of [-60, 60]) kit.box(x, 61, z, 1.4, 10, 1.4, orange)
  kit.box(-34, 61.5, -28, 34, 8, 26, grey)
  kit.box(24, 61.5, 28, 40, 7.5, 24, white)
  for (const x of [-45, -34, -23]) kit.cylinder(x, 61.5, 28, 4.2, 4.2, 8.5, 16, [0xc7ccca, Surface.PLAIN])
  kit.detail(() => {
    for (const x of range(-60, 40, 20)) for (const z of [-51, 51]) kit.beam([x, 61.5, z], [x + 20, 71, z], 0.8, orange)
    for (const [z, y, c] of [[-10, 66, 0xb04a30], [-7, 66, 0xc9c6b4], [8, 67, 0x6d8791], [11, 67, 0xb04a30]] as const) {
      kit.beam([-58, y, z], [58, y, z], 1, [c, Surface.PLAIN], 8)
    }
    for (const y of [61.6, 73.1]) {
      const x = y < 70 ? 62 : 65.5, z = y < 70 ? 52.5 : 56
      kit.rail([[-x, y, -z], [x, y, -z], [x, y, z], [-x, y, z], [-x, y, -z]], yellow, 1.3, 4)
    }
  })

  // Derrick on its drill floor.
  const d = R.derrick
  kit.box(d.x, 73, d.z, 27, 13, 27, orange)
  kit.box(d.x, 78, d.z, 27.4, 5, 27.4, grey)
  kit.lattice(d.x, d.y, d.z, d.top - d.y, d.foot, 5, 10, 1.1, white)
  kit.box(d.x, d.top, d.z, 7.5, 3, 7.5, yellow)
  kit.box(d.x, d.y, d.z - 9.8, 19, 9, 0.5, grey)
  kit.box(d.x + 9.8, d.y, d.z, 0.5, 9, 19, grey)
  kit.beam([d.x, d.y + 2, d.z], [d.x, d.top, d.z], 0.8, DARK, 6)
  kit.box(d.x, 112, d.z, 3, 6, 3, yellow)
  kit.lamp(d.x, d.top + 5, d.z, RED_LAMP, 1.6)
  for (const s of [-1, 1]) kit.lamp(d.x + s * 6.5, 128, d.z + s * 6.5, RED_LAMP, 1)

  // Accommodation: four floors with cabin windows all round.
  const q = R.quarters
  kit.box(q.x, 73, q.z, q.w, q.h, q.d, white)
  for (const y of [75.5, 81.5, 87.5, 92.8]) {
    kit.box(q.x, y, q.z, q.w + 0.3, 2.2, q.d - 5, GLASS)
    kit.box(q.x, y, q.z, q.w - 5, 2.2, q.d + 0.3, GLASS)
  }
  kit.box(q.x, 97, q.z, q.w + 1.5, 0.8, q.d + 1.5, orange)
  kit.box(q.x - 4, 97.8, 22, 14, 5, 14, grey)
  kit.detail(() => {
    for (const y of [79, 85, 91]) {
      kit.box(q.x - q.w / 2 - 1, y, q.z, 2, 0.3, q.d, orange)
      kit.rail([[q.x - q.w / 2 - 1.9, y + 0.3, -q.d / 2], [q.x - q.w / 2 - 1.9, y + 0.3, q.d / 2]], yellow, 1.1, 5)
    }
    for (const z of [12, 18]) kit.beam([q.x + 6, 97, z], [q.x + 6, 114, z], 0.35, STEEL)
    kit.sphere(q.x + 8, 100.6, 27, 2.6, [0xf0f0ea, Surface.PLAIN])
  })

  // Helideck: octagon on struts, marked for landing.
  const h = R.helideck
  kit.cylinder(h.x, h.y - 1, h.z, h.radius, h.radius, 1, 8, [0x3f6d55, Surface.ASPHALT], Math.PI / 8)
  for (const [dx, dz] of [[9, -9], [9, 9], [-9, -9], [-9, 9]] as const) kit.beam([h.x + dx * 0.5, 95, h.z + dz * 0.5], [h.x + dx, h.y - 1, h.z + dz], 0.9, STEEL)
  const ring = (r: number, w: number, style: Style) => {
    for (let i = 0; i < 32; i++) {
      const p = (k: number, q2: number): P3 => {
        const a = (i + k) / 32 * Math.PI * 2
        return [h.x + Math.cos(a) * q2, h.y + 0.05, h.z + Math.sin(a) * q2]
      }
      kit.quad(p(0, r), p(1, r), p(1, r - w), p(0, r - w), style, [0, 1, 0])
    }
  }
  ring(9, 1, [0xf0c63c, Surface.PLAIN])
  for (const dx of [-2, 2]) kit.box(h.x + dx, h.y, h.z, 0.9, 0.06, 7, PAINT)
  kit.box(h.x, h.y, h.z, 4, 0.06, 0.9, PAINT)
  for (let i = 0; i < 8; i++) {
    const a = (i + 0.5) / 8 * Math.PI * 2
    kit.lamp(h.x + Math.cos(a) * 15.4, h.y + 0.4, h.z + Math.sin(a) * 15.4, 0x30ff60, 0.5)
  }

  // Two pedestal cranes with lattice jibs.
  for (const [x, z, yaw] of [[-52, -44, 0.5], [18, 46, -2.6]] as const) {
    kit.cylinder(x, 73, z, 2.4, 2.4, 17, 14, yellow)
    kit.at(x, 90, z, () => {
      kit.box(0, 0, 0, 9, 4.5, 6, yellow)
      kit.box(3.4, 1, 3.3, 3, 3, 1.4, GLASS)
      kit.box(-6, 0.4, 0, 4, 3.4, 5.4, STEEL)
      kit.beam([-2, 4.5, 0], [-4, 14, 0], 0.7, yellow)
      kit.at(4, 2, 0, () => kit.lattice(0, 0, 0, 44, 2.8, 1.2, 14, 0.35, yellow), 0, -1.05)
      const tip: P3 = [4 + Math.sin(1.05) * 44, 2 + Math.cos(1.05) * 44, 0]
      kit.detail(() => {
        kit.beam([-4, 14, 0], tip, 0.16, DARK)
        kit.beam(tip, [tip[0], tip[1] - 14, 0], 0.16, DARK)
        kit.box(tip[0], tip[1] - 15.5, 0, 0.9, 1.6, 0.9, yellow)
      })
      kit.lamp(tip[0], tip[1] + 0.8, 0, RED_LAMP, 0.7)
    }, yaw)
  }

  // Flare boom: triangular truss out over the sea.
  const { from: f, tip } = R.flare
  const lerp = (a: P3, t: number, dy = 0, dz = 0): P3 =>
    [a[0] + (tip[0] - a[0]) * t, a[1] + (tip[1] - a[1]) * t + dy * (1 - t), a[2] + (tip[2] - a[2]) * t + dz * (1 - t)]
  const chords = [[0, -4], [0, 4], [-6, 0]] as const
  for (const [dy, dz] of chords) kit.beam(lerp(f, 0, dy, dz), tip, 0.7, yellow)
  kit.detail(() => {
    for (let i = 0; i < 12; i++) {
      for (let c = 0; c < 3; c++) {
        const [ay, az] = chords[c]!, [by, bz] = chords[(c + 1) % 3]!
        kit.beam(lerp(f, i / 12, ay, az), lerp(f, (i + 1) / 12, by, bz), 0.32, yellow)
        kit.beam(lerp(f, i / 12, ay, az), lerp(f, i / 12, by, bz), 0.32, yellow)
      }
    }
  })
  kit.cylinder(tip[0], tip[1] - 1, tip[2], 0.9, 1.3, 4, 10, DARK)

  // Deck clutter: containers, pipe rack, tanks and lifeboats.
  const boxes = [0x2f6a8f, 0xa8402c, 0xd7d2c0, 0x3f7a4d, 0xc98a2b]
  kit.detail(() => {
    boxes.forEach((c, i) => {
      kit.box(-52 + (i % 3) * 7.5, 73.1, 14 + Math.floor(i / 3) * 14, 2.6, 2.7, 12, [c, Surface.CLADDING])
      if (i % 2) kit.box(-52 + (i % 3) * 7.5, 75.8, 14 + Math.floor(i / 3) * 14, 2.6, 2.7, 12, [boxes[(i + 2) % 5]!, Surface.CLADDING])
    })
    for (let i = 0; i < 9; i++) kit.beam([-38, 74.2 + (i % 3) * 0.7, -34 + Math.floor(i / 3) * 0.9], [8, 74.2 + (i % 3) * 0.7, -34 + Math.floor(i / 3) * 0.9], 0.6, [0x6b4a35, Surface.PLAIN], 6)
  })
  for (const x of [10, 19]) kit.cylinder(x, 73, -42, 3.6, 3.6, 9, 14, [0xd6d8d3, Surface.PLAIN])
  for (const z of [-20, 0, 20]) {
    kit.beam([68.5, 68, z - 5], [68.5, 68, z + 5], 3.6, [0xff6a1f, Surface.PLAIN], 10)
    kit.detail(() => { for (const dz of [-4, 4]) kit.beam([64, 73, z + dz], [69, 72, z + dz], 0.4, STEEL) })
  }

  // Work lights.
  for (const [x, z] of [[-60, -52], [0, -54], [60, -52], [-60, 52], [0, 54], [60, 52]] as const) kit.lamp(x, 70.4, z, WARM, 1)
  for (const [x, z] of [[-24, -14], [4, -14], [4, 14], [-24, 14]] as const) kit.lamp(x, 87.5, z, WARM, 0.9)
}
