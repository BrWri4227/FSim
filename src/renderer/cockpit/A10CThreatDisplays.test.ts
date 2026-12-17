/**
 * A-10C threat warning and countermeasure readouts, driven through the real
 * cockpit controller on a real player aircraft.
 *
 * - The dedicated RWR (scope and counts, between the two MFDs) draws the player's
 *   existing RWR state and stays up while both MFDs show other pages.
 * - It draws the same picture as the EW page for the same RWR state.
 * - Flare and chaff counts come from the existing CMDS stock, fed by the existing
 *   key path (`controls.dispenseFlare` / `dispenseChaff` into `PlayerAircraft`), and
 *   show on the dedicated readout and on the stores page, amber when a supply is empty.
 * - The readouts accept no clicks.
 *
 * The suite runs on node with no DOM, so each canvas gets a recording 2D context
 * that keeps every draw call (with the colour it was drawn in and any translate
 * in force), so tests read what a face drew rather than what the controller says.
 */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import * as THREE from 'three'
import { A10C } from '../data/aircraft/a10c'
import { F16C } from '../data/aircraft/f16c'
import { PlayerAircraft } from '../entities/PlayerAircraft'
import { EntityManager } from '../entities/EntityManager'
import { neutralControls } from '../input/neutralControls'
import { CockpitController } from './CockpitController'
import { CM_EMPTY_COLOR, RWR_SCOPE_H, RWR_SCOPE_W } from './MFDPages/EWPage'
import { RWR_COUNTS_MESH, RWR_SCOPE_MESH } from './RWRDisplay'
import type { AircraftSpec } from '../types/aircraft'

// ── Recording canvas ─────────────────────────────────────────────────────────

interface Op {
  kind: string
  /** Numeric and string arguments, with the translate in force added to x / y. */
  args: unknown[]
  fill: string
  stroke: string
  alpha: number
  lineWidth: number
}

interface RecCanvas { width: number; height: number; ops: Op[]; getContext: (k: string) => unknown }

const POSITIONED: Record<string, number[]> = {
  // op name -> indexes of the x and y arguments (y is x + 1)
  fillText: [1], fillRect: [0], strokeRect: [0], arc: [0], moveTo: [0], lineTo: [0],
}
const DRAWN_WITH_ALPHA = new Set(['fill', 'stroke', 'fillText', 'fillRect', 'strokeRect'])
const DRAWN = new Set(['fillText', 'fillRect', 'strokeRect', 'arc', 'moveTo', 'lineTo', 'fill', 'stroke'])

function recordingContext(ops: Op[], canvas: unknown): unknown {
  const style: Record<string, unknown> = { fillStyle: '#000000', strokeStyle: '#000000', globalAlpha: 1, lineWidth: 1 }
  const saved: { style: Record<string, unknown>; ox: number; oy: number }[] = []
  let ox = 0, oy = 0
  const stub: unknown = new Proxy(function () { /* callable */ }, {
    get(_t, prop) {
      if (prop === Symbol.toPrimitive) return () => 0
      if (prop === 'canvas') return canvas
      if (typeof prop === 'string' && prop in style) return style[prop]
      if (prop === 'save') return () => { saved.push({ style: { ...style }, ox, oy }) }
      if (prop === 'restore') return () => { const s = saved.pop(); if (s) { Object.assign(style, s.style); ox = s.ox; oy = s.oy } }
      if (prop === 'translate') return (x: number, y: number) => { ox += x; oy += y }
      if (prop === 'measureText') return () => ({ width: 10 })
      if (typeof prop === 'string' && DRAWN.has(prop)) {
        return (...args: unknown[]) => {
          const at = POSITIONED[prop]
          const shifted = args.map((a, i) => {
            if (at && typeof a === 'number' && i === at[0]) return a + ox
            if (at && typeof a === 'number' && i === at[0]! + 1) return a + oy
            return a
          })
          ops.push({
            kind: prop, args: shifted, fill: String(style.fillStyle), stroke: String(style.strokeStyle),
            alpha: Number(style.globalAlpha), lineWidth: Number(style.lineWidth),
          })
        }
      }
      return stub
    },
    set(_t, prop, value) { if (typeof prop === 'string') style[prop] = value; return true },
    apply() { return stub },
  })
  return stub
}

