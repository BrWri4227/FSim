/**
 * The bundled CAS speech: the Open Field 9-line and the mark calls, played by
 * the real radio from the committed clips, and the text that stands in when a
 * clip cannot be played. Levels and lengths are checked; nobody has listened.
 */
import { createHash } from 'crypto'
import { readFileSync } from 'fs'
import { resolve } from 'path'
import { describe, expect, it, vi } from 'vitest'
import { RadioVoice, radioCalls, type RadioStart } from '../../audio/RadioVoice'
import manifest from '../../audio/radioManifest.json'
import { briefLines } from './Brief'
import { BriefSequencer } from './BriefSequencer'
import {
  CAS_CALL_PARTS, FROM_MARK, MARK_ON_THE_WAY, MARK_ON_TOP, jtacCall, offsetSentence, sentence, type CasCall,
} from './CasCalls'
import { OPEN_FIELD_CAS } from './CasCatalog'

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

const words = (text: string) => text.replace(/[.,]/g, '')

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

const settle = () => new Promise<void>(done => setTimeout(done, 0))

/** A radio on a clock the test drives, decoding the durations from the real WAV headers. */
function radio(missing: (path: string) => boolean = () => false) {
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
  const voice = new RadioVoice({
    context: context as unknown as AudioContext,
    destination: {} as AudioNode,
    present: start => shown.push(start),
    loadClip: async path => {
      if (missing(path)) return null
      const file = readFileSync(resolve(SOUNDS, path))
      return file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength) as ArrayBuffer
    },
  })
  /** Run the audio clock until `done`, ending each source as its time passes. */
  const until = async (done: () => boolean) => {
    for (let i = 0; i < 2000 && !done(); i++) {
      await settle()
      context.currentTime += 0.5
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
  return { voice, shown, until, play }
}

describe('the CAS clips', () => {
  const wanted = [...CAS_CALL_PARTS, ...LINES].map(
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

describe('the bundled Open Field speech', () => {
  it('reads all nine lines from their clips', async () => {
    const r = radio()
    const brief = new BriefSequencer(r.voice)
    brief.start(BRIEF)
    await r.until(() => brief.delivered.length === 9 && !brief.onAir)
    expect(r.shown.map(s => [s.text, s.audible])).toEqual(LINES.map(line => [line.text, true]))
  })

  it('speaks every mark call whole, saying what it shows', async () => {
    const r = radio()
    for (const call of MARK_CALLS) {
      expect(call.clips.length, call.text).toBeGreaterThan(0)
      const phrases = call.clips.map(id => manifest.clips.find(c => c.id === id)!.phrase)
      expect(words(call.text)).toBe(`Axe 21: ${words(phrases.join(' '))}`)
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
