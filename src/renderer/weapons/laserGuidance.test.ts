/**
 * The GBU-12 on a live laser spot (WPN-07).
 *
 * - it steers onto a spot on the pod's code, from a spread of release heights
 *   and aim offsets, and splashes what is under it;
 * - with no spot it coasts, and steers again when the spot returns in its
 *   view; it never flies to where the spot was (D-12);
 * - the pod lases by itself for about the last 10 s of the fall (D-09);
 * - a reset leaves no spot, aim point or auto-lase behind;
 * - both HUDs say what it is aimed at, the code and NO SPOT (D-11).
 */
import * as THREE from 'three'
import { describe, expect, it } from 'vitest'
import { BombSystem } from './BombSystem'
import { bombAcceleration, predictBombImpact } from './BombBallistics'
import { seekSpot } from './laserGuidance'
import { Marks } from '../battlefield/Marks'
import { GBU12 } from '../data/weapons/bombs'
import { A10C } from '../data/aircraft/a10c'
import { stationStore } from '../data/weapons/stationLoadout'
import { T90 } from '../data/groundTargets/catalog'
import { getLoadoutStore } from '../data/weapons/groundStores'
import { GroundTarget } from '../entities/GroundTarget'
import { PlayerAircraft } from '../entities/PlayerAircraft'
import type { EntityManager } from '../entities/EntityManager'
import { GlassHUD } from '../cockpit/GlassHUD'
import { HUD } from '../ui/HUD'
import { isLasing } from '../avionics/TargetingPod'
import { neutralControls } from '../input/neutralControls'
import { getTerrainHeightAtNED } from '../scene/TerrainHeight'
import { CombatEventBus } from '../combat/CombatEventBus'
import type { CombatEvent } from '../combat/CombatEvents'
import type { LoadedStore } from '../types/weapons'
import type { Vec3 } from '../types/common'

const DT = 1 / 60
const CODE = 1688
const ground = (n: number, e: number): number => getTerrainHeightAtNED([n, e, 0])
const onGround = (n: number, e: number): Vec3 => [n, e, -ground(n, e)]
const flat = (a: Vec3, b: Vec3): number => Math.hypot(a[0] - b[0], a[1] - b[1])

/** A level GBU-12 release at 160 m/s, with the spot and code under the test's control. */
function fall(altM: number) {
  const bombs = new BombSystem(new THREE.Scene())
  const marks = new Marks()
  const events: CombatEvent[] = []
  bombs.setCombatEventSink(e => { events.push(e as CombatEvent) }, 'hog')
  const pos: Vec3 = [0, 0, -(ground(0, 0) + altM)]
  const vel: Vec3 = [160, 0, 0]
  const free = predictBombImpact(GBU12, pos, vel, getTerrainHeightAtNED)!.impactNED
  const pod = { code: CODE }
  bombs.drop(GBU12, pos, vel, [1, 0, 0, 0])
  const run = (sec: number, targets: GroundTarget[] = []): void => {
    for (let i = 0; i < Math.round(sec / DT) && bombs.getBombs().length > 0; i++) {
      bombs.update(DT, targets, (p, v) => seekSpot(marks, pod.code, p, v, getTerrainHeightAtNED))
    }
  }
  const lase = (at: Vec3 | null, code = CODE): void => marks.set('pod', at ? { code, positionNED: at } : null)
  const impact = (targets: GroundTarget[] = []): Vec3 => {
    run(60, targets)
    const hit = events.find(e => e.kind === 'IMPACT') as Extract<CombatEvent, { kind: 'IMPACT' }> | undefined
    expect(hit, 'the bomb landed').toBeDefined()
    return hit!.impactNED
  }
  return { bombs, marks, events, free, pod, run, lase, impact }
}

/** `dn` / `de` metres off where the bomb would fall by itself. */
const off = (free: Vec3, dn: number, de = 0): Vec3 => onGround(free[0] + dn, free[1] + de)

