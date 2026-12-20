import type { InboundMissile } from '../entities/EntityManager'
import type { Vec3 } from '../types/common'

export function threatPicture(missiles: InboundMissile[], position: Vec3, velocity: Vec3) {
  const seen = new Set<string>()
  let first: InboundMissile | undefined
  let bestTime = Infinity
  let bestRange = Infinity
  for (const missile of missiles) {
    if (seen.has(missile.id)) continue
    seen.add(missile.id)
    const [n, e, d] = missile.positionNED
    const x = n - position[0], y = e - position[1], z = d - position[2]
    const range = Math.hypot(x, y, z)
    const closing = x * (velocity[0] - missile.velocityNED[0]) +
      y * (velocity[1] - missile.velocityNED[1]) + z * (velocity[2] - missile.velocityNED[2])
    const time = closing > 0 ? range * range / closing : Infinity
    if (!first || time < bestTime || (time === bestTime &&
        (range < bestRange || (range === bestRange && missile.id < first.id)))) {
      first = missile
      bestTime = time
      bestRange = range
    }
  }
  return { first, count: seen.size }
}
