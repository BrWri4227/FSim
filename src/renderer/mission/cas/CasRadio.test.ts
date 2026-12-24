/**
 * The bundled CAS speech: each catalog 9-line, the mark calls and the damage
 * reports, played by the real radio from the committed clips, and the text that
 * stands in when a clip cannot be played. Levels and lengths are checked; nobody
 * has listened.
 */
import { createHash } from 'crypto'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'fs'
import { createRequire } from 'module'
import { tmpdir } from 'os'
import { join, resolve } from 'path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Scene } from 'three'

vi.mock('../../scene/ExplosionEffect', async importOriginal => ({
  ...await importOriginal<typeof import('../../scene/ExplosionEffect')>(),
  stepExplosionPool: vi.fn(),
}))
vi.mock('../../scene/AircraftExplosion', async importOriginal => ({
  ...await importOriginal<typeof import('../../scene/AircraftExplosion')>(),
  stepAircraftExplosions: vi.fn(),
}))
vi.mock('../../ui/BriefKneeboard', () => ({
  BriefKneeboard: class {
    update = vi.fn()
    toggle = vi.fn()
    setSuppressed = vi.fn()
    dispose = vi.fn()
  },
}))

import { attacker } from '../../../test/casAttack'
import { depotSortie } from '../../../test/casDepot'
import { openFieldSortie } from '../../../test/casOpenField'
import { DT, stubBrowser } from '../../../test/casSession'
import { bundledRadio, pending } from '../../../test/radioAudio'
import { A10C } from '../../data/aircraft/a10c'
import { buildStationLoadout } from '../../data/weapons/stationLoadout'
import { EntityManager } from '../../entities/EntityManager'
import { PlayerAircraft } from '../../entities/PlayerAircraft'
import { spawnPhase } from '../ScenarioSpawner'
import { CasMarks, MAX_MARK_OFFSET_M } from '../../battlefield/CasMarks'
import { SCENARIO_CATALOG } from '../scenarios'
import { RadioVoice, radioCalls, radioRank, type RadioRequest, type RadioStart } from '../../audio/RadioVoice'
import manifest from '../../audio/radioManifest.json'
import { CombatEventBus } from '../../combat/CombatEventBus'
import { getTerrainHeightAtNED } from '../../scene/TerrainHeight'
import { ftToM } from '../../utils/Units'
import type { AttackAssessor } from './AttackAssessor'
import { briefLines, type MapPoint } from './Brief'
import { CasBda, END_PAUSE_SEC, PASS_QUIET_SEC } from './CasBda'
import { BriefSequencer } from './BriefSequencer'
import {
  CAS_CALL_PARTS, CHECK_FIRE, FROM_MARK, FROM_SMOKE, MARK_ON_THE_WAY, MARK_ON_TOP, jtacCall, offsetSentence, reportSentences,
  sentence, type CasCall, type PassEffect, type TargetTally,
} from './CasCalls'
import { OPEN_FIELD_CAS, type CasTask } from './CasCatalog'
import { JTAC_CALL_PARTS, reachableCalls } from './JtacCalls'

const ROOT = resolve(__dirname, '../../../..')
const SOUNDS = resolve(ROOT, 'src/renderer/public/sounds')

type CatalogClip = { id: string; speaker: string; phrase: string; spoken: string }
const catalogClips = (file: string): CatalogClip[] =>
  JSON.parse(readFileSync(resolve(ROOT, 'tools/tts', file), 'utf8')).clips

const BRIEF = OPEN_FIELD_CAS.tasks[0]!.brief
const LINES = briefLines(BRIEF)

/** The mark calls a mission can make: every compass point at every distance in reach. */
const WAY = jtacCall(BRIEF.jtac, sentence(MARK_ON_THE_WAY))
const ON_TOP: CasCall[] = [0, 45, 90, 135, 180, 225, 270, 315].flatMap(deg => [50, 100, 150].map(metres => {
  const rad = (deg * Math.PI) / 180
  const target = { north: Math.cos(rad) * metres, east: Math.sin(rad) * metres }
  return jtacCall(BRIEF.jtac, sentence(MARK_ON_TOP), offsetSentence(FROM_MARK, { north: 0, east: 0 }, target))
}))
const MARK_CALLS = [WAY, ...ON_TOP, jtacCall(BRIEF.jtac, sentence(MARK_ON_TOP))]

const words = (text: string) => text.replace(/[.,]/g, '').toLowerCase()

