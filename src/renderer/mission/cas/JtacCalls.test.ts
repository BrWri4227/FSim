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
import { TEXT_HOLD_SEC, type RadioRequest, type RadioStart } from '../../audio/RadioVoice'
import manifest from '../../audio/radioManifest.json'
import { A10C } from '../../data/aircraft/a10c'
import { buildStationLoadout } from '../../data/weapons/stationLoadout'
import { OPEN_FIELD, SCENARIO_CATALOG } from '../scenarios'
import type { DeviationKind } from './casDebrief'
import { JtacCallPolicy, deviationRequest, reachableCalls } from './JtacCalls'

beforeEach(() => stubBrowser())
afterEach(() => vi.unstubAllGlobals())

const TASKS = SCENARIO_CATALOG.flatMap(scenario => scenario.cas?.tasks ?? [])

/** What is left of a line once case and punctuation are gone. */
const words = (text: string) => text.replace(/[.,!?]/g, ' ').replace(/\s+/g, ' ').trim().toLowerCase()

describe('the JTAC attack calls', () => {
  it('every reachable JTAC call has clips that say its text', async () => {
    const shown: RadioStart[] = []
    const r = bundledRadio(start => shown.push(start))
    // The wrong-weapon call and the four restriction calls.
    expect(reachableCalls('Axe 21').map(call => call.text).join(' ')).toBe(
      'Axe 21: Wrong ordnance. Axe 21: Off heading. Axe 21: Below minimum. Axe 21: Above maximum. ' +
      'Axe 21: Restricted area.')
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
        await r.advance(10)
        await expect(outcome).resolves.toBe('completed')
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
  const KINDS: DeviationKind[] = [
    'ATTACK_HEADING', 'MIN_ALTITUDE', 'MAX_ALTITUDE', 'RESTRICTED_SECTOR', 'WRONG_ORDNANCE',
  ]
  const REASONS = ['off heading', 'below minimum', 'above maximum', 'restricted area', 'wrong ordnance']
  const made = () => {
    const said: RadioRequest[] = []
    const policy = new JtacCallPolicy((request, heard) => { said.push(request); heard() })
    const texts = () => said.map(request => request.text)
    const mistake = (run: object, kind: DeviationKind, t: number) => {
      const deviation = { kind, t, spoken: false }
      policy.confirm(run, deviation, 'Axe 21', false)
      return deviation
    }
    return { policy, said, texts, mistake }
  }
  const settled = () => Infinity

  it('arrival order does not change the wording', () => {
    for (const kinds of [KINDS, [...KINDS].reverse(), [KINDS[4]!, KINDS[2]!, KINDS[0]!, KINDS[3]!, KINDS[1]!]]) {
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
    for (let mask = 1; mask < 1 << KINDS.length; mask++) {
      const picked = KINDS.filter((_, i) => mask & 1 << i)
      const sentence = REASONS.filter((_, i) => mask & 1 << i).join(', ')
      const call = deviationRequest(picked, 'Axe 21')

      expect(call.text).toBe(`Axe 21: ${sentence[0]!.toUpperCase()}${sentence.slice(1)}.`)
      const clips = call.clips.map(id => manifest.clips.find(c => c.id === id))
      expect(words(clips.map(c => c!.phrase).join(' ')), call.text).toBe(words(sentence))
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
