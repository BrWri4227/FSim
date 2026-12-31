import * as THREE from 'three'
import type { AircraftSpec } from '../types/aircraft'
import type { LoadedStore } from '../types/weapons'
import type { Vec3 } from '../types/common'
import type { FlareContact } from '../types/ir'
import type { ChaffCloud } from '../avionics/CMDS'
import { AIAircraft, type AIBehavior, type AISide } from '../ai/AIAircraft'
import { runAIBrain } from '../ai/AIBrain'
import type { AISkill } from '../types/mission'
import type { MissileThreat } from '../ai/behaviors/EvadeMissile'
import { WVR_MERGE_RANGE_M } from '../ai/behaviors/WVREngage'
import { MIN_FIRE_INTERVAL_S } from '../ai/behaviors/BVREngage'
import { MissileSystem } from '../weapons/MissileSystem'
import { getMissileSpec } from '../data/weapons/catalog'
import type { Aircraft } from './Aircraft'
import type { PlayerAircraft } from './PlayerAircraft'
import type { AircraftState } from '../types/aircraft'
import { NetworkAircraft } from './NetworkAircraft'
import type { PoseVisitor } from '../scene/DrawPoses'
import type { ShotSide, ShotVisitor } from '../mission/ReplayShots'
import { JettisonedStores } from '../scene/JettisonedStores'
import { getAircraftExplosions } from '../scene/AircraftExplosion'
import { getAGLM } from '../scene/Terrain'
import { isAirframeLost } from '../types/damage'
import { nedToThree, nedQuatToThree, MESH_BIAS_QUAT } from '../utils/MathUtils'
import { GroundTarget } from './GroundTarget'
import { AirDefence, type AirTarget } from '../battlefield/AirDefence'
import { RemoteGroundFire } from '../network/RemoteGroundFire'
import { RemoteOrdnance } from '../network/RemoteOrdnance'
import type { NetGroundAmmo, NetGroundFire, NetWeaponFx } from '../network/MultiplayerTypes'
import {
  MAX_NET_GROUND_AMMO, MAX_NET_GROUND_BURSTS, MAX_NET_GROUND_MISSILES, MAX_NET_GROUND_TRACKS,
} from '../../shared/network/validation'
import { GroundWrecks, WRECK_BURN_SEC, type GroundWreck } from '../scene/GroundWrecks'
import type { GroundTargetSpec, GroundTeam } from '../types/groundTarget'
import type { DamageZone, GroundDelta, HitEvent, NetPlayerState, Team } from '../network/MultiplayerTypes'
import type { GroundDamageKind } from '../combat/DamageTable'
import { DEFAULT_TEAM, opposingTeam } from '../network/MultiplayerTypes'
import { CombatEventBus } from '../combat/CombatEventBus'
import type { CombatEvent, CombatEventDraft, ExtraHit, WeaponClass } from '../combat/CombatEvents'

/** Horizontal distance beyond which AI physics/behaviour updates are skipped. */
const AI_SIM_CULL_RANGE_M = 80_000
/** Horizontal distance beyond which AI meshes are hidden. */
const AI_MESH_CULL_RANGE_M = 120_000
/**
 * A bandit only switches to a different pilot when that pilot is this much
 * closer than its current target — enough hysteresis that two pilots at
 * similar range do not have it reversing its turn every tick.
 */
const TARGET_SWITCH_RATIO = 0.7
/**
 * How long a hit keeps its shooter responsible for a kill, in sim seconds.
 * Matches FlightSession's multiplayer window: long enough to cover a mortally
 * damaged bandit spiralling in, short enough that terrain keeps its own kills.
 */
const KILL_CREDIT_WINDOW_SEC = 10
/**
 * Wingman target sorting: a bandit someone else on our side is already on
 * scores as this much further away, so a second shooter takes a different
 * bandit when there is one, and doubles up only when there is not.
 */
const WINGMAN_TAKEN_PENALTY = 2.5
/** A bandit that is fighting this wingman scores as this much closer: defend first. */
const WINGMAN_THREAT_BONUS = 0.6
/** Callsigns for wingmen in spawn order; the player is One. */
const WINGMAN_CALLSIGNS = ['Two', 'Three', 'Four'] as const
/** Shooter id the player's own weapons report hits under. */
export const LOCAL_PLAYER_SOURCE_ID = 'player'
/** The weapon a server-confirmed ground loss is put down to. */
const GROUND_WEAPON_CLASS: Readonly<Record<GroundDamageKind, WeaponClass>> = {
  GUN_HEI: 'GUN', GUN_API: 'GUN', AAM_FRAG: 'MISSILE', AGM: 'MISSILE', BOMB: 'BOMB', CLUSTER: 'BOMB', ROCKET: 'ROCKET',
}

/**
 * An active missile closing on a watched entity. Locally simulated missiles
 * carry their `spec`, so the seeker type is known; replicated remote missiles
 * do not.
 */
export interface InboundMissile {
  id: string
  positionNED: [number, number, number]
  velocityNED: [number, number, number]
  spec?: { category: string }
}

/** Missiles still flying after the aircraft that launched them was destroyed. */
interface OrphanMissiles {
  system: MissileSystem
  /** Launcher's last state — only read for launch, which an orphan never does. */
  lastState: AircraftState
  side: AISide
}

export class EntityManager {
  private enemies: AIAircraft[] = []
  private wingmen: AIAircraft[] = []
  /** Wingmen spawned this session, lost ones included, so callsigns are not reused. */
  private wingmenSpawned = 0
  private remotePlayers = new Map<string, NetworkAircraft>()
  /** The other pilots' jets. */
  getRemotePlayers(): NetworkAircraft[] { return [...this.remotePlayers.values()] }
  private groundTargets: GroundTarget[] = []
  private scene: THREE.Scene
  private player: PlayerAircraft
  /** Separate missile system used exclusively for debug-spawned inbound missiles */
  private debugMissiles: MissileSystem
  /** Missile system used by SAM ground-launchers to engage pilots. */
  private samMissiles: MissileSystem
  /** Ground air defence, stepped after the ground units; in a session only on the simulator. */
  readonly airDefence: AirDefence
  private groundDefenceEnabled = true
  /** The simulator's ground fire, when that is another machine. */
  readonly remoteGroundFire: RemoteGroundFire
  /** Other players' weapons, for show only. */
  readonly remoteOrdnance: RemoteOrdnance
  /** Burning wrecks the destroyed ground units leave behind. */
  private readonly wrecks: GroundWrecks
  /** Bandits the local player is credited with destroying. */
  killCount = 0
  /** Every bandit destroyed by anyone or anything — what mission objectives count. */
  enemiesDestroyed = 0
  groundKillCount = 0
  playerGroundKillCount = 0
  lastWingmanCmd: 'ENGAGE' | 'COVER' | 'RTB' | 'REJOIN' | null = null
  /**
   * Fired when an AI bandit or ground target is destroyed, so the session can
   * confirm the kill to the player. Multiplayer kills already arrive as server
   * `death` events; these used to increment [killCount] and say nothing.
   */
  onEnemyDestroyed: ((displayName: string) => void) | null = null
  /** A bandit this machine simulates has been lost, whoever or whatever brought it down. */
  onEnemyLost: ((entityId: string) => void) | null = null
  /**
   * Fired when one of our wingmen is lost. It used to vanish without a word.
   * `killerName` is the bandit that last hit it inside the kill-credit window,
   * or null (terrain, or nobody we can name).
   */
  onWingmanLost:
    | ((loss: { entityId: string; callsign: string; displayName: string; ejected: boolean; killerName: string | null }) => void)
    | null = null

  /** Cached contact partitions — rebuilt when the entity set or our team changes. */
  private _hostileCache: Aircraft[] | null = null
  private _friendlyCache: Aircraft[] | null = null
  private localTeam: Team = DEFAULT_TEAM
  private freeForAll = false

