/**
 * Rearming in a CAS sortie (D-15): a jet that has flown, landed safely on the
 * home runway and stopped is restored to the load it launched with. One service
 * per landing, on sim time, with nothing else about the sortie touched.
 */
import type { PlayerAircraft } from '../../entities/PlayerAircraft'
import { HOME, nearestField } from '../../scene/Fields'
import type { AircraftState } from '../../types/aircraft'
import type { LoadedStore } from '../../types/weapons'
import type { Touchdown } from '../Practice'

export const REARM_SEC = 10
/** Ground speed that still counts as stopped (m/s). */
export const REARM_STOP_MS = 1
/** Height above the ground that counts as having flown (m). */
const FLOWN_AGL_M = 30
/** Float slack so ten seconds of fixed ticks is ten seconds. */
const EPS = 1e-9

export interface RearmSample {
  jet: Pick<AircraftState, 'positionNED' | 'velocityNED' | 'onGround' | 'ejected'>
  aglM: number
  /** `safeLanding`'s verdict on the latest touchdown. */
  safe: boolean
  touchdown: Touchdown | undefined
  /** False once the mission is decided or being left: there is nothing to go back to. */
  open: boolean
}

export class CasRearm {
  /** The load as launched, taken before anything was spent from it. */
  private readonly manifest: LoadedStore[]
  /** Airborne since launch or since the last service. */
  private flown = false
  /** The touchdown already served; the landing record makes a new one per landing. */
  private served: Touchdown | null = null
  private elapsedSec = 0
  private status: string | null = null
  private replaced = 0

  constructor(private readonly player: Pick<PlayerAircraft, 'snapshotLoadout' | 'restoreLoadout' | 'gun'>) {
    this.manifest = player.snapshotLoadout()
  }

  /** The HUD line while a service is offered or running. */
  get line(): string | null {
    return this.status
  }

  /** Gun rounds loaded to replace fired ones, so the debrief can still count them. */
  get gunRoundsReplaced(): number {
    return this.replaced
  }

  cancel(): void {
    this.elapsedSec = 0
    this.status = null
  }

  /** One tick of sim time. Returns a caption on the tick the service ends. */
  update(dtSec: number, { jet, aglM, safe, touchdown, open }: RearmSample): string | null {
    if (!jet.onGround && aglM > FLOWN_AGL_M) this.flown = true
    const [north, east] = jet.positionNED
    if (!open || jet.ejected || !this.flown || !safe || !touchdown || touchdown === this.served ||
        nearestField(north, east) !== HOME) {
      this.cancel()
      return null
    }
    if (Math.hypot(jet.velocityNED[0], jet.velocityNED[1]) > REARM_STOP_MS) {
      this.elapsedSec = 0
      this.status = 'REARM   STOP ON THE RUNWAY'
      return null
    }
    this.elapsedSec += dtSec
    if (this.elapsedSec < REARM_SEC - EPS) {
      this.status = `REARMING ${Math.ceil(REARM_SEC - this.elapsedSec - EPS)} S   HOLD STILL`
      return null
    }
    this.served = touchdown
    this.flown = false
    this.cancel()
    const rounds = this.player.gun.getRoundsRemaining()
    if (!this.player.restoreLoadout(this.manifest)) return 'REARM REFUSED'
    this.replaced += this.player.gun.getRoundsRemaining() - rounds
    return 'REARMED'
  }
}
