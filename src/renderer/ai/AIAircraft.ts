import type { PoseVisitor } from '../scene/DrawPoses'
import type { AircraftSpec, ControlInputs } from '../types/aircraft'
import type { Vec3 } from '../types/common'
import type { AISkill } from '../types/mission'
import { createSeededRng, type Rng } from '../combat/rng'
import { AI_PROFILES } from './AISkillProfiles'
import type { LoadedStore } from '../types/weapons'
import { Aircraft } from '../entities/Aircraft'
import { Radar } from '../avionics/Radar'
import { CMDS, chaffSpawn, flarePairSpawns } from '../avionics/CMDS'
import { CMDSProgrammer } from '../avionics/CMDSProgrammer'
import { GunSystem } from '../weapons/GunSystem'
import { MissileSystem } from '../weapons/MissileSystem'
import { getMissileSpec, getStoreDragPenalty, LAUNCHER_DATALINK_MISSILES } from '../data/weapons/catalog'
import { makeStateVec, quatFromEulerZYX } from '../utils/MathUtils'
import type * as THREE from 'three'
import { SPAWN_FIRE_DELAY_SEC } from '../mission/spawnRules'

export type AIBehavior =
  | 'FOLLOW_BEHIND' | 'FOLLOW_IN_FRONT' | 'FLY_STRAIGHT' | 'TURN_CONSTANTLY' | 'BVR_ENGAGE' | 'AVOIDANCE' | 'TAKEOFF'
  // Wingman orders: route formation on the leader, combat spread, return to base.
  | 'WINGMAN_REJOIN' | 'WINGMAN_COVER' | 'WINGMAN_RTB'
  // An unknown aircraft: holding off the coast, then running. Silent: no radar, no shots.
  | 'UNKNOWN_LOITER' | 'UNKNOWN_RUN'
export type AISide = 'HOSTILE' | 'WINGMAN'

export class AIAircraft extends Aircraft {
  behavior: AIBehavior
  side: AISide = 'HOSTILE'
  initPositionNED: Vec3
  declare radar: Radar
  readonly gun: GunSystem
  readonly cmds: CMDS
  private readonly cmdsProgrammer = new CMDSProgrammer()
  readonly missiles: MissileSystem
  /**
   * Cooldown (sec) until next BVR shot is allowed. Decremented in update.
   *
   * Seeded so a bandit cannot launch on the frame it spawns. It used to fire on
   * tick zero — before the player had oriented, locked anything, or even read
   * the briefing off the screen — which is a spawn artifact, not a tactic. The
   * first missile now arrives after the player has had a few seconds to look at
   * the radar and react to the launch warning.
   */
  bvrFireCooldownSec = SPAWN_FIRE_DELAY_SEC
  /** Who each station's last shot was aimed at, for those still waiting on bay doors. */
  private readonly pendingShotTargets = new Map<string, string>()
  /** Cooldown (sec) until next WVR IR shot is allowed. */
  wvrFireCooldownSec = 0
  /** Skips physics/AI when the player is beyond sim cull range. */
  simCulled = false
  /**
   * Who this AI is currently fighting — a pilot for a bandit, a bandit for a
   * wingman — kept so it does not flip-flop between similar targets.
   */
  targetId: string | null = null
  /** Gives nothing away: an unknown aircraft keeps its radar off. */
  get silent(): boolean { return this.behavior === 'UNKNOWN_LOITER' || this.behavior === 'UNKNOWN_RUN' }
  get pilotProfile() { return AI_PROFILES[this.skill] }
  gunBurstLeft = 0
  gunBurstCooldown = 0
  gunBurstTargetId: string | null = null
  defenseLeft = 0
  defenseCooldown = 0
  defenseRoll = 1
  visualFight: { targetId: string; aimBiasDeg: number; stance: 'neutral' | 'offensive' | 'defensive'; dwell: number } | null = null
  /** Radio callsign for a wingman ("Two"); null for bandits. */
  callsign: string | null = null
  /** Latched terrain pull-up in progress. Owned by `applyTerrainAvoidance`. */
  terrainRecovery = false
  /** TAKEOFF: brakes released and rolling. */
  takeoffRolling = false
  /** What a TAKEOFF wingman switches to once airborne and clear; wingman commands update it. */
  afterTakeoffBehavior: AIBehavior = 'WINGMAN_REJOIN'
  /** Flight-director throttle integrator (see FlightDirector); null when not being flown by it. */
  directorThrottleI: number | null = null
  /** Leader track (unit N, E) the formation frame was last built on; kept while the leader is vertical. */
  formationTrack: [number, number] | null = null
  private directorUsedThisTick = false
  /**
   * Seconds until a crippled AI pilot ejects, counting down once the jet is
   * past saving; null while it is still worth flying.
   */
  private bailOutSec: number | null = null

