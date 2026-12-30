/**
 * Other players' weapons as this game draws them. Nothing here does damage, warns
 * or reports an event: hits arrive in the combat batch.
 *
 * Gun rounds are drawn from the count each player's state carries. They are not
 * the shooter's own rounds, and once drawn they fly on by themselves.
 */
import type { Scene } from 'three'
import type { NetPlayerState } from '../../shared/network/MultiplayerTypes'
import { gauss } from '../battlefield/AirDefence'
import { defaultRng, type Rng } from '../combat/rng'
import { dragCoefficient, stepProjectile } from '../physics/Ballistics'
import { ExplosionManager, impactSurface } from '../scene/ExplosionEffect'
import { RoundRenderer } from '../scene/RoundRenderer'
import { structureHit } from '../scene/StructureColliders'
import { getTerrainHeightAtNED } from '../scene/TerrainHeight'
import type { AircraftSpec, GunSpec } from '../types/aircraft'
import type { Vec3 } from '../types/common'
import { nedToThree, quatRotateVec, v3add, v3scale, v3sub } from '../utils/MathUtils'
import { DIM_ROUND_GAIN, gunImpactFamily, GunSystem, ROUND_STREAK_M, roundStyle, TRACER_EVERY } from '../weapons/GunSystem'

/** Most rounds one state can add: a stall must not end in a burst nobody fired. */
const MAX_ROUNDS_PER_STATE = 20
/** Most rounds held, all players together; a new one takes the oldest's place. */
const MAX_ROUNDS = 512
/** A round's life, as for the shooter's own (s). */
const ROUND_LIFE_SEC = 5
/** Rounds are spread over the time since the last state, but no more than this (s). */
const MAX_SPREAD_SEC = 0.25

type GunState = Pick<NetPlayerState, 'positionNED' | 'velocityNED' | 'attitudeQuat' | 'gunRounds'>

interface Round {
  playerId: string
  gun: GunSpec
  positionNED: Vec3
  velocityNED: Vec3
  ageSec: number
  tracer: boolean
  dragK: number
  /** Time until it leaves the gun; below zero it is already on its way. */
  waitSec: number
}

/** The last count from a player, and the state it came in. */
interface Baseline {
  count: number
  state: GunState
  sinceSec: number
}

/** Rounds to draw for a count. A first or a lower one, as after a rearm, is only a new baseline. */
export function roundsToDraw(last: number | undefined, count: number): number {
  return last === undefined || count < last ? 0 : Math.min(count - last, MAX_ROUNDS_PER_STATE)
}

export class RemoteOrdnance {
  private readonly baselines = new Map<string, Baseline>()
  /** Oldest first, those still to leave the gun included. */
  private readonly rounds: Round[] = []
  private readonly explosions: ExplosionManager
  /** One for each width of streak. */
  private readonly renderers = new Map<number, RoundRenderer>()

  constructor(private readonly scene: Scene, private readonly rng: Rng = defaultRng) {
    this.explosions = new ExplosionManager(scene)
  }

  /**
   * Take a player's latest state; the same one again changes nothing. `delaySec`
   * is how far in the past his jet is drawn: his rounds wait as long, so that they
   * leave the jet on screen and not the air ahead of it.
   */
  gunState(playerId: string, spec: AircraftSpec, state: GunState, delaySec = 0): void {
    const count = state.gunRounds
    const last = this.baselines.get(playerId)
    if (count === undefined || last?.state === state) return
    this.baselines.set(playerId, { count, state, sinceSec: 0 })
    const due = roundsToDraw(last?.count, count)
    if (!last || !due || !spec.gunSpec) return
    const spreadSec = Math.min(last.sinceSec, MAX_SPREAD_SEC)
    for (let i = due - 1; i >= 0; i--) {
      this.fire(playerId, spec, spec.gunSpec, state, count - 1 - i, spreadSec * i / due, delaySec)
    }
  }

