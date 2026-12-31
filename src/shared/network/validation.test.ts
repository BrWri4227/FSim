import { describe, expect, it } from 'vitest'
import type { AirHit, HitEvent, HitPart, NetPlayerState } from './MultiplayerTypes'
import { AIRCRAFT_IDS } from '../registry/ids'
import {
  GUN_HIT_MAX_RANGE_M,
  HIT_RANGE_SLACK_M,
  MAX_GUN_ROUNDS,
  MAX_HIT_SEVERITY,
  MAX_NET_FLARES,
  MAX_NET_MISSILES,
  MISSILE_HIT_MAX_RANGE_M,
  isPlausibleHit,
  isValidCombatBatch,
  isValidPlayerState,
  isValidProfile,
  isValidRadarState,
  nedDistanceM,
  MAX_CALLSIGN_LENGTH,
  sanitizeCallsign,
  sanitizeProfile,
  isValidCasMarkRequest,
  isValidCasPasses,
  isValidCasReport,
  isValidCasResult,
  isValidGroundFire,
  isValidGroundManifest,
  isValidObjectiveMet,
  isValidWeaponFx,
  MAX_WEAPON_FX,
} from './validation'

function makeState(pos: [number, number, number], overrides: Partial<NetPlayerState> = {}): NetPlayerState {
  return {
    positionNED: pos,
    velocityNED: [0, 0, 0],
    attitudeQuat: [1, 0, 0, 0],
    throttle: 0.5,
    ejected: false,
    structuralFailure: false,
    radar: { mode: 'OFF', sttTargetId: null },
    missiles: [],
    countermeasures: { flares: [], chaffClouds: [] },
    ...overrides,
  }
}

