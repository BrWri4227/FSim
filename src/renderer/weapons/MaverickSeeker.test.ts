import { describe, expect, it } from 'vitest'
import type { GroundTarget } from '../entities/GroundTarget'
import { resolveMaverickSeeker } from './MaverickSeeker'

const vehicle = { state: { destroyed: false } } as GroundTarget

describe('game seeker state', () => {
  it('prefers a tracked game vehicle and otherwise uses the forward game marker', () => {
    expect(resolveMaverickSeeker({
      weaponId: 'agm65d', night: false, boresight: null, podTrack: vehicle,
      code: 1688, matchesMark: () => false,
    })).toMatchObject({ source: 'POD', target: vehicle, text: 'LOCK' })
    expect(resolveMaverickSeeker({
      weaponId: 'agm65d', night: false, boresight: vehicle, podTrack: null,
      code: 1688, matchesMark: () => false,
    })).toMatchObject({ source: 'BORESIGHT', target: vehicle, text: 'LOCK' })
  })
})