describe('the GBU-12 on a live spot (WPN-07, D-12)', () => {
  it('hits the spot from every release height and aim offset', () => {
    for (const altM of [1500, 3000, 5000]) {
      for (const [dn, de] of [[0, 0], [150, 0], [-150, 0], [500, 0], [-500, 0], [0, 300], [0, -300], [150, 150]] as const) {
        const f = fall(altM)
        const aim = off(f.free, dn, de)
        f.lase(aim)
        expect(flat(f.impact(), aim), `from ${altM} m, offset ${dn}/${de}`).toBeLessThan(6)
      }
    }
  })

  it('destroys the vehicle under the spot', () => {
    const f = fall(1500)
    const tank = new GroundTarget(T90, new THREE.Scene(), off(f.free, 200, 50), 0, 't')
    f.lase(tank.state.positionNED)
    f.impact([tank])
    expect(tank.state.destroyed).toBe(true)
  })

  it('coasts when the spot goes, and does not fly to where it was', () => {
    const f = fall(3000)
    const aim = off(f.free, 500, 200)
    f.lase(aim)
    f.run(5)
    f.lase(null)
    const bomb = f.bombs.getBombs()[0]!
    for (let i = 0; i < 120; i++) {
      const a = bombAcceleration(GBU12, bomb.positionNED, bomb.velocityNED)
      const coasting: Vec3 = [
        bomb.velocityNED[0] + a[0] * DT, bomb.velocityNED[1] + a[1] * DT, bomb.velocityNED[2] + a[2] * DT,
      ]
      f.run(DT)
      expect(bomb.velocityNED).toEqual(coasting)
    }
    expect(flat(f.impact(), aim)).toBeGreaterThan(50)
  })

  it('steers again when the spot returns in time', () => {
    const f = fall(3000)
    const aim = off(f.free, 150, 100)
    f.lase(aim)
    f.run(3)
    f.lase(null)
    f.run(5)
    f.lase(aim)
    expect(flat(f.impact(), aim)).toBeLessThan(6)
  })

  it('ignores another code, and follows the code the pod has now', () => {
    const wrong = fall(3000)
    const aim = off(wrong.free, 300)
    wrong.lase(aim, 1111)
    expect(flat(wrong.impact(), wrong.free)).toBeLessThan(6)

    const changed = fall(3000)
    changed.lase(off(changed.free, 300), 1111)
    changed.run(4)
    changed.pod.code = 1111
    expect(flat(changed.impact(), off(changed.free, 300))).toBeLessThan(6)
  })

  it('sees a spot only within its view and not through a ridge', () => {
    const marks = new Marks()
    const at: Vec3 = [0, 0, -1000]
    const forward: Vec3 = [160, 0, 60]
    const flatEarth = (): number => 0
    marks.set('pod', { code: CODE, positionNED: [2000, 0, 0] })
    expect(seekSpot(marks, CODE, at, forward, flatEarth)).toEqual([2000, 0, 0])
    expect(seekSpot(marks, CODE, at, [-160, 0, 60], flatEarth)).toBeNull()
    const ridge = (p: Vec3): number => (p[0] > 900 && p[0] < 1100 ? 900 : 0)
    expect(seekSpot(marks, CODE, at, forward, ridge)).toBeNull()
  })
})

// ── Through the jet ──────────────────────────────────────────────────────────

function store(hardpointId: string, weaponId: string): LoadedStore {
  const s = getLoadoutStore(weaponId)!
  return { hardpointId, weaponId, category: s.category, massKg: s.massKg, dragPenalty: s.dragPenalty, remainingRounds: s.rounds }
}

/** An A-10 with one GBU-12 selected, flown level at 1500 m and 160 m/s through its real update. */
function jet() {
  const player = new PlayerAircraft(A10C, [store('W3', 'gbu12'), stationStore(A10C, 'W2', 'targeting_pod').store!], new THREE.Scene(), true, false)
  player.cycleWeapon()
  player.weaponsSafe = false
  const events: CombatEvent[] = []
  const bus = new CombatEventBus(() => 0)
  bus.onAny(e => { events.push(e) })
  player.setCombatEventBus(bus, 'player')
  const targets: GroundTarget[] = []
  const alt = -(ground(3500, 0) + 1500)
  let north = 0
  let ticks = 0
  /** Nose turned round to face back the way it came, which the gimbal cannot follow. */
  let facingAway = false
  const place = (): void => {
    const q: [number, number, number, number] = facingAway ? [0, 0, 0, 1] : [1, 0, 0, 0]
    player.state.positionNED = [north, 0, alt]
    player.state.velocityNED = [160, 0, 0]
    player.state.attitudeQuat = q
    player.state.sv = [north, 0, alt, 160, 0, 0, ...q, 0, 0, 0]
    player.state.onGround = false
  }
  place()
  const tick = (press = false): void => {
    place()
    player.update(DT, neutralControls({ throttle: 0.8, fireMissile: press }), [], undefined, targets)
    north += 160 * DT
    ticks++
  }
  const until = (done: () => boolean, sec = 45): boolean => {
    for (let i = 0; i < sec / DT && !done(); i++) tick()
    return done()
  }
  const unit = (id: string, at: Vec3): GroundTarget => {
    const g = new GroundTarget(T90, new THREE.Scene(), at, 0, id)
    targets.push(g)
    return g
  }
  const landed = (): Extract<CombatEvent, { kind: 'IMPACT' }> | undefined =>
    events.find(e => e.kind === 'IMPACT') as Extract<CombatEvent, { kind: 'IMPACT' }> | undefined
  const turnAway = (away: boolean): void => { facingAway = away }
  return { player, pod: player.targetingPod, targets, tick, until, unit, landed, turnAway, ticks: () => ticks }
}