describe('network validation', () => {
  describe('isValidProfile', () => {
    it('accepts non-empty aircraft id up to 64 chars', () => {
      expect(isValidProfile({ aircraftId: 'f16c' })).toBe(true)
    })

    it('rejects empty or oversized aircraft id', () => {
      expect(isValidProfile({ aircraftId: '' })).toBe(false)
      expect(isValidProfile({ aircraftId: 'x'.repeat(65) })).toBe(false)
    })

    it('accepts a profile with or without a callsign', () => {
      expect(isValidProfile({ aircraftId: 'f16c', callsign: 'Viper' })).toBe(true)
      expect(isValidProfile({ aircraftId: 'f16c' })).toBe(true)
    })

    it('rejects a non-string or absurdly long callsign', () => {
      expect(isValidProfile({ aircraftId: 'f16c', callsign: 42 })).toBe(false)
      expect(isValidProfile({ aircraftId: 'f16c', callsign: 'x'.repeat(4000) })).toBe(false)
    })

    it.each(AIRCRAFT_IDS)('accepts a profile for registered aircraft %s', id => {
      expect(isValidProfile({ aircraftId: id })).toBe(true)
    })

    it('rejects an aircraft id that is not in the registry', () => {
      expect(isValidProfile({ aircraftId: 'a10d' })).toBe(false)
      expect(isValidProfile({ aircraftId: 'F16C' })).toBe(false)
    })
  })

  describe('sanitizeCallsign', () => {
    it('keeps an ordinary callsign unchanged', () => {
      expect(sanitizeCallsign('Viper 1-1')).toBe('Viper 1-1')
    })

    it('truncates to the maximum length', () => {
      expect(sanitizeCallsign('x'.repeat(50))).toHaveLength(MAX_CALLSIGN_LENGTH)
    })

    it('strips control characters and collapses whitespace', () => {
      expect(sanitizeCallsign('  Ghost\n\tRider  ')).toBe('Ghost Rider')
      expect(sanitizeCallsign('Ma\u0000ve\u001brick')).toBe('Maverick')
    })

    it('strips bidirectional overrides and zero-width characters', () => {
      // These render as text on every other client, where they can reorder or
      // hide the surrounding display.
      expect(sanitizeCallsign('abc\u202Edef')).toBe('abcdef')
      expect(sanitizeCallsign('a\u200Bb')).toBe('ab')
    })

    it('returns empty for non-strings and for input with nothing usable', () => {
      expect(sanitizeCallsign(undefined)).toBe('')
      expect(sanitizeCallsign(123)).toBe('')
      expect(sanitizeCallsign('   ')).toBe('')
      expect(sanitizeCallsign('\u0000\u0001')).toBe('')
    })
  })

  describe('sanitizeProfile', () => {
    it('drops the callsign entirely when nothing usable remains', () => {
      // Receivers fall back to the peer id on absent, so a blank name must not
      // survive as an empty string that renders as nothing at all.
      expect(sanitizeProfile({ aircraftId: 'f16c', callsign: '  ' }))
        .toEqual({ aircraftId: 'f16c', team: 'BLUE', ready: false })
    })

    it('keeps a sanitized callsign', () => {
      expect(sanitizeProfile({ aircraftId: 'f16c', callsign: ' Viper ' }))
        .toEqual({ aircraftId: 'f16c', callsign: 'Viper', team: 'BLUE', ready: false })
    })

    it('keeps a declared team', () => {
      expect(sanitizeProfile({ aircraftId: 'f16c', team: 'RED' }))
        .toEqual({ aircraftId: 'f16c', team: 'RED', ready: false })
    })

    it('normalises ready to a boolean', () => {
      // The lobby reads this to decide whether START is safe to press, so an
      // absent flag must land as "not ready" rather than undefined.
      expect(sanitizeProfile({ aircraftId: 'f16c' }).ready).toBe(false)
      expect(sanitizeProfile({ aircraftId: 'f16c', ready: true }).ready).toBe(true)
    })

    it('always stamps a team, so no peer is ambiguously sided', () => {
      // A peer whose side is undefined would be shootable on one client and
      // not another. Defaulting at the edge keeps every receiver in agreement.
      expect(sanitizeProfile({ aircraftId: 'f16c' }).team).toBe('BLUE')
    })
  })

  describe('team validation', () => {
    it('accepts a profile with a valid team', () => {
      expect(isValidProfile({ aircraftId: 'f16c', team: 'RED' })).toBe(true)
      expect(isValidProfile({ aircraftId: 'f16c', team: 'BLUE' })).toBe(true)
    })

    it('accepts a profile with no team — older clients stay compatible', () => {
      expect(isValidProfile({ aircraftId: 'f16c' })).toBe(true)
    })

    it('rejects a profile with a nonsense team', () => {
      expect(isValidProfile({ aircraftId: 'f16c', team: 'GREEN' })).toBe(false)
      expect(isValidProfile({ aircraftId: 'f16c', team: 3 })).toBe(false)
      expect(isValidProfile({ aircraftId: 'f16c', team: null })).toBe(false)
    })
  })

  describe('isValidRadarState', () => {
    it('accepts GMTI radar mode', () => {
      expect(isValidRadarState({ mode: 'GMTI', sttTargetId: 'gt_1' })).toBe(true)
    })

    it('rejects unknown radar modes', () => {
      expect(isValidRadarState({ mode: 'SAM', sttTargetId: null })).toBe(false)
    })
  })

  describe('isValidCombatBatch', () => {
    const airHit: AirHit = { sourceId: 'peer_1', targetId: 'peer_2', weapon: 'GUN', parts: [['ENGINE', 0.05, 1]] }

    it('rejects invalid hit ids and weapon classes', () => {
      for (const invalid of [{ targetId: airHit.sourceId }, { targetId: '' }, { sourceId: 'a'.repeat(97) }, { weapon: 'toString' }]) {
        expect(isValidCombatBatch({ air: [{ ...airHit, ...invalid }] })).toBe(false)
      }
    })

    it('accepts severity exactly at the limit for each weapon and refuses the next step above', () => {
      for (const weapon of ['GUN', 'MISSILE', 'AAA', 'SAM'] as const) {
        const limit = MAX_HIT_SEVERITY[weapon]
        const check = (severity: number) => isValidCombatBatch({ air: [{ ...airHit, weapon, parts: [['ENGINE', severity, 1]] }] })
        expect(check(0)).toBe(true)
        expect(check(limit)).toBe(true)
        for (const severity of [limit + Number.EPSILON, NaN, Infinity, -Infinity]) {
          expect(check(severity)).toBe(false)
        }
      }
    })

    it('accepts a batch at every limit and refuses one past it', () => {
      const entry = (index: number): AirHit => ({
        ...airHit,
        targetId: `target_${index}`,
        parts: Array.from({ length: 8 }, (_, part): HitPart => ['ENGINE', part / 100, 30]),
      })
      const full = Array.from({ length: 32 }, (_, index) => entry(index))
      expect(isValidCombatBatch({ air: full })).toBe(true)
      expect(isValidCombatBatch({ air: [...full, entry(32)] })).toBe(false)
      expect(isValidCombatBatch({ air: [{ ...entry(0), parts: [...entry(0).parts, ['TAIL', 0.1, 1]] }] })).toBe(false)
      expect(isValidCombatBatch({ air: [{ ...airHit, parts: [['ENGINE', 0.05, 31]] }] })).toBe(false)
    })

    it('takes a handover count only as a whole number from zero', () => {
      expect(isValidCombatBatch({ air: [airHit], epoch: 0 })).toBe(true)
      expect(isValidCombatBatch({ air: [airHit], epoch: 7 })).toBe(true)
      for (const epoch of [-1, 1.5, NaN, Infinity, '1', null]) {
        expect(isValidCombatBatch({ air: [airHit], epoch })).toBe(false)
      }
    })

    it('rejects an empty batch or a malformed part anywhere in the batch', () => {
      expect(isValidCombatBatch({ air: [] })).toBe(false)
      expect(isValidCombatBatch({})).toBe(false)
      for (const part of [['NOSE', 0.1, 1], ['ENGINE', Infinity, 1], ['ENGINE', -0.1, 1],
        ['ENGINE', 1.001, 1], ['ENGINE', 0.1, 0], ['ENGINE', 0.1, 1.5]]) {
        expect(isValidCombatBatch({ air: [airHit, { ...airHit, targetId: 'peer_3', parts: [part] }] })).toBe(false)
      }
    })
  })

  it('takes a pilot\'s objective report only when it is well formed', () => {
    const report = { startedAtMs: 1, leg: 0, objectiveId: 'ih_push' }
    expect(isValidObjectiveMet(report)).toBe(true)
    for (const bad of [
      { leg: -1 }, { leg: 0.5 }, { objectiveId: '' }, { objectiveId: 'x'.repeat(65) }, { objectiveId: 1 },
      { startedAtMs: undefined }, { startedAtMs: NaN },
    ]) expect(isValidObjectiveMet({ ...report, ...bad })).toBe(false)
  })

  it('takes a request for a mark only when it is well formed', () => {
    const request = { startedAtMs: 1, task: 0, aimId: 'x'.repeat(96) }
    expect(isValidCasMarkRequest(request)).toBe(true)
    for (const bad of [
      { task: -1 }, { task: 0.5 }, { task: '0' }, { aimId: '' }, { aimId: 'x'.repeat(97) }, { aimId: 1 },
      { startedAtMs: undefined }, { startedAtMs: NaN },
    ]) expect(isValidCasMarkRequest({ ...request, ...bad })).toBe(false)
  })

  it('refuses a damage report with anything but known facts', () => {
    const tank = { targetId: 't90', count: 1 }
    const report = { startedAtMs: 1, task: 0, effect: 'none' }
    const hit = { ...report, effect: 'destroyed', destroyed: [tank, { targetId: 'ural', count: 2 }] }
    for (const good of [
      report, hit, { ...report, effect: 'damaged' }, { ...report, effect: 'other', correction: { direction: 'north west', metres: 50 } },
      { ...report, correction: { direction: 'south', metres: 9900 } },
    ]) expect(isValidCasReport(good), JSON.stringify(good)).toBe(true)
    for (const bad of [
      { task: -1 }, { task: 0.5 }, { startedAtMs: NaN }, { effect: 'splendid' }, { effect: undefined },
      { destroyed: [tank] }, { effect: 'destroyed' }, { effect: 'destroyed', destroyed: [] },
    ]) expect(isValidCasReport({ ...report, ...bad }), JSON.stringify(bad)).toBe(false)
    for (const list of [
      [{ targetId: 'ufo', count: 1 }], [{ targetId: 'toString', count: 1 }], [{ targetId: 't90', count: 0 }],
      [{ targetId: 't90', count: 1.5 }], [{ targetId: 't90', count: 65 }], [tank, tank], [null], 'tank',
    ]) {
      expect(isValidCasReport({ ...hit, destroyed: list }), JSON.stringify(list)).toBe(false)
      expect(isValidCasReport({ ...report, remaining: list }), JSON.stringify(list)).toBe(false)
    }
    for (const correction of [
      null, 'north', { direction: 'up', metres: 100 }, { direction: 'north', metres: 0 }, { direction: 'north', metres: 150 },
      { direction: 'north', metres: 10_000 }, { direction: 'north', metres: '100' },
    ]) expect(isValidCasReport({ ...report, correction }), JSON.stringify(correction)).toBe(false)
    // Whoever hits nothing is told where to aim, not one who destroyed something.
    expect(isValidCasReport({ ...hit, correction: { direction: 'north', metres: 100 } })).toBe(false)
  })

  describe('the passes of a CAS pilot', () => {
    const bomb = { weaponId: 'mk82', family: 'bomb', count: 2, onThreat: 1, exemptWp: 0 }
    const gun = { weaponId: 'gun', family: 'gun', count: 100_000, onThreat: 0, exemptWp: 0 }
    const flown = {
      taskId: 'armour', weapons: [bomb, gun], deviations: ['WRONG_TARGET', 'DANGER_CLOSE'],
      wrongIds: ['gt:x:1'], friendlyIds: ['gt:x:2'],
    }
    const pass = { passId: 1, ...flown }
    const passes = { startedAtMs: 1, sortie: 0, final: false, passes: [pass] }
    const result = { startedAtMs: 1, outcome: 'success', reason: 'targets', passes: [flown, flown], lostJets: 3 }
    const many = (count: number) => Array.from({ length: count }, (_, i) => ({ ...pass, passId: i + 1 }))

    it('are taken when well formed, and an empty list only as the last word', () => {
      for (const good of [
        passes, { ...passes, passes: many(64) }, { ...passes, passes: [], final: true },
        { ...passes, passes: [{ ...pass, deviations: [], wrongIds: [], friendlyIds: [] }] },
      ]) expect(isValidCasPasses(good)).toBe(true)
      for (const bad of [
        { passes: [] }, { passes: many(65) }, { passes: [pass, pass] }, { passes: 'none' }, { passes: undefined },
        { final: undefined }, { final: 1 }, { sortie: -1 }, { sortie: 0.5 }, { sortie: undefined }, { startedAtMs: NaN },
      ]) expect(isValidCasPasses({ ...passes, ...bad }), JSON.stringify(bad)).toBe(false)
    })

    it('are refused with an unknown weapon or mistake, or a count that cannot be', () => {
      const bad: object[] = [
        { passId: 0 }, { passId: 1.5 }, { taskId: '' }, { taskId: 'x'.repeat(65) },
        { deviations: ['SPLENDID'] }, { deviations: ['DANGER_CLOSE', 'DANGER_CLOSE'] }, { deviations: {} },
        { wrongIds: [''] }, { wrongIds: ['a', 'a'] }, { friendlyIds: ['x'.repeat(97)] }, { friendlyIds: null },
        { wrongIds: Array.from({ length: 65 }, (_, i) => String(i)) },
        { weapons: [] }, { weapons: [bomb, bomb] },
        ...[
          { weaponId: 'nuke' }, { weaponId: 'gun' }, { family: 'gun' }, { family: 'toString' }, { count: -1 }, { count: 1.5 },
          { count: 100_001 }, { onThreat: 3 }, { onThreat: 2, exemptWp: 1 }, { exemptWp: -1 }, { count: null },
        ].map(change => ({ weapons: [{ ...bomb, ...change }] })),
      ]
      for (const change of bad) {
        expect(isValidCasPasses({ ...passes, passes: [{ ...pass, ...change }] }), JSON.stringify(change)).toBe(false)
        if ('passId' in change) continue
        expect(isValidCasResult({ ...result, passes: [{ ...flown, ...change }] }), JSON.stringify(change)).toBe(false)
      }
    })

    it('come back as a result with a known outcome and reason', () => {
      expect(isValidCasResult(result)).toBe(true)
      expect(isValidCasResult({ ...result, passes: [], outcome: 'failure', reason: 'time', lostJets: 0 })).toBe(true)
      for (const bad of [
        { outcome: 'aborted' }, { reason: 'boredom' }, { startedAtMs: undefined }, { passes: undefined }, { passes: Array(257).fill(flown) },
        { lostJets: undefined }, { lostJets: -1 }, { lostJets: 1.5 }, { lostJets: 1000 }, { lostJets: '3' },
      ]) expect(isValidCasResult({ ...result, ...bad }), JSON.stringify(bad).slice(0, 80)).toBe(false)
    })
  })

  describe('isValidGroundFire', () => {
    const missile = (id = 'm') => ({
      id, shooterId: 'gt:site', positionNED: [0, 0, -3000], velocityNED: [500, 0, 0],
      targetEntityId: 'peer_2', active: true, weaponId: 'sam_radar',
    })
    const track = (unitId = 'gt:site') => ({ unitId, targetId: 'peer_2', engaging: true })
    const list = <T>(length: number, entry: () => T) => Array.from({ length }, entry)
    const burst = (unitId = 'gt:gun') => ({ unitId, direction: [0, 0, -1], rounds: 3 })
    const frame = (part: object) => ({ missiles: [], tracks: [], bursts: [], ...part })

    it('accepts bursts at every limit and refuses one past it', () => {
      const long = 'x'.repeat(96)
      const ok = (entry: object) => isValidGroundFire(frame({ bursts: [burst(), { ...burst(), ...entry }] }))
      expect(isValidGroundFire(frame({ bursts: list(64, () => burst(long)) }))).toBe(true)
      expect(isValidGroundFire(frame({ bursts: list(65, burst) }))).toBe(false)
      for (const entry of [{ rounds: 1 }, { rounds: 200 }, { direction: [1.009, 0, 0] }, { direction: [0.991, 0, 0] }]) {
        expect(ok(entry)).toBe(true)
      }
      for (const entry of [
        { rounds: 0 }, { rounds: 201 }, { rounds: 1.5 }, { rounds: NaN }, { rounds: '3' },
        { direction: [1.011, 0, 0] }, { direction: [0.989, 0, 0] }, { direction: [0, 0, 0] },
        { direction: [Infinity, 0, 0] }, { direction: [NaN, 0, 1] }, { direction: [1, 0] },
        { unitId: '' }, { unitId: long + 'x' },
      ]) {
        expect(ok(entry)).toBe(false)
      }
      expect(isValidGroundFire(frame({ bursts: [null] }))).toBe(false)
      expect(isValidGroundFire({ missiles: [], tracks: [] })).toBe(false)
    })

    it('refuses an impossible ammunition count', () => {
      const long = 'x'.repeat(96)
      const entry = (unitId = 'gt:site') => ({ unitId, sam: 0, gun: 400 })
      const ok = (part: object) => isValidGroundFire(frame({ ammo: [entry(), { ...entry(), ...part }] }))
      expect(isValidGroundFire(frame({ ammo: list(64, () => entry(long)) }))).toBe(true)
      expect(isValidGroundFire(frame({ ammo: list(65, entry) }))).toBe(false)
      expect(isValidGroundFire(frame({ ammo: [{ unitId: 'a' }, { unitId: 'b', sam: 3 }, { unitId: 'c', gun: 0 }] }))).toBe(true)
      for (const count of [-1, 1.5, NaN, Infinity, null, '3']) {
        expect(ok({ sam: count })).toBe(false)
        expect(ok({ gun: count })).toBe(false)
      }
      expect(ok({ unitId: '' })).toBe(false)
      expect(ok({ unitId: long + 'x' })).toBe(false)
      expect(isValidGroundFire(frame({ ammo: [null] }))).toBe(false)
      expect(isValidGroundFire(frame({ ammo: {} }))).toBe(false)
    })

    it('accepts ground fire at every limit and refuses one past it', () => {
      const long = 'x'.repeat(96)
      expect(isValidGroundFire(frame({ missiles: list(32, () => missile(long)), tracks: list(64, () => track(long)) }))).toBe(true)
      expect(isValidGroundFire(frame({}))).toBe(true)
      expect(isValidGroundFire(frame({ missiles: list(33, missile) }))).toBe(false)
      expect(isValidGroundFire(frame({ tracks: list(65, track) }))).toBe(false)
      expect(isValidGroundFire(frame({ missiles: [missile(long + 'x')] }))).toBe(false)
      expect(isValidGroundFire(frame({ tracks: [track(long + 'x')] }))).toBe(false)
    })

    it('refuses the whole frame on one malformed entry', () => {
      const badMissiles = [
        { ...missile(), positionNED: [0, Infinity, 0] }, { ...missile(), velocityNED: [NaN, 0, 0] },
        { ...missile(), shooterId: '' }, { ...missile(), shooterId: undefined }, { ...missile(), id: '' }, null,
      ]
      for (const bad of badMissiles) {
        expect(isValidGroundFire(frame({ missiles: [missile(), bad] }))).toBe(false)
      }
      const badTracks = [{ ...track(), unitId: '' }, { ...track(), targetId: 7 }, { ...track(), engaging: 'yes' }, null]
      for (const bad of badTracks) {
        expect(isValidGroundFire(frame({ tracks: [track(), bad] }))).toBe(false)
      }
      for (const bad of [null, {}, { missiles: [] }, { tracks: [] }]) expect(isValidGroundFire(bad)).toBe(false)
    })
  })

  describe('isValidPlayerState', () => {
    it('accepts an optional lost-parts bitmask and rejects junk', () => {
      expect(isValidPlayerState(makeState([0, 0, -1000], { damageParts: 0 }))).toBe(true)
      expect(isValidPlayerState(makeState([0, 0, -1000], { damageParts: 2047 }))).toBe(true)
      expect(isValidPlayerState({ ...makeState([0, 0, -1000]), damageParts: 2048 })).toBe(false)
      expect(isValidPlayerState({ ...makeState([0, 0, -1000]), damageParts: -1 })).toBe(false)
      expect(isValidPlayerState({ ...makeState([0, 0, -1000]), damageParts: 1.5 })).toBe(false)
      expect(isValidPlayerState({ ...makeState([0, 0, -1000]), damageParts: '3' })).toBe(false)
    })

    it('accepts a round count from 0 to 100000 and nothing else', () => {
      const base = makeState([0, 0, -1000])
      expect(MAX_GUN_ROUNDS).toBe(100000)
      for (const gunRounds of [undefined, 0, 511, 100000]) expect(isValidPlayerState({ ...base, gunRounds })).toBe(true)
      for (const gunRounds of [-1, 100001, 1.5, '20', null, NaN]) expect(isValidPlayerState({ ...base, gunRounds })).toBe(false)
    })

    it('accepts a well-formed player state', () => {
      expect(isValidPlayerState(makeState([0, 0, -1000]))).toBe(true)
      // Flaps are optional (older peers omit them) but must be a real handle position.
      expect(isValidPlayerState(makeState([0, 0, -1000], { flaps: 2 }))).toBe(true)
      expect(isValidPlayerState({ ...makeState([0, 0, -1000]), flaps: 3 })).toBe(false)
      expect(isValidPlayerState({ ...makeState([0, 0, -1000]), flaps: '1' })).toBe(false)
    })

    it('accepts radar track ids within bounds', () => {
      const base = makeState([0, 0, -1000])
      const radar = (trackIds: unknown): unknown => ({ ...base, radar: { mode: 'TWS', sttTargetId: null, trackIds } })
      expect(isValidPlayerState(radar(['peer_2', 'ai_1']))).toBe(true)
      expect(isValidPlayerState(radar([3]))).toBe(false)
      expect(isValidPlayerState(radar(new Array(40).fill('peer_2')))).toBe(false)
    })

    it('accepts gear, speed brake and stores, and rejects malformed stores', () => {
      const base = makeState([0, 0, -1000])
      expect(isValidPlayerState({ ...base, gearDown: true, speedBrake: false })).toBe(true)
      expect(isValidPlayerState({ ...base, stores: [['hp1', 'aim9x', 'IR_MISSILE']] })).toBe(true)
      expect(isValidPlayerState({ ...base, gearDown: 'yes' })).toBe(false)
      expect(isValidPlayerState({ ...base, deckGear: 1023 })).toBe(true)
      expect(isValidPlayerState({ ...base, openBays: 0b10001 })).toBe(true)
      for (const openBays of [-1, 256, 1.5, '1']) expect(isValidPlayerState({ ...base, openBays })).toBe(false)
      for (const deckGear of [-1, 1024, 1.5, '1']) expect(isValidPlayerState({ ...base, deckGear })).toBe(false)
      expect(isValidPlayerState({ ...base, stores: [['hp1', 'aim9x']] })).toBe(false)
      expect(isValidPlayerState({ ...base, stores: [['hp1', 'x'.repeat(40), 'IR_MISSILE']] })).toBe(false)
      expect(isValidPlayerState({ ...base, stores: new Array(30).fill(['a', 'b', 'c']) })).toBe(false)
    })

    it('rejects invalid vectors and throttle', () => {
      expect(isValidPlayerState({ ...makeState([0, 0, -1000]), throttle: 1.5 })).toBe(false)
      expect(isValidPlayerState({ ...makeState([0, 0, -1000]), positionNED: [0, 0] })).toBe(false)
    })

    it('accepts a null countermeasure payload (the "unchanged" sentinel)', () => {
      expect(isValidPlayerState({ ...makeState([0, 0, -1000]), countermeasures: null })).toBe(true)
    })

    it('rejects a countermeasure payload missing an array', () => {
      expect(isValidPlayerState({
        ...makeState([0, 0, -1000]),
        countermeasures: { flares: [] },
      })).toBe(false)
    })

    it('rejects oversized missile and countermeasure arrays', () => {
      const missile = {
        id: 'm', positionNED: [0, 0, 0], velocityNED: [0, 0, 0], targetEntityId: 't', active: true,
      }
      expect(isValidPlayerState({
        ...makeState([0, 0, -1000]),
        missiles: Array.from({ length: MAX_NET_MISSILES + 1 }, () => missile),
      })).toBe(false)

      const flare = { positionNED: [0, 0, 0], velocityNED: [0, 0, 0], heatSignatureKW: 10, ageSec: 0 }
      expect(isValidPlayerState({
        ...makeState([0, 0, -1000]),
        countermeasures: { flares: Array.from({ length: MAX_NET_FLARES + 1 }, () => flare), chaffClouds: [] },
      })).toBe(false)
    })

    it('rejects malformed missile entries', () => {
      expect(isValidPlayerState({
        ...makeState([0, 0, -1000]),
        missiles: [{ id: 'm', positionNED: [0, 0], velocityNED: [0, 0, 0], targetEntityId: 't', active: true }],
      })).toBe(false)
    })

    it('accepts well-formed missiles and flares', () => {
      expect(isValidPlayerState({
        ...makeState([0, 0, -1000]),
        missiles: [{ id: 'm1', positionNED: [1, 2, 3], velocityNED: [4, 5, 6], targetEntityId: 'peer_2', active: true }],
        countermeasures: {
          flares: [{ positionNED: [1, 2, 3], velocityNED: [0, 0, 1], heatSignatureKW: 60, ageSec: 0.2 }],
          chaffClouds: [{ positionNED: [1, 2, 3], velocityNED: [0, 0, 1], rcsM2: 25, ageSec: 0.1 }],
        },
      })).toBe(true)
    })
  })

  describe('isPlausibleHit', () => {
    it('rejects gun hits beyond range', () => {
      const hit: HitEvent = {
        sourceId: 'peer_1',
        targetId: 'peer_2',
        zone: 'FUSELAGE',
        severity: 0.2,
        weapon: 'GUN',
      }
      const source = makeState([0, 0, -5000])
      const target = makeState([GUN_HIT_MAX_RANGE_M + 1000, 0, -5000])
      expect(isPlausibleHit(hit, source, target)).toBe(false)
    })

    it('accepts in-range gun hits within slack', () => {
      const hit: HitEvent = {
        sourceId: 'peer_1',
        targetId: 'peer_2',
        zone: 'FUSELAGE',
        severity: 0.2,
        weapon: 'GUN',
      }
      const source = makeState([0, 0, -5000])
      const target = makeState([GUN_HIT_MAX_RANGE_M + HIT_RANGE_SLACK_M - 100, 0, -5000])
      expect(isPlausibleHit(hit, source, target)).toBe(true)
    })

    it('accepts in-range missile hits', () => {
      const hit: HitEvent = {
        sourceId: 'peer_1',
        targetId: 'peer_2',
        zone: 'ENGINE',
        severity: 0.8,
        weapon: 'MISSILE',
      }
      const source = makeState([0, 0, -5000])
      const target = makeState([10000, 0, -5000])
      expect(isPlausibleHit(hit, source, target)).toBe(true)
    })

    it('rejects missile hits beyond max range', () => {
      const hit: HitEvent = {
        sourceId: 'peer_1',
        targetId: 'peer_2',
        zone: 'ENGINE',
        severity: 0.8,
        weapon: 'MISSILE',
      }
      const source = makeState([0, 0, -5000])
      const target = makeState([MISSILE_HIT_MAX_RANGE_M + HIT_RANGE_SLACK_M + 1000, 0, -5000])
      expect(isPlausibleHit(hit, source, target)).toBe(false)
    })

    it('rejects hits on ejected targets', () => {
      const hit: HitEvent = {
        sourceId: 'peer_1',
        targetId: 'peer_2',
        zone: 'COCKPIT',
        severity: 1,
        weapon: 'GUN',
      }
      const source = makeState([0, 0, -5000])
      const target = makeState([100, 0, -5000], { ejected: true })
      expect(isPlausibleHit(hit, source, target)).toBe(false)
    })
  })

  describe('nedDistanceM', () => {
    it('computes 3D NED distance', () => {
      expect(nedDistanceM([0, 0, 0], [3, 4, 0])).toBe(5)
      expect(nedDistanceM([0, 0, -1000], [0, 0, -1500])).toBe(500)
    })
  })
})

