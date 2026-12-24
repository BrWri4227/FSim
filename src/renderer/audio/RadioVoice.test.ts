import { readFileSync } from 'fs'
import { resolve } from 'path'
import { describe, expect, it, vi } from 'vitest'
import {
  KEYED_MAX_AGE_SEC, MAX_PENDING, RadioVoice, TEXT_HOLD_SEC, radioCalls, radioRank,
  type RadioPriority, type RadioStart, type WingmanCall,
} from './RadioVoice'
import manifest from './radioManifest.json'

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
    const start = { speaker: 'player', text: 'Viper: Splash one', audible: true, durationSec: expect.closeTo(0.732, 2) }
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
    expect(shown).toEqual([{ speaker: 'player', text: 'Viper: Splash one', audible: false, durationSec: TEXT_HOLD_SEC }])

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

const text = (line: string) => ({ speaker: 'wingman' as const, text: line, clips: [] })

/** Run text-only calls to the end, one hold at a time. */
async function drain(context: FakeContext, calls: number) {
  for (let i = 0; i < calls; i++) {
    await settle()
    context.advance(TEXT_HOLD_SEC)
  }
  await settle()
}

describe('RadioVoice queue', () => {
  it('plays routine calls one at a time in order', async () => {
    const { context, radio, shown } = setup()
    for (const line of ['one', 'two', 'three']) void radio.play(text(line))
    await settle()
    expect(shown.map(s => s.text)).toEqual(['one'])
    expect(context.playing()).toHaveLength(1)
    await drain(context, 3)
    expect(shown.map(s => s.text)).toEqual(['one', 'two', 'three'])
  })

  it('puts urgent calls ahead of waiting ones without cutting off another urgent', async () => {
    const { context, radio, shown } = setup()
    const first = radio.play({ ...text('urgent 1'), priority: 'urgent' })
    void radio.play(text('routine'))
    await settle()
    void radio.play({ ...text('urgent 2'), priority: 'urgent' })
    await drain(context, 3)
    await expect(first).resolves.toBe('unavailable')
    expect(shown.map(s => s.text)).toEqual(['urgent 1', 'urgent 2', 'routine'])
  })

  it('requeues a routine call that an urgent one beat to the air', async () => {
    const { context, radio, shown } = setup()
    const routine = radio.play(splash)
    void radio.play({ ...text('urgent'), priority: 'urgent' })
    await settle()
    expect(shown.map(s => s.text)).toEqual(['urgent'])
    context.advance(TEXT_HOLD_SEC)
    await settle()
    expect(shown.map(s => s.text)).toEqual(['urgent', 'Viper: Splash one'])
    context.advance(2)
    await expect(routine).resolves.toBe('completed')
  })

  it('replaces a waiting call that has the same key', async () => {
    const { context, radio, shown } = setup()
    void radio.play(text('on air'))
    const old = radio.play({ ...text('old picture'), key: 'picture' })
    void radio.play({ ...text('new picture'), key: 'picture' })
    await expect(old).resolves.toBe('superseded')
    await drain(context, 2)
    expect(shown.map(s => s.text)).toEqual(['on air', 'new picture'])
  })

  it('replaces a call with the same key that is still loading', async () => {
    const { radio, shown } = setup()
    const old = radio.play({ ...splash, key: 'k' })
    void radio.play({ ...splash, text: 'newer', key: 'k' })
    await expect(old).resolves.toBe('superseded')
    await settle()
    expect(shown.map(s => s.text)).toEqual(['newer'])
  })

  it('drops keyed and deadlined calls that waited too long, without showing them', async () => {
    const { context, radio, shown } = setup()
    void radio.play({ ...splash, text: 'on air' })
    const keyed = radio.play({ ...text('stale picture'), key: 'picture' })
    const short = radio.play({ ...text('stale warning'), maxAgeSec: 1 })
    void radio.play(text('still good'))
    await settle()
    context.advance(KEYED_MAX_AGE_SEC)
    await expect(keyed).resolves.toBe('expired')
    await expect(short).resolves.toBe('expired')
    await settle()
    expect(shown.map(s => s.text)).toEqual(['on air', 'still good'])
  })

  it('expires a call whose deadline passes while its clip loads', async () => {
    let release = () => {}
    const gate = new Promise<void>(done => { release = done })
    const { context, radio, shown } = setup(async path => { await gate; return readClip(path) })
    const late = radio.play({ ...splash, maxAgeSec: 1 })
    context.advance(2)
    release()
    await expect(late).resolves.toBe('expired')
    expect(shown).toEqual([])
  })

  it('bounds the queue by losing the oldest routine call', async () => {
    const { radio } = setup()
    void radio.play(text('on air'))
    const urgent = radio.play({ ...text('urgent'), priority: 'urgent' })
    const oldest = radio.play(text('oldest'))
    for (let i = 1; i < MAX_PENDING - 1; i++) void radio.play(text(`routine ${i}`))
    const settled = vi.fn()
    void urgent.then(settled)
    void oldest.then(settled)
    await settle()
    expect(settled).not.toHaveBeenCalled()

    void radio.play(text('one too many'))
    void radio.play(text('two too many'))
    await expect(oldest).resolves.toBe('dropped')
    expect(settled).toHaveBeenCalledTimes(1)
  })

  it('withdraws waiting and playing calls through their signal', async () => {
    const { context, radio, shown } = setup()
    const onAir = new AbortController()
    const queued = new AbortController()
    const playing = radio.play({ ...splash, signal: onAir.signal })
    const waiting = radio.play({ ...text('withdrawn'), signal: queued.signal })
    void radio.play(text('next'))
    await settle()

    queued.abort()
    await expect(waiting).resolves.toBe('cancelled')
    onAir.abort()
    await expect(playing).resolves.toBe('cancelled')
    expect(context.sources[0]!.stopped).toBe(true)
    await settle()
    expect(shown.map(s => s.text)).toEqual(['Viper: Splash one', 'next'])
    await expect(radio.play({ ...splash, signal: onAir.signal })).resolves.toBe('cancelled')
  })

  it('reports idle only once an interrupting call has finished, so a line can restart', async () => {
    const { context, radio, shown } = setup()
    const line = radio.play(splash)
    await settle()
    void radio.play({ ...text('urgent'), priority: 'urgent' })
    await expect(line).resolves.toBe('interrupted')
    const idle = vi.fn()
    void radio.whenIdle().then(idle)
    await settle()
    expect(idle).not.toHaveBeenCalled()

    context.advance(TEXT_HOLD_SEC)
    await settle()
    expect(idle).toHaveBeenCalled()
    void radio.play(splash)
    await settle()
    expect(shown.map(s => s.text)).toEqual(['Viper: Splash one', 'urgent', 'Viper: Splash one'])
  })

  it('releases idle waiters when the session is disposed', async () => {
    const { radio } = setup()
    await radio.whenIdle()
    void radio.play(splash)
    const idle = radio.whenIdle()
    radio.dispose()
    await expect(idle).resolves.toBeUndefined()
  })

  it('keeps playing after a text callback throws', async () => {
    const { context, radio, shown } = setup()
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    void radio.play({ ...text('one'), onStart: () => { throw new Error('boom') } })
    void radio.play(text('two'))
    await drain(context, 2)
    expect(shown.map(s => s.text)).toEqual(['one', 'two'])
    warn.mockRestore()
  })
})

