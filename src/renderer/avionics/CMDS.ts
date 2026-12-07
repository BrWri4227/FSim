import type { Vec3 } from '../types/common'
import type { FlareContact } from '../types/ir'
import { quatRotateVec } from '../utils/MathUtils'

export interface ChaffCloud {
  positionNED: Vec3
  velocityNED: Vec3
  rcsM2: number
  ageSec: number
}

/**
 * Radiated power of a fresh decoy flare, in the same arbitrary units as
 * `AircraftSpec.heatSignatureBaseKW`.
 *
 * A flare has to comfortably outshine a tailpipe or it is not a decoy. At the
 * old 60 it was dimmer than most of the roster seen from behind (an Su-27 in
 * afterburner reads ~300 at tail aspect), so `evaluateFlareSeduction`'s
 * brightness gate could never pass in the exact geometry flares exist for. The
 * gate now only screens out flares that have burned down; which seeker is
 * fooled is decided by its `flareRejectionCapability`, which is what that field
 * is for and what differentiates an R-73 from an AIM-9X.
 */
export const FLARE_PEAK_HEAT_KW = 400

/** Seconds a flare burns before it is no longer competitive with the target. */
export const FLARE_BURN_SEC = 4.0

/** Dispenser location in body axes (m aft of CG, below the centreline). */
const FLARE_DISPENSER_BODY_X_M = -2.8
const FLARE_DISPENSER_BODY_Z_M = 0.85
const FLARE_PAIR_SPACING_M = 0.7
const FLARE_EJECTION_SPEED_MPS = 35

/**
 * Spawn points and velocities for one flare pair: one from each side of the
 * rear fuselage, ejected 120° apart so the pair separates from the jet.
 *
 * Shared by the player and the AI. The AI used to drop a single flare at a
 * fixed north offset with no sideways ejection, so its decoys sat closer to
 * the jet than the player's and AI flares were measurably weaker.
 */
export function flarePairSpawns(state: {
  positionNED: Vec3
  velocityNED: Vec3
  attitudeQuat: [number, number, number, number]
}): { positionNED: Vec3; velocityNED: Vec3 }[] {
  const half = FLARE_PAIR_SPACING_M * 0.5
  const { positionNED: pos, velocityNED: vel, attitudeQuat: q } = state
  return [-1, 1].map(side => {
    const offset = quatRotateVec(q, [FLARE_DISPENSER_BODY_X_M, side * half, FLARE_DISPENSER_BODY_Z_M])
    const eject = quatRotateVec(q, [-0.5, side * 0.8660254, 0])
    return {
      positionNED: [pos[0] + offset[0], pos[1] + offset[1], pos[2] + offset[2]] as Vec3,
      velocityNED: [
        vel[0] + eject[0] * FLARE_EJECTION_SPEED_MPS,
        vel[1] + eject[1] * FLARE_EJECTION_SPEED_MPS,
        vel[2] + eject[2] * FLARE_EJECTION_SPEED_MPS,
      ] as Vec3,
    }
  })
}

/** Radar cross-section of a freshly bloomed chaff cloud, m². */
export const CHAFF_PEAK_RCS_M2 = 25
/** Seconds a chaff cloud persists before it disperses. */
export const CHAFF_LIFE_SEC = 6.0

/**
 * Advance one flare by `dt`: high-drag deceleration, a slow fall, and burn-down.
 *
 * Shared by the local CMDS, remote players' replicated flares and a missile
 * chasing a flare it was seduced by, so all three see the same decoy. Remote
 * flares used to carry their own copy of this with a peak heat of 60 against
 * the local 400, which made a human opponent's flares nearly useless.
 *
 * Returns false once the flare has burned out and should be dropped.
 */
export function advanceFlare(f: FlareContact, dt: number): boolean {
  f.ageSec += dt
  const drag = Math.max(0, 1 - dt * 1.8)
  f.velocityNED = [
    f.velocityNED[0] * drag,
    f.velocityNED[1] * drag,
    f.velocityNED[2] + dt * 3.5,
  ]
  f.positionNED = [
    f.positionNED[0] + f.velocityNED[0] * dt,
    f.positionNED[1] + f.velocityNED[1] * dt,
    f.positionNED[2] + f.velocityNED[2] * dt,
  ]
  f.heatSignatureKW = Math.max(0, FLARE_PEAK_HEAT_KW * (1 - f.ageSec / FLARE_BURN_SEC))
  return f.ageSec <= FLARE_BURN_SEC
}

