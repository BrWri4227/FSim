import { expect, it } from 'vitest'
import { prepareCockpitForSim } from '../aircraftmodels/core/CockpitSimAdapter'
import { B738Cockpit } from '../aircraftmodels/b738/B738Cockpit'
import { F16CCockpit } from '../aircraftmodels/f16c/F16CCockpit'
import { HornetCockpit } from '../aircraftmodels/fa18/HornetCockpit'
import { PilotBody } from './PilotBody'

it.each([['b738', B738Cockpit], ['f16c', F16CCockpit], ['fa18c', HornetCockpit]] as const)(
  'moves the pilot with the cockpit controls in %s', (id, Model) => {
    const cockpit = prepareCockpitForSim(id, new Model())
    const root = cockpit.getObjectByName('cockpit_root')!
    const pilot = new PilotBody(root)
    pilot.update(0, true)
    const parts = ['StickHand', 'ThrottleHand', 'LeftBoot', 'RightBoot']
    const pose = () => parts.map(name => root.getObjectByName(name)!.position.clone())
    const before = pose()
    for (let i = 0; i < 24; i++) cockpit.setControls(1, 1, 1, 1)
    pilot.update(0, true)
    const after = pose()
    after.forEach((v, i) => expect(v.distanceTo(before[i]!)).toBeGreaterThan(0.01))
    expect(after[2]!.z).toBeGreaterThan(before[2]!.z)
    expect(after[3]!.z).toBeLessThan(before[3]!.z)
    pilot.update(0, false)
    expect(pilot.group.visible).toBe(false)
    pilot.dispose()
    expect(root.getObjectByName('PilotBody')).toBeUndefined()
  })
