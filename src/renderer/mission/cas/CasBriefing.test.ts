/**
 * A CAS selection from its mission card to the flight: the real App, mission
 * select, briefing and loadout screens on a stub DOM. Only the flight and the
 * loading screen are replaced, to capture what the flight would be given.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const flights = vi.hoisted(() => [] as unknown[][])

vi.mock('../../FlightSession', () => ({
  FlightSession: class {
    constructor(...args: unknown[]) { flights.push(args) }
    start(): void {}
    dispose(): void {}
    continueFlying(): void {}
  },
}))
vi.mock('../../ui/LoadingScreen', () => ({
  LoadingScreen: class {
    painted(): Promise<void> { return Promise.resolve() }
    finish(): void {}
    dispose(): void {}
  },
}))
vi.mock('../../ui/HandlingCard', () => ({ handlingCard: () => document.createElement('div') }))

import { App } from '../../App'
import { A10C } from '../../data/aircraft/a10c'
import { buildPreset } from '../../data/hardpoints/presets'
import { buildStationLoadout } from '../../data/weapons/stationLoadout'
import { loadoutFor, loadSettings, saveLoadoutFor, saveSettings } from '../../persistence'
import { createMemoryBackend, setStorageBackend } from '../../persistence/Storage'
import type { ScenarioDescriptor } from '../../types/mission'
import type { LoadedStore } from '../../types/weapons'
import type { FlightOptions } from '../../FlightSession'
import { OPEN_FIELD } from '../scenarios'
import { OPEN_FIELD_CAS } from './CasCatalog'
import { briefLines } from './Brief'

/** What the screens put on a canvas. */
class ContextStub {
  texts: string[] = []
  fillStyle: unknown = ''
  strokeStyle: unknown = ''
  lineWidth = 1
  font = ''
  textAlign = 'left'
  textBaseline = 'alphabetic'
  lineJoin = 'miter'
  fillText = (text: string): void => { this.texts.push(text) }
  strokeText(): void {}
  fillRect(): void {}
  strokeRect(): void {}
  beginPath(): void {}
  closePath(): void {}
  moveTo(): void {}
  lineTo(): void {}
  arc(): void {}
  fill(): void {}
  stroke(): void {}
  setLineDash(): void {}
}

class NodeStub {
  style: Record<string, string> = {}
  dataset: Record<string, string> = {}
  attributes = new Map<string, string>()
  children: NodeStub[] = []
  textContent = ''
  value = ''
  title = ''
  type = ''
  width = 0
  height = 0
  disabled = false
  hidden = false
  focused = false
  onclick?: () => void
  onchange?: () => void
  oninput?: () => void
  readonly context = new ContextStub()
  private html = ''

  constructor(readonly tag: string, private parent?: NodeStub) {}

  get innerHTML(): string { return this.html }
  set innerHTML(html: string) { this.html = html; this.children = [] }
  get options(): NodeStub[] { return this.children }
  get firstElementChild(): NodeStub | null { return this.children[0] ?? null }
  get descendants(): NodeStub[] { return this.children.flatMap(child => [child, ...child.descendants]) }
  appendChild(node: NodeStub): void { node.parent = this; this.children.push(node) }
  append(...nodes: Array<NodeStub | string>): void {
    for (const node of nodes) {
      if (typeof node === 'string') this.textContent += node
      else this.appendChild(node)
    }
  }
  add(node: NodeStub): void { this.appendChild(node) }
  replaceChildren(): void { this.children = [] }
  removeChild(node: NodeStub): void { this.children = this.children.filter(child => child !== node) }
  remove(): void { this.parent?.removeChild(this) }
  setAttribute(name: string, value: string): void { this.attributes.set(name, value) }
  getContext(): ContextStub { return this.context }
  focus(): void { this.focused = true }
  querySelector(selector: string): NodeStub | undefined {
    const preset = selector.match(/^\[data-loadout-preset="([A-Z_]+)"\]$/)?.[1]
    return this.descendants.find(node => preset ? node.dataset.loadoutPreset === preset : node.tag === selector)
  }
}

let body: NodeStub
let keys: Set<(event: unknown) => void>

const all = () => body.descendants
const maybe = (label: string) => all().find(node => node.textContent === label)
const find = (label: string) => {
  const node = maybe(label)
  expect(node, `nothing reads "${label}"`).toBeDefined()
  return node!
}
const click = (label: string) => find(label).onclick!()
const reads = (part: string) => all().some(node => node.textContent.includes(part) || node.innerHTML.includes(part))
const preset = (id: string) => all().find(node => node.dataset.loadoutPreset === id)!
const mapTexts = () => all().filter(node => node.tag === 'canvas').flatMap(node => node.context.texts)
const press = (key: string) => [...keys].forEach(handler => handler({ key, preventDefault() {} }))

/** Choose a card on the real mission select screen. */
function card(name: string): NodeStub {
  const node = all().find(n => n.onclick && (n.innerHTML.includes(name) || n.children.some(c => c.textContent === name)))
  expect(node, `no card "${name}"`).toBeDefined()
  return node!
}

function openMissionSelect(): App {
  const app = new App()
  app['enterMissionSelect']()
  return app
}

function chooseOpenField(): App {
  const app = openMissionSelect()
  card('Open Field').onclick!()
  click('CONTINUE TO BRIEFING')
  return app
}

interface Flown {
  spec: { id: string }
  stores: LoadedStore[]
  scenario: ScenarioDescriptor
  options: FlightOptions
}

