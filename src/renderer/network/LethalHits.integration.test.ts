import { describe, expect, it, vi } from 'vitest'
import { Scene } from 'three'
import { multiplayerClients, pushState, waitFor } from '../../test/multiplayerClients'
import { MAX_HIT_SEVERITY } from '../../shared/network/validation'
import { AIAircraft } from '../ai/AIAircraft'
import type { CombatEventDraft } from '../combat/CombatEvents'
import { F16C } from '../data/aircraft/f16c'
import { getStoreDragPenalty, MISSILE_SPECS } from '../data/weapons/catalog'
import type { Aircraft } from '../entities/Aircraft'
import { NetworkAircraft } from '../entities/NetworkAircraft'
import { PlayerAircraft } from '../entities/PlayerAircraft'
import { FlightSession } from '../FlightSession'
import type { Vec3 } from '../types/common'
import { MissileSystem } from '../weapons/MissileSystem'
import { CombatBatcher } from './CombatBatcher'
import type { MultiplayerClient } from './MultiplayerClient'
import type { AirHit, HitEvent } from './MultiplayerTypes'

const { startServer, joinClient } = multiplayerClients()
const shooterPosition: Vec3 = [-2000, 0, -5000]
const targetPosition: Vec3 = [0, 0, -5000]

type Detonation = Extract<CombatEventDraft, { kind: 'HIT' }>

interface ShotOptions {
  offsetRadii?: number
  velocityNED?: Vec3
  random?: number
  proxyRadius?: number
}

function detonate(
  weaponId: string, shooterId: string, target: Aircraft, options: ShotOptions = {},
): Detonation {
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
  const targetId = target.entityId
  const missiles = new MissileSystem(scene)
  const hits: Detonation[] = []

  try {
    shooter.state.positionNED = [...shooterPosition]
    shooter.state.velocityNED = [250, 0, 0]
    shooter.state.attitudeQuat = [1, 0, 0, 0]
    target.state.positionNED = [...targetPosition]
    target.state.velocityNED = [0, 0, 0]
    target.state.attitudeQuat = [1, 0, 0, 0]
    missiles.setRng(() => options.random ?? 0.5)
    missiles.setCombatEventSink(event => { if (event.kind === 'HIT') hits.push(event) })
    missiles.launch(weaponId, shooter.state, targetId, shooterId, target.state.positionNED, target.state.velocityNED)
    const missile = missiles.getMissiles()[0]!
    if (options.proxyRadius !== undefined) missile.spec = { ...missile.spec, proxFuseRadiusM: options.proxyRadius }
    missile.positionNED = [targetPosition[0], targetPosition[1] + spec.lethalRadiusM * (options.offsetRadii ?? 0), targetPosition[2]]
    missile.velocityNED = options.velocityNED ?? [-1000, 0, 0]
    missile.ageSec = 2
    missile.burnActive = false
    missiles.update(1 / 60, shooter.state, [target], undefined, id => id === targetId ? target.state : undefined)
    expect(hits, `combat events from ${weaponId}`).toHaveLength(1)
    return hits[0]!
  } finally {
    missiles.dispose()
    shooter.dispose()
  }
}

function asHit(event: Detonation): HitEvent {
  return { sourceId: event.shooterId, targetId: event.targetId, zone: event.zone!, severity: event.damage, weapon: 'MISSILE' }
}

async function opposingPilots() {
  const server = await startServer()
  const shooter = await joinClient(server.port, 'Shooter', 'f16c', 'BLUE')
  const victim = await joinClient(server.port, 'Victim', 'f16c', 'RED')
  pushState(shooter, shooterPosition)
  pushState(victim, targetPosition)
  await waitFor(() => shooter.getRemoteSnapshots()[0]?.state?.positionNED[0] === targetPosition[0] &&
    victim.getRemoteSnapshots()[0]?.state?.positionNED[0] === shooterPosition[0], 'player states did not propagate')
  return { shooter, victim }
}

function reportDetonation(shooter: MultiplayerClient, event: Detonation): void {
  const hit = asHit(event)
  const combatBatcher = new CombatBatcher()
  const session: FlightSession = Object.assign(Object.create(FlightSession.prototype), {
    multiplayer: shooter, localNetworkId: shooter.getLocalPlayerId(), combatBatcher, trackedAIIds: new Set(),
  })
  session['creditAndReplicateLocalHit'](hit.targetId, hit.zone, hit.severity, hit.weapon, event.extraHits)
  session['flushPendingCombat']()
}

