import { describe, expect, it, vi } from 'vitest'
import { Scene } from 'three'
import { FlightSession, snapToSteps } from './FlightSession'
import { radioCalls } from './audio/RadioVoice'
import { F16C } from './data/aircraft/f16c'
import { CombatEventBus } from './combat/CombatEventBus'
import { AIM120B } from './data/weapons/aim120b'
import { getStoreDragPenalty } from './data/weapons/catalog'
import { spendStoreRound } from './data/weapons/racks'
import { PlayerAircraft } from './entities/PlayerAircraft'
import { respawnPose } from './mission/multiplayerSpawn'
import { CAP_WITH_WINGMAN, DOGFIGHT } from './mission/scenarios'
import { EntityManager } from './entities/EntityManager'
import { CombatBatcher } from './network/CombatBatcher'
import { WeaponFxBatcher } from './network/WeaponFxBatcher'
import { MultiplayerClient } from './network/MultiplayerClient'
import type { AirHit, NetPlayerState } from './network/MultiplayerTypes'
import type { DamageZone } from './types/damage'
import { RespawnOverlay } from './ui/RespawnOverlay'

vi.mock('./ui/RespawnOverlay', () => ({
  RespawnOverlay: vi.fn(class {
    dispose = vi.fn()
  }),
}))

describe('simulation steps', () => {
  it('gives every frame of a wobbling 60 Hz display exactly one step', () => {
    const steps = new Set<number>()
    let left = 0
    for (let i = 0; i < 2000; i++) {
      left += snapToSteps(1 / 60 + Math.sin(i * 1.7) * 0.0002)
      let n = 0
      while (left >= 1 / 60) { left -= 1 / 60; n++ }
      steps.add(n)
    }
    expect([...steps]).toEqual([1])
  })

  it('leaves other frame rates to the clock', () => {
    for (const dt of [1 / 144, 1 / 75, 1 / 50, 0.1 - 0.005]) expect(snapToSteps(dt)).toBe(dt)
  })
})

