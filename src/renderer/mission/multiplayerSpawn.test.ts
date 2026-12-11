import { describe, expect, it } from 'vitest'
import {
  SLOT_SPACING_M,
  VERSUS_HALF_SEPARATION_M,
  initialSpawn,
  respawnPose,
  spawnSlot,
  type MultiplayerSpawnInput,
} from './multiplayerSpawn'

const base: MultiplayerSpawnInput = {
  kind: 'versus',
  team: 'BLUE',
  slot: 0,
  scenarioPositionNED: [0, 0, -5000],
  scenarioVelocityNED: [250, 0, 0],
}

function seq(values: number[]): () => number {
  let i = 0
  return () => values[i++ % values.length]!
}

describe('spawnSlot', () => {
  it('orders by peer number, not by string', () => {
    const ids = ['peer_10', 'peer_2', 'peer_9']
    expect(spawnSlot('peer_2', ids)).toBe(0)
    expect(spawnSlot('peer_9', ids)).toBe(1)
    expect(spawnSlot('peer_10', ids)).toBe(2)
  })

  it('stays small however many peers have come and gone', () => {
    expect(spawnSlot('peer_57', ['peer_41'])).toBe(1)
  })
})

describe('initialSpawn — versus', () => {
  it('puts the two sides 30 km apart, facing each other', () => {
    const blue = initialSpawn(base)
    const red = initialSpawn({ ...base, team: 'RED' })
    expect(red.positionNED[0] - blue.positionNED[0]).toBe(2 * VERSUS_HALF_SEPARATION_M)
    expect(blue.velocityNED[0]).toBeGreaterThan(0)
    expect(red.velocityNED[0]).toBeLessThan(0)
  })

  it('spreads a side line abreast without stacking two pilots', () => {
    const poses = [0, 1, 2, 3].map(slot => initialSpawn({ ...base, slot }))
    const easts = poses.map(p => p.positionNED[1])
    expect(new Set(easts).size).toBe(4)
    expect(Math.max(...easts) - Math.min(...easts)).toBe(3 * SLOT_SPACING_M)
    for (const p of poses) expect(p.positionNED[2]).toBeLessThan(-4000)
  })
})

describe('initialSpawn — coop', () => {
  it('forms up on the scenario start along its heading', () => {
    const lead = initialSpawn({ ...base, kind: 'coop' })
    const two = initialSpawn({ ...base, kind: 'coop', slot: 1 })
    expect(lead.positionNED).toEqual([0, 0, -5000])
    // Heading north: the wingman sits to the east, same northing.
    expect(two.positionNED[0]).toBeCloseTo(0)
    expect(two.positionNED[1]).toBeCloseTo(SLOT_SPACING_M)
    expect(two.velocityNED[0]).toBeCloseTo(250)
  })
})

describe('respawnPose', () => {
  it('respawns on its own side of the map', () => {
    const blue = respawnPose(base, [], seq([0.5, 0.3, 0.7]))
    const red = respawnPose({ ...base, team: 'RED' }, [], seq([0.5, 0.3, 0.7]))
    expect(blue.positionNED[0]).toBeLessThan(0)
    expect(red.positionNED[0]).toBeGreaterThan(0)
  })

  it('picks the candidate furthest from the enemy', () => {
    // An enemy sitting on the far east of our start line.
    const enemy: [number, number, number] = [-VERSUS_HALF_SEPARATION_M, 6000, -5000]
    const pose = respawnPose(base, [enemy], seq([0, 0, 0, 0, 1, 0, 0.5, 0.5, 0]))
    expect(pose.positionNED[1]).toBeLessThan(0)
  })
})
