/**
 * Other players' weapons as this game draws them. Nothing here does damage, warns
 * or reports an event: hits arrive in the combat batch.
 *
 * Gun rounds are drawn from the count each player's state carries. They are not
 * the shooter's own rounds, and once drawn they fly on by themselves.
 *
 * Bombs and rockets come one by one in `weapon-fx`. A copy flies from where the
 * store left its jet and is only a store in the air: the burst is drawn where and
 * when the shooter's game reports it, whether or not the copy has landed.
 */
import type { Scene } from 'three'
import type { NetPlayerState, NetWeaponFx, NetWeaponRelease } from '../../shared/network/MultiplayerTypes'
import { gauss } from '../battlefield/AirDefence'
import { defaultRng, type Rng } from '../combat/rng'
import { BOMB_SPECS } from '../data/weapons/bombs'
import { ROCKET_SPECS } from '../data/weapons/rockets'
import { dragCoefficient, stepProjectile } from '../physics/Ballistics'
import { ExplosionManager, impactSurface } from '../scene/ExplosionEffect'
import { RoundRenderer } from '../scene/RoundRenderer'
import { structureHit } from '../scene/StructureColliders'
import { getTerrainHeightAtNED } from '../scene/TerrainHeight'
import type { AircraftSpec, GunSpec } from '../types/aircraft'
import type { Vec3 } from '../types/common'
import { nedToThree, quatRotateVec, v3add, v3scale, v3sub } from '../utils/MathUtils'
import { BombSystem } from '../weapons/BombSystem'
import { DIM_ROUND_GAIN, gunImpactFamily, GunSystem, ROUND_STREAK_M, roundStyle, TRACER_EVERY } from '../weapons/GunSystem'
import { RocketSystem } from '../weapons/RocketSystem'

/** Most rounds one state can add: a stall must not end in a burst nobody fired. */
const MAX_ROUNDS_PER_STATE = 20
/** Most rounds held, all players together; a new one takes the oldest's place. */
const MAX_ROUNDS = 512
/** A round's life, as for the shooter's own (s). */
const ROUND_LIFE_SEC = 5
/** Rounds are spread over the time since the last state, but no more than this (s). */
const MAX_SPREAD_SEC = 0.25
/** Most bombs and rockets held for a player; a new one takes the oldest's place. */
const MAX_STORES = 64
/** How many of a player's last impacts are remembered, to know a late release by. */
const MAX_LANDED = 64
/** An impact this far above the ground was on a structure (m): well over what rounding can add. */
const WALL_HEIGHT_M = 0.5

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

/** A bomb or a rocket another player has released, until its burst is drawn. */
interface Store {
  playerId: string
  release: NetWeaponRelease
  /** How far in the past its jet was drawn when it left: its burst waits as long. */
  delaySec: number
  /** Time until its copy leaves the jet on screen; below zero it is already on its way. */
  waitSec: number
  launched: boolean
  /** Since it left in its shooter's game, which its fuze goes by. */
  sinceSec: number
}

/** A reported impact, waiting to be drawn. */
interface Burst {
  playerId: string
  key: string
  weaponId: string
  positionNED: Vec3
  armed: boolean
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

/** Two players' release ids can be the same. */
const storeKey = (playerId: string, id: string): string => `${playerId}|${id}`

/** Missiles come with the player's state instead. */
const isFlown = (weaponId: string): boolean => weaponId in BOMB_SPECS || weaponId in ROCKET_SPECS

export class RemoteOrdnance {
  private readonly baselines = new Map<string, Baseline>()
  /** Oldest first, those still to leave the gun included. */
  private readonly rounds: Round[] = []
  /** By player and release id together, oldest first. */
  private readonly stores = new Map<string, Store>()
  private readonly bursts: Burst[] = []
  /** Each player's last impacts by release id, oldest first. */
  private readonly landed = new Map<string, Set<string>>()
  /** These fly the copies; made for the first one. They have no targets and nobody listening. */
  private systems: { bombs: BombSystem; rockets: RocketSystem } | null = null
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

  /**
   * Take a player's bombs and rockets. `delaySec` is how far in the past his jet
   * is drawn: they leave it, and burst, as much later.
   */
  weaponFx(playerId: string, { release = [], impact = [] }: NetWeaponFx, delaySec = 0): void {
    let landed = this.landed.get(playerId)
    if (!landed) this.landed.set(playerId, landed = new Set())
    for (const r of release) {
      const key = storeKey(playerId, r.id)
      if (!isFlown(r.weaponId) || landed.has(r.id) || this.stores.has(key)) continue
      const own = [...this.stores].filter(([, s]) => s.playerId === playerId)
      if (own.length >= MAX_STORES) this.dropStore(own[0]![0])
      const ageSec = r.ageSec ?? 0
      this.stores.set(key, { playerId, release: r, delaySec, waitSec: delaySec - ageSec, launched: false, sinceSec: ageSec })
    }
    for (const { id, weaponId, positionNED, ageSec = 0 } of impact) {
      if (!isFlown(weaponId) || landed.has(id)) continue
      landed.add(id)
      if (landed.size > MAX_LANDED) landed.delete(landed.values().next().value!)
      const key = storeKey(playerId, id)
      const store = this.stores.get(key)
      this.bursts.push({
        playerId, key, weaponId, positionNED,
        // By the messages' own times: the copy may have landed a little early or late.
        armed: !store || store.sinceSec - ageSec >= (BOMB_SPECS[weaponId]?.armingSec ?? 0),
        waitSec: (store?.delaySec ?? delaySec) - ageSec,
      })
    }
  }