/** Press Launch and wait for the flight to be built. */
async function launch(): Promise<Flown> {
  const before = flights.length
  click('LAUNCH MISSION')
  await Promise.resolve()
  expect(flights).toHaveLength(before + 1)
  const [spec, stores, scenario, , , , options] = flights.at(-1)!
  return { spec, stores, scenario, options } as Flown
}

const TANK_KILLER = buildStationLoadout(A10C, buildPreset(A10C, 'TANK_KILLER')).stores

beforeEach(() => {
  flights.length = 0
  body = new NodeStub('body')
  keys = new Set()
  vi.stubGlobal('document', {
    body,
    createElement: (tag: string) => new NodeStub(tag),
    getElementById: () => new NodeStub('div'),
    addEventListener: (type: string, handler: (event: unknown) => void) => { if (type === 'keydown') keys.add(handler) },
    removeEventListener: (type: string, handler: (event: unknown) => void) => { if (type === 'keydown') keys.delete(handler) },
  })
  vi.stubGlobal('window', { addEventListener() {}, removeEventListener() {} })
  vi.stubGlobal('Option', function (text: string, value: string) {
    return Object.assign(new NodeStub('option'), { textContent: text, value })
  })
  setStorageBackend(createMemoryBackend())
  saveSettings({ lastAircraftId: 'f16c', lastTimeOfDay: 'DUSK', lastWeatherPreset: 'CLEAR' })
  saveLoadoutFor('a10c', { W1: 'aim9x' })
})

afterEach(() => {
  setStorageBackend(null)
  vi.unstubAllGlobals()
})

describe('Open Field from its card', () => {
  it('opens a briefing with the mission, the recommended load and a map before the loadout', () => {
    chooseOpenField()

    expect(flights).toHaveLength(0)
    expect(find(OPEN_FIELD_CAS.situation)).toBeDefined()
    expect(find(OPEN_FIELD_CAS.threats)).toBeDefined()
    expect(reads('Scattered')).toBe(true)
    expect(reads('Day')).toBe(true)
    expect(reads(`${A10C.displayName}, Tank killer`)).toBe(true)
    expect(reads('AGM-65D')).toBe(true)
    expect(find('AIR START NEAR IP').attributes.get('aria-pressed')).toBe('true')
    expect(find('RUNWAY START').attributes.get('aria-pressed')).toBe('false')
    expect(find('CONTINUE TO LOADOUT').focused).toBe(true)

    const grid = briefLines(OPEN_FIELD.brief!)[5]!.value
    expect(mapTexts()).toEqual(expect.arrayContaining(['IP Granite', `TGT ${grid}`]))
    expect(mapTexts()).not.toContain('FRIENDLY')
  })

  it('reaches an editable A-10 with the Tank killer load and launches at the air start', async () => {
    chooseOpenField()
    click('CONTINUE TO LOADOUT')

    expect(preset('TANK_KILLER').textContent).toContain('Equipped')
    expect(all().some(node => node.innerHTML.includes(A10C.displayName) && node.innerHTML.includes('RECOMMENDED'))).toBe(true)
    expect(all().some(node => node.attributes.get('aria-label') === 'Station W3' && node.value === 'agm65d*3')).toBe(true)

    const flown = await launch()
    expect(flown.spec.id).toBe('a10c')
    expect(flown.stores).toEqual(TANK_KILLER)
    expect(flown.scenario.id).toBe('cas_open_field')
    expect(flown.scenario.playerSpawn).toEqual(OPEN_FIELD_CAS.starts.air)
    expect(flown.scenario.playerSpawn).not.toBe(OPEN_FIELD_CAS.starts.air)
    expect(flown.options).toMatchObject({ weather: 'SCATTERED', timeOfDay: 'DAY' })
  })

  it('launches from the runway when the toggle is set', async () => {
    chooseOpenField()
    click('RUNWAY START')
    expect(find('RUNWAY START').attributes.get('aria-pressed')).toBe('true')
    expect(find('AIR START NEAR IP').attributes.get('aria-pressed')).toBe('false')
    click('CONTINUE TO LOADOUT')

    const flown = await launch()
    expect(flown.scenario.playerSpawn).toEqual({ onRunway: true })
    expect(flown.options).toMatchObject({ weather: 'SCATTERED', timeOfDay: 'DAY' })
    expect(OPEN_FIELD.playerSpawn).toBe(OPEN_FIELD_CAS.starts.air)
  })

  it('goes back to mission select from the briefing, by button or Escape, and drops its key handler', () => {
    chooseOpenField()
    click('← CHANGE MISSION')
    expect(maybe('FSIM — SELECT MISSION')).toBeDefined()
    expect(keys.size).toBe(0)

    card('Open Field').onclick!()
    click('CONTINUE TO BRIEFING')
    press('Escape')
    expect(maybe('FSIM — SELECT MISSION')).toBeDefined()
    expect(keys.size).toBe(0)
  })

  it('leaves other missions going straight to the loadout', () => {
    openMissionSelect()
    expect(maybe('CONTINUE TO LOADOUT')).toBeDefined()
    click('CONTINUE TO LOADOUT')
    expect(maybe('LAUNCH MISSION')).toBeDefined()
    expect(loadSettings().lastAircraftId).toBe('f16c')
    expect(loadoutFor('a10c')).toEqual({ W1: 'aim9x' })
  })
})
