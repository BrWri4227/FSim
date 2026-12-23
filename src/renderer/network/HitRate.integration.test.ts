import { expect, it, vi } from 'vitest'
import { multiplayerClients, playerState, pushState, waitFor } from '../../test/multiplayerClients'
import { GSH301 } from '../data/weapons/gsh301'
import { M61A1 } from '../data/weapons/m61a1'
import { CombatBatcher } from './CombatBatcher'
import type { MultiplayerClient } from './MultiplayerClient'
import type { ClientMessage, HitEvent, NetAIEntity, ServerMessage } from './MultiplayerTypes'

const { startServer, joinClient } = multiplayerClients()
const TICKS_PER_SECOND = 60
const SECONDS = 3
const dt = 1 / TICKS_PER_SECOND
const shooterPosition: [number, number, number] = [0, 0, -5000]
const victimPosition: [number, number, number] = [400, 0, -5000]

async function ping(client: MultiplayerClient): Promise<void> {
  const socket = client['ws']!
  const t = Date.now()
  await new Promise<void>((resolve, reject) => {
    const timeout = setTimeout(() => {
      socket.removeEventListener('message', onMessage)
      reject(new Error('The session did not acknowledge its ping'))
    }, 1500)
    function onMessage(event: MessageEvent): void {
      const message = JSON.parse(String(event.data)) as ServerMessage
      if (message.type !== 'pong' || message.t !== t) return
      clearTimeout(timeout)
      socket.removeEventListener('message', onMessage)
      resolve()
    }
    socket.addEventListener('message', onMessage)
    client['send']({ type: 'ping', t })
  })
}

function busiestSecond(ticks: readonly number[]): number {
  let peak = 0
  let start = 0
  for (const [end, tick] of ticks.entries()) {
    while (tick - ticks[start]! >= TICKS_PER_SECOND) start++
    peak = Math.max(peak, end - start + 1)
  }
  return peak
}

async function exerciseHitRate(options: { withAI?: boolean; singleHitBatches?: boolean } = {}) {
  const epoch = Date.now()
  const now = vi.spyOn(Date, 'now').mockReturnValue(epoch)
  try {
    const server = await startServer()
    const shooter = await joinClient(server.port, 'Shooter', 'f16c', 'BLUE')
    const victim = await joinClient(server.port, 'Victim', 'f16c', 'RED')
    shooter['stopPinging']()
    victim['stopPinging']()
    const sourceId = shooter.getLocalPlayerId()!
    const targetId = victim.getLocalPlayerId()!
    const ai: NetAIEntity[] = options.withAI ? ['ai_1', 'ai_2'].map(id => ({
      id, aircraftId: 'mig29', label: id, team: 'BLUE', state: playerState(shooterPosition),
    })) : []
    pushState(shooter, shooterPosition)
    pushState(victim, victimPosition)
    await waitFor(() => shooter.isSimulator(), 'the shooter never got the battlefield')
    if (options.withAI) shooter.sendAIState(ai)
    await waitFor(() => shooter.getRemoteSnapshots()[0]?.state?.positionNED[0] === 400 &&
      victim.getRemoteSnapshots()[0]?.state?.positionNED[0] === 0 && victim.getRemoteAI().length === ai.length,
    'flight states were not ready for the rate test')

    const sources = [{ id: sourceId, rpm: M61A1.rateOfFireRPM }, ...ai.map(aircraft => ({
      id: aircraft.id, rpm: GSH301.rateOfFireRPM,
    }))]
    const batcher = new CombatBatcher()
    const sent: Array<{ tick: number; type: ClientMessage['type'] }> = []
    const counts = new Map<string, number>()
    let tick = 0
    const socket = shooter['ws']!
    const send = socket.send.bind(socket)
    const recordSend = vi.spyOn(socket, 'send').mockImplementation(frame => {
      sent.push({ tick, type: (JSON.parse(String(frame)) as ClientMessage).type })
      send(frame)
    })
    try {
      for (let second = 0; second < SECONDS; second++) {
        now.mockReturnValue(epoch + 1000 * second)
        for (let frame = 0; frame < TICKS_PER_SECOND; frame++) {
          tick = second * TICKS_PER_SECOND + frame
          shooter.queueState(playerState(shooterPosition, { structuralFailure: second === 1 }))
          shooter.flushStateSend(dt)
          if (options.withAI && frame % 3 === 2) {
            shooter.sendAIState(ai)
            // Its air defences are busy too: ground fire goes out with the AI.
            shooter.sendGroundFire({ missiles: [], tracks: [], bursts: [] })
          }
          for (const source of sources) {
            const roundsPerTick = source.rpm / 60 / TICKS_PER_SECOND
            const hits = Math.floor((frame + 1) * roundsPerTick) - Math.floor(frame * roundsPerTick)
            const hit: HitEvent = { sourceId: source.id, targetId, weapon: 'GUN', zone: 'FUSELAGE', severity: 0.03 }
            for (let round = 0; round < hits; round++) {
              if (options.singleHitBatches) {
                shooter.sendCombatBatch({ air: [{ sourceId: source.id, targetId, weapon: 'GUN', parts: [['FUSELAGE', 0.03, 1]] }] })
              } else batcher.add(hit)
            }
          }
          const batch = batcher.flush(dt)
          if (batch) shooter.sendCombatBatch(batch)
        }
        // The sender's pong follows its last batch through the server. The
        // victim's pong then follows that batch through the victim's socket.
        await ping(shooter)
        await ping(victim)
        for (const entry of victim.consumeInboundHits()) {
          const repeats = entry.parts.reduce((sum, [, , count]) => sum + count, 0)
          counts.set(entry.sourceId, (counts.get(entry.sourceId) ?? 0) + repeats)
        }
      }
    } finally {
      recordSend.mockRestore()
    }
    return {
      counts,
      sourceId,
      peakMessages: busiestSecond(sent.map(message => message.tick)),
      peakHitMessages: busiestSecond(sent.filter(message => message.type === 'combat-batch').map(message => message.tick)),
      hitMessages: sent.filter(message => message.type === 'combat-batch').length,
    }
  } finally {
    now.mockRestore()
  }
}

it('three seconds of continuous hits all arrive under the default message limit', async () => {
  const result = await exerciseHitRate()
  expect(result.counts.get(result.sourceId)).toBe(300)
  expect(result.hitMessages).toBe(30)
  expect(result.peakHitMessages).toBeLessThanOrEqual(10)
  expect(result.peakMessages).toBeLessThanOrEqual(60)
})

it('a host with two firing AI stays under the default message limit', async () => {
  const result = await exerciseHitRate({ withAI: true })
  expect(result.counts.get(result.sourceId)).toBe(300)
  expect(result.counts.get('ai_1')).toBe(90)
  expect(result.counts.get('ai_2')).toBe(90)
  expect(result.peakHitMessages).toBeLessThanOrEqual(10)
  expect(result.peakMessages).toBeLessThanOrEqual(90)
})

it('the same load loses hits when each one is sent as its own batch', async () => {
  const result = await exerciseHitRate({ singleHitBatches: true })
  expect(result.hitMessages).toBe(300)
  expect(result.counts.get(result.sourceId)).toBeGreaterThan(0)
  expect(result.counts.get(result.sourceId)).toBeLessThan(300)
})
