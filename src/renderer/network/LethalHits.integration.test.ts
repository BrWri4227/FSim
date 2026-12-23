import { describe, expect, it } from 'vitest'
import { Scene } from 'three'
import { multiplayerClients, pushState, waitFor } from '../../test/multiplayerClients'
import { MAX_HIT_SEVERITY } from '../../shared/network/validation'
import { F16C } from '../data/aircraft/f16c'
import { getStoreDragPenalty, MISSILE_SPECS } from '../data/weapons/catalog'
import { PlayerAircraft } from '../entities/PlayerAircraft'
import type { Vec3 } from '../types/common'
import { MissileSystem } from '../weapons/MissileSystem'
import { CombatBatcher } from './CombatBatcher'
import type { AirHit, HitEvent } from './MultiplayerTypes'

const { startServer, joinClient } = multiplayerClients()
const shooterPosition: Vec3 = [-2000, 0, -5000]
const targetPosition: Vec3 = [0, 0, -5000]

function missileHit(weaponId: string, shooterId: string, targetId: string, offsetRadii = 0): HitEvent {
  const spec = MISSILE_SPECS[weaponId]!
  const scene = new Scene()
  const shooter = new PlayerAircraft(F16C, [{
    hardpointId: F16C.hardpoints[0]!.id,
    weaponId,
    category: spec.category,
    massKg: spec.massKg,
    dragPenalty: getStoreDragPenalty(spec),
    remainingRounds: 1,
  }], scene, true, false)
  const target = new PlayerAircraft(F16C, [], scene, true, false)
  const missiles = new MissileSystem(scene)
  const hits: HitEvent[] = []

  try {
    Object.defineProperty(target, 'entityId', { value: targetId })
    shooter.state.positionNED = [...shooterPosition]
    shooter.state.velocityNED = [250, 0, 0]
    shooter.state.attitudeQuat = [1, 0, 0, 0]
    target.state.positionNED = [...targetPosition]
    target.state.velocityNED = [0, 0, 0]
    target.state.attitudeQuat = [1, 0, 0, 0]
    missiles.setCombatEventSink(event => {
      if (event.kind !== 'HIT' || !event.zone) return
      hits.push({
        sourceId: event.shooterId,
        targetId: event.targetId,
        zone: event.zone,
        severity: event.damage,
        weapon: 'MISSILE',
      })
    })
    missiles.launch(weaponId, shooter.state, targetId, shooterId, target.state.positionNED, target.state.velocityNED)
    const missile = missiles.getMissiles()[0]!
    missile.positionNED = [targetPosition[0], targetPosition[1] + spec.lethalRadiusM * offsetRadii, targetPosition[2]]
    missile.velocityNED = [-1000, 0, 0]
    missile.ageSec = 2
    missile.burnActive = false
    missiles.update(1 / 60, shooter.state, [target], undefined, id => id === targetId ? target.state : undefined)
    expect(hits, `combat events from ${weaponId}`).toHaveLength(1)
    return hits[0]!
  } finally {
    missiles.dispose()
    target.dispose()
    shooter.dispose()
  }
}

describe('multiplayer missile hits', () => {
  async function deliverHit(offsetRadii: number): Promise<HitEvent> {
    const server = await startServer()
    const shooter = await joinClient(server.port, 'Shooter', 'f16c', 'BLUE')
    const victim = await joinClient(server.port, 'Victim', 'f16c', 'RED')
    pushState(shooter, shooterPosition)
    pushState(victim, targetPosition)
    await waitFor(() => shooter.getRemoteSnapshots()[0]?.state?.positionNED[0] === targetPosition[0] &&
      victim.getRemoteSnapshots()[0]?.state?.positionNED[0] === shooterPosition[0], 'player states did not propagate')

    const hit = missileHit('aim120b', shooter.getLocalPlayerId()!, victim.getLocalPlayerId()!, offsetRadii)
    const batcher = new CombatBatcher()
    batcher.add(hit)
    shooter.sendCombatBatch(batcher.flushNow()!)
    const { sourceId, targetId, weapon, zone, severity } = hit
    let delivered: AirHit[] = []
    await expect.poll(() => {
      delivered = delivered.concat(victim.consumeInboundHits())
      return delivered
    }, { timeout: 1500 }).toEqual([{ sourceId, targetId, weapon, parts: [[zone, severity, 1]] }])
    expect(shooter.consumeInboundHits()).toEqual([])
    return hit
  }

  it('a dead-centre missile hit reaches the player it struck', async () => {
    const hit = await deliverHit(0)
    expect(hit.severity).toBeCloseTo(1.15)
  })

  it('delivers a glancing hit at a lower severity', async () => {
    const hit = await deliverHit(0.6)
    expect(hit.severity).toBeGreaterThan(0)
    expect(hit.severity).toBeLessThan(missileHit('aim120b', 'shooter', 'victim').severity)
  })

  it('no missile in the catalog can exceed the accepted severity', () => {
    for (const [id, spec] of Object.entries(MISSILE_SPECS)) {
      if (spec.category === 'AGM_MISSILE') continue
      expect(missileHit(id, 'shooter', 'victim').severity, id).toBeLessThanOrEqual(MAX_HIT_SEVERITY.MISSILE)
    }
  })
})
