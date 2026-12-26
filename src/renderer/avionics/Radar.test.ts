import { describe, expect, it } from 'vitest'
import { Radar } from './Radar'
import { F16C } from '../data/aircraft/f16c'
import type { Aircraft } from '../entities/Aircraft'
import type { GroundTarget } from '../entities/GroundTarget'
import type { AircraftState } from '../types/aircraft'

const DT = 1 / 60

const own = {
  positionNED: [0, 0, -5000],
  velocityNED: [250, 0, 0],
  attitudeQuat: [1, 0, 0, 0],
} as unknown as AircraftState

function bandit(north: number): Aircraft {
  return {
    entityId: 'bandit',
    spec: F16C,
    state: { positionNED: [north, 0, -5000], velocityNED: [0, 0, 0], ejected: false },
    damage: { structuralFailure: false, zones: { ENGINE: 0, FUSELAGE: 0, COCKPIT: 0 } },
  } as unknown as Aircraft
}

function run(radar: Radar, target: Aircraft, seconds: number, skipBeamCheck = false): void {
  for (let i = 0; i < seconds / DT; i++) radar.update(DT, own, [target], skipBeamCheck)
}

/** A radar that already holds a track on a bandit ahead. */
function tracking(north = 10_000): { radar: Radar; target: Aircraft } {
  const radar = new Radar(F16C)
  const target = bandit(north)
  radar.update(DT, own, [target], true)
  return { radar, target }
}

describe('radar lock', () => {
  it('does not report a track-while-scan contact as a lock', () => {
    const { radar } = tracking()
    expect(radar.state.tracks).toHaveLength(1)
    expect(radar.getSttTargetId()).toBeNull()
  })

  it('holds a lock on a target ahead', () => {
    const { radar, target } = tracking()
    radar.lockSelectedTarget()
    run(radar, target, 3)
    expect(radar.getSttTargetId()).toBe('bandit')
  })

  it('breaks the lock once the target stays behind, and refuses to re-lock', () => {
    const { radar, target } = tracking()
    radar.lockSelectedTarget()
    target.state.positionNED = [-8000, 0, -5000]
    run(radar, target, 0.5)
    expect(radar.getSttTargetId()).toBe('bandit')   // still inside the memory window
    run(radar, target, 1)
    expect(radar.getSttTargetId()).toBeNull()
    radar.lockSelectedTarget()
    expect(radar.getSttTargetId()).toBeNull()
  })

  it('leaves AI radar locks unrestricted', () => {
    const { radar, target } = tracking()
    radar.lockSTT('bandit')
    target.state.positionNED = [-8000, 0, -5000]
    run(radar, target, 3, true)
    expect(radar.getSttTargetId()).toBe('bandit')
  })
})

describe('radar scope range', () => {
  it('fits the scale to the contact', () => {
    const { radar, target } = tracking(12_000)
    expect(radar.state.rangeModeM).toBe(18520)      // 10 nm
    target.state.positionNED = [30_000, 0, -5000]
    run(radar, target, 0.1, true)
    expect(radar.state.rangeModeM).toBe(37040)      // 20 nm
  })

  it('searches at 40 nm with no contacts', () => {
    const radar = new Radar(F16C)
    radar.update(DT, own, [])
    expect(radar.state.rangeModeM).toBe(74080)
  })
})

describe('radar search coverage', () => {
  /** Bandit at the given body azimuth/elevation (level own-ship, nose north), 15 km out. */
  function banditAt(azDeg: number, elDeg: number): Aircraft {
    const r = 15_000, az = azDeg * Math.PI / 180, el = elDeg * Math.PI / 180
    const b = bandit(0)
    b.state.positionNED = [r * Math.cos(el) * Math.cos(az), r * Math.cos(el) * Math.sin(az), -5000 - r * Math.sin(el)]
    return b
  }
  /** One full search frame plus margin. */
  const FRAME_SEC = 8

  it.each([
    [40, 20], [-50, -20], [55, 0], [0, 22], [-30, -12],
  ])('finds a bandit off-boresight at az %i°, el %i°', (az, el) => {
    const radar = new Radar(F16C)
    run(radar, banditAt(az, el), FRAME_SEC)
    expect(radar.state.tracks.map(t => t.entityId)).toContain('bandit')
  })

  it('does not jump over a contact at a low frame rate', () => {
    const radar = new Radar(F16C)
    const target = banditAt(25, 0)
    for (let i = 0; i < FRAME_SEC / 0.25; i++) radar.update(0.25, own, [target])
    expect(radar.state.tracks).toHaveLength(1)
  })

  it('still cannot see behind the beam limits', () => {
    const radar = new Radar(F16C)
    run(radar, banditAt(90, 0), FRAME_SEC)
    expect(radar.state.tracks).toHaveLength(0)
  })
})

