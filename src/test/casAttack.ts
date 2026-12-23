/**
 * Real weapon releases on a CAS sortie: the trigger and the pickle button are
 * pressed, and the jet's own stations, seekers, bombs and rounds do the rest.
 * The test only places the jet, so this shows what a load can do with a good
 * aim, not that a pilot can get there.
 */
import type { GroundTarget } from '../renderer/entities/GroundTarget'
import type { MapPoint } from '../renderer/mission/cas/Brief'
import { BOMB_SPECS } from '../renderer/data/weapons/bombs'
import type { ControlInputs } from '../renderer/types/aircraft'
import type { Vec3 } from '../renderer/types/common'
import { quatRotateVec } from '../renderer/utils/MathUtils'
import { getTerrainHeightAtNED } from '../renderer/scene/TerrainHeight'
import { predictBombImpact } from '../renderer/weapons/BombBallistics'
import type { casSortie } from './casOpenField'
import { DT, settle } from './casSession'

type CasSortie = Awaited<ReturnType<typeof casSortie>>

/** Release height over the target and speed for a level, unguided drop. */
const DROP_HEIGHT_M = 400
const DROP_SPEED_MS = 150

export function attacker(s: CasSortie) {
  const controls = s.controls as Partial<ControlInputs>
  const left = (weaponId: string) => s.player.state.loadedStores
    .filter(store => store.weaponId === weaponId)
    .reduce((sum, store) => sum + store.remainingRounds, 0)

  /** One press of a button, over one tick of whatever `tick` flies. */
  const press = async (button: 'fireMissile' | 'cycleMissile', tick: () => Promise<void>) => {
    controls[button] = true
    await tick()
    controls[button] = false
  }
  const select = async (weaponId: string) => {
    for (let i = 0; i < 10 && s.player.getSelectedWeaponName() !== weaponId.toUpperCase(); i++) {
      await press('cycleMissile', () => s.fly(1))
    }
    if (s.player.getSelectedWeaponName() !== weaponId.toUpperCase()) throw new Error(`No ${weaponId} to select`)
  }
  const until = async (done: () => boolean, maxSec: number) => {
    for (let sec = 0; sec < maxSec && !done(); sec += 0.5) await s.flySec(0.5)
  }
  /** A release that the jet refused would otherwise look like a miss. */
  const spent = (weaponId: string, before: number) => {
    if (left(weaponId) !== before - 1) throw new Error(`${weaponId} did not come off`)
  }

  /** Point at `at` and launch a Maverick, without waiting for it to arrive. */
  const launch = async (weaponId: string, unit: GroundTarget, at: MapPoint = s.place(unit)) => {
    s.aim.at = at
    await select(weaponId)
    const before = left(weaponId)
    await press('fireMissile', () => s.fly(1))
    spent(weaponId, before)
  }

  /** Point at the unit and launch a Maverick at it. */
  const maverick = async (weaponId: string, unit: GroundTarget) => {
    await launch(weaponId, unit)
    await until(() => unit.state.destroyed, 12)
  }

  /**
   * Put the jet where this bomb falls onto the unit or point, and drop it: level
   * and northbound unless a dive or another heading is asked for.
   */
  const drop = async (
    weaponId: string, target: GroundTarget | MapPoint,
    { heightM = DROP_HEIGHT_M, diveDeg = 0, headingDeg = 0, wait = true } = {},
  ) => {
    await select(weaponId)
    const store = s.player.state.loadedStores.find(st => st.weaponId === weaponId && st.remainingRounds > 0)!
    const at = 'state' in target ? s.place(target) : target
    const height = getTerrainHeightAtNED([at.north, at.east, 0]) + heightM
    const heading = headingDeg * Math.PI / 180
    const dive = diveDeg * Math.PI / 180
    const along = [Math.cos(heading), Math.sin(heading)] as const
    const velocity: Vec3 = [
      DROP_SPEED_MS * Math.cos(dive) * along[0], DROP_SPEED_MS * Math.cos(dive) * along[1],
      DROP_SPEED_MS * Math.sin(dive),
    ]
    // Yawed to the heading, then pitched nose down.
    const [cy, sy] = [Math.cos(heading / 2), Math.sin(heading / 2)]
    const [cp, sp] = [Math.cos(-dive / 2), Math.sin(-dive / 2)]
    const q: [number, number, number, number] = [cy * cp, -sy * sp, cy * sp, sy * cp]
    const off = quatRotateVec(q, s.player.stationBodyM(store)!)
    const offAlong = off[0] * along[0] + off[1] * along[1]
    const offAcross = off[1] * along[0] - off[0] * along[1]
    let back = 1000
    // The station's sideways offset is taken out, so the bomb leaves from over the line through the target.
    const releaseAt = (): Vec3 => [
      at.north - (back - offAlong) * along[0], at.east - (back - offAlong) * along[1], -height + off[2],
    ]
    for (let i = 0; i < 6; i++) {
      const hit = predictBombImpact(BOMB_SPECS[weaponId]!, releaseAt(), velocity, getTerrainHeightAtNED)!
      back += (hit.impactNED[0] - at.north) * along[0] + (hit.impactNED[1] - at.east) * along[1]
    }
    // The jet moves one tick before the release.
    const position: Vec3 = [
      at.north - back * along[0] - velocity[0] * DT + offAcross * along[1],
      at.east - back * along[1] - velocity[1] * DT - offAcross * along[0],
      -height - velocity[2] * DT,
    ]
    Object.assign(s.player.state, {
      positionNED: position, velocityNED: velocity, attitudeQuat: q, onGround: false,
      sv: [...position, ...velocity, ...q, 0, 0, 0],
    })
    const before = left(weaponId)
    await press('fireMissile', async () => {
      s.flight.tick(DT)
      await settle()
    })
    spent(weaponId, before)
    if (wait) await until(() => s.player.bombs.outstandingCount === 0, 30)
  }

  /** Gun passes at the unit until it burns, or the passes run out. */
  const strafe = async (unit: GroundTarget, passes = 3) => {
    for (let i = 0; i < passes && !unit.state.destroyed; i++) {
      await s.burst(s.place(unit), 40)
      await s.flySec(2)
    }
  }

  return { launch, maverick, drop, strafe, left, select }
}