  update(dtSec: number): void {
    for (const baseline of this.baselines.values()) baseline.sinceSec += dtSec
    for (let i = this.rounds.length - 1; i >= 0; i--) {
      const r = this.rounds[i]!
      const flownSec = dtSec - r.waitSec
      r.waitSec = Math.max(0, -flownSec)
      if (flownSec > 0 && this.step(r, flownSec)) this.rounds.splice(i, 1)
    }
  }

  /** Gun rounds in the air. */
  getRounds(): readonly Readonly<Round>[] {
    return this.rounds.filter(r => r.ageSec > 0)
  }

  /** Redraw the tracers. Call once per rendered frame. */
  updateMeshes(): void {
    for (const renderer of this.renderers.values()) renderer.begin()
    for (const r of this.getRounds()) {
      // No longer than it has flown, or it would reach back through the jet.
      const lengthM = Math.min(ROUND_STREAK_M, r.gun.muzzleVelocityMS * r.ageSec)
      this.rendererFor(r.gun).push(r.positionNED, r.velocityNED, lengthM, r.tracer ? 1 : DIM_ROUND_GAIN)
    }
    for (const renderer of this.renderers.values()) renderer.end()
  }

  /** He has left: his rounds go, and his next count is a first one. */
  removePlayer(playerId: string): void {
    this.baselines.delete(playerId)
    for (let i = this.rounds.length - 1; i >= 0; i--) {
      if (this.rounds[i]!.playerId === playerId) this.rounds.splice(i, 1)
    }
  }

  clear(): void {
    this.baselines.clear()
    this.rounds.length = 0
  }

  dispose(): void {
    this.clear()
    for (const renderer of this.renderers.values()) renderer.dispose()
    this.renderers.clear()
  }

  /** Round number `index` of the magazine, which left the gun `lagSec` before `state`. */
  private fire(
    playerId: string, spec: AircraftSpec, gun: GunSpec, state: GunState, index: number, lagSec: number, delaySec: number,
  ): void {
    const spread = (gun.dispersionMrad ?? 0) / 1000
    const forward = quatRotateVec(state.attitudeQuat, [1, gauss(this.rng) * spread, gauss(this.rng) * spread])
    const offset = quatRotateVec(state.attitudeQuat, spec.gunMuzzleBodyM ?? GunSystem.DEFAULT_MUZZLE_BODY_M)
    if (this.rounds.length >= MAX_ROUNDS) this.rounds.shift()
    this.rounds.push({
      playerId,
      gun,
      positionNED: v3sub(v3add(state.positionNED, offset), v3scale(state.velocityNED, lagSec)),
      velocityNED: v3add(state.velocityNED, v3scale(forward, gun.muzzleVelocityMS)),
      ageSec: 0,
      tracer: index % TRACER_EVERY === 0,
      dragK: dragCoefficient(gun),
      waitSec: delaySec - lagSec,
    })
  }

  /** Fly a round on. True once it is over. */
  private step(r: Round, dtSec: number): boolean {
    const from = r.positionNED
    const next = stepProjectile(from, r.velocityNED, r.dragK, dtSec)
    const wall = structureHit(from, next.positionNED)
    r.positionNED = wall ? wall.pointNED : next.positionNED
    r.velocityNED = next.velocityNED
    r.ageSec += dtSec
    if (r.ageSec > ROUND_LIFE_SEC) return true
    const [north, east, down] = r.positionNED
    const height = getTerrainHeightAtNED(r.positionNED)
    if (!wall && -down > height) return false
    this.explosions.spawn(
      nedToThree([north, east, wall ? down : -height]), gunImpactFamily(r.gun), wall ? 'skin' : impactSurface(north, east),
    )
    return true
  }

  private rendererFor(gun: GunSpec): RoundRenderer {
    const style = roundStyle(gun)
    let renderer = this.renderers.get(style.radiusM)
    if (!renderer) {
      renderer = new RoundRenderer(this.scene, { capacity: MAX_ROUNDS, ...style })
      this.renderers.set(style.radiusM, renderer)
    }
    return renderer
  }
}
