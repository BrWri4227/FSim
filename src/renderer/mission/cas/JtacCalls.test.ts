/**
 * The JTAC's calls about how an attack is flown, on the real radio with the
 * committed clips: what is heard says what the comms line shows.
 */
import { readFileSync } from 'fs'
import { resolve } from 'path'
import { describe, expect, it } from 'vitest'
import { RadioVoice, type RadioStart } from '../../audio/RadioVoice'
import manifest from '../../audio/radioManifest.json'
import { SCENARIO_CATALOG } from '../scenarios'
import { reachableCalls } from './JtacCalls'

const SOUNDS = resolve(__dirname, '../../public/sounds')
const TASKS = SCENARIO_CATALOG.flatMap(scenario => scenario.cas?.tasks ?? [])

/** Lets the radio's loads and promise chains run. */
const pending = () => new Promise<void>(done => setImmediate(done))

/** Web Audio with a clock the test drives, taking each duration from the real WAV header. */
function fakeAudio() {
  const listeners = new Set<() => void>()
  const sources: { duration: number; startAt: number; done: boolean; onended: (() => void) | null }[] = []
  const context = {
    currentTime: 0,
    sampleRate: 24000,
    state: 'running' as AudioContextState,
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
    addEventListener: (_type: string, listener: () => void) => { listeners.add(listener) },
    removeEventListener: (_type: string, listener: () => void) => { listeners.delete(listener) },
  }
  const setState = (state: AudioContextState) => {
    context.state = state
    for (const listener of [...listeners]) listener()
  }
  /** Move the clock on and end every source that has finished by then. */
  const advance = async (sec: number) => {
    context.currentTime += sec
    for (const source of sources) {
      if (source.done || source.startAt + source.duration > context.currentTime) continue
      source.done = true
      source.onended?.()
    }
    await pending()
  }
  return { context, setState, advance }
}

/** The game's radio. `missing` names clip files that are not there. */
function radio(present: (start: RadioStart) => void, missing: (path: string) => boolean = () => false) {
  const audio = fakeAudio()
  const voice = new RadioVoice({
    context: audio.context as unknown as AudioContext,
    destination: {} as AudioNode,
    present,
    loadClip: async path => {
      if (missing(path)) return null
      const file = readFileSync(resolve(SOUNDS, path))
      return file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength) as ArrayBuffer
    },
  })
  return { ...audio, voice }
}

/** What is left of a line once case and punctuation are gone. */
const words = (text: string) => text.replace(/[.,!?]/g, ' ').replace(/\s+/g, ' ').trim().toLowerCase()

describe('the JTAC attack calls', () => {
  it('every reachable JTAC call has clips that say its text', async () => {
    const shown: RadioStart[] = []
    const r = radio(start => shown.push(start))
    for (const { brief } of TASKS) {
      const calls = reachableCalls(brief.jtac)
      expect(calls.length).toBeGreaterThan(0)
      for (const call of calls) {
        const clips = call.clips.map(id => manifest.clips.find(c => c.id === id))
        expect(call.clips.length, call.text).toBeGreaterThan(0)
        expect(clips.map(c => c?.id ?? 'missing').join(' '), `radioManifest.json lacks a clip of "${call.text}"`).toBe(call.clips.join(' '))
        const sign = `${brief.jtac}: `
        expect(call.text.startsWith(sign), call.text).toBe(true)
        expect(words(clips.map(c => c!.phrase).join(' ')), call.text).toBe(words(call.text.slice(sign.length)))

        const before = shown.length
        const outcome = r.voice.play(call)
        for (let i = 0; i < 20 && shown.length === before; i++) await pending()
        expect(shown.slice(before), call.text).toMatchObject([{ text: call.text, audible: true }])
        await r.advance(10)
        await expect(outcome).resolves.toBe('completed')
      }
    }
  })
})
