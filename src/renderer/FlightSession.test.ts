import { describe, expect, it, vi } from 'vitest'
import { FlightSession } from './FlightSession'
import { radioCalls } from './audio/RadioVoice'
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

describe('combat radio', () => {
  function radioSession(over: Record<string, unknown> = {}) {
    const play = vi.fn(async () => 'completed' as const)
    const showCaption = vi.fn()
    const session: FlightSession = Object.assign(Object.create(FlightSession.prototype), {
      radioVoice: { play }, hud: { showCaption, notifyKill: vi.fn(), notifyKillScored: vi.fn() },
      awayTimer: null, simTimeSec: 10, radioText: '', radioUntil: 0, requestIndex: -1,
      player: { state: { positionNED: [0, 0, -1000] } }, scenario: { id: 'dogfight' },
      relayState: () => undefined, ...over,
    })
    return { session, play, showCaption }
  }

  it('hands a call to the shared voice and shows nothing until it is on the air', () => {
    const { session, play, showCaption } = radioSession()
    const call = radioCalls.wingman('Two', 'Fox 2')
    session['transmit'](call)
    expect(play).toHaveBeenCalledExactlyOnceWith(call)
    expect(showCaption).not.toHaveBeenCalled()
  })

  it('keeps speaker and phrase on screen for as long as the call is spoken', () => {
    const { session, showCaption } = radioSession()
    const text = 'AWACS: Bandit, BRA 095 for 12, angels 25'
    session['presentRadio']({ speaker: 'awacs', text, audible: true, durationSec: 6 })
    expect(showCaption).toHaveBeenCalledWith(text, 2, 6)
    session['simTimeSec'] = 15.9
    expect(session['practiceLines']()).toContain(text)
    session['simTimeSec'] = 16.1
    expect(session['practiceLines']()).toEqual([])
  })

  it('holds a short call on screen long enough to read', () => {
    const { session, showCaption } = radioSession()
    session['presentRadio']({ speaker: 'player', text: 'You: Splash one', audible: true, durationSec: 0.7 })
    expect(showCaption).toHaveBeenCalledWith('You: Splash one', 2, 3)
  })

  it('leaves the brief to its own comms line', () => {
    const { session, showCaption } = radioSession()
    session['presentRadio']({ speaker: 'jtac', text: 'Axe 21: Line 1', audible: true, durationSec: 2 })
    expect(showCaption).not.toHaveBeenCalled()
    expect(session['practiceLines']()).toEqual([])
  })

  it('shows text only while the window is away, so no backlog plays on return', () => {
    const { session, play, showCaption } = radioSession({ awayTimer: 1 })
    session['transmit'](radioCalls.awacsIncomingMissile())
    expect(play).not.toHaveBeenCalled()
    expect(showCaption).toHaveBeenCalledWith('AWACS: Incoming missile', 2, 3)
  })
})
