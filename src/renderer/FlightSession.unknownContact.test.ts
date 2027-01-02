/** Scramble: Unknown Contact solo, through the session's own mission step. */
import { Scene } from 'three'
import { expect, it, vi } from 'vitest'
import { F16C } from './data/aircraft/f16c'
import { EntityManager } from './entities/EntityManager'
import { PlayerAircraft } from './entities/PlayerAircraft'
import { FlightSession } from './FlightSession'
import { ContactSteps } from './mission/contactSteps'
import { MissionTracker } from './mission/MissionTracker'
import { applyPlayerSpawn, spawnScenario } from './mission/ScenarioSpawner'
import { UNKNOWN_CONTACT } from './mission/scenarios'

it('can be flown from takeoff to landing alone', () => {
  const scene = new Scene()
  const player = new PlayerAircraft(F16C, [], scene, true, false)
  const manager = new EntityManager(scene, player)
  applyPlayerSpawn(player, UNKNOWN_CONTACT)
  const counts = spawnScenario(UNKNOWN_CONTACT, manager, player)
  const tracker = new MissionTracker(UNKNOWN_CONTACT, counts)
  const scheduleMissionEnd = vi.fn()
  const status: { objectives: { detail?: string }[]; waypoint: unknown }[] = []
  const session: FlightSession = Object.assign(Object.create(FlightSession.prototype), {
    scenario: UNKNOWN_CONTACT, multiplayerConfig: { mode: 'single' }, player, entityManager: manager, missionTracker: tracker,
    contactSteps: new ContactSteps(), trackedAIIds: new Set(), simTimeSec: 0, startedOnRunway: true, scheduleMissionEnd,
    hud: { setMissionStatus: (s: typeof status[number]) => { status[0] = s }, notifyPhase() {} },
    audioManager: { speakUtterance() {} }, updateCasTeam() {},
  })
  /** One tenth of a second of mission, with the jet wherever `place` puts it. */
  const fly = (seconds: number, place = () => {}) => {
    for (let i = 0; i < seconds * 10; i++) {
      place()
      session['simTimeSec'] += 0.1
      session['updateMissionEnd'](0.1)
    }
  }
  const target = () => manager.getSimulatedAI()[0]!
  const alongside = () => {
    const [n, e, d] = target().state.positionNED
    player.state.positionNED = [n, e, d - 150]
  }
  const leg = () => tracker.currentPhase!.id

  fly(1)
  expect([leg(), player.weaponsSafe, manager.getEnemyCount()]).toEqual(['scramble', true, 0])
  session['hasBeenAirborne'] = true
  fly(8)
  expect([leg(), manager.getEnemyCount()]).toEqual(['intercept', 1])
  expect(status[0]!.objectives[0]!.detail).toMatch(/^UNKNOWN \d{3}° \d+\.\dNM$/)
  expect(status[0]!.waypoint).toMatchObject({ label: 'UNKNOWN' })
  fly(5, alongside)
  expect(leg()).toBe('hail')
  fly(20, alongside)
  expect([leg(), status[0]!.objectives[0]!.detail]).toEqual(['signal', expect.stringContaining('150 M ROCK WINGS 0/3')])
  for (const roll of [30, -30, 30]) fly(0.2, () => { player.state.rollDeg = roll })
  player.state.rollDeg = 0
  fly(10, alongside)
  expect([leg(), player.weaponsSafe]).toEqual(['warning', true])
  player.cmds.flareCount -= 2
  fly(1, alongside)
  expect([leg(), target().behavior, player.weaponsSafe]).toEqual(['warning', 'UNKNOWN_RUN', true])
  fly(13)
  expect([leg(), player.weaponsSafe]).toEqual(['engage', false])

  target().damage.structuralFailure = true
  manager.update(1 / 60, player)
  fly(6)
  expect([leg(), manager.getEnemyCount()]).toEqual(['recover', 0])
  player.state.positionNED = [0, 0, -500]
  session['landedSafely'] = true
  fly(0.2)
  expect(scheduleMissionEnd).toHaveBeenCalledWith('success', 2)
  manager.dispose()
  player.dispose()
})
