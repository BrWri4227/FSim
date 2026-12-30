/**
 * A solo CAS sortie on the real launch, spawn and tick paths, with only the
 * screen, sound, frame loop and (unless asked for) flight model and end of
 * mission stubbed. Test files using it mock the explosion pools and the
 * kneeboard themselves (vi.mock is per file).
 */
import { vi } from 'vitest'
import * as THREE from 'three'
import { FlightSession } from '../renderer/FlightSession'
import { CombatEventBus } from '../renderer/combat/CombatEventBus'
import type { RadioOutcome, RadioRequest, RadioVoice } from '../renderer/audio/RadioVoice'
import { A10C } from '../renderer/data/aircraft/a10c'
import { EntityManager, LOCAL_PLAYER_SOURCE_ID } from '../renderer/entities/EntityManager'
import { PlayerAircraft } from '../renderer/entities/PlayerAircraft'
import { CombatBatcher } from '../renderer/network/CombatBatcher'
import { WeaponFxBatcher } from '../renderer/network/WeaponFxBatcher'
import type { MultiplayerClient } from '../renderer/network/MultiplayerClient'
import { neutralControls } from '../renderer/input/neutralControls'
import { applyPlayerSpawn } from '../renderer/mission/ScenarioSpawner'
import { getTerrainHeightAtNED } from '../renderer/scene/TerrainHeight'
import type { AISkill, ScenarioDescriptor } from '../renderer/types/mission'
import type { LoadedStore } from '../renderer/types/weapons'

export const DT = 1 / 60

/** Let pending promise chains (and timers already due) run, faked or not. */
export const settle = async (): Promise<void> => {
  if (vi.isFakeTimers()) await vi.advanceTimersByTimeAsync(0)
  else await new Promise<void>(done => setTimeout(done, 0))
}

/** A radio that puts each call on the air at once and holds it until the test ends it. */
export function fakeRadio() {
  const calls: RadioRequest[] = []
  const open: ((outcome: RadioOutcome) => void)[] = []
  const ends = new Map<RadioRequest, (outcome: RadioOutcome) => void>()
  return {
    calls,
    /** End one particular call. */
    end: (request: RadioRequest, outcome: RadioOutcome = 'completed') => ends.get(request)?.(outcome),
    /** End the call that has been on the air longest. */
    finish: (outcome: RadioOutcome = 'completed') => open.shift()?.(outcome),
    play: (request: RadioRequest) => new Promise<RadioOutcome>(resolve => {
      calls.push(request)
      open.push(resolve)
      ends.set(request, outcome => {
        const at = open.indexOf(resolve)
        if (at >= 0) open.splice(at, 1)
        resolve(outcome)
      })
      request.signal?.addEventListener('abort', () => {
        const at = open.indexOf(resolve)
        if (at >= 0) open.splice(at, 1)
        resolve('cancelled')
      })
      request.onStart?.({ speaker: request.speaker, text: request.text, audible: true, durationSec: 1 })
    }),
    whenIdle: async () => {},
  }
}

/** Answers any property or call with more of itself, for collaborators a test does not look at. */
const anything: unknown = new Proxy(function () {}, {
  get: (_, key) => (key === Symbol.toPrimitive ? () => 0 : key === Symbol.iterator ? [][Symbol.iterator].bind([]) : anything),
  apply: () => anything,
})
export const lenient = <T extends object>(target: T): T => new Proxy(target, {
  get: (t, key) => (key in t ? Reflect.get(t, key) : anything),
})

const canvasDocument = globalThis.document

/** The page globals a launch touches. Undo with vi.unstubAllGlobals(). */
export function stubBrowser(): void {
  // Keeps the canvas stub the aircraft needs.
  const createElement = (tag: string) => canvasDocument.createElement(tag)
  vi.stubGlobal('document', { createElement, getElementById: () => null, addEventListener: vi.fn(), removeEventListener: vi.fn() })
  vi.stubGlobal('window', { addEventListener: vi.fn(), removeEventListener: vi.fn() })
  vi.stubGlobal('cancelAnimationFrame', vi.fn())
}

export interface SortieOptions {
  stores?: LoadedStore[]
  /** Run the real jet update, so its weapons fire, fly and report. */
  weapons?: boolean
  /** Run the real end of mission, through to the result. */
  judged?: boolean
  /** The difficulty chosen for the sortie; omitted, none was. */
  skill?: AISkill
  /** The session the sortie is flown in; omitted, solo. */
  mode?: 'single' | 'host' | 'join'
  /** A connected pilot: the flight then runs the real session code against the server. */
  client?: MultiplayerClient
  /** A radio to use in place of the fake one. */
  voice?: Pick<RadioVoice, 'play' | 'whenIdle'>
}

