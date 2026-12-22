import { expect, it } from 'vitest'
import { HUD } from './HUD'

it('makes room for the newest caption, never at the cost of a higher priority', () => {
  const hud: HUD = Object.assign(Object.create(HUD.prototype), { captions: [] })
  hud.showCaption('PULL UP', 3)
  for (const text of ['Two: Fox 2', 'Two: Guns', 'AWACS: Incoming missile']) hud.showCaption(text, 2)
  expect(hud['captions'].map(c => c.text)).toEqual(['PULL UP', 'AWACS: Incoming missile', 'Two: Guns'])
})