  /** Sim clock (s), advanced in update(); pauses with the sim. */
  private simTimeSec = 0
  /** Last shooter to damage each AI, for kill credit when it finally dies. */
  private lastHitBy = new Map<string, { sourceId: string; atSec: number; weaponClass?: WeaponClass }>()
  /**
   * The bus this manager publishes on and takes hit credit from. A private
   * fallback until the session injects its own (setCombatEventBus).
   */
  private bus: CombatEventBus
  /** Unsubscribes the HIT credit listener from the current bus. */
  private offCombatHit: () => void
  private offWingmanRadio: () => void
  private readonly announcedWingmanBurst = new WeakSet<AIAircraft>()
  onWingmanRadio: ((callsign: string, call: 'Fox 2' | 'Guns' | 'Splash one') => void) | null = null
  /**
   * Every AI and wingman whose weapons this manager wired. Kept after the
   * aircraft is gone, so its orphaned missiles still report as its hits.
   */
  private readonly aiShooterIds = new Set<string>()
  /**
   * The one sink every AI, wingman, SAM and debug weapon system is given. It
   * reads the current bus at emit time, so swapping the bus re-wires them all,
   * orphaned missile systems included.
   */
  private readonly emitCombatEvent = (e: CombatEventDraft): void => { this.bus.emit(e) }
  /** Missile systems whose launcher is gone, stepped until their rounds expire. */
  private orphanMissiles: OrphanMissiles[] = []
  /** Airframes of AI that went down, falling and tumbling until they reach the ground. */
  private readonly wreckage: JettisonedStores

  /** Rebuilt lazily by getHostiles/getFriendlies on the next call. */
  private invalidateContactCaches(): void {
    this._hostileCache = null
    this._friendlyCache = null
  }

  constructor(scene: THREE.Scene, player: PlayerAircraft, private readonly aiSkill: AISkill = 'REGULAR') {
    this.scene  = scene
    this.player = player
    this.wreckage = new JettisonedStores(scene)
    this.debugMissiles = new MissileSystem(scene)
    this.samMissiles = new MissileSystem(scene)
    // SAM and debug shots at the player count as decoyed incoming missiles too.
    for (const sys of [this.debugMissiles, this.samMissiles]) {
      sys.setOnDecoySuccess((type, defendedId) => this.onAIMissileDecoyed?.(type, defendedId))
    }
    this.bus = new CombatEventBus(() => this.simTimeSec)
    this.offCombatHit = this.bus.on('HIT', this.onCombatHit)
    this.offWingmanRadio = this.bus.onAny(this.handleWingmanRadio)
    this.debugMissiles.setCombatEventSink(this.emitCombatEvent)
    this.samMissiles.setCombatEventSink(this.emitCombatEvent, { weaponClass: 'SAM' })
    this.airDefence = new AirDefence(this.samMissiles, {
      scene,
      // Read the bus each time: the session swaps its own in after construction.
      eventSink: () => e => this.bus.emit(e),
    })
    this.wrecks = new GroundWrecks(scene)
    this.remoteGroundFire = new RemoteGroundFire(
      scene,
      () => [this.player, ...this.remotePlayers.values()].map(jet => jet.state.positionNED),
      id => this.groundTargets.find(g => g.entityId === id),
    )
    this.remoteOrdnance = new RemoteOrdnance(scene)
  }

  /** The bus this manager publishes on: the session's once injected, else its own. */
  get combatEvents(): CombatEventBus {
    return this.bus
  }

  /**
   * Publish on, and take hit credit from, the session's bus. Moves the HIT
   * subscription over; every weapon sink already reads the current bus.
   */
  setCombatEventBus(bus: CombatEventBus): void {
    if (bus === this.bus) return
    this.offCombatHit()
    this.offWingmanRadio()
    this.bus = bus
    this.offCombatHit = bus.on('HIT', this.onCombatHit)
    this.offWingmanRadio = bus.onAny(this.handleWingmanRadio)
  }

  /**
   * Kill credit for every shooter, from the one hit stream. A hit by one of
   * our AI or a ground unit on a remote player is also passed on, since remote
   * players are invincible locally and only their own client can apply it.
   */
  private readonly onCombatHit = (e: Extract<CombatEvent, { kind: 'HIT' }>): void => {
    // A wingman's hit on a bandit is the wingman's kill, not the player's.
    this.recordHit(e.targetId, e.shooterId, e.weaponClass)
    const weapon = e.weaponClass
    if (weapon === 'BOMB' || weapon === 'ROCKET') return
    // AAA and SAM name a ground unit's fire; a gun or missile counts only when it is an AI's.
    if ((weapon === 'GUN' || weapon === 'MISSILE') && !this.aiShooterIds.has(e.shooterId)) return
    // Only remote players need telling; local damage already happened.
    if (e.zone === undefined || !this.remotePlayers.has(e.targetId)) return
    this.onAIHitRemotePlayer?.(e.shooterId, e.targetId, e.zone, e.damage, weapon, e.extraHits)
  }

  private readonly handleWingmanRadio = (event: CombatEvent): void => {
    if (event.kind === 'RELEASE' && event.weaponClass === 'MISSILE' &&
        getMissileSpec(event.weaponId)?.category === 'IR_MISSILE') {
      const wingman = this.wingmen.find(wm => wm.entityId === event.shooterId)
      if (wingman?.callsign) this.onWingmanRadio?.(wingman.callsign, 'Fox 2')
    }
    if (event.kind === 'DESTROYED' && !event.friendlyToLocal && event.targetKind === 'AIR') {
      const wingman = this.wingmen.find(wm => wm.entityId === event.killerId)
      if (wingman?.callsign) this.onWingmanRadio?.(wingman.callsign, 'Splash one')
    }
  }

  spawnEnemy(spec: AircraftSpec, stores: LoadedStore[], behavior: AIBehavior, spawnPos: Vec3, spawnVel: Vec3, skill = this.aiSkill): AIAircraft {
    const ai = new AIAircraft(spec, stores, this.scene, behavior, spawnPos, spawnVel, skill)
    this.enemies.push(ai)
    this.wireAIHitReporting(ai)
    this.invalidateContactCaches()
    return ai
  }

  spawnWingman(spec: AircraftSpec, stores: LoadedStore[], spawnPos: Vec3, spawnVel: Vec3): AIAircraft {
    const wm = new AIAircraft(spec, stores, this.scene, 'WINGMAN_REJOIN', spawnPos, spawnVel, this.aiSkill)
    wm.side = 'WINGMAN'
    wm.callsign = WINGMAN_CALLSIGNS[this.wingmenSpawned++] ?? `Wingman ${this.wingmenSpawned + 1}`
    this.wingmen.push(wm)
    this.wireAIHitReporting(wm)
    return wm
  }

  // ── AI replication (simulator only) ────────────────────────────────────────────

  /**
   * Told when one of our AI, or a ground unit, hits a remote player.
   *
   * Only the simulator runs AI and air defences, and remote players are invincible locally, so
   * the damage has to be reported to the victim's own client — nobody else is
   * in a position to know it happened.
   */
  onAIHitRemotePlayer:
    | ((sourceId: string, targetId: string, zone: DamageZone, severity: number, weapon: HitEvent['weapon'],
      extraHits?: readonly ExtraHit[]) => void)
    | null = null

  /**
   * Note who just damaged an entity, so its eventual death is credited
   * correctly. Local weapons arrive through the HIT subscriber; hits reported
   * over the network (applyHitToAI) are routed here directly.
   */
  recordHit(targetId: string, sourceId: string, weaponClass?: WeaponClass): void {
    this.lastHitBy.set(targetId, weaponClass === undefined
      ? { sourceId, atSec: this.simTimeSec }
      : { sourceId, atSec: this.simTimeSec, weaponClass })
  }

