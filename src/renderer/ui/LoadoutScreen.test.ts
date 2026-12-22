import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createMemoryBackend, setStorageBackend } from '../persistence/Storage'
import { loadoutFor, saveLoadoutFor, saveSettings } from '../persistence'
import { LoadoutScreen } from './LoadoutScreen'

vi.mock('./HandlingCard', () => ({ handlingCard: () => document.createElement('div') }))

class NodeStub {
  style: Record<string, string> = {}
  dataset: Record<string, string> = {}
  attributes = new Map<string, string>()
  children: NodeStub[] = []
  textContent = ''
  value = ''
  title = ''
  disabled = false
  hidden = false
  onclick?: () => void
  onchange?: () => void
  private html = ''

  constructor(readonly tag: string, private parent?: NodeStub) {}

  get innerHTML(): string { return this.html }
  set innerHTML(html: string) { this.html = html; this.children = [] }
  get options(): NodeStub[] { return this.children }
  get descendants(): NodeStub[] { return this.children.flatMap(child => [child, ...child.descendants]) }
  appendChild(node: NodeStub): void { node.parent = this; this.children.push(node) }
  append(...nodes: Array<NodeStub | string>): void {
    for (const node of nodes) {
      if (typeof node === 'string') this.textContent += node
      else this.appendChild(node)
    }
  }
  replaceChildren(): void { this.children = [] }
  removeChild(node: NodeStub): void { this.children = this.children.filter(child => child !== node) }
  remove(): void { this.parent?.removeChild(this) }
  setAttribute(name: string, value: string): void { this.attributes.set(name, value) }
  focus(): void {}
  querySelector(selector: string): NodeStub | undefined {
    const preset = selector.match(/^\[data-loadout-preset="([A-Z_]+)"\]$/)?.[1]
    return this.descendants.find(node => preset ? node.dataset.loadoutPreset === preset : node.tag === selector)
  }
}

let body: NodeStub
const find = (label: string) => body.descendants.find(node => node.textContent === label)!
const preset = (id: string) => body.descendants.find(node => node.dataset.loadoutPreset === id)!

beforeEach(() => {
  body = new NodeStub('body')
  vi.stubGlobal('document', { body, createElement: (tag: string) => new NodeStub(tag) })
  vi.stubGlobal('window', {})
  setStorageBackend(createMemoryBackend())
  saveSettings({ lastAircraftId: 'a10c' })
})

afterEach(() => {
  setStorageBackend(null)
  vi.unstubAllGlobals()
})

describe('A-10 preflight loadout', () => {
  it('discards a preview on exit and launches the applied rack count', () => {
    const launch = vi.fn()
    const first = new LoadoutScreen(document.body, launch)
    preset('BOMBS').onclick!()
    expect(preset('MIXED_CAS').textContent).toContain('Equipped')
    expect(body.descendants.some(node => node.textContent.includes('Replaced'))).toBe(true)
    first.dispose()
    const reopened = new LoadoutScreen(document.body, launch)
    expect(find('Apply')).toBeUndefined()
    expect(preset('MIXED_CAS').textContent).toContain('Equipped')

    preset('AIR_TO_AIR').onclick!()
    find('Apply').onclick!()
    expect(preset('AIR_TO_AIR').textContent).toContain('Equipped')
    expect(body.descendants.some(node => / · (Added|Removed|Replaced)/.test(node.textContent))).toBe(false)
    find('LAUNCH MISSION').onclick!()
    expect(launch).toHaveBeenCalledOnce()
    expect(launch.mock.calls[0]?.[1]).toMatchObject([
      { hardpointId: 'W1', weaponId: 'aim9x', remainingRounds: 2 },
      { hardpointId: 'E1', weaponId: 'aim9x', remainingRounds: 2 },
    ])
    expect(loadoutFor('a10c').W1).toBe('aim9x*2')
    reopened.dispose()
  })

  it('keeps the launch button disabled until an invalid saved station is corrected', () => {
    saveLoadoutFor('a10c', { W1: 'agm65d*3' })
    const launch = vi.fn()
    const screen = new LoadoutScreen(document.body, launch)
    const fly = find('LAUNCH MISSION')
    expect(fly.disabled).toBe(true)
    expect(fly.title).toContain('W1')
    fly.onclick!()
    expect(launch).not.toHaveBeenCalled()
    const station = body.descendants.find(node => node.attributes.get('aria-label') === 'Station W1')!
    expect(station.options.filter(option => !option.disabled).map(option => option.value)).not.toContain('agm65d*3')
    station.value = 'none'
    station.onchange!()
    expect(fly.disabled).toBe(false)
    fly.onclick!()
    expect(launch.mock.calls[0]?.[1]).toEqual([])
    screen.dispose()
  })
})