function makeCanvas(): RecCanvas {
  const c: RecCanvas = {
    width: 0, height: 0, ops: [],
    getContext: (kind: string) => (kind === '2d' ? recordingContext(c.ops, c) : null),
  }
  return c
}

const realDocument = (globalThis as { document?: unknown }).document
beforeAll(() => {
  vi.stubGlobal('document', { createElement: (tag: string) => (tag === 'canvas' ? makeCanvas() : {}) })
})
afterAll(() => {
  vi.stubGlobal('document', realDocument)
})

// A fixed clock: the 4 Hz missile flash is on, and every surface sees the same instant.
beforeEach(() => { vi.spyOn(performance, 'now').mockReturnValue(0) })
afterEach(() => { vi.restoreAllMocks() })

// ── Harness ──────────────────────────────────────────────────────────────────

const DT = 1 / 60

interface Rig {
  scene: THREE.Scene
  cockpit: CockpitController
  player: PlayerAircraft
  frame: () => void
  /** Draw calls on a named face's canvas during the last frame. */
  opsOf: (mesh: string) => Op[]
  textsOf: (mesh: string) => Op[]
  rayAt: (mesh: string) => THREE.Raycaster
  pad: (side: 'left' | 'right', key: string) => THREE.Raycaster
  /** One simulated frame with the flare and / or chaff key held. */
  press: (keys: { flare?: boolean; chaff?: boolean }) => void
}

function buildRig(spec: AircraftSpec): Rig {
  const scene = new THREE.Scene()
  const player = new PlayerAircraft(spec, [], scene, true, false)
  const em = new EntityManager(scene, player)
  const cockpit = new CockpitController(scene, spec)
  const canvasOf = (name: string): RecCanvas => {
    const mesh = scene.getObjectByName(name) as THREE.Mesh
    return ((mesh.material as THREE.MeshBasicMaterial).map as THREE.CanvasTexture).image as RecCanvas
  }
  const frame = (): void => {
    for (const n of ['mfd_left', 'mfd_right', RWR_SCOPE_MESH, RWR_COUNTS_MESH]) {
      if (scene.getObjectByName(n)) canvasOf(n).ops.length = 0
    }
    cockpit.update(player, em, [], true, 0)
    scene.updateMatrixWorld(true)
  }
  const rayInto = (obj: THREE.Object3D): THREE.Raycaster => {
    const at = obj.getWorldPosition(new THREE.Vector3())
    const normal = new THREE.Vector3(0, 0, 1).applyQuaternion(obj.getWorldQuaternion(new THREE.Quaternion()))
    return new THREE.Raycaster(at.clone().addScaledVector(normal, 0.5), normal.clone().negate())
  }
  return {
    scene, cockpit, player, frame,
    opsOf: name => [...canvasOf(name).ops],
    textsOf: name => canvasOf(name).ops.filter(o => o.kind === 'fillText'),
    rayAt: name => rayInto(scene.getObjectByName(name)!),
    pad: (side, key) => rayInto(scene.getObjectByName(`${side === 'left' ? 'LeftMFD' : 'RightMFD'}_PAD_${key}`)!),
    press: keys => {
      player.update(DT, neutralControls({ dispenseFlare: keys.flare === true, dispenseChaff: keys.chaff === true }), [])
    },
  }
}

const sortie = (spec: AircraftSpec = A10C): Rig => {
  const rig = buildRig(spec)
  rig.frame()
  return rig
}

const strings = (ops: Op[]): string[] => ops.map(o => String(o.args[0]))

/** Present the same warnings through the player's real RWR paths: debug emitters, a SAM site and an inbound missile. */
function warn(rig: Rig): void {
  const rwr = rig.player.rwr
  rwr.clearDebugInjectedThreats()
  rwr.injectDebugEnemyTrack(30)
  rwr.injectDebugEnemySearch(-120)
  rwr.injectDebugEnemyRadarLock(90)
  rwr.update([], rig.player.state)
  const p = rig.player.state.positionNED
  rwr.addSAMEmitterThreats([{ entityId: 'sam-1', positionNED: [p[0] + 9000, p[1] - 4000, p[2]], engaging: true }], rig.player.state)
  rwr.addMissileThreats([{ id: 'missile-1', positionNED: [p[0] - 6000, p[1] + 3000, p[2] - 500] }], rig.player.state)
}

