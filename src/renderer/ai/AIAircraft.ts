import type { AircraftSpec, ControlInputs } from '../types/aircraft'
import type { Vec3 } from '../types/common'
import type { LoadedStore } from '../types/weapons'
import { Aircraft } from '../entities/Aircraft'
import { Radar } from '../avionics/Radar'
import { CMDS, flarePairSpawns } from '../avionics/CMDS'
import { CMDSProgrammer } from '../avionics/CMDSProgrammer'
import { GunSystem } from '../weapons/GunSystem'
import { MissileSystem } from '../weapons/MissileSystem'
import { getMissileSpec, getStoreDragPenalty } from '../data/weapons/catalog'
import { makeStateVec, quatFromEulerZYX } from '../utils/MathUtils'
import type * as THREE from 'three'
import { SPAWN_FIRE_DELAY_SEC } from '../mission/spawnRules'

export type AIBehavior = 'FOLLOW_BEHIND' | 'FOLLOW_IN_FRONT' | 'FLY_STRAIGHT' | 'TURN_CONSTANTLY' | 'BVR_ENGAGE' | 'WINGMAN_COVER' | 'AVOIDANCE'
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
  /** Cooldown (sec) until next WVR IR shot is allowed. */
  wvrFireCooldownSec = 0
  /** Skips physics/AI when the player is beyond sim cull range. */
  simCulled = false
  /** Who this bandit is currently fighting, kept so it does not flip-flop between pilots. */
  targetId: string | null = null

  constructor(spec: AircraftSpec, stores: LoadedStore[], scene: THREE.Scene, behavior: AIBehavior, spawnPos: Vec3, spawnVel: Vec3) {
    super(spec, stores, scene)
    this.radar = new Radar(spec)
    this.gun = new GunSystem(spec.gunSpec, scene)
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
    this.integrate(controls, dt)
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
    if (release.chaff && !this.cmds.releaseChaff(this.state.positionNED, this.state.velocityNED)) {
      this.cmdsProgrammer.stopChaff()
    }
  }

  /** Number of unfired ARH missiles still on rails. Read by BVR brain. */
  getRemainingARH(): number {
    let n = 0
    for (const s of this.state.loadedStores) {
      if (s.category === 'ARH_MISSILE' && s.remainingRounds > 0) n++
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
    return n
  }

  /** Number of unfired IR missiles still on rails. Read by WVR brain. */
  getRemainingIR(): number {
    let n = 0
    for (const s of this.state.loadedStores) {
      if (s.category === 'IR_MISSILE' && s.remainingRounds > 0) n++
    }
    return n
  }

  /**
   * Launch one ARH missile at the supplied target. Picks the first available
   * ARH store, decrements its rounds, and routes through the AI's MissileSystem.
   * Returns true if a missile was actually launched.
   */
  fireBVRMissile(target: Aircraft): boolean {
    const store = this.state.loadedStores.find(s => s.category === 'ARH_MISSILE' && s.remainingRounds > 0)
    if (!store) return false
    const hpDef = this.spec.hardpoints.find(h => h.id === store.hardpointId)
    const hpBody = hpDef?.posBodyM as [number, number, number] | undefined
    this.missiles.launch(
      store.weaponId,
      this.state,
      target.entityId,
      this.entityId,
      [...target.state.positionNED] as [number, number, number],
      [...target.state.velocityNED] as [number, number, number],
      hpBody,
    )
    store.remainingRounds = 0
    return true
  }

  /** Launch one IR missile at the supplied target. */
  fireIRMissile(target: Aircraft): boolean {
    const store = this.state.loadedStores.find(s => s.category === 'IR_MISSILE' && s.remainingRounds > 0)
    if (!store) return false
    const hpDef = this.spec.hardpoints.find(h => h.id === store.hardpointId)
    const hpBody = hpDef?.posBodyM as [number, number, number] | undefined
    this.missiles.launch(
      store.weaponId,
      this.state,
      target.entityId,
      this.entityId,
      [...target.state.positionNED] as [number, number, number],
      [...target.state.velocityNED] as [number, number, number],
      hpBody,
    )
    store.remainingRounds = 0
    return true
  }

  /** Step AI missiles forward each tick. Caller passes full target list + radar datalink. */
  updateMissiles(
    dt: number,
    targets: Aircraft[],
    playerAircraft?: Aircraft,
    groundTargets: import('../entities/GroundTarget').GroundTarget[] = [],
  ): void {
    const trackId = this.radar.getSttTargetId() ?? this.radar.state.selectedTrackId
    const track = trackId ? this.radar.getTrack(trackId) : undefined
    const radarTgtPos = track?.positionNED as [number, number, number] | undefined
    const radarTgtVel = track?.velocityNED as [number, number, number] | undefined
    this.missiles.update(dt, this.state, targets, playerAircraft, radarTgtPos, radarTgtVel, groundTargets, track?.entityId)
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

  /** Hostile radar vs the player: range-based track + STT when supported (debug-spawn AI). */
  updateRadarVsBandit(dt: number, bandit: Aircraft): void {
    if (this.state.ejected) return
    this.radar.update(dt, this.state, [bandit], true)
    const bid = bandit.entityId
    if (!this.radar.getTrack(bid)) return
    this.radar.state.selectedTrackId = bid
    // Re-lock on a target switch too, or a bandit that turned onto a new pilot
    // kept its STT (and its missiles' datalink) on the old one.
    if (this.radar.state.mode !== 'STT' || this.radar.state.sttTargetId !== bid) this.radar.lockSTT(bid)
  }

}
