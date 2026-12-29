import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AudioManager } from './AudioManager'

/** Enough of Web Audio for AudioManager to run with no files loaded. */
function fakeNode(): unknown {
  const param = () => ({
    value: 0, setTargetAtTime: () => {}, setValueAtTime: () => {},
    exponentialRampToValueAtTime: () => {}, linearRampToValueAtTime: () => {},
    cancelScheduledValues: () => {},
  })
  return {
    gain: param(), frequency: param(), Q: param(), playbackRate: param(), pan: param(),
    threshold: param(), knee: param(), ratio: param(), attack: param(), release: param(),
    type: '', loop: false, buffer: null,
    connect: () => {}, start: () => {}, stop: () => {},
  }
}

let spoken: string[]
let cancels: number

beforeEach(() => {
  spoken = []
  cancels = 0
  vi.stubGlobal('AudioContext', class {
    state = 'running'
    currentTime = 0
    destination = {}
    createGain = fakeNode
    createOscillator = fakeNode
    sampleRate = 8000
    createBiquadFilter = fakeNode
    createBufferSource = fakeNode
    createDynamicsCompressor = fakeNode
    createStereoPanner = fakeNode
    createBuffer = (_c: number, n: number) => ({ duration: n / 8000, getChannelData: () => new Float32Array(n) })
  })
  vi.stubGlobal('SpeechSynthesisUtterance', class { constructor(public text: string) {} })
  vi.stubGlobal('speechSynthesis', {
    speak: (u: { text: string }) => spoken.push(u.text),
    cancel: () => { cancels++ },
  })
})
afterEach(() => vi.unstubAllGlobals())

function player(over: Record<string, unknown> = {}) {
  return {
    state: {
      throttle: 0.5, mach: 0.8, fuelKg: 3000, alphaDeg: 2, gCurrent: 1, altitudeM: 5000, vviMps: 0,
      onGround: false, iasKts: 400, gearDown: false, speedBrake: false, ejected: false,
    },
    damage: { engineFailed: false, onFire: false },
    spec: {
      id: 'f16c', mass: { fuelCapacityKg: 3000 }, maxAoADeg: 25, maxGPositive: 9, gunSpec: null,
      engine: { idleThrustN: 5000, maxThrustDryN: 76300, maxThrustWetN: 129000 },
    },
    getEngineThrustN: () => 40000,
    gun: { getRoundsRemaining: () => 0 },
    cmds: { flareCount: 30, chaffCount: 30 },
    radar: { getSttTargetId: () => null },
    rwr: { state: { threats: [{ type: 'MISSILE', entityId: 'm1', priority: 5 }], hasMissileLaunch: true } },
    weaponInhibitRemainSec: 0,
    getSelectedWeaponName: () => 'GUN',
    ...over,
  } as never
}

