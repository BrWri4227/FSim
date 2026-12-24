/**
 * The JTAC's calls about how an attack is flown, on the real radio with the
 * committed clips: what is heard says what the comms line shows, and a sortie
 * flown on the real session shows each call once.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../../scene/ExplosionEffect', async importOriginal => ({
  ...await importOriginal<typeof import('../../scene/ExplosionEffect')>(),
  stepExplosionPool: vi.fn(),
}))
vi.mock('../../scene/AircraftExplosion', async importOriginal => ({
  ...await importOriginal<typeof import('../../scene/AircraftExplosion')>(),
  stepAircraftExplosions: vi.fn(),
}))
vi.mock('../../ui/BriefKneeboard', () => ({
  BriefKneeboard: class {
    update = vi.fn()
    toggle = vi.fn()
    setSuppressed = vi.fn()
    dispose = vi.fn()
  },
}))

import { createAttackRun } from '../../../test/casAttackRun'
import { stubBrowser } from '../../../test/casSession'
import { bundledRadio, pending } from '../../../test/radioAudio'
import { TEXT_HOLD_SEC, radioCalls, type RadioRequest, type RadioStart } from '../../audio/RadioVoice'
import manifest from '../../audio/radioManifest.json'
import { A10C } from '../../data/aircraft/a10c'
import { buildStationLoadout } from '../../data/weapons/stationLoadout'
import { OPEN_FIELD, SCENARIO_CATALOG } from '../scenarios'
import { JTAC_CALL_MAX_AGE_SEC } from './attackRules'
import type { SpokenKind } from './casDebrief'
import {
  JtacCallPolicy, checkFireCall, deviationRequest, directionAndDistance, reachableCalls, wrongTargetCall,
} from './JtacCalls'

beforeEach(() => stubBrowser())
afterEach(() => vi.unstubAllGlobals())

const TASKS = SCENARIO_CATALOG.flatMap(scenario => scenario.cas?.tasks ?? [])

/** What is left of a line once case and punctuation are gone. */
const words = (text: string) => text.replace(/[.,!?]/g, ' ').replace(/\s+/g, ' ').trim().toLowerCase()

/** The six reasons, in the order a combined call gives them. */
const KINDS: SpokenKind[] = [
  'ATTACK_HEADING', 'MIN_ALTITUDE', 'MAX_ALTITUDE', 'RESTRICTED_SECTOR', 'WRONG_ORDNANCE', 'WRONG_TARGET',
]
const REASONS = ['off heading', 'below minimum', 'above maximum', 'restricted area', 'wrong ordnance', 'wrong target']
/** Every set of them but the empty one, with the sentence it should make. */
const COMBINATIONS = Array.from({ length: (1 << KINDS.length) - 1 }, (_, i) => {
  const picked = (_value: unknown, bit: number) => Boolean((i + 1) & (1 << bit))
  const said = REASONS.filter(picked).join(', ')
  return { kinds: KINDS.filter(picked), sentence: `${said[0]!.toUpperCase()}${said.slice(1)}.` }
})
const ABORT_LEAD = 'Abort, abort, abort. '
/** A wrong vehicle's direction comes with its reason. */
const WHERE = { direction: 'north', metres: 300 }
const FROM_VEHICLE = ' From that vehicle, target is north three hundred.'
const WRONG_HIT = 'Negative! You are hitting the wrong target.'
const whereFor = (kinds: readonly SpokenKind[]) => kinds.includes('WRONG_TARGET') ? WHERE : undefined
/** What is said for a set of reasons; a wrong vehicle on its own, and not as an abort, has its own words. */
function saidFor({ kinds, sentence }: (typeof COMBINATIONS)[number], abort: boolean): string {
  const reasons = kinds.join() === 'WRONG_TARGET' && !abort ? WRONG_HIT : sentence
  return `${abort ? ABORT_LEAD : ''}${reasons}${whereFor(kinds) ? FROM_VEHICLE : ''}`
}
/** The distances that have a clip, each in one direction or another. */
const DISTANCES: [number, string][] = [
  [50, 'fifty'], [100, 'one hundred'], [200, 'two hundred'], [300, 'three hundred'], [400, 'four hundred'],
  [500, 'five hundred'], [600, 'six hundred'], [700, 'seven hundred'], [800, 'eight hundred'],
  [900, 'nine hundred'], [1000, 'one thousand'], [1500, 'one thousand five hundred'], [2000, 'two thousand'],
  [3000, 'three thousand'], [4000, 'four thousand'], [5000, 'five thousand'], [6000, 'six thousand'],
  [7000, 'seven thousand'], [8000, 'eight thousand'], [9000, 'nine thousand'],
]
const COMPASS = ['north', 'north east', 'east', 'south east', 'south', 'south west', 'west', 'north west']
const LOCK_LINES = DISTANCES.map(([, said], i) =>
  `Negative, wrong target. From that vehicle, target is ${COMPASS[i % 8]} ${said}.`)
