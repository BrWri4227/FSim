import { expect, it, vi } from 'vitest'
import { CombatRadio } from './CombatRadio'

it('interrupts routine text, replaces superseded contacts and drops expired reports', () => {
  const present = vi.fn()
  const radio = new CombatRadio(present)
  radio.submit(0, 'Wingman: Guns')
  radio.submit(1, 'AWACS: First contact', false, 'contact')
  radio.submit(1.1, 'AWACS: Updated contact', false, 'contact')
  radio.submit(1.2, 'Wingman: Immediate threat', true)
  radio.tick(4.3)
  expect(present.mock.calls.flat()).toEqual(['Wingman: Guns', 'Wingman: Immediate threat', 'AWACS: Updated contact'])
  radio.submit(5, 'AWACS: Old contact', false, 'contact')
  radio.tick(20)
  expect(present).toHaveBeenCalledTimes(3)
})
