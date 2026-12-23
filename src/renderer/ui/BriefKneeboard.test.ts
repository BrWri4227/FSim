import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { RadioOutcome, RadioRequest } from '../audio/RadioVoice'
import { DEV_TASKING, briefLines, briefRestrictions, type CasBrief } from '../mission/cas/Brief'
import { BriefSequencer, type BriefRadio } from '../mission/cas/BriefSequencer'
import { BriefKneeboard, kneeboardRows } from './BriefKneeboard'
import { DEPOT_RIDGE_CAS } from '../mission/cas/CasCatalog'

/** Just enough DOM for the card. Writing markup into it fails the test. */
class FakeElement {
  style = { cssText: '' }
  hidden = false
  children: FakeElement[] = []
  removed = false
  private own = ''
  get textContent(): string { return this.own + this.children.map(c => c.textContent).join('\n') }
  set textContent(value: string) { this.own = value; this.children = [] }
  set innerHTML(_: string) { throw new Error('the kneeboard must not write markup') }
  append(...nodes: FakeElement[]): void { this.children.push(...nodes) }
  replaceChildren(...nodes: FakeElement[]): void { this.children = nodes }
  remove(): void { this.removed = true }
}

let host: FakeElement

beforeEach(() => {
  vi.stubGlobal('document', { createElement: () => new FakeElement() })
  host = new FakeElement()
})
afterEach(() => vi.unstubAllGlobals())

/** A radio that airs one line at a time and finishes it when the test says so. */
function radio() {
  let finish: ((outcome: RadioOutcome) => void) | null = null
  const fake: BriefRadio = {
    play: (request: RadioRequest) => new Promise<RadioOutcome>(resolve => {
      finish = resolve
      request.signal?.addEventListener('abort', () => resolve('cancelled'), { once: true })
      request.onStart?.({ speaker: request.speaker, text: request.text, audible: true, durationSec: 1 })
    }),
    whenIdle: () => Promise.resolve(),
  }
  const complete = async (): Promise<void> => {
    finish!('completed')
    await new Promise(done => setTimeout(done, 0))
  }
  return { fake, complete }
}

function card(brief: CasBrief = DEV_TASKING) {
  const air = radio()
  const board = new BriefKneeboard(brief, 'F7 close   F6 say again', host as unknown as HTMLElement)
  const sequencer: BriefSequencer = new BriefSequencer(air.fake, () => board.update(sequencer))
  const root = host.children.at(-1)!
  return { board, sequencer, root, text: () => root.textContent, ...air }
}

const values = (s: BriefSequencer) => kneeboardRows(s).map(row => row.value)

describe('restrictions', () => {
  it('lists the depot altitude limits and egress heading', () => {
    expect(card(DEPOT_RIDGE_CAS.tasks[0]!.brief).text())
      .toContain('Altitude 6000 to 15000 ft\nEgress heading 240 to 300')
  })
})

describe('progressive reveal', () => {
  it('lists all nine rows and fills each as its line goes on the air', async () => {
    const { sequencer, complete } = card()
    const all = briefLines(DEV_TASKING).map(line => line.value)
    sequencer.start(DEV_TASKING)
    expect(kneeboardRows(sequencer).map(row => row.label)).toEqual(briefLines(DEV_TASKING).map(l => l.label))
    expect(values(sequencer)).toEqual([all[0], ...Array(8).fill(null)])
    await complete()
    await complete()
    expect(values(sequencer)).toEqual([...all.slice(0, 3), ...Array(6).fill(null)])
    expect(kneeboardRows(sequencer).filter(row => row.onAir).map(row => row.number)).toEqual([3])
    for (let line = 3; line <= 9; line++) await complete()
    expect(values(sequencer)).toEqual(all)
    expect(kneeboardRows(sequencer).some(row => row.onAir)).toBe(false)
  })

  it('puts the tasking laser code on the card without a spoken line for it', () => {
    const { text, sequencer } = card({ ...DEV_TASKING, laserCode: 1234 })
    expect(text()).toContain('Laser code 1234')
    sequencer.start(DEV_TASKING)
    expect(sequencer.lines).toHaveLength(9)
    expect(sequencer.lines.some(line => /laser/i.test(line.phrase))).toBe(false)
    sequencer.stop()
  })

  it('shows the briefed values, restrictions and remarks on the card', async () => {
    const { sequencer, text, complete } = card()
    sequencer.start(DEV_TASKING)
    expect(text()).not.toContain('FS 468 625')
    for (const restriction of briefRestrictions(DEV_TASKING)) expect(text()).toContain(restriction)
    for (const remark of DEV_TASKING.remarks) expect(text()).toContain(remark)
    for (let line = 1; line <= 9; line++) await complete()
    for (const line of briefLines(DEV_TASKING)) expect(text()).toContain(line.value)
  })
})

describe('review', () => {
  it('keeps what was delivered through Say Again and marks the line being repeated', async () => {
    const { sequencer, complete, text } = card()
    sequencer.start(DEV_TASKING)
    for (let line = 1; line <= 6; line++) await complete()
    const seen = values(sequencer)
    sequencer.sayAgain()
    expect(values(sequencer)).toEqual(seen)
    expect(kneeboardRows(sequencer).filter(row => row.onAir).map(row => row.number)).toEqual([1])
    expect(text()).toContain('FS 468 625')
  })
})

describe('tasking reset', () => {
  it('forgets the delivered lines when a new tasking starts', async () => {
    const { sequencer, complete, text } = card()
    sequencer.start(DEV_TASKING)
    for (let line = 1; line <= 9; line++) await complete()
    sequencer.start({ ...DEV_TASKING, target: { ...DEV_TASKING.target, north: 9100, east: -2300 } })
    expect(values(sequencer).slice(1)).toEqual(Array(8).fill(null))
    expect(text()).not.toContain('FS 468 625')
    sequencer.stop()
    expect(kneeboardRows(sequencer)).toEqual([])
  })

  it('comes off the screen with its tasking', () => {
    const { board, root } = card()
    board.dispose()
    expect(root.removed).toBe(true)
  })
})

describe('the card', () => {
  it('opens and closes on request and steps aside without forgetting that', () => {
    const { board } = card()
    expect(board.visible).toBe(false)
    board.toggle()
    expect(board.visible).toBe(true)
    board.setSuppressed(true)
    expect(board.visible).toBe(false)
    board.setSuppressed(false)
    expect(board.visible).toBe(true)
    board.toggle()
    expect(board.visible).toBe(false)
  })

  it('takes no pointer input, so it never blocks the controls under it', () => {
    const { root } = card()
    expect(root.style.cssText).toContain('pointer-events:none')
  })

  it('shows authored markup as plain text', () => {
    const hostile = '<img src=x onerror=alert(1)>'
    const brief: CasBrief = { ...DEV_TASKING, jtac: hostile, remarks: [hostile], ip: { ...DEV_TASKING.ip, name: hostile } }
    const { sequencer, text } = card(brief)
    sequencer.start(brief)
    expect(text().split(hostile).length - 1).toBe(3)
  })
})