  /**
   * Past saving for an AI pilot: a wing or the fins gone, or no engine left.
   * (A twin on one engine fights on.) The AI has no dead-stick landing, so it
   * rides the jet down for a moment and then gets out.
   */
  isCrippled(): boolean {
    const d = this.damage
    return d.wingLeftLost || d.wingRightLost || d.tailLost || (d.engineFailed && this.state.fuelKg > 0)
  }

  constructor(
    spec: AircraftSpec, stores: LoadedStore[], scene: THREE.Scene, behavior: AIBehavior,
    spawnPos: Vec3, spawnVel: Vec3, readonly skill: AISkill = 'REGULAR',
    readonly decisionRng: Rng = createSeededRng(Math.floor(Math.random() * 0x100000000)),
  ) {
    super(spec, stores, scene)
    this.radar = new Radar(spec)
    this.gun = new GunSystem(spec.gunSpec, scene, this.mesh)
    this.cmds = new CMDS(spec.cmdsFlareCount, spec.cmdsChaffCount)
    this.missiles = new MissileSystem(scene)
    this.behavior = behavior
    this.initPositionNED   = [...spawnPos]
    this.state.positionNED = [...spawnPos]
    this.state.velocityNED = [...spawnVel]

    // If the spawner didn't supply ARH stores, give the AI 4 nation-default rounds so
    // BVR engage actually has missiles to shoot.
    if (!stores.some(s => s.category === 'ARH_MISSILE')) {
      const arhId = spec.nation === 'USA' ? 'aim120b' : 'r77'
      const arhSpec = getMissileSpec(arhId)
      if (arhSpec) {
        const hps = spec.hardpoints.filter(h => h.compatibleTypes.includes('ARH_MISSILE')).slice(0, 4)
        for (const hp of hps) {
          this.state.loadedStores.push({
            hardpointId: hp.id,
            weaponId: arhId,
            category: 'ARH_MISSILE',
            massKg: arhSpec.massKg,
            dragPenalty: getStoreDragPenalty(arhSpec),
            remainingRounds: 1,
          })
        }
      }
    }

    if (!stores.some(s => s.category === 'IR_MISSILE')) {
      const irId = spec.nation === 'USA' ? 'aim9x' : 'r73'
      const irSpec = getMissileSpec(irId)
      if (irSpec) {
        const hps = spec.hardpoints.filter(h => h.compatibleTypes.includes('IR_MISSILE')).slice(0, 2)
        for (const hp of hps) {
          this.state.loadedStores.push({
            hardpointId: hp.id,
            weaponId: irId,
            category: 'IR_MISSILE',
            massKg: irSpec.massKg,
            dragPenalty: getStoreDragPenalty(irSpec),
            remainingRounds: 1,
          })
        }
      }
    }

    // Derive initial heading from spawn velocity so the mesh faces the right direction.
    const yawRad = Math.atan2(spawnVel[1], spawnVel[0])   // NED: atan2(East, North)
    // Spawn with a small nose-up pitch so the aircraft has positive AoA from frame 1.
    // Without this the initial CL is ~0.12 (insufficient for level flight), causing
    // the aircraft to descend several hundred metres before the altitude-hold kicks in.
    const TRIM_PITCH_RAD = 2.5 * Math.PI / 180
    const q = quatFromEulerZYX(yawRad, TRIM_PITCH_RAD, 0)
    this.state.sv = makeStateVec(spawnPos, spawnVel, q, [0, 0, 0])
    this.state.attitudeQuat = [...q]
  }