describe('multi-target datalink', () => {
  function contact(id: string, north: number, east: number): Aircraft {
    const a = bandit(north)
    ;(a as { entityId: string }).entityId = id
    a.state.positionNED = [north, east, -5000]
    return a
  }
  const a = contact('a', 15_000, -2_000)
  const b = contact('b', 20_000, 3_000)

  it('supports every firm TWS track at once', () => {
    const radar = new Radar(F16C)
    radar.update(DT, own, [a, b], true)
    expect(radar.state.mode).toBe('TWS')
    expect(radar.getDatalinkTrack('a')).toBeDefined()
    expect(radar.getDatalinkTrack('b')).toBeDefined()
  })

  it('offers each TWS track in turn as the launch target', () => {
    const radar = new Radar(F16C)
    radar.update(DT, own, [a, b], true)
    const first = radar.getLaunchTrackId()
    radar.selectNextTrack()
    const second = radar.getLaunchTrackId()
    expect(new Set([first, second])).toEqual(new Set(['a', 'b']))
  })

  it('supports only the locked target in STT', () => {
    const radar = new Radar(F16C)
    radar.update(DT, own, [a, b], true)
    radar.lockSTT('a')
    radar.update(DT, own, [a, b], true)
    expect(radar.getDatalinkTrack('a')).toBeDefined()
    expect(radar.getDatalinkTrack('b')).toBeUndefined()
    expect(radar.getLaunchTrackId()).toBe('a')
  })

  it('drops support for a TWS track the scan has not revisited', () => {
    const radar = new Radar(F16C)
    radar.update(DT, own, [a, b], true)
    // Keep both alive but stop the beam hitting them (no skipBeamCheck, both outside every bar).
    const high = contact('a', 15_000, -2_000)
    high.state.positionNED = [3_000, 0, -12_000]   // ~67° up: above the top bar
    for (let i = 0; i < 9 / 0.25; i++) radar.update(0.25, own, [high, b])
    expect(radar.getDatalinkTrack('a')).toBeUndefined()
  })
})

const RAD = Math.PI / 180

/** Own-ship nose north at the given pitch, then banked about the nose. */
function ownAt(rollDeg: number, pitchDeg = 0): AircraftState {
  const cr = Math.cos(rollDeg * RAD / 2), sr = Math.sin(rollDeg * RAD / 2)
  const cp = Math.cos(pitchDeg * RAD / 2), sp = Math.sin(pitchDeg * RAD / 2)
  return { ...own, attitudeQuat: [cr * cp, sr * cp, cr * sp, -sr * sp] }
}

/** Contact 15 km out at a compass bearing and an elevation above the horizon. */
function contactAt(id: string, bearingDeg: number, elDeg = 0): Aircraft {
  const r = 15_000, az = bearingDeg * RAD, el = elDeg * RAD
  const a = bandit(0)
  ;(a as { entityId: string }).entityId = id
  a.state.positionNED = [r * Math.cos(el) * Math.cos(az), r * Math.cos(el) * Math.sin(az), -5000 - r * Math.sin(el)]
  return a
}

function fly(radar: Radar, ownState: AircraftState, targets: Aircraft[], seconds: number): void {
  for (let i = 0; i < seconds / DT; i++) radar.update(DT, ownState, targets)
}

const ids = (radar: Radar): string[] => radar.state.tracks.map(t => t.entityId)

