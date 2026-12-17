/**
 * A jet whose spec says it has no radar must not get radar tracks or a radar
 * lock through any key, or the gunsight, HUD and MFDs would show a lock the
 * menus and mission text say the jet cannot make (review finding WR-02).
 */
import { describe, expect, it } from 'vitest'
import * as THREE from 'three'
import { A10C } from '../data/aircraft/a10c'
import { F16C } from '../data/aircraft/f16c'
import { hasOnboardRadar } from '../data/aircraft/capabilities'
import { neutralControls } from '../input/neutralControls'
import { PlayerAircraft } from './PlayerAircraft'
import type { Aircraft } from './Aircraft'
import type { AircraftSpec } from '../types/aircraft'

const DT = 1 / 60

function bandit(player: PlayerAircraft): Aircraft {
  const [n, e, d] = player.state.positionNED
  return {
    entityId: 'bandit',
    spec: F16C,
    state: { positionNED: [n + 10_000, e, d], velocityNED: [0, 0, 0], ejected: false },
    damage: { structuralFailure: false, zones: { ENGINE: 0, FUSELAGE: 0, COCKPIT: 0 } },
    getRadarInfo: () => null,   // emits nothing, so the warning receiver ignores it
  } as unknown as Aircraft
}

/** Fly a few frames with a bandit ahead, pressing next-track and then lock. */
function tryToLock(spec: AircraftSpec): PlayerAircraft {
  const player = new PlayerAircraft(spec, [], new THREE.Scene(), true, false)
  player.state.positionNED = [0, 0, -5000]
  player.state.velocityNED = [200, 0, 0]
  const target = bandit(player)
  // Let the scan sweep over the bandit (up to 6 s) before pressing any key.
  for (let i = 0; i < 6 / DT && player.radar.state.tracks.length === 0; i++) {
    player.update(DT, neutralControls(), [target])
  }
  player.update(DT, neutralControls({ radarSelectNext: true }), [target])
  player.update(DT, neutralControls({ radarLockTarget: true }), [target])
  for (let i = 0; i < 30; i++) player.update(DT, neutralControls(), [target])
  return player
}

describe('radar-free jet', () => {
  it('reads the capability from the aircraft data', () => {
    expect(hasOnboardRadar(A10C)).toBe(false)
    expect(hasOnboardRadar(F16C)).toBe(true)
  })

  it('a radar jet locks the bandit ahead (control case)', () => {
    const player = tryToLock(F16C)
    expect(player.radar.state.tracks.length).toBeGreaterThan(0)
    expect(player.radar.getSttTargetId()).toBe('bandit')
  })

  it('the A-10C builds no tracks and gets no lock from the select or lock keys', () => {
    const player = tryToLock(A10C)
    expect(player.radar.state.tracks).toHaveLength(0)
    expect(player.radar.state.selectedTrackId).toBeNull()
    expect(player.radar.getSttTargetId()).toBeNull()
  })
})
