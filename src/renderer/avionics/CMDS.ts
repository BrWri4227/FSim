import type { Vec3 } from '../types/common'
import type { FlareContact } from '../types/ir'
import { getTerrainHeightAtNED } from '../scene/TerrainHeight'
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

/** Seconds a typical flare burns; each one varies by up to {@link FLARE_BURN_SPREAD}. */
export const FLARE_BURN_SEC = 4.0
const FLARE_BURN_SPREAD = 0.12
/** The pellet lights once it is clear of the jet, then takes a moment to reach full heat. */
const FLARE_IGNITION_SEC = 0.07
const FLARE_RISE_SEC = 0.18

/** Dispenser location in body axes (m aft of CG, below the centreline). */
const DISPENSER_BODY_X_M = -2.8
const DISPENSER_BODY_Z_M = 0.85
const DISPENSER_HALF_SPACING_M = 0.35

/** Ejection direction in body axes: a little aft, outward (per side) and mostly down. */
const FLARE_EJECT_AFT = -0.25
const FLARE_EJECT_OUT = 0.62
const FLARE_EJECT_DOWN = 0.74
const FLARE_EJECTION_SPEED_MPS = 35
const CHAFF_EJECTION_SPEED_MPS = 20
/** Round-to-round scatter: fraction of the ejection speed, and of the direction. */
const EJECT_SPEED_SPREAD = 0.12
const EJECT_DIR_SPREAD = 0.1

const GRAVITY_MPS2 = 9.81
/** Quadratic drag, 1/m: a = -k·v². Gives a flare a terminal fall of ~29 m/s. */
const FLARE_DRAG_PER_M = 0.012
/** Foil has almost no mass for its area: a bundle at 250 m/s stops in some 50 m. */
export const CHAFF_DRAG_PER_M = 0.05
/** Linear drag on the last of the bundle's motion, 1/s. */
export const CHAFF_DRAG_PER_SEC = 1.0
/** Steady sink of a bloomed cloud, m/s. */
export const CHAFF_SINK_MPS = 1.0

interface LaunchState {
  positionNED: Vec3
  velocityNED: Vec3
  attitudeQuat: [number, number, number, number]
}

export interface DecoySpawn {
  positionNED: Vec3
  velocityNED: Vec3
}

/** Uniform in ±`spread`. */
const scatter = (spread: number): number => (Math.random() * 2 - 1) * spread

/** One cartridge leaving the dispenser on `side` (-1 left, +1 right) of the belly. */
function ejectFrom(state: LaunchState, side: number, speedMps: number): DecoySpawn {
  const { positionNED: pos, velocityNED: vel, attitudeQuat: q } = state
  const offset = quatRotateVec(q, [DISPENSER_BODY_X_M, side * DISPENSER_HALF_SPACING_M, DISPENSER_BODY_Z_M])
  const dir = quatRotateVec(q, [
    FLARE_EJECT_AFT + scatter(EJECT_DIR_SPREAD),
    side * FLARE_EJECT_OUT + scatter(EJECT_DIR_SPREAD),
    FLARE_EJECT_DOWN + scatter(EJECT_DIR_SPREAD),
  ])
  const speed = speedMps * (1 + scatter(EJECT_SPEED_SPREAD))
  return {
    positionNED: [pos[0] + offset[0], pos[1] + offset[1], pos[2] + offset[2]],
    velocityNED: [vel[0] + dir[0] * speed, vel[1] + dir[1] * speed, vel[2] + dir[2] * speed],
  }
}

/**
 * Spawn points and velocities for one flare pair: one from each side of the
 * rear fuselage, kicked down and outward in the jet's own axes, so a banked jet
 * throws them sideways and an inverted one throws them up. No two are alike.
 *
 * Shared by the player and the AI, so a bandit's flares are as good as yours.
 */
export function flarePairSpawns(state: LaunchState): DecoySpawn[] {
  return [-1, 1].map(side => ejectFrom(state, side, FLARE_EJECTION_SPEED_MPS))
}

/** Spawn point and velocity for one chaff bundle, from either side's dispenser. */
export function chaffSpawn(state: LaunchState): DecoySpawn {
  return ejectFrom(state, Math.random() < 0.5 ? -1 : 1, CHAFF_EJECTION_SPEED_MPS)
}