describe('RadioVoice ranks', () => {
  const ranked = (priority: RadioPriority, line: string = priority) => ({ ...text(line), priority })
  const PRIORITIES: RadioPriority[] = ['routine', 'attack', 'urgent', 'abort', 'checkfire']

  it('ranks check-fire over abort over urgent over an attack call over routine', async () => {
    expect(PRIORITIES.map(p => radioRank(p))).toEqual([0, 1, 2, 3, 4])
    expect(radioRank()).toBe(0)

    // Behind a blocker nothing can cut off, submitted lowest rank first.
    const { context, radio, shown } = setup()
    void radio.play(ranked('checkfire', 'blocker'))
    await settle()
    for (const priority of PRIORITIES) void radio.play(ranked(priority))
    await drain(context, 6)

    expect(shown.map(s => s.text)).toEqual(['blocker', 'checkfire', 'abort', 'urgent', 'attack', 'routine'])
  })

  it.each(PRIORITIES.slice(1).map((priority, i) => [priority, PRIORITIES[i]!]))(
    'lets a %s call cut off the %s one on the air', async (higher, lower) => {
      const { radio, shown } = setup()
      const first = radio.play(ranked(lower))
      await settle()
      void radio.play(ranked(higher))
      await settle()

      await expect(first).resolves.toBe('interrupted')
      expect(shown.map(s => s.text)).toEqual([lower, higher])
    })

  it('never cuts off a call of the same rank', async () => {
    for (const priority of PRIORITIES) {
      const { context, radio, shown } = setup()
      const first = radio.play(ranked(priority, 'first'))
      await settle()
      void radio.play(ranked(priority, 'second'))
      await settle()
      expect([priority, shown.map(s => s.text)]).toEqual([priority, ['first']])
      await drain(context, 2)
      await expect(first).resolves.toBe('unavailable')
      expect([priority, shown.map(s => s.text)]).toEqual([priority, ['first', 'second']])
    }
  })

  it('a loading call that is overtaken keeps its place in its rank', async () => {
    let release = () => {}
    const gate = new Promise<void>(done => { release = done })
    const { context, radio, shown } = setup(async path => { await gate; return readClip(path) })
    const first = radio.play({ ...splash, text: 'first', priority: 'urgent' })
    void radio.play(ranked('urgent', 'second'))
    void radio.play(ranked('checkfire'))
    await settle()
    expect(shown.map(s => s.text)).toEqual(['checkfire'])

    release()
    await drain(context, 3)

    await expect(first).resolves.toBe('completed')
    expect(shown.map(s => s.text)).toEqual(['checkfire', 'first', 'second'])
  })

  it('an overtaken loading call keeps its deadline and resolves once', async () => {
    let release = () => {}
    const gate = new Promise<void>(done => { release = done })
    const { context, radio, shown } = setup(async path => { await gate; return readClip(path) })
    const settled = vi.fn()
    void radio.play({ ...splash, priority: 'urgent', maxAgeSec: 5 }).then(settled)
    void radio.play(ranked('checkfire'))
    await settle()
    context.advance(2)
    release()
    await settle()
    context.advance(TEXT_HOLD_SEC)
    await settle()
    context.advance(2)
    await settle()

    expect(settled.mock.calls).toEqual([['expired']])
    expect(shown.map(s => s.text)).toEqual(['checkfire'])
  })

  it('loses the oldest call of the lowest rank from a full queue', async () => {
    const { radio } = setup()
    void radio.play(ranked('checkfire', 'on air'))
    const outcomes: Record<string, string> = {}
    const add = (priority: RadioPriority, line: string) =>
      void radio.play(ranked(priority, line)).then(outcome => { outcomes[line] = outcome })
    add('abort', 'abort')
    add('urgent', 'old urgent')
    for (let i = 2; i < MAX_PENDING; i++) add('urgent', `urgent ${i}`)
    add('abort', 'one too many')
    await settle()

    expect(outcomes).toEqual({ 'old urgent': 'dropped' })
  })
})

