/**
 * Per-session, synchronous combat event emitter.
 *
 * - `emit` stamps `t` from the injected clock and delivers in-tick, so results
 *   stay deterministic and tests stay simple.
 * - Listeners run in registration order: kind listeners first, then any-listeners.
 * - The listener arrays are copied before dispatch, so a listener that
 *   subscribes or unsubscribes during dispatch only changes later events.
 * - A listener that throws does not stop the others. The first error is
 *   rethrown once every listener has run.
 *
 * No library, render-free.
 */
import type { CombatEvent, CombatEventDraft } from './CombatEvents'

type Kind = CombatEvent['kind']
type Listener = (e: CombatEvent) => void

export class CombatEventBus {
  private readonly byKind = new Map<Kind, Listener[]>()
  private anyListeners: Listener[] = []

  constructor(private readonly clock: () => number) {}

  /** Listen for one kind of event. Returns an unsubscribe function. */
  on<K extends Kind>(kind: K, fn: (e: Extract<CombatEvent, { kind: K }>) => void): () => void {
    const listener = fn as Listener
    const list = this.byKind.get(kind)
    if (list) list.push(listener)
    else this.byKind.set(kind, [listener])
    return () => {
      const current = this.byKind.get(kind)
      if (!current) return
      const i = current.indexOf(listener)
      if (i >= 0) current.splice(i, 1)
    }
  }

  /** Listen for every event. Returns an unsubscribe function. */
  onAny(fn: (e: CombatEvent) => void): () => void {
    this.anyListeners.push(fn)
    return () => {
      const i = this.anyListeners.indexOf(fn)
      if (i >= 0) this.anyListeners.splice(i, 1)
    }
  }

  emit(draft: CombatEventDraft): void {
    const event = { ...draft, t: this.clock() } as CombatEvent
    const kindListeners = this.byKind.get(event.kind)
    // Snapshot both lists: changes made during dispatch apply to later events.
    const listeners = kindListeners && kindListeners.length > 0
      ? [...kindListeners, ...this.anyListeners]
      : [...this.anyListeners]
    let firstError: unknown = null
    let failed = false
    for (const fn of listeners) {
      try {
        fn(event)
      } catch (err) {
        if (!failed) {
          failed = true
          firstError = err
        }
      }
    }
    if (failed) throw firstError
  }
}
