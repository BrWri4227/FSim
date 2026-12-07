import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AudioManager } from './AudioManager'

/** Enough of Web Audio for AudioManager to run with no files loaded. */
function fakeNode(): unknown {
  const param = { value: 0, setTargetAtTime: () => {}, setValueAtTime: () => {} }
  return {
    gain: { ...param }, frequency: { ...param }, Q: { ...param }, type: '',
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
    createBiquadFilter = fakeNode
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
    state: { throttle: 0.5, mach: 0.8, fuelKg: 3000, alphaDeg: 2, gCurrent: 1, altitudeM: 5000, vviMps: 0, onGround: false },
    damage: { engineFailed: false, onFire: false },
    spec: { mass: { fuelCapacityKg: 3000 }, maxAoADeg: 25, maxGPositive: 9, gunSpec: null },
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
  it('calls every new missile, cutting off other speech', () => {
    const audio = new AudioManager()
    audio.update(player())
    audio.update(player())   // a second launch while the first is still inbound
    expect(spoken).toEqual(['Missile launch', 'Missile launch'])
    expect(cancels).toBe(2)
    audio.setRWRMode(null)
  })

  it('sounds once for a new lock and once for a refused launch', () => {
    const audio = new AudioManager()
    const play = vi.spyOn(audio, 'play')
    const locked = player({ radar: { getSttTargetId: () => 'bandit' }, weaponInhibitRemainSec: 1.6 })
    audio.update(locked)
    audio.update(locked)
    expect(play.mock.calls.map(c => c[0])).toEqual(['LOCK_ACQUIRED', 'LAUNCH_REFUSED'])
    audio.setRWRMode(null)
  })

  it('does not repeat "Shoot" while the launch solution flickers', () => {
    const audio = new AudioManager()
    audio.play('SHOOT')
    audio.play('SHOOT')
    expect(spoken).toEqual(['Shoot'])
  })
})
