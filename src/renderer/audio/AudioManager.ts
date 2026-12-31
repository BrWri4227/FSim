import type { DeckEvent } from '../physics/CarrierOps'
import { preferences } from '../input/PilotPreferences'
import type { ControlInputs } from '../types/aircraft'
import { getMissileSpec } from '../data/weapons/catalog'
import { AircraftAudio } from './AircraftAudio'
import { impactSoundParams, type ImpactFamily, type ImpactSurfaceKind } from './ImpactSound'
import { RENDERED_GAP_SEC, renderSonicBoom, sonicBoomParams } from './SonicBoom'
import { positiveGLimit } from '../systems/OverGModel'
import { RadioVoice, type RadioStart } from './RadioVoice'

export type AudioEvent =
  | 'RADAR_SEARCH'
  | 'RADAR_TRACK'
  | 'RADAR_LOCK'
  | 'MISSILE_INCOMING'
  | 'IR_ACQUIRE'
  | 'IR_LOCK'
  | 'MISSILE_LAUNCH_IR'
  | 'MISSILE_LAUNCH_ARH'
  | 'PITBULL'
  | 'SHOOT'
  | 'LOCK_ACQUIRED'
  /** Weapon release refused: no lock or no seeker target. */
  | 'LAUNCH_REFUSED'
  | 'GUN_FIRE_20MM'
  | 'GUN_FIRE_30MM'
  | 'PULL_UP'
  | 'PULL_UP_URGENT'
  | 'ENGINE_FLAMEOUT'
  /** We took a hit. */
  | 'HIT'
  /** We landed a hit on someone else — the counterpart to HIT. */
  /** We destroyed something. */
  | 'KILL_CONFIRMED'
  | 'EXPLOSION'

// ─────────────────────────────────────────────────────────────────────────────
// Sound file map
//
// Drop WAV or MP3 files into public/sounds/ (or the path you pass to loadSounds).
// Files that exist replace the synthesized equivalent; missing files fall back
// automatically to the Web-Audio synthesis paths.
//
// Recommended filenames (stereo or mono, any sample rate — the browser resamples):
//
//   engine_idle.wav        — jet engine at idle thrust
//   engine_mil.wav         — military (dry) power
//   engine_flameout.wav    — engine wind-down / compressor stall
//   gun_20mm.wav           — M61A1 burst (looped)
//   gun_30mm.wav           — GSh-30-1 burst (looped)
//   ir_growl_cold.wav      — AIM-9 / R-73 seeker acquiring (looped)
//   ir_growl_hot.wav       — AIM-9 / R-73 seeker locked   (looped)
//   rwr_search.wav         — single RWR search ping
//   rwr_track.wav          — RWR track ping (faster than search)
//   rwr_lock.wav           — RWR continuous lock tone (looped)
//   missile_launch.wav     — missile motor ignition
//   pitbull.wav            — "pitbull" callout
//   shoot.wav              — "shoot" callout
//   pull_up.wav            — GPWS "pull up" voice
//   pull_up_urgent.wav     — GPWS "pull up pull up" voice
// ─────────────────────────────────────────────────────────────────────────────

const SOUND_FILES: Record<string, string> = {
  engine_idle:       'engine_idle.wav',
  engine_ab:         'engine_ab.wav',
  engine_whine:      'engine_whine.wav',
  engine_flameout:   'engine_flameout.wav',
  engine_fire_left:  'engine_fire_left.wav',
  engine_fire_right: 'engine_fire_right.wav',
  gun_20mm:          'gun_20mm.wav',
  gun_30mm:          'gun_30mm.wav',
  gun_20mm_tail:     'gun_20mm_tail.wav',
  gun_30mm_tail:     'gun_30mm_tail.wav',
  gun_gau8:          'gun_gau8.wav',
  gun_gau8_tail:     'gun_gau8_tail.wav',
  ir_growl_cold:     'ir_growl_cold.wav',
  ir_growl_hot:      'ir_growl_hot.wav',
  chaff:             'chaff.wav',
  flare:             'flare.wav',
  bingo_fuel:        'bingo_fuel.wav',
  fuel_low:          'fuel_low.wav',
  flight_controls:   'flight_controls.wav',
  altitude:          'altitude.wav',
  roll_left:         'roll_left.wav',
  roll_right:        'roll_right.wav',
  rwr_search:        'rwr_search.wav',
  rwr_track:         'rwr_track.wav',
  rwr_lock:          'rwr_lock.wav',
  rwr_launch:        'rwr_launch.wav',
  missile_launch:    'missile_launch.wav',
  pitbull:           'pitbull.wav',
  shoot:             'shoot.wav',
  pull_up:           'pull_up.wav',
  pull_up_urgent:    'pull_up_urgent.wav',
  hit:               'hit.wav',
  explosion:         'explosion.wav',
  explosion_far:     'explosion_far.wav',
}

const OPTIONAL_SOUND_FILES = new Set([
  'pitbull', 'shoot', 'hit', 'explosion', 'explosion_far', 'engine_whine',
  'gun_20mm_tail', 'gun_30mm_tail', 'gun_gau8_tail',
])

type GunSound = '20mm' | '30mm' | 'gau8'
const GUN_GAIN: Record<GunSound, number> = { '20mm': 0.32, '30mm': 0.5, gau8: 0.9 }
/** Rounds per second in each loop; a round starts on every multiple of this. */
const GUN_RATE_HZ: Record<GunSound, number> = { '20mm': 100, '30mm': 30, gau8: 65 }
/** The Vulcan's barrels run up to speed; the GSh-30-1 has one and fires at once. */
const VULCAN_SPIN_UP_SEC = 0.09
const VULCAN_SPIN_START_RATE = 0.87
// gun_gau8.wav contains the recorded onset before its sustained loop.
const GAU8_LOOP_START_SEC = 30_768 / 44_100

const BINGO_FUEL_FRACTION = 0.20
const LOW_FUEL_FRACTION = 0.10
const CALLOUT_COOLDOWN_SEC = 10
/**
 * A countermeasure release more than this long after the previous one of the
 * same type starts a new burst and gets a callout. Longer than the slowest
 * program interval (P3 flares, 0.6 s) so a held key or running program is one
 * callout.
 */
const CM_CALLOUT_BURST_GAP_MS = 1000
/** Stops "Shoot" repeating while the launch solution flickers at an envelope edge. */
const SHOOT_COOLDOWN_MS = 4000
/** A furball of simultaneous detonations otherwise stacks into clipping mush. */
const MAX_EXPLOSION_VOICES = 6
/** Cannon strikes are small and many: their own, larger voice budget. */
const MAX_CANNON_IMPACT_VOICES = 10
/** GAU-8 strikes run together into a hammering; this many are heard a second at most. */
const HEAVY_CANNON_MIN_INTERVAL_MS = 55
/** A burst passing the canopy is a run of cracks, not one per round. */
const NEAR_MISS_ROUND_MIN_INTERVAL_MS = 45

export interface OneShotOptions {
  gain?: number
  /** playbackRate: pitch + speed. */
  rate?: number
  /** Stereo pan, -1 left … +1 right. */
  pan?: number
  /** Start this many seconds from now. */
  delaySec?: number
  /** Low-pass corner (Hz) — distance dulls a sound's top end. */
  lowpassHz?: number
}

export class AudioManager {
  private ctx: AudioContext

  // ── Sound buffer cache ──────────────────────────────────────────────────
  private buffers = new Map<string, AudioBuffer>()
  private soundsBasePath = 'sounds/'
  private soundsLoadFinished = false