  update(controls: ControlInputs, dt: number, gunTargets: Aircraft[] = []): void {
    if (this.state.ejected) return
    const crippled = this.isCrippled()
    if (crippled) {
      // Hands off the gun; the pilot is fighting the jet, then leaving it.
      controls = { ...controls, fireGun: false }
      this.bailOutSec ??= 1.5 + Math.random() * 2.5
      this.bailOutSec -= dt
    }
    // Before the jet moves, so jet and new missile fly this tick together.
    this.bayDoors.step(dt)
    this.integrate(controls, dt)
    if (crippled && this.bailOutSec !== null && this.bailOutSec <= 0) {
      this.state.ejected = true
      return
    }
    this.cmds.update(dt)
    if (this.bvrFireCooldownSec > 0) this.bvrFireCooldownSec = Math.max(0, this.bvrFireCooldownSec - dt)
    if (this.wvrFireCooldownSec > 0) this.wvrFireCooldownSec = Math.max(0, this.wvrFireCooldownSec - dt)

    if (controls.fireGun) this.gun.fire(this.state, this.spec)
    this.gun.update(dt, gunTargets)

    // Honour CMDS dispense flags from the brain through the same sequencer and
    // ejection geometry as the player, so a bandit's flares are exactly as good
    // as yours. The brain holds the flags for the whole defence, which in P1 is
    // a pair every half second — the same as a pilot holding the key.
    const release = this.cmdsProgrammer.update(dt, {
      flare: controls.dispenseFlare,
      chaff: controls.dispenseChaff,
    })
    if (release.flare && !this.cmds.releaseFlarePair(flarePairSpawns(this.state))) this.cmdsProgrammer.stopFlares()
    if (release.chaff) {
      const bundle = chaffSpawn(this.state)
      if (!this.cmds.releaseChaff(bundle.positionNED, bundle.velocityNED)) this.cmdsProgrammer.stopChaff()
    }
  }

  /**
   * Fly a pitch rate (rad/s) through the FBW's neutral-stick attitude hold, as
   * the player's autopilot does; null hands the pitch axis back to raw stick.
   * The brain clears it every tick, so only a behaviour that sets it gets it.
   */
  setPitchRateAssist(qRadS: number | null): void {
    this.autoTrimEnabled = qRadS !== null
    this.autopilotPitchRateCmd = qRadS ?? 0
    if (qRadS !== null) this.directorUsedThisTick = true
  }

  /** Called by the brain before a behaviour runs: drops last tick's pitch assist. */
  beginBrainTick(): void {
    // A tick off the flight director restarts its throttle integrator next time.
    if (!this.directorUsedThisTick) this.directorThrottleI = null
    this.directorUsedThisTick = false
    this.autoTrimEnabled = false
    this.autopilotPitchRateCmd = 0
    // Only the flight director uses the speed brake; nothing else would retract it.
    this.state.speedBrake = false
  }

  /** Number of unfired ARH missiles still on rails. Read by BVR brain. */
  getRemainingARH(): number {
    let n = 0
    for (const s of this.state.loadedStores) {
      if (s.category === 'ARH_MISSILE' && this.canFire(s)) n++
    }
    return n
  }

  /**
   * Our own missiles still airborne against one target.
   *
   * Read by the BVR brain to hold fire while a shot is still working, instead of
   * emptying the rails at a target that may already be dead.
   */
  missilesInFlightAt(targetEntityId: string): number {
    let n = 0
    for (const m of this.missiles.getMissiles()) {
      if (m.active && m.targetEntityId === targetEntityId) n++
    }
    // One waiting for its bay doors is as good as fired.
    for (const [station, id] of this.pendingShotTargets) if (id === targetEntityId && this.bayDoors.isPending(station)) n++
    return n
  }

  /** Number of unfired IR missiles still on rails. Read by WVR brain. */
  getRemainingIR(): number {
    let n = 0
    for (const s of this.state.loadedStores) {
      if (s.category === 'IR_MISSILE' && this.canFire(s)) n++
    }
    return n
  }

  /**
   * Launch one ARH missile at the supplied target. Picks the first available
   * ARH store, decrements its rounds, and routes through the AI's MissileSystem.
   * Returns true if a missile was actually launched.
   */
  fireBVRMissile(target: Aircraft): boolean {
    const store = this.state.loadedStores.find(s => s.category === 'ARH_MISSILE' && this.canFire(s))
    if (!store) return false
    this.launchAt(store, target)
    return true
  }

