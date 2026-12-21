/**
 * Offline radio speech: plays committed clips listed in radioManifest.json and
 * publishes the matching comms text when the audio actually starts.
 *
 * Every producer must share one instance, so only one voice is on the air.
 * Regenerate the clips with tools/tts/generate.py.
 */
import manifest from './radioManifest.json'

export type RadioSpeaker = 'jtac' | 'wingman' | 'awacs' | 'player'
export type RadioPriority = 'routine' | 'urgent'

export type RadioOutcome =
  /** Every clip played to the end. */
  | 'completed'
  /** Cut off by an urgent call. Play it again to restart it. */
  | 'interrupted'
  /** No usable audio; the text was shown once and held on screen. */
  | 'unavailable'
  /** Withdrawn by dispose(). */
  | 'cancelled'

export interface RadioRequest {
  speaker: RadioSpeaker
  /** Exact comms line, speaker included. */
  text: string
  /** Manifest clip ids, played back to back. Empty means text only. */
  clips: readonly string[]
  priority?: RadioPriority
  onStart?: (start: RadioStart) => void
}

export interface RadioStart {
  speaker: RadioSpeaker
  text: string
  /** False when the line is text only. */
  audible: boolean
}

export interface RadioVoiceDeps {
  context: AudioContext
  destination: AudioNode
  /** Show the comms line. Called once per call, as it goes on the air. */
  present: (start: RadioStart) => void
  /** Bytes of a file under the game's sounds directory, or null if absent. */
  loadClip: (path: string) => Promise<ArrayBuffer | null>
}

/** How long a text-only call holds the channel so it can be read. */
export const TEXT_HOLD_SEC = 3

const CLIP_FILES = new Map(manifest.clips.map(clip => [clip.id, manifest.directory + clip.file]))

interface Entry {
  request: RadioRequest
  resolve: (outcome: RadioOutcome) => void
}

interface Active {
  entry: Entry
  started: boolean
  sources: AudioBufferSourceNode[]
}

export class RadioVoice {
  private pending: Entry[] = []
  private active: Active | null = null
  private buffers = new Map<string, Promise<AudioBuffer | null>>()
  private disposed = false

  constructor(private readonly deps: RadioVoiceDeps) {}

  /** Queue a call. An urgent call cuts off a routine one that is playing. */
  play(request: RadioRequest): Promise<RadioOutcome> {
    return new Promise(resolve => {
      if (this.disposed) {
        resolve('cancelled')
        return
      }
      const entry: Entry = { request, resolve }
      if (request.priority !== 'urgent') {
        this.pending.push(entry)
      } else {
        const firstRoutine = this.pending.findIndex(p => p.request.priority !== 'urgent')
        this.pending.splice(firstRoutine < 0 ? this.pending.length : firstRoutine, 0, entry)
        this.preempt()
      }
      this.pump()
    })
  }

  dispose(): void {
    this.disposed = true
    const waiting = this.pending
    this.pending = []
    const active = this.active
    this.active = null
    if (active) {
      this.silence(active)
      active.entry.resolve('cancelled')
    }
    for (const entry of waiting) entry.resolve('cancelled')
  }

  /** Make way for an urgent call. Urgent calls never cut each other off. */
  private preempt(): void {
    const active = this.active
    if (!active || active.entry.request.priority === 'urgent') return
    this.active = null
    if (active.started) {
      this.silence(active)
      active.entry.resolve('interrupted')
      return
    }
    // Still loading, so nothing was heard or shown: it waits its turn instead.
    const firstRoutine = this.pending.findIndex(p => p.request.priority !== 'urgent')
    this.pending.splice(firstRoutine < 0 ? this.pending.length : firstRoutine, 0, active.entry)
  }

  private pump(): void {
    if (this.active || this.disposed) return
    const entry = this.pending.shift()
    if (!entry) return
    const active: Active = { entry, started: false, sources: [] }
    this.active = active
    void this.run(active)
  }

  private async run(active: Active): Promise<void> {
    const buffers = await this.loadAll(active.entry.request.clips)
    if (this.active !== active) return
    await this.whenRunning()
    if (this.active !== active) return
    try {
      this.start(active, buffers)
    } catch (err) {
      console.warn('[Radio] Playback failed', err)
      this.finish(active, 'unavailable')
    }
  }

  private start(active: Active, buffers: AudioBuffer[] | null): void {
    const { context, destination } = this.deps
    const audible = buffers !== null
    // A silent buffer times the text hold on the audio clock, so pause holds it too.
    const play = buffers ?? [context.createBuffer(1, Math.ceil(TEXT_HOLD_SEC * context.sampleRate), context.sampleRate)]
    let at = context.currentTime
    for (const buffer of play) {
      const source = context.createBufferSource()
      source.buffer = buffer
      source.connect(destination)
      source.start(at)
      at += buffer.duration
      active.sources.push(source)
    }
    active.sources[active.sources.length - 1]!.onended = () => {
      this.finish(active, audible ? 'completed' : 'unavailable')
    }
    active.started = true
    const { speaker, text, onStart } = active.entry.request
    const start: RadioStart = { speaker, text, audible }
    // A broken listener must not wedge the channel.
    for (const listener of [this.deps.present, onStart]) {
      try {
        listener?.(start)
      } catch (err) {
        console.warn('[Radio] Text callback failed', err)
      }
    }
  }

  private finish(active: Active, outcome: RadioOutcome): void {
    if (this.active !== active) return
    this.active = null
    active.entry.resolve(outcome)
    this.pump()
  }

  private silence(active: Active): void {
    for (const source of active.sources) {
      source.onended = null
      try { source.stop() } catch { /* already stopped */ }
      source.disconnect()
    }
  }

  /** Pausing the game suspends the context; hold the call until it resumes. */
  private whenRunning(): Promise<void> {
    const { context } = this.deps
    if (context.state !== 'suspended') return Promise.resolve()
    return new Promise(resolve => {
      const check = () => {
        if (context.state === 'suspended') return
        context.removeEventListener('statechange', check)
        resolve()
      }
      context.addEventListener('statechange', check)
    })
  }

  /** All buffers in order, or null if the call has to be text only. */
  private async loadAll(ids: readonly string[]): Promise<AudioBuffer[] | null> {
    if (ids.length === 0) return null
    const buffers = await Promise.all(ids.map(id => this.load(id)))
    return buffers.every((b): b is AudioBuffer => b !== null) ? buffers : null
  }

  private load(id: string): Promise<AudioBuffer | null> {
    const cached = this.buffers.get(id)
    if (cached) return cached
    // Only paths the manifest names are ever requested.
    const path = CLIP_FILES.get(id)
    if (!path) return Promise.resolve(null)
    const loading = this.deps.loadClip(path)
      .then(bytes => (bytes ? this.deps.context.decodeAudioData(bytes) : null))
      .catch(() => null)
      .then(buffer => {
        // Failures are not cached, so a later call tries again.
        if (!buffer) this.buffers.delete(id)
        return buffer
      })
    this.buffers.set(id, loading)
    return loading
  }
}
