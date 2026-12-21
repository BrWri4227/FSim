import { readFileSync } from 'fs'
import { resolve } from 'path'
import { describe, expect, it, vi } from 'vitest'
import { RadioVoice, TEXT_HOLD_SEC, type RadioStart } from './RadioVoice'

const SOUNDS = resolve(__dirname, '../public/sounds')

/** Web Audio with a clock the test drives. */
class FakeContext {
  currentTime = 0
  sampleRate = 24000
  state: AudioContextState = 'running'
  sources: FakeSource[] = []
  private listeners = new Set<() => void>()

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

  addEventListener(_type: string, listener: () => void) { this.listeners.add(listener) }
  removeEventListener(_type: string, listener: () => void) { this.listeners.delete(listener) }

  setState(state: AudioContextState) {
    this.state = state
    for (const listener of [...this.listeners]) listener()
  }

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

function setup(loadClip: (path: string) => Promise<ArrayBuffer | null> = readClip) {
  const context = new FakeContext()
  const shown: RadioStart[] = []
  const paths: string[] = []
  const radio = new RadioVoice({
    context: context as unknown as AudioContext,
    destination: {} as AudioNode,
    present: start => shown.push(start),
    loadClip: path => {
      paths.push(path)
      return loadClip(path)
    },
  })
  return { context, radio, shown, paths }
}

/** Let pending loads and promise chains run. */
const settle = () => new Promise<void>(done => setTimeout(done, 0))

const splash = { speaker: 'player', text: 'Viper: Splash one', clips: ['player.splash_one'] } as const

describe('RadioVoice playback', () => {
  it('plays the committed clip and shows its text at onset, then completes', async () => {
    const { context, radio, shown, paths } = setup()
    const onStart = vi.fn()
    const outcome = radio.play({ ...splash, onStart })
    expect(shown).toEqual([])
    await settle()

    expect(paths).toEqual(['radio/player.splash_one.wav'])
    expect(context.playing()).toHaveLength(1)
    expect(context.playing()[0]!.buffer!.duration).toBeGreaterThan(0.3)
    const start = { speaker: 'player', text: 'Viper: Splash one', audible: true }
    expect(shown).toEqual([start])
    expect(onStart).toHaveBeenCalledWith(start)

    context.advance(5)
    await expect(outcome).resolves.toBe('completed')
  })

  it('lets an urgent call cut off a routine one', async () => {
    const { context, radio, shown } = setup()
    const routine = radio.play(splash)
    await settle()
    const first = context.playing()[0]!
    const urgent = radio.play({ speaker: 'awacs', text: 'AWACS: warning', clips: [], priority: 'urgent' })
    await settle()

    await expect(routine).resolves.toBe('interrupted')
    expect(first.stopped).toBe(true)
    expect(shown.map(s => s.text)).toEqual(['Viper: Splash one', 'AWACS: warning'])
    context.advance(TEXT_HOLD_SEC)
    await expect(urgent).resolves.toBe('unavailable')
  })

  it.each([
    ['unknown id', ['no.such.clip'], readClip],
    ['missing file', ['player.splash_one'], async () => null],
    ['undecodable file', ['player.splash_one'], async () => new ArrayBuffer(8)],
    ['failed read', ['player.splash_one'], async () => { throw new Error('denied') }],
  ])('shows the text once and moves on for an %s', async (_name, clips, load) => {
    const { context, radio, shown } = setup(load)
    const lost = radio.play({ speaker: 'player', text: 'Viper: Splash one', clips })
    const next = radio.play({ speaker: 'jtac', text: 'next', clips: [] })
    await settle()
    expect(shown).toEqual([{ speaker: 'player', text: 'Viper: Splash one', audible: false }])

    context.advance(TEXT_HOLD_SEC)
    await expect(lost).resolves.toBe('unavailable')
    await settle()
    expect(shown.map(s => s.text)).toEqual(['Viper: Splash one', 'next'])
    context.advance(TEXT_HOLD_SEC)
    await expect(next).resolves.toBe('unavailable')
  })

  it('cancels the playing and waiting calls on dispose', async () => {
    const { context, radio } = setup()
    const playing = radio.play(splash)
    const waiting = radio.play(splash)
    await settle()
    radio.dispose()

    await expect(playing).resolves.toBe('cancelled')
    await expect(waiting).resolves.toBe('cancelled')
    await expect(radio.play(splash)).resolves.toBe('cancelled')
    expect(context.playing()).toEqual([])
  })

  it('waits for a paused game to resume before putting a call on the air', async () => {
    const { context, radio, shown } = setup()
    context.setState('suspended')
    void radio.play(splash)
    await settle()
    expect(shown).toEqual([])

    context.setState('running')
    await settle()
    expect(shown).toHaveLength(1)
  })
})
