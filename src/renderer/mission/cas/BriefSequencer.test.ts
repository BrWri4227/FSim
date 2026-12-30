import { readFileSync } from 'fs'
import { resolve } from 'path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../../scene/ExplosionEffect', async importOriginal => ({
  ...await importOriginal<typeof import('../../scene/ExplosionEffect')>(),
  stepExplosionPool: vi.fn(),
}))
vi.mock('../../scene/AircraftExplosion', async importOriginal => ({
  ...await importOriginal<typeof import('../../scene/AircraftExplosion')>(),
  stepAircraftExplosions: vi.fn(),
}))
// The card itself is covered by BriefKneeboard.test.ts; here only the session's use of it matters.
vi.mock('../../ui/BriefKneeboard', () => ({
  BriefKneeboard: class {
    update = vi.fn()
    toggle = vi.fn()
    setSuppressed = vi.fn()
    dispose = vi.fn()
  },
}))

import { FlightSession } from '../../FlightSession'
import { RadioVoice, radioCalls, type RadioOutcome, type RadioStart } from '../../audio/RadioVoice'
import { defaultDamageState } from '../../types/damage'
import { neutralControls } from '../../input/neutralControls'
import { getTerrainHeightAtNED } from '../../scene/TerrainHeight'
import { CAS_BRIEF_DEV, FREE_FLIGHT, SOLO_SCENARIOS } from '../scenarios'
import { DEV_TASKING, briefLines } from './Brief'
import { BriefSequencer, MAX_REFUSALS, type BriefRadio } from './BriefSequencer'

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
    hud: {
      setInboundPicture: vi.fn(), showCaption: vi.fn(), isRadarShootCueActive: () => false,
      setSteerpoint: vi.fn(), setPracticeLines: vi.fn(), render: vi.fn(),
    },
    audioManager: { update: vi.fn(), play: vi.fn(), playThrottleClick: vi.fn() },
    entityManager: {
      commandWingmen: vi.fn(), getHostiles: () => [], getGroundTargets: () => [], update: vi.fn(),
      getAllAircraft: () => [], getWingmen: () => [], getLocalTeam: () => 'BLUE', teamOf: () => 'BLUE',
      getInboundMissiles: () => [],
    },
    cameraManager: {
      setLookBack: vi.fn(), setPadlockHeld: vi.fn(), togglePadlock: vi.fn(), getMode: () => 'COCKPIT',
    },
    sceneManager: { scene: { name: 'scene' }, camera: {} },
    nav: { route: [] },
    taskingNav: null,
    taskingPoints: [],
    kneeboard: null,
    desk: { setTasking: vi.fn() },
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

/** Answers any property or call with more of itself, for collaborators a test does not look at. */
const anything: unknown = new Proxy(function () {}, {
  get: (_, key) => (key === Symbol.toPrimitive ? () => 0 : key === Symbol.iterator ? [][Symbol.iterator].bind([]) : anything),
  apply: () => anything,
})
const lenient = <T extends object>(target: T): T => new Proxy(target, {
  get: (t, key) => (key in t ? Reflect.get(t, key) : anything),
})

/** The session with everything unrelated to the brief stubbed, for driving whole session methods. */
function wholeSession(scenario = CAS_BRIEF_DEV) {
  const made = session(scenario)
  const { flight } = made
  Object.assign(made.player, { damage: defaultDamageState(), voluntaryEject: false })
  Object.assign(made.player.state, { velocityNED: [0, 0, 0], attitudeQuat: [1, 0, 0, 0] })
  for (const part of ['player', 'hud', 'audioManager', 'entityManager', 'cameraManager', 'sceneManager', 'desk', 'sortieStats', 'nav', 'inputManager']) {
    flight[part] = lenient(flight[part])
  }
  Object.assign(flight, {
    initMultiplayer: vi.fn(async () => null), multiplayerSpawnInput: () => null, announcePhase: vi.fn(),
    openChecklist: vi.fn(), onVisibility: vi.fn(), loop: vi.fn(), multiplayerConfig: { mode: 'single' },
    missionAccomplished: false, missionTracker: null, sessionDeaths: 0, onComplete: vi.fn(), paused: false,
    pilotOutHandled: false, ejection: null, pauseMenu: null, respawnOverlay: null, matchEndScreen: null,
    checklistPanel: null, completionTimer: null, casSync: null, casEnd: null, respawnTimer: null, unsubscribeDisconnect: null, wreckFocus: null,
    localDisplayName: () => 'Pilot', combatEvents: { emit: vi.fn() },
  })
  return { ...made, flight: lenient(flight) }
}

