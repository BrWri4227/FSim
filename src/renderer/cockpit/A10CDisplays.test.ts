/**
 * A-10C cockpit and its paired displays, driven through the real cockpit
 * controller: startup pages, both input routes (bezel click and the F1 / F2
 * cycle the session calls), opposite-page skipping with wraparound, equipment
 * messages, camera round trips, and the fleet's unchanged defaults.
 *
 * The suite runs on node with no DOM, so each canvas gets a recording 2D
 * context: every fillText is kept per canvas, which lets a test read what a
 * face actually drew rather than what the controller says it selected.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import * as THREE from 'three'
import { A10C } from '../data/aircraft/a10c'
import { F16C } from '../data/aircraft/f16c'
import { PlayerAircraft } from '../entities/PlayerAircraft'
import { EntityManager } from '../entities/EntityManager'
import { CockpitController, detailedCockpitIds } from './CockpitController'
import { A10CCockpit, A10C_MFD_SIZE_M, BEZEL_KEYS } from '../aircraftmodels/a10c/A10CCockpit'
import { NO_MAVERICK_LOADED, NO_POD_FITTED, nextPage, unavailableMessage, type MFDPage } from './MFDRenderer'
import type { AircraftSpec } from '../types/aircraft'
import type { LoadedStore } from '../types/weapons'
import { stationStore } from '../data/weapons/stationLoadout'

// ── Recording canvas ─────────────────────────────────────────────────────────

interface RecCanvas { width: number; height: number; texts: string[]; getContext: (k: string) => unknown }

/** A 2D context that accepts any call and keeps the text drawn. */
function recordingContext(texts: string[], canvas: unknown): unknown {
  const stub: unknown = new Proxy(function () { /* callable */ }, {
    get(_t, prop) {
      if (prop === Symbol.toPrimitive) return () => 0
      if (prop === 'canvas') return canvas
      if (prop === 'fillText') return (text: unknown) => { texts.push(String(text)) }
      if (prop === 'measureText') return () => ({ width: 10 })
      return stub
    },
    set() { return true },
    apply() { return stub },
  })
  return stub
}