const CHECK_FIRE_LINES = DISTANCES.map(([, said], i) => `Check fire! Friendlies ${COMPASS[i % 8]}, ${said}.`)

/** A correction's distance as said: fifty, or thousands and hundreds. */
const COUNT_WORDS = ['one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine']
const correctionWords = (metres: number): string => metres === 50 ? 'fifty' : [
  metres >= 1000 ? `${COUNT_WORDS[Math.floor(metres / 1000) - 1]} thousand` : '',
  metres % 1000 ? `${COUNT_WORDS[(metres % 1000) / 100 - 1]} hundred` : '',
].filter(Boolean).join(' ')
/** A damage report with a correction: every distance to 9,900 m, the effects and directions in turn. */
const CORRECTED_REPORTS = [50, ...Array.from({ length: 99 }, (_, i) => (i + 1) * 100)].map((metres, i) =>
  `${['Damage only', 'No targets destroyed', 'No effect'][i % 3]}. From hits, ${COMPASS[i % 8]} ` +
  `${correctionWords(metres)}. Two tanks remaining`)

describe('the JTAC attack calls', () => {
  it('every reachable JTAC call has clips that say its text', async () => {
    const shown: RadioStart[] = []
    const r = bundledRadio(start => shown.push(start))
    // Every combination of the six reasons, said plainly and as an abort; the lock warning and the
    // near-miss check-fire at every distance, and the damage report with every correction.
    const wanted = [
      ...[false, true].flatMap(abort => COMBINATIONS.map(c => `Axe 21: ${saidFor(c, abort)}`)),
      ...[...LOCK_LINES, ...CHECK_FIRE_LINES, ...CORRECTED_REPORTS].map(line => `Axe 21: ${line}`),
    ]
    expect(wanted).toHaveLength(266)
    expect(reachableCalls('Axe 21').map(call => call.text).sort().join(' | ')).toBe(wanted.sort().join(' | '))
    for (const { brief } of TASKS) {
      const calls = reachableCalls(brief.jtac)
      for (const call of calls) {
        const clips = call.clips.map(id => manifest.clips.find(c => c.id === id))
        expect(call.clips.length, call.text).toBeGreaterThan(0)
        expect(clips.map(c => c?.id ?? 'missing').join(' '), `radioManifest.json lacks a clip of "${call.text}"`).toBe(call.clips.join(' '))
        const sign = `${brief.jtac}: `
        expect(call.text.startsWith(sign), call.text).toBe(true)
        expect(words(clips.map(c => c!.phrase).join(' ')), call.text).toBe(words(call.text.slice(sign.length)))

        const before = shown.length
        const outcome = r.voice.play(call)
        for (let i = 0; i < 20 && shown.length === before; i++) await pending()
        expect(shown.slice(before), call.text).toMatchObject([{ text: call.text, audible: true }])
        await r.advance(30)
        await expect(outcome).resolves.toBe('completed')
      }
    }
  })
})

