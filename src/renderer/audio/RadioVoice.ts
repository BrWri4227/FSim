/**
 * Offline radio speech: plays committed clips listed in radioManifest.json and
 * publishes the matching comms text when the audio actually starts.
 *
 * Every producer must share one instance, so only one voice is on the air.
 * Regenerate the clips with tools/tts/generate.py.
 */
import manifest from './radioManifest.json'

export type RadioSpeaker = 'jtac' | 'wingman' | 'awacs' | 'player'
/** 'attack': what the JTAC says of an attack, short of an abort. A warning of a missile comes first. */
export type RadioPriority = 'routine' | 'attack' | 'urgent' | 'abort' | 'checkfire'

const RANKS: Record<RadioPriority, number> = { routine: 0, attack: 1, urgent: 2, abort: 3, checkfire: 4 }

/** A call cuts off, and goes ahead of, one of a lower rank only. */
export const radioRank = (priority: RadioPriority = 'routine'): number => RANKS[priority]

export type RadioOutcome =
  /** Every clip played to the end. */
  | 'completed'
  /** Cut off by a higher-ranked call. Play it again to restart it. */
  | 'interrupted'
  /** No usable audio; the text was shown once and held on screen. */
  | 'unavailable'
  /** Missed its deadline before going on the air. Never shown. */
  | 'expired'
  /** Replaced by a newer call with the same key. Never shown. */
  | 'superseded'
  /** Pushed out of a full queue. Never shown. */
  | 'dropped'
  /** Withdrawn by its AbortSignal or by dispose(). */
  | 'cancelled'

/** A request. play() takes these; radioCalls builds the combat ones. */
export interface RadioRequest {
  speaker: RadioSpeaker
  /** Exact comms line, speaker included. */
  text: string
  /** Manifest clip ids, played back to back. Empty means text only. */
  clips: readonly string[]
  priority?: RadioPriority
  /** A newer call with the same key replaces this one while it is still waiting. */
  key?: string
  /** Drop the call if it cannot start this soon. Keyed calls default to KEYED_MAX_AGE_SEC. */
  maxAgeSec?: number
  /** Withdraws the call, and stops it if it is on the air. */
  signal?: AbortSignal
  onStart?: (start: RadioStart) => void
}

export interface RadioStart {
  speaker: RadioSpeaker
  text: string
  /** False when the line is text only. */
  audible: boolean
  /** How long the call holds the channel. */
  durationSec: number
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
export const KEYED_MAX_AGE_SEC = 8
export const MAX_PENDING = 16

const CLIP_FILES = new Map(manifest.clips.map(clip => [clip.id, manifest.directory + clip.file]))

export type WingmanCall = 'Fox 2' | 'Guns' | 'Splash one' | 'Hit, ejecting!' | 'Going down!'

const WINGMAN_CLIPS: Record<WingmanCall, string> = {
  'Fox 2': 'wingman.fox2',
  'Guns': 'wingman.guns',
  'Splash one': 'wingman.splash_one',
  'Hit, ejecting!': 'wingman.hit_ejecting',
  'Going down!': 'wingman.going_down',
}

/** Digit-by-digit clips, or null for a value that cannot be read out faithfully. */
function digits(value: string): string[] | null {
  return /^\d{1,3}$/.test(value) ? [...value].map(d => `awacs.digit_${d}`) : null
}

/** The combat calls, with the comms text FlightSession shows for each. */
export const radioCalls = {
  wingman(callsign: string, call: WingmanCall): RadioRequest {
    const loss = call === 'Hit, ejecting!' || call === 'Going down!'
    return {
      speaker: 'wingman',
      text: `${callsign}: ${call}`,
      clips: [WINGMAN_CLIPS[call]],
      priority: loss ? 'urgent' : 'routine',
      // A shot call is only news while the shot is; a kill or a loss stays true.
      ...(call === 'Fox 2' || call === 'Guns' ? { maxAgeSec: KEYED_MAX_AGE_SEC } : {}),
    }
  },

  playerSplashOne(callsign: string): RadioRequest {
    return { speaker: 'player', text: `${callsign}: Splash one`, clips: ['player.splash_one'] }
  },

  awacsContact(contact: { bearingDeg: number, rangeNm: number, angelsKft: number }): RadioRequest {
    const bearing = contact.bearingDeg.toString().padStart(3, '0')
    const read = [bearing, String(contact.rangeNm), String(contact.angelsKft)].map(digits)
    const [b, r, a] = read
    return {
      speaker: 'awacs',
      text: `AWACS: Bandit, BRA ${bearing} for ${contact.rangeNm}, angels ${contact.angelsKft}`,
      // Any unreadable number makes the whole call text only.
      clips: b && r && a ? ['awacs.bandit_bra', ...b, 'awacs.for', ...r, 'awacs.angels', ...a] : [],
      priority: contact.rangeNm <= 2 ? 'urgent' : 'routine',
      key: 'awacs-contact',
    }
  },

  awacsIncomingMissile(): RadioRequest {
    return {
      speaker: 'awacs',
      text: 'AWACS: Incoming missile',
      clips: ['awacs.incoming_missile'],
      priority: 'urgent',
      // One waiting warning covers a whole salvo.
      key: 'awacs-missile',
    }
  },
}

interface Entry {
  request: RadioRequest
  /** Latest start, on the audio clock. */
  deadline: number
  resolve: (outcome: RadioOutcome) => void
}

const rankOf = (entry: Entry): number => radioRank(entry.request.priority)

interface Active {
  entry: Entry
  started: boolean
  sources: AudioBufferSourceNode[]
}

export class RadioVoice {
  /** The builders, reachable from an instance. */
  static readonly calls = radioCalls

