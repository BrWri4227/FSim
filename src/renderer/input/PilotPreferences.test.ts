import { describe, expect, it } from 'vitest'
import { defaults, restore, validKey } from './PilotPreferences'

describe('pilot preferences', () => {
  it('falls back to defaults for a corrupt root', () => {
    expect(restore(null).keys).toEqual(defaults)
    expect(restore('nope').hud).toBe(100)
  })

  it('keeps valid values and rejects out-of-range ones', () => {
    const p = restore({ hud: 120, engine: 400, gust: 7, captions: false, outline: 'yes' })
    expect(p).toMatchObject({ hud: 120, engine: 80, gust: 7, captions: false, outline: true })
  })

  it('refuses reserved keys and duplicate bindings as a whole set', () => {
    expect(validKey('KeyN')).toBe(false)
    expect(validKey('KeyQ')).toBe(true)
    const dup = restore({ keys: { ...defaults, flaps: defaults.gear } })
    expect(dup.keys).toEqual(defaults)
    const reserved = restore({ keys: { ...defaults, flaps: 'Tab' } })
    expect(reserved.keys).toEqual(defaults)
  })

  it('accepts a full remap', () => {
    const free = ['KeyQ', 'KeyZ'].filter(k => !Object.values(defaults).includes(k))
    if (free.length === 0) return
    const p = restore({ keys: { ...defaults, precision: free[0] } })
    expect(p.keys.precision).toBe(free[0])
  })
})

it('preserves older custom keys when the new default is already in use', () => {
  const settings = restore({ keys: { fireGun: 'F3', lookBack: 'F4' } })
  expect(settings.keys.fireGun).toBe('F3')
  expect(settings.keys.lookBack).toBe('F4')
  expect(settings.keys.sightMode).not.toBe('F3')
  expect(settings.keys.padlockHold).not.toBe('F4')
  expect(new Set(Object.values(settings.keys)).size).toBe(Object.keys(defaults).length)
})