/** Every report a tasking can give: each way of splitting its targets over earlier passes and this one. */
function reportCalls(task: CasTask): CasCall[] {
  const targets = task.roster.filter(u => u.role === 'TARGET')
  const tally = (units: typeof targets): TargetTally[] => [...new Set(units.map(u => u.targetId))]
    .map(targetId => ({ targetId, count: units.filter(u => u.targetId === targetId).length }))
  const calls = new Map<string, CasCall>()
  const add = (call: CasCall) => calls.set(call.text, call)
  const point = (u: (typeof targets)[number]): MapPoint => ({ north: u.positionNED[0], east: u.positionNED[1] })
  /** Each target is standing (0), gone earlier (1) or gone on this pass (2). */
  for (let split = 0; split < 3 ** targets.length; split++) {
    const fate = targets.map((_, i) => Math.floor(split / 3 ** i) % 3)
    const left = targets.filter((_, i) => fate[i] === 0)
    const fresh = targets.filter((_, i) => fate[i] === 2)
    const gone = targets.filter((_, i) => fate[i] !== 0)
    const effects: PassEffect[] = fresh.length ? ['destroyed'] : ['none', 'damaged', 'other']
    for (const effect of effects) {
      add(jtacCall(task.brief.jtac, ...reportSentences(effect, tally(fresh), tally(left))))
      for (const wreck of gone) {
        for (const next of left) {
          add(jtacCall(task.brief.jtac, ...reportSentences(effect, tally(fresh), tally(left)),
            offsetSentence(FROM_SMOKE, point(wreck), point(next))))
        }
      }
    }
    add(jtacCall(task.brief.jtac, ...reportSentences(null, tally(gone), tally(left))))
  }
  return [...calls.values()]
}
const TASKS = SCENARIO_CATALOG.flatMap(scenario => scenario.cas?.tasks ?? [])
/** Every tasking's nine lines, not only Open Field's. */
const ALL_LINES = TASKS.flatMap(task => briefLines(task.brief))

function readWav(file: string) {
  const bytes = readFileSync(resolve(SOUNDS, manifest.directory + file))
  const samples = Array.from({ length: bytes.readUInt32LE(40) / 2 }, (_, i) => bytes.readInt16LE(44 + i * 2) / 32768)
  return {
    sha256: createHash('sha256').update(bytes).digest('hex'),
    durationSec: samples.length / bytes.readUInt32LE(24),
    peak: samples.reduce((peak, s) => Math.max(peak, Math.abs(s)), 0),
    rms: Math.sqrt(samples.reduce((sum, s) => sum + s * s, 0) / samples.length),
  }
}

/** Lets the radio's promises run. A zero timeout would cost a Windows clock tick (15 ms) a step. */
const settle = () => new Promise<void>(done => setImmediate(done))

/** A radio on a clock the test drives, decoding the durations from the real WAV headers. */
function radio(missing: (path: string) => boolean = () => false, stepSec = 0.5) {
  const sources: { duration: number; startAt: number; done: boolean; onended: (() => void) | null }[] = []
  const context = {
    currentTime: 0,
    sampleRate: 24000,
    state: 'running',
    createBuffer: (_channels: number, frames: number, rate: number) => ({ duration: frames / rate }),
    decodeAudioData: async (bytes: ArrayBuffer) => {
      const view = Buffer.from(bytes)
      return { duration: view.readUInt32LE(40) / view.readUInt32LE(28) }
    },
    createBufferSource: () => {
      const source = {
        buffer: null as { duration: number } | null,
        duration: 0, startAt: 0, done: false,
        onended: null as (() => void) | null,
        connect() {},
        disconnect() {},
        start(when = 0) {
          source.startAt = when
          source.duration = source.buffer!.duration
          sources.push(source)
        },
        stop() { source.done = true },
      }
      return source
    },
  }
  const shown: RadioStart[] = []
  /** Every clip file asked for, in order. */
  const loaded: string[] = []
  const voice = new RadioVoice({
    context: context as unknown as AudioContext,
    destination: {} as AudioNode,
    present: start => shown.push(start),
    loadClip: async path => {
      loaded.push(path)
      if (missing(path)) return null
      const file = readFileSync(resolve(SOUNDS, path))
      return file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength) as ArrayBuffer
    },
  })
  /** Run the audio clock until `done`, ending each source as its time passes. */
  const until = async (done: () => boolean) => {
    for (let i = 0; i < 2000 && !done(); i++) {
      await settle()
      context.currentTime += stepSec
      for (const source of sources) {
        if (source.done || source.startAt + source.duration > context.currentTime) continue
        source.done = true
        source.onended?.()
      }
    }
    await settle()
    expect(done()).toBe(true)
  }
  const play = async (call: CasCall) => {
    let outcome = ''
    void voice.play({ speaker: 'jtac', ...call }).then(result => { outcome = result })
    await until(() => outcome !== '')
    return outcome
  }
  /** Move the audio clock on, ending the sources whose time has passed. */
  const advance = async (sec: number) => {
    context.currentTime += sec
    for (const source of sources) {
      if (source.done || source.startAt + source.duration > context.currentTime) continue
      source.done = true
      source.onended?.()
    }
    await settle()
  }
  return { voice, shown, loaded, until, play, advance }
}