  /**
   * Who gets the kill: the last shooter to hit `entityId`, if that hit is
   * inside the credit window, else nobody (terrain, a stall, an old hit).
   */
  getKillCredit(entityId: string): { killerId: string | null; weaponClass: WeaponClass | null } {
    const hit = this.lastHitBy.get(entityId)
    if (hit === undefined || this.simTimeSec - hit.atSec > KILL_CREDIT_WINDOW_SEC) {
      return { killerId: null, weaponClass: null }
    }
    return { killerId: hit.sourceId, weaponClass: hit.weaponClass ?? null }
  }

  /** True if the local player's weapons should be credited with this AI's death. */
  private isPlayerKill(entityId: string): boolean {
    return this.getKillCredit(entityId).killerId === LOCAL_PLAYER_SOURCE_ID
  }

  /** Put an AI's gun and missiles on the bus under its own id. */
  private wireAIHitReporting(ai: AIAircraft): void {
    this.aiShooterIds.add(ai.entityId)
    ai.gun.setCombatEventSink(this.emitCombatEvent, ai.entityId)
    ai.missiles.setCombatEventSink(this.emitCombatEvent)
    ai.missiles.setOnDecoySuccess((type, defendedId) => this.onAIMissileDecoyed?.(type, defendedId))
  }

  /**
   * Told when an AI's missile is seduced by a decoy; `defendedId` is the entity
   * whose flare or chaff did it. This is how the player learns their own
   * countermeasures worked — the player's own MissileSystem only ever sees its
   * shots being spoofed by someone else.
   */
  onAIMissileDecoyed: ((type: 'FLARE' | 'CHAFF', defendedId: string) => void) | null = null

  /** Every AI this client is simulating, hostile and friendly alike. */
  getSimulatedAI(): AIAircraft[] {
    return [...this.enemies, ...this.wingmen]
  }

  /**
   * Take every AI this game runs out of the world, with its missiles, as the
   * battlefield passes to another pilot. Nobody is credited, nothing is announced.
   */
  removeSimulatedAI(): void {
    for (const ai of this.getSimulatedAI()) {
      this.lastHitBy.delete(ai.entityId)
      // Not dispose(): that would take every explosion on screen with it.
      ai.retireKeepingMissiles().clear()
    }
    for (const orphan of this.orphanMissiles) orphan.system.clear()
    this.enemies.length = 0
    this.wingmen.length = 0
    this.orphanMissiles.length = 0
    this.invalidateContactCaches()
  }

  /**
   * Apply a hit that a remote player reported against one of our AI.
   *
   * Returns true when the AI was destroyed by it, so the caller can report the
   * kill. Damage stays client-authoritative, as it is for players — the
   * difference is that for AI the authority is the simulator rather than the victim.
   */
  applyHitToAI(aiEntityId: string, zone: DamageZone, severity: number, sourceId?: string): boolean {
    const ai = this.getSimulatedAI().find(a => a.entityId === aiEntityId)
    if (!ai) return false
    if (sourceId) this.recordHit(aiEntityId, sourceId)
    const wasDown = ai.damage.structuralFailure || ai.state.ejected
    ai.applyIncomingHit(zone, severity)
    return !wasDown && (ai.damage.structuralFailure || ai.state.ejected)
  }

  /**
   * Mirror the simulator's AI as ordinary remote aircraft.
   *
   * Reusing [upsertRemotePlayer] is the whole trick: an AI arriving over the
   * wire is indistinguishable from a human as far as interpolation, team
   * filtering, radar and the HUD are concerned, so none of that needs an AI
   * case.
   */
  upsertRemoteAI(
    aiId: string,
    aircraftSpec: AircraftSpec,
    state: NetPlayerState,
    label: string,
    team: Team,
  ): void {
    this.upsertRemotePlayer(aiId, aircraftSpec, state, label, team)
  }

  getWingmen(): AIAircraft[] {
    return this.wingmen
  }

  /**
   * Issue a radio-style command to all wingmen. Switches their primary behaviour;
   * the AI brain's defensive override still preempts when missiles are inbound.
   */
  commandWingmen(cmd: 'ENGAGE' | 'COVER' | 'RTB' | 'REJOIN'): void {
    this.lastWingmanCmd = cmd
    const next: AIBehavior = cmd === 'ENGAGE' ? 'BVR_ENGAGE'
      : cmd === 'COVER' ? 'WINGMAN_COVER'
      : cmd === 'RTB' ? 'WINGMAN_RTB'
      : 'WINGMAN_REJOIN'
    for (const wm of this.wingmen) {
      // Still on its takeoff roll: take the order once it is airborne.
      if (wm.behavior === 'TAKEOFF') wm.afterTakeoffBehavior = next
      else wm.behavior = next
    }
  }

  getLastWingmanCommand(): 'ENGAGE' | 'COVER' | 'RTB' | 'REJOIN' | null {
    return this.lastWingmanCmd
  }

  spawnGroundTarget(spec: GroundTargetSpec, positionNED: Vec3, headingDeg = 0, entityId?: string): GroundTarget {
    const gt = new GroundTarget(spec, this.scene, positionNED as [number, number, number], headingDeg, entityId)
    this.groundTargets.push(gt)
    return gt
  }

  getGroundTargets(): GroundTarget[] {
    return this.groundTargets
  }

  /** Every ground unit and wreck goes, ahead of a new match on a fresh field. */
  clearGroundUnits(): void {
    for (const gt of this.groundTargets) {
      this.lastHitBy.delete(gt.entityId)
      gt.dispose()
    }
    this.groundTargets.length = 0
    this.airDefence.reset()
    this.remoteGroundFire.clear()
    this.remoteOrdnance.clear()
    this.wrecks.dispose()
  }

  setGroundDefenceEnabled(enabled: boolean): void {
    // Nothing would move what is in the air any more.
    if (!enabled && this.groundDefenceEnabled) this.airDefence.clearInFlight()
    this.groundDefenceEnabled = enabled
  }

  getEnemyCount(): number {
    return this.enemies.length
  }

  getGroundTargetCount(): number {
    return this.groundTargets.length
  }

  private despawn(entityId: string): void {
    const idx = this.enemies.findIndex(e => e.entityId === entityId)
    if (idx < 0) return
    const ai = this.enemies[idx]!
    // Published before it is removed, carrying who gets the kill.
    this.bus.emit({
      kind: 'DESTROYED',
      targetId: ai.entityId,
      targetKind: 'AIR',
      targetDisplayName: ai.spec.displayName,
      friendlyToLocal: false,
      ...this.getKillCredit(ai.entityId),
    })
    this.retireAI(ai)
    this.enemies.splice(idx, 1)
    this.invalidateContactCaches()
    this.enemiesDestroyed++
    this.onEnemyLost?.(entityId)
    // Only the player's own kills are the player's. Wingman kills, bandits
    // that flew into terrain, and (on a multiplayer simulator) bandits a peer shot
    // down all used to be announced as "You" with a kill sound.
    if (this.isPlayerKill(ai.entityId)) {
      this.killCount++
      this.onEnemyDestroyed?.(ai.spec.displayName)
    }
    this.lastHitBy.delete(ai.entityId)
  }

  /**
   * Take a destroyed AI out of the world: every mesh and effect it owns, not
   * just the main airframe mesh. Removing only `mesh` left the distant LOD
   * model, contrail and engine glow frozen in the sky, and froze its missiles
   * mid-air. Missiles already launched keep flying as orphans.
   */
  private retireAI(ai: AIAircraft): void {
    this.leaveWreck(ai)
    ai.handOffFalling(this.wreckage)
    const system = ai.retireKeepingMissiles()
    if (system.getMissiles().length > 0) {
      this.orphanMissiles.push({ system, lastState: ai.state, side: ai.side })
    }
  }

