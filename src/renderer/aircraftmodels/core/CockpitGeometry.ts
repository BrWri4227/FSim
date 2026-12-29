import * as THREE from 'three'

/**
 * Skin a run of cross-sections. Every ring has the same number of points; `u`
 * runs along the rings and `v` round each one.
 */
export function loft(rings: readonly THREE.Vector3[][]): THREE.BufferGeometry {
  const n = rings[0]!.length
  const position: number[] = [], uv: number[] = [], index: number[] = []
  rings.forEach((ring, i) => ring.forEach((p, j) => {
    position.push(p.x, p.y, p.z)
    uv.push(i / (rings.length - 1), j / (n - 1))
    if (i === 0 || j === 0) return
    const a = (i - 1) * n + j - 1, b = a + 1, c = i * n + j - 1, d = c + 1
    index.push(a, c, b, b, c, d)
  }))
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(position, 3))
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2))
  g.setIndex(index)
  g.computeVertexNormals()
  return g
}

/**
 * A flat metal strip following `points`, `width` across and `thick` deep. The
 * width runs along `across` as nearly as the path allows, so a canopy bow stays
 * edge-on to the pilot instead of twisting like a round tube.
 */
export function strip(points: readonly THREE.Vector3[], width: number, thick: number, across: THREE.Vector3): THREE.BufferGeometry {
  const w = width / 2, t = thick / 2, c = Math.min(w, t) * 0.5
  const profile = [[w, t - c], [w - c, t], [c - w, t], [-w, t - c], [-w, c - t], [c - w, -t], [w - c, -t], [w, c - t], [w, t - c]] as const
  const rings = points.map((p, i) => {
    const along = points[Math.min(i + 1, points.length - 1)]!.clone().sub(points[Math.max(i - 1, 0)]!).normalize()
    const out = new THREE.Vector3().crossVectors(along, across).normalize()
    const side = new THREE.Vector3().crossVectors(out, along).normalize()
    return profile.map(([a, b]) => p.clone().addScaledVector(side, a).addScaledVector(out, b))
  })
  // Flat facets: a rounded shade across the corners would make it a tube again.
  const g = loft(rings).toNonIndexed()
  g.computeVertexNormals()
  return g
}

/** Half-ellipse arch in the XY plane from (halfWidth, footY) over the top and back down. `rake` leans the crown aft. */
export function arch(z: number, halfWidth: number, footY: number, height: number, rake: number, steps = 36): THREE.Vector3[] {
  return Array.from({ length: steps + 1 }, (_, i) => {
    const a = Math.PI * i / steps
    return new THREE.Vector3(halfWidth * Math.cos(a), footY + height * Math.sin(a) ** 0.85, z + rake * Math.sin(a))
  })
}

/** Straight-line lookup in a table of [z, value] pairs sorted by z. */
export function lerpTable(table: readonly (readonly [number, number])[], z: number): number {
  const first = table[0]!
  if (z <= first[0]) return first[1]
  for (let i = 1; i < table.length; i++) {
    const [z1, v1] = table[i]!, [z0, v0] = table[i - 1]!
    if (z <= z1) {
      const t = (z - z0) / (z1 - z0)
      return v0 + (v1 - v0) * t * t * (3 - 2 * t)
    }
  }
  return table[table.length - 1]![1]
}
