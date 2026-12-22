/**
 * The targeting pod's controls through the real session paths: key to control
 * frame to player to pod, the mouse and wheel handlers, and every way out of
 * pod control mode. Built with the prototype harness of FlightSession.test: no
 * WebGL, only stubs for the members these paths touch.
 */
import { readFileSync } from 'node:fs'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import * as THREE from 'three'

vi.mock('./ui/PauseMenu', () => ({ PauseMenu: class { dispose(): void {} } }))

import { FlightSession } from './FlightSession'
import { InputManager } from './input/InputManager'
import { preferences } from './input/PilotPreferences'
import { PlayerAircraft } from './entities/PlayerAircraft'
import { A10C } from './data/aircraft/a10c'
import { stationStore } from './data/weapons/stationLoadout'
import { HUD } from './ui/HUD'
import { EntityManager } from './entities/EntityManager'

const DT = 1 / 60
const CANVAS = { getBoundingClientRect: () => ({ left: 0, top: 0, width: 1000, height: 800 }) }
/** Where the stub HUD draws the pod picture. */
const PICTURE = { x: 700, y: 50, size: 180 }

function harness() {
  const scene = new THREE.Scene()
  const player = new PlayerAircraft(A10C, [stationStore(A10C, 'W2', 'targeting_pod').store!], scene, true, false)
  player.targetingPod.toggle()
  const inputManager = new InputManager()
  const hud = {
    setInboundPicture: vi.fn(), showCaption: vi.fn(), isRadarShootCueActive: () => false,
    podImageRect: vi.fn((): typeof PICTURE | null => PICTURE),
  }
  const cockpit = {
    pickBezel: vi.fn((): object | null => null),
    pickPodImage: vi.fn(() => false),
    showsPodPage: vi.fn(() => true),
  }
  const cameraManager = {
    setLookBack: vi.fn(), setPadlockHeld: vi.fn(), togglePadlock: vi.fn(), setPodControl: vi.fn(), getMode: () => 'COCKPIT',
  }
  const desk = { root: { hidden: true }, rate: 1 }
  const audioManager = { update: vi.fn(), play: vi.fn(), playThrottleClick: vi.fn(), setPaused: vi.fn(), getMasterVolume: () => 1 }
  const session: FlightSession = Object.assign(Object.create(FlightSession.prototype), {
    simTimeSec: 0, isMultiplayerLive: () => false, inputManager, switches: {}, previousThrottle: null,
    player, hud, cockpit, cameraManager, desk, audioManager,
    radioVoice: { play: vi.fn() },
    entityManager: {
      commandWingmen: vi.fn(), getHostiles: () => [], getGroundTargets: () => [], update: vi.fn(),
      getAllAircraft: () => [], getWingmen: () => [], getLocalTeam: () => 'BLUE', teamOf: () => 'BLUE',
      getInboundMissiles: () => [],
    },
    sceneManager: { scene, camera: new THREE.PerspectiveCamera() },
    bezelRay: new THREE.Raycaster(),
    nav: { route: [] }, localNetworkId: null, updatePilotOut: vi.fn(), updatePractice: vi.fn(),
    syncMultiplayer: vi.fn(), awacs: { update: vi.fn() }, seenInboundMissileIds: new Set<string>(),
    sortieStats: { onIncomingMissile: vi.fn() }, wasRadarShootCueActive: false, sampleFlightState: vi.fn(),
    updateCoopWaves: vi.fn(), updateMissionEnd: vi.fn(), multiplayerConfig: { mode: 'single' },
    paused: false, pauseMenu: null, completionScheduled: false, wheelPixels: 0,
  })
  const tick = (): void => session['tick'](DT)
  /** Press the mode key and run the ticks that carry it through. */
  const enter = (): void => {
    inputManager.handleKey(preferences.keys.podControl, true)
    tick()
    inputManager.handleKey(preferences.keys.podControl, false)
    tick()
  }
  const down = (x: number, y: number, button = 0): void => session['onCockpitClick']({
    button, clientX: x, clientY: y, currentTarget: CANVAS, preventDefault: vi.fn(),
  } as unknown as MouseEvent)
  const move = (x: number, y: number, buttons = 1): void =>
    session['onPodMouseMove']({ clientX: x, clientY: y, buttons } as MouseEvent)
  const up = (button = 0): void => session['onPodMouseUp']({ button } as MouseEvent)
  const wheel = (deltaY: number) => {
    const event = { deltaY, deltaMode: 0, ctrlKey: false, preventDefault: vi.fn(), stopPropagation: vi.fn() }
    session['onThrottleWheel'](event as unknown as WheelEvent)
    return event
  }
  const pod = player.targetingPod
  return { session, player, pod, inputManager, hud, cockpit, cameraManager, desk, tick, enter, down, move, up, wheel }
}