  private launchAt(store: LoadedStore, target: Aircraft): void {
    this.pendingShotTargets.set(store.hardpointId, target.entityId)
    this.fireFromStation(store, (bodyM, mode) => this.missiles.launch(
      store.weaponId,
      this.state,
      target.entityId,
      this.entityId,
      [...target.state.positionNED] as [number, number, number],
      [...target.state.velocityNED] as [number, number, number],
      bodyM,
      mode,
    ))
  }

  /** Launch one IR missile at the supplied target. */
  fireIRMissile(target: Aircraft): boolean {
    const store = this.state.loadedStores.find(s => s.category === 'IR_MISSILE' && this.canFire(s))
    if (!store) return false
    this.launchAt(store, target)
    return true
  }

  /** Step AI missiles forward each tick. Caller passes full target list + radar datalink. */
  updateMissiles(
    dt: number,
    targets: Aircraft[],
    playerAircraft?: Aircraft,
    groundTargets: import('../entities/GroundTarget').GroundTarget[] = [],
  ): void {
    this.missiles.update(dt, this.state, targets, playerAircraft, id => this.radar.getDatalinkTrack(id), groundTargets)
  }

  /** Targets of this jet's radar missiles still waiting on launcher datalink (not yet pitbull). */
  private datalinkMissileTargetIds(): Set<string> {
    const ids = new Set<string>()
    for (const m of this.missiles.getMissiles()) {
      if (m.active && m.guidanceMode !== 'ACTIVE' && LAUNCHER_DATALINK_MISSILES.has(m.spec.id)) ids.add(m.targetEntityId)
    }
    return ids
  }

  protected override gunFiring(): boolean { return this.gun.firing }

  override visitMovers(v: PoseVisitor): void {
    super.visitMovers(v)
    for (const r of this.gun.getRounds()) v.body(r)
    for (const m of this.missiles.getMissiles()) v.body(m)
    for (const f of this.cmds.getActiveFlares()) v.body(f)
    for (const c of this.cmds.getActiveChaffClouds()) v.body(c)
  }

  /** Its rounds and missiles, which are drawn even when the jet is too far off to be. */
  updateWeaponMeshes(dt: number): void {
    this.gun.updateMeshes()
    this.missiles.updateMeshes(dt)
  }

  override dispose(): void {
    this.gun.dispose()
    this.missiles.dispose()
    super.dispose()
  }

  /**
   * Remove the airframe from the world mid-session but hand back its missile
   * system, so rounds already in the air keep flying after the shooter dies.
   *
   * Deliberately avoids `MissileSystem.dispose()`: that releases the scene's
   * shared explosion pool, which would wipe every explosion on screen —
   * including the one that just killed this aircraft.
   */
  retireKeepingMissiles(): MissileSystem {
    this.gun.dispose()
    super.dispose()
    return this.missiles
  }

  /**
   * Hostile radar vs its bandit: range-based track + STT. While missiles it fired at
   * other aircraft still need midcourse updates, it stays in TWS on the bandit and
   * those earlier targets instead, so switching targets does not orphan its shots.
   *
   * @param others — aircraft its earlier missiles may be aimed at (candidates only;
   *   just the ones a datalink missile is actually on are tracked).
   */
  updateRadarVsBandit(dt: number, bandit: Aircraft, others: Aircraft[] = []): void {
    if (this.silent) this.radar.state.mode = 'OFF'
    if (this.state.ejected || this.silent) return
    const bid = bandit.entityId
    const supported = this.datalinkMissileTargetIds()
    supported.delete(bid)
    const tracked = [bandit, ...others.filter(o => supported.has(o.entityId))]
    const multiTarget = tracked.length > 1
    // STT feeds datalink to its one target only, so drop it before the scan when other shots need support.
    if (multiTarget && this.radar.state.mode === 'STT') this.radar.unlockSTT()
    this.radar.update(dt, this.state, tracked, true)
    if (!this.radar.getTrack(bid)) return
    this.radar.state.selectedTrackId = bid
    if (multiTarget) return
    // Re-lock on a target switch too, or a bandit that turned onto a new pilot
    // kept its STT (and its missiles' datalink) on the old one.
    if (this.radar.state.mode !== 'STT' || this.radar.state.sttTargetId !== bid) this.radar.lockSTT(bid)
  }

}
