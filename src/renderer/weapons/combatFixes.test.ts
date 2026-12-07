/**
 * Combat suite: gunsight, missile ranges, seeker targeting, weapon selection,
 * helmet sight and chase camera.
 */
import { describe, expect, it, vi } from 'vitest'
import * as THREE from 'three'
import { PlayerAircraft } from '../entities/PlayerAircraft'
import { MissileSystem } from './MissileSystem'
import { GunSight } from './GunSight'
import { kinematicRangeM, MIN_CONTROL_SPEED_MS } from './MissileKinematics'
import { MISSILE_SPECS, getStoreDragPenalty } from '../data/weapons/catalog'
import { F16C } from '../data/aircraft/f16c'
import { neutralControls } from '../input/neutralControls'
import { dragCoefficient, stepProjectile } from '../physics/Ballistics'
import { computeLARInfo, recommendedLoftDeg } from '../ui/HUDElements/TargetingComputer'
import { ChaseFrame } from '../camera/ChaseFrame'
import { CockpitCamera } from '../camera/CockpitCamera'
import { nedQuatToThree, nedToThree } from '../utils/MathUtils'
import type { Vec3 } from '../types/common'
import type { LoadedStore } from '../types/weapons'
import type { AircraftState } from '../types/aircraft'

const DT = 1 / 60

function store(weaponId: string, n = 0): LoadedStore {
  const spec = MISSILE_SPECS[weaponId]
  return {
    hardpointId: F16C.hardpoints[n]!.id,
    weaponId,
    category: spec?.category ?? 'BOMB',
    massKg: spec?.massKg ?? 227,
    dragPenalty: spec ? getStoreDragPenalty(spec) : 0.0025,
    remainingRounds: 1,
  }
}

function jet(stores: LoadedStore[] = [], id?: string): PlayerAircraft {
  const a = new PlayerAircraft(F16C, stores, new THREE.Scene(), true, false)
  a.state.loadedStores = stores
  if (id) Object.defineProperty(a, 'entityId', { value: id })
  return a
}

function banditAt(position: Vec3, velocity: Vec3 = [250, 0, 0]): PlayerAircraft {
  const b = jet([], 'bandit')
  b.state.positionNED = position
  b.state.velocityNED = velocity
  return b
}

function place(a: PlayerAircraft): AircraftState {
  a.state.positionNED = [0, 0, -5000]
  a.state.velocityNED = [250, 0, 0]
  a.state.attitudeQuat = [1, 0, 0, 0]
  return a.state
}

describe('gunsight', () => {
  const gun = F16C.gunSpec!

  /** Closest pass of a round aimed at the pipper, against a target in a level turn. */
  function missDistance(rangeM: number, turnG: number): number {
    const own = place(jet())
    const sight = new GunSight()
    const speed = 250
    const omega = (turnG * 9.81) / speed
    const at = (t: number): { p: Vec3; v: Vec3 } => ({
      p: [rangeM + (speed / omega) * Math.sin(omega * t), (speed / omega) * (1 - Math.cos(omega * t)), -5000],
      v: [speed * Math.cos(omega * t), speed * Math.sin(omega * t), 0],
    })
    const bandit = banditAt(at(-0.5).p, at(-0.5).v)
    for (let t = -0.5; t <= 1e-9; t += DT) {
      bandit.state.positionNED = at(t).p
      bandit.state.velocityNED = at(t).v
      sight.update(DT, own, [bandit], gun, null, null)
    }

    const aim = sight.solution!.aimPointNED
    const d: Vec3 = [aim[0], aim[1], aim[2] + 5000]
    const len = Math.hypot(...d)
    let p: Vec3 = [0, 0, -5000]
    let v: Vec3 = [250 + (d[0] / len) * gun.muzzleVelocityMS, (d[1] / len) * gun.muzzleVelocityMS, (d[2] / len) * gun.muzzleVelocityMS]
    let best = Infinity
    for (let t = 0; t < 3; t += 1 / 600) {
      const next = stepProjectile(p, v, dragCoefficient(gun), 1 / 600)
      p = next.positionNED
      v = next.velocityNED
      const tp = at(t).p
      best = Math.min(best, Math.hypot(p[0] - tp[0], p[1] - tp[1], p[2] - tp[2]))
    }
    return best
  }

  it.each([[400, 3], [600, 5], [900, 5]])('hits a target at %i m turning %i g', (rangeM, g) => {
    expect(missDistance(rangeM, g)).toBeLessThan(5)
  })

  it('shows a pipper for a close bandit ahead without any radar lock', () => {
    const own = place(jet())
    const sight = new GunSight()
    sight.update(DT, own, [banditAt([600, 0, -5000])], gun, null, null)
    expect(sight.solution?.tier).toBe('PK')
  })

  it('shows nothing for a bandit behind', () => {
    const own = place(jet())
    const sight = new GunSight()
    sight.update(DT, own, [banditAt([-600, 0, -5000])], gun, null, 'bandit')
    expect(sight.solution).toBeNull()
  })
})