/** A spot on `code` anywhere below, as any looker would find it. */
const anySpot = (player: PlayerAircraft, code = CODE) => player.marks.visibleLaser({
  code, positionNED: [0, 0, -30_000], axisNED: [0, 0, 1], halfFovDeg: 90, maxRangeM: 1e6,
})

/** Release by hand with the pod off, then point the pod 80 m past where the bomb would fall. */
function lateDesignation() {
  const run = jet()
  run.tick(true)
  const bomb = run.player.bombs.getBombs()[0]!
  const free = predictBombImpact(GBU12, bomb.positionNED, bomb.velocityNED, getTerrainHeightAtNED)!.impactNED
  const tank = run.unit('t', off(free, 80))
  run.pod.toggle()
  expect(run.pod.lockEntity('t', run.targets)).toBe(true)
  return { ...run, tank }
}

describe('auto-lase (D-09)', () => {
  it('fires by itself for about the last 10 seconds, then stops with the bomb', () => {
    const run = lateDesignation()
    run.tick()
    expect(run.pod.state.autoLase).toBe(false)
    expect(anySpot(run.player)).toBeNull()

    expect(run.until(() => isLasing(run.pod.state))).toBe(true)
    const from = run.ticks()
    expect(run.pod.state.laserOn).toBe(false)
    expect(anySpot(run.player)).not.toBeNull()

    expect(run.until(() => run.landed() !== undefined)).toBe(true)
    const lasedFor = (run.ticks() - from) * DT
    expect(lasedFor).toBeGreaterThan(8.5)
    expect(lasedFor).toBeLessThan(11)
    expect(flat(run.landed()!.impactNED, run.tank.state.positionNED)).toBeLessThan(6)
    expect(run.tank.state.destroyed).toBe(true)

    run.tick()
    expect(run.pod.state.autoLase).toBe(false)
    expect(anySpot(run.player)).toBeNull()
  })

  it('goes from pod lock and consent to a kill with the laser switch never touched', () => {
    const run = jet()
    const tank = run.unit('t', onGround(3500, 0))
    run.pod.toggle()
    run.pod.lockEntity('t', run.targets)
    run.tick(true)
    expect(run.until(() => run.player.bombs.getBombs().length === 1)).toBe(true)
    expect(run.player.ccrpPending).toBeNull()
    expect(run.until(() => run.landed() !== undefined)).toBe(true)
    expect(run.pod.state.laserOn).toBe(false)
    expect(flat(run.landed()!.impactNED, tank.state.positionNED)).toBeLessThan(6)
    expect(tank.state.destroyed).toBe(true)
  })

  it('stops while the pod is masked and comes back when the view clears', () => {
    const run = lateDesignation()
    expect(run.until(() => isLasing(run.pod.state))).toBe(true)
    run.turnAway(true)
    for (let i = 0; i < 30; i++) run.tick()
    expect(run.pod.state.masked).toBe(true)
    expect(run.pod.state.autoLase).toBe(true)
    expect(anySpot(run.player)).toBeNull()

    run.turnAway(false)
    run.tick()
    expect(anySpot(run.player)).not.toBeNull()
    expect(run.until(() => run.landed() !== undefined)).toBe(true)
    expect(flat(run.landed()!.impactNED, run.tank.state.positionNED)).toBeLessThan(6)
  })

  it('gives the same outcome from the same inputs, tick for tick', () => {
    const fly = () => {
      const run = lateDesignation()
      run.until(() => isLasing(run.pod.state))
      const lasedAt = run.ticks()
      run.until(() => run.landed() !== undefined)
      return { lasedAt, landedAt: run.ticks(), impact: run.landed()!.impactNED }
    }
    expect(fly()).toEqual(fly())
  })

  it('a reset leaves no spot, aim point, consent or auto-lase behind', () => {
    const run = lateDesignation()
    expect(run.until(() => isLasing(run.pod.state))).toBe(true)
    run.player.respawn()
    for (let i = 0; i < 30; i++) {
      expect(run.pod.state.autoLase).toBe(false)
      expect(run.pod.state.laserOn).toBe(false)
      expect(anySpot(run.player)).toBeNull()
      expect(run.player.attackPoint()).toBeNull()
      expect(run.player.ccrpPending).toBeNull()
      expect(run.player.bombs.getBombs()).toHaveLength(0)
      run.player.update(DT, neutralControls(), [])
    }
  })
})