let h: ReturnType<typeof harness>
let wheelThrottle: boolean
beforeEach(() => {
  wheelThrottle = preferences.wheelThrottle
  h = harness()
})
afterEach(() => {
  preferences.wheelThrottle = wheelThrottle
  h.inputManager.dispose()
})

describe('the laser key through the session', () => {
  it('switches the laser from F9 and captions it', () => {
    h.inputManager.handleKey('F9', true)
    h.tick()
    expect(h.pod.state.laserOn).toBe(true)
    expect(h.hud.showCaption).toHaveBeenCalledWith('LASER ON · 1688', 1)
  })
})

describe('pod control mode through the session', () => {
  it('toggles on the saved key and tells the inputs and cameras', () => {
    h.enter()
    expect(h.pod.state.controlMode).toBe(true)
    expect(h.cameraManager.setPodControl).toHaveBeenLastCalledWith(true)
    expect(h.hud.showCaption).toHaveBeenCalledWith(expect.stringContaining('TGP CONTROL'), expect.anything())
    h.enter()
    expect(h.pod.state.controlMode).toBe(false)
    expect(h.cameraManager.setPodControl).toHaveBeenLastCalledWith(false)
  })

  it('drags the pod only from inside the picture, and release leaves it there', () => {
    h.enter()
    h.down(100, 400)
    h.move(200, 400)
    expect(h.pod.state.gimbalAzDeg).toBe(0)
    h.up()

    h.down(750, 100)
    h.move(850, 100)
    const az = h.pod.state.gimbalAzDeg
    expect(az).toBeGreaterThan(1)       // drag right looks right
    const el = h.pod.state.gimbalElDeg
    h.move(850, 160)
    expect(h.pod.state.gimbalElDeg).toBeGreaterThan(el + 0.5) // drag down looks down
    const held = [h.pod.state.gimbalAzDeg, h.pod.state.gimbalElDeg]
    h.up()
    h.move(300, 700, 0)
    expect([h.pod.state.gimbalAzDeg, h.pod.state.gimbalElDeg]).toEqual(held)
  })

  it('accepts the right button and a drag on the cockpit display', () => {
    h.enter()
    h.hud.podImageRect.mockReturnValue(null)
    h.cockpit.pickPodImage.mockReturnValue(true)
    h.down(400, 600, 2)
    h.move(450, 600, 2)
    expect(h.pod.state.gimbalAzDeg).toBeGreaterThan(0.5)
  })

  it('lets a bezel press win over a drag', () => {
    h.enter()
    h.cockpit.pickBezel.mockReturnValue({ mfd: 'left', key: 'R1' })
    h.down(750, 100)
    h.move(850, 100)
    expect(h.pod.state.gimbalAzDeg).toBe(0)
  })

  it('does not drag outside control mode', () => {
    h.down(750, 100)
    h.move(850, 100)
    expect(h.pod.state.gimbalAzDeg).toBe(0)
  })

  it('zooms one level per wheel notch without stepping the throttle', () => {
    preferences.wheelThrottle = true
    const stepThrottle = vi.spyOn(h.inputManager, 'stepThrottle')
    h.enter()
    const event = h.wheel(-125)
    expect(h.pod.fovDeg).toBe(6)
    expect(event.preventDefault).toHaveBeenCalled()
    h.wheel(-100)
    expect(h.pod.fovDeg).toBe(3)
    h.wheel(100)
    expect(h.pod.fovDeg).toBe(6)
    // A trackpad's small deltas add up to one notch.
    for (let i = 0; i < 10; i++) h.wheel(-10)
    expect(h.pod.fovDeg).toBe(3)
    expect(stepThrottle).not.toHaveBeenCalled()

    h.enter()
    h.wheel(-100)
    expect(stepThrottle).toHaveBeenCalledWith(1)
    expect(h.pod.fovDeg).toBe(3)
  })

  it.each([
    ['pause', () => h.session['togglePause']()],
    ['window blur', () => h.session['onPodBlur']()],
    ['pod power off', () => { h.pod.toggle(); h.tick() }],
    ['ejection', () => { h.player.eject(true); h.tick() }],
  ])('leaves the mode and drops the drag at %s', (_, leave) => {
    h.enter()
    h.down(750, 100)
    leave()
    expect(h.pod.state.controlMode).toBe(false)
    expect(h.cameraManager.setPodControl).toHaveBeenLastCalledWith(false)
    const az = h.pod.state.gimbalAzDeg
    h.move(900, 100)
    expect(h.pod.state.gimbalAzDeg).toBe(az)
  })

  it('gives the stick back as it was after leaving the mode', () => {
    const setPodMode = vi.spyOn(h.inputManager, 'setPodMode')
    h.enter()
    expect(setPodMode).toHaveBeenLastCalledWith(true)
    h.session['exitPodControl']()
    expect(setPodMode).toHaveBeenLastCalledWith(false)
  })
})