describe('where the target is from a wrong vehicle', () => {
  it('points from the truck to the target and not back', () => {
    const truck = { north: 100, east: 500 }
    const target = { north: 410, east: 540 }
    const reference = directionAndDistance(truck, target)!

    expect(reference).toEqual({ direction: 'north', metres: 300 })
    expect(directionAndDistance(target, truck)).toEqual({ direction: 'south', metres: 300 })
    expect(deviationRequest(['WRONG_TARGET'], 'Axe 21', false, reference).text)
      .toBe(`Axe 21: ${WRONG_HIT}${FROM_VEHICLE}`)
    expect(wrongTargetCall('Axe 21', reference).text)
      .toBe(`Axe 21: Negative, wrong target.${FROM_VEHICLE}`)
  })

  it('rounds to a hundred metres, or to fifty under seventy-five', () => {
    const from = { north: 0, east: 0 }
    const metres = [1, 74, 75, 149, 150, 449, 450].map(m => directionAndDistance(from, { north: 0, east: m })!.metres)
    expect(metres).toEqual([50, 50, 100, 100, 200, 400, 500])
    expect(directionAndDistance(from, { north: Number.NaN, east: 0 })).toBeNull()
  })

  it('has clips for every direction and every distance it can give', () => {
    const distances = [50, ...Array.from({ length: 99 }, (_, i) => (i + 1) * 100)]
    for (const direction of COMPASS) {
      for (const metres of distances) {
        for (const build of [wrongTargetCall, checkFireCall]) {
          const call = build('Axe 21', { direction, metres })
          const clips = call.clips.map(id => manifest.clips.find(c => c.id === id))
          expect(clips.length, call.text).toBeGreaterThan(0)
          expect(words(clips.map(c => c?.phrase ?? 'missing').join(' ')), call.text)
            .toBe(words(call.text.slice('Axe 21: '.length)))
        }
      }
    }
  })
})

const WRONG_ORDNANCE = 'Axe 21: Wrong ordnance.'

/** Open Field on the game's radio, with a bomb aboard that it did not ask for. */
async function sortieOnRadio(missing?: (path: string) => boolean) {
  const presented: RadioStart[] = []
  const r = bundledRadio(start => {
    presented.push(start)
    s.flight.presentRadio(start)
  }, { missing })
  const { stores } = buildStationLoadout(A10C, { W2: 'targeting_pod', W3: 'agm65d*3', E3: 'mk82*3' })
  const s = await createAttackRun(OPEN_FIELD, { stores, voice: r.voice })
  /** Everything written to the comms line. */
  const lines: string[] = []
  let line: string = s.flight.radioText
  Object.defineProperty(s.flight, 'radioText', {
    configurable: true,
    get: () => line,
    set: (text: string) => { line = text; lines.push(text) },
  })
  /** Let the clips load and the call go on the air. */
  const onAir = async () => { for (let i = 0; i < 10; i++) await pending() }
  const bombTank = async () => {
    await s.drop('mk82', s.tanksOf()[0]!, { heightM: 700, diveDeg: 30 })
    await onAir()
  }
  return {
    ...s, ...r, onAir, bombTank,
    /** The wrong-ordnance calls that reached the pilot. */
    said: () => presented.filter(start => start.text === WRONG_ORDNANCE),
    shown: () => lines.filter(text => text === WRONG_ORDNANCE),
    /** The same text as a caption over the gunsight, which a JTAC call must not add. */
    captions: () => s.hud.showCaption.mock.calls.filter(call => call[0] === WRONG_ORDNANCE),
  }
}