describe('a session with a tasking', () => {
  beforeEach(() => {
    vi.stubGlobal('document', { addEventListener: vi.fn(), removeEventListener: vi.fn(), getElementById: () => null })
    vi.stubGlobal('window', { addEventListener: vi.fn(), removeEventListener: vi.fn() })
    vi.stubGlobal('cancelAnimationFrame', vi.fn())
  })
  afterEach(() => vi.unstubAllGlobals())

  it('starts the brief when the sortie starts', async () => {
    const { flight } = wholeSession()
    await flight.startInternal()
    expect(flight.briefing.brief).toBe(DEV_TASKING)
    expect(flight.nav.route).toHaveLength(2)
  })

  it.each(['aborted', 'killed', 'ejected'])('ends the tasking at the debrief when %s', async outcome => {
    const { flight, context } = wholeSession()
    flight.startBriefing()
    await settle()
    flight.finishMission(outcome)
    expect(flight.onComplete).toHaveBeenCalled()
    expect(flight.briefing.brief).toBeNull()
    expect(flight.kneeboard).toBeNull()
    expect(context.playing()).toEqual([])
  })

  it('keeps the tasking for a sortie the pilot can continue', () => {
    const { flight } = wholeSession()
    flight.startBriefing()
    flight.finishMission('success')
    expect(flight.onComplete).toHaveBeenCalledWith(expect.objectContaining({ canContinue: true }))
    expect(flight.briefing.brief).toBe(DEV_TASKING)
    expect(flight.kneeboard).not.toBeNull()
  })

  it('ends the tasking when the session is disposed', async () => {
    const { flight, context } = wholeSession()
    flight.startBriefing()
    await settle()
    flight.dispose()
    expect(flight.briefing.brief).toBeNull()
    expect(flight.kneeboard).toBeNull()
    expect(context.playing()).toEqual([])
  })

  it('goes quiet when the pilot is out of the jet, and Say Again stays quiet', async () => {
    const { flight, context, player } = wholeSession()
    flight.startBriefing()
    await settle()
    expect(context.playing()).toHaveLength(1)

    player.state.ejected = true
    FlightSession.prototype['updatePilotOut'].call(flight, 1 / 60)
    flight.briefing.sayAgain()
    await settle()
    expect(context.playing()).toEqual([])
    expect(flight.briefing.brief).toBeNull()
  })

  it('marks the active steerpoint and hides the card under the map or out of the jet', () => {
    const { flight } = wholeSession()
    flight.startBriefing()
    flight.desk.root = { hidden: true }
    flight.showTasking(false)
    expect(flight.kneeboard.setSuppressed).toHaveBeenLastCalledWith(false)
    expect(flight.hud.setSteerpoint).toHaveBeenLastCalledWith({ north: 2000, east: 1500, label: 'IP Copper' })
    flight.showTasking(true)
    expect(flight.kneeboard.setSuppressed).toHaveBeenLastCalledWith(true)
    flight.desk.root = { hidden: false }
    flight.nav.route = [{ name: 'Direct', north: 1, east: 2 }]
    flight.showTasking(false)
    expect(flight.kneeboard.setSuppressed).toHaveBeenLastCalledWith(true)
    expect(flight.hud.setSteerpoint).toHaveBeenLastCalledWith(null)
  })
})