/** Open pages that are not the RWR on both faces: MAVERICK on the left, DATALINK on the right. */
function leaveRwrPage(rig: Rig): void {
  rig.cockpit.pickBezel(rig.pad('left', 'T4'))
  rig.cockpit.pickBezel(rig.pad('right', 'T5'))
  expect(rig.cockpit.getMFDPages()).toEqual({ left: 'MAVERICK', right: 'DATALINK' })
}

// ── The dedicated RWR ────────────────────────────────────────────────────────

describe('dedicated RWR', () => {
  it('is on the panel between the two MFDs with a scope and a counts face, neither of them a control', () => {
    const { scene } = sortie()
    const bay = scene.getObjectByName('RWRBay')!
    expect(bay.getObjectByName(RWR_SCOPE_MESH)).toBeDefined()
    expect(bay.getObjectByName(RWR_COUNTS_MESH)).toBeDefined()
    bay.traverse(o => {
      expect(o.userData.osb, `${o.name} must not be a key`).toBeUndefined()
      expect(o.userData.mfd, `${o.name} must not be an MFD pad`).toBeUndefined()
    })
    const bayBox = new THREE.Box3().setFromObject(bay)
    for (const face of ['LeftMFD', 'RightMFD']) {
      const inter = bayBox.clone().intersect(new THREE.Box3().setFromObject(scene.getObjectByName(face)!))
      expect(inter.isEmpty() || inter.getSize(new THREE.Vector3()).x < 0.001, `${face} overlaps the RWR`).toBe(true)
    }
  })

  it('shows at a readable size from the seat, in front of the pilot and below the line of sight', () => {
    const { scene } = sortie()
    const group = scene.getObjectByName('cockpit_controller')!
    const eye = group.getWorldPosition(new THREE.Vector3())
    const toLocal = group.getWorldQuaternion(new THREE.Quaternion()).invert()
    for (const [name, minWidthDeg] of [[RWR_SCOPE_MESH, 4.5], [RWR_COUNTS_MESH, 4.5]] as const) {
      const mesh = scene.getObjectByName(name) as THREE.Mesh
      const w = (mesh.geometry as THREE.PlaneGeometry).parameters.width
      const toFace = mesh.getWorldPosition(new THREE.Vector3()).sub(eye).applyQuaternion(toLocal)
      expect(toFace.z).toBeLessThan(0)
      const widthDeg = 2 * Math.atan((w / 2) / toFace.length()) * 180 / Math.PI
      expect(widthDeg, `${name} subtends`).toBeGreaterThan(minWidthDeg)
      const depressionDeg = Math.atan2(-toFace.y, -toFace.z) * 180 / Math.PI
      expect(depressionDeg).toBeGreaterThan(5)
      expect(depressionDeg).toBeLessThan(40)
    }
    // A count line is 38 px tall on a 172 px, 0.0806 m face: about 0.0178 m (the MFD pages draw 11 px text on 256 px of 0.28 m: 0.012 m).
    const counts = scene.getObjectByName(RWR_COUNTS_MESH)!
    const d = counts.getWorldPosition(new THREE.Vector3()).sub(eye).length()
    expect(2 * Math.atan(0.0178 / 2 / d) * 180 / Math.PI, 'count digit height').toBeGreaterThan(0.7)
  })

  it('shows an existing simulated warning while both MFDs show other pages', () => {
    const rig = sortie()
    leaveRwrPage(rig)
    warn(rig)
    rig.frame()

    // Neither MFD is on the EW page ...
    for (const side of ['mfd_left', 'mfd_right']) expect(strings(rig.textsOf(side))).not.toContain('EW / RWR')
    // ... and the dedicated scope still has the whole threat picture.
    const glyphs = strings(rig.textsOf(RWR_SCOPE_MESH))
    expect(glyphs).toContain('T')        // track and the locked-on track
    expect(glyphs).toContain('S')        // search
    expect(glyphs).toContain('SA')       // SAM site
    expect(glyphs).toContain('M')        // inbound missile
    expect(glyphs.some(g => /^\d(\.\d)?k$|^\d+k$/.test(g)), 'missile range label').toBe(true)
    // The pilot's selections were not disturbed by the warning.
    expect(rig.cockpit.getMFDPages()).toEqual({ left: 'MAVERICK', right: 'DATALINK' })
  })

  it('tracks the warning as it ends, with the MFDs still where the pilot left them', () => {
    const rig = sortie()
    leaveRwrPage(rig)
    warn(rig)
    rig.frame()
    expect(strings(rig.textsOf(RWR_SCOPE_MESH)).length).toBeGreaterThan(0)

    rig.player.rwr.clearDebugInjectedThreats()
    rig.player.rwr.update([], rig.player.state)
    rig.frame()
    expect(strings(rig.textsOf(RWR_SCOPE_MESH))).toEqual([])
    expect(rig.cockpit.getMFDPages()).toEqual({ left: 'MAVERICK', right: 'DATALINK' })
  })

  it('draws the same picture as the EW page for the same RWR state', () => {
    const rig = sortie()                                           // STORES left, EW right
    warn(rig)
    rig.frame()

    // The scope is the EW page's body: same box, same ring. The MFD draws it 14 px down under the tab row,
    // and adds its own title, counts, tab row and notice, none of which belong to the picture.
    const tab = 14
    const isExtra = (o: Op): boolean =>
      o.kind === 'fillText' && /^(EW \/ RWR|FLR: \d+|CHF: \d+|P\d .*|MAN|SEMI)$/.test(String(o.args[0]))
    const inTabRow = (o: Op): boolean =>
      Number(o.args[o.kind === 'fillText' ? 2 : 1]) < tab && ['fillText', 'fillRect', 'strokeRect'].includes(o.kind)
    // Only the style the call actually draws with counts: a canvas keeps the last stroke colour between frames.
    const picture = (ops: Op[], dy: number): unknown[] => ops.map(o => {
      // Rounded so a translate that was added and taken off again does not show as float noise.
      const args = o.args.map(a => (typeof a === 'number' ? Math.round(a * 1e6) / 1e6 : a))
      const at = POSITIONED[o.kind]
      if (at) args[at[0]! + 1] = Math.round((Number(args[at[0]! + 1]) + dy) * 1e6) / 1e6
      const style = o.kind.startsWith('stroke') || o.kind === 'stroke' ? [o.stroke, o.lineWidth] : o.kind.startsWith('fill') ? [o.fill] : []
      return [o.kind, args, ...style, ...(DRAWN_WITH_ALPHA.has(o.kind) ? [o.alpha] : [])]
    })

    const mfd = picture(rig.opsOf('mfd_right').filter(o => !isExtra(o) && !inTabRow(o)), -tab)
    const scope = picture(rig.opsOf(RWR_SCOPE_MESH), 0)
    expect(scope.length).toBeGreaterThan(40)
    expect(scope).toEqual(mfd)
    expect(RWR_SCOPE_H).toBe(256 - tab)
    expect(RWR_SCOPE_W).toBe(256)
  })

  it('draws the same picture when the MFD page was opened after the warning began', () => {
    const rig = sortie()
    leaveRwrPage(rig)
    warn(rig)
    rig.frame()
    rig.cockpit.pickBezel(rig.pad('right', 'T2'))                  // right face to RWR
    rig.frame()
    const dedicated = strings(rig.textsOf(RWR_SCOPE_MESH)).sort()
    const page = strings(rig.textsOf('mfd_right')).filter(t => /^(T|S|SA|M|\d+(\.\d)?k|◄ MSL \d+ ►)$/.test(t)).sort()
    expect(page).toEqual(dedicated)
  })

  it('stays up after the camera leaves and returns', () => {
    const rig = sortie()
    warn(rig)
    rig.cockpit.update(rig.player, new EntityManager(rig.scene, rig.player), [], false, 0)
    rig.frame()
    expect(strings(rig.textsOf(RWR_SCOPE_MESH))).toContain('SA')
  })
})