describe('the CAS clips', () => {
  const wanted = [...CAS_CALL_PARTS, ...JTAC_CALL_PARTS, ...ALL_LINES].map(
    ({ clipId, phrase, spoken }) => ({ id: clipId, speaker: 'jtac', phrase, spoken }))

  it('are authored in cas11.json as the game displays them, with no id shared or left over', () => {
    const cas = catalogClips('cas11.json')
    const byId = (a: CatalogClip, b: CatalogClip) => a.id.localeCompare(b.id)
    expect([...cas].sort(byId)).toEqual([...wanted].sort(byId))
    const ids = [...catalogClips('catalog.json'), ...cas].map(clip => clip.id)
    expect(new Set(ids).size).toBe(ids.length)
  })

  it('are all generated, in the JTAC voice, at a usable length and level', () => {
    for (const want of wanted) {
      const clip = manifest.clips.find(c => c.id === want.id)
      expect(clip, `radioManifest.json lacks ${want.id}`).toMatchObject({ ...want, voice: 'am_michael' })
      expect(clip!.file).toBe(`${want.id}.wav`)
      const wav = readWav(clip!.file)
      expect(wav.sha256, want.id).toBe(clip!.sha256)
      expect(wav.durationSec, want.id).toBeCloseTo(clip!.durationSec, 2)
      expect(wav.durationSec, want.id).toBeGreaterThan(0.25)
      expect(wav.durationSec, want.id).toBeLessThan(10)
      expect(wav.peak, want.id).toBeLessThan(0.8)
      expect(wav.rms, want.id).toBeGreaterThan(0.05)
    }
  })
})

const CHECK_FIRE_TEXT = 'Axe 21: Check fire, check fire, friendlies'

describe('the check-fire call, from a hit to the loudspeaker', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  /** A bomb whose splash damages one friendly truck of the depot, heard on the real radio. */
  async function splash(missing?: (path: string) => boolean) {
    stubBrowser()
    const r = radio(missing)
    const s = await depotSortie({ voice: r.voice })
    const truck = s.friends[0]!
    const at = s.place(truck)
    s.bomb('mk82', { north: at.north, east: at.east + 47 }, 150)
    const heard = () => r.shown.find(start => start.text === CHECK_FIRE_TEXT)
    /** The comms line as the call went out, and the sim seconds it took. */
    let line = ''
    let sec = 0
    for (; sec < 12 && !heard(); sec += 0.25) {
      await s.flySec(0.25)
      await r.advance(0.25)
      line = s.flight.radioText
    }
    expect(truck.state.hp).toBeGreaterThan(0)
    expect(truck.state.hp).toBeLessThan(truck.spec.hpMax)
    return { r, start: heard(), line, sec }
  }

  it('plays the committed clip with the same words on the comms line', async () => {
    const { r, start, line } = await splash()
    expect(start).toMatchObject({ speaker: 'jtac', audible: true })
    expect(r.loaded).toContain('radio/jtac.check_fire.wav')
    expect(line).toBe(CHECK_FIRE_TEXT)
  })

  it('puts the words up just as soon when the clip is missing', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    const voiced = await splash()
    const silent = await splash(path => path.includes('check_fire'))
    expect(silent.start).toMatchObject({ audible: false })
    expect(silent.line).toBe(CHECK_FIRE_TEXT)
    expect(silent.sec).toBe(voiced.sec)
  })
})