  update(dtSec: number): void {
    this.updateStores(dtSec)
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

  /** Bombs and rockets in the air. */
  getCopies(): readonly { releaseId: string; positionNED: Vec3; velocityNED: Vec3 }[] {
    return this.systems ? [...this.systems.bombs.getBombs(), ...this.systems.rockets.getRockets()] : []
  }

  /** Redraw the tracers, the bombs and the rockets. Call once per rendered frame. */
  updateMeshes(): void {
    this.systems?.bombs.updateMeshes()
    this.systems?.rockets.updateMeshes()
    for (const renderer of this.renderers.values()) renderer.begin()
    for (const r of this.getRounds()) {
      // No longer than it has flown, or it would reach back through the jet.
      const lengthM = Math.min(ROUND_STREAK_M, r.gun.muzzleVelocityMS * r.ageSec)
      this.rendererFor(r.gun).push(r.positionNED, r.velocityNED, lengthM, r.tracer ? 1 : DIM_ROUND_GAIN)
    }
    for (const renderer of this.renderers.values()) renderer.end()
  }

  /** He has left: his weapons go, and his next count is a first one. */
  removePlayer(playerId: string): void {
    this.baselines.delete(playerId)
    for (let i = this.rounds.length - 1; i >= 0; i--) {
      if (this.rounds[i]!.playerId === playerId) this.rounds.splice(i, 1)
    }
    this.landed.delete(playerId)
    for (const [key, store] of this.stores) if (store.playerId === playerId) this.dropStore(key)
    for (let i = this.bursts.length - 1; i >= 0; i--) {
      if (this.bursts[i]!.playerId === playerId) this.bursts.splice(i, 1)
    }
    this.systems?.rockets.removeMarks(playerId)
  }

  clear(): void {
    this.baselines.clear()
    this.rounds.length = 0
    this.stores.clear()
    this.bursts.length = 0
    this.landed.clear()
    this.systems?.bombs.clear()
    this.systems?.rockets.clear()
  }

  dispose(): void {
    this.clear()
    for (const renderer of this.renderers.values()) renderer.dispose()
    this.renderers.clear()
    this.systems?.bombs.dispose()
    this.systems?.rockets.dispose()
    this.systems = null
  }

  private flying(): { bombs: BombSystem; rockets: RocketSystem } {
    return this.systems ??= { bombs: new BombSystem(this.scene), rockets: new RocketSystem(this.scene) }
  }

  private updateStores(dtSec: number): void {
    this.systems?.bombs.update(dtSec, [])
    this.systems?.rockets.update(dtSec, [])
    for (const [key, store] of this.stores) {
      store.sinceSec += dtSec
      store.waitSec -= dtSec
      if (!store.launched && store.waitSec <= 0) this.launch(key, store)
    }
    for (let i = 0; i < this.bursts.length; i++) {
      const burst = this.bursts[i]!
      burst.waitSec -= dtSec
      if (burst.waitSec > 0) continue
      this.bursts.splice(i--, 1)
      this.dropStore(burst.key)
      this.drawBurst(burst)
    }
  }

  private launch(key: string, store: Store): void {
    store.launched = true
    const { weaponId, positionNED, velocityNED, aimNED } = store.release
    // On from where it left by the time it is late, or it would start behind the jet.
    const from = v3add(positionNED, v3scale(velocityNED, -store.waitSec))
    const bomb = BOMB_SPECS[weaponId]
    if (bomb) this.flying().bombs.launchCopy(bomb, key, from, velocityNED, aimNED)
    else this.flying().rockets.launchCopy(ROCKET_SPECS[weaponId]!, key, from, velocityNED)
  }

  /** The burst the shooter's own game draws, at the point it reported. */
  private drawBurst({ playerId, weaponId, positionNED, armed }: Burst): void {
    const wall = -positionNED[2] > getTerrainHeightAtNED(positionNED) + WALL_HEIGHT_M
    if (BOMB_SPECS[weaponId]) this.flying().bombs.burst(positionNED, armed, wall)
    else this.flying().rockets.burst(ROCKET_SPECS[weaponId]!, positionNED, wall, playerId)
  }

  private dropStore(key: string): void {
    this.stores.delete(key)
    this.systems?.bombs.removeCopy(key)
    this.systems?.rockets.removeCopy(key)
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
