import { describe, expect, it, vi } from 'vitest'
import { WEAPON_BAYS } from '../data/weaponBays'
import { BAY_CLOSE_SEC, BAY_HOLD_SEC, BAY_OPEN_SEC, WeaponBayDoors } from './WeaponBayDoors'

const DT = 1 / 60
const run = (d: WeaponBayDoors, sec: number) => { for (let t = 0; t < sec - 1e-9; t += DT) d.step(DT) }

describe('weapon bay doors', () => {
  it('fires a pylon station at once', () => {
    const doors = new WeaponBayDoors(WEAPON_BAYS.f22!), fire = vi.fn()
    doors.request('W1', fire)
    expect(fire).toHaveBeenCalledOnce()
    expect(doors.openMask).toBe(0)
  })

  it('opens only the bay in use, and fires once it is open', () => {
    const doors = new WeaponBayDoors(WEAPON_BAYS.f22!), fire = vi.fn()
    doors.request('MB1', fire)
    run(doors, BAY_OPEN_SEC - 0.05)
    expect(fire).not.toHaveBeenCalled()
    expect(doors.isPending('MB1')).toBe(true)
    run(doors, 0.1)
    expect(fire).toHaveBeenCalledOnce()
    expect(doors.isPending('MB1')).toBe(false)
    expect(doors.openFractions).toEqual([1, 0, 0])
  })

  it('keeps the doors open through a salvo, then shuts them', () => {
    const doors = new WeaponBayDoors(WEAPON_BAYS.f22!), second = vi.fn()
    doors.request('MB1', () => {})
    run(doors, BAY_OPEN_SEC + 0.5)
    doors.request('MB2', second)
    run(doors, DT)
    expect(second).toHaveBeenCalledOnce()
    run(doors, BAY_HOLD_SEC - 0.1)
    expect(doors.openFractions[0]).toBe(1)
    run(doors, 0.2 + BAY_CLOSE_SEC)
    expect(doors.openFractions[0]).toBe(0)
  })

  it('swings out only the rail being fired', () => {
    const doors = new WeaponBayDoors(WEAPON_BAYS.f35a!)
    doors.request('MB-L', () => {})
    run(doors, BAY_OPEN_SEC + DT)
    expect(doors.swing('SB-L')).toEqual([0, 0, 0])
    doors.request('SB-L', () => {})
    run(doors, DT)
    expect(doors.swing('SB-L')![2]).toBeCloseTo(0.5)
    expect(doors.swing('MB-L')).toBeNull()
  })

  it('lets a peer follow doors and rails from the mask', () => {
    const own = new WeaponBayDoors(WEAPON_BAYS.f22!), peer = new WeaponBayDoors(WEAPON_BAYS.f22!)
    own.request('SB-R', () => {})
    peer.follow(own.openMask)
    run(peer, BAY_OPEN_SEC + 3)
    expect(peer.openFractions).toEqual([0, 0, 1])
    expect(peer.swing('SB-R')![1]).toBeCloseTo(0.42)
    peer.follow(0)
    run(peer, BAY_CLOSE_SEC + DT)
    expect(peer.openFractions[2]).toBe(0)
  })

  it('reset drops a waiting shot', () => {
    const doors = new WeaponBayDoors(WEAPON_BAYS.su57!), fire = vi.fn()
    doors.request('MB-L', fire)
    doors.reset()
    run(doors, 1)
    expect(fire).not.toHaveBeenCalled()
  })
})
