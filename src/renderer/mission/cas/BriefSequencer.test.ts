import { readFileSync } from 'fs'
import { resolve } from 'path'
import { describe, expect, it, vi } from 'vitest'

vi.mock('../../scene/ExplosionEffect', async importOriginal => ({
  ...await importOriginal<typeof import('../../scene/ExplosionEffect')>(),
  stepExplosionPool: vi.fn(),
}))
vi.mock('../../scene/AircraftExplosion', async importOriginal => ({
  ...await importOriginal<typeof import('../../scene/AircraftExplosion')>(),
  stepAircraftExplosions: vi.fn(),
}))

import { FlightSession } from '../../FlightSession'
import { RadioVoice, type RadioStart } from '../../audio/RadioVoice'
import { neutralControls } from '../../input/neutralControls'
import { CAS_BRIEF_DEV, FREE_FLIGHT, SOLO_SCENARIOS } from '../scenarios'
import { DEV_TASKING, briefLines } from './Brief'
import { BriefSequencer } from './BriefSequencer'

const SOUNDS = resolve(__dirname, '../../public/sounds')
const LINES = briefLines(DEV_TASKING)

/** Web Audio with a clock the test drives. */
class FakeContext {
  currentTime = 0
  sampleRate = 24000
  state: AudioContextState = 'running'
  sources: FakeSource[] = []

  createBufferSource() {
    const source = new FakeSource()
    this.sources.push(source)
    return source
  }

  createBuffer(_channels: number, frames: number, rate: number) {
    return { duration: frames / rate }
  }

  /** Duration from the real WAV header, so a broken clip fails the test. */
  async decodeAudioData(bytes: ArrayBuffer) {
    const view = Buffer.from(bytes)
    if (view.toString('ascii', 0, 4) !== 'RIFF') throw new Error('not audio')
    return { duration: view.readUInt32LE(40) / view.readUInt32LE(28) }
  }

  addEventListener() {}
  removeEventListener() {}

  /** Move the clock and end every source that has finished by then. */
  advance(seconds: number) {
    this.currentTime += seconds
    for (const source of this.sources) {
      if (source.stopped || source.ended || source.startAt === null) continue
      if (source.startAt + source.buffer!.duration <= this.currentTime) {
        source.ended = true
        source.onended?.()
      }
    }
  }

  /** Sources on the air now. */
  playing() {
    return this.sources.filter(s => s.startAt !== null && !s.stopped && !s.ended)
  }
}

class FakeSource {
  buffer: { duration: number } | null = null
  startAt: number | null = null
  stopped = false
  ended = false
  onended: (() => void) | null = null
  connect() {}
  disconnect() {}
  start(when = 0) { this.startAt = when }
  stop() { this.stopped = true }
}

const readClip = async (path: string): Promise<ArrayBuffer | null> => {
  const file = readFileSync(resolve(SOUNDS, path))
  return file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength) as ArrayBuffer
}

function radio(loadClip: (path: string) => Promise<ArrayBuffer | null> = readClip) {
  const context = new FakeContext()
  const shown: RadioStart[] = []
  const paths: string[] = []
  const voice = new RadioVoice({
    context: context as unknown as AudioContext,
    destination: {} as AudioNode,
    present: start => shown.push(start),
    loadClip: path => {
      paths.push(path)
      return loadClip(path)
    },
  })
  return { context, voice, shown, paths }
}

/** Let pending loads and promise chains run. */
const settle = () => new Promise<void>(done => setTimeout(done, 0))

