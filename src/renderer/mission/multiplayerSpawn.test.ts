import { describe, expect, it } from 'vitest'
import {
  FFA_RING_RADIUS_M,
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

  it('holds a slow jet to its own speed, on the same heading', () => {
    const northEast = { ...base, kind: 'coop' as const, scenarioVelocityNED: [200, 150, 0] as [number, number, number] }
    const slow = initialSpawn({ ...northEast, maxSpeedMS: 170 }).velocityNED
    expect(slow[0]).toBeCloseTo(136)
    expect(slow[1]).toBeCloseTo(102)
    expect(Math.hypot(...initialSpawn({ ...northEast, maxSpeedMS: 300 }).velocityNED)).toBeCloseTo(250)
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

describe('a slow jet', () => {
  const speed = ({ velocityNED }: { velocityNED: [number, number, number] }) => Math.hypot(...velocityNED)

  it.each([
    ['BLUE', base],
    ['RED', { ...base, team: 'RED' }],
    ['free-for-all', { ...base, freeForAll: true }],
    ['co-op', { ...base, kind: 'coop' }],
  ] satisfies [string, MultiplayerSpawnInput][])('starts and comes back at its own speed, in the same place: %s', (_, input) => {
    for (const spawn of [initialSpawn, (i: MultiplayerSpawnInput) => respawnPose(i, [], seq([0.5, 0.3, 0.7]))]) {
      const usual = spawn(input)
      const slow = spawn({ ...input, maxSpeedMS: 170 })
      expect(speed(usual)).toBeCloseTo(250)
      expect(speed(slow)).toBeCloseTo(170)
      expect(slow.positionNED).toEqual(usual.positionNED)
      expect(slow.attitudeQuat).toEqual(usual.attitudeQuat)
    }
  })
})

describe('free-for-all', () => {
  const ffa: MultiplayerSpawnInput = { ...base, freeForAll: true }

  it('puts every pilot on the ring, facing the middle, never in one spot', () => {
    const poses = [0, 1, 2, 3, 4, 5].map(slot => initialSpawn({ ...ffa, slot }))
    for (const p of poses) {
      const [n, e] = p.positionNED
      expect(Math.hypot(n, e)).toBeCloseTo(FFA_RING_RADIUS_M)
      // Velocity points back toward the centre.
      expect(n * p.velocityNED[0] + e * p.velocityNED[1]).toBeLessThan(0)
    }
    for (let i = 0; i < poses.length; i++) {
      for (let j = i + 1; j < poses.length; j++) {
        const a = poses[i]!.positionNED, b = poses[j]!.positionNED
        expect(Math.hypot(a[0] - b[0], a[1] - b[1])).toBeGreaterThan(2000)
      }
    }
  })

  it('respawns on the ring, away from the nearest pilot', () => {
    const other: [number, number, number] = [FFA_RING_RADIUS_M, 0, -5000]  // due north
    const pose = respawnPose(ffa, [other], seq([0, 0.5, 0.5, 0.5]))
    expect(Math.hypot(pose.positionNED[0], pose.positionNED[1])).toBeCloseTo(FFA_RING_RADIUS_M)
    expect(pose.positionNED[0]).toBeLessThan(0)  // the southern half
  })
})