describe('the package verifier', () => {
  type Clip = (typeof manifest.clips)[number]
  type Manifest = Omit<typeof manifest, 'clips'> & { clips: Clip[] }
  const verifier = () => createRequire(resolve(ROOT, 'package.json'))('./scripts/verify-radio-package.cjs') as {
    REQUIRED: readonly string[]
    checkManifest(manifest: Manifest, errors: string[]): void
    checkClips(manifest: Manifest, label: string, directory: string, errors: string[]): void
  }
  const shipped = (): Manifest => structuredClone(manifest)
  const CHECK = 'jtac.check_fire'
  const one = (m: Manifest): Clip => m.clips.find(c => c.id === CHECK)!

  it('accepts the shipped catalog and its source clips', () => {
    const errors: string[] = []
    verifier().checkManifest(shipped(), errors)
    verifier().checkClips(shipped(), 'source', resolve(SOUNDS, manifest.directory), errors)
    expect(errors).toEqual([])
  })

  it('package requirements cover every reachable JTAC clip', () => {
    // What the code can ask the radio for, not a second list of names kept by hand.
    const reachable = new Set([
      ...TASKS.flatMap(task => reachableCalls(task.brief.jtac)).flatMap(call => call.clips),
      ...[...CAS_CALL_PARTS, ...JTAC_CALL_PARTS, ...ALL_LINES].map(part => part.clipId),
    ])
    const { REQUIRED } = verifier()
    expect(reachable.size).toBeGreaterThan(100)
    expect([...reachable].filter(id => !REQUIRED.includes(id))).toEqual([])
    expect(REQUIRED.filter(id => !manifest.clips.some(clip => clip.id === id))).toEqual([])
  })

  it.each<[string, (m: Manifest) => void, RegExp]>([
    ['an attack call clip left out', m => { m.clips = m.clips.filter(c => c.id !== 'jtac.why_sector_end') },
      /required clip jtac\.why_sector_end is not in the manifest/],
    ['a CAS clip left out', m => { m.clips = m.clips.filter(c => c.id !== CHECK) }, /check_fire.*not in the manifest/],
    ['an id listed twice', m => { m.clips.push({ ...one(m) }) }, /duplicate id jtac\.check_fire/],
    ['a clip nobody authored', m => { m.clips.push({ ...one(m), id: 'jtac.extra', file: 'jtac.extra.wav' }) }, /jtac\.extra.*authored/],
    ['a remote path', m => { one(m).file = 'https://example.com/check.wav' }, /invalid path/],
    ['an absolute path', m => { one(m).file = 'C:/sounds/jtac.check_fire.wav' }, /invalid path/],
    ['a path out of the folder', m => { one(m).file = '../jtac.check_fire.wav' }, /invalid path/],
    ['display text other than authored', m => { one(m).phrase = 'Cleared hot' }, /jtac\.check_fire.*phrase/],
    ['a spoken form other than authored', m => { one(m).spoken = 'Cleared hot!' }, /jtac\.check_fire.*spoken/],
  ])('refuses %s', (_name, spoil, reason) => {
    const bad = shipped()
    spoil(bad)
    const errors: string[] = []
    verifier().checkManifest(bad, errors)
    expect(errors.join('\n')).toMatch(reason)
  })

  it.each<[string, Buffer | null, RegExp]>([
    ['a missing WAV', null, /jtac\.check_fire: missing/],
    ['a file that is not a WAV', Buffer.alloc(64), /not a RIFF/],
  ])('refuses %s', (_name, bytes, reason) => {
    const folder = mkdtempSync(join(tmpdir(), 'fsim-radio-'))
    try {
      if (bytes) writeFileSync(join(folder, `${CHECK}.wav`), bytes)
      const errors: string[] = []
      verifier().checkClips({ ...shipped(), clips: [one(shipped())] }, 'package', folder, errors)
      expect(errors.join('\n')).toMatch(reason)
    } finally {
      rmSync(folder, { recursive: true, force: true })
    }
  })
})

/** Read one tasking's brief from start to finish. */
async function readBrief(task: CasTask, missing?: (path: string) => boolean) {
  const r = radio(missing)
  const brief = new BriefSequencer(r.voice)
  brief.start(task.brief)
  await r.until(() => brief.delivered.length === 9 && !brief.onAir)
  return { ...r, brief }
}

describe('the four taskings', () => {
  it('line eight matches actual friendly positions after neutral placement', () => {
    for (const { cas } of SCENARIO_CATALOG.filter(s => s.cas)) {
      for (const [index, task] of cas!.tasks.entries()) {
        const scene = new Scene()
        const player = new PlayerAircraft(A10C, [], scene, true, false)
        const manager = new EntityManager(scene, player)
        spawnPhase(cas!.phases[index]!, manager, player, cas!.id)
        const units = manager.getGroundTargets()
        const friendly = units.filter(u => u.role === 'FRIENDLY')
        expect(units.filter(u => u.role === 'NEUTRAL')).toHaveLength(2)
        const mean = (axis: 0 | 1) => Math.round(friendly.reduce((sum, u) => sum + u.state.positionNED[axis], 0) / friendly.length)
        const friendlies = friendly.length ? {
          north: mean(0), east: mean(1), radiusM: task.brief.friendlies!.radiusM,
        } : undefined
        expect(friendlies).toEqual(task.brief.friendlies)
        const { clipId, phrase, spoken } = briefLines({ ...task.brief, friendlies })[7]!
        const clip = manifest.clips.find(c => c.id === clipId)
        expect(clip).toMatchObject({ phrase, spoken })
        expect(readWav(clip!.file).sha256).toBe(clip!.sha256)
      }
    }
  })

  it('are the two legs of Timber Edge between Open Field and Depot Ridge', () => {
    expect(TASKS.map(task => task.brief.id)).toEqual(['open_field', 'timber_edge', 'timber_column', 'depot_ridge'])
  })

  it.each(TASKS.map(task => [task.brief.id, task] as const))(
    '%s reads all nine lines from its own clips', async (id, task) => {
      const r = await readBrief(task)
      expect(r.shown.map(s => [s.text, s.audible])).toEqual(briefLines(task.brief).map(line => [line.text, true]))
      expect(r.loaded).toEqual(Array.from({ length: 9 }, (_, i) => `radio/jtac.brief_${id}_line${i + 1}.wav`))
    })

  it('cannot pass on the text fallback: one missing clip shows as a silent line', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    const r = await readBrief(TASKS[2]!, path => path.endsWith('timber_column_line6.wav'))
    expect(r.shown.map(s => s.audible)).toEqual([true, true, true, true, true, false, true, true, true])
    vi.restoreAllMocks()
  })

  it('replays a brief from line one when asked to say again part way through', async () => {
    const task = TASKS[1]!
    const lines = briefLines(task.brief).map(line => line.text)
    const r = radio()
    const brief = new BriefSequencer(r.voice)
    brief.start(task.brief)
    await r.until(() => brief.onAir?.number === 5)
    brief.sayAgain()
    await r.until(() => r.shown.length === 14 && !brief.onAir)
    expect(r.shown.map(s => s.text)).toEqual([...lines.slice(0, 5), ...lines])
    expect(r.shown.every(s => s.audible)).toBe(true)
  })

  it('has words for a correction from any bearing as far out as a mark can land', () => {
    const unvoiced: string[] = []
    for (let deg = 0; deg < 360; deg++) {
      const rad = (deg * Math.PI) / 180
      for (let metres = 0; metres <= MAX_MARK_OFFSET_M; metres++) {
        const to = { north: Math.cos(rad) * metres, east: Math.sin(rad) * metres }
        const offset = offsetSentence(FROM_MARK, { north: 0, east: 0 }, to)
        if (offset && !offset.parts) unvoiced.push(offset.phrase)
      }
    }
    expect(unvoiced).toEqual([])
  })
})