describe('radio call catalog', () => {
  const known = new Set(manifest.clips.map(c => c.id))
  const wingman: WingmanCall[] = ['Fox 2', 'Guns', 'Splash one', 'Hit, ejecting!', 'Going down!']
  const calls = [
    ...wingman.map(call => radioCalls.wingman('Two', call)),
    radioCalls.playerSplashOne('You'),
    radioCalls.awacsIncomingMissile(),
    radioCalls.awacsContact({ bearingDeg: 123, rangeNm: 45, angelsKft: 67 }),
    radioCalls.awacsContact({ bearingDeg: 89, rangeNm: 10, angelsKft: 0 }),
  ]

  it('names only clips in the manifest, in the speaker\'s own voice', () => {
    for (const call of calls) {
      expect(call.clips.length).toBeGreaterThan(0)
      for (const id of call.clips) {
        expect(known).toContain(id)
        expect(id.startsWith(`${call.speaker}.`)).toBe(true)
      }
    }
  })

  it('has a unique id, one voice per speaker and distinct JTAC, wingman and AWACS voices', () => {
    expect(known.size).toBe(manifest.clips.length)
    const voices = new Map<string, Set<string>>()
    for (const c of manifest.clips) voices.set(c.speaker, (voices.get(c.speaker) ?? new Set()).add(c.voice))
    expect([...voices.values()].map(v => v.size)).toEqual([1, 1, 1, 1])
    expect(new Set(['jtac', 'wingman', 'awacs'].map(s => [...voices.get(s)!][0])).size).toBe(3)
  })

  it('reads an AWACS contact out digit by digit and matches the comms text', () => {
    const call = radioCalls.awacsContact({ bearingDeg: 95, rangeNm: 12, angelsKft: 5 })
    expect(call.text).toBe('AWACS: Bandit, BRA 095 for 12, angels 5')
    expect(call.clips.map(id => manifest.clips.find(c => c.id === id)!.phrase))
      .toEqual(['Bandit, BRA', '0', '9', '5', 'for', '1', '2', 'angels', '5'])
    expect(call.priority).toBe('routine')
    expect(radioCalls.awacsContact({ bearingDeg: 95, rangeNm: 2, angelsKft: 5 }).priority).toBe('urgent')
  })

  it('tells the listener how long a multi-clip call lasts', async () => {
    const { radio, shown } = setup()
    const call = radioCalls.awacsContact({ bearingDeg: 95, rangeNm: 12, angelsKft: 25 })
    void radio.play(call)
    await settle()
    const spoken = call.clips.reduce((sum, id) => sum + manifest.clips.find(c => c.id === id)!.durationSec, 0)
    expect(spoken).toBeGreaterThan(TEXT_HOLD_SEC)
    expect(shown[0]!.durationSec).toBeCloseTo(spoken, 1)
  })

  it('drops shot calls that waited too long but keeps kills', async () => {
    const { context, radio, shown } = setup()
    void radio.play(text('on air'))
    const guns = radio.play(radioCalls.wingman('Two', 'Guns'))
    const fox = radio.play(radioCalls.wingman('Two', 'Fox 2'))
    void radio.play(radioCalls.wingman('Two', 'Splash one'))
    await settle()
    context.advance(KEYED_MAX_AGE_SEC)
    await expect(guns).resolves.toBe('expired')
    await expect(fox).resolves.toBe('expired')
    await settle()
    expect(shown.map(s => s.text)).toEqual(['on air', 'Two: Splash one'])
  })

  it('warns of a salvo without queueing one call per missile', async () => {
    const { context, radio, shown } = setup()
    void radio.play(radioCalls.awacsIncomingMissile())
    await settle()
    for (let i = 0; i < 4; i++) void radio.play(radioCalls.awacsIncomingMissile())
    for (let i = 0; i < 5; i++) { context.advance(2); await settle() }
    expect(shown).toHaveLength(2)
  })

  it.each([
    { bearingDeg: 90, rangeNm: 1000, angelsKft: 5 },
    { bearingDeg: 90, rangeNm: 12, angelsKft: -1 },
    { bearingDeg: 90, rangeNm: 12.5, angelsKft: 5 },
    { bearingDeg: NaN, rangeNm: 12, angelsKft: 5 },
  ])('falls back to the full text for %o', contact => {
    const call = radioCalls.awacsContact(contact)
    expect(call.clips).toEqual([])
    expect(call.text).toContain(`for ${contact.rangeNm}, angels ${contact.angelsKft}`)
  })

  it('decodes every clip in the manifest', async () => {
    for (const clip of manifest.clips) {
      const bytes = await readClip(manifest.directory + clip.file)
      const buffer = await new FakeContext().decodeAudioData(bytes!)
      expect(buffer.duration, clip.id).toBeCloseTo(clip.durationSec, 2)
    }
  })
})