describe('the wrong-ordnance call on a sortie', () => {
  it('plays the bundled clip with one matching comms line', async () => {
    const s = await sortieOnRadio()

    await s.bombTank()

    expect(s.said()).toMatchObject([{ audible: true }])
    expect(s.shown()).toHaveLength(1)
    expect(s.captions()).toEqual([])
  })

  it('a missing clip shows exactly one matching comms line', async () => {
    const s = await sortieOnRadio(path => path.includes('why_ordnance'))

    await s.bombTank()

    expect(s.said()).toMatchObject([{ audible: false, durationSec: TEXT_HOLD_SEC }])
    expect(s.shown()).toHaveLength(1)
    await s.advance(TEXT_HOLD_SEC)
    await s.quiet()
    expect(s.shown()).toHaveLength(1)
    expect(s.captions()).toEqual([])
  })

  it('a paused game holds the call and shows it once on resume', async () => {
    const s = await sortieOnRadio()
    s.setState('suspended')

    await s.bombTank()
    expect(s.shown()).toEqual([])

    s.setState('running')
    await s.onAir()
    expect(s.shown()).toHaveLength(1)
  })

  it('leaving the sortie withdraws a call still waiting', async () => {
    const s = await sortieOnRadio()
    s.setState('suspended')
    await s.bombTank()

    s.flight.dispose()
    s.setState('running')
    await s.onAir()

    expect(s.shown()).toEqual([])
    expect(s.said()).toEqual([])
  })
})

describe('the JTAC call policy', () => {
  const made = () => {
    const said: RadioRequest[] = []
    const policy = new JtacCallPolicy((request, heard) => { said.push(request); heard() })
    const texts = () => said.map(request => request.text)
    const mistake = (run: object, kind: SpokenKind, t: number) => {
      const deviation = { kind, t, spoken: false }
      policy.confirm(run, deviation, 'Axe 21', false)
      return deviation
    }
    return { policy, said, texts, mistake }
  }
  const settled = () => Infinity

  it('arrival order does not change the wording', () => {
    const five = KINDS.slice(0, 5)
    for (const kinds of [five, [...five].reverse(), [five[4]!, five[2]!, five[0]!, five[3]!, five[1]!]]) {
      const p = made()
      const run = {}
      kinds.forEach((kind, i) => p.mistake(run, kind, 10 + i / 10))
      p.policy.tick(20, settled)

      expect(p.texts()).toEqual([
        'Axe 21: Off heading, below minimum, above maximum, restricted area, wrong ordnance.',
      ])
    }
  })

  it('says every combination of reasons as one sentence on the clips for it', () => {
    for (const combination of COMBINATIONS) {
      const { kinds } = combination
      const call = deviationRequest(kinds, 'Axe 21', false, whereFor(kinds))
      const abort = deviationRequest(kinds, 'Axe 21', true, whereFor(kinds))

      expect(call.text).toBe(`Axe 21: ${saidFor(combination, false)}`)
      expect(abort.text).toBe(`Axe 21: ${saidFor(combination, true)}`)
      // The wrong vehicle's own words give way to the reason once an abort leads.
      if (kinds.join() !== 'WRONG_TARGET') expect(abort.clips).toEqual(['jtac.abort', ...call.clips])
      const clips = abort.clips.map(id => manifest.clips.find(c => c.id === id))
      expect(words(clips.map(c => c!.phrase).join(' ')), abort.text).toBe(words(saidFor(combination, true)))
    }
  })

  it('waits for the window to close and for every release that could still join it', () => {
    const p = made()
    const run = {}
    const heading = p.mistake(run, 'ATTACK_HEADING', 10)
    p.policy.tick(10.9, settled)
    // A release from before the window's end has not been judged yet.
    p.policy.tick(30, () => 10.5)
    expect(p.texts()).toEqual([])
    expect(heading.spoken).toBe(false)

    p.policy.tick(31, () => 12)

    expect(p.texts()).toEqual(['Axe 21: Off heading.'])
    expect(heading.spoken).toBe(true)
  })

  it('a closing pass is called with what is known, once', () => {
    const p = made()
    const run = {}
    p.mistake(run, 'MIN_ALTITUDE', 10)
    p.policy.close(run)
    p.policy.close(run)
    p.mistake(run, 'ATTACK_HEADING', 10)
    p.policy.tick(20, settled)

    expect(p.texts()).toEqual(['Axe 21: Below minimum.'])
  })

  it('gives a warned vehicle hit late in a run a call of its own', () => {
    for (const warned of [true, false]) {
      const p = made()
      const run = {}
      p.mistake(run, 'ATTACK_HEADING', 10)
      p.policy.confirm(run, { kind: 'WRONG_TARGET', t: 15, spoken: false }, 'Axe 21', false,
        { where: () => WHERE, warned })
      p.policy.tick(20, settled)

      expect(p.texts()).toEqual(['Axe 21: Off heading.',
        ...(warned ? [`Axe 21: ${WRONG_HIT}${FROM_VEHICLE}`] : [])])
    }
  })

  it('says nothing of a wrong vehicle with no target left, and the rest as usual', () => {
    const gone = { where: () => null, warned: false }
    const p = made()
    const run = {}
    p.mistake(run, 'ATTACK_HEADING', 10)
    p.policy.confirm(run, { kind: 'WRONG_TARGET', t: 10, spoken: false }, 'Axe 21', false, gone)
    p.policy.tick(20, settled)

    expect(p.texts()).toEqual(['Axe 21: Off heading.'])
  })

  it('a hushed mistake is never said and still counts towards an abort', () => {
    const p = made()
    p.mistake({}, 'MIN_ALTITUDE', 10)
    p.policy.hush()
    p.policy.tick(20, settled)
    expect(p.texts()).toEqual([])

    p.mistake({}, 'MIN_ALTITUDE', 30)
    p.policy.tick(40, settled)

    expect(p.texts()).toEqual(['Axe 21: Abort, abort, abort. Below minimum.'])
    expect(p.said[0]).toMatchObject({ priority: 'abort', maxAgeSec: 5 })
    expect(p.said[0]!.key).toBeUndefined()
  })
})