describe('the bundled Open Field speech', () => {
  it('speaks every mark call whole, saying what it shows', async () => {
    const r = radio()
    for (const call of MARK_CALLS) {
      expect(call.clips.length, call.text).toBeGreaterThan(0)
      const phrases = call.clips.map(id => manifest.clips.find(c => c.id === id)!.phrase)
      expect(words(call.text)).toBe(words(`Axe 21: ${phrases.join(' ')}`))
      expect(await r.play(call), call.text).toBe('completed')
    }
    expect(r.shown.every(s => s.audible)).toBe(true)
  })

  it('keeps the whole brief and the mark calls as text when the audio is missing', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const r = radio(() => true)
    const brief = new BriefSequencer(r.voice)
    brief.start(BRIEF)
    await r.until(() => brief.delivered.length === 9 && !brief.onAir)
    expect(await r.play(ON_TOP[0]!)).toBe('unavailable')
    expect(r.shown.map(s => [s.text, s.audible]))
      .toEqual([...LINES.map(line => line.text), ON_TOP[0]!.text].map(text => [text, false]))
    warn.mockRestore()
  })

  it('lets an urgent call cut a line off, then reads that line again', async () => {
    const r = radio()
    const brief = new BriefSequencer(r.voice)
    brief.start(BRIEF)
    await r.until(() => brief.onAir?.number === 2)
    void r.voice.play(radioCalls.awacsIncomingMissile())
    await r.until(() => brief.delivered.length === 9 && !brief.onAir)
    expect(r.shown.map(s => s.text)).toEqual([
      LINES[0]!.text, LINES[1]!.text, 'AWACS: Incoming missile', ...LINES.slice(1).map(line => line.text),
    ])
  })
})

describe('the bundled check-fire warning', () => {
  it('speaks the check-fire call whole, saying what it shows', async () => {
    const r = radio()
    const call = jtacCall(BRIEF.jtac, sentence(CHECK_FIRE))
    expect(call).toEqual({ text: 'Axe 21: Check fire, check fire, friendlies', clips: ['jtac.check_fire'] })
    expect(await r.play(call)).toBe('completed')
    expect(r.shown).toMatchObject([{ text: call.text, audible: true }])
  })
})

describe('the bundled damage reports', () => {
  it('speaks every report a catalog tasking can give, saying what it shows', async () => {
    // Long steps: there are hundreds of reports, and each only has to play through.
    const r = radio(undefined, 30)
    const calls = TASKS.flatMap(reportCalls)
    expect(calls.length).toBeGreaterThan(20)
    for (const call of calls) {
      expect(call.clips.length, call.text).toBeGreaterThan(0)
      const phrases = call.clips.map(id => manifest.clips.find(c => c.id === id)?.phrase ?? id)
      expect(words(call.text)).toBe(words(`${BRIEF.jtac}: ${phrases.join(' ')}`))
    }
    for (const call of calls) expect(await r.play(call), call.text).toBe('completed')
    expect(r.shown.every(s => s.audible)).toBe(true)
  }, 20000)

  it('has a clip for the longer distances a wreck can be from the next target', () => {
    for (let metres = 50; metres <= 500; metres += 50) {
      const call = jtacCall(BRIEF.jtac, offsetSentence(FROM_SMOKE, { north: 0, east: 0 }, { north: metres, east: 0 }))
      expect(call.clips.length, call.text).toBe(3)
    }
    expect(jtacCall(BRIEF.jtac, offsetSentence(FROM_SMOKE, { north: 0, east: 0 }, { north: 100, east: 0 })))
      .toEqual({
        text: 'Axe 21: From the smoke, north one hundred',
        clips: ['jtac.from_smoke', 'jtac.dir_north', 'jtac.m_100'],
      })
  })

  it('shares the radio with a mark call and an urgent warning, losing and repeating neither', async () => {
    const r = radio()
    const task = OPEN_FIELD_CAS.tasks[0]!
    const scene = new (await import('three')).Scene()
    const marks = new CasMarks(task, { scene, radio: r.voice, onText: () => {} })
    const bus = new CombatEventBus(() => 0)
    const bda = new CasBda({ bus, shooterId: 'player', radio: r.voice, onText: () => {} })
    bda.startTask(task)

    const live = task.roster.map(u => ({ entityId: u.id, state: { positionNED: [...u.positionNED] as [number, number, number], destroyed: false } }))
    const { ip, target } = task.brief
    const course = { north: target.north - ip.north, east: target.east - ip.east }
    const speed = 150 / Math.hypot(course.north, course.east)
    marks.update(1 / 60, {
      positionNED: [ip.north, ip.east, -500], velocityNED: [course.north * speed, course.east * speed, 0], airborne: true,
    }, live, true)
    bus.emit({ kind: 'IMPACT', shooterId: 'player', weaponId: 'gau8', weaponClass: 'GUN', impactNED: [0, 0, 0] })
    bda.update(PASS_QUIET_SEC, { outstanding: 0, live, wrecks: [] })
    marks.transmit()

    await r.until(() => r.shown.length === 1)
    void r.voice.play(radioCalls.awacsIncomingMissile())
    await r.until(() => r.shown.length >= 4 && bda.taskReported === false)
    for (let i = 0; i < 40; i++) await r.advance(0.5)
    expect(r.shown.map(s => s.text)).toEqual([
      'Axe 21: No effect. Two tanks, one truck remaining',
      'AWACS: Incoming missile',
      'Axe 21: Mark on the way',
      'Axe 21: No effect. Two tanks, one truck remaining',
    ])
  })
})