/** Advance one chaff cloud by `dt`. Returns false once it has dispersed. */
export function advanceChaff(c: ChaffCloud, dt: number): boolean {
  c.ageSec += dt
  // Chaff cloud slows down and settles while dispersing.
  c.velocityNED = [
    c.velocityNED[0] * (1 - dt * 0.9),
    c.velocityNED[1] * (1 - dt * 0.9),
    c.velocityNED[2] + dt * 2.0,
  ]
  c.positionNED = [
    c.positionNED[0] + c.velocityNED[0] * dt,
    c.positionNED[1] + c.velocityNED[1] * dt,
    c.positionNED[2] + c.velocityNED[2] * dt,
  ]
  c.rcsM2 = Math.max(0.5, CHAFF_PEAK_RCS_M2 * (1 - c.ageSec / CHAFF_LIFE_SEC))
  return c.ageSec <= CHAFF_LIFE_SEC
}

export class CMDS {
  private readonly MAX_FLARES: number
  private readonly MAX_CHAFF: number
  flareCount: number
  chaffCount: number
  flares: FlareContact[] = []
  chaffClouds: ChaffCloud[] = []
  private flareTimer = 0
  private chaffTimer = 0
  private readonly FLARE_COOLDOWN = 0.5
  private readonly CHAFF_COOLDOWN = 0.25

  constructor(maxFlares = 120, maxChaff = 120) {
    this.MAX_FLARES = maxFlares
    this.MAX_CHAFF  = maxChaff
    this.flareCount = maxFlares
    this.chaffCount = maxChaff
  }

  private emitFlare(posNED: Vec3, velocityNED: Vec3): void {
    this.flares.push({
      positionNED: [...posNED] as Vec3,
      velocityNED: [...velocityNED] as Vec3,
      heatSignatureKW: FLARE_PEAK_HEAT_KW,
      ageSec: 0
    })
  }

  dispenseFlare(posNED: Vec3, velocityNED: Vec3 = [0, 0, 0]): void {
    if (this.flareCount <= 0 || this.flareTimer > 0) return
    this.flareCount--
    this.flareTimer = this.FLARE_COOLDOWN
    this.emitFlare(posNED, velocityNED)
  }

  dispenseFlarePair(spawns: readonly { positionNED: Vec3; velocityNED: Vec3 }[]): void {
    if (this.flareTimer > 0 || this.flareCount < 2 || spawns.length < 2) return
    this.flareCount -= 2
    this.flareTimer = this.FLARE_COOLDOWN
    this.emitFlare(spawns[0]!.positionNED, spawns[0]!.velocityNED)
    this.emitFlare(spawns[1]!.positionNED, spawns[1]!.velocityNED)
  }

  /**
   * Release a flare pair on a program's schedule. Unlike `dispenseFlarePair`
   * this ignores the manual cooldown — the program's own interval is the
   * spacing — and only checks stock. Returns false when the dispenser is empty.
   */
  releaseFlarePair(spawns: readonly { positionNED: Vec3; velocityNED: Vec3 }[]): boolean {
    if (this.flareCount < 2 || spawns.length < 2) return false
    this.flareCount -= 2
    this.emitFlare(spawns[0]!.positionNED, spawns[0]!.velocityNED)
    this.emitFlare(spawns[1]!.positionNED, spawns[1]!.velocityNED)
    return true
  }

  /** Programmed chaff release; see `releaseFlarePair`. Returns false when empty. */
  releaseChaff(posNED: Vec3, velocityNED: Vec3 = [0, 0, 0]): boolean {
    if (this.chaffCount <= 0) return false
    this.chaffCount--
    this.emitChaff(posNED, velocityNED)
    return true
  }

  dispenseChaff(posNED: Vec3, velocityNED: Vec3 = [0, 0, 0]): void {
    if (this.chaffCount <= 0 || this.chaffTimer > 0) return
    this.chaffCount--
    this.chaffTimer = this.CHAFF_COOLDOWN
    this.emitChaff(posNED, velocityNED)
  }

  private emitChaff(posNED: Vec3, velocityNED: Vec3): void {
    this.chaffClouds.push({
      positionNED: [...posNED] as Vec3,
      velocityNED: [...velocityNED] as Vec3,
      rcsM2: CHAFF_PEAK_RCS_M2, // Dense dipole cloud appears as a very large radar return.
      ageSec: 0,
    })
  }

  update(dt: number): void {
    if (this.flareTimer > 0) this.flareTimer -= dt
    if (this.chaffTimer > 0) this.chaffTimer -= dt
    for (let i = this.flares.length - 1; i >= 0; i--) {
      if (!advanceFlare(this.flares[i]!, dt)) this.flares.splice(i, 1)
    }
    for (let i = this.chaffClouds.length - 1; i >= 0; i--) {
      if (!advanceChaff(this.chaffClouds[i]!, dt)) this.chaffClouds.splice(i, 1)
    }
  }

  getActiveFlares(): readonly FlareContact[] {
    return this.flares
  }

  getActiveChaffClouds(): readonly ChaffCloud[] {
    return this.chaffClouds
  }

  reloadCountermeasures(): void {
    this.flareCount = this.MAX_FLARES
    this.chaffCount = this.MAX_CHAFF
    this.flares.length = 0
    this.chaffClouds.length = 0
    this.flareTimer = 0
    this.chaffTimer = 0
  }
}
