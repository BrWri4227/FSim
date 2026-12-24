/**
 * The game's radio on a Web Audio stand-in the test drives: the committed clips,
 * each duration taken from its real WAV header.
 */
import { readFileSync } from 'fs'
import { resolve } from 'path'
import { RadioVoice, type RadioStart } from '../renderer/audio/RadioVoice'

const SOUNDS = resolve(__dirname, '../renderer/public/sounds')

/** Lets the radio's loads and promise chains run. */
export const pending = () => new Promise<void>(done => setImmediate(done))

/** Web Audio with a clock the test drives. */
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

/** `missing` names clip files that are not there; `gate` holds a file's load until it resolves. */
export function bundledRadio(
  present: (start: RadioStart) => void,
  { missing = () => false, gate = async () => {} }: {
    missing?: (path: string) => boolean
    gate?: (path: string) => Promise<void>
  } = {},
) {
  const audio = fakeAudio()
  const voice = new RadioVoice({
    context: audio.context as unknown as AudioContext,
    destination: {} as AudioNode,
    present,
    loadClip: async path => {
      await gate(path)
      if (missing(path)) return null
      const file = readFileSync(resolve(SOUNDS, path))
      return file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength) as ArrayBuffer
    },
  })
  return { ...audio, voice }
}