describe('the Open Field final report', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('closes a sortie flown through brief, smoke, a miss, two tanks and the truck, then flies on', async () => {
    stubBrowser()
    const r = radio()
    const s = await openFieldSortie({ judged: true, voice: r.voice })
    const heard = () => r.shown.map(s => s.text)
    /** The sim and the audio clock, together. `run` flies the jet on, `fly` holds it on its aim. */
    const live = async (sec: number, step: (ticks: number) => Promise<void> = s.fly) => {
      for (let t = 0; t < sec; t += 0.5) {
        await step(30)
        await r.advance(0.5)
      }
    }
    const pass = async (...dead: typeof s.units) => {
      await s.burst(s.clear)
      s.kill(...dead)
      await live(PASS_QUIET_SEC + 9)
    }

    // Heading in from the air start: the nine lines, then the smoke.
    await live(45, s.run)
    expect(heard().filter(text => text.includes('Line '))).toEqual(LINES.map(line => line.text))
    expect(heard()).toContain('Axe 21: Mark on the way')
    expect(heard().some(text => text.startsWith('Axe 21: Mark on top. From mark,'))).toBe(true)

    await pass()
    await pass(...s.tanks)
    expect(s.onComplete).not.toHaveBeenCalled()
    await pass(s.truck)
    await live(END_PAUSE_SEC + 1)

    const reports = () => heard().filter(text => text.includes('remaining'))
    const wanted = [
      'Axe 21: No effect. From hits, north east one thousand two hundred. Two tanks, one truck remaining',
      'Axe 21: Two tanks destroyed, one truck remaining. From the smoke, west one hundred',
      'Axe 21: One truck destroyed, no targets remaining',
    ]
    expect(reports()).toEqual(wanted)
    expect(r.shown.every(s => s.audible)).toBe(true)
    expect(s.flight.casBda.history.map((h: { call: CasCall }) => h.call.text)).toEqual(wanted)
    expect(s.onComplete).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ outcome: 'success', objectivesCompleted: 1, canContinue: true }))

    s.flight.continueFlying()
    await s.burst(s.clear)
    await live(PASS_QUIET_SEC + 8)
    expect(reports()).toEqual(wanted)
    expect(s.onComplete).toHaveBeenCalledOnce()
    expect(s.player.state.ejected).toBe(false)
  }, 30000)
})

// ── A sortie's own calls on the real queue ──────────────────────────────────

/** A call the sortie made, and what became of it. */
interface Sent {
  text: string
  priority: NonNullable<RadioRequest['priority']>
  /** How it ended; null while it waits or plays. */
  outcome: string | null
  /** Each time it went on the air: the sim time, and whether it was voiced. */
  starts: { sec: number; audible: boolean }[]
}

/**
 * Depot Ridge on the game's radio, its defences dead so that only the JTAC is on
 * the air. The audio clock moves only when the test moves it, so a call stays on
 * the air, or waiting, for as long as the sim is flown around it. `hold` keeps a
 * clip loading until `release`.
 */
