import { expect, it } from 'vitest'
import { actions } from './PilotPreferences'
import { keyboardGroups, quickGroups } from './controlsReference'

it('lists each remappable command exactly once in the full keyboard', () => {
  expect(keyboardGroups.flatMap(group => group.actions).sort()).toEqual([...actions].sort())
})

it('keeps the launch shortcuts unique and grouped under distinct headings', () => {
  for (const groups of [keyboardGroups, quickGroups]) {
    expect(new Set(groups.map(group => group.label)).size).toBe(groups.length)
    expect(groups.every(group => group.actions.length > 0)).toBe(true)
  }
  const quick = quickGroups.flatMap(group => group.actions)
  expect(new Set(quick).size).toBe(quick.length)
  expect(quick.every(a => actions.includes(a))).toBe(true)
})
