/** Each grade suite gets its own server fixtures and mock lifecycle. */
import { afterEach, vi } from 'vitest'

vi.mock('../scene/ExplosionEffect', async importOriginal => ({
  ...await importOriginal<typeof import('../scene/ExplosionEffect')>(),
  stepExplosionPool: vi.fn(),
}))
vi.mock('../scene/AircraftExplosion', async importOriginal => ({
  ...await importOriginal<typeof import('../scene/AircraftExplosion')>(),
  stepAircraftExplosions: vi.fn(),
}))
vi.mock('../ui/BriefKneeboard', () => ({
  BriefKneeboard: class {
    update = vi.fn()
    toggle = vi.fn()
    setSuppressed = vi.fn()
    dispose = vi.fn()
  },
}))
vi.mock('../ui/RespawnOverlay', () => ({ RespawnOverlay: class { dispose = vi.fn() } }))

import { coopCasGames, type CoopPilot } from '../../test/coopCas'
import { type ServerMessage } from '../../shared/network/MultiplayerTypes'
import { BOMB_SPECS } from '../data/weapons/bombs'
import type { CasTask } from '../mission/cas/CasCatalog'
import type { PassRecord } from '../mission/cas/casDebrief'
import { OPEN_FIELD } from '../mission/scenarios'
import type { FlightResult } from '../types/mission'
import type { MultiplayerClient } from './MultiplayerClient'

const { coopCas, launch, until, step, joinClient } = coopCasGames()
afterEach(() => { vi.restoreAllMocks() })

const [ARMOUR] = OPEN_FIELD.cas!.tasks as [CasTask]
const TRUCK = ARMOUR.roster.find(u => u.role === 'NEUTRAL')!.id
const PAR = OPEN_FIELD.cas!.parUnits
const ended = (p: CoopPilot) => p.onComplete.mock.calls.length > 0
const result = (p: CoopPilot): FlightResult => p.onComplete.mock.calls[0]![0]
const team = (p: CoopPilot) => result(p).cas!.team!
const passes = (p: CoopPilot): PassRecord[] => p.flight.attackAssessor.buildDebrief().passes
/** One Maverick for each target: a pass without a mistake that wins the mission. */
const win = (p: CoopPilot) => { for (const id of ARMOUR.targetIds) p.release('agm65d').hit(id, 187) }
/** His pass stays open: something of his is in the air for good. */
const hang = (p: CoopPilot) => p.player.bombs.drop(BOMB_SPECS['mk82']!, [0, 0, -3000], [0, 0, 0], [1, 0, 0, 0])
const over = (p: CoopPilot) => p.client.getMatchState().phase === 'ENDED'
/** Everything this game is sent from now on. */
function listenIn(client: MultiplayerClient): ServerMessage[] {
  const heard: ServerMessage[] = []
  client['ws']!.addEventListener('message', event => { heard.push(JSON.parse(String(event.data))) })
  return heard
}
/** He loses his jet, and the wait for the next one begins. */
async function lose(pilots: readonly CoopPilot[], pilot: CoopPilot, ejected = false) {
  pilot.player.voluntaryEject = ejected
  pilot.player.state.ejected = true
  await until(pilots, () => pilot.flight.respawning, 'his loss was not noticed')
}
/** Out through the pause menu, and from the debrief to the lobby. */
async function leave(pilots: readonly CoopPilot[], pilot: CoopPilot): Promise<PassRecord[]> {
  pilot.flight.missionAbortRequested = true
  await until(pilots, () => ended(pilot), 'he could not leave')
  pilot.leaveCockpit()
  return [...result(pilot).cas!.passes]
}
const results = (sent: ServerMessage[]) => sent.filter(m => m.type === 'cas-result')

export { coopCas, launch, until, step, joinClient, TRUCK, PAR, ended, result, team, passes, win, hang, over, listenIn, lose, leave, results }