describe('horizon-level scan', () => {
  it.each([
    [30, 60], [40, 45], [40, -60], [-40, 60], [55, 30], [55, 80],
  ])('keeps a co-altitude contact at bearing %i° through a %i° bank', (bearing, roll) => {
    const radar = new Radar(F16C)
    const target = contactAt('a', bearing)
    fly(radar, ownAt(0), [target], 8)
    expect(ids(radar)).toEqual(['a'])
    fly(radar, ownAt(roll), [target], 20)
    expect(ids(radar)).toEqual(['a'])
  })

  it.each([25, 30, -30])('keeps a co-altitude contact ahead with the nose at %i° pitch', pitch => {
    const radar = new Radar(F16C)
    fly(radar, ownAt(0, pitch), [contactAt('a', 0)], 20)
    expect(ids(radar)).toEqual(['a'])
  })

  it.each([40, 60, 85, -50])('still searches where the nose points at %i° pitch', pitch => {
    const radar = new Radar(F16C)
    fly(radar, ownAt(0, pitch), [contactAt('a', 0, pitch)], 20)
    expect(ids(radar)).toEqual(['a'])
  })

  it('cannot see past the antenna limits, however level the scan is', () => {
    const radar = new Radar(F16C)
    // Inside the level pattern (58° across, 15° low), but 64° across from a nose 45° up.
    fly(radar, ownAt(0, 45), [contactAt('a', 55)], 20)
    expect(ids(radar)).toEqual([])
  })
})

describe('other contacts during a lock', () => {
  function locked(): { radar: Radar; a: Aircraft; b: Aircraft } {
    const radar = new Radar(F16C)
    const a = contactAt('a', 0), b = contactAt('b', 10)
    fly(radar, own, [a, b], 8)
    radar.lockSTT('a')
    return { radar, a, b }
  }

  it('drops a contact whose pilot has ejected', () => {
    const { radar, a, b } = locked()
    b.state.ejected = true
    fly(radar, own, [a, b], 0.1)
    expect(ids(radar)).toEqual(['a'])
    expect(radar.getSttTargetId()).toBe('a')
  })

  it('drops a live contact that has gone behind', () => {
    const { radar, a, b } = locked()
    b.state.positionNED = [-15_000, 0, -5000]
    fly(radar, own, [a, b], 15)
    expect(ids(radar)).toEqual(['a'])
    expect(radar.getSttTargetId()).toBe('a')
  })

  it('can launch at another contact straight after unlocking', () => {
    const { radar, a, b } = locked()
    fly(radar, own, [a, b], 15)
    radar.unlockSTT()
    radar.state.selectedTrackId = 'b'
    expect(radar.getLaunchTrackId()).toBe('b')
  })
})

describe('ground lock', () => {
  function groundLock(): { radar: Radar; target: GroundTarget; tick: () => void } {
    const radar = new Radar(F16C)
    const target = {
      entityId: 'truck', spec: { rcsM2: 20 },
      state: { destroyed: false, positionNED: [8000, 0, 0], velocityNED: [0, 0, 0] },
    } as unknown as GroundTarget
    const tick = (): void => radar.update(DT, own, [], false, [target])
    radar.toggleAirGround()
    for (let i = 0; i < 3 / DT; i++) tick()
    radar.lockSelectedTarget()
    expect(radar.state.sttTargetId).toBe('truck')
    return { radar, target, tick }
  }

  it('is released by unlock, which stays in ground mode', () => {
    const { radar } = groundLock()
    radar.unlockSTT()
    expect(radar.state.sttTargetId).toBeNull()
    expect(radar.state.mode).toBe('GMTI')
    expect(radar.state.selectedTrackId).toBe('truck')
    expect(radar.getTrack('truck')?.isSTT).toBe(false)
  })

  it('is released when the target is destroyed', () => {
    const { radar, target, tick } = groundLock()
    target.state.destroyed = true
    tick()
    expect(radar.state.sttTargetId).toBeNull()
  })

  it('is released when the target ages off the scope, leaving the cursor on nothing', () => {
    const { radar, target, tick } = groundLock()
    target.state.positionNED = [-8000, 0, 0]   // behind: alive, but never scanned
    for (let i = 0; i < 12 / DT; i++) tick()
    expect(ids(radar)).toEqual([])
    expect(radar.state.sttTargetId).toBeNull()
    radar.update(0, own, [], false, [target])
    expect(radar.state.selectedTrackId).toBeNull()
  })

  it('finds a target off to the side in a steep bank', () => {
    const radar = new Radar(F16C)
    const target = {
      entityId: 'truck', spec: { rcsM2: 20 },
      state: { destroyed: false, positionNED: [3000, -4500, 0], velocityNED: [0, 0, 0] },
    } as unknown as GroundTarget
    radar.toggleAirGround()
    for (let i = 0; i < 3 / DT; i++) radar.update(DT, ownAt(-60), [], false, [target])
    expect(ids(radar)).toEqual(['truck'])
  })
})