const CHECK_FIRE_LINE = 'Axe 21: Check fire, check fire, friendlies'
const HEADING = 'Axe 21: Off heading.'
const MINIMUM = 'Axe 21: Below minimum.'
const ABORT_HEADING = 'Axe 21: Abort, abort, abort. Off heading.'
const AWACS = 'AWACS: Incoming missile'

/**
 * The policy on the game's radio. `hold` names a clip whose load waits until
 * `release`; `missing` names one that is not there.
 */
function policyOnRadio(hold?: string, missing?: string) {
  let release = () => {}
  const held = new Promise<void>(done => { release = done })
  const starts: string[] = []
  /** The lines shown with no voice. */
  const silent: string[] = []
  const r = bundledRadio(start => {
    starts.push(start.text)
    if (!start.audible) silent.push(start.text)
  }, {
    gate: path => hold && path.endsWith(`${hold}.wav`) ? held : Promise.resolve(),
    missing: path => Boolean(missing) && path.endsWith(`${missing}.wav`),
  })
  /** How each call ended, by its text. */
  const ended: string[] = []
  const play = (request: RadioRequest) => {
    void r.voice.play(request).then(outcome => ended.push(`${request.text} ${outcome}`))
  }
  const policy = new JtacCallPolicy((request, heard) => play({ ...request, onStart: heard }))
  /** Confirm a mistake on a run and make its call. */
  const mistake = (run: object, kind: SpokenKind) => {
    const deviation = { kind, t: 0, spoken: false }
    policy.confirm(run, deviation, 'Axe 21', false)
    policy.tick(10, () => Infinity)
    return deviation
  }
  /** The check-fire, which nothing cuts off; `withdraw` takes it off the air early. */
  const checkFire = () => {
    const controller = new AbortController()
    play({
      speaker: 'jtac', text: CHECK_FIRE_LINE, clips: ['jtac.check_fire'], priority: 'checkfire',
      signal: controller.signal,
    })
    return () => controller.abort()
  }
  const settle = async () => { for (let i = 0; i < 10; i++) await pending() }
  const run = async (sec: number) => {
    await settle()
    for (let t = 0; t < sec; t += 0.25) {
      await r.advance(0.25)
      await settle()
    }
  }
  return { ...r, policy, mistake, checkFire, play, release, settle, run, starts, silent, ended }
}