describe('first frame', () => {
  it('finishes loading exactly once even if the first frame is paused', () => {
    vi.stubGlobal('requestAnimationFrame', vi.fn(() => 1))
    const render = vi.fn()
    const warmupShaders = vi.fn()
    const onFirstFrame = vi.fn()
    const session: FlightSession = Object.assign(Object.create(FlightSession.prototype), {
      awayTimer: null, paused: true, inputManager: { beginFrame: vi.fn(), getFrameActions: () => ({}) },
      render, warmupShaders, onFirstFrame, advance: vi.fn(),
    })
    try {
      session['loop'](0)
      expect(warmupShaders).toHaveBeenCalledBefore(render)
      expect(render).toHaveBeenCalledBefore(onFirstFrame)
      session['paused'] = false
      session['loop'](16)
      expect(onFirstFrame).toHaveBeenCalledTimes(1)
      expect(warmupShaders).toHaveBeenCalledTimes(1)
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
      render: vi.fn(), warmupShaders: vi.fn(), onFirstFrame, advance: vi.fn(),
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
      scenario: { id: 'dogfight' }, relayState: () => undefined, sharedProgress: () => undefined,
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

describe('multiplayer respawn', () => {
  function respawnSession() {
    const player = new PlayerAircraft(F16C, [{
      hardpointId: F16C.hardpoints[0]!.id,
      weaponId: AIM120B.id,
      category: AIM120B.category,
      remainingRounds: 1,
      massKg: AIM120B.massKg,
      dragPenalty: getStoreDragPenalty(AIM120B),
    }], new Scene(), true, false)
    const sendDeath = vi.fn()
    const session: FlightSession = Object.assign(Object.create(FlightSession.prototype), {
      player,
      scenario: DOGFIGHT,
      localNetworkId: 'peer_2',
      combatBatcher: new CombatBatcher(), weaponFxBatcher: new WeaponFxBatcher(),
      multiplayerConfig: { mode: 'join' },
      multiplayer: {
        sendDeath,
        isConnected: () => true,
        getProfile: () => ({ team: 'RED' }),
        getMatchConfig: () => ({ mode: 'TDM' }),
        getRemoteSnapshots: () => [{ playerId: 'peer_1', profile: { team: 'BLUE', callsign: 'Shooter' } }],
      },
      entityManager: { getHostiles: () => [] },
      hud: { acknowledgeDamage: vi.fn() },
      clearPilotOut: vi.fn(),
      seenInboundMissileIds: new Set(['incoming']),
      lastDamageSourceId: 'peer_1',
      lastDamageAtMs: performance.now(),
      sessionDeaths: 0,
      respawning: false,
      disposed: false,
    })
    return { session, player, sendDeath }
  }

  it('respawns once after five seconds with full stores', () => {
    vi.useFakeTimers()
    vi.mocked(RespawnOverlay).mockClear()
    const { session, player, sendDeath } = respawnSession()
    const respawn = vi.spyOn(player, 'respawn')
    const random = vi.spyOn(Math, 'random').mockReturnValue(0.5)
    try {
      const fullRounds = player.gun.roundsRemaining
      const store = player.state.loadedStores[0]!
      spendStoreRound(store)
      player.gun.fire(player.state, player.spec)
      player.gun.update(0.5, [])
      expect(store.remainingRounds).toBe(0)
      expect(player.gun.roundsRemaining).toBeLessThan(fullRounds)
      const expectedPose = respawnPose(session['multiplayerSpawnInput']()!, [], () => 0.5)

      session['beginRespawn']('killed')
      const overlay = session['respawnOverlay']
      session['beginRespawn']('killed')
      expect(sendDeath).toHaveBeenCalledExactlyOnceWith('peer_1')
      expect(RespawnOverlay).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
        killerName: 'Shooter', outcome: 'killed', delaySec: 5,
      }))
      expect(session['sessionDeaths']).toBe(1)
      expect(session['respawning']).toBe(true)

      vi.advanceTimersByTime(4999)
      expect(respawn).not.toHaveBeenCalled()
      vi.advanceTimersByTime(1)
      expect(respawn).toHaveBeenCalledTimes(1)
      expect(overlay?.dispose).toHaveBeenCalledTimes(1)
      expect(player.state.positionNED).toEqual(expectedPose.positionNED)
      expect(player.state.velocityNED).toEqual(expectedPose.velocityNED)
      expect(player.state.loadedStores[0]!.remainingRounds).toBe(1)
      expect(player.gun.roundsRemaining).toBe(fullRounds)
      expect(session['lastDamageSourceId']).toBeNull()
      expect(session['seenInboundMissileIds'].size).toBe(0)
      expect(session['respawning']).toBe(false)
    } finally {
      random.mockRestore()
      respawn.mockRestore()
      player.dispose()
      vi.useRealTimers()
    }
  })

  it('a session that ends during the wait does not respawn', () => {
    vi.useFakeTimers()
    const { session, player } = respawnSession()
    const respawn = vi.spyOn(player, 'respawn')
    try {
      session['beginRespawn']('ejected')
      // Model the disposal flag with the timer still queued to exercise its guard.
      session['disposed'] = true
      vi.advanceTimersByTime(5000)
      expect(respawn).not.toHaveBeenCalled()
    } finally {
      respawn.mockRestore()
      player.dispose()
      vi.useRealTimers()
    }
  })

  it('waiting hits are sent before a death report', () => {
    vi.useFakeTimers()
    const { session, player, sendDeath } = respawnSession()
    const batch = { air: [{ sourceId: 'peer_2', targetId: 'peer_1', weapon: 'GUN', parts: [['ENGINE', 0.1, 1]] }] }
    const sendCombatBatch = vi.fn()
    session['combatBatcher'].add({ sourceId: 'peer_2', targetId: 'peer_1', weapon: 'GUN', zone: 'ENGINE', severity: 0.1 })
    Object.assign(session['multiplayer']!, { sendCombatBatch })
    try {
      session['beginRespawn']('killed')
      expect(sendCombatBatch).toHaveBeenCalledExactlyOnceWith(batch)
      expect(sendCombatBatch).toHaveBeenCalledBefore(sendDeath)
    } finally {
      player.dispose()
      vi.useRealTimers()
    }
  })

  /** A jet in the fight, hit from over the network or by the defences on its own machine. */
  function underFire() {
    const { session, player, sendDeath } = respawnSession()
    Object.assign(session['entityManager'], { recordHit: vi.fn(), getSimulatedAI: () => [] })
    Object.assign(session['multiplayer']!, { getRemoteAI: () => [] })
    const combatEvents = new CombatEventBus(() => 0)
    Object.assign(session, { combatEvents, lastDamageSourceId: null, lastDamageAtMs: 0 })
    session['wireHitReports']()
    return {
      session,
      player,
      remote(sourceId: string, weapon: AirHit['weapon'], zone: DamageZone, severity: number) {
        session['applyInboundAirHit']({ sourceId, targetId: 'peer_2', weapon, parts: [[zone, severity, 1]] })
      },
      /** As the defences here do it: the damage first, then the report. */
      local(weaponClass: 'AAA' | 'SAM', zone: DamageZone, severity: number) {
        player.applyIncomingHit(zone, severity)
        combatEvents.emit({
          kind: 'HIT', shooterId: SITE, targetId: player.entityId, targetKind: 'AIR', weaponId: 'site_weapon',
          weaponClass, zone, damage: severity, impactNED: [0, 0, 0],
        })
      },
      /** Who the death report names. */
      reportedKiller() {
        vi.useFakeTimers()
        session['beginRespawn']('killed')
        vi.useRealTimers()
        return sendDeath.mock.lastCall?.[0]
      },
    }
  }
  const SITE = 'gt:ground_war:main:7'

  it('a jet destroyed by a ground unit gives nobody points', () => {
    for (const from of ['remote', 'local'] as const) {
      const jet = underFire()
      jet.remote('peer_1', 'GUN', 'ENGINE', 0.1)
      if (from === 'remote') jet.remote(SITE, 'SAM', 'FUSELAGE', 1.15)
      else jet.local('SAM', 'FUSELAGE', 1.15)
      expect(jet.reportedKiller(), from).toBeNull()
      jet.player.dispose()
    }
  })

  it('a crippling hit by a pilot still counts after ground fire', () => {
    const clock = vi.spyOn(performance, 'now')
    try {
      for (const from of ['remote', 'local'] as const) {
        clock.mockReturnValue(1000)
        const jet = underFire()
        jet.remote('peer_1', 'MISSILE', 'WING_LEFT', 1)
        // He rides it down for a minute, and the guns graze him on the way.
        clock.mockReturnValue(61_000)
        if (from === 'remote') jet.remote(SITE, 'AAA', 'ENGINE', 0.045)
        else jet.local('AAA', 'ENGINE', 0.045)
        expect(jet.reportedKiller(), from).toBe('peer_1')
        jet.player.dispose()
      }
    } finally {
      clock.mockRestore()
    }
  })

  it('ground fire into a jet a pilot has already destroyed takes nothing from him', () => {
    const jet = underFire()
    jet.remote('peer_1', 'MISSILE', 'FUSELAGE', 1)
    jet.remote(SITE, 'SAM', 'FUSELAGE', 1.15)
    expect(jet.reportedKiller()).toBe('peer_1')
    jet.player.dispose()
  })

  it('a new jet forgets the ground fire that took the last one', () => {
    vi.useFakeTimers()
    const jet = underFire()
    try {
      jet.local('SAM', 'FUSELAGE', 1.15)
      jet.session['beginRespawn']('killed')
      vi.advanceTimersByTime(5000)
      jet.remote('peer_1', 'GUN', 'ENGINE', 0.1)
      expect(jet.session['resolveKillerId']()).toBe('peer_1')
    } finally {
      jet.player.dispose()
      vi.useRealTimers()
    }
  })

  it('applies each repeated hit with its original damage and notifies once per air entry', () => {
    const { session, player } = respawnSession()
    const applyIncomingHit = vi.spyOn(player, 'applyIncomingHit').mockReturnValue(false)
    const recordHit = vi.fn()
    Object.assign(session['entityManager'], { recordHit })
    try {
      session['applyInboundAirHit']({
        sourceId: 'ai_1', targetId: 'peer_2', weapon: 'GUN', parts: [['ENGINE', 0.05, 7], ['FUSELAGE', 0.05, 3]],
      })
      expect(applyIncomingHit.mock.calls).toEqual([
        ['ENGINE', 0.05, true],
        ...Array.from({ length: 6 }, () => ['ENGINE', 0.05, false]),
        ...Array.from({ length: 3 }, () => ['FUSELAGE', 0.05, false]),
      ])
      expect(recordHit).toHaveBeenCalledExactlyOnceWith(player.entityId, 'ai_1', 'GUN')
      expect(session['resolveKillerId']()).toBe('ai_1')
    } finally {
      applyIncomingHit.mockRestore()
      player.dispose()
    }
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
      relayState: () => undefined, sharedProgress: () => undefined, ...over,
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

describe('change of battlefield owner', () => {
  /** A live co-op session on the real role handling; `hand` gives the role or takes it away. */
  function roleSession() {
    const scene = new Scene()
    const player = new PlayerAircraft(F16C, [{
      hardpointId: F16C.hardpoints[0]!.id,
      weaponId: AIM120B.id,
      category: AIM120B.category,
      remainingRounds: 1,
      massKg: AIM120B.massKg,
      dragPenalty: getStoreDragPenalty(AIM120B),
    }], scene, true, false)
    const entityManager = new EntityManager(scene, player)
    let owner = false
    let phase = 'LIVE'
    let epoch = 0
    const session: FlightSession = Object.assign(Object.create(FlightSession.prototype), {
      player, entityManager, scenario: CAP_WITH_WINGMAN, localNetworkId: null,
      combatBatcher: new CombatBatcher(), weaponFxBatcher: new WeaponFxBatcher(), multiplayerConfig: { mode: 'join' },
      trackedAIIds: new Set(), _aiIdSwap: new Set(), reportedAIDeaths: new Set(), aiLastDamageBy: new Map(),
      aiSendAccumSec: 0, aiCmSync: new Map(),
      multiplayer: {
        isConnected: () => true, isSimulator: () => owner, getSimEpoch: () => epoch,
        wasHandedOver: () => true, getRemoteAI: () => [], sendAIState: vi.fn(),
        getMatchState: () => ({ phase }),
      },
    })
    const hand = (next: boolean, matchPhase = 'LIVE') => {
      owner = next
      phase = matchPhase
      epoch++
      session['syncSessionEvents'](1 / 60)
    }
    return {
      player, entityManager, hand,
      dispose() {
        entityManager.dispose()
        player.dispose()
      },
    }
  }

  it('a change of role keeps the player\'s own jet, stores and score', () => {
    const { player, entityManager, hand, dispose } = roleSession()
    const mine = () => structuredClone({
      state: player.state, damage: player.damage, gun: player.gun.roundsRemaining,
      kills: entityManager.killCount,
    })
    try {
      player.applyIncomingHit('ENGINE', 0.2)
      entityManager.killCount = 2
      const before = mine()
      for (const next of [true, false, true]) hand(next)
      expect(mine()).toEqual(before)
    } finally {
      dispose()
    }
  })

  it('taking over clears the air and holds fire, losing the role only clears it', () => {
    const { entityManager, hand, dispose } = roleSession()
    const clear = vi.spyOn(entityManager.airDefence, 'clearInFlight')
    const hold = vi.spyOn(entityManager.airDefence, 'holdFire')
    try {
      hand(true)
      expect(clear).toHaveBeenCalledBefore(hold)
      expect(hold).toHaveBeenCalledExactlyOnceWith(5)
      vi.clearAllMocks()
      hand(false)
      expect(clear).toHaveBeenCalledOnce()
      expect(hold).not.toHaveBeenCalled()
      vi.clearAllMocks()
      // After the buzzer there is nothing to be fair about.
      hand(true, 'ENDED')
      expect(hold).not.toHaveBeenCalled()
    } finally {
      dispose()
    }
  })
})
