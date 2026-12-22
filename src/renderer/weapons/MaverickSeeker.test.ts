import { Scene } from 'three'
import { describe, expect, it } from 'vitest'
import { GroundTarget } from '../entities/GroundTarget'
import { PlayerAircraft } from '../entities/PlayerAircraft'
import { A10C } from '../data/aircraft/a10c'
import { stationStore } from '../data/weapons/stationLoadout'
import { T90 } from '../data/groundTargets/catalog'
import { getLoadoutStore } from '../data/weapons/groundStores'
import { neutralControls } from '../input/neutralControls'
import { computeAttackCues } from '../ui/HUDElements/AttackCues'
import { hasMissileModel, missileModelRadius } from './MissileModels'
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