  // ── Own-ship engine, afterburner, airflow ───────────────────────────────
  private inside = true
  private aircraftAudio: AircraftAudio
  private explosionVoices = 0
  private cannonImpactVoices = 0
  private lastNearMissRoundMs = 0
  /** The boom, synthesised the first time one is heard. */
  private sonicBoom: AudioBuffer | null = null
  private lastHeavyCannonMs = -Infinity
  private launchPanSide = 1
  private prevEngineFailed = false
  private bingoFuelCalled = false
  private fuelLowCalled = false
  private engineFireCalled = false
  /** Per engine on a twin: fire already called [left, right]. */
  private readonly engineSideFireCalled = [false, false]
  /** Engines already called out as failed. */
  private prevEnginesOut = 0
  /** Lost parts already called out. */
  private readonly partsCalled = { wingLeft: false, wingRight: false, tail: false }
  private lastFlightControlsCalloutSec = -Infinity
  private lastAltitudeCalloutSec = -Infinity

  // ── RWR / radar tones ───────────────────────────────────────────────────
  private radarToneOsc:      OscillatorNode | null = null
  private radarToneGain:     GainNode | null = null
  private radarToneInterval: ReturnType<typeof setInterval> | null = null
  private radarLockSrc:      AudioBufferSourceNode | null = null
  private activeRWRMode: 'TRACK' | 'LOCK' | 'INCOMING' | null = null
  private prevLockId: string | null = null
  private lastShootMs = -Infinity
  private seenSearchIds     = new Set<string>()
  private seenSearchIdsPrev = new Set<string>()  // swap buffer — avoids per-frame Set allocation
  private prevFlareCount = -1
  private prevChaffCount = -1
  private countermeasureCalloutQueue: Array<'chaff' | 'flare'> = []
  private countermeasureCalloutTimer: ReturnType<typeof setTimeout> | null = null
  private countermeasureCalloutBusy = false
  /** Type currently being announced, so it is not queued again behind itself. */
  private countermeasureCalloutPlaying: 'chaff' | 'flare' | null = null
  /** Wall-clock time (ms) of the last release of each decoy type. */
  private lastCountermeasureReleaseMs = { chaff: -Infinity, flare: -Infinity }

  // ── IR seeker growl ─────────────────────────────────────────────────────
  private growlCarrier: OscillatorNode | null = null
  private growlAmpGain: GainNode | null = null
  private growlFmOsc:   OscillatorNode | null = null
  private growlFmGain:  GainNode | null = null
  private growlAmOsc:   OscillatorNode | null = null
  private growlAmGain:  GainNode | null = null
  private growlSrc:     AudioBufferSourceNode | null = null
  private growlSrcGain: GainNode | null = null
  private growlLocked = false

  // ── Cannon ──────────────────────────────────────────────────────────────
  private gunOsc:     OscillatorNode | null = null
  private gunModOsc:  OscillatorNode | null = null
  private gunGain:    GainNode | null = null
  private gunSrc:     AudioBufferSourceNode | null = null
  private gunSrcGain: GainNode | null = null
  private gunFiring   = false
  private gunSound: GunSound = '20mm'
  private gunStartSec = 0
  /** Fighter cannons only: the airframe muffles them from inside the cockpit. */
  private gunShelf: BiquadFilterNode
  private gunLowpass: BiquadFilterNode

  // ── Master gain (global volume) ─────────────────────────────────────────
  private masterGain: GainNode
  private warningBus: GainNode
  private radioBus: GainNode
  onCaption?: (message: string, priority: number) => void
  private channel(key: string): AudioNode {
    if (/^(engine_fire|engine_flameout|pull_up|altitude|flight_controls|bingo_fuel|fuel_low|rwr_)/.test(key)) return this.warningBus
    if (/^gun_(20|30)mm/.test(key)) return this.gunShelf
    return ['flare', 'chaff'].includes(key) ? this.radioBus : this.masterGain
  }
  private masterVolumeValue = 1.0
  private radios: RadioVoice[] = []

  constructor() {
    this.ctx = new AudioContext()

    // Gun + afterburner + a close explosion summed past 0 dBFS and clipped
    // hard. A gentle bus compressor keeps the peaks musical instead.
    const limiter = this.ctx.createDynamicsCompressor()
    limiter.threshold.value = -12
    limiter.knee.value = 10
    limiter.ratio.value = 4
    limiter.attack.value = 0.003
    limiter.release.value = 0.25
    limiter.connect(this.ctx.destination)

    this.masterGain = this.ctx.createGain()
    this.masterGain.gain.value = 1.0
    this.masterGain.connect(limiter)

    const bus = (volume: number) => {
      const node = this.ctx.createGain()
      node.gain.value = volume / 100
      node.connect(this.masterGain)
      return node
    }
    this.warningBus = bus(preferences.warnings)
    this.radioBus = bus(preferences.radio)
    this.aircraftAudio = new AircraftAudio(this.ctx, bus(preferences.engine))

    this.gunShelf = this.ctx.createBiquadFilter()
    this.gunShelf.type = 'lowshelf'
    this.gunShelf.frequency.value = 180
    this.gunLowpass = this.ctx.createBiquadFilter()
    this.gunLowpass.type = 'lowpass'
    this.gunShelf.connect(this.gunLowpass)
    this.gunLowpass.connect(this.masterGain)
    this.setGunTone()
  }

  /**
   * Offline radio speech on this graph, so the radio and master volumes and the
   * pause menu apply to it. Share one instance between every radio producer.
   */
  createRadioVoice(present: (start: RadioStart) => void): RadioVoice {
    const radio = new RadioVoice({
      context: this.ctx,
      destination: this.radioBus,
      present,
      loadClip: async path => {
        for (const base of await this.getSoundBaseCandidates()) {
          const bytes = await this.fetchArrayBuffer(base + path)
          if (bytes) return bytes
        }
        return null
      },
    })
    this.radios.push(radio)
    return radio
  }

  // ── Sound file loading ──────────────────────────────────────────────────

  /**
   * Load all sound files from basePath (default: "sounds/").
   * Call once at startup. Missing files are silently skipped — synthesis fills in.
   *
   * Drop WAV/MP3 files into src/renderer/public/sounds/ — Vite serves them at /sounds/.
   * Works in both electron-vite dev mode (http://localhost) and production (file://).
   */
  async loadSounds(basePath?: string): Promise<void> {
    if (basePath) this.soundsBasePath = basePath
    this.soundsLoadFinished = false

    const baseCandidates = await this.getSoundBaseCandidates()
    const loads = Object.entries(SOUND_FILES).map(async ([key, file]) => {
      let loaded = false
      let lastDecodeError: unknown = null
      for (const base of baseCandidates) {
        const url = base + file
        try {
          const arrayBuf = await this.fetchArrayBuffer(url)
          if (!arrayBuf) continue
          const audioBuf = await this.ctx.decodeAudioData(arrayBuf)
          this.buffers.set(key, audioBuf)
          console.log(`[Audio] Loaded ${file} from ${base}`)
          loaded = true
          break
        } catch (err) {
          lastDecodeError = err
        }
      }
      if (!loaded) {
        if (!OPTIONAL_SOUND_FILES.has(key)) {
          if (lastDecodeError) {
            console.warn(`[Audio] Failed to decode ${file}; synthesis fallback active.`, lastDecodeError)
          } else {
            console.warn(`[Audio] Missing sound file ${file}; synthesis fallback active.`)
          }
        }
      }
    })
    await Promise.allSettled(loads)
    this.soundsLoadFinished = true

    console.log(`[Audio] ${this.buffers.size} / ${Object.keys(SOUND_FILES).length} sound files loaded.`)

    this.aircraftAudio.setBuffers(
      this.buffers.get('engine_idle'), this.buffers.get('engine_ab'), this.buffers.get('engine_whine'),
    )
  }

