import { expect, it, vi } from 'vitest'
import { FlightSession } from './FlightSession'
import { InputManager } from './input/InputManager'
import { createMemoryBackend, setStorageBackend } from './persistence/Storage'
import { loadSettings } from './persistence/Settings'
import { AimingPicture } from './weapons/AimingPicture'

it('applies and saves a held F3 press just once on the session control path', () => {
  setStorageBackend(createMemoryBackend())
  const inputManager = new InputManager()
  const aimingPicture = new AimingPicture()
  const session: FlightSession = Object.assign(Object.create(FlightSession.prototype), {
    inputManager,
    player: { aimingPicture },
    cameraManager: { setPadlockHeld: vi.fn(), setLookBack: vi.fn() },
  })
  try {
    inputManager.handleKey('F3', true)
    const controls = { lookBack: false, padlockToggle: false }
    session['updateAimingControls'](controls)
    session['updateAimingControls'](controls)
    expect(aimingPicture.mode).toBe('PIPPER_ONLY')
    expect(loadSettings().sightMode).toBe('PIPPER_ONLY')
  } finally {
    inputManager.dispose()
  }
})