describe('where the HUD draws the pod picture', () => {
  /** A 2D context that accepts any call. */
  const sink: unknown = new Proxy(function () {}, {
    get: (_, key) => (key === Symbol.toPrimitive ? () => 0 : key === 'measureText' ? () => ({ width: 10 }) : sink),
    set: () => true,
    apply: () => sink,
  })

  it('is reported in the chase view while the pod is on, and nowhere else', () => {
    vi.stubGlobal('window', { addEventListener: vi.fn(), removeEventListener: vi.fn(), devicePixelRatio: 1 })
    try {
      const scene = new THREE.Scene()
      const player = new PlayerAircraft(A10C, [stationStore(A10C, 'W2', 'targeting_pod').store!], scene, true, false)
      const canvas = { width: 1600, height: 900, style: {}, getContext: () => sink } as unknown as HTMLCanvasElement
      const hud = new HUD(canvas, player, new EntityManager(scene, player))
      hud.resize(1600, 900)
      const redraw = (mode: 'COCKPIT' | 'EXTERNAL') => {
        ;(hud as unknown as { forceRedraw: boolean }).forceRedraw = true
        hud.render(new THREE.PerspectiveCamera(), mode)
        return hud.podImageRect()
      }
      expect(redraw('EXTERNAL')).toBeNull()
      player.targetingPod.toggle()
      const rect = redraw('EXTERNAL')!
      expect(rect.size).toBeGreaterThan(100)
      expect(rect.x).toBeGreaterThan(1600 / 2)
      expect(rect.x + rect.size).toBeLessThanOrEqual(1600)
      expect(rect.y).toBeGreaterThan(0)
      expect(redraw('COCKPIT')).toBeNull()
    } finally {
      vi.unstubAllGlobals()
    }
  })
})

describe('the page around the game canvas', () => {
  // The bezel clicks, the drag and the wheel all listen on the 3D canvas, which
  // the screen overlay covers edge to edge.
  it('lets the mouse through the screen overlay to the game, but not through its screens', () => {
    const page = readFileSync(new URL('./index.html', import.meta.url), 'utf8')
    expect(page).toMatch(/#ui-overlay\s*\{[^}]*pointer-events:\s*none/)
    expect(page).toMatch(/#ui-overlay\s*>\s*\*\s*\{[^}]*pointer-events:\s*auto/)
  })
})
