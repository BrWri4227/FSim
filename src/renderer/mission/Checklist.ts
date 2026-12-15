/**
 * Optional preflight checklist (roadmap item 21).
 *
 * Each item reads the real cockpit state, so a switch flipped with the
 * keyboard ticks its line too, and clicking an item performs the action on the
 * aircraft. Nothing here keeps its own idea of what is set. Acknowledge-only
 * items (fuel, ready) remember the click because there is no switch behind them.
 */
import type { AircraftState } from '../types/aircraft'

export interface ChecklistTarget {
  state: Pick<AircraftState, 'flaps' | 'speedBrake' | 'gLimiterOff' | 'throttle' | 'fuelKg' | 'onGround'>
  radarMode(): string
  setRadarOn(): void
  setThrottle(value: number): void
}

export interface ChecklistItem {
  requires?: string
  id: string
  label: (t: ChecklistTarget) => string
  done: (t: ChecklistTarget, acked: ReadonlySet<string>) => boolean
  act: (t: ChecklistTarget) => void
}

export const PREFLIGHT_ITEMS: readonly ChecklistItem[] = [
  { id: 'throttle', label: () => 'Throttle — IDLE', done: t => t.state.throttle <= 0.1, act: t => t.setThrottle(0) },
  { id: 'flaps', label: () => 'Flaps — TAKEOFF', done: t => t.state.flaps === 1, act: t => { t.state.flaps = 1 } },
  { id: 'speedbrake', label: () => 'Speed brake — IN', done: t => !t.state.speedBrake, act: t => { t.state.speedBrake = false } },
  { id: 'glimiter', label: () => 'G-limiter — ON', done: t => !t.state.gLimiterOff, act: t => { t.state.gLimiterOff = false } },
  { id: 'radar', label: () => 'Radar — ON', done: t => t.radarMode() !== 'OFF', act: t => t.setRadarOn() },
  {
    id: 'fuel', label: t => `Fuel — ${Math.round(t.state.fuelKg).toLocaleString()} kg, checked`,
    done: (_t, acked) => acked.has('fuel'), act: () => undefined,
  },
  {
    id: 'ready', label: () => 'Ready for takeoff',
    done: (_t, acked) => acked.has('ready'), act: () => undefined,
  },
]

/** Game startup steps use the selected aircraft's engine count. */
export function startupItems(name: string, engines: number, start: () => void): ChecklistItem[] {
  const steps: ChecklistItem[] = []
  const add = (id: string, title: string, action: () => void) => {
    const previous = steps.at(-1)
    steps.push({ id, label: () => title, done: (_, acked) => acked.has(id), act: action,
      requires: previous?.id })
  }
  add('power', name + ' / power on', () => {})
  for (let i = 1; i <= engines; i++) {
    add('start' + i, 'Start engine ' + i, i === engines ? start : () => {})
  }
  return [...steps, ...PREFLIGHT_ITEMS]
}

/** Checklist progress. Lives in the flight session so pause and resume keep it. */
export class Checklist {
  readonly acked = new Set<string>()
  constructor(private target: ChecklistTarget, readonly items: readonly ChecklistItem[] = PREFLIGHT_ITEMS) {}

  isDone(item: ChecklistItem): boolean {
    return item.done(this.target, this.acked)
  }

  label(item: ChecklistItem): string {
    return item.label(this.target)
  }

  /** Perform one item. "Ready" only counts once everything above it is done. */
  complete(item: ChecklistItem): void {
    if (item.requires && (!this.acked.has(item.requires) || this.acked.has(item.id))) return
    if (item.id === 'ready' && !this.items.every(i => i.id === 'ready' || this.isDone(i))) return
    item.act(this.target)
    this.acked.add(item.id)
  }

  /** Skip to ready: set every switch and acknowledge everything. */
  skip(): void {
    for (const item of this.items) {
      item.act(this.target)
      this.acked.add(item.id)
    }
  }

  get allDone(): boolean {
    return this.items.every(i => this.isDone(i))
  }
}