  private idleWaiters: Array<() => void> = []
  private pending: Entry[] = []
  private active: Active | null = null
  private buffers = new Map<string, Promise<AudioBuffer | null>>()
  private disposed = false

  constructor(private readonly deps: RadioVoiceDeps) {}

  /** Queue a call. It cuts off the one on the air only if that ranks lower. */
  play(request: RadioRequest): Promise<RadioOutcome> {
    return new Promise(resolve => {
      const { signal, key } = request
      if (this.disposed || signal?.aborted) {
        resolve('cancelled')
        return
      }
      const maxAge = request.maxAgeSec ?? (key ? KEYED_MAX_AGE_SEC : Infinity)
      const entry: Entry = { request, deadline: this.deps.context.currentTime + maxAge, resolve }
      signal?.addEventListener('abort', () => this.withdraw(entry), { once: true })
      if (key) this.supersede(key)
      this.enqueue(entry)
      this.preempt(rankOf(entry))
      this.trim()
      this.pump()
    })
  }

  /** Resolves once nothing is on the air or waiting. */
  whenIdle(): Promise<void> {
    if (!this.active && this.pending.length === 0) return Promise.resolve()
    return new Promise(resolve => this.idleWaiters.push(resolve))
  }

  /** End of session: stops the current call and discards the rest. */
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
    this.settleIdle()
  }

  /** Behind the calls of its rank already waiting, ahead of every lower one. */
  private enqueue(entry: Entry): void {
    this.insertBefore(entry, p => rankOf(p) < rankOf(entry))
  }

  private insertBefore(entry: Entry, follows: (waiting: Entry) => boolean): void {
    const at = this.pending.findIndex(follows)
    this.pending.splice(at < 0 ? this.pending.length : at, 0, entry)
  }

  /** Drop older calls with this key that nobody has heard yet. */
  private supersede(key: string): void {
    const stale = this.pending.filter(p => p.request.key === key)
    this.pending = this.pending.filter(p => p.request.key !== key)
    if (this.active && !this.active.started && this.active.entry.request.key === key) {
      stale.push(this.active.entry)
      this.active = null
    }
    for (const entry of stale) entry.resolve('superseded')
  }

  /** Keep the queue bounded, losing the oldest call of the lowest rank first. */
  private trim(): void {
    while (this.pending.length > MAX_PENDING) {
      // The queue runs from the highest rank to the lowest.
      const lowest = rankOf(this.pending[this.pending.length - 1]!)
      const [lost] = this.pending.splice(this.pending.findIndex(p => rankOf(p) === lowest), 1)
      lost!.resolve('dropped')
    }
  }

  private withdraw(entry: Entry): void {
    const waiting = this.pending.indexOf(entry)
    if (waiting >= 0) {
      this.pending.splice(waiting, 1)
      entry.resolve('cancelled')
      if (!this.active) this.pump()
    } else if (this.active?.entry === entry) {
      this.silence(this.active)
      this.finish(this.active, 'cancelled')
    }
  }

  private settleIdle(): void {
    for (const resolve of this.idleWaiters.splice(0)) resolve()
  }

  /** Make way for a call of `rank`. Calls of one rank never cut each other off. */
  private preempt(rank: number): void {
    const active = this.active
    if (!active || rank <= rankOf(active.entry)) return
    this.active = null
    if (active.started) {
      this.silence(active)
      active.entry.resolve('interrupted')
      return
    }
    // Still loading, so nothing was heard or shown: it goes back to the head of its rank.
    this.insertBefore(active.entry, p => rankOf(p) <= rankOf(active.entry))
  }

  private pump(): void {
    if (this.active || this.disposed) return
    let entry = this.pending.shift()
    while (entry && entry.deadline <= this.deps.context.currentTime) {
      entry.resolve('expired')
      entry = this.pending.shift()
    }
    if (!entry) {
      this.settleIdle()
      return
    }
    const active: Active = { entry, started: false, sources: [] }
    this.active = active
    void this.run(active)
  }

  private async run(active: Active): Promise<void> {
    const buffers = await this.loadAll(active.entry.request.clips)
    if (this.active !== active) return
    await this.whenRunning()
    if (this.active !== active) return
    if (active.entry.deadline <= this.deps.context.currentTime) {
      this.finish(active, 'expired')
      return
    }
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
    const start: RadioStart = { speaker, text, audible, durationSec: at - context.currentTime }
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
      .then(bytes => {
        if (bytes) return this.deps.context.decodeAudioData(bytes)
        console.warn('[Radio] Clip missing', path)
        return null
      })
      .catch((err: unknown) => {
        console.warn('[Radio] Clip failed to load', path, err)
        return null
      })
      .then(buffer => {
        // Failures are not cached, so a later call tries again.
        if (!buffer) this.buffers.delete(id)
        return buffer
      })
    this.buffers.set(id, loading)
    return loading
  }
}