describe('multiplayer missile hits', () => {
  async function deliverHit(offsetRadii: number): Promise<HitEvent> {
    const { shooter, victim } = await opposingPilots()
    const target = new NetworkAircraft(F16C, new Scene(), victim.getLocalPlayerId()!)
    try {
      const event = detonate('aim120b', shooter.getLocalPlayerId()!, target, { offsetRadii })
      const hit = asHit(event)
      reportDetonation(shooter, event)
      const { sourceId, targetId, weapon, zone, severity } = hit
      const delivered = await receiveDetonation(victim)
      expect(delivered).toMatchObject({ sourceId, targetId, weapon })
      expect(delivered.parts[0]).toEqual([zone, severity, 1])
      expect(shooter.consumeInboundHits()).toEqual([])
      return hit
    } finally {
      target.dispose()
    }
  }

  it('a dead-centre missile hit reaches the player it struck', async () => {
    const hit = await deliverHit(0)
    expect(hit.severity).toBeCloseTo(1.15)
  })

  it('delivers a glancing hit at a lower severity', async () => {
    const hit = await deliverHit(0.6)
    expect(hit.severity).toBeGreaterThan(0)
    expect(hit.severity).toBeLessThan(MAX_HIT_SEVERITY.MISSILE)
  })

  it('no missile in the catalog can exceed the accepted severity', () => {
    for (const [id, spec] of Object.entries(MISSILE_SPECS)) {
      if (spec.category === 'AGM_MISSILE') continue
      const target = new NetworkAircraft(F16C, new Scene(), 'victim')
      try {
        expect(detonate(id, 'shooter', target).damage, id).toBeLessThanOrEqual(MAX_HIT_SEVERITY.MISSILE)
      } finally {
        target.dispose()
      }
    }
  })

  it('one detonation is one event with its fragments attached', async () => {
    const { shooter, victim } = await opposingPilots()
    const target = new NetworkAircraft(F16C, new Scene(), victim.getLocalPlayerId()!)
    try {
      const event = detonate('aim120b', shooter.getLocalPlayerId()!, target, { velocityNED: [0, 1000, 0], random: 0.1 })
      expect(event.zone).toBe('WING_LEFT')
      expect(event.extraHits).toEqual([
        ['FUSELAGE', event.damage], ['FUSELAGE', 0.15], ['ENGINE', 0.15], ['WING_RIGHT', 0.15],
      ])
      reportDetonation(shooter, event)
      expect((await receiveDetonation(victim)).parts).toEqual([
        ['WING_LEFT', event.damage, 1], ...event.extraHits!.map(([zone, severity]) => [zone, severity, 1]),
      ])
    } finally {
      target.dispose()
    }
  })

  it('a distant fuse sends only the primary zone', async () => {
    const { shooter, victim } = await opposingPilots()
    const target = new NetworkAircraft(F16C, new Scene(), victim.getLocalPlayerId()!)
    try {
      const event = detonate('aim120b', shooter.getLocalPlayerId()!, target, { offsetRadii: 1.8, proxyRadius: 20 })
      expect(event.extraHits).toBeUndefined()
      reportDetonation(shooter, event)
      expect((await receiveDetonation(victim)).parts).toEqual([[event.zone, event.damage, 1]])
    } finally {
      target.dispose()
    }
  })

  it('a remote player takes the same damage as an AI from the same missile', async () => {
    const { shooter, victim } = await opposingPilots()
    const aspects: Array<[string, ShotOptions]> = [
      ['head-on', { velocityNED: [-1000, 0, 0] }],
      ['tail', { velocityNED: [1000, 0, 0] }],
      ['left beam', { velocityNED: [0, 1000, 0], random: 0.1 }],
      ['right beam', { velocityNED: [0, -1000, 0], random: 0.9 }],
      ['right oblique', { velocityNED: [-700, -700, 0], random: 0.9 }],
      ['glancing', { offsetRadii: 0.6 }],
    ]
    for (const [name, options] of aspects) {
      const scene = new Scene()
      const ai = new AIAircraft(F16C, [], scene, 'FLY_STRAIGHT', targetPosition, [0, 0, 0])
      const replica = new NetworkAircraft(F16C, scene, victim.getLocalPlayerId()!)
      const player = new PlayerAircraft(F16C, [], scene, true, false)
      const notify = vi.fn()
      player.onHitTaken = notify
      const receivingSession: FlightSession = Object.assign(Object.create(FlightSession.prototype), {
        player, localNetworkId: victim.getLocalPlayerId(), entityManager: { recordHit: vi.fn() },
      })
      try {
        detonate('aim120b', shooter.getLocalPlayerId()!, ai, options)
        reportDetonation(shooter, detonate('aim120b', shooter.getLocalPlayerId()!, replica, options))
        receivingSession['applyInboundAirHit'](await receiveDetonation(victim))
        expect(player.damage, name).toEqual(ai.damage)
        expect(notify, name).toHaveBeenCalledTimes(1)
      } finally {
        ai.dispose()
        replica.dispose()
        player.dispose()
      }
    }
  })
})

async function receiveDetonation(client: MultiplayerClient): Promise<AirHit> {
  const received: AirHit[] = []
  await expect.poll(() => {
    received.push(...client.consumeInboundHits())
    return received.length
  }, { timeout: 1500 }).toBe(1)
  return received[0]!
}
