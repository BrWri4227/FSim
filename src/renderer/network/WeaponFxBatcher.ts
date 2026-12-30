/**
 * The local pilot's bombs and rockets, collected into one message every 0.1 s for
 * the other games to draw (RemoteOrdnance). Pictures only: hits go through
 * CombatBatcher.
 */
import { MAX_WEAPON_FX } from '../../shared/network/validation'
import type { CombatEvent } from '../combat/CombatEvents'
import { BOMB_SPECS } from '../data/weapons/bombs'
import type { Vec3 } from '../types/common'
import { BATCH_INTERVAL_SEC } from './CombatBatcher'
import type { NetWeaponFx, NetWeaponImpact, NetWeaponRelease } from './MultiplayerTypes'

/** A store in flight, as its weapon system lists it. */
export interface StoreInFlight {
  releaseId: string
  positionNED: Vec3
  velocityNED: Vec3
}

export class WeaponFxBatcher {
  /** Oldest first, each with the time it waits here counted in `ageSec`. */
  private readonly releases: Required<Omit<NetWeaponRelease, 'aimNED'>>[] = []
  private readonly impacts: Required<NetWeaponImpact>[] = []
  private ageSec = 0

  /** Take a RELEASE or an IMPACT. `inFlight` holds the store released: the event has only its jet. */
  add(e: Extract<CombatEvent, { kind: 'RELEASE' | 'IMPACT' }>, inFlight: readonly StoreInFlight[]): void {
    const { releaseId: id, weaponId } = e
    if ((e.weaponClass !== 'BOMB' && e.weaponClass !== 'ROCKET') || id === undefined) return
    if (e.kind === 'IMPACT') {
      // A cluster bomb's copy opens and lands by itself; one burst at its centre would be wrong.
      if (!BOMB_SPECS[weaponId]?.cluster) this.impacts.push({ id, weaponId, positionNED: [...e.impactNED], ageSec: 0 })
      return
    }
    const store = inFlight.find(s => s.releaseId === id)
    if (!store) return
    this.releases.push({ id, weaponId, positionNED: [...store.positionNED], velocityNED: [...store.velocityNED], ageSec: 0 })
  }

  /** The next message once it is due, or null. Call once per step. */
  flush(dtSec: number): NetWeaponFx | null {
    if (this.releases.length === 0 && this.impacts.length === 0) return null
    this.ageSec += dtSec
    // Six steps of 1/60 can sum a fraction below 0.1 in floating point.
    const due = this.ageSec + Number.EPSILON >= BATCH_INTERVAL_SEC
    const release = due ? this.releases.splice(0, MAX_WEAPON_FX) : []
    const impact = due ? this.impacts.splice(0, MAX_WEAPON_FX) : []
    for (const waiting of [...this.releases, ...this.impacts]) waiting.ageSec += dtSec
    if (!due) return null
    this.ageSec = 0
    return { ...(release.length > 0 && { release }), ...(impact.length > 0 && { impact }) }
  }
}