async function depotOnRadio({ missing }: { missing?: string } = {}) {
  stubBrowser()
  let holding = ''
  let release = () => {}
  let held = Promise.resolve()
  const r = bundledRadio(() => {}, {
    gate: path => holding && path.endsWith(`${holding}.wav`) ? held : Promise.resolve(),
    missing: path => missing !== undefined && path.endsWith(`${missing}.wav`),
  })
  const { stores } = buildStationLoadout(A10C, { W2: 'targeting_pod', W3: 'mk82*3', E3: 'mk82*3' })
  const depot = await depotSortie({ voice: r.voice, skill: 'ACE', stores })
  const s = { ...depot, ...attacker(depot) }
  for (const defence of s.threats) defence.applyDamage(1e9)
  /** When each of the jet's own weapons left. */
  const releasedSec: number[] = []
  s.bus.on('RELEASE', e => { if (e.shooterId === 'player') releasedSec.push(e.t) })
  s.flight.briefing.stop()

  const sent: Sent[] = []
  /** The JTAC's judgments in the order they went on the air. */
  const onAir: string[] = []
  const play = r.voice.play.bind(r.voice)
  r.voice.play = request => {
    const call: Sent = { text: request.text, priority: request.priority ?? 'routine', outcome: null, starts: [] }
    sent.push(call)
    const outcome = play({
      ...request,
      onStart: start => {
        call.starts.push({ sec: s.flight.simTimeSec, audible: start.audible })
        if (call.priority !== 'routine') onAir.push(call.text)
        request.onStart?.(start)
      },
    })
    void outcome.then(result => { call.outcome = result })
    return outcome
  }

  const settle = async () => { for (let i = 0; i < 10; i++) await pending() }
  const hear = async (sec: number) => {
    for (let t = 0; t < sec; t += 0.05) {
      await r.advance(0.05)
      await settle()
    }
  }
  const target = () => s.flight.casBda.task.brief.target as MapPoint
  /** Put the jet at an offset from the target on every tick for a while. */
  const flyAt = async (
    sec: number, north: (t: number) => number, east: number, headingDeg: number, altitudeFt: number, bankDeg = 0,
  ) => {
    for (let i = 0; i < Math.round(sec / DT); i++) {
      const [yaw, roll] = [headingDeg * Math.PI / 360, bankDeg * Math.PI / 360]
      const q = [
        Math.cos(roll) * Math.cos(yaw), Math.sin(roll) * Math.cos(yaw),
        Math.sin(roll) * Math.sin(yaw), Math.cos(roll) * Math.sin(yaw),
      ]
      const position = [target().north + north(i * DT), target().east + east, -ftToM(altitudeFt)]
      const velocity = [150 * Math.cos(headingDeg * Math.PI / 180), 150 * Math.sin(headingDeg * Math.PI / 180), 0]
      Object.assign(s.player.state, {
        positionNED: position, velocityNED: velocity, attitudeQuat: q, onGround: false,
        sv: [...position, ...velocity, ...q, 0, 0, 0],
      })
      s.flight.tick(DT)
    }
    await settle()
  }
  /** Straight at the target from the south, ending 2500 m short. */
  const runIn = (altitudeFt: number) => flyAt(3, t => -2500 - 150 * (3 - t), 0, 0, altitudeFt)
  /** Near the target and banked: no run-in, and no break-off either. */
  const loiter = (sec: number) => flyAt(sec, () => -2000, 0, 90, 7000, 45)
  const away = (sec: number) => flyAt(sec, () => -20_000, 0, 180, 9000)
  const takeoff = s.player.snapshotLoadout()
  const lay = async (at: MapPoint, altitudeFt = 7000) => {
    expect(s.player.restoreLoadout(takeoff)).toBe(true)
    const heightM = ftToM(altitudeFt) - getTerrainHeightAtNED([at.north, at.east, 0])
    await s.drop('mk82', at, { heightM, wait: false })
  }
  const land = async () => {
    while (s.flight.casField().outstanding > 0) await away(0.5)
  }
  /** The pass closes, its report and whatever else is waiting are heard out. */
  const closePass = async () => {
    await land()
    await away(PASS_QUIET_SEC + 1)
    await hear(30)
  }
  /** A bomb beside the friendlies that hurts nobody, down to its check-fire. */
  const nearMiss = async () => {
    const friend = s.place(s.friends[0]!)
    await lay({ north: friend.north, east: friend.east + 140 })
    await land()
  }
  return {
    ...s, releasedSec, sent, onAir, settle, hear, runIn, loiter, away, lay, land, closePass, nearMiss,
    hold(clip: string) {
      holding = clip
      held = new Promise<void>(done => { release = done })
    },
    release: async () => {
      release()
      await settle()
    },
    judgments: () => sent.filter(call => call.priority !== 'routine'),
    findings: () => (s.flight.attackAssessor as AttackAssessor).buildDebrief().passes
      .flatMap(p => p.deviations),
  }
}

type OnRadio = Awaited<ReturnType<typeof depotOnRadio>>

/** A first bomb from over the ceiling, so that the next run that high is an abort. */
async function overTheCeiling(s: OnRadio) {
  await s.lay(s.place(s.trucks[0]!), 16_000)
  await s.closePass()
}