  private normalizeSoundBase(base: string): string {
    // Build an absolute base URL that works under both http:// (dev) and file:// (prod).
    // Relative paths are resolved against the current page URL.
    let out = base
    if (!out.startsWith('http://') && !out.startsWith('https://') && !out.startsWith('file://')) {
      const pageDir = window.location.href.replace(/\/[^/]*$/, '/')
      out = pageDir + out
    }
    if (!out.endsWith('/')) out += '/'
    return out
  }

  private async getSoundBaseCandidates(): Promise<string[]> {
    const out = new Set<string>()
    out.add(this.normalizeSoundBase(this.soundsBasePath))

    try {
      const getAudioBaseUrls = (window as unknown as {
        fsim?: { assets?: { getAudioBaseUrls?: () => Promise<{ urls: string[] }> } }
      }).fsim?.assets?.getAudioBaseUrls

      if (typeof getAudioBaseUrls === 'function') {
        const payload = await getAudioBaseUrls()
        for (const raw of payload.urls ?? []) {
          if (typeof raw === 'string' && raw.length > 0) out.add(this.normalizeSoundBase(raw))
        }
      }
    } catch {
      // Ignore bridge failures and continue with local relative path fallback.
    }

    return [...out]
  }

  /** Fetch raw bytes — uses fetch first, falls back to XHR for file:// Electron environments. */
  private fetchArrayBuffer(url: string): Promise<ArrayBuffer | null> {
    return fetch(url)
      .then(r => (r.ok ? r.arrayBuffer() : Promise.reject(r.status)))
      .catch(() => new Promise<ArrayBuffer | null>(resolve => {
        const xhr = new XMLHttpRequest()
        xhr.open('GET', url, true)
        xhr.responseType = 'arraybuffer'
        xhr.onload  = () => resolve(xhr.status === 200 || xhr.status === 0 ? xhr.response as ArrayBuffer : null)
        xhr.onerror = () => resolve(null)
        xhr.send()
      }))
  }

  // ── Buffer playback helpers ─────────────────────────────────────────────

  /** Play a one-shot sound buffer. Returns the source node so you can stop it. */
  private playOnce(key: string, gainOrOpts: number | OneShotOptions = 1.0): AudioBufferSourceNode | null {
    if (this.channel(key) === this.warningBus && !key.startsWith('rwr_')) {
      this.onCaption?.(key.replace(/_/g, ' ').toUpperCase(), /fire|pull_up|flameout/.test(key) ? 3 : 2)
    }
    const buf = this.buffers.get(key)
    if (!buf) return null
    const o: OneShotOptions = typeof gainOrOpts === 'number' ? { gain: gainOrOpts } : gainOrOpts
    const src = this.ctx.createBufferSource()
    src.buffer = buf
    if (o.rate !== undefined) src.playbackRate.value = o.rate
    let tail: AudioNode = src
    if (o.lowpassHz !== undefined) {
      const lp = this.ctx.createBiquadFilter()
      lp.type = 'lowpass'
      lp.frequency.value = o.lowpassHz
      tail.connect(lp)
      tail = lp
    }
    const g = this.ctx.createGain()
    g.gain.value = o.gain ?? 1.0
    tail.connect(g)
    tail = g
    if (o.pan !== undefined && typeof this.ctx.createStereoPanner === 'function') {
      const p = this.ctx.createStereoPanner()
      p.pan.value = Math.max(-1, Math.min(1, o.pan))
      tail.connect(p)
      tail = p
    }
    tail.connect(this.channel(key))
    src.start(this.ctx.currentTime + Math.max(0, o.delaySec ?? 0))
    return src
  }

  /** Start a looping sound buffer. Caller owns the returned nodes and must stop them. */
  private startLoop(key: string, gainVal = 1.0, loopStartSec = 0, offsetSec = 0): [AudioBufferSourceNode, GainNode] | null {
    const buf = this.buffers.get(key)
    if (!buf) return null
    const src = this.ctx.createBufferSource()
    src.buffer = buf
    src.loop = true
    if (loopStartSec < buf.duration) src.loopStart = loopStartSec
    const g = this.ctx.createGain()
    g.gain.value = gainVal
    src.connect(g)
    g.connect(this.channel(key))
    src.start(0, offsetSec)
    return [src, g]
  }

  private stopLoop(src: AudioBufferSourceNode | null, g: GainNode | null): void {
    if (!src) return
    try {
      if (g) {
        g.gain.setTargetAtTime(0, this.ctx.currentTime, 0.04)
        setTimeout(() => { try { src.stop() } catch { /* */ } }, 100)
      } else {
        src.stop()
      }
    } catch { /* */ }
  }

  // ── Public update called every frame ─────────────────────────────────────

  update(
    player: import('../entities/PlayerAircraft').PlayerAircraft,
    controls?: ControlInputs,
    enemies: import('../entities/Aircraft').Aircraft[] = [],
    traffic = enemies,
  ): void {
    this.resume()
    const st = player.state
    // Once the pilot is out, the empty jet flying on is not heard from the seat.
    const pilotOut = st.ejected
    this.aircraftAudio.update({
      spec: player.spec,
      thrustN: player.getEngineThrustN(),
      engineRunning: player.enginesStarted !== false && !player.damage.engineFailed && st.fuelKg > 0 && !pilotOut,
      iasKts: pilotOut ? 0 : st.iasKts,
      alphaDeg: pilotOut ? 0 : st.alphaDeg,
      dragDevicesOut: !pilotOut && ((st.gearDown && !st.onGround) || st.speedBrake),
    })
    if (st.positionNED) this.aircraftAudio.effects.update(st, traffic, this.inside, player.gust)
    if (!pilotOut) this.updateSystemCallouts(player)

    // Gun
    if (controls) {
      const isFiring = !pilotOut && controls.fireGun && player.gun.getRoundsRemaining() > 0
      const gun = player.spec.gunSpec
      const sound = gun?.id === 'gau8' ? 'gau8' : (gun?.rateOfFireRPM ?? 6000) > 3000 ? '20mm' : '30mm'
      if (isFiring && !this.gunFiring) this.startGun(sound)
      if (!isFiring && this.gunFiring)  this.stopGun()
    }

    // Countermeasures — one callout per dispense *burst*, not per release.
    // Holding a key or running a program releases every 0.2-0.6 s, faster than
    // the clip plays, so announcing each release built a queue that kept
    // talking long after the key came up. A release only speaks when the
    // previous one of its type was more than CM_CALLOUT_BURST_GAP_MS ago, and
    // the queue holds at most one entry per type.
    const fc = player.cmds.flareCount, cc = player.cmds.chaffCount
    const chaffDropped = this.prevChaffCount >= 0 && cc < this.prevChaffCount
    const flareDropped = this.prevFlareCount >= 0 && fc < this.prevFlareCount
    if (chaffDropped) this.noteCountermeasureRelease('chaff')
    if (flareDropped) this.noteCountermeasureRelease('flare')
    this.prevFlareCount = fc
    this.prevChaffCount = cc

    // IR seeker growl: searching until the seeker has the target a launch would take.
    const selectedWeaponId = player.getSelectedWeaponName().toLowerCase()
    const spec = getMissileSpec(selectedWeaponId)
    if (spec?.category === 'IR_MISSILE') {
      const target = player.seekerTarget(spec, enemies)
      const rangeM = target
        ? dist3(target.state.positionNED as [number,number,number], player.state.positionNED as [number,number,number])
        : Infinity
      const strength = target ? clamp01(1 - rangeM / spec.maxRangeM) : 0.14
      this.setIRSeekerState(true, target !== null, strength)
    } else {
      this.setIRSeekerState(false, false, 0)
    }

    // Our own radar lock. A trigger pull that released nothing is a
    // LAUNCH_REFUSED combat event; combatFeedback plays its sound.
    const lockId = player.radar.getSttTargetId()
    if (lockId && lockId !== this.prevLockId) this.play('LOCK_ACQUIRED')
    this.prevLockId = lockId

    // RWR tones — priority: MISSILE > STT LOCK > TRACK > SEARCH
    const rwrState = player.rwr.state
    const threats  = rwrState.threats

    // Single-pass threat classification — replaces three separate .some() traversals
    // and the filter+map+Set allocation for search IDs.
    let hasMissile = false, hasSTT = false, hasTrack = false

    // Swap seenSearchIds buffers: prev holds last frame's set, current is cleared for this frame.
    const tmp = this.seenSearchIdsPrev
    this.seenSearchIdsPrev = this.seenSearchIds
    this.seenSearchIds = tmp
    this.seenSearchIds.clear()

    for (const t of threats) {
      if (t.type === 'MISSILE') {
        hasMissile = true
      } else if (t.type === 'TRACK') {
        hasTrack = true
        if (t.priority >= 4) hasSTT = true
      } else if (t.type === 'SEARCH') {
        this.seenSearchIds.add(t.entityId)
        // One-shot ping per newly-detected search emitter
        if (!this.seenSearchIdsPrev.has(t.entityId)) {
          if (!this.playOnce('rwr_search', 0.45)) this.playTone(660, 0.12, 0.08)
        }
      }
    }

    // Voice callout on every new inbound missile, not only the first.
    if (rwrState.hasMissileLaunch) this.speakUrgent('Missile launch')

    if (hasMissile)    this.setRWRMode('INCOMING')
    else if (hasSTT)   this.setRWRMode('LOCK')
    else if (hasTrack) this.setRWRMode('TRACK')
    else               this.setRWRMode(null)
  }

