import { describe, expect, it, vi } from 'vitest'
import { FlightSession } from './FlightSession'
import { MultiplayerClient } from './network/MultiplayerClient'
import type { NetPlayerState } from './network/MultiplayerTypes'

describe('FlightSession remote lifecycle', () => {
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
