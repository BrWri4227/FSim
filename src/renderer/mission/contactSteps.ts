/**
 * What a pilot does to get an answer from an unknown aircraft: close in, call it,
 * rock his wings, drop flares. Pure: fed once a tick with where he is.
 */
import type { MissionObjective, ObjectiveType } from '../types/mission'

/** The unknown is in sight. */
export const SIGHT_RANGE_M = 5000
/** Close enough for it to see a signal. */
export const ALONGSIDE_M = 500
export const HOLD_SEC = 10
/** A wing rock is right, left, right (or the reverse) past this bank... */
const ROCK_BANK_DEG = 20
const ROCKS = 3
/** ...within this long. */
const ROCK_WINDOW_SEC = 12

const CONTACT_TYPES = ['intercept', 'hail', 'wing_rock', 'signal_flares'] as const
export type ContactType = typeof CONTACT_TYPES[number]

export const isContactType = (type: ObjectiveType): type is ContactType =>
  (CONTACT_TYPES as readonly ObjectiveType[]).includes(type)

export interface ContactSample {
  dt: number
  /** To the unknown; Infinity while it is not in the world. */
  rangeM: number
  rollDeg: number
  /** Left in the dispenser. */
  flares: number
}

export class ContactSteps {
  private objectiveId: string | null = null
  private alongside = false
  private heldSec = 0
  private flares = 0
  private side = 0
  private rocks: number[] = []
  private clockSec = 0
  private noFlares = false

  /** True on a tick that finds the objective met. */
  update(objective: Pick<MissionObjective, 'id' | 'type'> | null, { dt, rangeM, rollDeg, flares }: ContactSample): boolean {
    if ((objective?.id ?? null) !== this.objectiveId) {
      this.objectiveId = objective?.id ?? null
      this.heldSec = this.side = 0
      this.rocks = []
      this.flares = flares
    }
    const dropped = flares < this.flares
    this.flares = flares
    this.noFlares = flares < 2
    this.alongside = rangeM <= ALONGSIDE_M
    this.clockSec += dt
    this.heldSec = this.alongside ? this.heldSec + dt : Math.max(0, this.heldSec - dt)
    switch (objective?.type) {
      case 'intercept': return rangeM <= SIGHT_RANGE_M
      case 'hail': return this.heldSec >= HOLD_SEC
      case 'wing_rock': return this.rocked(rollDeg)
      case 'signal_flares': return this.alongside && (dropped || (this.noFlares && this.heldSec >= HOLD_SEC))
      default: return false
    }
  }

  /** What to do next, for the HUD. */
  hint(type: ContactType): string {
    if (type === 'intercept') return ''
    if (!this.alongside) return `CLOSE TO ${ALONGSIDE_M} M`
    if (type === 'wing_rock') return `ROCK WINGS ${Math.min(this.rocks.length, ROCKS)}/${ROCKS}`
    if (type === 'signal_flares' && !this.noFlares) return 'DROP FLARES'
    return `HOLD ${Math.min(HOLD_SEC, Math.floor(this.heldSec))}/${HOLD_SEC} S`
  }

  private rocked(rollDeg: number): boolean {
    if (!this.alongside) {
      this.rocks = []
      this.side = 0
      return false
    }
    this.rocks = this.rocks.filter(at => this.clockSec - at <= ROCK_WINDOW_SEC)
    if (this.rocks.length === 0) this.side = 0
    const side = rollDeg > ROCK_BANK_DEG ? 1 : rollDeg < -ROCK_BANK_DEG ? -1 : 0
    if (side !== 0 && side !== this.side) {
      this.side = side
      this.rocks.push(this.clockSec)
    }
    return this.rocks.length >= ROCKS
  }
}
