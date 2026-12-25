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
import { F16C } from '../../data/aircraft/f16c'
import { getAircraftById } from '../../data/aircraft/catalog'
import { buildPreset, presetsFor } from '../../data/hardpoints/presets'
import { buildStationLoadout } from '../../data/weapons/stationLoadout'
import { loadoutFor, loadSettings, saveLoadoutFor, saveSettings } from '../../persistence'
import { createMemoryBackend, setStorageBackend } from '../../persistence/Storage'
import type { ScenarioDescriptor } from '../../types/mission'
import type { LoadedStore } from '../../types/weapons'
import type { FlightOptions } from '../../FlightSession'
import { fitView } from '../../ui/BriefNavigation'
import {
  CasBriefingScreen, casMapItems, placeCasLabels, recommendedLoadout, type CasMapItem,
} from '../../ui/CasBriefingScreen'
import { LoadoutScreen } from '../../ui/LoadoutScreen'
import { DEPOT_RIDGE, OPEN_FIELD, SOLO_SCENARIOS, TIMBER_EDGE } from '../scenarios'
import { OPEN_FIELD_CAS, OPEN_FIELD_DEFINITION, buildCasMission, type CasMission } from './CasCatalog'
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
  focusOptions?: FocusOptions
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
  focus(options?: FocusOptions): void {
    this.focused = true
    this.focusOptions = options
  }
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
  await new Promise(done => setTimeout(done))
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
    // The button is below the fold on a short window; the page must still open at the top.
    expect(find('CONTINUE TO LOADOUT').focusOptions).toEqual({ preventScroll: true })

    const grid = briefLines(OPEN_FIELD.brief!)[5]!.value
    expect(mapTexts()).toEqual(expect.arrayContaining(['IP Granite', `TGT ${grid}`]))
    expect(mapTexts()).not.toContain('FRIENDLY')
  })

  it('names the requested weapons before the loadout is chosen', () => {
    chooseOpenField()

    expect(reads('Maverick or gun')).toBe(true)
    expect(find('Vehicles are parked')).toBeDefined()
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

/** Pick a jet by its loadout card. */
function jet(name: string): void {
  all().find(node => node.onclick && node.innerHTML.includes(`>${name}</div>`))!.onclick!()
}

function station(id: string): NodeStub {
  return all().find(node => node.attributes.get('aria-label') === `Station ${id}`)!
}

function setStation(id: string, choice: string): void {
  const select = station(id)
  select.value = choice
  select.onchange!()
}

/** Change the environment and the fuel, as a pilot would. */
function changeConditions(): void {
  const weather = all().find(node => node.tag === 'select' && node.options.some(o => o.value === 'OVERCAST'))!
  weather.value = 'OVERCAST'
  weather.onchange!()
  const fuel = all().find(node => node.tag === 'input' && node.type === 'range')!
  fuel.value = '60'
  fuel.oninput!()
}

/** Nothing the pilot had saved has moved. */
function expectSavedChoicesUntouched(): void {
  expect(loadSettings()).toMatchObject({
    lastAircraftId: 'f16c', lastTimeOfDay: 'DUSK', lastWeatherPreset: 'CLEAR',
  })
  expect(loadSettings().preflight.fuelFraction).toBe(1)
  expect(loadoutFor('a10c')).toEqual({ W1: 'aim9x' })
  expect(loadoutFor('f16c')).toEqual({})
}

describe('choices made for a CAS selection', () => {
  it('survive Back from the loadout and Back from there again', async () => {
    chooseOpenField()
    click('RUNWAY START')
    click('CONTINUE TO LOADOUT')
    setStation('W3', 'agm65d')
    changeConditions()
    click('← BRIEFING')

    expect(find('RUNWAY START').attributes.get('aria-pressed')).toBe('true')
    click('CONTINUE TO LOADOUT')
    expect(station('W3').value).toBe('agm65d')
    expect(preset('TANK_KILLER').textContent).not.toContain('Equipped')
    expectSavedChoicesUntouched()

    const flown = await launch()
    expect(flown.scenario.playerSpawn).toEqual({ onRunway: true })
    expect(flown.stores.find(s => s.hardpointId === 'W3')!.remainingRounds).toBe(1)
    expect(flown.options).toMatchObject({ weather: 'OVERCAST', preflight: { fuelFraction: 0.6 } })
    expectSavedChoicesUntouched()
  })

  it('are flown again on retry and shown again on the way back to the loadout', async () => {
    const app = chooseOpenField()
    click('RUNWAY START')
    click('CONTINUE TO LOADOUT')
    preset('BOMBS').onclick!()
    click('Apply')
    changeConditions()
    const flown = await launch()

    const restart = flights.at(-1)![7] as () => void
    restart()
    await new Promise(done => setTimeout(done))
    expect(flights).toHaveLength(2)
    const [spec, stores, scenario, , , , options] = flights[1]!
    expect({ spec, stores, scenario, options }).toEqual(flown)

    app['enterLoadout']() // what the debrief's return and change-aircraft buttons call
    expect(preset('BOMBS').textContent).toContain('Equipped')
    expect(await launch()).toEqual(flown)
    expectSavedChoicesUntouched()
  })

  it('follow a change of jet, which keeps its own presets and stations', async () => {
    chooseOpenField()
    click('CONTINUE TO LOADOUT')
    setStation('W3', 'agm65d')
    jet(F16C.displayName)

    expect(preset('TANK_KILLER')).toBeUndefined()
    expect(preset('BALANCED').textContent).toContain('Equipped')
    click('← BRIEFING')
    click('CONTINUE TO LOADOUT')
    expect(preset('BALANCED').textContent).toContain('Equipped')
    const flown = await launch()
    expect(flown.spec.id).toBe('f16c')
    expect(flown.stores).toEqual(buildStationLoadout(F16C, buildPreset(F16C, 'BALANCED')).stores)
    expect(flown.stores.length).toBeGreaterThan(0)
    expectSavedChoicesUntouched()
  })

  it('keep the A-10 edits while another jet is looked at', () => {
    chooseOpenField()
    click('CONTINUE TO LOADOUT')
    setStation('W3', 'agm65d')
    jet(F16C.displayName)
    jet(A10C.displayName)
    expect(station('W3').value).toBe('agm65d')
    expect(station('E3').value).toBe('agm65h*3')
  })

  it('are dropped by a new selection, and never reach an ordinary mission', async () => {
    chooseOpenField()
    click('RUNWAY START')
    click('CONTINUE TO LOADOUT')
    jet(F16C.displayName)
    click('← BRIEFING')
    click('← CHANGE MISSION')

    click('CONTINUE TO LOADOUT') // the preselected ordinary mission
    expect(all().some(node => node.attributes.get('aria-label') === 'Station W1')).toBe(true)
    const ordinary = await launch()
    expect(ordinary.spec.id).toBe('f16c')

    openMissionSelect()
    card('Open Field').onclick!()
    click('CONTINUE TO BRIEFING')
    expect(find('AIR START NEAR IP').attributes.get('aria-pressed')).toBe('true')
    click('CONTINUE TO LOADOUT')
    expect(preset('TANK_KILLER').textContent).toContain('Equipped')
    expect(station('W3').value).toBe('agm65d*3')
  })

  it('refuse stores that no longer exist and fall back from a jet that no longer does', () => {
    const app = chooseOpenField()
    click('CONTINUE TO LOADOUT')
    click('← BRIEFING')
    const draft = app['casSortie']!.loadout
    draft.loadouts.a10c!.stations.W1 = 'agm999'
    draft.loadouts.a10c!.stations.Z9 = 'mk82'
    draft.loadouts.a10c!.preset = 'BVR'
    draft.aircraftId = 'gone'
    click('CONTINUE TO LOADOUT')

    const fly = find('LAUNCH MISSION')
    expect(fly.disabled).toBe(true)
    expect(fly.title).toContain('W1: Unknown store')
    expect(fly.title).toContain('Z9: Unknown station')
    expect(presetsFor(A10C).some(p => preset(p.id).textContent.includes('Equipped'))).toBe(false)
    fly.onclick!()
    expect(flights).toHaveLength(0)

    preset('TANK_KILLER').onclick!()
    click('Apply')
    expect(find('LAUNCH MISSION').disabled).toBe(false)
  })
})

/** Open Field with its mission data altered. */
const altered = (cas: Partial<CasMission>): ScenarioDescriptor => ({ ...OPEN_FIELD, cas: { ...OPEN_FIELD_CAS, ...cas } })
const briefingOf = (scenario: ScenarioDescriptor) => {
  const onContinue = vi.fn()
  const screen = new CasBriefingScreen(scenario, { start: 'air', onContinue, onBack: vi.fn() })
  return { screen, onContinue }
}

describe('a CAS mission with faulty data', () => {
  it.each([
    ['no task', { tasks: [] }, 'no task'],
    ['a start that is not a place', { starts: { ...OPEN_FIELD_CAS.starts, air: { positionNED: [NaN, 0, -1500] as [number, number, number] } } }, 'start position'],
  ])('cannot be launched with %s, and says why', (_case, cas, why) => {
    const { onContinue } = briefingOf(altered(cas))
    const go = find('CONTINUE TO LOADOUT')
    expect(go.disabled).toBe(true)
    expect(reads(why)).toBe(true)
    go.onclick!()
    expect(onContinue).not.toHaveBeenCalled()

    const launched = vi.fn()
    new LoadoutScreen(document.body, launched, { scenario: altered(cas), draft: { aircraftId: 'a10c', loadouts: {} } })
    const fly = find('LAUNCH MISSION')
    expect(fly.disabled).toBe(true)
    expect(fly.title).toContain(why)
    fly.onclick!()
    expect(launched).not.toHaveBeenCalled()
  })

  it('shows scenario text literally, markup and all', () => {
    const markup = '<img src=x onerror=alert(1)>'
    const task = OPEN_FIELD_CAS.tasks[0]!
    const scenario: ScenarioDescriptor = {
      ...altered({
        name: markup, situation: `${markup} situation`, threats: `${markup} threats`,
        tasks: [{ ...task, brief: { ...task.brief, ip: { ...task.brief.ip, name: markup } } }],
      }),
      name: markup,
    }
    briefingOf(scenario)
    expect(reads(`${markup} situation`)).toBe(true)
    expect(reads(`${markup} threats`)).toBe(true)
    expect(find(markup.toUpperCase())).toBeDefined()
    expect(mapTexts()).toContain(`IP ${markup}`)
    new LoadoutScreen(document.body, vi.fn(), { scenario })
    expect(find(markup)).toBeDefined()
    expect(all().some(node => node.innerHTML.toLowerCase().includes('<img'))).toBe(false)
  })

  it('recommends a jet, preset and stores that can be flown in every CAS mission', () => {
    const missions = SOLO_SCENARIOS.flatMap(s => s.cas ? [s.cas] : [])
    expect(missions.length).toBeGreaterThan(0)
    for (const mission of missions) {
      expect(getAircraftById(mission.recommended.aircraftId)).toBeTruthy()
      const { spec, stations } = recommendedLoadout(mission)
      expect(presetsFor(spec).map(p => p.id)).toContain(mission.recommended.preset)
      expect(buildStationLoadout(spec, stations).errors).toEqual([])
    }
  })
})

/** Open Field with one parked friendly vehicle, built by the real catalog. */
const withFriendly = (): CasMission => {
  const task = OPEN_FIELD_DEFINITION.tasks[0]!
  return buildCasMission({
    ...OPEN_FIELD_DEFINITION,
    tasks: [{
      ...task,
      brief: { ...task.brief, friendlyZoneM: 150 },
      units: [...task.units, { targetId: 'ural', role: 'FRIENDLY', team: 'BLUE', offsetM: { forward: 13000, right: -1000 } }],
    }],
  })
}

const item = (layer: CasMapItem['layer'], index: number, north: number, east: number): CasMapItem =>
  ({ layer, index, label: `${layer} number ${index}`, north, east })

function overlapping(labels: ReturnType<typeof placeCasLabels>): boolean {
  return labels.some((a, i) => labels.slice(i + 1).some(b =>
    a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height))
}

describe('the briefing map', () => {
  const layout = (items: CasMapItem[]) => placeCasLabels(items, fitView(items, 360, 320, 56))

  it('plots nothing without a task, and one mark for one unit', () => {
    expect(casMapItems(undefined)).toEqual([])
    expect(casMapItems(null)).toEqual([])
    expect(layout([])).toEqual([])
    const one = layout([item('target', 0, 5000, 200)])
    expect(one).toHaveLength(1)
    expect(one[0]!.anchor).toEqual({ x: 180, y: 160 })
    expect(one[0]!.leader).toBe(false)
  })

  it('shows a friendly zone only when there are friendlies, and each mark once', () => {
    expect(casMapItems(OPEN_FIELD_CAS.tasks[0]).map(i => i.layer)).toEqual(['ip', 'target'])
    const items = casMapItems(withFriendly().tasks[0])
    expect(items.map(i => i.layer)).toEqual(['ip', 'target', 'friendly'])
    expect(items[2]).toMatchObject({ label: 'FRIENDLY', north: 13000, east: -1000, radiusM: 150 })
    briefingOf(altered({ tasks: withFriendly().tasks }))
    expect(mapTexts().filter(t => t === 'FRIENDLY')).toHaveLength(1)
  })

  it.each([['equal', 0], ['adjacent', 5]])('keeps %s points readable, each anchored where it is', (_case, gapM) => {
    // Given out of order: the layout places IP, then target, then friendlies by index.
    const items = [
      item('friendly', 1, 8000 + gapM, 0), item('target', 0, 8000, gapM), item('friendly', 0, 8000, 0),
      item('ip', 0, 8000, 0), item('target', 1, 2000, 0),
    ]
    const view = fitView(items, 360, 320, 56)
    const labels = placeCasLabels(items, view)

    expect(labels.map(l => `${l.item.layer} ${l.item.index}`))
      .toEqual(['ip 0', 'target 0', 'target 1', 'friendly 0', 'friendly 1'])
    expect(overlapping(labels)).toBe(false)
    for (const label of labels) {
      expect(label.anchor).toEqual(view.toScreen(label.item))
      expect(label.x).toBeGreaterThanOrEqual(0)
      expect(label.x + label.width).toBeLessThanOrEqual(360)
      expect(label.y).toBeGreaterThanOrEqual(0)
      expect(label.y + label.height).toBeLessThanOrEqual(320)
    }
    expect(labels[0]!.leader).toBe(false)
    expect(labels[1]!.leader).toBe(true)
    expect(placeCasLabels([...items].reverse(), view)).toEqual(labels)
  })

  it('draws the same map on every visit', () => {
    const scenario = altered({ tasks: withFriendly().tasks })
    const first = briefingOf(scenario)
    const texts = mapTexts()
    first.screen.dispose()
    briefingOf(scenario)
    expect(mapTexts()).toEqual(texts)
  })
})

describe('the Depot Ridge briefing', () => {
  it('lists its restrictions, which Open Field has none of', () => {
    const app = openMissionSelect()
    card('Depot Ridge').onclick!()
    click('CONTINUE TO BRIEFING')
    find('RESTRICTIONS')
    expect(reads('Altitude 6000 to 15000 ft')).toBe(true)
    expect(reads('Egress heading 240 to 300')).toBe(true)
    app['enterMissionSelect']()
    card('Open Field').onclick!()
    click('CONTINUE TO BRIEFING')
    expect(maybe('RESTRICTIONS')).toBeUndefined()
  })
})

describe.each([OPEN_FIELD, TIMBER_EDGE, DEPOT_RIDGE].map(scenario => [scenario.name, scenario] as const))(
  '%s from its card', (name, scenario) => {
    const cas = scenario.cas!
    const choose = (): void => {
      openMissionSelect()
      card(name).onclick!()
      click('CONTINUE TO BRIEFING')
    }

    it.each([['air', 'AIR START NEAR IP'], ['runway', 'RUNWAY START']] as const)(
      'briefs it and launches the %s start with the recommended load', async (kind, toggle) => {
        choose()
        find(cas.situation)
        find(cas.threats)
        expect(mapTexts()).toContain(`IP ${cas.tasks[0]!.brief.ip.name}`)
        click(toggle)
        click('CONTINUE TO LOADOUT')
        const flown = await launch()
        const { spec, stations } = recommendedLoadout(cas)
        expect(flown.spec).toBe(spec)
        expect(flown.stores).toEqual(buildStationLoadout(spec, stations).stores)
        expect(flown.scenario.id).toBe(scenario.id)
        expect(flown.scenario.playerSpawn).toEqual(cas.starts[kind])
        expect(flown.options).toMatchObject({ weather: cas.weather, timeOfDay: cas.timeOfDay })
        expectSavedChoicesUntouched()
      })

    it('flies another jet if asked, and holds back a load with an unknown store', async () => {
      const app = openMissionSelect()
      card(name).onclick!()
      click('CONTINUE TO BRIEFING')
      click('CONTINUE TO LOADOUT')
      jet(F16C.displayName)
      expect((await launch()).spec.id).toBe('f16c')

      app['enterLoadout']()
      jet(A10C.displayName)
      click('← BRIEFING')
      app['casSortie']!.loadout.loadouts.a10c!.stations.W3 = 'agm999'
      click('CONTINUE TO LOADOUT')
      const before = flights.length
      expect(find('LAUNCH MISSION').disabled).toBe(true)
      find('LAUNCH MISSION').onclick!()
      expect(flights).toHaveLength(before)
    })
  })