/** A 2D context that accepts any drawing and keeps each text with its colour. */
function recorder() {
  const texts: { text: string; fill: string }[] = []
  let fillStyle = ''
  const ctx = new Proxy({}, {
    get: (_t, key) => {
      if (key === 'fillText') return (text: unknown) => { texts.push({ text: String(text), fill: fillStyle }) }
      if (key === 'measureText') return (text: string) => ({ width: text.length * 6 })
      return () => {}
    },
    set: (_t, key, value) => {
      if (key === 'fillStyle') fillStyle = String(value)
      return true
    },
  }) as unknown as CanvasRenderingContext2D
  return { ctx, texts }
}

/** Each HUD's lines containing `part`, with the colour they were drawn in. */
function huds(player: PlayerAircraft, targets: GroundTarget[]) {
  const glass = new GlassHUD()
  const cockpit = recorder()
  ;(glass as unknown as { ctx2d: CanvasRenderingContext2D }).ctx2d = cockpit.ctx
  glass.update(player, { getGroundTargets: () => targets, getHostiles: () => [] } as unknown as EntityManager)
  const external = recorder()
  const hud = Object.assign(Object.create(HUD.prototype), { player, projectNEDToScreen: () => ({ x: 400, y: 300 }) })
  hud['drawAttackCues'](external.ctx, new THREE.PerspectiveCamera(), 800, 600)
  return [cockpit, external].map(r => (part: string) => r.texts.find(t => t.text.includes(part)))
}

describe('the GBU-12 on both HUDs (D-11, D-13)', () => {
  it('shows the pod aim point and code, and waits for consent like any CCRP release', () => {
    const run = jet()
    run.unit('t', onGround(3500, 0))
    run.pod.toggle()
    run.pod.lockEntity('t', run.targets)
    run.tick(true)
    expect(run.player.ccrpPending).not.toBeNull()
    expect(run.player.bombs.getBombs()).toHaveLength(0)
    for (const view of huds(run.player, run.targets)) {
      expect(view('TGT POD')).toBeDefined()
      expect(view('LSR 1688')).toBeDefined()
      expect(view('REL ')).toBeDefined()
      expect(view('NO SPOT')).toBeUndefined()
    }
  })

  it('says NO SPOT with the code in amber when the only spot is on another code', () => {
    const run = jet()
    run.unit('t', onGround(3500, 0))
    run.pod.toggle()
    run.pod.lockEntity('t', run.targets)
    run.player.marks.set('jtac:a', { code: 1111, positionNED: onGround(3500, 0) })
    run.tick()
    expect(run.pod.state.noSpot).toBe(true)
    const [cockpit, external] = huds(run.player, run.targets)
    for (const view of [cockpit!, external!]) {
      expect(view('NO SPOT 1688')!.fill).toMatch(/^#ffb/i)
    }
  })

  it('keeps the laser line up while the bomb falls, though the store is spent', () => {
    const run = lateDesignation()
    expect(run.player.getSelectedGroundStore()).toBeNull()
    expect(run.until(() => isLasing(run.pod.state))).toBe(true)
    for (const view of huds(run.player, run.targets)) expect(view('LASE 1688')).toBeDefined()
  })
})