describe('missile ranges', () => {
  function reaches(id: string, rangeM: number, targetNorthMS: number): boolean {
    const own = place(jet())
    const target = banditAt([rangeM, 0, -5000], [targetNorthMS, 0, 0])
    target.state.attitudeQuat = targetNorthMS < 0 ? [0, 0, 0, 1] : [1, 0, 0, 0]
    const ms = new MissileSystem(new THREE.Scene())
    let hit = false
    ms.setOnTargetHit(() => { hit = true })
    const pos = () => [...target.state.positionNED] as Vec3
    ms.launch(id, own, 'bandit', 'player', pos(), [...target.state.velocityNED] as Vec3)
    while (ms.getMissiles().length > 0) {
      target.state.positionNED = [target.state.positionNED[0] + targetNorthMS * DT, 0, -5000]
      ms.update(DT, own, [target], undefined, pos(), [...target.state.velocityNED] as Vec3, [], 'bandit')
    }
    return hit
  }

  for (const id of ['aim9x', 'r73', 'aim120b', 'r77', 'aim260']) {
    for (const [aspect, v] of [['head-on', -250], ['tail-chase', 250]] as const) {
      it(`${id} ${aspect}: the displayed maximum range is reachable and not far short`, () => {
        const rMax = kinematicRangeM(MISSILE_SPECS[id]!, 5000, 250, -v)
        expect(reaches(id, rMax * 0.9, v)).toBe(true)
        expect(reaches(id, rMax * 1.3, v)).toBe(false)
      }, 30_000)
    }
  }

  it('shows a no-escape range shorter than the maximum', () => {
    const lar = computeLARInfo(MISSILE_SPECS.aim120b!, place(jet()), banditAt([20_000, 0, -5000], [-250, 0, 0]).state)!
    expect(lar.rNeM).toBeLessThan(lar.rMaxM * 0.7)
  })

  it('removes a spent missile once it is too slow to intercept', () => {
    const own = place(jet())
    const ms = new MissileSystem(new THREE.Scene())
    ms.launch('aim9x', own, 'nobody', 'player', [200_000, 0, -5000], [0, 0, 0])
    const m = ms.getMissiles()[0]!
    m.velocityNED = [MIN_CONTROL_SPEED_MS - 10, 0, 0]
    ms.update(DT, own, [])
    expect(ms.getMissiles()).toHaveLength(1)   // slow off the rail while the motor burns

    m.ageSec = MISSILE_SPECS.aim9x!.burnTimeSec + 1
    m.velocityNED = [MIN_CONTROL_SPEED_MS - 10, 0, 0]
    ms.update(DT, own, [])
    expect(ms.getMissiles()).toHaveLength(0)
  })

  it('cues a loft only for long radar-missile shots', () => {
    const arh = MISSILE_SPECS.aim120b!
    expect(recommendedLoftDeg(arh, 20_000, 50_000)).toBe(0)
    expect(recommendedLoftDeg(arh, 45_000, 50_000)).toBe(30)
    expect(recommendedLoftDeg(MISSILE_SPECS.aim9x!, 30_000, 35_000)).toBe(0)
  })
})