function makeCanvas(): RecCanvas {
  const c: RecCanvas = {
    width: 0, height: 0, texts: [],
    getContext: (kind: string) => (kind === '2d' ? recordingContext(c.texts, c) : null),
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

// ── Harness ──────────────────────────────────────────────────────────────────

const MAVERICK_STORE: LoadedStore = {
  hardpointId: 'W2', weaponId: 'agm65', category: 'AGM_MISSILE', massKg: 210, dragPenalty: 0.01, remainingRounds: 1,
}

interface Rig {
  scene: THREE.Scene
  cockpit: CockpitController
  player: PlayerAircraft
  em: EntityManager
  frame: (cockpitView?: boolean) => void
  /** Text drawn on a face's canvas in the last frame. */
  textOf: (side: 'left' | 'right') => string[]
  /** Pointer ray that comes straight at one bezel key from in front of the face. */
  rayAt: (side: 'left' | 'right', key: string) => THREE.Raycaster
}

function buildRig(spec: AircraftSpec): Rig {
  const scene = new THREE.Scene()
  const player = new PlayerAircraft(spec, [], scene, true, false)
  const em = new EntityManager(scene, player)
  const cockpit = new CockpitController(scene, spec)
  const face = (side: 'left' | 'right'): THREE.Mesh => scene.getObjectByName(`mfd_${side}`) as THREE.Mesh
  const canvasOf = (side: 'left' | 'right'): RecCanvas =>
    ((face(side).material as THREE.MeshBasicMaterial).map as THREE.CanvasTexture).image as RecCanvas
  const frame = (cockpitView = true): void => {
    canvasOf('left').texts.length = 0
    canvasOf('right').texts.length = 0
    cockpit.update(player, em, [], cockpitView, 0)
    scene.updateMatrixWorld(true)
  }
  return {
    scene, cockpit, player, em, frame,
    textOf: side => [...canvasOf(side).texts],
    rayAt: (side, key) => {
      const pad = scene.getObjectByName(`${side === 'left' ? 'LeftMFD' : 'RightMFD'}_PAD_${key}`)!
      const at = pad.getWorldPosition(new THREE.Vector3())
      // The face looks along +Z of its own frame; stand half a metre out along that normal.
      const normal = new THREE.Vector3(0, 0, 1).applyQuaternion(pad.getWorldQuaternion(new THREE.Quaternion()))
      return new THREE.Raycaster(at.clone().addScaledVector(normal, 0.5), normal.clone().negate())
    },
  }
}

const sortie = (spec: AircraftSpec = A10C, stores: LoadedStore[] = [], fitPod = true): Rig => {
  const rig = buildRig(spec)
  const pod = fitPod ? stationStore(spec, 'W2', 'targeting_pod').store : null
  rig.player.state.loadedStores = pod ? [...stores, pod] : stores
  rig.frame()
  return rig
}

// ── Pure page logic ──────────────────────────────────────────────────────────

describe('page stepping', () => {
  const pages: MFDPage[] = ['STORES', 'EW', 'FLIR', 'MAVERICK', 'DATALINK']

  it('steps forward and wraps at the end', () => {
    expect(nextPage(pages, 'STORES', 1, null)).toBe('EW')
    expect(nextPage(pages, 'DATALINK', 1, null)).toBe('STORES')
  })

  it('steps backward and wraps at the start', () => {
    expect(nextPage(pages, 'EW', -1, null)).toBe('STORES')
    expect(nextPage(pages, 'STORES', -1, null)).toBe('DATALINK')
  })

  it('passes over the page the other face has open, in both directions and across the wrap', () => {
    expect(nextPage(pages, 'STORES', 1, 'EW')).toBe('FLIR')
    expect(nextPage(pages, 'FLIR', -1, 'EW')).toBe('STORES')
    expect(nextPage(pages, 'MAVERICK', 1, 'DATALINK')).toBe('STORES')
    expect(nextPage(pages, 'EW', -1, 'STORES')).toBe('DATALINK')
  })

  it('stays put when there is nowhere else to go', () => {
    expect(nextPage(['EW'], 'EW', 1, null)).toBe('EW')
    expect(nextPage(['EW'], 'EW', 1, 'EW')).toBe('EW')
  })

  it('names the missing equipment and nothing else', () => {
    const bare = { pod: false, maverick: false }
    expect(unavailableMessage('FLIR', bare)).toBe(NO_POD_FITTED)
    expect(unavailableMessage('MAVERICK', bare)).toBe(NO_MAVERICK_LOADED)
    expect(unavailableMessage('STORES', bare)).toBeNull()
    expect(unavailableMessage('FLIR', { pod: true, maverick: false })).toBeNull()
    expect(unavailableMessage('MAVERICK', null)).toBeNull()
  })
})

// ── The A-10C through the controller ─────────────────────────────────────────

describe('A-10C displays', () => {
  it('is registered with its own cockpit and starts stores left, RWR right', () => {
    expect(detailedCockpitIds()).toContain('a10c')
    const { cockpit } = sortie()
    expect(cockpit.getMFDPages()).toEqual({ left: 'STORES', right: 'EW' })
  })

  it('draws what each face has selected, with a tab row naming the pages', () => {
    const rig = sortie()
    const left = rig.textOf('left'), right = rig.textOf('right')
    expect(left).toContain('STORES')
    expect(right).toContain('EW / RWR')
    for (const tab of ['STO', 'RWR', 'FLIR', 'MAV', 'DL']) {
      expect(left).toContain(tab)
      expect(right).toContain(tab)
    }
    // No onboard radar: there is no RADAR page to reach.
    expect(left).not.toContain('RDR')
  })

  describe('keyboard route (F1 and F2)', () => {
    it('skips the page open on the other face, tells the pilot, and wraps', () => {
      const { cockpit } = sortie()
      cockpit.cycleLeftMFD()                       // EW is on the right: STORES -> FLIR
      expect(cockpit.getMFDPages().left).toBe('FLIR')
      expect(cockpit.getMFDNotice('left')).toBe('RWR OPEN ON R MFD')
      cockpit.cycleLeftMFD()
      expect(cockpit.getMFDPages().left).toBe('MAVERICK')
      cockpit.cycleLeftMFD()
      expect(cockpit.getMFDPages().left).toBe('DATALINK')
      cockpit.cycleLeftMFD()                       // wraps to the first page
      expect(cockpit.getMFDPages().left).toBe('STORES')
      cockpit.cycleLeftMFD()                       // and skips EW again on the way round
      expect(cockpit.getMFDPages().left).toBe('FLIR')
      expect(cockpit.getMFDPages().right).toBe('EW')
    })

    it('skips the left face\'s page when the right face cycles past it', () => {
      const { cockpit } = sortie()
      cockpit.cycleRightMFD()                      // EW -> FLIR
      cockpit.cycleRightMFD()                      // MAVERICK
      cockpit.cycleRightMFD()                      // DATALINK
      expect(cockpit.getMFDPages().right).toBe('DATALINK')
      cockpit.cycleRightMFD()                      // STORES is on the left: wrap past it to EW
      expect(cockpit.getMFDPages()).toEqual({ left: 'STORES', right: 'EW' })
      expect(cockpit.getMFDNotice('right')).toBe('STO OPEN ON L MFD')
    })

    it('never puts the same page on both faces however the keys are pressed', () => {
      const { cockpit } = sortie()
      for (let i = 0; i < 40; i++) {
        if (i % 3 === 0) cockpit.cycleRightMFD(); else cockpit.cycleLeftMFD()
        const { left, right } = cockpit.getMFDPages()
        expect(left).not.toBe(right)
      }
    })
  })

  describe('bezel route', () => {
    it('selects the page under a top key', () => {
      const rig = sortie()
      const press = rig.cockpit.pickBezel(rig.rayAt('left', 'T3'))      // FLIR
      expect(press).toEqual({ mfd: 'left', key: 'T3', changed: true })
      expect(rig.cockpit.getMFDPages().left).toBe('FLIR')
      rig.frame()
      expect(rig.textOf('left')).toContain('FLIR OFF')
    })

    it('refuses the page the other face has open and says so', () => {
      const rig = sortie()
      const press = rig.cockpit.pickBezel(rig.rayAt('left', 'T2'))      // EW is on the right
      expect(press).toEqual({ mfd: 'left', key: 'T2', changed: false })
      expect(rig.cockpit.getMFDPages().left).toBe('STORES')
      rig.frame()
      expect(rig.textOf('left')).toContain('RWR OPEN ON R MFD')
    })

    it('steps forward on B5 and back on B1, through the same cycle as the keyboard', () => {
      const rig = sortie()
      rig.cockpit.pickBezel(rig.rayAt('right', 'B5'))                  // EW -> FLIR
      expect(rig.cockpit.getMFDPages().right).toBe('FLIR')
      rig.cockpit.pickBezel(rig.rayAt('right', 'B1'))                  // back to EW
      expect(rig.cockpit.getMFDPages().right).toBe('EW')
      rig.cockpit.pickBezel(rig.rayAt('right', 'B1'))                  // STORES is on the left: wraps to DATALINK
      expect(rig.cockpit.getMFDPages().right).toBe('DATALINK')
    })

    it('presses a key with no page action without changing anything', () => {
      const rig = sortie()
      expect(rig.cockpit.pickBezel(rig.rayAt('left', 'L2'))).toEqual({ mfd: 'left', key: 'L2', changed: false })
      expect(rig.cockpit.getMFDPages()).toEqual({ left: 'STORES', right: 'EW' })
    })

    it('hits nothing when the ray misses every key', () => {
      const rig = sortie()
      expect(rig.cockpit.pickBezel(new THREE.Raycaster(new THREE.Vector3(0, 500, 0), new THREE.Vector3(0, 1, 0)))).toBeNull()
    })

    it('mixes the two routes on one face', () => {
      const rig = sortie()
      rig.cockpit.pickBezel(rig.rayAt('left', 'T4'))                   // MAVERICK
      rig.cockpit.cycleLeftMFD()                                       // DATALINK
      rig.cockpit.pickBezel(rig.rayAt('left', 'T1'))                   // STORES
      expect(rig.cockpit.getMFDPages().left).toBe('STORES')
    })
  })

  describe('camera changes', () => {
    it('keeps both selections, and what is drawn, across two camera round trips', () => {
      const rig = sortie()
      rig.cockpit.pickBezel(rig.rayAt('left', 'T3'))                   // FLIR
      rig.cockpit.cycleRightMFD()                                      // EW -> MAVERICK? no: FLIR is on the left, so MAVERICK
      const chosen = rig.cockpit.getMFDPages()
      expect(chosen).toEqual({ left: 'FLIR', right: 'MAVERICK' })
      for (let trip = 0; trip < 2; trip++) {
        rig.frame(false)                                               // to the chase camera
        rig.frame(false)
        expect(rig.cockpit.getMFDPages()).toEqual(chosen)
        rig.frame(true)                                                // back in the seat
        expect(rig.cockpit.getMFDPages()).toEqual(chosen)
      }
      expect(rig.textOf('left')).toContain('FLIR OFF')
      expect(rig.textOf('right')).toContain(NO_MAVERICK_LOADED)
    })

    it('ignores clicks while the cockpit is hidden, and takes them again on return', () => {
      const rig = sortie()
      const ray = rig.rayAt('left', 'T3')
      rig.frame(false)
      expect(rig.cockpit.pickBezel(ray)).toBeNull()
      expect(rig.cockpit.getMFDPages().left).toBe('STORES')
      rig.frame(true)
      expect(rig.cockpit.pickBezel(rig.rayAt('left', 'T3'))?.changed).toBe(true)
    })

    it('keeps the selections when the keys are used between camera changes', () => {
      const rig = sortie()
      rig.frame(false)
      rig.cockpit.cycleLeftMFD()
      rig.frame(true)
      rig.cockpit.cycleRightMFD()
      rig.frame(false)
      rig.frame(true)
      expect(rig.cockpit.getMFDPages()).toEqual({ left: 'FLIR', right: 'MAVERICK' })
    })
  })

  describe('equipment', () => {
    it('temporarily replaces the left page while cycling Maverick variants', () => {
      const rig = sortie(A10C, [
        { ...MAVERICK_STORE, weaponId: 'agm65d' },
        { ...MAVERICK_STORE, hardpointId: 'E2', weaponId: 'agm65h' },
      ])
      rig.cockpit.pressBezelKey('left', 'T3')
      expect(rig.cockpit.getMFDPages()).toEqual({ left: 'FLIR', right: 'EW' })
      rig.player.cycleWeapon()
      rig.frame()
      expect(rig.cockpit.getMFDPages()).toEqual({ left: 'MAVERICK', right: 'EW' })
      expect(rig.textOf('left')).toContain('IR · BORESIGHT')
      rig.player.cycleWeapon()
      rig.frame()
      expect(rig.textOf('left')).toContain('TV · BORESIGHT')
      rig.player.cycleWeapon()
      rig.frame()
      expect(rig.cockpit.getMFDPages()).toEqual({ left: 'FLIR', right: 'EW' })
      rig.player.cycleWeapon()
      rig.frame()
      expect(rig.cockpit.getMFDPages()).toEqual({ left: 'MAVERICK', right: 'EW' })
    })

    it('shows NO POD FITTED on a jet with no pod, and the page stays selectable', () => {
      const rig = sortie(A10C, [], false)
      rig.cockpit.pickBezel(rig.rayAt('left', 'T3'))
      rig.frame()
      expect(rig.cockpit.getMFDPages().left).toBe('FLIR')
      expect(rig.textOf('left')).toContain(NO_POD_FITTED)
    })

    it('draws the FLIR page itself for the A-10C, which carries a pod', () => {
      expect(A10C.sensors?.targetingPod).toBe(true)
      const rig = sortie()
      rig.cockpit.pickBezel(rig.rayAt('left', 'T3'))
      rig.frame()
      const text = rig.textOf('left')
      expect(text).not.toContain(NO_POD_FITTED)
      expect(text).toContain('FLIR OFF')
    })

    it('shows NO MAVERICK LOADED with none on the rails', () => {
      const rig = sortie()
      rig.cockpit.pickBezel(rig.rayAt('left', 'T4'))
      rig.frame()
      expect(rig.cockpit.getMFDPages().left).toBe('MAVERICK')
      expect(rig.textOf('left')).toContain(NO_MAVERICK_LOADED)
    })

    it('shows the Maverick page once one is loaded, and the message again when it is fired', () => {
      const rig = sortie(A10C, [MAVERICK_STORE, { ...MAVERICK_STORE, hardpointId: 'E2' }])
      rig.cockpit.pickBezel(rig.rayAt('left', 'T4'))
      rig.frame()
      let text = rig.textOf('left')
      expect(text).toContain('AGM-65 MAVERICK')
      expect(text).toContain('RDY 2')
      expect(text).not.toContain(NO_MAVERICK_LOADED)

      rig.player.state.loadedStores = rig.player.state.loadedStores.map(s => ({ ...s, remainingRounds: 0 }))
      rig.frame()
      text = rig.textOf('left')
      expect(text).toContain(NO_MAVERICK_LOADED)
      expect(rig.cockpit.getMFDPages().left).toBe('MAVERICK')          // still where the pilot left it
    })
  })
})

// ── The rest of the fleet ────────────────────────────────────────────────────

describe('existing fleet defaults', () => {
  it('starts RADAR left and EW right, with no tab row', () => {
    const rig = sortie(F16C)
    expect(rig.cockpit.getMFDPages()).toEqual({ left: 'RADAR', right: 'EW' })
    expect(rig.textOf('left')).not.toContain('STO')
  })

  it('cycles the original five pages in order, each face on its own, passing over nothing', () => {
    const { cockpit } = sortie(F16C)
    const seen: (MFDPage | null)[] = []
    for (let i = 0; i < 5; i++) { cockpit.cycleLeftMFD(); seen.push(cockpit.getMFDPages().left) }
    expect(seen).toEqual(['EW', 'STORES', 'DATALINK', 'FLIR', 'RADAR'])
    // Both faces may show the same page: left stepped onto EW while right still had it.
    cockpit.cycleLeftMFD()
    expect(cockpit.getMFDPages()).toEqual({ left: 'EW', right: 'EW' })
    expect(cockpit.getMFDNotice('left')).toBeNull()
  })

  it('has no bezel keys to click and never shows an equipment message', () => {
    const rig = sortie(F16C)
    rig.cockpit.cycleLeftMFD(); rig.cockpit.cycleLeftMFD(); rig.cockpit.cycleLeftMFD(); rig.cockpit.cycleLeftMFD()
    expect(rig.cockpit.getMFDPages().left).toBe('FLIR')
    rig.frame()
    expect(rig.textOf('left')).not.toContain(NO_POD_FITTED)
    expect(rig.cockpit.pickBezel(new THREE.Raycaster(new THREE.Vector3(0, 0, 5), new THREE.Vector3(0, 0, -1)))).toBeNull()
  })
})

// ── Cockpit model ────────────────────────────────────────────────────────────

describe('A-10C cockpit model', () => {
  const rig = (): Rig => sortie()

  it('has two faces, each with twenty named keys and twenty click pads', () => {
    const { scene } = rig()
    for (const face of ['LeftMFD', 'RightMFD']) {
      for (const key of BEZEL_KEYS) {
        expect(scene.getObjectByName(`${face}_OSB_${key}`), `${face} ${key} key`).toBeDefined()
        expect(scene.getObjectByName(`${face}_PAD_${key}`), `${face} ${key} pad`).toBeDefined()
      }
    }
    expect(BEZEL_KEYS).toHaveLength(20)
  })

  it('makes every click pad big enough to hit at default zoom without overlapping its neighbour', () => {
    const { scene } = rig()
    for (const face of ['LeftMFD', 'RightMFD']) {
      const pads = BEZEL_KEYS.map(k => scene.getObjectByName(`${face}_PAD_${k}`) as THREE.Mesh)
      const boxes = pads.map(p => new THREE.Box3().setFromObject(p))
      for (const b of boxes) {
        const size = b.getSize(new THREE.Vector3())
        expect(Math.max(size.x, size.y)).toBeGreaterThanOrEqual(0.04)
      }
      for (let i = 0; i < boxes.length; i++) {
        for (let j = i + 1; j < boxes.length; j++) {
          const inter = boxes[i]!.clone().intersect(boxes[j]!)
          const s = inter.isEmpty() ? new THREE.Vector3() : inter.getSize(new THREE.Vector3())
          // Neighbouring pads may touch but not share a click area.
          expect(Math.min(s.x, s.y), `${face} pads ${BEZEL_KEYS[i]} / ${BEZEL_KEYS[j]}`).toBeLessThan(0.002)
        }
      }
    }
  })

  it('shows each screen at a readable angular size from the seat', () => {
    const { scene } = rig()
    // The cockpit group sits at the eye, oriented with the aircraft: measure in its frame.
    const group = scene.getObjectByName('cockpit_controller')!
    const eye = group.getWorldPosition(new THREE.Vector3())
    const toLocal = group.getWorldQuaternion(new THREE.Quaternion()).invert()
    for (const name of ['mfd_left', 'mfd_right']) {
      const screen = scene.getObjectByName(name)!
      const centre = screen.getWorldPosition(new THREE.Vector3())
      const toScreen = centre.clone().sub(eye).applyQuaternion(toLocal)
      const widthDeg = 2 * Math.atan((A10C_MFD_SIZE_M[0] / 2) / toScreen.length()) * 180 / Math.PI
      expect(widthDeg, `${name} subtends`).toBeGreaterThan(9)
      // In front of the pilot and below the line of sight, within the forward view.
      expect(toScreen.z).toBeLessThan(0)
      const azimuthDeg = Math.abs(Math.atan2(toScreen.x, -toScreen.z)) * 180 / Math.PI
      const depressionDeg = Math.atan2(-toScreen.y, -toScreen.z) * 180 / Math.PI
      expect(azimuthDeg).toBeLessThan(20)
      expect(depressionDeg).toBeGreaterThan(5)
      expect(depressionDeg).toBeLessThan(40)
    }
  })

  it('keeps the screens clear of the wear decals, which sit behind the display glass', () => {
    const { scene } = rig()
    const panel = scene.getObjectByName('PanelWear')
    expect(panel, 'wear decal on the main panel').toBeDefined()
    const normal = new THREE.Vector3(0, 0, 1).applyQuaternion(panel!.getWorldQuaternion(new THREE.Quaternion()))
    const along = (o: THREE.Object3D): number => o.getWorldPosition(new THREE.Vector3()).dot(normal)
    for (const name of ['mfd_left', 'mfd_right']) {
      expect(along(scene.getObjectByName(name)!)).toBeGreaterThan(along(panel!) + 0.02)
    }
    for (const name of ['LeftConsoleWear', 'RightConsoleWear', 'GlareshieldWear']) {
      expect(scene.getObjectByName(name), name).toBeDefined()
    }
  })

  it('groups the console switches by function and keeps the bay for the dedicated RWR free', () => {
    const { scene } = rig()
    for (const group of ['EngineStartGroup', 'FuelGroup', 'LightingGroup', 'CMSPGroup', 'ArmamentGroup', 'CommGroup', 'RWRBay']) {
      expect(scene.getObjectByName(group), group).toBeDefined()
    }
    // The bay is between the two faces, clear of both frames.
    const bay = new THREE.Box3().setFromObject(scene.getObjectByName('RWRBay')!)
    for (const face of ['LeftMFD', 'RightMFD']) {
      const box = new THREE.Box3().setFromObject(scene.getObjectByName(face)!)
      const inter = bay.clone().intersect(box)
      expect(inter.isEmpty() || inter.getSize(new THREE.Vector3()).x < 0.001, `${face} overlaps the RWR bay`).toBe(true)
    }
  })

  it('keeps the line of sight to the HUD clear of the coaming, posts and canopy bows', () => {
    const { scene } = rig()
    const group = scene.getObjectByName('cockpit_controller')!
    const root = scene.getObjectByName('cockpit_root')!
    const q = group.getWorldQuaternion(new THREE.Quaternion())
    const eye = group.getWorldPosition(new THREE.Vector3())
    const shoot = (downDeg: number): THREE.Intersection[] => {
      const a = downDeg * Math.PI / 180
      const dir = new THREE.Vector3(0, -Math.sin(a), -Math.cos(a)).applyQuaternion(q)
      const hits = new THREE.Raycaster(eye, dir, 0, 3).intersectObject(root, true)
      // The sim hides the canopy and HUD glass; transparent decals do not block the view either.
      return hits.filter(h => {
        let o: THREE.Object3D | null = h.object
        while (o) { if (!o.visible) return false; o = o.parent }
        const mat = (h.object as THREE.Mesh).material
        return !(mat instanceof THREE.MeshStandardMaterial && mat.transparent)
      })
    }
    expect(shoot(0).map(h => h.object.name)).toEqual([])
    expect(shoot(3).map(h => h.object.name)).toEqual([])
    // Sanity: the same ray pointed well down does strike the instrument panel.
    expect(shoot(28).length).toBeGreaterThan(0)
  })

  it('builds the same structure where there is no 2D canvas (decals and legends are the only difference)', () => {
    const inBrowser = new THREE.Scene()
    inBrowser.add(new A10CCockpit())
    vi.stubGlobal('document', { createElement: () => ({ width: 0, height: 0, getContext: () => null }) })
    try {
      const bare = new THREE.Scene()
      bare.add(new A10CCockpit())
      const names = (s: THREE.Scene): Set<string> => {
        const out = new Set<string>()
        s.traverse(o => { if (o.name) out.add(o.name) })
        return out
      }
      const withCanvas = names(inBrowser), without = names(bare)
      expect([...without].filter(n => !withCanvas.has(n))).toEqual([])
      const onlyWithCanvas = [...withCanvas].filter(n => !without.has(n))
      expect(onlyWithCanvas.every(n => /Wear$|legend$/.test(n)), onlyWithCanvas.join(', ')).toBe(true)
      for (const face of ['LeftMFD', 'RightMFD']) expect(without.has(face)).toBe(true)
    } finally {
      vi.stubGlobal('document', { createElement: (tag: string) => (tag === 'canvas' ? makeCanvas() : {}) })
    }
  })
})

describe('the pod picture on a cockpit display', () => {
  /** A ray straight at the middle of one face's screen. */
  const atScreen = (rig: Rig, side: 'left' | 'right'): THREE.Raycaster => {
    const screen = rig.scene.getObjectByName(`mfd_${side}`)!
    const at = screen.getWorldPosition(new THREE.Vector3())
    const normal = new THREE.Vector3(0, 0, 1).applyQuaternion(screen.getWorldQuaternion(new THREE.Quaternion()))
    return new THREE.Raycaster(at.clone().addScaledVector(normal, 0.5), normal.clone().negate())
  }

  it('can be picked only on a face showing FLIR, with the cockpit in view', () => {
    const rig = sortie()
    expect(rig.cockpit.showsPodPage()).toBe(false)
    expect(rig.cockpit.pickPodImage(atScreen(rig, 'left'))).toBe(false)
    rig.cockpit.pickBezel(rig.rayAt('left', 'T3'))
    rig.frame()
    expect(rig.cockpit.showsPodPage()).toBe(true)
    expect(rig.cockpit.pickPodImage(atScreen(rig, 'left'))).toBe(true)
    expect(rig.cockpit.pickPodImage(atScreen(rig, 'right'))).toBe(false)
    rig.frame(false)
    expect(rig.cockpit.pickPodImage(atScreen(rig, 'left'))).toBe(false)
  })

  it('gives the left display to the pod picture while the pod is flown with a Maverick selected', () => {
    const rig = sortie(A10C, [{ ...MAVERICK_STORE, hardpointId: 'W3', weaponId: 'agm65d' }])
    const pod = rig.player.targetingPod
    rig.player.cycleWeapon()
    rig.frame()
    expect(rig.cockpit.getMFDPages()).toEqual({ left: 'MAVERICK', right: 'EW' })

    pod.toggle()
    pod.setControlMode(true)
    rig.frame()
    expect(rig.cockpit.getMFDPages()).toEqual({ left: 'FLIR', right: 'EW' })
    expect(rig.cockpit.pickPodImage(atScreen(rig, 'left'))).toBe(true)

    pod.setControlMode(false)
    rig.frame()
    expect(rig.cockpit.getMFDPages()).toEqual({ left: 'MAVERICK', right: 'EW' })
    rig.player.cycleWeapon()
    rig.frame()
    expect(rig.cockpit.getMFDPages()).toEqual({ left: 'STORES', right: 'EW' })
  })

  it('leaves the Maverick page up when the right display already has the pod picture', () => {
    const rig = sortie(A10C, [{ ...MAVERICK_STORE, hardpointId: 'W3', weaponId: 'agm65d' }])
    rig.cockpit.pickBezel(rig.rayAt('right', 'T3'))
    rig.player.cycleWeapon()
    rig.player.targetingPod.toggle()
    rig.player.targetingPod.setControlMode(true)
    rig.frame()
    expect(rig.cockpit.getMFDPages()).toEqual({ left: 'MAVERICK', right: 'FLIR' })
  })

  it('steps the laser code digits from the left keys on the FLIR page only', () => {
    const rig = sortie()
    const pod = rig.player.targetingPod
    pod.toggle()
    rig.cockpit.pickBezel(rig.rayAt('left', 'L4'))
    expect(pod.state.laserCode).toBe(1688)
    rig.cockpit.pickBezel(rig.rayAt('left', 'T3'))
    rig.cockpit.pickBezel(rig.rayAt('left', 'L4'))
    expect(pod.state.laserCode).toBe(1788)
    rig.cockpit.pickBezel(rig.rayAt('left', 'L3'))
    rig.cockpit.pickBezel(rig.rayAt('left', 'L2'))
    expect(pod.state.laserCode).toBe(1711)
    rig.frame()
    expect(rig.textOf('left')).toEqual(expect.arrayContaining(['LSR 1711', '2ND 7', '3RD 1', '4TH 1']))
  })

  it('toggles the control hints from the Help key on the FLIR page only', () => {
    const rig = sortie()
    rig.player.targetingPod.toggle()
    rig.cockpit.pickBezel(rig.rayAt('left', 'R1'))
    expect(rig.player.targetingPod.state.helpVisible).toBe(false)
    rig.cockpit.pickBezel(rig.rayAt('left', 'T3'))
    rig.cockpit.pickBezel(rig.rayAt('left', 'R1'))
    expect(rig.player.targetingPod.state.helpVisible).toBe(true)
    rig.cockpit.pickBezel(rig.rayAt('left', 'R1'))
    expect(rig.player.targetingPod.state.helpVisible).toBe(false)
  })
})