/** Radar cross-section of a fully bloomed chaff cloud, m². */
export const CHAFF_PEAK_RCS_M2 = 25
/** Seconds a chaff cloud persists before it disperses. */
export const CHAFF_LIFE_SEC = 6.0

/** Heat of a flare at `ageSec`: dark until clear of the jet, a sharp rise, then burn-down. */
export function flareHeatKW(ageSec: number, burnSec = FLARE_BURN_SEC): number {
  const lit = Math.min(1, Math.max(0, (ageSec - FLARE_IGNITION_SEC) / FLARE_RISE_SEC))
  return FLARE_PEAK_HEAT_KW * lit * Math.max(0, 1 - ageSec / burnSec)
}

/**
 * Advance one flare by `dt`: it brakes hard from the jet's speed, then arcs
 * down under gravity and burns out, on the ground if it gets that far.
 *
 * Shared by the local CMDS, remote players' replicated flares and a missile
 * chasing a flare it was seduced by, so all three see the same decoy.
 *
 * Returns false once the flare has burned out and should be dropped.
 */
export function advanceFlare(f: FlareContact, dt: number): boolean {
  f.ageSec += dt
  const [vn, ve, vd] = f.velocityNED
  const keep = 1 / (1 + FLARE_DRAG_PER_M * Math.hypot(vn, ve, vd) * dt)
  f.velocityNED = [vn * keep, ve * keep, (vd + GRAVITY_MPS2 * dt) * keep]
  f.positionNED = [
    f.positionNED[0] + f.velocityNED[0] * dt,
    f.positionNED[1] + f.velocityNED[1] * dt,
    f.positionNED[2] + f.velocityNED[2] * dt,
  ]
  // Sampled once: a flare only covers a hundred metres or so of ground.
  f.floorM ??= getTerrainHeightAtNED(f.positionNED)
  if (-f.positionNED[2] < f.floorM) {
    f.positionNED[2] = -f.floorM
    f.velocityNED = [0, 0, 0]
  }
  const burnSec = f.burnSec ?? FLARE_BURN_SEC
  f.heatSignatureKW = flareHeatKW(f.ageSec, burnSec)
  return f.ageSec <= burnSec
}

/** How far a bundle has opened, 0–1: the foil needs a moment in the airflow. */
const chaffBloom = (ageSec: number): number => Math.min(1, 0.3 + ageSec / 0.35)

/**
 * Advance one chaff cloud by `dt`: it stops almost at once, then hangs and
 * sinks slowly. Returns false once it has dispersed.
 */
export function advanceChaff(c: ChaffCloud, dt: number): boolean {
  c.ageSec += dt
  // Drag works against the air, and the settled cloud sinks through it steadily.
  const [vn, ve] = c.velocityNED
  const vd = c.velocityNED[2] - CHAFF_SINK_MPS
  const keep = Math.max(0, 1 - CHAFF_DRAG_PER_SEC * dt) / (1 + CHAFF_DRAG_PER_M * Math.hypot(vn, ve, vd) * dt)
  c.velocityNED = [vn * keep, ve * keep, vd * keep + CHAFF_SINK_MPS]
  c.positionNED = [
    c.positionNED[0] + c.velocityNED[0] * dt,
    c.positionNED[1] + c.velocityNED[1] * dt,
    c.positionNED[2] + c.velocityNED[2] * dt,
  ]
  c.rcsM2 = Math.max(0.5, CHAFF_PEAK_RCS_M2 * chaffBloom(c.ageSec) * (1 - c.ageSec / CHAFF_LIFE_SEC))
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
      heatSignatureKW: flareHeatKW(0),
      ageSec: 0,
      burnSec: FLARE_BURN_SEC * (1 + scatter(FLARE_BURN_SPREAD)),
    })
  }

  dispenseFlare(posNED: Vec3, velocityNED: Vec3 = [0, 0, 0]): void {
    if (this.flareCount <= 0 || this.flareTimer > 0) return
    this.flareCount--
    this.flareTimer = this.FLARE_COOLDOWN
    this.emitFlare(posNED, velocityNED)
  }

  dispenseFlarePair(spawns: readonly DecoySpawn[]): void {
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
  releaseFlarePair(spawns: readonly DecoySpawn[]): boolean {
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
      rcsM2: CHAFF_PEAK_RCS_M2 * chaffBloom(0),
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
