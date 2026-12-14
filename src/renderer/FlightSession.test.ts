import { describe, expect, it, vi } from 'vitest'
import { FlightSession } from './FlightSession'
import { MultiplayerClient } from './network/MultiplayerClient'
import type { NetPlayerState } from './network/MultiplayerTypes'

describe('first frame', () => {
  it('finishes loading exactly once even if the first frame is paused', () => {
    vi.stubGlobal('requestAnimationFrame', vi.fn(() => 1))
    const render = vi.fn()
    const onFirstFrame = vi.fn()
    const session: FlightSession = Object.assign(Object.create(FlightSession.prototype), {
      awayTimer: null, paused: true, inputManager: { beginFrame: vi.fn(), getFrameActions: () => ({}) },
      render, onFirstFrame, advance: vi.fn(),
    })
    try {
      session['loop'](0)
      expect(render).toHaveBeenCalledBefore(onFirstFrame)
      session['paused'] = false
      session['loop'](16)
      expect(onFirstFrame).toHaveBeenCalledTimes(1)
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('waits while hidden and completes on the first visible unfocused frame', () => {
    vi.useFakeTimers()
    const doc = { hidden: true, hasFocus: () => false }
    vi.stubGlobal('document', doc)
    const onFirstFrame = vi.fn()
    const session: FlightSession = Object.assign(Object.create(FlightSession.prototype), {
      awayTimer: null, multiplayerConfig: { mode: 'join' },
      inputManager: { releaseAllKeys: vi.fn() }, audioManager: { setPaused: vi.fn() },
      render: vi.fn(), onFirstFrame, advance: vi.fn(),
    })
    try {
      session['onVisibility']()
      vi.advanceTimersByTime(100)
      expect(onFirstFrame).not.toHaveBeenCalled()
      doc.hidden = false
      vi.advanceTimersByTime(100)
      expect(onFirstFrame).toHaveBeenCalledTimes(1)
    } finally {
      session['stopAwayTimer']()
      vi.useRealTimers()
      vi.unstubAllGlobals()
    }
  })
})

describe('FlightSession remote lifecycle', () => {
  it('shows the current network notice in the HUD and clears it on expiry', () => {
    const getNotice = vi.fn().mockReturnValueOnce('Pilot reconnected. Score restored.').mockReturnValue('')
    const session: FlightSession = Object.assign(Object.create(FlightSession.prototype), {
      multiplayer: { getNotice }, player: { state: { positionNED: [0, 0, -1000] } },
      scenario: { id: 'dogfight' }, relayState: () => undefined,
    })
    expect(session['practiceLines']()).toContain('Pilot reconnected. Score restored.')
    expect(session['practiceLines']()).toEqual([])
  })

  it('drops a pilot on return to lobby, then recreates the aircraft only on relaunch', () => {
    // Exercise the real session sync without a WebGL context.
    const present = new Set<string>()
    const removeRemotePlayer = vi.fn((id: string) => present.delete(id))
    const session: FlightSession = Object.assign(Object.create(FlightSession.prototype), {
      trackedRemoteIds: new Set<string>(),
      _remoteIdSwap: new Set<string>(),
      entityManager: { upsertRemotePlayer: (id: string) => present.add(id), removeRemotePlayer },
    })
    const client = new MultiplayerClient({ aircraftId: 'f16c' })
    const peer = { playerId: 'peer_2', profile: { aircraftId: 'f22' } }
    const state: NetPlayerState = {
      positionNED: [0, 0, -5000], velocityNED: [200, 0, 0], attitudeQuat: [1, 0, 0, 0],
      throttle: 0.6, ejected: false, structuralFailure: false, radar: { mode: 'OFF', sttTargetId: null },
      missiles: [], countermeasures: null,
    }
    const roster = vi.spyOn(client, 'getRemoteSnapshots')
    const sync = (frame: NetPlayerState | null): void => {
      roster.mockReturnValue([{ ...peer, state: frame }])
      session['syncRemotePlayers'](client)
    }
    sync(state)
    expect(present.size).toBe(1)
    sync(null)
    sync(null)
    expect(present.size).toBe(0)
    expect(removeRemotePlayer).toHaveBeenCalledExactlyOnceWith(peer.playerId)
    sync(state)
    expect(present.size).toBe(1)
  })
})