describe('the development tasking', () => {
  it('is a test fixture only, not a mission card', () => {
    expect(SOLO_SCENARIOS).not.toContain(CAS_BRIEF_DEV)
    expect(CAS_BRIEF_DEV.brief).toBe(DEV_TASKING)
  })

  it('speaks line 1 from its own clip and shows the same text on the comms lines', async () => {
    const { flight, context, shown, paths } = session()
    flight.startBriefing()
    await settle()

    expect(paths).toEqual(['radio/jtac.brief_dev_line1.wav'])
    expect(context.playing()).toHaveLength(1)
    expect(shown).toEqual([{ speaker: 'jtac', text: 'Axe 21: Line 1. IP Copper', audible: true, durationSec: expect.any(Number) }])
    expect(flight.practiceLines()).toContain('Axe 21: Line 1. IP Copper')
    expect(flight.practiceClockSec).toBe(0)
  })

  it('keeps the brief to its comms line, and captions other voiced calls', () => {
    const { flight } = session()
    flight.presentRadio({ speaker: 'jtac', text: LINES[0]!.text, audible: true, durationSec: 2 })
    expect(flight.hud.showCaption).not.toHaveBeenCalled()
    flight.presentRadio({ speaker: 'awacs', text: 'AWACS: Incoming missile', audible: true, durationSec: 1 })
    expect(flight.hud.showCaption).toHaveBeenCalledWith('AWACS: Incoming missile', 2, 3)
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
    flight.endTasking()
    await settle()

    expect(context.playing()).toEqual([])
    expect(flight.practiceLines()).toEqual([])
    expect(flight.briefing.brief).toBeNull()
  })

  it('has the grid, the steerpoints and the map cues up before line 1 has finished', async () => {
    const { flight, context } = session()
    flight.startBriefing()
    await settle()

    expect(context.playing()).toHaveLength(1)
    expect(flight.practiceLines()).toContain('TGT GRID FS 468 625')
    expect(flight.practiceLines()).toContain('F7 KNEEBOARD   F6 SAY AGAIN')
    expect(flight.nav.route.map((p: { name: string }) => p.name)).toEqual(['IP Copper', 'TGT'])
    expect(flight.desk.setTasking.mock.lastCall[0]).toMatchObject({ grid: 'FS 468 625' })
  })

  it('opens the kneeboard from the controls', () => {
    const { flight, frame } = session()
    flight.startBriefing()
    Object.assign(frame, { kneeboardToggle: true })
    flight.tick(1 / 60)
    expect(flight.kneeboard.toggle).toHaveBeenCalledTimes(1)
  })

  it('takes the cues, steerpoints and card away when the tasking ends', () => {
    const { flight } = session()
    flight.startBriefing()
    const card = flight.kneeboard
    const mine = { name: 'Direct', north: 1, east: 2 }
    flight.nav.route.push(mine)
    flight.endTasking()

    expect(flight.nav.route).toEqual([mine])
    expect(flight.desk.setTasking).toHaveBeenLastCalledWith(null)
    expect(flight.hud.setSteerpoint).toHaveBeenLastCalledWith(null)
    expect(card.dispose).toHaveBeenCalled()
    expect(flight.kneeboard).toBeNull()
    expect(flight.practiceLines()).toEqual([])
  })

  it('gives the targeting pod the 9-line point on the ground, and takes it back', () => {
    const { flight } = session()
    flight.startBriefing()
    const { north, east } = DEV_TASKING.target
    expect(flight.player.podCueNED).toEqual([north, east, -getTerrainHeightAtNED([north, east, 0])])
    flight.endTasking()
    expect(flight.player.podCueNED).toBeNull()
  })

  it('briefs nothing in a scenario without a tasking', () => {
    const { flight } = session(FREE_FLIGHT)
    flight.startBriefing()
    expect(flight.briefing).toBeNull()
  })

  it('reads the brief again when the controls report Say Again', async () => {
    const { flight, context, shown, frame } = session()
    flight.startBriefing()
    await settle()
    context.advance(30)
    await settle()
    expect(flight.briefing.onAir).toEqual(LINES[1])

    Object.assign(frame, { sayAgain: true })
    flight.tick(1 / 60)
    await settle()
    expect(flight.briefing.onAir).toEqual(LINES[0])
    expect(shown.map(s => s.text)).toEqual([LINES[0]!.text, LINES[1]!.text, LINES[0]!.text])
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

/** A sequencer on a real RadioVoice, and the means to let lines finish. */
function briefing(loadClip?: (path: string) => Promise<ArrayBuffer | null>) {
  const air = radio(loadClip)
  const sequencer = new BriefSequencer(air.voice)
  /** End whatever is on the air and let the next call start. */
  const finish = async () => {
    await settle()
    air.context.advance(30)
    await settle()
  }
  const finishLines = async (count: number) => {
    for (let i = 0; i < count; i++) await finish()
  }
  const texts = () => air.shown.map(s => s.text)
  const numbers = () => sequencer.delivered.map(line => line.number)
  return { ...air, sequencer, finish, finishLines, texts, numbers }
}

const ALL_TEXT = LINES.map(line => line.text)
const URGENT = radioCalls.awacsIncomingMissile()

describe('the full brief', () => {
  it('speaks all nine lines in order, each from its own clip', async () => {
    const { sequencer, finishLines, texts, paths, numbers, shown, context } = briefing()
    sequencer.start(DEV_TASKING)
    expect(sequencer.lines).toEqual(LINES)
    expect(sequencer.delivered).toEqual([])
    await finishLines(9)
    await settle()

    expect(texts()).toEqual(ALL_TEXT)
    expect(shown.every(s => s.audible)).toBe(true)
    expect(paths).toEqual(LINES.map(line => `radio/${line.clipId}.wav`))
    expect(numbers()).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9])
    expect(sequencer.onAir).toBeNull()
    expect(context.playing()).toEqual([])
  })

  it('taken as read, it is all there without a word, until Say Again', async () => {
    const { sequencer, finishLines, texts, numbers } = briefing()
    sequencer.takeAsRead(DEV_TASKING)
    sequencer.tick(60, { north: DEV_TASKING.ip.north, east: DEV_TASKING.ip.east, airborne: true })
    await finishLines(1)
    expect(sequencer.brief).toBe(DEV_TASKING)
    expect(numbers()).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9])
    expect(texts()).toEqual([])
    sequencer.sayAgain()
    await finishLines(9)
    expect(texts()).toEqual(ALL_TEXT)
  })

  it('delivers a line when it goes on the air, not before', async () => {
    const { sequencer, finishLines, numbers } = briefing()
    sequencer.start(DEV_TASKING)
    await finishLines(3)
    expect(sequencer.onAir).toEqual(LINES[3])
    expect(numbers()).toEqual([1, 2, 3, 4])
  })

  it('reports each change of line', async () => {
    const { voice, context } = radio()
    const seen: Array<number | null> = []
    const sequencer: BriefSequencer = new BriefSequencer(voice, () => seen.push(sequencer.onAir?.number ?? null))
    sequencer.start(DEV_TASKING)
    await settle()
    context.advance(30)
    await settle()
    expect(seen.filter((n, i) => n !== seen[i - 1])).toEqual([null, 1, null, 2])
  })
})

