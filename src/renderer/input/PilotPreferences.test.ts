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

it('gives Say Again a key nothing else uses, the game or the session', () => {
  expect(defaults.sayAgain).toBe('F6')
  expect(validKey(defaults.sayAgain)).toBe(true)
  expect(Object.values(defaults).filter(code => code === defaults.sayAgain)).toHaveLength(1)
  expect(new Set(Object.values(defaults)).size).toBe(Object.keys(defaults).length)
  // Keys FlightSession, the HUD and the camera read directly, outside the remappable set.
  expect(['Home', 'End', 'Insert', 'Enter', 'NumpadEnter', 'Tab', 'Escape', 'KeyI', 'KeyN',
    'F1', 'F2', 'F11', 'F12']).not.toContain(defaults.sayAgain)
})

it('keeps a custom keyboard that already used F6, and moves Say Again', () => {
  const settings = restore({ keys: { fireGun: 'F6', gear: 'F7' } })
  expect(settings.keys.fireGun).toBe('F6')
  expect(settings.keys.gear).toBe('F7')
  expect(settings.keys.sayAgain).not.toBe('F6')
  expect(new Set(Object.values(settings.keys)).size).toBe(Object.keys(defaults).length)
})

it('gives the kneeboard a key nothing else uses, the game or the session', () => {
  expect(defaults.kneeboard).toBe('F7')
  expect(validKey(defaults.kneeboard)).toBe(true)
  expect(Object.values(defaults).filter(code => code === defaults.kneeboard)).toHaveLength(1)
  expect(['Home', 'End', 'Insert', 'Enter', 'NumpadEnter', 'Tab', 'Escape', 'KeyI', 'KeyN',
    'F1', 'F2', 'F11', 'F12']).not.toContain(defaults.kneeboard)
})

it('keeps a custom keyboard that already used F7, and moves the kneeboard', () => {
  const settings = restore({ keys: { fireGun: 'F7', sayAgain: 'F6' } })
  expect(settings.keys.fireGun).toBe('F7')
  expect(settings.keys.sayAgain).toBe('F6')
  expect(settings.keys.kneeboard).not.toBe('F7')
  expect(new Set(Object.values(settings.keys)).size).toBe(Object.keys(defaults).length)
})

it('leaves the kneeboard on F7 when only Say Again has to move', () => {
  const settings = restore({ keys: { fireGun: 'F6' } })
  expect(settings.keys.kneeboard).toBe('F7')
  expect(settings.keys.sayAgain).not.toBe('F6')
})

it('gives each pod control a free key of its own', () => {
  expect(defaults).toMatchObject({
    podControl: 'F8', podRecenter: 'F10', podZoomIn: 'PageUp', podZoomOut: 'PageDown', podHelp: 'ArrowDown', tgpSnap: 'ArrowUp',
  })
  expect(Object.values(defaults).every(validKey)).toBe(true)
  expect(new Set(Object.values(defaults)).size).toBe(Object.keys(defaults).length)
})

it('gives the laser F9, and moves it off a saved keyboard that already used it', () => {
  expect(defaults.laserToggle).toBe('F9')
  const settings = restore({ keys: { fireGun: 'F9', gear: 'F6' } })
  expect(settings.keys).toMatchObject({ fireGun: 'F9', gear: 'F6' })
  expect(settings.keys.laserToggle).not.toBe('F9')
  expect(validKey(settings.keys.laserToggle)).toBe(true)
  expect(new Set(Object.values(settings.keys)).size).toBe(Object.keys(defaults).length)
})

it('moves the parking brake off a saved keyboard that already used its key', () => {
  const settings = restore({ keys: { fireGun: defaults.parkingBrake } })
  expect(settings.keys.fireGun).toBe(defaults.parkingBrake)
  expect(validKey(settings.keys.parkingBrake)).toBe(true)
  expect(new Set(Object.values(settings.keys)).size).toBe(Object.keys(defaults).length)
})

it('keeps a saved keyboard that already uses the pod keys, and moves the pod actions', () => {
  const saved: Record<string, string> = {
    fireGun: 'F8', gear: 'F10', flaps: 'PageUp', brake: 'PageDown', lookBack: 'ArrowDown', speedBrake: 'ArrowUp', sayAgain: 'F6', kneeboard: 'F7',
  }
  const settings = restore({ keys: saved })
  expect(settings.keys).toMatchObject(saved)
  for (const action of ['podControl', 'podRecenter', 'podZoomIn', 'podZoomOut', 'podHelp', 'tgpSnap'] as const) {
    expect(Object.values(saved)).not.toContain(settings.keys[action])
    expect(validKey(settings.keys[action])).toBe(true)
  }
  expect(new Set(Object.values(settings.keys)).size).toBe(Object.keys(defaults).length)
})

it('keeps a full saved profile that moved Say Again onto a pod key', () => {
  // What PilotOptions persisted before the pod keys existed: every action it had.
  const before = Object.fromEntries(Object.entries(defaults).filter(([action]) => !action.startsWith('pod') && action !== 'tgpSnap'))
  const saved = { ...before, fireGun: 'F6', sayAgain: 'F8' }
  const settings = restore({ keys: saved })
  expect(settings.keys).toMatchObject(saved)
  expect(settings.keys.podControl).not.toBe('F8')
  expect(new Set(Object.values(settings.keys)).size).toBe(Object.keys(defaults).length)
})