describe('the ground unit list', () => {
  const unit = (index: number, patch: Record<string, unknown> = {}) => ({
    id: `gt:cas_timber_edge:treeline:${index}`, unitType: 'ural', team: 'RED', positionNED: [0, 0, 0],
    phaseId: 'treeline', role: 'TARGET', ...patch,
  })
  const list = () => [unit(0), unit(1, { phaseId: 'column' })]
  const valid = (...units: unknown[]) => isValidGroundManifest(units, 'cas_timber_edge')

  it('refuses a CAS unit list with a missing or impossible role', () => {
    expect(valid(...list())).toBe(true)
    expect(valid(...list(), unit(2, { role: 'FRIENDLY', team: 'BLUE' }), unit(3, { role: 'NEUTRAL' }), unit(4, { role: 'THREAT' }))).toBe(true)
    for (const patch of [
      { role: undefined }, { role: 'BOSS' }, { role: 7 }, { team: 'BLUE' }, { role: 'FRIENDLY' }, { phaseId: 'elsewhere' }, { phaseId: null },
    ]) expect(valid(...list(), unit(2, patch)), JSON.stringify(patch)).toBe(false)
    // Every tasking needs something to destroy.
    expect(valid(unit(0))).toBe(false)
    expect(valid()).toBe(false)
  })

  it('a Ground War unit list needs no roles', () => {
    expect(isValidGroundManifest([{
      id: 'gt:ground_war:main:0', unitType: 'ural', team: 'BLUE', positionNED: [0, 0, 0], phaseId: null,
    }], 'ground_war')).toBe(true)
  })
})