describe('an urgent call over the brief', () => {
  it('cuts the line, then restarts it from the beginning and carries on in order', async () => {
    const { sequencer, voice, context, finish, finishLines, texts, numbers } = briefing()
    sequencer.start(DEV_TASKING)
    await finishLines(2)
    context.advance(1) // part way through line 3
    const cut = context.playing()[0]!

    const urgent = voice.play(URGENT)
    expect(cut.stopped).toBe(true)
    await settle()
    expect(sequencer.onAir).toBeNull()
    expect(context.playing()).toHaveLength(1)

    await finish()
    await expect(urgent).resolves.toBe('completed')
    expect(sequencer.onAir).toEqual(LINES[2])
    await finishLines(7)

    expect(texts()).toEqual([...ALL_TEXT.slice(0, 3), URGENT.text, ...ALL_TEXT.slice(2)])
    expect(numbers()).toHaveLength(9)
  })

  it('restarts the same line as often as it is interrupted', async () => {
    const { sequencer, voice, finish, finishLines, texts } = briefing()
    sequencer.start(DEV_TASKING)
    await settle()
    for (let i = 0; i < MAX_REFUSALS + 1; i++) {
      void voice.play(URGENT)
      await finish()
      expect(sequencer.onAir).toEqual(LINES[0])
    }
    await finishLines(9)
    expect(texts().filter(t => t === ALL_TEXT[0])).toHaveLength(MAX_REFUSALS + 2)
    expect(texts().at(-1)).toBe(ALL_TEXT[8])
  })
})

describe('say again', () => {
  it('abandons the run part way and reads the whole brief from line 1', async () => {
    const { sequencer, context, finishLines, texts, numbers } = briefing()
    sequencer.start(DEV_TASKING)
    await finishLines(4)
    const cut = context.playing()[0]!

    sequencer.sayAgain()
    expect(cut.stopped).toBe(true)
    expect(numbers()).toEqual([1, 2, 3, 4, 5]) // still on the card
    await settle()
    expect(sequencer.onAir).toEqual(LINES[0])
    await finishLines(9)
    await settle()

    // The abandoned run adds nothing: line 6 is heard once, in the replay.
    expect(texts()).toEqual([...ALL_TEXT.slice(0, 5), ...ALL_TEXT])
    expect(context.playing()).toEqual([])
  })

  it('reads it again after the brief has finished', async () => {
    const { sequencer, finishLines, texts, numbers } = briefing()
    sequencer.start(DEV_TASKING)
    await finishLines(9)
    sequencer.sayAgain()
    expect(numbers()).toHaveLength(9)
    await finishLines(9)
    expect(texts()).toEqual([...ALL_TEXT, ...ALL_TEXT])
  })

  it('runs one replay however often it is pressed', async () => {
    const { sequencer, context, finishLines, texts } = briefing()
    sequencer.start(DEV_TASKING)
    await finishLines(2)
    sequencer.sayAgain()
    sequencer.sayAgain()
    sequencer.sayAgain()
    await settle()
    expect(context.playing()).toHaveLength(1)
    await finishLines(9)
    expect(texts()).toEqual([...ALL_TEXT.slice(0, 3), ...ALL_TEXT])
  })

  it('waits for an urgent call that is on the air', async () => {
    const { sequencer, voice, finish, finishLines, texts } = briefing()
    sequencer.start(DEV_TASKING)
    await finishLines(2)
    const urgent = voice.play(URGENT)
    await settle()
    sequencer.sayAgain()
    await finish()
    await expect(urgent).resolves.toBe('completed')
    await finishLines(9)
    expect(texts()).toEqual([...ALL_TEXT.slice(0, 3), URGENT.text, ...ALL_TEXT])
  })

  it('does nothing without a tasking', async () => {
    const { sequencer, texts } = briefing()
    sequencer.sayAgain()
    await settle()
    expect(texts()).toEqual([])
  })
})

