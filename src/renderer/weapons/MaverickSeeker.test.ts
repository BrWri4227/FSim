import { Scene } from 'three'
import { describe, expect, it } from 'vitest'
import { GroundTarget } from '../entities/GroundTarget'
import { PlayerAircraft } from '../entities/PlayerAircraft'
import { A10C } from '../data/aircraft/a10c'
import { F16C } from '../data/aircraft/f16c'
import { stationStore } from '../data/weapons/stationLoadout'
import { T90 } from '../data/groundTargets/catalog'
import { getLoadoutStore } from '../data/weapons/groundStores'
import { getTerrainHeightAtNED } from '../scene/TerrainHeight'
import { neutralControls } from '../input/neutralControls'
import { computeAttackCues } from '../ui/HUDElements/AttackCues'
import { hasMissileModel, missileModelRadius } from './MissileModels'
import { acquireBoresightGroundTarget } from './AirToGroundRelease'
import { resolveMaverickSeeker } from './MaverickSeeker'
import { maverickRounds } from '../cockpit/MFDPages/MaverickPage'

const vehicle = { state: { destroyed: false } } as GroundTarget

describe('game seeker state', () => {
  it('prefers a tracked game vehicle and otherwise uses the forward game marker', () => {
    expect(resolveMaverickSeeker({
      weaponId: 'agm65d', night: false, boresight: null, podTrack: vehicle, usePodView: true,
      code: 1688, matchesMark: () => false,
    })).toMatchObject({ source: 'POD', target: vehicle, text: 'LOCK' })
    expect(resolveMaverickSeeker({
      weaponId: 'agm65d', night: false, boresight: vehicle, podTrack: null, usePodView: false,
      code: 1688, matchesMark: () => false,
    })).toMatchObject({ source: 'BORESIGHT', target: vehicle, text: 'LOCK' })
  })

  it('keeps the pod view for a point track without accepting a forward vehicle', () => {
    expect(resolveMaverickSeeker({
      weaponId: 'agm65d', night: false, boresight: vehicle, podTrack: null, usePodView: true,
      code: 1688, matchesMark: () => false,
    })).toMatchObject({ source: 'POD', target: null, text: 'NO LOCK' })
  })
})

function sortie(weaponId: string) {
  const scene = new Scene()
  const storeInfo = getLoadoutStore(weaponId)!
  const store = {
    hardpointId: 'W3', weaponId, category: storeInfo.category, massKg: storeInfo.massKg,
    dragPenalty: storeInfo.dragPenalty, remainingRounds: 1,
  }
  const player = new PlayerAircraft(A10C, [store, stationStore(A10C, 'W2', 'targeting_pod').store!], scene, true, false)
  player.cycleWeapon()
  const marker = new GroundTarget(T90, scene, [9500, 0, 0], 0, 'game-marker')
  marker.state.positionNED = [9500, 0, 0]
  const step = (fireMissile: boolean, groundTargets = [marker]) => {
    player.update(1 / 60, neutralControls({ fireMissile, throttle: 0.75 }), [], undefined, groundTargets)
  }
  const rounds = () => player.state.loadedStores[0]!.remainingRounds
  return { player, marker, step, rounds }
}

describe('A-10 game release and HUD', () => {
  it('keeps the TV store at night and launches it after a daylight check', () => {
    const { player, marker, step, rounds } = sortie('agm65h')
    player.maverickNight = true
    step(true)
    expect(rounds()).toBe(1)
    expect(player.missiles.getMissiles()).toHaveLength(0)
    expect(computeAttackCues(player, () => 0).status).toContainEqual({ text: 'NEEDS DAYLIGHT', amber: true })

    player.maverickNight = false
    step(false)
    expect(player.getMaverickSeeker()?.text).toBe('LOCK')
    step(true)
    expect(rounds()).toBe(0)
    expect(player.missiles.getMissiles().map(m => m.targetEntityId)).toEqual([marker.entityId])
  })

  it('shows the selected code on mismatch, recovers on a match and loses it when the marker disappears', () => {
    const { player, marker, step, rounds } = sortie('agm65e')
    const code = player.targetingPod.state.laserCode
    const positionNED = marker.state.positionNED
    player.marks.set('game-mark', { code: code - 1, positionNED })
    step(true)
    expect(rounds()).toBe(1)
    expect(computeAttackCues(player, () => 0).status).toContainEqual({ text: `NO SPOT ${code}`, amber: true })

    player.marks.set('game-mark', { code, positionNED })
    step(false)
    expect(player.getMaverickSeeker()?.text).toBe('LOCK')
    step(false, [])
    expect(player.getMaverickSeeker()?.target).toBeNull()
    step(true)
    expect(rounds()).toBe(0)
    expect(player.missiles.getMissiles()).toHaveLength(1)
  })

  it.each(['agm65d', 'agm65h', 'agm65e'])('uses the existing visual asset for %s', id => {
    expect(hasMissileModel(id)).toBe(true)
    expect(missileModelRadius(id)).toBe(missileModelRadius('agm65'))
  })

  it('uses the default visual for identifiers outside the model catalog', () => {
    expect(hasMissileModel('toString')).toBe(false)
    expect(missileModelRadius('toString')).toBe(missileModelRadius('aim120b'))
  })

  it('shows the selected variant’s count separately from the overall inventory', () => {
    const stores = [
      stationStore(A10C, 'W3', 'agm65d*3').store!,
      stationStore(A10C, 'E3', 'agm65h*2').store!,
    ]
    expect(maverickRounds(stores, 'agm65h')).toBe(2)
    expect(maverickRounds(stores)).toBe(5)
  })
})