/** A session without WebGL, with stubs for what the comms lines and tick touch. */
function session(scenario = CAS_BRIEF_DEV) {
  const { voice, context, shown, paths } = radio()
  const player = {
    enginesStarted: true,
    spec: { engine: { afterburnerThrottleMin: 0.8 }, nation: 'USA' },
    state: { ejected: false, gearDown: false, throttle: 0.5, positionNED: [0, 0, -1000] },
    autopilot: { navTarget: null, spdActive: false },
    update: vi.fn(),
    stepJettisoned: vi.fn(),
    rwr: { addMissileThreats: vi.fn() },
    cmdsProgrammer: { notifyThreats: vi.fn() },
  }
  const frame = neutralControls({ pitch: 0.4, roll: -0.2, throttle: 0.5, fireGun: true, fireMissile: true })
  const flight = Object.assign(Object.create(FlightSession.prototype), {
    scenario,
    radioVoice: voice,
    briefing: null,
    disposed: false,
    practiceClockSec: 5,
    multiplayer: null,
    requestIndex: -1,
    simTimeSec: 0,
    radioUntil: 0,
    radioText: '',
    isMultiplayerLive: () => false,
    inputManager: {
      getControls: () => ({ ...frame }),
      setThrottle: vi.fn(),
      pollAimingActions: () => ({ sightMode: false, visualTargetCycle: false, padlockHold: false }),
    },
    switches: {},
    previousThrottle: null,
    player,
    combatRadio: { tick: vi.fn(), submit: vi.fn() },
    hud: { setInboundPicture: vi.fn(), showCaption: vi.fn(), isRadarShootCueActive: () => false },
    audioManager: { update: vi.fn(), play: vi.fn(), playThrottleClick: vi.fn() },
    entityManager: {
      commandWingmen: vi.fn(), getHostiles: () => [], getGroundTargets: () => [], update: vi.fn(),
      getAllAircraft: () => [], getWingmen: () => [], getLocalTeam: () => 'BLUE', teamOf: () => 'BLUE',
      getInboundMissiles: () => [],
    },
    cameraManager: { setLookBack: vi.fn(), setPadlockHeld: vi.fn(), togglePadlock: vi.fn() },
    sceneManager: { scene: { name: 'scene' } },
    nav: { route: [] },
    localNetworkId: null,
    updatePilotOut: vi.fn(),
    updatePractice: vi.fn(),
    syncMultiplayer: vi.fn(),
    awacs: { update: vi.fn() },
    seenInboundMissileIds: new Set<string>(),
    sortieStats: { onIncomingMissile: vi.fn() },
    wasRadarShootCueActive: false,
    sampleFlightState: vi.fn(),
    updateCoopWaves: vi.fn(),
    updateMissionEnd: vi.fn(),
  })
  return { flight, context, shown, paths, player, frame }
}

describe('the development tasking', () => {
  it('is offered in single player mission select', () => {
    expect(SOLO_SCENARIOS).toContain(CAS_BRIEF_DEV)
    expect(CAS_BRIEF_DEV.brief).toBe(DEV_TASKING)
  })

  it('speaks line 1 from its own clip and shows the same text on the comms lines', async () => {
    const { flight, context, shown, paths } = session()
    flight.startBriefing()
    await settle()

    expect(paths).toEqual(['radio/jtac.brief_dev_line1.wav'])
    expect(context.playing()).toHaveLength(1)
    expect(shown).toEqual([{ speaker: 'jtac', text: 'Axe 21: Line 1. IP Copper', audible: true }])
    expect(flight.practiceLines()).toContain('Axe 21: Line 1. IP Copper')
    expect(flight.practiceClockSec).toBe(0)
  })

  it('leaves flight and release controls as the pilot set them while the brief plays', async () => {
    const { flight, player, frame } = session()
    flight.startBriefing()
    await settle()
    flight.tick(1 / 60)

    expect(player.update.mock.calls[0]![1]).toMatchObject({
      pitch: frame.pitch, roll: frame.roll, throttle: frame.throttle, fireGun: true, fireMissile: true,
    })
  })

  it('takes the line off the air when the session stops it', async () => {
    const { flight, context } = session()
    flight.startBriefing()
    await settle()
    flight.briefing.stop()
    await settle()

    expect(context.playing()).toEqual([])
    expect(flight.practiceLines()).toEqual([])
    expect(flight.briefing.brief).toBeNull()
  })

  it('briefs nothing in a scenario without a tasking', () => {
    const { flight } = session(FREE_FLIGHT)
    flight.startBriefing()
    expect(flight.briefing).toBeNull()
  })

  it('keeps one line on the air at a time', async () => {
    const { voice, context } = radio()
    const sequencer = new BriefSequencer(voice)
    sequencer.start(DEV_TASKING)
    sequencer.start(DEV_TASKING)
    await settle()
    expect(context.playing()).toHaveLength(1)
    expect(sequencer.onAir).toEqual(LINES[0])
  })
})