/** A run whose heading mistake has been made once before, so the next is an abort. */
function repeatOffender(p: ReturnType<typeof policyOnRadio>) {
  p.policy.confirm({}, { kind: 'ATTACK_HEADING', t: 0, spoken: false }, 'Axe 21', true)
}

describe('independent JTAC calls on the real queue', () => {
  it('a warning and different mistake both start behind check-fire', async () => {
    const p = policyOnRadio()
    p.checkFire()
    await p.settle()
    const run = {}
    p.policy.warn(run, 'ATTACK_HEADING', 'Axe 21')
    const low = p.mistake(run, 'MIN_ALTITUDE')
    await p.settle()
    expect(p.starts).toEqual([CHECK_FIRE_LINE])
    expect(low.spoken).toBe(false)

    await p.run(8)

    expect(p.starts).toEqual([CHECK_FIRE_LINE, HEADING, MINIMUM])
    expect(p.ended).toEqual([`${CHECK_FIRE_LINE} completed`, `${HEADING} completed`, `${MINIMUM} completed`])
    expect(low.spoken).toBe(true)
  })

  it('a missile warning cuts off a mistake call and not an abort', async () => {
    const p = policyOnRadio()
    p.mistake({}, 'MIN_ALTITUDE')
    await p.settle()
    p.play(radioCalls.awacsIncomingMissile())
    await p.settle()
    expect(p.starts).toEqual([MINIMUM, AWACS])

    const q = policyOnRadio()
    repeatOffender(q)
    q.mistake({}, 'ATTACK_HEADING')
    await q.settle()
    q.play(radioCalls.awacsIncomingMissile())
    await q.settle()
    expect(q.starts).toEqual([ABORT_HEADING])
  })

  it('a queued or loading abort survives a later urgent call', async () => {
    const queued = policyOnRadio()
    const withdraw = queued.checkFire()
    await queued.settle()
    repeatOffender(queued)
    const off = queued.mistake({}, 'ATTACK_HEADING')
    queued.policy.warn({}, 'MIN_ALTITUDE', 'Axe 21')
    queued.play(radioCalls.awacsIncomingMissile())
    withdraw()
    await queued.run(8)

    expect(queued.starts).toEqual([CHECK_FIRE_LINE, ABORT_HEADING, AWACS, MINIMUM])
    expect(queued.ended.join()).not.toContain('superseded')
    expect(off.spoken).toBe(true)

    // Its reason still loading, the abort is overtaken by check-fire alone.
    const loading = policyOnRadio('jtac.why_heading_end')
    repeatOffender(loading)
    const late = loading.mistake({}, 'ATTACK_HEADING')
    loading.policy.warn({}, 'MIN_ALTITUDE', 'Axe 21')
    await loading.settle()
    expect(loading.starts).toEqual([])
    const clear = loading.checkFire()
    await loading.settle()
    expect(loading.starts).toEqual([CHECK_FIRE_LINE])
    loading.release()
    clear()
    await loading.run(8)

    expect(loading.starts).toEqual([CHECK_FIRE_LINE, ABORT_HEADING, MINIMUM])
    expect(loading.ended.join()).not.toContain('superseded')
    expect(late.spoken).toBe(true)
  })

  it.each([[undefined, []], ['jtac.abort', [ABORT_HEADING]]])(
    'an abort is one line, voiced unless a clip is missing: %s', async (missing, silent) => {
      const p = policyOnRadio(undefined, missing)
      repeatOffender(p)
      const off = p.mistake({}, 'ATTACK_HEADING')

      await p.run(8)

      expect(p.starts).toEqual([ABORT_HEADING])
      expect(p.silent).toEqual(silent)
      expect(off.spoken).toBe(true)
    })

  it('a loading warning survives check-fire and a different queued mistake', async () => {
    const p = policyOnRadio('jtac.why_heading_end')
    p.policy.warn({}, 'ATTACK_HEADING', 'Axe 21')
    p.mistake({}, 'MIN_ALTITUDE')
    await p.settle()
    expect(p.starts).toEqual([])
    p.checkFire()
    await p.settle()
    p.release()
    await p.run(8)

    expect(p.starts).toEqual([CHECK_FIRE_LINE, HEADING, MINIMUM])
    expect(p.ended).toEqual([`${CHECK_FIRE_LINE} completed`, `${HEADING} completed`, `${MINIMUM} completed`])
  })

  it('a call that waits past its age is never shown, nor marked as said', async () => {
    const p = policyOnRadio()
    p.checkFire()
    await p.settle()
    const low = p.mistake({}, 'MIN_ALTITUDE')
    await p.advance(JTAC_CALL_MAX_AGE_SEC + 1)
    await p.settle()

    expect(p.starts).toEqual([CHECK_FIRE_LINE])
    expect(p.ended).toContain(`${MINIMUM} expired`)
    expect(low.spoken).toBe(false)
  })

  it('a run asks for each kind once, warned or confirmed', async () => {
    const p = policyOnRadio()
    const run = {}
    p.policy.warn(run, 'ATTACK_HEADING', 'Axe 21')
    p.policy.warn(run, 'ATTACK_HEADING', 'Axe 21')
    p.mistake(run, 'ATTACK_HEADING')
    p.mistake(run, 'ATTACK_HEADING')
    await p.run(8)

    expect(p.starts).toEqual([HEADING])
  })

  it('calls still waiting when the radio goes say nothing', async () => {
    const p = policyOnRadio()
    p.checkFire()
    await p.settle()
    const low = p.mistake({}, 'MIN_ALTITUDE')
    p.voice.dispose()
    await p.run(8)

    expect(p.starts).toEqual([CHECK_FIRE_LINE])
    expect(p.ended).toContain(`${MINIMUM} cancelled`)
    expect(low.spoken).toBe(false)
  })
})

