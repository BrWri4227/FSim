/**
 * Drawn motion on displays that are not 60 Hz: the world steps at 60 Hz, and
 * each frame draws it between the last two steps. Runs the real frame loop,
 * tick and render over a real jet and its weapons; only the GPU, screen and
 * sound are stubbed. A "frame" is read where postFX would put it on screen.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import * as THREE from 'three'
import { DT, lenient, stubBrowser } from '../test/casSession'
import { F16C } from './data/aircraft/f16c'
import { BOMB_SPECS } from './data/weapons/bombs'
import { EntityManager } from './entities/EntityManager'
import { PlayerAircraft } from './entities/PlayerAircraft'
import { FlightSession } from './FlightSession'
import { neutralControls } from './input/neutralControls'
import { OPEN_FIELD } from './mission/scenarios'
import { DrawPoses } from './scene/DrawPoses'

type V3 = [number, number, number]
const START: V3 = [0, 60_000, -5000]

function fly(controls: Parameters<typeof neutralControls>[0] = {}) {
  const scene = new THREE.Scene()
  const player = new PlayerAircraft(F16C, [], scene, true, false)
  const em = new EntityManager(scene, player)
  const frames: Record<string, V3>[] = []
  /** What to read off each finished frame. */
  const watch: Record<string, () => THREE.Vector3 | null> = { jet: () => player.mesh.position }
  const session: FlightSession = lenient(Object.assign(Object.create(FlightSession.prototype), {
    scenario: OPEN_FIELD, player, entityManager: em,
    disposed: false, paused: false, awayTimer: null, firstFrameDrawn: true, onFirstFrame: null, pauseMenu: null,
    poses: new DrawPoses(DT), previousHead: { x: 0, y: 0, z: 0, roll: 0 },
    accumulator: 0, lastTime: 0, frameDt: DT, simTimeSec: 0, previousThrottle: null, localNetworkId: null,
    multiplayer: null, ejection: null, pilotOutHandled: false, wreckFocus: null, casMarks: null, casBda: null,
    groundService: null, briefing: null, attackAssessor: null, missionTracker: null, completionScheduled: true,
    respawning: false, switches: {}, seenInboundMissileIds: new Set<string>(),
    isMultiplayerLive: () => false, leaveOtherMission: () => false,
    updatePractice: () => {}, updateMissionEnd: () => {}, sampleFlightState: () => {}, updateCoopWaves: () => {}, updateRearm: () => {},
    desk: lenient({ rate: 1, root: {}, cinematic: false }),
    feedback: { head: { x: 0, y: 0, z: 0, roll: 0 } },
    nav: { route: [] },
    sceneManager: lenient({ scene, camera: new THREE.PerspectiveCamera() }),
    cameraManager: lenient({ isOverrideActive: () => false, getMode: () => 'EXTERNAL', getHeadAzDeg: () => 0, getHeadElDeg: () => 0 }),
    podCamera: { render: () => null },
    audioManager: lenient({}), hud: lenient({ isRadarShootCueActive: () => false }), cockpit: lenient({}),
    debugOverlay: lenient({}), debugVisuals: lenient({}), awacs: lenient({}), sortieStats: lenient({}),
    flareEffect: lenient({}), chaffEffect: lenient({}), lowFlight: lenient({}), airfieldLife: lenient({}),
    inputManager: lenient({
      getControls: () => neutralControls({ throttle: 0.7, ...controls }),
      getFrameActions: () => ({}),
      pollAimingActions: () => ({ sightMode: false, visualTargetCycle: false, padlockHold: false }),
    }),
    postFX: lenient({
      render: () => {
        const frame: Record<string, V3> = {}
        for (const [name, read] of Object.entries(watch)) {
          const p = read()
          if (p) frame[name] = [p.x, p.y, p.z]
        }
        frames.push(frame)
      },
    }),
  }))
  session['applySpawnPose']({ positionNED: START, velocityNED: [250, 0, 0], attitudeQuat: [1, 0, 0, 0] })
  let now = 0
  const run = (hz: number, sec: number): void => {
    for (let i = Math.round(sec * hz); i > 0; i--) {
      now += 1000 / hz
      session['loop'](now)
    }
  }
  return { scene, player, em, session, frames, watch, run }
}

const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
const length = (a: V3): number => Math.hypot(...a)
/** How far `name` moved on screen from each frame to the next. */
const steps = (frames: Record<string, V3>[], name: string): number[] =>
  frames.slice(1).flatMap((f, i) => (f[name] && frames[i]![name] ? [length(sub(f[name], frames[i]![name]!))] : []))
/** The worst frame-to-frame change in how `name` moves as seen from the jet, m. */
const worstJitter = (frames: Record<string, V3>[], name: string): number => {
  const seen = frames.filter(f => f[name]).map(f => sub(f[name]!, f.jet!))
  expect(seen.length).toBeGreaterThan(20)
  return Math.max(...seen.slice(2).map((p, i) => length(sub(sub(p, seen[i + 1]!), sub(seen[i + 1]!, seen[i]!)))))
}