describe('isValidWeaponFx', () => {
  const release = (id: unknown = 'player:BOMB:1', over: object = {}) =>
    ({ id, weaponId: 'mk82', positionNED: [0, 0, -1000], velocityNED: [200, 0, 0], ageSec: 0.1, ...over })
  const impact = (id: unknown = 'player:BOMB:1', over: object = {}) => ({ id, weaponId: 'mk82', positionNED: [0, 0, 0], ...over })
  const many = <T>(count: number, entry: (id: string) => T) => Array.from({ length: count }, (_, i) => entry(`b${i}`))

  it('accepts 16 weapon entries of a kind and refuses 17', () => {
    expect(MAX_WEAPON_FX).toBe(16)
    expect(isValidWeaponFx({ release: many(16, release), impact: many(16, impact) })).toBe(true)
    expect(isValidWeaponFx({ release: many(17, release), impact: many(1, impact) })).toBe(false)
    expect(isValidWeaponFx({ release: many(1, release), impact: many(17, impact) })).toBe(false)
  })

  it('needs one list, with something in it', () => {
    expect(isValidWeaponFx({ release: [release()] })).toBe(true)
    expect(isValidWeaponFx({ impact: [impact()] })).toBe(true)
    // The same weapon may leave and land in one message.
    expect(isValidWeaponFx({ release: [release()], impact: [impact()] })).toBe(true)
    for (const fx of [null, 'x', {}, { release: [] }, { impact: [] }, { release: [release()], impact: [] }]) {
      expect(isValidWeaponFx(fx)).toBe(false)
    }
  })

  it('one bad entry refuses the whole message', () => {
    for (const bad of [
      null, release('b0'), release(''), release('x'.repeat(97)), release(7),
      ...[
        { weaponId: 'nuke' }, { weaponId: undefined }, { positionNED: [0, 0] }, { positionNED: [0, NaN, 0] },
        { positionNED: [0, 0, 1e9] }, { velocityNED: [Infinity, 0, 0] }, { velocityNED: undefined }, { velocityNED: [0, 1e5, 0] },
        { aimNED: [0, 0, '0'] }, { ageSec: -1 }, { ageSec: NaN }, { ageSec: 1e9 },
      ].map(over => release('b1', over)),
    ]) expect(isValidWeaponFx({ release: [release('b0'), bad] })).toBe(false)
    for (const bad of [impact('b0'), impact('b1', { weaponId: 'toString' }), impact('b1', { positionNED: null })]) {
      expect(isValidWeaponFx({ impact: [impact('b0'), bad] })).toBe(false)
    }
    expect(isValidWeaponFx({ release: [release('b0', { aimNED: [0, 0, 0], ageSec: undefined })] })).toBe(true)
  })
})