it('wrong-target abort keeps the direction after a queued lock warning', async () => {
  const s = await sortieOnRadio()
  const [truck, other] = s.units.filter(u => u.role === 'NEUTRAL')
  const heard: string[] = []
  const present = s.flight.presentRadio.bind(s.flight)
  s.flight.presentRadio = (start: RadioStart) => {
    heard.push(start.text)
    present(start)
  }
  const flyOn = async (sec: number) => {
    await s.flySec(sec)
    await s.onAir()
  }
  /** Let everything on the air and waiting play out. */
  const drain = async () => {
    for (let i = 0; i < 40; i++) {
      await s.advance(1)
      await s.onAir()
    }
  }
  s.aim.at = s.place(truck!)
  await s.burst(s.place(truck!), 75)
  await s.quiet()
  await s.onAir()
  await drain()
  expect(heard.filter(text => /wrong target/i.test(text))).toHaveLength(1)

  // The next pass, under a check-fire: the lock warning waits, and then the hit.
  const from = heard.length
  const asked = vi.spyOn(s.voice, 'play')
  void s.voice.play({
    speaker: 'jtac', text: CHECK_FIRE_LINE, clips: ['jtac.check_fire'], priority: 'checkfire',
  })
  await s.onAir()
  s.aim.at = s.place(other!)
  s.player.targetingPod.toggle()
  expect(s.player.targetingPod.lockEntity(other!.entityId, s.em.getGroundTargets())).toBe(true)
  await flyOn(3.5)
  await s.burst(s.place(other!), 75)
  await flyOn(2)
  expect(heard.slice(from)).toEqual([CHECK_FIRE_LINE])
  const queued = asked.mock.calls.map(([request]) => request.text).filter(text => /wrong target/i.test(text))
  expect(queued).toEqual([
    'Axe 21: Negative, wrong target. From that vehicle, target is east four hundred.',
    'Axe 21: Abort, abort, abort. Wrong target. From that vehicle, target is east four hundred.',
  ])
  await drain()

  expect(heard.slice(from, from + 2)).toEqual([
    CHECK_FIRE_LINE,
    'Axe 21: Abort, abort, abort. Wrong target. From that vehicle, target is east four hundred.',
  ])
})
