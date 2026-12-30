import * as THREE from 'three'

/** Fan face seen down the intake: twisted blades round a pointed spinner, facing −Z. */
export function fanGeometry(r: number, blades: number): THREE.BufferGeometry {
  const pos: number[] = []
  const at = (rad: number, a: number, z: number) => [rad * Math.cos(a), rad * Math.sin(a), z]
  const step = Math.PI * 2 / blades
  for (let i = 0; i < blades; i++) {
    const a = i * step
    const p = at(0.14, a, 0), q = at(0.14, a + step * 0.9, 0.09), u = at(r, a + step * 0.35, 0), v = at(r, a + step * 1.15, 0.05)
    pos.push(...p, ...q, ...u, ...u, ...q, ...v)
  }
  const seg = 16, cone: [number, number][] = [[0.004, -0.26], [0.09, -0.14], [0.16, 0.02]]
  for (let j = 0; j < cone.length - 1; j++) for (let i = 0; i < seg; i++) {
    const a = i / seg * Math.PI * 2, c = (i + 1) / seg * Math.PI * 2
    const [r0, z0] = cone[j]!, [r1, z1] = cone[j + 1]!
    const p = at(r0, a, z0), q = at(r0, c, z0), u = at(r1, a, z1), v = at(r1, c, z1)
    pos.push(...p, ...u, ...q, ...q, ...u, ...v)
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  g.computeVertexNormals()
  return g
}
