import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import * as THREE from 'three'
import { HUD } from './HUD'
import { preferences } from '../input/PilotPreferences'
import { PlayerAircraft } from '../entities/PlayerAircraft'
import { EntityManager } from '../entities/EntityManager'
import { F16C } from '../data/aircraft/f16c'
import { stationStore } from '../data/weapons/stationLoadout'
import { A10C } from '../data/aircraft/a10c'

const INKING = new Set(['stroke', 'fill', 'strokeRect', 'fillRect', 'strokeText', 'fillText', 'drawImage'])

/** A 2D context that keeps its state through save/restore and notes which draws cast a shadow. */
function recorder() {
  let state: Record<string, unknown> = { shadowBlur: 0 }
  const stack: Record<string, unknown>[] = []
  const log = { paints: 0, shadowed: [] as string[], drawn: [] as string[] }
  const ctx = new Proxy({}, {
    set: (_, key, value) => { state[String(key)] = value; return true },
    get: (_, key) => {
      const name = String(key)
      if (name in state) return state[name]
      if (name === 'save') return () => { stack.push({ ...state }) }
      if (name === 'restore') return () => { state = stack.pop() ?? state }
      if (name === 'measureText') return () => ({ width: 10 })
      if (name === 'createRadialGradient') return () => ({ addColorStop: () => {} })
      return (...args: unknown[]) => {
        if (name === 'clearRect' && args[0] === 0 && args[1] === 0) log.paints++
        if (!INKING.has(name)) return
        log.drawn.push(name)
        if (Number(state.shadowBlur) > 0) log.shadowed.push(name)
      }
    },
  })
  return { ctx, log }
}

function build(spec = F16C, stores: ConstructorParameters<typeof PlayerAircraft>[1] = []) {
  const { ctx, log } = recorder()
  const scene = new THREE.Scene()
  const player = new PlayerAircraft(spec, stores, scene, true, false)
  const canvas = { width: 1600, height: 900, style: {}, getContext: () => ctx } as unknown as HTMLCanvasElement
  const hud = new HUD(canvas, player, new EntityManager(scene, player))
  hud.resize(1600, 900)
  return { hud, log, player }
}

const camera = new THREE.PerspectiveCamera()
const outline = preferences.outline
let nowMs = 0

beforeEach(() => {
  nowMs = 1000
  vi.stubGlobal('window', { addEventListener: vi.fn(), removeEventListener: vi.fn(), devicePixelRatio: 1 })
  vi.spyOn(performance, 'now').mockImplementation(() => nowMs)
})

afterEach(() => {
  preferences.outline = outline
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

/** Paints in one second at a screen's refresh rate, with the frame-to-frame jitter real screens show. */
function paintsPerSecond(hz: number, eachFrame: (hud: HUD) => void): number {
  const { hud, log } = build()
  hud.render(camera, 'EXTERNAL')
  log.paints = 0
  const start = nowMs
  for (let i = 1; i <= hz; i++) {
    nowMs = start + (i * 1000) / hz + (i % 2 ? 0.2 : -0.2)
    eachFrame(hud)
    hud.render(camera, 'EXTERNAL')
  }
  return log.paints
}

describe('HUD redraw rate', () => {
  it.each([60, 75, 144, 240])('draws a flashing cue about 60 times a second on a %i Hz screen', hz => {
    const paints = paintsPerSecond(hz, hud => { hud['hitFlashRemainSec'] = 0.4 })
    expect(paints).toBeGreaterThanOrEqual(56)
    expect(paints).toBeLessThanOrEqual(62)
  })

  it('stays capped while a warning refreshes its caption every frame', () => {
    expect(paintsPerSecond(144, hud => hud.showCaption('PULL UP', 3))).toBeLessThanOrEqual(62)
  })

  it.each([60, 144])('draws the quiet HUD about 30 times a second on a %i Hz screen', hz => {
    const paints = paintsPerSecond(hz, () => {})
    expect(paints).toBeGreaterThanOrEqual(28)
    expect(paints).toBeLessThanOrEqual(31)
  })

  it('shows a new caption on the very next frame', () => {
    const { hud, log } = build()
    hud.render(camera, 'EXTERNAL')
    log.paints = 0
    nowMs += 1
    hud.showCaption('PULL UP', 3)
    hud.render(camera, 'EXTERNAL')
    expect(log.paints).toBe(1)
  })
})

describe('HUD outline in the outside view', () => {
  it('is cast once for the whole picture, not once per stroke and glyph', () => {
    preferences.outline = true
    const { hud, log } = build()
    hud.render(camera, 'EXTERNAL')
    expect(log.drawn.length).toBeGreaterThan(50)
    expect(log.shadowed).toEqual(['drawImage'])
  })

  it('is not drawn with the outline turned off', () => {
    preferences.outline = false
    const { hud, log } = build()
    hud.render(camera, 'EXTERNAL')
    expect(log.shadowed).toEqual([])
  })

  it('still sets the pod symbology off from the pod picture under it', () => {
    preferences.outline = true
    const { hud, log, player } = build(A10C, [stationStore(A10C, 'W2', 'targeting_pod').store!])
    player.targetingPod.toggle()
    hud.render(camera, 'EXTERNAL')
    expect(log.shadowed).toContain('fillText')
  })
})