  /**
   * A downed AI does not vanish: its airframe, minus whatever already came
   * off, keeps its momentum and falls, rolling slowly, to the ground.
   */
  private leaveWreck(ai: AIAircraft): void {
    if (ai.simCulled) return
    // A pilot who bailed out leaves a whole jet: it only blows up where it lands.
    this.wreckAircraft(ai, isAirframeLost(ai.damage))
  }

  /**
   * Turn a lost aircraft into wreckage. `blewUp` is an airframe destroyed in
   * the air: it goes up in a fireball there. Either way, what is left falls,
   * rolling, and explodes where it hits the ground. An aircraft already on (or
   * at) the ground just explodes. Also used for the player's own jet.
   */
  wreckAircraft(aircraft: Aircraft, blewUp: boolean): void {
    const pos = nedToThree(aircraft.state.positionNED)
    const v = aircraft.state.velocityNED
    const vel = new THREE.Vector3(v[1], -v[2], -v[0])
    const booms = getAircraftExplosions(this.scene)
    if (aircraft.state.onGround || getAGLM(aircraft.state.positionNED) < 6) {
      if (blewUp) booms.spawn(pos, { onGround: true })
      return
    }
    if (blewUp) booms.spawn(pos, { velocity: vel })
    const quat = nedQuatToThree(aircraft.state.attitudeQuat)
    const meshQuat = quat.clone().multiply(MESH_BIAS_QUAT)
    const fwd = new THREE.Vector3(0, 0, -1).applyQuaternion(quat)
    const right = new THREE.Vector3(1, 0, 0).applyQuaternion(quat)
    // Roll about the long axis, the way a jet with a wing gone goes in.
    const roll = aircraft.damage.wingLeftLost ? -1 : aircraft.damage.wingRightLost ? 1 : Math.random() < 0.5 ? -1 : 1
    const axis = fwd.multiplyScalar(roll).addScaledVector(right, 0.3)
    this.wreckage.releaseDebris(
      aircraft.mesh, pos, meshQuat, aircraft.mesh.scale, vel, new THREE.Vector3(), axis, 0.8 + Math.random(), 0.0006,
      at => booms.spawn(at, { onGround: true, scale: blewUp ? 0.75 : 1 }),
    )
  }

  /** A unit's name and side while it stands. */
  standingGroundUnit(id: string): { name: string; team: GroundTeam } | undefined {
    const gt = this.groundTargets.find(g => g.entityId === id)
    return gt && !gt.state.destroyed ? { name: gt.spec.displayName, team: gt.team } : undefined
  }

  /**
   * Take the server's word on a shared unit; the next update makes the wreck.
   * Health only goes down. False when the unit has not appeared in this world.
   */
  applyServerGroundState({ id, hp, destroyed, killerId, kind }: GroundDelta): boolean {
    const gt = this.groundTargets.find(g => g.entityId === id)
    if (!gt) return this.wrecks.getWrecks().some(w => w.entityId === id)
    if (gt.state.destroyed) return true
    gt.state.hp = destroyed ? 0 : Math.min(gt.state.hp, hp)
    if (!destroyed) return true
    gt.state.destroyed = true
    // The server's killer stands, whoever hit the unit last in this game.
    if (killerId === null) this.lastHitBy.delete(id)
    else this.recordHit(id, killerId, GROUND_WEAPON_CLASS[kind])
    return true
  }

  /**
   * The field as it stood when this world joined it: health only goes down, an
   * old loss is already a burnt-out wreck, and nothing is announced or counted.
   * False when the unit has not appeared in this world.
   */
  restoreGroundState(id: string, hp: number, destroyed: boolean): boolean {
    const gt = this.groundTargets.find(g => g.entityId === id)
    if (!gt) return this.wrecks.getWrecks().some(w => w.entityId === id)
    // A loss already confirmed here is left to make its own wreck.
    if (gt.state.destroyed) return true
    gt.state.hp = destroyed ? 0 : Math.min(gt.state.hp, hp)
    if (!destroyed) return true
    gt.state.destroyed = true
    this.leaveGroundWreck(gt).ageSec = WRECK_BURN_SEC
    return true
  }

  /** The model stays where it died, as a burning wreck; the entity goes. */
  private leaveGroundWreck(gt: GroundTarget): GroundWreck {
    const { lengthM, widthM } = gt.spec.meshSize
    const wreck = this.wrecks.add(gt.entityId, gt.spec.displayName, gt.state.positionNED, gt.detachWreckMesh(), Math.max(lengthM, widthM))
    gt.dispose()
    this.groundTargets.splice(this.groundTargets.indexOf(gt), 1)
    return wreck
  }

  private despawnGround(entityId: string): void {
    const gt = this.groundTargets.find(g => g.entityId === entityId)
    if (!gt) return
    const credit = this.getKillCredit(gt.entityId)
    // A shared unit is friendly to its own side. Solo goes by the part the scenario
    // gave it: units without one count as they always have.
    const friendly = gt.serverOwned
      ? !this.isFreeForAll() && gt.team === this.getLocalTeam()
      : gt.role === 'FRIENDLY'
    this.bus.emit({
      kind: 'DESTROYED',
      targetId: gt.entityId,
      targetKind: 'GROUND',
      targetDisplayName: gt.spec.displayName,
      friendlyToLocal: friendly,
      ...credit,
    })
    this.leaveGroundWreck(gt)
    // A friendly is a casualty, not a kill: nothing is counted or credited. In a
    // session the server counts no neutral either.
    if (!friendly && !(gt.serverOwned && gt.role === 'NEUTRAL')) {
      this.groundKillCount++
      if (credit.killerId === LOCAL_PLAYER_SOURCE_ID) {
        this.playerGroundKillCount++
        this.onEnemyDestroyed?.(gt.spec.displayName)
      }
    }
    this.lastHitBy.delete(gt.entityId)
  }

  /** Launch an inbound R-73 at the player from the nearest spawned enemy (or 2 km behind). */
  launchMissileAtPlayer(): void {
    const ps = this.player.state.positionNED
    // Shooter position: nearest enemy, or 2 km directly behind player if none
    const shooterState = this.enemies.length > 0
      ? this.enemies[0]!.state
      : {
          ...this.player.state,
          positionNED: [ps[0] - 2000, ps[1], ps[2]] as [number,number,number],
          velocityNED: [200, 0, 0] as [number,number,number],
        }
    this.debugMissiles.launch(
      'r73', shooterState, 'player', 'debug',
      this.player.state.positionNED as [number,number,number],
      this.player.state.velocityNED as [number,number,number]
    )
  }

  /** Collect all active inbound missiles targeting the given entity. */
  private collectInboundThreats(entityId: string): MissileThreat[] {
    const threats: MissileThreat[] = []
    const add = (m: { id: string; active: boolean; targetEntityId: string; positionNED: readonly number[]; velocityNED: readonly number[]; spec: { category: string } }) => {
      if (!m.active || m.targetEntityId !== entityId) return
      const guidance: 'IR' | 'RADAR' | 'UNKNOWN' =
        m.spec.category === 'IR_MISSILE' ? 'IR' :
        m.spec.category === 'ARH_MISSILE' ? 'RADAR' : 'UNKNOWN'
      threats.push({
        id: m.id,
        positionNED: [...m.positionNED] as [number, number, number],
        velocityNED: [...m.velocityNED] as [number, number, number],
        guidance,
      })
    }

    for (const m of this.player.missiles.getMissiles()) add(m)
    for (const m of this.samMissiles.getMissiles()) add(m)
    for (const m of this.debugMissiles.getMissiles()) add(m)
    for (const o of this.orphanMissiles) {
      for (const m of o.system.getMissiles()) add(m)
    }
    for (const wm of this.wingmen) {
      for (const m of wm.missiles.getMissiles()) add(m)
    }
    for (const ai of this.enemies) {
      for (const m of ai.missiles.getMissiles()) add(m)
    }
    // Shots from other players. Only the simulator runs AI, and it used to
    // see nothing but its own pilot's missiles, so a bandit never defended
    // against anyone else in the session.
    for (const remote of this.remotePlayers.values()) {
      for (const m of remote.getNetMissiles()) {
        if (!m.active || m.targetEntityId !== entityId) continue
        threats.push({
          id: m.id,
          positionNED: [...m.positionNED] as [number, number, number],
          velocityNED: [...m.velocityNED] as [number, number, number],
          guidance: 'UNKNOWN',
        })
      }
    }

    return threats
  }