describe('combat audio', () => {
  it('loops the GAU-8 recording and plays its own release on trigger-up', () => {
    const audio = new AudioManager()
    const playback = audio as unknown as {
      startLoop(key: string, gain: number, loopStartSec?: number): [unknown, unknown] | null
      playOnce(key: string, gain: number): void
    }
    const loop = vi.spyOn(playback, 'startLoop').mockReturnValue([fakeNode(), fakeNode()])
    const once = vi.spyOn(playback, 'playOnce')
    const a10 = player({
      spec: {
        id: 'a10c', mass: { fuelCapacityKg: 3000 }, maxAoADeg: 25, maxGPositive: 9,
        gunSpec: { id: 'gau8', rateOfFireRPM: 3900 },
        engine: { idleThrustN: 5000, maxThrustDryN: 40000, maxThrustWetN: 40000 },
      },
      gun: { getRoundsRemaining: () => 100 },
    })

    audio.update(a10, { fireGun: true } as never)
    audio.update(a10, { fireGun: true } as never)
    audio.update(a10, { fireGun: false } as never)

    expect(loop.mock.calls.filter(([key]) => key.startsWith('gun_'))).toEqual([['gun_gau8', 0.9, 30_768 / 44_100]])
    expect(once).toHaveBeenCalledWith('gun_gau8_tail', 0.9)
  })

  it.each([
    ['20mm', 'm61a1', 6000, 0.32],
    ['30mm', 'gsh301', 1800, 0.5],
  ])('lets the %s round in progress finish before the release sound', (sound, id, rateOfFireRPM, gain) => {
    const audio = new AudioManager()
    const playback = audio as unknown as {
      ctx: { currentTime: number }
      startLoop(...args: unknown[]): [unknown, unknown] | null
      playOnce(key: string, opts: { gain: number, delaySec: number }): void
    }
    const src = fakeNode() as { stop(at: number): void }
    const stop = vi.spyOn(src, 'stop')
    const loop = vi.spyOn(playback, 'startLoop').mockReturnValue([src, fakeNode()])
    const once = vi.spyOn(playback, 'playOnce')
    const jet = player({
      spec: {
        id: 'jet', mass: { fuelCapacityKg: 3000 }, maxAoADeg: 25, maxGPositive: 9,
        gunSpec: { id, rateOfFireRPM },
        engine: { idleThrustN: 5000, maxThrustDryN: 76300, maxThrustWetN: 129000 },
      },
      gun: { getRoundsRemaining: () => 100 },
    })
    const rate = rateOfFireRPM / 60

    audio.update(jet, { fireGun: true } as never)
    playback.ctx.currentTime = 1.005
    audio.update(jet, { fireGun: false } as never)

    const start = loop.mock.calls.find(([key]) => key === `gun_${sound}`)!
    expect((start[3] as number) * rate).toBeCloseTo(Math.round((start[3] as number) * rate), 6)
    const [, tail] = once.mock.calls.find(([key]) => key === `gun_${sound}_tail`)!
    expect(tail.gain).toBeCloseTo(gain)
    expect(tail.delaySec).toBeGreaterThan(0)
    expect(tail.delaySec).toBeLessThanOrEqual(1 / rate)
    expect(stop).toHaveBeenCalledWith(1.005 + tail.delaySec + 0.01)
    if (sound === '30mm') expect((1.005 + tail.delaySec) * rate).toBeCloseTo(31, 6)
  })

  it('muffles the fighter cannon in the cockpit only', () => {
    const audio = new AudioManager()
    const { gunLowpass, gunShelf } = audio as unknown as Record<'gunLowpass' | 'gunShelf', BiquadFilterNode>
    const inside = gunLowpass.frequency.value
    expect(gunShelf.gain.value).toBeGreaterThan(0)
    audio.setCockpitView(false)
    expect(gunLowpass.frequency.value).toBeGreaterThan(inside * 3)
    expect(gunShelf.gain.value).toBe(0)
  })

  it('calls every new missile, cutting off other speech', () => {
    const audio = new AudioManager()
    audio.update(player())
    audio.update(player())   // a second launch while the first is still inbound
    expect(spoken).toEqual(['Missile launch', 'Missile launch'])
    expect(cancels).toBe(2)
    audio.setRWRMode(null)
  })

  // The refused-launch sound is played by combatFeedback on the LAUNCH_REFUSED
  // event (see combatFeedback.test.ts); a rising inhibit timer alone is silent here.
  it('sounds once for a new lock', () => {
    const audio = new AudioManager()
    const play = vi.spyOn(audio, 'play')
    const locked = player({ radar: { getSttTargetId: () => 'bandit' }, weaponInhibitRemainSec: 1.6 })
    audio.update(locked)
    audio.update(locked)
    expect(play.mock.calls.map(c => c[0])).toEqual(['LOCK_ACQUIRED'])
    audio.setRWRMode(null)
  })

  it('confirms a kill with a tone, leaving the words to the radio', () => {
    const audio = new AudioManager()
    const tone = vi.spyOn(audio as unknown as { playTone: () => void }, 'playTone')
    audio.play('KILL_CONFIRMED')
    expect(tone).toHaveBeenCalled()
    expect(spoken).toEqual([])
  })

  it('does not repeat "Shoot" while the launch solution flickers', () => {
    const audio = new AudioManager()
    audio.play('SHOOT')
    audio.play('SHOOT')
    expect(spoken).toEqual(['Shoot'])
  })
})

describe('countermeasure callouts', () => {
  afterEach(() => vi.useRealTimers())

  it('calls once per burst, not once per release', () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] })
    const audio = new AudioManager()
    const quiet = { rwr: { state: { threats: [], hasMissileLaunch: false } } }
    let flares = 60, chaff = 60
    const frame = () => audio.update(player({ ...quiet, cmds: { flareCount: flares, chaffCount: chaff } }))
    frame()
    // Both keys held for 3 s: a release every 0.25 s, far faster than the clip.
    for (let i = 0; i < 12; i++) {
      flares -= 2; chaff -= 1
      frame()
      vi.advanceTimersByTime(250)
    }
    vi.advanceTimersByTime(3000)
    expect(spoken).toEqual(['Chaff', 'Flares'])
    // A fresh press after a pause is a new burst.
    flares -= 2
    frame()
    vi.advanceTimersByTime(1000)
    expect(spoken).toEqual(['Chaff', 'Flares', 'Flares'])
    audio.dispose()
  })
})

describe('explosion audio', () => {
  it('drops blasts beyond audible range and caps simultaneous voices', () => {
    const audio = new AudioManager()
    const thumps = vi.spyOn(audio as unknown as { subThump: (g: number, d: number) => void }, 'subThump')
    audio.playExplosionAt(20000)
    expect(thumps).not.toHaveBeenCalled()
    for (let i = 0; i < 10; i++) audio.playExplosionAt(100)
    expect(thumps).toHaveBeenCalledTimes(6)
  })

  it('keeps a long, distant GAU-8 burst sounding to its last round', () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] })
    const audio = new AudioManager()
    const strikes = vi.spyOn(audio as unknown as { synthWhoosh: () => void }, 'synthWhoosh')
    const second = () => { for (let i = 0; i < 60; i++) { audio.playExplosionAt(1200, 'heavyCannon', 'soil'); vi.advanceTimersByTime(1000 / 60) } }
    second()
    const first = strikes.mock.calls.length
    expect(first).toBeGreaterThan(10)
    expect(first).toBeLessThan(20)
    second()
    expect(strikes.mock.calls.length).toBeGreaterThan(first + 10)
    vi.useRealTimers()
  })
})