describe('a targeting pod track cues the missile', () => {
  /** On the terrain, where the pod can see it. */
  const onGround = (n: number, e: number): [number, number, number] => [n, e, -getTerrainHeightAtNED([n, e, 0])]
  const groundedSortie = (id: string) => {
    const rig = sortie(id)
    rig.marker.state.positionNED = onGround(9500, 0)
    return rig
  }

  /** Hold a ground point `offM` metres short of the marker. */
  const holdPoint = (rig: ReturnType<typeof sortie>, offM: number) => {
    const pod = rig.player.targetingPod
    pod.toggle()
    const [n, e, d] = rig.marker.state.positionNED
    pod.snap({ ...rig.player.podSight([rig.marker]), cueNED: [n - offM, e, d] })
    expect(pod.state.track?.kind).toBe('POINT')
  }

  it.each(['agm65d', 'agm65h', 'agm65e'])('locks and launches %s on a vehicle beside a held ground point', id => {
    const rig = groundedSortie(id)
    holdPoint(rig, 12)
    if (id === 'agm65e') rig.player.targetingPod.toggleLaser()
    rig.step(false)
    expect(rig.player.getMaverickSeeker()).toMatchObject({ source: 'POD', text: 'LOCK', target: rig.marker })
    rig.step(true)
    expect(rig.rounds()).toBe(0)
    expect(rig.player.missiles.getMissiles().map(m => m.targetEntityId)).toEqual([rig.marker.entityId])
  })

  it('still refuses a ground point with no vehicle near it', () => {
    const rig = groundedSortie('agm65d')
    holdPoint(rig, 200)
    rig.step(true)
    expect(rig.player.getMaverickSeeker()?.text).toBe('NO LOCK')
    expect(rig.rounds()).toBe(1)
  })

  it('keeps the laser variant locked while a lased vehicle drives', () => {
    const rig = groundedSortie('agm65e')
    const pod = rig.player.targetingPod
    pod.toggle()
    pod.lockEntity(rig.marker.entityId, [rig.marker])
    pod.toggleLaser()
    rig.step(false)
    // Vehicles move after the player each tick, so the spot trails by one step.
    rig.marker.state.positionNED = onGround(9500.3, 0)
    expect(rig.player.getMaverickSeeker()?.text).toBe('LOCK')
  })

  it('takes the pod track over a nearer vehicle on a jet other than the A-10', () => {
    const scene = new Scene()
    const player = new PlayerAircraft(F16C, [stationStore(F16C, 'W3', 'agm65').store!], scene, true, false)
    const near = new GroundTarget(T90, scene, [9200, 0, 0], 0, 'near')
    const far = new GroundTarget(T90, scene, [9500, 300, 0], 0, 'far')
    near.state.positionNED = onGround(9200, 0)
    far.state.positionNED = onGround(9500, 300)
    expect(acquireBoresightGroundTarget(player.state, [near, far])).toBe(near)
    while (player.getSelectedWeaponName() !== 'AGM65') player.cycleWeapon()
    player.targetingPod.toggle()
    player.targetingPod.lockEntity('far', [near, far])
    player.update(1 / 60, neutralControls({ fireMissile: true, throttle: 0.75 }), [], undefined, [near, far])
    expect(player.missiles.getMissiles().map(m => m.targetEntityId)).toEqual([far.entityId])
  })
})