  /**
   * Every pilot the bandits fight: the local player plus each human on the
   * local side. Session AI used to fight only its owner, so in a session every
   * other pilot was ignored — never chased, locked or shot at.
   *
   * Bandits play for the side opposite ours (see FlightSession.publishAI), so
   * remote players on the other team are their teammates and are left alone.
   * Downed pilots are skipped; if everyone is down, the player is returned so
   * the brain always has someone to orient on.
   */
  getBanditTargets(player: Aircraft): Aircraft[] {
    const out: Aircraft[] = []
    if (!player.state.ejected) out.push(player)
    for (const remote of this.remotePlayers.values()) {
      if (remote.team !== this.localTeam) continue
      if (remote.state.ejected || remote.damage.structuralFailure) continue
      out.push(remote)
    }
    return out.length > 0 ? out : [player]
  }

  /**
   * Everything a bandit may pick a fight with: the live pilots from
   * [getBanditTargets] plus our wingmen still in the air and in play.
   *
   * Bandits used to consider only humans, and their guns could only hit
   * humans, so a wingman was never chased or shot at — every bandit went
   * for the player while the wingman picked them off untouched. Falls back
   * to `pilots` (which always holds someone) when nothing is left alive.
   */
  private banditCandidates(pilots: Aircraft[]): Aircraft[] {
    const out: Aircraft[] = pilots.filter(p => !p.state.ejected)
    for (const wm of this.wingmen) {
      if (wm.state.ejected || wm.damage.structuralFailure || wm.simCulled) continue
      out.push(wm)
    }
    return out.length > 0 ? out : pilots
  }

  /** Tell the session a wingman is gone, and who got it if we know. */
  private announceWingmanLoss(wm: AIAircraft): void {
    const hit = this.lastHitBy.get(wm.entityId)
    const recent = hit !== undefined && this.simTimeSec - hit.atSec <= KILL_CREDIT_WINDOW_SEC
    const killer = recent ? this.enemies.find(e => e.entityId === hit.sourceId) : undefined
    this.bus.emit({
      kind: 'DESTROYED',
      targetId: wm.entityId,
      targetKind: 'AIR',
      targetDisplayName: wm.spec.displayName,
      friendlyToLocal: true,
      ...this.getKillCredit(wm.entityId),
    })
    this.lastHitBy.delete(wm.entityId)
    this.onWingmanLost?.({
      entityId: wm.entityId,
      callsign: wm.callsign ?? 'Wingman',
      displayName: wm.spec.displayName,
      ejected: wm.state.ejected,
      killerName: killer?.spec.displayName ?? null,
    })
  }