describe('heat-seeker targeting', () => {
  const fire = (shooter: PlayerAircraft, enemies: PlayerAircraft[]) =>
    shooter.update(DT, neutralControls({ throttle: 0.8, fireMissile: true }), enemies)

  it('refuses to fire at a bandit behind', () => {
    const shooter = jet([store('aim9x')])
    place(shooter)
    fire(shooter, [banditAt([-3000, 0, -5000])])
    expect(shooter.missiles.getMissiles()).toHaveLength(0)
    expect(shooter.weaponInhibitRemainSec).toBeGreaterThan(0)
  })

  it('takes a bandit near the nose', () => {
    const shooter = jet([store('aim9x')])
    place(shooter)
    fire(shooter, [banditAt([3000, 300, -5000])])
    expect(shooter.missiles.getMissiles()[0]?.targetEntityId).toBe('bandit')
  })
})

describe('helmet sight', () => {
  it('designates the bandit the pilot looks at, and nothing when disabled', () => {
    const own = jet()
    place(own)
    const bandit = banditAt([0, 3000, -5000])   // due right
    own.hms.setHeadDir(90, 0)
    own.hms.update(own.state, [bandit])
    expect(own.hms.state.lockedEntityId).toBe('bandit')
    own.hms.state.enabled = false
    own.hms.update(own.state, [bandit])
    expect(own.hms.state.lockedEntityId).toBeNull()
  })

  it('padlock turns the cockpit view toward a bandit on the right', () => {
    vi.stubGlobal('window', { addEventListener: () => {}, removeEventListener: () => {} })
    const own = jet()
    place(own)
    const cockpit = new CockpitCamera()
    const camera = new THREE.PerspectiveCamera()
    cockpit.setPadlockDirBody([1000, 1000, 0])
    cockpit.update(camera, own, 10)
    const looking = new THREE.Vector3(0, 0, -1).applyQuaternion(camera.quaternion)
    const right = new THREE.Vector3(1, 0, 0).applyQuaternion(nedQuatToThree(own.state.attitudeQuat))
    expect(looking.dot(right)).toBeGreaterThan(0.5)
    // The angle the helmet sight is fed must mean the same thing: positive is right.
    expect(cockpit.getHeadAzDeg()).toBeCloseTo(45, 0)
    vi.unstubAllGlobals()
  })
})

describe('weapon selector', () => {
  const loaded = () => jet([store('aim9x', 0), store('aim120b', 1), store('mk82', 2)])

  it('cycles air-to-air weapons and the gun, in both directions', () => {
    const a = loaded()
    const seen = [a.getSelectedWeaponName()]
    for (let i = 0; i < 3; i++) { a.cycleWeapon(); seen.push(a.getSelectedWeaponName()) }
    expect(seen).toEqual(['AIM9X', 'AIM120B', 'GUN', 'AIM9X'])
    a.cycleWeapon(-1)
    expect(a.getSelectedWeaponName()).toBe('GUN')
  })

  it('offers only ground stores in ground search', () => {
    const a = loaded()
    a.radar.toggleAirGround()
    expect(a.getSelectedWeaponName()).toBe('MK82')
    a.radar.toggleAirGround()
    expect(a.getSelectedWeaponName()).toBe('AIM9X')
  })
})

describe('chase camera', () => {
  it('sits behind the aircraft on any heading', () => {
    for (const nose of [[1, 0, 0], [0, 1, 0], [-1, 0, 0], [0, -1, 0]] as Vec3[]) {
      const frame = new ChaseFrame()
      frame.update(nedToThree(nose), DT)
      const offset = frame.offset(0, 0.3, 30)
      expect(offset.dot(nedToThree(nose))).toBeLessThan(-25)
      expect(offset.y).toBeGreaterThan(0)
    }
  })

  it('goes through a full loop without snapping', () => {
    const frame = new ChaseFrame()
    let prev: THREE.Vector3 | null = null
    for (let a = 0; a <= Math.PI * 2; a += 0.01) {
      frame.update(new THREE.Vector3(0, Math.sin(a), -Math.cos(a)), DT)
      const offset = frame.offset(0, 0.3, 30)
      if (prev) expect(offset.distanceTo(prev)).toBeLessThan(2)
      prev = offset
    }
  })
})
