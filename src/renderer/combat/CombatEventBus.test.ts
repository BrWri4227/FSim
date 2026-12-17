/**
 * Edge tests for the per-session combat event bus: empty bus, delivery order,
 * subscribe and unsubscribe during dispatch, a throwing subscriber, and the
 * clock stamp. Each test builds its own bus.
 */
import { describe, expect, it } from 'vitest'
import { CombatEventBus } from './CombatEventBus'
import type { CombatEventDraft } from './CombatEvents'

const HIT: CombatEventDraft = {
  kind: 'HIT',
  shooterId: 'player',
  targetId: 'bandit',
  targetKind: 'AIR',
  weaponId: 'm61a1',
  weaponClass: 'GUN',
  zone: 'FUSELAGE',
  damage: 0.22,
  impactNED: [0, 0, -5000],
}

const DESTROYED: CombatEventDraft = {
  kind: 'DESTROYED',
  targetId: 'bandit',
  targetKind: 'AIR',
  targetDisplayName: 'MiG-29',
  friendlyToLocal: false,
  killerId: 'player',
  weaponClass: 'GUN',
}

describe('CombatEventBus', () => {
  it('emitting with no subscribers is a no-op and does not throw', () => {
    const bus = new CombatEventBus(() => 0)
    expect(() => bus.emit(HIT)).not.toThrow()
  })

  it('delivers to subscribers in registration order', () => {
    const bus = new CombatEventBus(() => 0)
    const calls: string[] = []
    bus.on('HIT', () => { calls.push('a') })
    bus.onAny(() => { calls.push('any') })
    bus.on('HIT', () => { calls.push('b') })
    bus.on('HIT', () => { calls.push('c') })
    bus.emit(HIT)
    expect(calls).toEqual(['a', 'b', 'c', 'any'])
  })

  it('delivers events in emission order: HIT then DESTROYED', () => {
    const bus = new CombatEventBus(() => 0)
    const kinds: string[] = []
    bus.onAny(e => { kinds.push(e.kind) })
    const hits: string[] = []
    bus.on('HIT', e => { hits.push(e.targetId) })
    bus.on('DESTROYED', e => { hits.push(`destroyed:${e.targetId}`) })
    bus.emit(HIT)
    bus.emit(DESTROYED)
    expect(kinds).toEqual(['HIT', 'DESTROYED'])
    expect(hits).toEqual(['bandit', 'destroyed:bandit'])
  })

  it('a subscriber that unsubscribes itself during dispatch does not skip or repeat anyone', () => {
    const bus = new CombatEventBus(() => 0)
    const calls: string[] = []
    const offA = bus.on('HIT', () => { calls.push('a'); offA() })
    bus.on('HIT', () => { calls.push('b') })
    bus.on('HIT', () => { calls.push('c') })
    bus.emit(HIT)
    expect(calls).toEqual(['a', 'b', 'c'])
    calls.length = 0
    bus.emit(HIT)
    expect(calls).toEqual(['b', 'c'])
  })

  it('a subscriber that unsubscribes another during dispatch: the in-flight event still reaches it, once', () => {
    const bus = new CombatEventBus(() => 0)
    const calls: string[] = []
    bus.on('HIT', () => { calls.push('a'); offB() })
    const offB = bus.on('HIT', () => { calls.push('b') })
    bus.on('HIT', () => { calls.push('c') })
    bus.emit(HIT)
    expect(calls).toEqual(['a', 'b', 'c'])
    calls.length = 0
    bus.emit(HIT)
    expect(calls).toEqual(['a', 'c'])
  })

  it('a subscriber added during dispatch only sees later events', () => {
    const bus = new CombatEventBus(() => 0)
    const calls: string[] = []
    let added = false
    bus.on('HIT', () => {
      calls.push('a')
      if (!added) {
        added = true
        bus.on('HIT', () => { calls.push('late') })
        bus.onAny(() => { calls.push('late-any') })
      }
    })
    bus.emit(HIT)
    expect(calls).toEqual(['a'])
    calls.length = 0
    bus.emit(HIT)
    expect(calls).toEqual(['a', 'late', 'late-any'])
  })

  it('a throwing subscriber does not stop the others, and emit rethrows the first error after dispatch', () => {
    const bus = new CombatEventBus(() => 0)
    const calls: string[] = []
    const first = new Error('first')
    bus.on('HIT', () => { calls.push('a'); throw first })
    bus.on('HIT', () => { calls.push('b') })
    bus.on('HIT', () => { calls.push('c'); throw new Error('second') })
    bus.onAny(() => { calls.push('any') })
    expect(() => bus.emit(HIT)).toThrow(first)
    expect(calls).toEqual(['a', 'b', 'c', 'any'])
  })

  it('stamps t from the clock at emit time', () => {
    let now = 12.25
    const bus = new CombatEventBus(() => now)
    const ts: number[] = []
    bus.onAny(e => { ts.push(e.t) })
    bus.emit(HIT)
    now = 13.5
    bus.emit(DESTROYED)
    expect(ts).toEqual([12.25, 13.5])
  })
})