  /**
   * The bandit a wingman should fight, or null when none is in play.
   *
   * Scored on range, with bandits already taken (the leader's radar lock, or
   * another wingman's target this tick) pushed back and a bandit fighting this
   * wingman pulled forward. Every wingman used to take the leader's lock, so
   * the whole flight shot at one bandit while the other one ran free.
   *
   * Sticky: the current target is kept unless another scores clearly better
   * (TARGET_SWITCH_RATIO), so two bandits at similar range do not have the
   * wingman reversing its turn every tick.
   */
  private chooseWingmanTarget(wm: AIAircraft, taken: ReadonlySet<string>): AIAircraft | null {
    const rangeTo = (e: AIAircraft): number => {
      const a = wm.state.positionNED
      const b = e.state.positionNED
      return Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2])
    }
    const visibleRange = WVR_MERGE_RANGE_M * wm.pilotProfile.visualRangeScale
    const score = (e: AIAircraft): number => {
      let s = rangeTo(e)
      if (s > visibleRange) s += visibleRange * 20
      if (taken.has(e.entityId)) s += s <= visibleRange ? visibleRange : s * (WINGMAN_TAKEN_PENALTY - 1)
      if (e.targetId === wm.entityId) s *= WINGMAN_THREAT_BONUS
      return s
    }
    let best: AIAircraft | null = null
    let bestScore = Infinity
    let current: AIAircraft | null = null
    for (const e of this.enemies) {
      if (e.simCulled || e.state.ejected || isAirframeLost(e.damage)) continue
      if (e.entityId === wm.targetId) current = e
      const sc = score(e)
      if (sc < bestScore) { best = e; bestScore = sc }
    }
    if (current && current !== best && bestScore > score(current) * TARGET_SWITCH_RATIO &&
        (!taken.has(current.entityId) || !best || taken.has(best.entityId))) best = current
    wm.targetId = best?.entityId ?? null
    return best
  }

  /** Nearest candidate, with hysteresis so the bandit sticks with its current target. */
  private chooseBanditTarget(ai: AIAircraft, candidates: Aircraft[]): Aircraft {
    const rangeTo = (c: Aircraft): number => {
      const a = ai.state.positionNED, b = c.state.positionNED
      return Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2])
    }
    let best = candidates[0]!
    let bestRange = rangeTo(best)
    for (const c of candidates) {
      const r = rangeTo(c)
      if (r < bestRange) { best = c; bestRange = r }
    }
    const current = candidates.find(c => c.entityId === ai.targetId)
    if (current && current !== best && bestRange > rangeTo(current) * TARGET_SWITCH_RATIO) {
      best = current
    }
    ai.targetId = best.entityId
    return best
  }

  /** Fire BVR or WVR weapons based on range and brain request. */
  private handleAIFireRequest(ai: AIAircraft, target: Aircraft, controls: import('../types/aircraft').ControlInputs): void {
    if (!controls.fireMissile || ai.isCrippled()) return
    const dx = target.state.positionNED[0] - ai.state.positionNED[0]
    const dy = target.state.positionNED[1] - ai.state.positionNED[1]
    const dz = target.state.positionNED[2] - ai.state.positionNED[2]
    const range = Math.hypot(dx, dy, dz)
    if (ai.visualFight?.targetId === target.entityId || range < WVR_MERGE_RANGE_M) {
      if (ai.wvrFireCooldownSec <= 0 && ai.fireIRMissile(target)) {
        ai.wvrFireCooldownSec = 4
      }
    } else if (ai.bvrFireCooldownSec <= 0 && ai.fireBVRMissile(target)) {
      // Shared with the brain's crank timing, so re-attack spacing is one number.
      ai.bvrFireCooldownSec = MIN_FIRE_INTERVAL_S
    }
  }

  private horizontalDistM(
    a: readonly [number, number, number],
    b: readonly [number, number, number],
  ): number {
    const dx = a[0] - b[0]
    const dy = a[1] - b[1]
    return Math.hypot(dx, dy)
  }

  update(dt: number, player: PlayerAircraft): void {
    this.simTimeSec += dt
    const buildings = this.groundTargets
      .filter(gt => gt.spec.category === 'STRUCTURE' && !gt.state.destroyed)
      .flatMap(gt => gt.solids)
    for (const jet of [player, ...this.enemies, ...this.wingmen]) jet.structureTargets = buildings
    // Falling stores and debris shed by other aircraft (the player steps its own).
    this.wreckage.update(dt)
    for (const ai of this.enemies) ai.stepJettisoned(dt)
    for (const wm of this.wingmen) wm.stepJettisoned(dt)
    for (const rp of this.remotePlayers.values()) rp.stepJettisoned(dt)
    // Update debug missiles — pass player aircraft so 'player' target resolves correctly
    this.debugMissiles.update(dt, player.state, this.getHostiles(), player as unknown as Aircraft, undefined, this.groundTargets)

    // Pre-compute missile target lists for AI weapon systems.
    const playerAsAircraft = player as unknown as Aircraft
    const banditTargets = this.getBanditTargets(playerAsAircraft)
    const banditCandidates = this.banditCandidates(banditTargets)
    const enemyMissileTargets = [...banditTargets, ...this.wingmen]
    const wingmanGunTargets = this.enemies

    const playerPos = player.state.positionNED

    for (let i = this.enemies.length - 1; i >= 0; i--) {
      const ai = this.enemies[i]!
      // A shot-out engine or a lost wing is not a kill by itself: the AI
      // flies on (or bails out — see AIAircraft.isCrippled) until it is.
      if (ai.state.ejected || isAirframeLost(ai.damage)) {
        this.despawn(ai.entityId)
        continue
      }

      // Culled only when every pilot it could fight is out of range, so a
      // bandit near a distant teammate keeps flying on the simulator.
      let distM = Infinity
      for (const t of banditTargets) {
        distM = Math.min(distM, this.horizontalDistM(ai.state.positionNED, t.state.positionNED))
      }
      ai.simCulled = distM > AI_SIM_CULL_RANGE_M
      if (ai.simCulled) continue

      const threats = this.collectInboundThreats(ai.entityId)
      const target = this.chooseBanditTarget(ai, banditCandidates)

      const controls = runAIBrain(ai, target, dt, threats)
      this.handleAIFireRequest(ai, target, controls)

      ai.update(controls, dt, banditCandidates)
      ai.updateRadarVsBandit(dt, target, enemyMissileTargets)
      ai.updateMissiles(dt, enemyMissileTargets, playerAsAircraft, this.groundTargets)
    }

    // Wingmen — same update path as enemies, but they fight bandits (sorted
    // so the flight spreads across them) instead of the player. They're not in
    // `getHostiles()` so the player's own missiles can't track them.
    // Bandits already spoken for: the leader's lock, then each wingman's pick in turn.
    const wingmanTaken = new Set<string>()
    const leaderLock = player.radar.getSttTargetId()
    if (leaderLock) wingmanTaken.add(leaderLock)
    for (let i = this.wingmen.length - 1; i >= 0; i--) {
      const wm = this.wingmen[i]!
      // Same test as a bandit: a destroyed fuselage or cockpit is a loss too.
      // Only structural failure used to count, so a wingman with its cockpit
      // shot out flew on as if nothing had happened.
      if (wm.state.ejected || isAirframeLost(wm.damage)) {
        this.announceWingmanLoss(wm)
        this.retireAI(wm)
        this.wingmen.splice(i, 1)
        continue
      }

      // An RTB wingman flies home however far that takes it from the player;
      // culled, it froze in mid-air 80 km out and never got there.
      const distM = this.horizontalDistM(wm.state.positionNED, playerPos)
      wm.simCulled = wm.behavior !== 'WINGMAN_RTB' && distM > AI_SIM_CULL_RANGE_M
      if (wm.simCulled) continue

      const bandit = this.chooseWingmanTarget(wm, wingmanTaken)
      if (bandit) wingmanTaken.add(bandit.entityId)

      const wmThreats = this.collectInboundThreats(wm.entityId)

      // The brain's second argument is the leader for formation behaviours and
      // the target for ENGAGE. Passing the bandit unconditionally made REJOIN
      // trail 700 m behind the enemy and COVER sit high-right of it — and every
      // wingman spawns in REJOIN. Only an engaging wingman with a bandit to
      // fight looks at the enemy; everything else formates on the player.
      //
      // ENGAGE with nobody to fight (all splashed, or between waves) holds cover
      // on the player for now. It used to run the attack profile on the player
      // instead, chasing and gunning its own leader. The standing order stays
      // ENGAGE, so the next bandit to appear is engaged without a new call.
      const engaging = wm.behavior === 'BVR_ENGAGE' && bandit !== null
      const brainSubject = engaging ? bandit : playerAsAircraft
      const flown = wm.behavior === 'BVR_ENGAGE' && !engaging ? 'WINGMAN_COVER' : wm.behavior
      const controls = runAIBrain(wm, brainSubject, dt, wmThreats, flown)
      if (engaging) this.handleAIFireRequest(wm, bandit, controls)
      const roundsBefore = wm.gun.getRoundsRemaining()
      wm.update(controls, dt, wingmanGunTargets)
      if (!controls.fireGun) this.announcedWingmanBurst.delete(wm)
      if (wm.gun.getRoundsRemaining() < roundsBefore && !this.announcedWingmanBurst.has(wm)) {
        this.announcedWingmanBurst.add(wm)
        if (wm.callsign) this.onWingmanRadio?.(wm.callsign, 'Guns')
      }
      // Radar stays on the bandit in any formation, so an ENGAGE call has a
      // track to shoot from the moment it is given.
      if (bandit) wm.updateRadarVsBandit(dt, bandit, this.enemies)
      wm.updateMissiles(dt, this.enemies, playerAsAircraft, this.groundTargets)
    }

    // Missiles whose launcher died. No launcher radar, so datalink shots go
    // inertial — but they stay in the air and stay dangerous.
    for (let i = this.orphanMissiles.length - 1; i >= 0; i--) {
      const o = this.orphanMissiles[i]!
      const targets = o.side === 'WINGMAN' ? this.enemies : enemyMissileTargets
      o.system.update(dt, o.lastState, targets, playerAsAircraft, undefined, this.groundTargets)
      if (o.system.getMissiles().length === 0) this.orphanMissiles.splice(i, 1)
    }

    // Ground targets — despawn the destroyed, step the rest.
    for (let i = this.groundTargets.length - 1; i >= 0; i--) {
      const gt = this.groundTargets[i]!
      if (gt.state.destroyed) {
        this.despawnGround(gt.entityId)
        continue
      }
      gt.update(dt, player.state.positionNED as [number, number, number])
    }

    // SAM engagement, SAM rounds and the RWR emitter push (battlefield/AirDefence).
    // Same reverse site order as the loop above: each site's engagement reads
    // only its own freshly stepped state and its own rounds in the air.
    this.remoteGroundFire.update(dt)
    this.remoteOrdnance.update(dt)
    if (this.groundDefenceEnabled) this.airDefence.tick(dt, this.airTargets(player), this.groundTargets)
    else this.pushRemoteEmitters(player)
    this.wrecks.update(dt)
  }

  /** Radar sites that another machine says are on the local pilot, onto his RWR. */
  private pushRemoteEmitters(player: PlayerAircraft): void {
    const emitters = this.remoteGroundFire.getTracks().flatMap(track => {
      if (track.targetId !== player.entityId) return []
      const site = this.groundTargets.find(g => g.entityId === track.unitId)
      if (!site || site.state.destroyed || !site.isSamLauncher || site.spec.samGuidance === 'IR') return []
      const positionNED = [...site.state.positionNED] as [number, number, number]
      return [{ entityId: site.entityId, positionNED, engaging: track.engaging }]
    })
    if (emitters.length > 0) player.rwr.addSAMEmitterThreats(emitters, player.state)
  }

  /** What this machine's defences have fired and have on their radars, for the others. */
  takeGroundFire(): NetGroundFire {
    return {
      missiles: this.samMissiles.getMissiles().filter(m => m.active).slice(0, MAX_NET_GROUND_MISSILES).map(m => ({
        id: m.id,
        shooterId: m.shooterEntityId,
        positionNED: [...m.positionNED] as [number, number, number],
        velocityNED: [...m.velocityNED] as [number, number, number],
        targetEntityId: m.targetEntityId,
        active: true,
        weaponId: m.spec.id,
      })),
      tracks: this.airDefence.takeTracks().slice(0, MAX_NET_GROUND_TRACKS),
      bursts: this.airDefence.takeBursts().slice(0, MAX_NET_GROUND_BURSTS),
      // Kept until confirmGroundAmmo: a count must not be lost with a frame that never left.
      ammo: this.airDefence.peekAmmo().slice(0, MAX_NET_GROUND_AMMO),
    }
  }

  confirmGroundAmmo(sent: readonly NetGroundAmmo[]): void {
    this.airDefence.confirmAmmo(sent)
  }

  /** A new owner of the battlefield carries on with what each unit has left. */
  restoreGroundAmmo(ammo: readonly NetGroundAmmo[]): void {
    for (const { unitId, sam, gun } of ammo) {
      const gt = this.groundTargets.find(u => u.entityId === unitId)
      if (!gt || gt.state.destroyed) continue
      if (sam !== undefined) gt.samRoundsRemaining = Math.min(gt.samRoundsRemaining, sam)
      if (gun !== undefined) this.airDefence.limitGunRounds(gt, gun)
    }
  }

  /** Every pilot the air defences may shoot at: the local one and the remote ones. */
  private airTargets(player: PlayerAircraft): AirTarget[] {
    const out: AirTarget[] = [{ entityId: player.entityId, side: this.localTeam, aircraft: player, isLocal: true }]
    for (const remote of this.remotePlayers.values()) {
      out.push({ entityId: remote.entityId, side: remote.team, aircraft: remote, isLocal: false })
    }
    return out
  }

  /** Wrecks of the ground units destroyed this sortie (for BDA). */
  getGroundWrecks(): ReturnType<GroundWrecks['getWrecks']> {
    return this.wrecks.getWrecks()
  }

  /** Everything in the world but the player's own jet that the simulation moves, for drawing between steps. */
  visitMovers(v: PoseVisitor): void {
    for (const ai of this.enemies) ai.visitMovers(v)
    for (const wm of this.wingmen) wm.visitMovers(v)
    for (const rp of this.remotePlayers.values()) rp.visitMovers(v)
    for (const gt of this.groundTargets) gt.visitMovers(v)
    for (const sys of this.looseMissiles()) for (const m of sys.getMissiles()) v.body(m)
    for (const r of this.airDefence.getRounds()) v.body(r)
    for (const r of this.remoteGroundFire.getRounds()) v.body(r)
    for (const r of this.remoteOrdnance.getRounds()) v.body(r)
    for (const c of this.remoteOrdnance.getCopies()) v.body(c)
    this.wreckage.visitMovers(v)
  }

  /** Every missile and gun round in the air, for the replay. */
  visitShots(player: PlayerAircraft, v: ShotVisitor): void {
    const teamSide = (team: Team | null | undefined): ShotSide => team === this.localTeam ? 'friendly' : 'enemy'
    const missiles = (system: MissileSystem, side: ShotSide): void => {
      for (const m of system.getMissiles()) v(m.id, 'missile', side, m)
    }
    const unitSide = (id: string): ShotSide => teamSide(this.groundTargets.find(gt => gt.entityId === id)?.team)
    const jet = (a: PlayerAircraft | AIAircraft, side: ShotSide): void => {
      for (const r of a.gun.getRounds()) v(r, 'round', side, r, r.tracer)
      missiles(a.missiles, side)
    }
    jet(player, 'own')
    for (const ai of this.enemies) jet(ai, 'enemy')
    for (const wm of this.wingmen) jet(wm, 'friendly')
    for (const o of this.orphanMissiles) missiles(o.system, o.side === 'WINGMAN' ? 'friendly' : 'enemy')
    missiles(this.debugMissiles, 'enemy')
    for (const m of this.samMissiles.getMissiles()) v(m.id, 'missile', unitSide(m.shooterEntityId), m)
    for (const r of this.airDefence.getRounds()) v(r, 'round', teamSide(r.side), r, r.tracer)
    for (const r of this.remoteGroundFire.getRounds()) v(r, 'round', teamSide(r.side), r, r.tracer)
    for (const r of this.remoteOrdnance.getRounds()) v(r, 'round', teamSide(this.teamOf(r.playerId)), r, r.tracer)
    for (const m of this.remoteGroundFire.getMissiles()) v(m.id, 'missile', unitSide(m.shooterEntityId), m)
    for (const [id, remote] of this.remotePlayers) {
      for (const m of remote.getNetMissiles()) v(m.id, 'missile', teamSide(this.teamOf(id)), m)
    }
  }

  /** Missile systems not on a live jet: ground launchers, debug shots and those whose launcher is gone. */
  private looseMissiles(): MissileSystem[] {
    return [this.debugMissiles, this.samMissiles, ...this.orphanMissiles.map(o => o.system)]
  }

  /** `nowMs` is when the frame is for. */
  updateMeshes(playerPos?: readonly [number, number, number], meshDt = 0.016, nowMs = performance.now()): void {
    for (const ai of this.enemies) ai.updateWeaponMeshes(meshDt)
    for (const wm of this.wingmen) wm.updateWeaponMeshes(meshDt)
    for (const sys of this.looseMissiles()) sys.updateMeshes(meshDt)
    for (const ai of this.enemies) {
      if (playerPos && this.horizontalDistM(ai.state.positionNED, playerPos) > AI_MESH_CULL_RANGE_M) {
        ai.mesh.visible = false
        continue
      }
      ai.updateMesh(meshDt)
    }
    for (const wm of this.wingmen) {
      if (playerPos && this.horizontalDistM(wm.state.positionNED, playerPos) > AI_MESH_CULL_RANGE_M) {
        wm.mesh.visible = false
        continue
      }
      wm.updateMesh(meshDt)
    }
    for (const rp of this.remotePlayers.values()) rp.updateMesh(meshDt, nowMs)
    for (const gt of this.groundTargets) gt.updateMesh()
    this.airDefence.updateMeshes()
    this.remoteGroundFire.updateMeshes(meshDt)
    this.remoteOrdnance.updateMeshes()
  }

  /**
   * Everything the player may track, lock and shoot: all AI, plus the remote
   * players on the *other* side.
   *
   * This is the one place teams are enforced. [PlayerAircraft.update] hands this
   * single array to the gun, the missile system, the radar and the RWR, so
   * filtering here makes a teammate simultaneously un-lockable, un-shootable
   * and invisible to our own RWR — without threading a team check through four
   * subsystems. Teammates are still *rendered*, and [getFriendlies] puts them
   * back on the HUD, or players would lose their team picture entirely.
   *
   * AI is always hostile: no scenario currently spawns friendly AI on a side.
   */
  getHostiles(): Aircraft[] {
    if (this._hostileCache === null) {
      const hostileRemotes: Aircraft[] = []
      for (const remote of this.remotePlayers.values()) {
        if (this.freeForAll || remote.team !== this.localTeam) hostileRemotes.push(remote)
      }
      this._hostileCache = [...this.enemies, ...hostileRemotes]
    }
    return this._hostileCache
  }

  /** Remote players on our own side — for markers and the team picture. */
  getFriendlies(): Aircraft[] {
    if (this._friendlyCache === null) {
      const friendly: Aircraft[] = []
      for (const remote of this.remotePlayers.values()) {
        if (!this.freeForAll && remote.team === this.localTeam) friendly.push(remote)
      }
      this._friendlyCache = friendly
    }
    return this._friendlyCache
  }

  /** Every aircraft in the world regardless of side — AWACS classifies its own picture. */
  getAllAircraft(): Aircraft[] {
    return [...this.enemies, ...this.remotePlayers.values()]
  }

  /** Which side the local pilot is on. Changing it re-partitions the contacts. */
  setLocalTeam(team: Team): void {
    if (this.localTeam === team) return
    this.localTeam = team
    this.invalidateContactCaches()
  }

  getLocalTeam(): Team {
    return this.localTeam
  }

  /**
   * Free-for-all: every other pilot is hostile whatever team value their
   * profile carries. Changing it re-partitions the contacts.
   */
  setFreeForAll(on: boolean): void {
    if (this.freeForAll === on) return
    this.freeForAll = on
    this.invalidateContactCaches()
  }

  isFreeForAll(): boolean {
    return this.freeForAll
  }

  /**
   * Side of a contact by entity id, or null if it is not a remote player.
   * AI has no team — AWACS falls back to its nation check for those.
   */
  teamOf(entityId: string): Team | null {
    const remote = this.remotePlayers.get(entityId)
    if (!remote) return null
    // In a free-for-all nobody shares our side, whatever their profile says.
    return this.freeForAll ? opposingTeam(this.localTeam) : remote.team
  }

  getAllAIFlares(): FlareContact[] {
    const out: FlareContact[] = []
    for (const e of this.enemies)  out.push(...e.cmds.getActiveFlares())
    for (const w of this.wingmen)  out.push(...w.cmds.getActiveFlares())
    return out
  }

  /** Flares from other players and from the simulator's AI, for the effects. */
  getAllRemoteFlares(): FlareContact[] {
    const out: FlareContact[] = []
    for (const r of this.remotePlayers.values()) out.push(...r.cmds.getActiveFlares())
    return out
  }

  /** Chaff from other players and from the simulator's AI, for the effects. */
  getAllRemoteChaff(): ChaffCloud[] {
    const out: ChaffCloud[] = []
    for (const r of this.remotePlayers.values()) out.push(...r.cmds.getActiveChaffClouds())
    return out
  }

  getAllAIChaff(): ChaffCloud[] {
    const out: ChaffCloud[] = []
    for (const e of this.enemies)  out.push(...e.cmds.getActiveChaffClouds())
    for (const w of this.wingmen)  out.push(...w.cmds.getActiveChaffClouds())
    return out
  }

  private isInboundToPlayer(
    missilePos: readonly [number, number, number],
    missileVel: readonly [number, number, number]
  ): boolean {
    const targetPos = this.player.state.positionNED
    const targetVel = this.player.state.velocityNED
    const relPos: [number, number, number] = [
      targetPos[0] - missilePos[0],
      targetPos[1] - missilePos[1],
      targetPos[2] - missilePos[2],
    ]
    const relVel: [number, number, number] = [
      targetVel[0] - missileVel[0],
      targetVel[1] - missileVel[1],
      targetVel[2] - missileVel[2],
    ]

    const rangeM = Math.hypot(relPos[0], relPos[1], relPos[2])
    if (rangeM < 200) return true

    // Positive means closing, negative means opening.
    const closingMS = -(
      relPos[0] * relVel[0] +
      relPos[1] * relVel[1] +
      relPos[2] * relVel[2]
    ) / Math.max(1, rangeM)

    // Keep near threats with slight closure; otherwise require clear closure.
    if (rangeM < 1500) return closingMS > 5
    return closingMS > 25
  }

  /** Returns all active missiles targeting any of the given IDs. */
  getInboundMissiles(targetIds: string[]): InboundMissile[] {
    const idSet = new Set(targetIds)
    const out: InboundMissile[] = []

    for (const m of this.debugMissiles.getMissiles()) {
      if (m.active && idSet.has(m.targetEntityId) && this.isInboundToPlayer(m.positionNED, m.velocityNED)) out.push(m)
    }

    for (const m of this.samMissiles.getMissiles()) {
      if (m.active && idSet.has(m.targetEntityId) && this.isInboundToPlayer(m.positionNED, m.velocityNED)) out.push(m)
    }

    for (const m of this.remoteGroundFire.getMissiles()) {
      if (idSet.has(m.targetEntityId) && this.isInboundToPlayer(m.positionNED, m.velocityNED)) out.push(m)
    }

    for (const ai of this.enemies) {
      for (const m of ai.missiles.getMissiles()) {
        if (m.active && idSet.has(m.targetEntityId) && this.isInboundToPlayer(m.positionNED, m.velocityNED)) out.push(m)
      }
    }

    for (const o of this.orphanMissiles) {
      for (const m of o.system.getMissiles()) {
        if (m.active && idSet.has(m.targetEntityId) && this.isInboundToPlayer(m.positionNED, m.velocityNED)) out.push(m)
      }
    }

    for (const remote of this.remotePlayers.values()) {
      for (const m of remote.getNetMissiles()) {
        if (m.active && idSet.has(m.targetEntityId) && this.isInboundToPlayer(m.positionNED, m.velocityNED)) out.push(m)
      }
    }

    return out
  }

  upsertRemotePlayer(
    playerId: string,
    aircraftSpec: AircraftSpec,
    state: NetPlayerState,
    callsign?: string,
    team: Team = DEFAULT_TEAM,
  ): void {
    let remote = this.remotePlayers.get(playerId)
    if (!remote) {
      remote = new NetworkAircraft(aircraftSpec, this.scene, playerId)
      this.remotePlayers.set(playerId, remote)
      this.invalidateContactCaches()  // new remote player — invalidate cache
    }
    // Refreshed every tick, so a mid-session rename lands without a respawn.
    remote.callsign = callsign ?? null
    // A side switch has to re-partition the contacts, or a pilot who just
    // changed teams stays lockable (or stops being lockable) until something
    // unrelated happens to invalidate the cache.
    if (remote.team !== team) {
      remote.team = team
      this.invalidateContactCaches()
    }
    remote.applyNetworkState(state)
    this.remoteOrdnance.gunState(playerId, aircraftSpec, state, remote.interpolationDelayMs / 1000)
  }

  /** Show a remote player's bombs and rockets; one who is not in the world has none. */
  applyWeaponFx(playerId: string, fx: NetWeaponFx): void {
    const remote = this.remotePlayers.get(playerId)
    if (remote) this.remoteOrdnance.weaponFx(playerId, fx, remote.interpolationDelayMs / 1000)
  }

  removeRemotePlayer(playerId: string): void {
    const remote = this.remotePlayers.get(playerId)
    if (!remote) return
    remote.dispose()
    this.remotePlayers.delete(playerId)
    this.remoteOrdnance.removePlayer(playerId)
    this.invalidateContactCaches()
  }

  dispose(): void {
    for (const ai of this.enemies) ai.dispose()
    for (const wm of this.wingmen) wm.dispose()
    for (const rp of this.remotePlayers.values()) rp.dispose()
    for (const gt of this.groundTargets) gt.dispose()
    this.enemies.length = 0
    this.wingmen.length = 0
    this.remotePlayers.clear()
    this.groundTargets.length = 0
    for (const o of this.orphanMissiles) o.system.dispose()
    this.orphanMissiles.length = 0
    this.lastHitBy.clear()
    this.offCombatHit()
    this.offWingmanRadio()
    this.onWingmanRadio = null
    this.debugMissiles.dispose()
    this.wreckage.dispose()
    this.airDefence.dispose()
    this.remoteGroundFire.dispose()
    this.remoteOrdnance.dispose()
    this.wrecks.dispose()
    this.samMissiles.dispose()
  }
}