  // ── One-shot audio events ─────────────────────────────────────────────────

  /** `motorDelaySec`: how long a launched missile falls before its motor is heard. */
  play(event: AudioEvent, motorDelaySec = 0): void {
    switch (event) {
      case 'MISSILE_LAUNCH_IR':
        this.playMissileLaunch('IR', motorDelaySec)
        this.speak('Fox Two')
        break
      case 'MISSILE_LAUNCH_ARH':
        this.playMissileLaunch('ARH', motorDelaySec)
        this.speak('Fox Three')
        break
      case 'PITBULL':
        this.playOnce('pitbull', 0.9)
        this.speak('Pitbull')
        break
      case 'SHOOT': {
        const now = performance.now()
        if (now - this.lastShootMs < SHOOT_COOLDOWN_MS) break
        this.lastShootMs = now
        this.playOnce('shoot', 0.95)
        this.speak('Shoot')
        break
      }
      case 'LOCK_ACQUIRED':
        this.playTone(990, 0.14, 0.07)
        this.playTone(1320, 0.14, 0.16)
        break
      case 'LAUNCH_REFUSED':
        this.playTone(160, 0.3, 0.25)
        break
      case 'PULL_UP':
        if (!this.playOnce('pull_up', 0.9)) this.speakUrgent('Pull up, terrain')
        break
      case 'PULL_UP_URGENT':
        if (!this.playOnce('pull_up_urgent', 1.0)) this.speakUrgent('Pull up, pull up')
        break
      case 'ENGINE_FLAMEOUT':
        // The engine loop winds itself down once the engine stops running.
        if (!this.playOnce('engine_flameout', 0.8)) this.speakUrgent('Engine flameout')
        break
      case 'HIT':
        if (!this.playOnce('hit', { gain: 0.9, rate: jitter(1, 0.08) })) this.playTone(140, 0.18, 0.5)
        break
      case 'KILL_CONFIRMED':
        // The radio says "Splash one"; a spoken cue here would talk over it.
        this.playTone(1180, 0.14, 0.12)
        break
      case 'EXPLOSION':
        this.playExplosionAt(0)
        break
    }
  }

  /**
   * Own missile leaving the rail. Every shot used to be the identical sample;
   * now each one varies in pitch, alternates sides like the rails, and an
   * AMRAAM-class motor sits lower and heavier than a Sidewinder.
   */
  private playMissileLaunch(kind: 'IR' | 'ARH', delaySec: number): void {
    this.launchPanSide = -this.launchPanSide
    const heavy = kind === 'ARH'
    const played = this.playOnce('missile_launch', {
      gain: heavy ? 0.9 : 0.8,
      rate: jitter(heavy ? 0.88 : 1.04, 0.05),
      pan: this.launchPanSide * 0.35,
      delaySec,
    })
    if (!played) this.synthWhoosh(heavy ? 0.9 : 0.75, heavy ? 1.6 : 1.2, this.launchPanSide * 0.35, delaySec)
  }

  /**
   * A detonation heard from `distanceM` away: delayed by the speed of sound,
   * dulled and quietened with distance, and muffled behind the canopy in
   * cockpit view. `pan` is -1 (left) to +1 (right) from the listener.
   */
  playExplosionAt(distanceM: number, family: ImpactFamily = 'missile', surface: ImpactSurfaceKind = 'air', pan?: number): void {
    const p = impactSoundParams(distanceM, family, surface, this.inside)
    if (!p) return
    if (family === 'heavyCannon') {
      // Spaced out rather than capped by voices: the sound of a distant burst is
      // seconds in the air, and a cap would spend itself on the first few rounds.
      const now = performance.now()
      if (now - this.lastHeavyCannonMs < HEAVY_CANNON_MIN_INTERVAL_MS) return
      this.lastHeavyCannonMs = now
      this.synthWhoosh(jitter(p.gain, p.gain * 0.2), 0.26, pan ?? jitter(0, 0.25), p.delaySec, p.lowpassHz * 0.5)
      if (p.thump > 0) this.subThump(p.thump * 0.35, p.delaySec)
      return
    }
    const cannon = family === 'cannon'
    if (cannon ? this.cannonImpactVoices >= MAX_CANNON_IMPACT_VOICES : this.explosionVoices >= MAX_EXPLOSION_VOICES) return
    const voiceSec = p.delaySec + (cannon ? 0.3 : 1.8)
    if (cannon) {
      this.cannonImpactVoices++
      setTimeout(() => { this.cannonImpactVoices = Math.max(0, this.cannonImpactVoices - 1) }, voiceSec * 1000)
    } else {
      this.explosionVoices++
      setTimeout(() => { this.explosionVoices = Math.max(0, this.explosionVoices - 1) }, voiceSec * 1000)
    }
    const side = pan ?? jitter(0, 0.25)
    const rate = jitter(p.rate, 0.08)

    if (cannon) {
      // A shell bursting on the ground: a short, dull crack.
      this.synthWhoosh(p.gain, 0.16, side, p.delaySec, p.lowpassHz * 0.6)
      return
    }
    // Close blasts use the sharp, broadband recording; distant ones crossfade
    // into the deep rolling boom, which is what a far detonation sounds like.
    const near = this.buffers.has('explosion_far') ? p.near : 1
    let played = false
    if (near > 0.05) played = this.playOnce('explosion', { gain: p.gain * near, rate, delaySec: p.delaySec, lowpassHz: p.lowpassHz, pan: side }) !== null
    if (near < 0.95) {
      played = this.playOnce('explosion_far', {
        gain: p.gain * (1 - near) * 1.3, rate, delaySec: p.delaySec, pan: side,
        ...(this.inside ? { lowpassHz: p.lowpassHz } : {}),
      }) !== null || played
    }
    if (!played) this.synthWhoosh(p.gain, family === 'bomb' ? 2 : 1.4, side, p.delaySec, p.lowpassHz * 0.5)
    // Within a few hundred metres you feel it as much as hear it.
    if (p.thump > 0) this.subThump(p.thump, p.delaySec)
  }

