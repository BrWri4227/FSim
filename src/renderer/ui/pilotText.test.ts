import { expect, it, vi } from 'vitest'
import { pilotText } from './pilotText'
import { AIRCRAFT_ROSTER } from '../data/aircraft/catalog'
import { isValidProfile } from '../../shared/network/validation'

it('renders pilot labels as literal text', () => {
  vi.stubGlobal('document', { createElement: () => ({ style: {} }) })
  try {
    const name = 'A & B <wing>'
    const span = pilotText(name)
    expect(span.textContent).toBe(name)
    expect(span.innerHTML).toBeUndefined()
  } finally {
    vi.unstubAllGlobals()
  }
})

it('accepts all catalog aircraft and rejects unknown IDs', () => {
  for (const { id } of AIRCRAFT_ROSTER) expect(isValidProfile({ aircraftId: id })).toBe(true)
  expect(isValidProfile({ aircraftId: 'unknown' })).toBe(false)
})
