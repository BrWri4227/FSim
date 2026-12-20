import { expect, it, vi } from 'vitest'
import { FlightSession } from './FlightSession'
import { InputManager } from './input/InputManager'
import { AimingPicture } from './weapons/AimingPicture'

it('routes visual cycle and padlock hold through the session control path', () => {
  const inputManager = new InputManager()
  const aimingPicture = new AimingPicture()
  const requestCycle = vi.spyOn(aimingPicture, 'requestTargetCycle')
  const setPadlockHeld = vi.fn()
  const togglePadlock = vi.fn()
  const session: FlightSession = Object.assign(Object.create(FlightSession.prototype), {
    inputManager,
    player: { aimingPicture },
    cameraManager: { setPadlockHeld, togglePadlock, setLookBack: vi.fn() },
  })
  try {
    inputManager.handleKey('F4', true)
    inputManager.handleKey('F5', true)
    session['updateAimingControls']({ lookBack: false, padlockToggle: true })
    expect(togglePadlock).toHaveBeenCalledTimes(1)
    expect(setPadlockHeld).toHaveBeenLastCalledWith(true)
    expect(requestCycle).toHaveBeenCalledTimes(1)
    inputManager.releaseAllKeys()
    session['updateAimingControls']({ lookBack: false, padlockToggle: false })
    expect(setPadlockHeld).toHaveBeenLastCalledWith(false)
    expect(requestCycle).toHaveBeenCalledTimes(1)
  } finally {
    inputManager.dispose()
  }
})

it('resolves the current visual contact and immediately releases a lost one', () => {
  const positionNED = [1000, 250, -2000]
  const target = { state: { positionNED, ejected: false }, damage: { structuralFailure: false } }
  const getHostiles = vi.fn(() => [target])
  const session: FlightSession = Object.assign(Object.create(FlightSession.prototype), {
    player: { aimingPicture: { target } },
    entityManager: { getHostiles },
  })
  expect(session['resolvePadlockTargetNED']()).toBe(positionNED)
  getHostiles.mockReturnValue([])
  expect(session['resolvePadlockTargetNED']()).toBeNull()
  getHostiles.mockReturnValue([target])
  target.state.ejected = true
  expect(session['resolvePadlockTargetNED']()).toBeNull()
})