/** Launch a sortie through startInternal. */
export async function launchSortie(scenario: ScenarioDescriptor, options: SortieOptions = {}) {
  const scene = new THREE.Scene()
  const player = new PlayerAircraft(A10C, options.stores ?? [], scene, true, false)
  const em = new EntityManager(scene, player)
  // One bus for every weapon, stamped with the session's sim clock, as the session wires it.
  const clock = { now: () => 0 }
  const bus = new CombatEventBus(() => clock.now())
  player.setCombatEventBus(bus, LOCAL_PLAYER_SOURCE_ID)
  em.setCombatEventBus(bus)
  applyPlayerSpawn(player, scenario)
  // Unless it is wanted, the test places the jet itself and nothing is integrated.
  const flew = vi.spyOn(player, 'update')
  if (!options.weapons) flew.mockImplementation(() => {})
  const radio = fakeRadio()
  const controls = { fireGun: true, sayAgain: false }
  const audioManager = { speakUtterance: vi.fn() }
  const hud = { notifyPhase: vi.fn(), showCaption: vi.fn(), isRadarShootCueActive: () => false }
  const desk = { setTasking: vi.fn(), rate: 1 }
  const onComplete = vi.fn()
  const nav = { route: [] as { name: string }[] }
  const { client } = options
  const onMultiplayerFailed = vi.fn()
  const session = client ? {
    multiplayer: client, onMultiplayerFailed, unsubscribeDisconnect: null,
    combatBatcher: new CombatBatcher(), weaponFxBatcher: new WeaponFxBatcher(), battlefield: null, manifestSentFor: null, simEpochHeld: null, openingOrigin: null,
    sharedMatch: null, matchResult: 'aborted', flownThisLeg: false, sharedLeg: 0, legBanditsFor: '', objectivesReported: new Set(),
    trackedAIIds: new Set(), _aiIdSwap: new Set(), trackedRemoteIds: new Set(), _remoteIdSwap: new Set(),
    aiSendAccumSec: 0, aiCmSync: new Map(), reportedAIDeaths: new Set(), aiLastDamageBy: new Map(), groundFireSent: false,
    shotDownByGround: false, lastDamageSourceId: null, lastDamageAtMs: 0, respawnTimer: null, respawnOverlay: null,
    awayTimer: null, carrierQualified: false, coopWaveTimerSec: 15, landedSafely: false,
  } : { isMultiplayerLive: () => false, initMultiplayer: async () => null, multiplayerSpawnInput: () => null }
  const flight = lenient(Object.assign(Object.create(FlightSession.prototype), {
    scenario, player, entityManager: em, combatEvents: bus, radioVoice: options.voice ?? radio, aiSkill: options.skill,
    audioManager: lenient(audioManager), hud: lenient(hud), desk: lenient(desk), nav,
    sceneManager: lenient({ scene }),
    inputManager: lenient({
      getControls: () => neutralControls({ ...controls }),
      pollAimingActions: () => ({ sightMode: false, visualTargetCycle: false, padlockHold: false }),
    }),
    multiplayerConfig: { mode: options.mode ?? (client ? 'join' : 'single') }, multiplayer: null, missionTracker: null, briefing: null, casMarks: null,
    casSync: null, casEnd: null, casPassesCheckedAtMs: 0, casBda: null, casRetask: null, casWon: false, missionAbortRequested: false, completionTimer: null, paused: false, matchEndScreen: null,
    podControlOn: false, sessionDeaths: 0, onComplete,
    disposed: false, completionScheduled: false, respawning: false, missionAccomplished: false,
    simTimeSec: 0, practiceClockSec: 0, previousThrottle: null, switches: {}, localNetworkId: null,
    startedOnRunway: Boolean(scenario.playerSpawn.onRunway), hasBeenAirborne: false, landingRecord: { last: null },
    briefUnheard: false,
    taskingNav: null, taskingPoints: [], kneeboard: null, pilotOutHandled: false, ejection: null,
    radioText: '', radioUntil: 0, requestIndex: -1,
    wasRadarShootCueActive: false, seenInboundMissileIds: new Set<string>(),
    ...session,
    openChecklist: vi.fn(), onVisibility: vi.fn(), loop: vi.fn(), updatePractice: vi.fn(),
    updateAimingControls: vi.fn(), syncPodControl: vi.fn(),
    ...(options.judged ? {} : { updateMissionEnd: vi.fn() }),
  }))
  clock.now = () => flight.simTimeSec
  // As the session's constructor does.
  if (client) flight.wireHitReports()
  await flight.startInternal()

  const run = async (ticks: number) => {
    for (let i = 0; i < ticks; i++) flight.tick(DT)
    await settle()
  }
  /** Put the jet at a map point, on the ground or 300 m above it. */
  const placeAt = (north: number, east: number, airborne = true) => {
    const height = getTerrainHeightAtNED([north, east, 0]) + (airborne ? 300 : 0)
    player.state.positionNED = [north, east, -height]
    player.state.onGround = !airborne
  }
  const heard = () => radio.calls.map(call => call.text)
  return {
    flight, scene, player, em, bus, flew, radio, controls, audioManager, hud, desk, nav, onComplete, onMultiplayerFailed,
    run, placeAt, heard,
  }
}

export type Sortie = Awaited<ReturnType<typeof launchSortie>>
