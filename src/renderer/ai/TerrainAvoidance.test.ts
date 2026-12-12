import { describe, expect, it } from 'vitest'
import { neutralControls } from '../input/neutralControls'
import type { Vec3 } from '../types/common'
import {
  applyTerrainAvoidance,
  liftSpawnClearOfTerrain,
  MIN_SPAWN_AGL_M,
  type TerrainAvoidanceSubject,
  type TerrainSampler,
} from './TerrainAvoidance'

const flat = (h: number): TerrainSampler => () => h
/** Flat at 0 m, then a 2000 m ridge from 3 km north onward. */
const ridgeNorth: TerrainSampler = p => (p[0] > 3000 ? 2000 : 0)

function jet(pos: Vec3, vel: Vec3, rollDeg = 0): TerrainAvoidanceSubject {
  return {
    state: { positionNED: pos, velocityNED: vel, rollDeg, vviMps: -vel[2] },
    terrainRecovery: false,
  }
}

describe('applyTerrainAvoidance', () => {
  it('leaves commands alone with the ground far away', () => {
    const self = jet([0, 0, -5000], [250, 0, 0])
    const cmd = neutralControls({ pitch: -0.4, roll: 0.7, throttle: 0.8 })
    expect(applyTerrainAvoidance(self, cmd, flat(0))).toEqual(cmd)
    expect(self.terrainRecovery).toBe(false)
  })

  it('pulls out of a steep dive at the ground, wings level and weapons held', () => {
    const self = jet([0, 0, -1200], [200, 0, 200], 70)
    const out = applyTerrainAvoidance(self, neutralControls({ pitch: -0.6, fireMissile: true }), flat(0))
    expect(self.terrainRecovery).toBe(true)
    expect(out.roll).toBeLessThan(0)       // rolling out of the right bank
    expect(out.throttle).toBe(1)
    expect(out.fireMissile).toBe(false)
  })

  it('does not pull while inverted, only rolls upright', () => {
    const self = jet([0, 0, -400], [250, 0, 60], 170)
    const out = applyTerrainAvoidance(self, neutralControls(), flat(0))
    expect(self.terrainRecovery).toBe(true)
    expect(out.pitch).toBe(0)
    expect(Math.abs(out.roll)).toBe(1)
  })

  it('climbs for a ridge ahead in level flight', () => {
    const self = jet([0, 0, -2100], [250, 0, 0])
    const out = applyTerrainAvoidance(self, neutralControls({ pitch: -0.3 }), ridgeNorth)
    expect(out.pitch).toBeGreaterThan(0)
  })

  it('stays latched until climbing clear', () => {
    const self = jet([0, 0, -200], [250, 0, 30])
    applyTerrainAvoidance(self, neutralControls(), flat(0))
    expect(self.terrainRecovery).toBe(true)
    self.state.positionNED = [0, 0, -600]
    self.state.velocityNED = [250, 0, 0]
    self.state.vviMps = 0
    applyTerrainAvoidance(self, neutralControls(), flat(0))
    expect(self.terrainRecovery).toBe(true)
    self.state.positionNED = [0, 0, -1500]
    self.state.velocityNED = [240, 0, -20]
    self.state.vviMps = 20
    applyTerrainAvoidance(self, neutralControls(), flat(0))
    expect(self.terrainRecovery).toBe(false)
  })
})

describe('liftSpawnClearOfTerrain', () => {
  it('lifts a spawn at runway height above a hill', () => {
    const pos = liftSpawnClearOfTerrain([45000, 0, -50], flat(1200))
    expect(-pos[2]).toBe(1200 + MIN_SPAWN_AGL_M)
  })

  it('keeps a spawn that is already high', () => {
    expect(liftSpawnClearOfTerrain([0, 0, -6000], flat(500))[2]).toBe(-6000)
  })
})