const NEAR_CHECK_FIRE = 'Axe 21: Check fire! Friendlies east, seven hundred.'
const TOO_LOW = 'Axe 21: Below minimum.'
const ABORT_HIGH = 'Axe 21: Abort, abort, abort. Above maximum.'
const HIT_PARKED = /^Axe 21: Negative! You are hitting the wrong target\./

describe('the calls of a real sortie on the real queue', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  it('real pending and loading calls survive check-fire and later urgent traffic', async () => {
    const s = await depotOnRadio()
    await overTheCeiling(s)
    expect(s.onAir.splice(0)).toEqual(['Axe 21: Above maximum.'])

    // Behind a check-fire on the air: the warning of one limit, then a different mistake.
    await s.nearMiss()
    await s.settle()
    expect(s.onAir).toEqual([NEAR_CHECK_FIRE])
    await s.runIn(5000)
    const parked = s.units.find(u => u.role === 'NEUTRAL')!
    await s.lay(s.place(parked))
    await s.land()
    expect(s.onAir).toHaveLength(1)
    expect(s.judgments().slice(-2).map(call => [call.priority, call.starts.length]))
      .toEqual([['urgent', 0], ['urgent', 0]])
    await s.closePass()

    const pendingOnes = s.onAir.splice(0)
    expect(pendingOnes.slice(0, 2)).toEqual([NEAR_CHECK_FIRE, TOO_LOW])
    expect(pendingOnes[2]).toMatch(HIT_PARKED)
    expect(pendingOnes).toHaveLength(3)

    // An abort still loading, then a warning, then a check-fire that overtakes both.
    s.hold('jtac.abort')
    await s.runIn(16_000)
    await s.runIn(5000)
    await s.settle()
    expect(s.onAir).toEqual([])
    const friend = s.place(s.friends[0]!)
    await s.lay({ north: friend.north, east: friend.east + 47 })
    await s.land()
    expect(s.onAir).toEqual([CHECK_FIRE_TEXT])
    await s.release()
    await s.closePass()

    expect(s.onAir).toEqual([CHECK_FIRE_TEXT, ABORT_HIGH, TOO_LOW])
    // Every independent request started once and played out; none replaced another.
    for (const call of s.judgments()) {
      expect([call.text, call.starts.length, call.outcome]).toEqual([call.text, 1, 'completed'])
    }
    expect(s.sent.map(call => call.outcome)).not.toContain('superseded')
    // What waited went out by rank, and in the order asked within a rank.
    expect(s.onAir.map(text => radioRank([...s.judgments()].reverse().find(call => call.text === text)!.priority)))
      .toEqual([3, 2, 1])
  })

  it('the abort grace runs from the moment the abort is on the air, not from when it was asked for', async () => {
    const s = await depotOnRadio()
    await overTheCeiling(s)
    s.hold('jtac.abort')
    await s.runIn(16_000)
    const askedSec: number = s.flight.simTimeSec
    await s.loiter(3)
    await s.release()
    const abort = s.judgments().at(-1)!
    expect(abort.text).toBe(ABORT_HIGH)
    const heardSec = abort.starts[0]!.sec
    expect(heardSec - askedSec).toBeGreaterThan(2.9)

    // Over two seconds after the request and under two after the call.
    await s.lay(s.place(s.trucks[1]!))
    await s.loiter(2.1)
    await s.lay(s.place(s.trucks[2]!))
    await s.closePass()

    const [, inGrace, late] = s.releasedSec
    expect(inGrace! - askedSec).toBeGreaterThan(2)
    expect(inGrace! - heardSec).toBeLessThan(2)
    expect(late! - heardSec).toBeGreaterThan(2)
    expect(s.findings().filter(d => d.kind === 'RELEASED_AFTER_ABORT'))
      .toEqual([{ kind: 'RELEASED_AFTER_ABORT', t: late, spoken: false }])
  })

  it.each(['expired', 'cancelled', 'text-only'] as const)('an abort left %s counts only if it was shown', async control => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    const s = await depotOnRadio({ missing: control === 'text-only' ? 'jtac.abort' : undefined })
    await overTheCeiling(s)
    if (control !== 'text-only') s.hold('jtac.checkfire_friendlies')
    if (control !== 'text-only') await s.nearMiss()
    await s.runIn(16_000)
    const abort = s.judgments().at(-1)!
    expect(abort.text).toBe(ABORT_HIGH)

    if (control === 'expired') await s.hear(6)
    if (control === 'cancelled') s.flight.attackAssessor.silence()
    await s.release()
    await s.hear(8)
    await s.loiter(2.1)
    await s.lay(s.place(s.trucks[1]!))
    await s.closePass()

    const counted = s.findings().filter(d => d.kind === 'RELEASED_AFTER_ABORT')
    if (control === 'text-only') {
      expect(abort.starts).toEqual([{ sec: abort.starts[0]!.sec, audible: false }])
      expect(abort.outcome).toBe('unavailable')
      expect(counted).toHaveLength(1)
    } else {
      expect([abort.outcome, abort.starts, counted]).toEqual([control, [], []])
    }
  })
})