describe('missing audio', () => {
  it('shows that line as text once and carries on', async () => {
    const { sequencer, finishLines, texts, shown, numbers } = briefing(
      async path => (path.includes('line3') ? null : readClip(path)))
    sequencer.start(DEV_TASKING)
    await finishLines(9)

    expect(texts()).toEqual(ALL_TEXT)
    expect(shown.map(s => s.audible)).toEqual([true, true, false, true, true, true, true, true, true])
    expect(numbers()).toHaveLength(9)
  })

  it('gets through the whole brief with no audio at all', async () => {
    const { sequencer, finishLines, texts, shown } = briefing(async () => null)
    sequencer.start(DEV_TASKING)
    await finishLines(9)
    expect(texts()).toEqual(ALL_TEXT)
    expect(shown.some(s => s.audible)).toBe(false)
    expect(sequencer.onAir).toBeNull()
  })
})

describe('the end of a tasking or session', () => {
  it('says nothing more once the radio is disposed', async () => {
    const { sequencer, voice, context, finishLines, texts } = briefing()
    sequencer.start(DEV_TASKING)
    await finishLines(2)
    voice.dispose()
    await finishLines(3)
    expect(texts()).toEqual(ALL_TEXT.slice(0, 3))
    expect(context.playing()).toEqual([])
  })

  it('does not restart an interrupted line after stop', async () => {
    const { sequencer, voice, finishLines, texts } = briefing()
    sequencer.start(DEV_TASKING)
    await finishLines(1)
    void voice.play(URGENT)
    await settle() // the brief is now waiting for the radio to clear
    sequencer.stop()
    await finishLines(3)
    expect(texts()).toEqual([...ALL_TEXT.slice(0, 2), URGENT.text])
    expect(sequencer.delivered).toEqual([])
    expect(sequencer.lines).toEqual([])
  })

  it('starts a new tasking with a clean card and nothing left from the old one', async () => {
    const { sequencer, finishLines, texts, numbers } = briefing()
    sequencer.start(DEV_TASKING)
    await finishLines(4)

    // Same clips, another speaker, so old and new lines can be told apart.
    const next = { ...DEV_TASKING, jtac: 'Axe 31' }
    sequencer.start(next)
    expect(numbers()).toEqual([])
    await finishLines(9)

    expect(texts().slice(5)).toEqual(briefLines(next).map(line => line.text))
    expect(sequencer.brief).toBe(next)
    expect(numbers()).toHaveLength(9)
  })
})

describe('a radio that will not air a line', () => {
  it.each(['dropped', 'expired', 'superseded'] as const)('offers a %s line a few times, then moves on', async outcome => {
    const asked: string[] = []
    const refusing: BriefRadio = {
      play: async request => {
        asked.push(request.clips[0]!)
        return outcome
      },
      whenIdle: async () => {},
    }
    const sequencer = new BriefSequencer(refusing)
    sequencer.start(DEV_TASKING)
    await settle()

    expect(asked).toEqual(LINES.flatMap(line => Array<string>(MAX_REFUSALS).fill(line.clipId)))
    expect(sequencer.delivered).toEqual([])
  })

  it('stops asking once a call is cancelled for it', async () => {
    let asked = 0
    const closed: BriefRadio = {
      play: async (): Promise<RadioOutcome> => { asked++; return 'cancelled' },
      whenIdle: async () => {},
    }
    new BriefSequencer(closed).start(DEV_TASKING)
    await settle()
    expect(asked).toBe(1)
  })
})
