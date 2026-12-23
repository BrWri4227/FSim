import { expect, it, vi } from 'vitest'
import { Scene, type Object3D } from 'three'
import { playerState } from '../../test/multiplayerClients'
import { A10C } from '../data/aircraft/a10c'
import { storesForSelection } from '../data/hardpoints/presetStores'
import { isWeaponCategory, netStores } from '../data/weapons/netStores'
import { detachStore, spendStoreRound } from '../data/weapons/racks'
import { buildStoreMesh, disposeStoreMesh } from '../scene/PlaceholderMeshes'
import type { WeaponCategory } from '../types/aircraft'
import { NetworkAircraft } from './NetworkAircraft'

it('a remote A-10C draws its airframe and flies between snapshots', () => {
  const now = vi.spyOn(performance, 'now').mockReturnValue(0)
  const jet = new NetworkAircraft(A10C, new Scene(), 'peer-a10')
  try {
    const exterior = jet.mesh.getObjectByName('A-10C Thunderbolt II Exterior')
    expect(exterior?.visible).toBe(true)
    const flaps: Object3D[] = []
    jet.mesh.traverse(part => {
      if (part.userData.controlSurface?.role === 'flap') flaps.push(part)
    })
    expect(flaps).toHaveLength(2)
    jet.applyNetworkState(playerState([0, 0, -5000]))
    jet.updateMesh(1 / 60)
    const stowed = flaps.map(flap => flap.quaternion.clone())

    now.mockReturnValue(100)
    jet.applyNetworkState(playerState([20, 0, -5000], { flaps: 2, gearDown: true }))
    now.mockReturnValue(jet.interpolationDelayMs + 50)
    jet.updateMesh(1 / 60)

    expect(jet.state.positionNED).toEqual([10, 0, -5000])
    expect(jet.state.gearPosition).toBeGreaterThan(0)
    for (const [index, flap] of flaps.entries()) {
      expect(flap.quaternion.angleTo(stowed[index]!)).toBeGreaterThan(0)
    }
  } finally {
    now.mockRestore()
    jet.dispose()
  }
})

it('rocket pods and bombs hang on a remote jet and disappear when spent', () => {
  const jet = new NetworkAircraft(A10C, new Scene(), 'peer-a10')
  try {
    const stores = storesForSelection(A10C, { W1: 'aim9x', W3: 'agm65d', W4: 'mk82', E4: 'hydra70_he' })
    const baseline = new Set(jet.mesh.children)
    const drawnStores = () => jet.mesh.children.filter(child => child.visible && !baseline.has(child))
    const sendLoadout = () => jet.applyNetworkState(playerState([0, 0, -5000], {
      stores: [...netStores(stores), ['E1', 'future-store', 'UNKNOWN_CATEGORY']],
    }))
    sendLoadout()
    expect(drawnStores()).toHaveLength(4)
    expect(jet.state.loadedStores.map(store => store.category)).toEqual(['IR_MISSILE', 'AGM_MISSILE', 'BOMB', 'ROCKET_POD'])

    const pod = stores.find(store => store.category === 'ROCKET_POD')!
    while (pod.remainingRounds > 0) spendStoreRound(pod)
    sendLoadout()
    expect(drawnStores()).toHaveLength(4)
    expect(jet.state.loadedStores.find(store => store.category === 'ROCKET_POD')?.remainingRounds).toBe(0)

    detachStore(pod)
    sendLoadout()
    expect(drawnStores()).toHaveLength(3)
    expect(jet.state.loadedStores.some(store => store.category === 'ROCKET_POD')).toBe(false)

    spendStoreRound(stores.find(store => store.category === 'BOMB')!)
    sendLoadout()
    expect(drawnStores()).toHaveLength(2)
    expect(jet.state.loadedStores.some(store => store.category === 'BOMB')).toBe(false)
  } finally {
    jet.dispose()
  }
})

it('every weapon category can be drawn on a remote jet', () => {
  const categories = {
    IR_MISSILE: true, ARH_MISSILE: true, AGM_MISSILE: true, LGB: true, BOMB: true,
    ROCKET_POD: true, TGP_POD: true, GUN_POD: true, FUEL_TANK: true, EMPTY: true,
  } satisfies Record<WeaponCategory, true>
  for (const category of Object.keys(categories) as WeaponCategory[]) {
    expect(isWeaponCategory(category), category).toBe(true)
    const mesh = buildStoreMesh(category)
    if (category === 'EMPTY') {
      expect(mesh).toBeNull()
    } else {
      expect(mesh?.children.length, category).toBeGreaterThan(0)
    }
    if (mesh) disposeStoreMesh(mesh)
  }
  expect(isWeaponCategory('toString')).toBe(false)
})
