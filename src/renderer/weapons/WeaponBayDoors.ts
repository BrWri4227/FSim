import type { WeaponBaySpec } from '../data/weaponBays'
import type { Vec3 } from '../types/common'

/** Trigger to doors fully open, when the missile leaves. */
export const BAY_OPEN_SEC = 0.4
/** How long the doors stay open after the last missile has left. */
export const BAY_HOLD_SEC = 1
export const BAY_CLOSE_SEC = 0.7
/** First rail bit of {@link WeaponBayDoors.openMask}; no type has more than four bays. */
const RAIL_BIT = 4

/**
 * Timing of one jet's weapon bays. A shot from a bay waits until its doors are
 * open; from any other station it goes at once. Step once per simulation tick.
 */
export class WeaponBayDoors {
  private readonly travel: number[]
  private readonly holdSec: number[]
  /** The station whose rail is out in each bay; the others stay stowed. */
  private readonly swung: (string | null)[]
  private pending: { bay: number; station: string; fire: () => void }[] = []

  constructor(readonly bays: readonly WeaponBaySpec[]) {
    this.travel = bays.map(() => 0)
    this.holdSec = bays.map(() => 0)
    this.swung = bays.map(() => null)
  }

  private bayOf(station: string): number { return this.bays.findIndex(b => b.stations.includes(station)) }

  /** How far each bay's doors are open, 0..1. */
  get openFractions(): readonly number[] { return this.travel }

  /** What peers need to draw the doors: a bit per bay commanded open, then a bit per bay with its rail out. */
  get openMask(): number {
    return this.bays.reduce((mask, _, i) => this.wantsOpen(i)
      ? mask | 1 << i | (this.swung[i] ? 1 << i + RAIL_BIT : 0) : mask, 0)
  }

  /** Fire from `station` as soon as nothing is in the way. */
  request(station: string, fire: () => void): void {
    const bay = this.bayOf(station)
    if (bay < 0) fire()
    else if (!this.isPending(station)) {
      this.pending.push({ bay, station, fire })
      if (this.bays[bay]!.swingM?.[station]) this.swung[bay] = station
    }
  }

  /** A shot from this station is waiting for its doors. */
  isPending(station: string): boolean { return this.pending.some(p => p.station === station) }

  /** Open a station's bay without firing, for stores thrown off or a peer's doors. */
  hold(station: string): void {
    const bay = this.bayOf(station)
    if (bay >= 0) this.holdSec[bay] = BAY_HOLD_SEC
  }

  /** Follow the doors of a jet flown elsewhere. */
  follow(mask: number): void {
    for (let i = 0; i < this.bays.length; i++) {
      this.holdSec[i] = mask & 1 << i ? Infinity : 0
      if (mask & 1 << i + RAIL_BIT) this.swung[i] = Object.keys(this.bays[i]!.swingM ?? {})[0] ?? null
    }
  }

  step(dt: number): void {
    for (let i = 0; i < this.bays.length; i++) {
      const open = this.wantsOpen(i), was = this.travel[i]!
      this.travel[i] = open ? Math.min(1, was + dt / BAY_OPEN_SEC) : Math.max(0, was - dt / BAY_CLOSE_SEC)
      this.holdSec[i] = Math.max(0, this.holdSec[i]! - dt)
      if (this.travel[i] === 0) this.swung[i] = null
      if (this.travel[i]! < 1 - 1e-6) continue
      const ready = this.pending.filter(p => p.bay === i)
      if (ready.length === 0) continue
      this.pending = this.pending.filter(p => p.bay !== i)
      this.holdSec[i] = BAY_HOLD_SEC
      for (const p of ready) p.fire()
    }
  }

  /** Where a station's rail has swung to from its stowed place (body axes); null for a fixed one. */
  swing(station: string): Vec3 | null {
    const bay = this.bayOf(station), out = this.bays[bay]?.swingM?.[station]
    if (!out) return null
    if (this.swung[bay] !== station) return [0, 0, 0]
    // The doors have to be half open before the rail can come through.
    const t = Math.max(0, this.travel[bay]! * 2 - 1), k = t * t * (3 - 2 * t)
    return [out[0] * k, out[1] * k, out[2] * k]
  }

  /** Shut everything and forget waiting shots. */
  reset(): void {
    this.pending = []
    this.travel.fill(0)
    this.holdSec.fill(0)
    this.swung.fill(null)
  }

  private wantsOpen(bay: number): boolean { return this.holdSec[bay]! > 0 || this.pending.some(p => p.bay === bay) }
}