  /**
   * A round or missile passing close without hitting. A round is a sharp
   * supersonic crack with a falling whine; a missile is a rushing roar whose
   * pitch drops as it goes by. `pan` is where it passed, -1 left … +1 right.
   */
  playNearMiss(kind: 'round' | 'missile', distanceM: number, pan = 0): void {
    const ctx = this.ctx
    const t0 = ctx.currentTime
    if (kind === 'round') {
      const now = performance.now()
      if (now - this.lastNearMissRoundMs < NEAR_MISS_ROUND_MIN_INTERVAL_MS) return
      this.lastNearMissRoundMs = now
      const gain = 0.18 + 0.5 * clamp01(1 - distanceM / 22)
      // The crack: a few milliseconds of bright noise.
      this.noiseBurst(gain, 0.014, pan, this.inside ? 5200 : 9000, 'highpass', 1800)
      // The whine of the round going away.
      const osc = ctx.createOscillator()
      osc.type = 'triangle'
      osc.frequency.setValueAtTime(jitter(3100, 300), t0)
      osc.frequency.exponentialRampToValueAtTime(700, t0 + 0.11)
      const g = ctx.createGain()
      g.gain.setValueAtTime(0.0001, t0)
      g.gain.exponentialRampToValueAtTime(Math.max(0.0002, gain * 0.25), t0 + 0.006)
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.12)
      osc.connect(g)
      this.toPanned(g, pan)
      osc.start(t0); osc.stop(t0 + 0.13)
      return
    }
    const gain = 0.3 + 0.55 * clamp01(1 - distanceM / 90)
    // Motor roar rushing past: a filtered noise swell whose top end sweeps down.
    this.noiseBurst(gain, 0.9, pan, this.inside ? 2600 : 4200, 'lowpass', 380, 0.18)
    const osc = ctx.createOscillator()
    osc.type = 'sawtooth'
    osc.frequency.setValueAtTime(jitter(460, 40), t0)
    osc.frequency.exponentialRampToValueAtTime(190, t0 + 0.7)
    const lp = ctx.createBiquadFilter()
    lp.type = 'lowpass'
    lp.frequency.value = this.inside ? 900 : 1600
    const g = ctx.createGain()
    g.gain.setValueAtTime(0.0001, t0)
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, gain * 0.22), t0 + 0.15)
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.8)
    osc.connect(lp); lp.connect(g)
    this.toPanned(g, pan)
    osc.start(t0); osc.stop(t0 + 0.85)
  }

  /** A jet's sonic boom arriving from `distanceM` away: a double crack and a long roll. */
  playSonicBoom(distanceM: number, pan = 0): void {
    const p = sonicBoomParams(distanceM, this.inside)
    if (!p) return
    const ctx = this.ctx
    const t0 = ctx.currentTime
    if (!this.sonicBoom) {
      const samples = renderSonicBoom(ctx.sampleRate)
      this.sonicBoom = ctx.createBuffer(1, samples.length, ctx.sampleRate)
      this.sonicBoom.getChannelData(0).set(samples)
    }
    const src = ctx.createBufferSource()
    src.buffer = this.sonicBoom
    src.playbackRate.value = RENDERED_GAP_SEC / p.gapSec
    const lp = ctx.createBiquadFilter()
    lp.type = 'lowpass'
    lp.frequency.value = p.lowpassHz
    const g = ctx.createGain()
    g.gain.value = p.gain
    src.connect(lp); lp.connect(g)
    this.toPanned(g, pan)
    src.start(t0)
    this.subThump(p.thump, 0)
  }

  /** Route `node` to the master bus through a stereo panner when one exists. */
  private toPanned(node: AudioNode, pan: number): void {
    if (typeof this.ctx.createStereoPanner === 'function') {
      const p = this.ctx.createStereoPanner()
      p.pan.value = Math.max(-1, Math.min(1, pan))
      node.connect(p); p.connect(this.masterGain)
    } else {
      node.connect(this.masterGain)
    }
  }

  /**
   * Noise burst through a filter whose corner sweeps from `startHz` to `endHz`
   * over the burst. `attackSec` shapes the swell; a short one is a crack.
   */
  private noiseBurst(
    gain: number, durSec: number, pan: number, startHz: number,
    type: BiquadFilterType, endHz: number, attackSec = 0.002,
  ): void {
    const ctx = this.ctx
    const t0 = ctx.currentTime
    const len = Math.max(1, Math.floor(ctx.sampleRate * durSec))
    const buf = ctx.createBuffer(1, len, ctx.sampleRate)
    const data = buf.getChannelData(0)
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1
    const src = ctx.createBufferSource()
    src.buffer = buf
    const f = ctx.createBiquadFilter()
    f.type = type
    f.frequency.setValueAtTime(startHz, t0)
    f.frequency.exponentialRampToValueAtTime(Math.max(20, endHz), t0 + durSec)
    const g = ctx.createGain()
    g.gain.setValueAtTime(0.0001, t0)
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, gain), t0 + Math.min(attackSec, durSec * 0.5))
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + durSec)
    src.connect(f); f.connect(g)
    this.toPanned(g, pan)
    src.start(t0)
  }

  /** Decaying low sine — the chest-thump under a close explosion. */
  private subThump(gain: number, delaySec: number): void {
    if (gain < 0.02) return
    const t0 = this.ctx.currentTime + delaySec
    const osc = this.ctx.createOscillator()
    osc.type = 'sine'
    osc.frequency.setValueAtTime(75, t0)
    osc.frequency.exponentialRampToValueAtTime(32, t0 + 0.5)
    const g = this.ctx.createGain()
    g.gain.setValueAtTime(0.0001, t0)
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, gain * 0.9), t0 + 0.012)
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.6)
    osc.connect(g); g.connect(this.masterGain)
    osc.start(t0); osc.stop(t0 + 0.65)
  }

  /** Filtered noise burst — fallback for launch / explosion when the file is missing. */
  private synthWhoosh(gain: number, durSec: number, pan: number, delaySec = 0, lowpassHz = 2500): void {
    const ctx = this.ctx
    const t0 = ctx.currentTime + delaySec
    const len = Math.floor(ctx.sampleRate * durSec)
    const buf = ctx.createBuffer(1, Math.max(1, len), ctx.sampleRate)
    const data = buf.getChannelData(0)
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1
    const src = ctx.createBufferSource()
    src.buffer = buf
    const lp = ctx.createBiquadFilter()
    lp.type = 'lowpass'
    lp.frequency.value = lowpassHz
    const g = ctx.createGain()
    g.gain.setValueAtTime(0.0001, t0)
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, gain), t0 + 0.02)
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + durSec)
    src.connect(lp); lp.connect(g)
    if (typeof ctx.createStereoPanner === 'function') {
      const p = ctx.createStereoPanner()
      p.pan.value = pan
      g.connect(p); p.connect(this.masterGain)
    } else {
      g.connect(this.masterGain)
    }
    src.start(t0)
  }

  /** Muffle the engine behind the canopy in cockpit view; open it up outside. */
  setCockpitView(cockpit: boolean): void {
    this.inside = cockpit
    this.aircraftAudio.setCockpitView(cockpit)
    this.setGunTone()
  }

  private setGunTone(): void {
    this.gunShelf.gain.value = this.inside ? 4 : 0
    this.gunLowpass.frequency.value = this.inside ? 2800 : 16000
  }

  // Caution callouts

  private updateSystemCallouts(player: import('../entities/PlayerAircraft').PlayerAircraft): void {
    const state = player.state
    const damage = player.damage
    const nowSec = this.ctx.currentTime

    const engines = damage.engines
    const twin = (damage.engineCount ?? 1) >= 2 && engines !== undefined
    if (twin) {
      // Twin: each engine is its own emergency — a flameout tone each time
      // one quits, and a fire call naming the side that is burning.
      const out = (engines[0]!.failed ? 1 : 0) + (engines[1]!.failed ? 1 : 0)
      if (out > this.prevEnginesOut) this.play('ENGINE_FLAMEOUT')
      this.prevEnginesOut = out
      for (let i = 0; i < 2; i++) {
        const fire = engines[i]!.onFire
        if (fire && !this.engineSideFireCalled[i]) {
          const side = i === 0 ? 'left' : 'right'
          if (!this.playOnce(`engine_fire_${side}`, 0.9)) this.speakUrgent(`${i === 0 ? 'Left' : 'Right'} engine fire`)
          this.engineSideFireCalled[i] = true
        } else if (!fire) {
          this.engineSideFireCalled[i] = false
        }
      }
    } else {
      if (damage.engineFailed && !this.prevEngineFailed) {
        this.play('ENGINE_FLAMEOUT')
      }
      if (damage.onFire && !this.engineFireCalled) {
        if (!this.playOnce('engine_fire_left', 0.9) && !this.playOnce('engine_fire_right', 0.9)) {
          this.speakUrgent('Engine fire')
        }
        this.engineFireCalled = true
      } else if (!damage.onFire) {
        this.engineFireCalled = false
      }
    }
    this.prevEngineFailed = damage.engineFailed

    // Structure coming off is called once; a respawn (fresh damage) re-arms it.
    const parts = [
      ['wingLeft', damage.wingLeftLost, 'Left wing lost'],
      ['wingRight', damage.wingRightLost, 'Right wing lost'],
      ['tail', damage.tailLost, 'Tail damage, loss of control'],
    ] as const
    for (const [key, lost, call] of parts) {
      if (lost && !this.partsCalled[key]) this.speakUrgent(call)
      this.partsCalled[key] = !!lost
    }

    const fuelFraction = state.fuelKg / Math.max(1, player.spec.mass.fuelCapacityKg)
    // Bingo is the pilot's own number from the loadout screen, measured against
    // all the fuel aboard, drop tanks included.
    const bingo = player.bingoFuelFraction ?? BINGO_FUEL_FRACTION
    const totalFraction = (player.totalFuelKg ?? state.fuelKg) / Math.max(1, player.spec.mass.fuelCapacityKg)
    if (totalFraction > bingo + 0.05) this.bingoFuelCalled = false
    if (fuelFraction > LOW_FUEL_FRACTION + 0.05) this.fuelLowCalled = false
    if (totalFraction <= bingo && !this.bingoFuelCalled) {
      if (!this.playOnce('bingo_fuel', 0.9)) this.speak('Bingo fuel', true)
      this.bingoFuelCalled = true
    }
    if (fuelFraction <= LOW_FUEL_FRACTION && !this.fuelLowCalled) {
      if (!this.playOnce('fuel_low', 0.9)) this.speak('Fuel low', true)
      this.fuelLowCalled = true
    }

    const alphaLimit = Math.max(1, player.spec.maxAoADeg)
    // At taxi speed the angle of attack is only noise.
    const alphaStress = !state.onGround && Math.abs(state.alphaDeg) > alphaLimit * 0.92
    const gStress = Math.abs(state.gCurrent) > positiveGLimit(player.spec, state.totalMassKg) * 0.88
    if ((alphaStress || gStress) && nowSec - this.lastFlightControlsCalloutSec > CALLOUT_COOLDOWN_SEC) {
      if (!this.playOnce('flight_controls', 0.65)) this.speak('Flight controls', true)
      this.lastFlightControlsCalloutSec = nowSec
    }

    const lowAltitude = state.altitudeM < 150 && state.vviMps < -8 && !state.onGround
    if (lowAltitude && nowSec - this.lastAltitudeCalloutSec > CALLOUT_COOLDOWN_SEC) {
      if (!this.playOnce('altitude', 0.75)) this.speak('Altitude', true)
      this.lastAltitudeCalloutSec = nowSec
    }
  }

  // Cannon
  private startGun(sound: GunSound): void {
    if (this.gunFiring) return
    this.gunFiring = true
    this.gunSound = sound

    const is20mm = sound === '20mm'
    const targetGain = GUN_GAIN[sound]
    const loop = sound === 'gau8'
      ? this.startLoop('gun_gau8', targetGain, GAU8_LOOP_START_SEC)
      // Open on a random round, so short bursts don't all sound the same.
      : this.startLoop(`gun_${sound}`, targetGain, 0,
        Math.floor(Math.random() * GUN_RATE_HZ[sound]) / GUN_RATE_HZ[sound])
    if (loop) {
      const [src, g] = loop
      this.gunSrc = src
      this.gunSrcGain = g
      const now = this.ctx.currentTime
      this.gunStartSec = now
      if (!is20mm) return
      src.playbackRate.setValueAtTime(VULCAN_SPIN_START_RATE, now)
      src.playbackRate.linearRampToValueAtTime(1, now + VULCAN_SPIN_UP_SEC)
      g.gain.setValueAtTime(targetGain * 0.4, now)
      g.gain.setTargetAtTime(targetGain, now, VULCAN_SPIN_UP_SEC / 3)
      return
    }

    // Synthesis fallback
    const ctx = this.ctx
    const rateHz   = GUN_RATE_HZ[sound]
    const baseFreq = is20mm ? 140 : 80
    const fmDepth  = is20mm ? 60  : 30
    const bpFreq   = is20mm ? 900 : 250
    const gain     = is20mm ? 0.22 : 0.40

    const osc = ctx.createOscillator()
    osc.type = 'sawtooth'
    osc.frequency.value = baseFreq

    const modOsc = ctx.createOscillator()
    modOsc.type = 'square'
    modOsc.frequency.value = rateHz
    const modGainNode = ctx.createGain()
    modGainNode.gain.value = fmDepth
    modOsc.connect(modGainNode)
    modGainNode.connect(osc.frequency)

    const bp = ctx.createBiquadFilter()
    bp.type = 'bandpass'
    bp.frequency.value = bpFreq
    bp.Q.value = 1.8

    const shelf = ctx.createBiquadFilter()
    shelf.type = 'highshelf'
    shelf.frequency.value = 2000
    shelf.gain.value = is20mm ? 8 : 0

    const gainNode = ctx.createGain()
    gainNode.gain.setValueAtTime(0.001, ctx.currentTime)
    gainNode.gain.exponentialRampToValueAtTime(gain, ctx.currentTime + 0.025)

    osc.connect(bp)
    bp.connect(shelf)
    shelf.connect(gainNode)
    gainNode.connect(this.masterGain)
    osc.start()
    modOsc.start()

    this.gunOsc    = osc
    this.gunModOsc = modOsc
    this.gunGain   = gainNode
  }

  private stopGun(): void {
    if (!this.gunFiring) return
    this.gunFiring = false

    const now = this.ctx.currentTime

    if (this.gunSrc && this.gunSound !== 'gau8') {
      // Let the round in progress finish, then cut to the release sample, which
      // picks up the echo exactly one interval after a shot.
      const rate = GUN_RATE_HZ[this.gunSound]
      const held = now - this.gunStartSec
      let played = held
      if (this.gunSound === '20mm') {
        const t = Math.min(held, VULCAN_SPIN_UP_SEC)
        played -= (1 - VULCAN_SPIN_START_RATE) * (t - t * t / (2 * VULCAN_SPIN_UP_SEC))
      }
      const rounds = Math.max(1, Math.ceil(played * rate - 1e-6))
      const delaySec = Math.max(0, rounds / rate - played)
      this.gunSrcGain?.gain.setTargetAtTime(0.0001, now + delaySec, 0.0015)
      this.gunSrc.stop(now + delaySec + 0.01)
      this.gunSrc = null; this.gunSrcGain = null

      // A tap leaves less echo behind than a long burst.
      const gain = GUN_GAIN[this.gunSound] * (0.55 + 0.45 * Math.min(1, held / 0.15))
      this.playOnce(`gun_${this.gunSound}_tail`, { gain, delaySec })
      return
    }

    if (this.gunSrc) {
      // Fade the firing loop into the release sample.
      const src = this.gunSrc, g = this.gunSrcGain
      g?.gain.cancelScheduledValues(now)
      const fade = 0.008
      g?.gain.setTargetAtTime(0.0001, now, fade)
      src.stop(now + fade * 5.4)
      this.gunSrc = null; this.gunSrcGain = null

      this.playOnce(`gun_${this.gunSound}_tail`, GUN_GAIN[this.gunSound])
      return
    }

    // Synthesis fallback — fake the spin-down with a falling pitch + slow fade.
    this.gunGain?.gain.setTargetAtTime(0.0001, now, 0.06)
    const is20mm = this.gunSound === '20mm'
    const rateHz = GUN_RATE_HZ[this.gunSound]
    this.gunOsc?.frequency.setTargetAtTime((is20mm ? 140 : 80) * 0.5, now, 0.12)
    this.gunModOsc?.frequency.setTargetAtTime(rateHz * 0.4, now, 0.12)
    const osc = this.gunOsc, modOsc = this.gunModOsc
    setTimeout(() => {
      try { osc?.stop()    } catch { /* */ }
      try { modOsc?.stop() } catch { /* */ }
    }, 300)
    this.gunOsc = null; this.gunModOsc = null; this.gunGain = null
  }

  // ── IR seeker growl ───────────────────────────────────────────────────────

  private startGrowl(locked: boolean, strength: number): void {
    this.stopGrowl()

    const fileKey = locked ? 'ir_growl_hot' : 'ir_growl_cold'
    const loop = this.startLoop(fileKey, locked ? 0.6 : 0.32)
    if (loop) {
      ;[this.growlSrc, this.growlSrcGain] = loop
      this.growlLocked = locked
      this.applyGrowlParams(strength, locked)
      return
    }
    // Avoid startup synth "chirp" before async sound loading has completed.
    // If growl files are truly missing, we allow synthesis only after load settles.
    if (!this.soundsLoadFinished) return

    // Synthesis fallback
    const ctx = this.ctx

    const carrier = ctx.createOscillator()
    carrier.type = 'sawtooth'
    carrier.frequency.value = 340

    const fmOsc  = ctx.createOscillator()
    fmOsc.frequency.value = 22
    const fmGain = ctx.createGain()
    fmGain.gain.value = 60
    fmOsc.connect(fmGain)
    fmGain.connect(carrier.frequency)

    const amOsc  = ctx.createOscillator()
    amOsc.frequency.value = 18
    const amScaleGain = ctx.createGain()
    amScaleGain.gain.value = 0.04
    amOsc.connect(amScaleGain)

    const ampGain = ctx.createGain()
    ampGain.gain.value = 0.05
    amScaleGain.connect(ampGain.gain)

    const hp = ctx.createBiquadFilter()
    hp.type = 'highpass'
    hp.frequency.value = 200

    carrier.connect(hp)
    hp.connect(ampGain)
    ampGain.connect(this.masterGain)

    carrier.start(); fmOsc.start(); amOsc.start()
    this.growlCarrier = carrier
    this.growlAmpGain = ampGain
    this.growlFmOsc   = fmOsc
    this.growlFmGain  = fmGain
    this.growlAmOsc   = amOsc
    this.growlAmGain  = amScaleGain
    this.growlLocked  = locked
    this.applyGrowlParams(strength, locked)
  }

  private stopGrowl(): void {
    // File-based path
    if (this.growlSrc) {
      this.stopLoop(this.growlSrc, this.growlSrcGain)
      this.growlSrc = null; this.growlSrcGain = null
    }
    // Synthesis path
    const now = this.ctx.currentTime
    this.growlAmpGain?.gain.setTargetAtTime(0, now, 0.05)
    const c = this.growlCarrier, f = this.growlFmOsc, a = this.growlAmOsc
    setTimeout(() => {
      try { c?.stop() } catch { /* */ }
      try { f?.stop() } catch { /* */ }
      try { a?.stop() } catch { /* */ }
    }, 100)
    this.growlCarrier = null; this.growlAmpGain = null
    this.growlFmOsc = null; this.growlFmGain = null
    this.growlAmOsc = null; this.growlAmGain = null
    this.growlLocked = false
  }

  private applyGrowlParams(strength: number, locked: boolean): void {
    const s = clamp01(strength)
    const now = this.ctx.currentTime

    if (this.growlSrc) {
      // Keep full-lock ("solid") tone at a fixed pitch; only acquisition phase ramps pitch.
      const playbackRate = locked ? 1.04 : (0.88 + s * 0.58)
      const gain = locked ? (0.56 + s * 0.12) : (0.22 + s * 0.48)
      this.growlSrc.playbackRate.setTargetAtTime(playbackRate, now, 0.06)
      this.growlSrcGain?.gain.setTargetAtTime(gain, now, 0.05)
      return
    }

    // Synthesis fallback mirrors the same "stronger lock => hotter pitch" behavior.
    if (locked) {
      this.growlCarrier?.frequency.setTargetAtTime(635, now, 0.06)
      this.growlFmOsc?.frequency.setTargetAtTime(40, now, 0.07)
      this.growlFmGain?.gain.setTargetAtTime(160, now, 0.07)
      this.growlAmOsc?.frequency.setTargetAtTime(36, now, 0.07)
      this.growlAmGain?.gain.setTargetAtTime(0.09, now, 0.08)
      this.growlAmpGain?.gain.setTargetAtTime(0.15, now, 0.05)
    } else {
      this.growlCarrier?.frequency.setTargetAtTime(300 + s * 300, now, 0.06)
      this.growlFmOsc?.frequency.setTargetAtTime(16 + s * 34, now, 0.07)
      this.growlFmGain?.gain.setTargetAtTime(45 + s * 120, now, 0.07)
      this.growlAmOsc?.frequency.setTargetAtTime(12 + s * 28, now, 0.07)
      this.growlAmGain?.gain.setTargetAtTime(0.03 + s * 0.08, now, 0.08)
      this.growlAmpGain?.gain.setTargetAtTime(0.03 + s * 0.14, now, 0.05)
    }
  }

  setIRSeekerState(acquired: boolean, locked: boolean, strength = 0): void {
    if (!acquired) {
      if (!this.growlSrc && !this.growlCarrier) return
      this.stopGrowl()
      return
    }

    const hasGrowl = Boolean(this.growlSrc || this.growlCarrier)
    if (!hasGrowl || this.growlLocked !== locked) {
      this.startGrowl(locked, strength)
      return
    }

    this.applyGrowlParams(strength, locked)
  }

  // ── RWR radar warning tones ───────────────────────────────────────────────

  setRWRMode(mode: 'TRACK' | 'LOCK' | 'INCOMING' | null): void {
    if (mode === this.activeRWRMode) return
    if (mode) this.onCaption?.(mode, mode === 'INCOMING' ? 3 : 2)
    this.activeRWRMode = mode
    this.stopRadarTone()
    if (!mode) return

    // Each mode loops its dedicated file. Synthesis is a last-resort fallback only.
    const fileKey =
      mode === 'INCOMING' ? 'rwr_launch' :
      mode === 'LOCK'     ? 'rwr_lock'   : 'rwr_track'

    const gainVal =
      mode === 'INCOMING' ? 0.55 :
      mode === 'LOCK'     ? 0.45 : 0.40

    const loop = this.startLoop(fileKey, gainVal)
    if (loop) {
      this.radarLockSrc = loop[0]   // reuse radarLockSrc to track the active loop
      return
    }

    // Synthesis fallback (no file loaded)
    if (mode === 'INCOMING') {
      const scheduleBeep = (): void => {
        this.playTone(1400, 0.20, 0.07)
        this.radarToneInterval = setTimeout(scheduleBeep, 150) as unknown as ReturnType<typeof setInterval>
      }
      scheduleBeep()
    } else if (mode === 'LOCK') {
      this.playTone(880, 0.15, 0)
    } else {
      // TRACK
      const schedulePing = (): void => {
        this.playTone(880, 0.12, 0.07)
        this.radarToneInterval = setTimeout(schedulePing, 333) as unknown as ReturnType<typeof setInterval>
      }
      schedulePing()
    }
  }

  // ── Master volume ────────────────────────────────────────────────────────

  setMasterVolume(vol: number): void {
    // Tracked separately because GainNode.gain.value is not a reliable read-back
    // after setTargetAtTime, and speech synthesis needs the scalar directly.
    this.masterVolumeValue = clamp01(vol)
    this.masterGain.gain.setTargetAtTime(this.masterVolumeValue, this.ctx.currentTime, 0.05)
  }

  getMasterVolume(): number {
    return this.masterVolumeValue
  }

  // ── Lifecycle ─────────────────────────────────────────────────────────────

  dispose(): void {
    for (const radio of this.radios) radio.dispose()
    this.radios.length = 0
    this.stopGun()
    this.stopGrowl()
    this.stopRadarTone()
    if (this.countermeasureCalloutTimer !== null) {
      clearTimeout(this.countermeasureCalloutTimer)
      this.countermeasureCalloutTimer = null
    }
    this.countermeasureCalloutQueue.length = 0
    this.countermeasureCalloutBusy = false
    this.countermeasureCalloutPlaying = null
    this.aircraftAudio.dispose()
    try { this.ctx.close() } catch { /* */ }
  }

  resume(): void {
    if (this.ctx.state === 'suspended') void this.ctx.resume()
  }

  /** Suspend / resume the whole audio graph — used by the in-flight pause menu. */
  setPaused(paused: boolean): void {
    try {
      if (paused) {
        this.stopGun()
        void this.ctx.suspend()
      } else {
        void this.ctx.resume()
      }
    } catch { /* audio context may already be closed */ }
  }

  // ── Private helpers ───────────────────────────────────────────────────────

  /** Catapult, wire, hook and launch bar. */
  playDeckEvent(event: DeckEvent): void {
    switch (event) {
      case 'launch':
        this.synthWhoosh(0.9, 2.8, 0, 0, 1400)
        this.subThump(0.5, 0)
        break
      case 'airborne': this.subThump(0.8, 0); break
      case 'wire':
        this.subThump(0.9, 0)
        this.synthWhoosh(0.7, 2.6, 0, 0, 900)
        break
      case 'shuttle_hooked': this.subThump(0.35, 0); break
      case 'bar_down': case 'bar_up': case 'hook_down': case 'hook_up': case 'unhooked':
        this.synthWhoosh(0.2, 0.5, 0, 0, 500)
        break
      default: break
    }
  }

  playThrottleClick(): void {
    this.playTone(420, 0.06, 0.035)
  }

  private playTone(freq: number, gain: number, duration: number): void {
    const osc = this.ctx.createOscillator()
    const g   = this.ctx.createGain()
    osc.frequency.value = freq
    g.gain.value = gain
    osc.connect(g)
    g.connect(this.warningBus)
    osc.start()
    if (duration > 0) {
      osc.stop(this.ctx.currentTime + duration)
    } else {
      if (this.radarToneOsc) { try { this.radarToneOsc.stop() } catch { /* */ } }
      this.radarToneOsc  = osc
      this.radarToneGain = g
    }
  }

  private stopRadarTone(): void {
    // Works for both setInterval and setTimeout handles (browser timers share the same namespace)
    if (this.radarToneInterval !== null) { clearTimeout(this.radarToneInterval); this.radarToneInterval = null }
    if (this.radarToneOsc)  { try { this.radarToneOsc.stop()  } catch { /* */ }; this.radarToneOsc  = null }
    if (this.radarLockSrc)  { try { this.radarLockSrc.stop()  } catch { /* */ }; this.radarLockSrc  = null }
  }

  private noteCountermeasureRelease(type: 'chaff' | 'flare'): void {
    const nowMs = performance.now()
    const quietMs = nowMs - this.lastCountermeasureReleaseMs[type]
    this.lastCountermeasureReleaseMs[type] = nowMs
    if (quietMs < CM_CALLOUT_BURST_GAP_MS) return
    if (this.countermeasureCalloutPlaying === type || this.countermeasureCalloutQueue.includes(type)) return
    this.countermeasureCalloutQueue.push(type)
    this.pumpCountermeasureCalloutQueue()
  }

  private pumpCountermeasureCalloutQueue(): void {
    if (this.countermeasureCalloutBusy || this.countermeasureCalloutQueue.length === 0) return

    this.countermeasureCalloutBusy = true
    const type = this.countermeasureCalloutQueue.shift()!
    this.countermeasureCalloutPlaying = type
    const durationSec = this.playCountermeasureCallout(type)

    if (this.countermeasureCalloutTimer !== null) clearTimeout(this.countermeasureCalloutTimer)
    this.countermeasureCalloutTimer = setTimeout(() => {
      this.countermeasureCalloutTimer = null
      this.countermeasureCalloutBusy = false
      this.countermeasureCalloutPlaying = null
      this.pumpCountermeasureCalloutQueue()
    }, durationSec * 1000 + 80)
  }

  private playCountermeasureCallout(type: 'chaff' | 'flare', gainVal = 0.7): number {
    const key = type
    const fallback = type === 'chaff' ? 'Chaff' : 'Flares'
    if (!this.playOnce(key, gainVal)) this.speak(fallback)
    return this.buffers.get(key)?.duration ?? 0.45
  }

  // Speech synthesis is not routed through masterGain and cannot be attenuated
  // by it, so the volume has to be stamped onto each utterance instead.
  private speak(text: string, warning = false): void {
    if (warning) this.onCaption?.(text.toUpperCase(), 3)
    if (this.masterVolumeValue <= 0) return
    const utt  = new SpeechSynthesisUtterance(text)
    utt.rate   = 1.2
    utt.pitch  = 0.9
    utt.volume = this.masterVolumeValue * (warning ? preferences.warnings : preferences.radio) / 100
    speechSynthesis.speak(utt)
  }

  /** A warning cuts off whatever is being said instead of queueing behind it. */
  private speakUrgent(text: string): void {
    speechSynthesis.cancel()
    this.speak(text, true)
  }

  /** Public AWACS-style callout — slightly slower / lower pitch than the in-cockpit speak(). */
  speakUtterance(text: string, opts: { rate?: number; pitch?: number } = {}): void {
    if (this.masterVolumeValue <= 0) return
    const utt  = new SpeechSynthesisUtterance(text)
    utt.rate   = opts.rate ?? 1.05
    utt.pitch  = opts.pitch ?? 1.05
    utt.volume = this.masterVolumeValue * preferences.radio / 100
    speechSynthesis.speak(utt)
  }
}

function dist3(a: [number,number,number], b: [number,number,number]): number {
  return Math.sqrt((a[0]-b[0])**2 + (a[1]-b[1])**2 + (a[2]-b[2])**2)
}

/** `center` ± up to `spread`, so repeated one-shots are not carbon copies. */
function jitter(center: number, spread: number): number {
  return center + (Math.random() * 2 - 1) * spread
}

function clamp01(value: number): number {
  return Math.max(0, Math.min(1, value))
}