// ── Countermeasure counts ────────────────────────────────────────────────────

/** Colour a text was drawn in on a face, or undefined if it was not drawn. */
const colorOf = (rig: Rig, mesh: string, text: string): string | undefined => rig.textsOf(mesh).find(o => o.args[0] === text)?.fill

const NORMAL_READOUT = '#00ff44'
const NORMAL_STORES = '#4488ff'

describe('countermeasure counts', () => {
  it('starts with the full dispenser load in both places', () => {
    const rig = sortie()
    expect(A10C.cmdsFlareCount).toBe(120)
    expect(A10C.cmdsChaffCount).toBe(240)
    for (const mesh of [RWR_COUNTS_MESH, 'mfd_left']) {
      const t = strings(rig.textsOf(mesh))
      expect(t, mesh).toContain('FLARE 120')
      expect(t, mesh).toContain('CHAFF 240')
    }
    expect(colorOf(rig, RWR_COUNTS_MESH, 'FLARE 120')).toBe(NORMAL_READOUT)
    expect(colorOf(rig, 'mfd_left', 'CHAFF 240')).toBe(NORMAL_STORES)
  })

  it('spends stock through the existing flare and chaff keys and shows it on both faces', () => {
    const rig = sortie()
    rig.press({ flare: true })                                      // one pair
    expect(rig.player.cmds.flareCount).toBe(118)
    expect(rig.player.cmds.getActiveFlares()).toHaveLength(2)       // the decoys really exist
    rig.press({ chaff: true })
    expect(rig.player.cmds.chaffCount).toBe(239)
    expect(rig.player.cmds.getActiveChaffClouds()).toHaveLength(1)
    rig.frame()
    for (const mesh of [RWR_COUNTS_MESH, 'mfd_left']) {
      expect(strings(rig.textsOf(mesh)), mesh).toEqual(expect.arrayContaining(['FLARE 118', 'CHAFF 239']))
    }
  })

  it('runs a whole program on the existing sequencer and counts down to the same number on both faces', () => {
    const rig = sortie()
    rig.player.cmdsProgrammer.programIndex = 1                      // P2 BRST: four pairs and four chaff
    rig.press({ flare: true, chaff: true })
    for (let i = 0; i < 90; i++) rig.press({})
    expect(rig.player.cmds.flareCount).toBe(120 - 8)
    expect(rig.player.cmds.chaffCount).toBe(240 - 4)
    rig.frame()
    for (const mesh of [RWR_COUNTS_MESH, 'mfd_left']) {
      expect(strings(rig.textsOf(mesh)), mesh).toEqual(expect.arrayContaining(['FLARE 112', 'CHAFF 236']))
    }
  })

  it('turns a supply amber in both places when the last of it is released, and only that supply', () => {
    const rig = sortie()
    rig.player.cmds.flareCount = 2
    rig.player.cmds.chaffCount = 1
    rig.frame()
    expect(colorOf(rig, RWR_COUNTS_MESH, 'FLARE 2')).toBe(NORMAL_READOUT)
    expect(colorOf(rig, 'mfd_left', 'CHAFF 1')).toBe(NORMAL_STORES)

    rig.press({ flare: true })
    rig.frame()
    expect(rig.player.cmds.flareCount).toBe(0)
    expect(colorOf(rig, RWR_COUNTS_MESH, 'FLARE 0')).toBe(CM_EMPTY_COLOR)
    expect(colorOf(rig, 'mfd_left', 'FLARE 0')).toBe(CM_EMPTY_COLOR)
    expect(colorOf(rig, RWR_COUNTS_MESH, 'CHAFF 1')).toBe(NORMAL_READOUT)
    expect(colorOf(rig, 'mfd_left', 'CHAFF 1')).toBe(NORMAL_STORES)

    rig.press({ chaff: true })
    rig.frame()
    expect(colorOf(rig, RWR_COUNTS_MESH, 'CHAFF 0')).toBe(CM_EMPTY_COLOR)
    expect(colorOf(rig, 'mfd_left', 'CHAFF 0')).toBe(CM_EMPTY_COLOR)
  })

  describe.each([
    { flares: 0, chaff: 0 },
    { flares: 0, chaff: 80 },
    { flares: 40, chaff: 0 },
    { flares: 40, chaff: 80 },
  ])('with $flares flares and $chaff chaff', ({ flares, chaff }) => {
    const flareLine = `FLARE ${flares}`, chaffLine = `CHAFF ${chaff}`

    it('writes both counts in both places, amber exactly where the supply is empty', () => {
      const rig = sortie()
      rig.player.cmds.flareCount = flares
      rig.player.cmds.chaffCount = chaff
      rig.frame()
      for (const [mesh, normal] of [[RWR_COUNTS_MESH, NORMAL_READOUT], ['mfd_left', NORMAL_STORES]] as const) {
        expect(colorOf(rig, mesh, flareLine), `${mesh} ${flareLine}`).toBe(flares === 0 ? CM_EMPTY_COLOR : normal)
        expect(colorOf(rig, mesh, chaffLine), `${mesh} ${chaffLine}`).toBe(chaff === 0 ? CM_EMPTY_COLOR : normal)
      }
    })

    it('keeps the counts and the stock through the pilot pressing the keys and the camera changing', () => {
      const rig = sortie()
      rig.player.cmds.flareCount = flares
      rig.player.cmds.chaffCount = chaff
      rig.press({ flare: true, chaff: true })
      const f = rig.player.cmds.flareCount, c = rig.player.cmds.chaffCount
      // Pressing a key never takes more than there is, and an empty supply stays empty.
      expect(f).toBeGreaterThanOrEqual(0)
      expect(c).toBeGreaterThanOrEqual(0)
      if (flares === 0) expect(f).toBe(0)
      if (chaff === 0) expect(c).toBe(0)
      rig.cockpit.update(rig.player, new EntityManager(rig.scene, rig.player), [], false, 0)
      rig.frame()
      for (const mesh of [RWR_COUNTS_MESH, 'mfd_left']) {
        expect(strings(rig.textsOf(mesh)), mesh).toEqual(expect.arrayContaining([`FLARE ${f}`, `CHAFF ${c}`]))
      }
    })

    it('accepts no clicks on the readout or the scope, and clicks anywhere there change nothing', () => {
      const rig = sortie()
      rig.player.cmds.flareCount = flares
      rig.player.cmds.chaffCount = chaff
      rig.frame()
      const pages = rig.cockpit.getMFDPages()
      for (const face of [RWR_COUNTS_MESH, RWR_SCOPE_MESH]) {
        expect(rig.cockpit.pickBezel(rig.rayAt(face)), `click on ${face}`).toBeNull()
      }
      expect(rig.cockpit.pickBezel(rig.rayAt('CMSPGroup'))).toBeNull()
      expect(rig.player.cmds.flareCount).toBe(flares)
      expect(rig.player.cmds.chaffCount).toBe(chaff)
      expect(rig.player.cmds.getActiveFlares()).toHaveLength(0)
      expect(rig.player.cmds.getActiveChaffClouds()).toHaveLength(0)
      expect(rig.cockpit.getMFDPages()).toEqual(pages)
    })
  })

  it('has no key, pad or click target anywhere on the countermeasure console group or the RWR bay', () => {
    const { scene } = sortie()
    for (const name of ['CMSPGroup', 'RWRBay']) {
      scene.getObjectByName(name)!.traverse(o => {
        expect(o.userData.osb, `${name}/${o.name}`).toBeUndefined()
      })
    }
  })
})

// ── The rest of the fleet ────────────────────────────────────────────────────

describe('existing fleet', () => {
  it('has no dedicated RWR and no counts on the stores page', () => {
    const rig = sortie(F16C)
    expect(rig.scene.getObjectByName(RWR_SCOPE_MESH)).toBeUndefined()
    rig.cockpit.cycleLeftMFD(); rig.cockpit.cycleLeftMFD()          // RADAR -> EW -> STORES
    expect(rig.cockpit.getMFDPages().left).toBe('STORES')
    rig.frame()
    expect(strings(rig.textsOf('mfd_left'))).toContain('STORES')
    expect(strings(rig.textsOf('mfd_left')).some(t => t.startsWith('FLARE'))).toBe(false)
  })

  it('still shows the old red FLR / CHF line on its EW page', () => {
    const rig = sortie(F16C)                                        // RADAR left, EW right
    expect(strings(rig.textsOf('mfd_right'))).toEqual(expect.arrayContaining(['EW / RWR', `FLR: ${F16C.cmdsFlareCount}`, `CHF: ${F16C.cmdsChaffCount}`]))
  })
})
