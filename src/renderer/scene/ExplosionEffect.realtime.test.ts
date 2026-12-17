/**
 * Regression suite for the CONCERNS.md entry "Explosions play 3-7x too fast".
 * Owning requirement: FDBK-04.
 *
 * ALREADY FIXED (Phase 1 triage), both halves:
 *  - Visual: the explosion pool is shared per THREE.Scene and is advanced only
 *    by `stepExplosionPool(scene, dt)`, called once per tick from
 *    FlightSession.tick (FlightSession.ts, `stepExplosionPool(this.sceneManager.scene, dt)`).
 *    MissileSystem.update and BombSystem.update no longer step it (see the notes
 *    in both), and `ExplosionManager.update` is `@deprecated`. The first describe
 *    block proves a missile burst lives its full configured lifetime while every
 *    weapon system still runs its per-tick update.
 *  - Audio: a detonation is heard through the single session hook
 *    (`setExplosionAudioHook`), fired once from `ExplosionManager.spawn`, never
 *    from any per-tick update. AudioManager.playExplosionAt plays it at
 *    `impactSoundParams(...).rate`, which is 1 for a close missile blast (per-family
 *    pitch, jittered +-8%, lowered slightly with distance) and does not scale
 *    with the number of weapon systems. The second describe block pins both.
 *
 * If FDBK-04 work in Phase 2 changes explosion timing on purpose, update the
 * expected lifetimes here in the same change.
 *
 * Every test builds its own scene and systems; nothing is shared between tests,
 * so results do not depend on file or test order.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import * as THREE from 'three'
import { ExplosionManager, setExplosionAudioHook, stepExplosionPool } from './ExplosionEffect'
import { MissileSystem } from '../weapons/MissileSystem'
import { BombSystem } from '../weapons/BombSystem'
import { PlayerAircraft } from '../entities/PlayerAircraft'
import { F16C } from '../data/aircraft/f16c'
import { impactSoundParams } from '../audio/ImpactSound'

const DT = 1 / 60
/** ExplosionEffect.ts `profiles.missile.life`. */
const MISSILE_BURST_LIFE_SEC = 1.15

function visibleBursts(scene: THREE.Scene): number {
  return scene.children.filter(o => o.name === 'impact-burst' && o.visible).length
}

interface Tick {
  scene: THREE.Scene
  /** One simulated tick: every weapon system updates, then the pool steps once. */
  step: () => void
}

/**
 * A scene with the player's missile and bomb systems plus two AI missile
 * systems, all sharing one explosion pool, ticked the way FlightSession.tick
 * does. `alsoDeprecatedUpdate` makes each system ALSO call the deprecated
 * per-system `ExplosionManager.update`, the old multi-stepping wiring.
 */
function tickHarness(alsoDeprecatedUpdate = false): Tick {
  const scene = new THREE.Scene()
  const own = new PlayerAircraft(F16C, [], new THREE.Scene(), true, false).state
  own.positionNED = [0, 0, -5000]
  own.velocityNED = [250, 0, 0]
  const missiles = [new MissileSystem(scene), new MissileSystem(scene), new MissileSystem(scene)]
  const bombs = new BombSystem(scene)
  const legacy = missiles.map(() => new ExplosionManager(scene))
  return {
    scene,
    step: () => {
      for (const ms of missiles) ms.update(DT, own, [])
      bombs.update(DT, [])
      if (alsoDeprecatedUpdate) for (const em of legacy) em.update(DT)
      stepExplosionPool(scene, DT)
    },
  }
}

function spawnMissileBurst(scene: THREE.Scene): void {
  new ExplosionManager(scene).spawn(new THREE.Vector3(0, 5000, 0), 'missile', 'air')
}

afterEach(() => {
  setExplosionAudioHook(null)
})

describe('explosion visuals advance once per tick (FDBK-04)', () => {
  it('a missile burst is still visible just before its lifetime and gone just after, with every system updating', () => {
    const { scene, step } = tickHarness()
    spawnMissileBurst(scene)
    expect(visibleBursts(scene)).toBe(1)

    const before = Math.floor(MISSILE_BURST_LIFE_SEC / DT) - 1 // 1.133 s
    for (let i = 0; i < before; i++) step()
    expect(visibleBursts(scene)).toBe(1)

    for (let i = 0; i < 3; i++) step() // to 1.183 s
    expect(visibleBursts(scene)).toBe(0)
  })

  // Control: same harness, with the old per-system stepping switched back on.
  // The burst must die well early, proving the harness can see multi-stepping.
  it('control: per-system stepping of the shared pool ends the burst early', () => {
    const { scene, step } = tickHarness(true)
    spawnMissileBurst(scene)
    const half = Math.floor(MISSILE_BURST_LIFE_SEC / DT / 2)
    for (let i = 0; i < half; i++) step()
    expect(visibleBursts(scene)).toBe(0)
  })

  it('empty probe: ticking with no detonation shows no bursts and throws nothing', () => {
    const { scene, step } = tickHarness()
    expect(() => {
      for (let i = 0; i < 120; i++) step()
    }).not.toThrow()
    expect(visibleBursts(scene)).toBe(0)
  })
})

describe('explosion audio plays once at real-time rate (FDBK-04)', () => {
  it('a detonation reaches the audio hook exactly once, however many systems tick', () => {
    const hook = vi.fn()
    setExplosionAudioHook(hook)
    const { scene, step } = tickHarness()
    spawnMissileBurst(scene)
    for (let i = 0; i < 120; i++) step()
    expect(hook).toHaveBeenCalledTimes(1)
    expect(hook.mock.calls[0]![1]).toBe('missile')
  })

  it('a close missile blast plays at playback rate 1', () => {
    const p = impactSoundParams(0, 'missile', 'air', false)
    expect(p).not.toBeNull()
    expect(p!.rate).toBe(1)
  })

  it('empty probe: ticking with no detonation never calls the audio hook', () => {
    const hook = vi.fn()
    setExplosionAudioHook(hook)
    const { step } = tickHarness()
    for (let i = 0; i < 120; i++) step()
    expect(hook).not.toHaveBeenCalled()
  })
})