beforeEach(() => {
  stubBrowser()
  vi.stubGlobal('requestAnimationFrame', () => 1)
  // Smoke draws random numbers too; a constant keeps them out of the comparison.
  vi.spyOn(Math, 'random').mockReturnValue(0.5)
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe.each([144, 75, 120, 165])('at %i Hz', hz => {
  it('the jet advances by the same distance every frame', () => {
    const f = fly()
    f.run(hz, 0.2)
    f.frames.length = 0
    f.run(hz, 0.5)
    const moved = steps(f.frames, 'jet')
    const mean = moved.reduce((a, b) => a + b) / moved.length
    expect(mean).toBeCloseTo(250 / hz, 1)
    for (const d of moved) expect(Math.abs(d - mean) / mean).toBeLessThan(0.02)
  })

  it('a missile, a bomb and a gun round fly steadily as seen from the jet, from the first frame', () => {
    const f = fly({ fireGun: true })
    f.run(hz, 0.2)
    const s = f.player.state
    f.player.missiles.launch('aim9x', s, 'nobody', 'player', [9000, 60_000, -5000], [0, 0, 0], [0, 4, 1])
    f.player.bombs.drop(BOMB_SPECS['mk82']!, s.positionNED, s.velocityNED, s.attitudeQuat, [0, -2, 1])
    const added = f.scene.children.slice(-2)
    f.watch.missile = () => added[0]!.position
    f.watch.bomb = () => added[1]!.position
    const rounds = f.scene.children.find((o): o is THREE.InstancedMesh => o.name === 'round-renderer' && (o as THREE.InstancedMesh).count > 0)!
    const m = new THREE.Matrix4()
    // The oldest round in the air keeps the first slot until it is gone.
    f.watch.round = () => { rounds.getMatrixAt(0, m); return new THREE.Vector3().setFromMatrixPosition(m) }
    f.frames.length = 0
    f.run(hz, 0.4)
    expect(f.player.missiles.getMissiles()).toHaveLength(1)
    // What is left is real: thrust, and a round losing 500 m/s each second to drag.
    // Drawn step by step, these read 4 m, 0.05 m and 14 m.
    expect(worstJitter(f.frames, 'missile')).toBeLessThan(0.2)
    expect(worstJitter(f.frames, 'bomb')).toBeLessThan(0.01)
    expect(worstJitter(f.frames, 'round')).toBeLessThan(0.2)
  })
})

it('drawing leaves the simulation bit-identical', () => {
  const world = (draw: boolean) => {
    const f = fly({ fireGun: true, dispenseFlare: true, pitch: 0.4, roll: 0.3 })
    if (!draw) f.session['drawFrame'] = () => {}
    f.em.spawnEnemy(F16C, [], 'BVR_ENGAGE', [4000, 60_000, -5000], [-200, 0, 0])
    f.run(144, 0.3)
    f.player.missiles.launch('aim9x', f.player.state, 'nobody', 'player', [9000, 60_000, -5000], [0, 0, 0])
    f.run(144, 0.7)
    const { loadedStores: _, ...state } = f.player.state
    return {
      frames: f.frames.length,
      state: JSON.stringify([
        state, f.em.getAllAircraft().map(a => a.state), f.player.cmds.getActiveFlares(),
        f.player.missiles.getMissiles().map(m => [m.positionNED, m.velocityNED, m.ageSec]),
        f.player.gun.activeRoundCount, f.session['simTimeSec'], f.session['accumulator'],
      ]),
    }
  }
  const drawn = world(true)
  const blind = world(false)
  expect([drawn.frames, blind.frames]).toEqual([144, 0])
  expect(drawn.state).toBe(blind.state)
})

it('a respawn cuts to the new place without passing between', () => {
  const f = fly()
  f.run(144, 0.3)
  f.frames.length = 0
  f.session['applySpawnPose']({ positionNED: [20_000, 60_000, -7000], velocityNED: [0, 200, 0], attitudeQuat: [1, 0, 0, 0] })
  f.run(144, 0.2)
  for (const { jet } of f.frames) {
    expect(length(sub(jet!, [60_000, 7000, -20_000]))).toBeLessThan(200 * 0.25)
  }
  expect(Math.max(...steps(f.frames, 'jet'))).toBeLessThan(200 / 144 * 1.1)
})

it('pausing holds the picture still, and resuming carries on from it', () => {
  const f = fly()
  f.run(144, 0.305)
  f.frames.splice(0, f.frames.length - 1)
  f.session['paused'] = true
  f.run(144, 0.1)
  expect(Math.max(...steps(f.frames, 'jet'))).toBe(0)
  f.session['paused'] = false
  f.run(144, 0.1)
  expect(Math.max(...steps(f.frames, 'jet'))).toBeLessThan(250 / 144 * 1.05)
})
