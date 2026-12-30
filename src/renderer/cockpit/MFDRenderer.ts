import * as THREE from 'three'
import { showScreen } from './screenTexture'
import type { AircraftState } from '../types/aircraft'
import type { RadarState } from '../types/radar'
import type { RWRState } from '../types/radar'
import type { DataLinkContact } from '../types/radar'
import type { LoadedStore } from '../types/weapons'
import type { TargetingPodState } from '../avionics/TargetingPod'
import type { GroundTarget } from '../entities/GroundTarget'
import type { Aircraft } from '../entities/Aircraft'
import { computeLARInfo, selectedAAMissileSpec } from '../ui/HUDElements/TargetingComputer'
import { drawRadarPage } from './MFDPages/RadarPage'
import { drawEWPage }    from './MFDPages/EWPage'
import { drawStoresPage } from './MFDPages/StoresPage'
import { drawDataLinkPage } from './MFDPages/DataLinkPage'
import { drawFLIRPage } from './MFDPages/FLIRPage'
import { drawMaverickPage } from './MFDPages/MaverickPage'
import type { MaverickSeeker } from '../weapons/MaverickSeeker'
import { drawUnavailablePage } from './MFDPages/UnavailablePage'
import type { PodImage } from '../scene/PodCamera'

export type MFDPage = 'RADAR' | 'EW' | 'STORES' | 'DATALINK' | 'FLIR' | 'MAVERICK'

/** The page list every existing aircraft cycles through, in its original order. */
export const DEFAULT_MFD_PAGES: readonly MFDPage[] = ['RADAR', 'EW', 'STORES', 'DATALINK', 'FLIR']

const MFD_SIZE = 256
/** Backing pixels per layout unit: at 1 the text was blurred on the larger displays. */
const MFD_DPR = 2
/** Height of the page-tab strip along the top edge when tabs are on, canvas px. */
const TAB_H = 14
/** How long a one-line notice stays on the face, ms. */
const NOTICE_MS = 2200

export const NO_POD_FITTED = 'NO POD FITTED'
export const NO_MAVERICK_LOADED = 'NO MAVERICK LOADED'

/** What the aircraft carries, as far as page availability goes. */
export interface MFDEquipment {
  pod: boolean
  maverick: boolean
}

/** Short label for a page tab and for notices. */
export const PAGE_LABEL: Record<MFDPage, string> = {
  RADAR: 'RDR', EW: 'RWR', STORES: 'STO', DATALINK: 'DL', FLIR: 'FLIR', MAVERICK: 'MAV',
}

const PAGE_TITLE: Record<MFDPage, string> = {
  RADAR: 'RADAR', EW: 'EW / RWR', STORES: 'STORES', DATALINK: 'DATALINK', FLIR: 'FLIR', MAVERICK: 'AGM-65 MAVERICK',
}

/**
 * Why a page has nothing to show, or null when it is available. Availability is
 * about the equipment on the aircraft; whether a page may be selected at all is
 * a separate question (the page list), so an unavailable page stays selectable.
 * Null equipment means no restriction (the existing fleet).
 */
export function unavailableMessage(page: MFDPage, equipment: MFDEquipment | null): string | null {
  if (!equipment) return null
  if (page === 'FLIR' && !equipment.pod) return NO_POD_FITTED
  if (page === 'MAVERICK' && !equipment.maverick) return NO_MAVERICK_LOADED
  return null
}

/**
 * The page a cycle step lands on. Steps `step` places through `pages`, passing
 * over `opposite` (the page open on the other MFD) and wrapping at the ends.
 * Stays on `current` when there is nowhere else to go.
 */
export function nextPage(
  pages: readonly MFDPage[], current: MFDPage, step: 1 | -1, opposite: MFDPage | null,
): MFDPage {
  const n = pages.length
  const from = pages.indexOf(current)
  for (let k = 1; k <= n; k++) {
    const candidate = pages[(((from + step * k) % n) + n) % n]!
    if (candidate !== opposite) return candidate
  }
  return current
}

export interface MFDOptions {
  /** Pages this display can show, in cycle order. Defaults to the whole fleet list. */
  pages?: readonly MFDPage[]
  /** Reserve the top edge for a row of page tabs that line up with the top bezel keys. */
  tabs?: boolean
  /** Show the flare and chaff counts on the stores page (amber when a supply is empty). */
  countermeasureCounts?: boolean
}

/** Canvas x of the n-th top bezel key / tab, as a fraction of the face width. */
export function tabCenterFraction(index: number): number { return 0.1 + 0.2 * index }

export class MFDRenderer {
  private canvas: HTMLCanvasElement
  private ctx:    CanvasRenderingContext2D
  private texture: THREE.CanvasTexture
  readonly mesh:   THREE.Mesh
  /** Page width, layout units: the glass's own shape, so a circle stays round on a wide display. */
  private readonly width: number
  private readonly pages: readonly MFDPage[]
  private readonly tabs: boolean
  private readonly countermeasureCounts: boolean
  private pageIdx: number
  private flirImage: PodImage | null = null
  private maverickImage: PodImage | null = null
  /** Page open on the other MFD, for dimming its tab. Set by the controller. */
  private opposite: MFDPage | null = null
  private noticeText: string | null = null
  private noticeUntil = 0

  constructor(initialPage: MFDPage, quadMesh: THREE.Mesh, options: MFDOptions = {}) {
    this.pages = options.pages ?? DEFAULT_MFD_PAGES
    this.tabs = options.tabs ?? false
    this.countermeasureCounts = options.countermeasureCounts ?? false
    this.canvas  = document.createElement('canvas')
    const glass = (quadMesh.geometry as THREE.PlaneGeometry).parameters
    this.width = Math.round(MFD_SIZE * glass.width / glass.height)
    this.canvas.width = this.width * MFD_DPR
    this.canvas.height = MFD_SIZE * MFD_DPR
    this.ctx     = this.canvas.getContext('2d')!
    this.texture = new THREE.CanvasTexture(this.canvas)
    this.mesh    = quadMesh
    this.pageIdx = this.pages.indexOf(initialPage)
    if (this.pageIdx < 0) this.pageIdx = 0

    const mat = quadMesh.material as THREE.MeshBasicMaterial
    showScreen(mat, this.texture)
    // The placeholder face is tinted near-black; a basic material multiplies
    // its map by `color`, so leaving the tint in place blacks out the page.
    mat.color.set(0xffffff)
  }

  setFlirImage(image: PodImage | null): void { this.flirImage = image }
  setMaverickImage(image: PodImage | null): void { this.maverickImage = image }

  /** The page on the face right now. */
  get page(): MFDPage { return this.pages[this.pageIdx]! }
  get pageList(): readonly MFDPage[] { return this.pages }
  /** The one-line notice currently on the face, or null. */
  get notice(): string | null {
    return this.noticeText !== null && performance.now() < this.noticeUntil ? this.noticeText : null
  }

  /** Tell this face which page the other MFD has open. */
  setOpposite(page: MFDPage | null): void { this.opposite = page }

  flash(text: string): void {
    this.noticeText = text
    this.noticeUntil = performance.now() + NOTICE_MS
  }

  /** Go straight to `page`. False (and the page unchanged) when it is not on this face's list. */
  setPage(page: MFDPage): boolean {
    const idx = this.pages.indexOf(page)
    if (idx < 0) return false
    this.pageIdx = idx
    return true
  }

  cycleForward(skip: MFDPage | null = null): void { this.pageIdx = this.pages.indexOf(nextPage(this.pages, this.page, 1, skip)) }
  cycleBackward(skip: MFDPage | null = null): void { this.pageIdx = this.pages.indexOf(nextPage(this.pages, this.page, -1, skip)) }

  update(
    state: AircraftState,
    radar: RadarState,
    rwr: RWRState,
    stores: LoadedStore[],
    gunRounds: number,
    selectedWeapon: string,
    flareCount: number,
    chaffCount: number,
    dataLink: DataLinkContact[],
    pod: TargetingPodState | null = null,
    groundTargets: GroundTarget[] = [],
    enemies: Aircraft[] = [],
    cmdsStatus: { program: string; mode: string } | null = null,
    equipment: MFDEquipment | null = null,
    timeSec = performance.now() / 1000,
    maverick: MaverickSeeker | null = null,
  ): void {
    const page = this.page
    const top = this.tabs ? TAB_H : 0
    const w = this.width, h = MFD_SIZE - top
    this.ctx.setTransform(MFD_DPR, 0, 0, MFD_DPR, 0, 0)

    // Selected A/A missile envelope vs the current STT target, shared by the
    // RADAR (DLZ staple) and STORES (LAR readout) pages.
    const sttTarget = radar.sttTargetId
      ? enemies.find(e => e.entityId === radar.sttTargetId) ?? null
      : null
    const aamSpec = selectedAAMissileSpec(stores, selectedWeapon)
    const lar = aamSpec && sttTarget ? computeLARInfo(aamSpec, state, sttTarget.state) : null

    // Pages draw into their own w x h box; the tab strip, when on, takes the top rows.
    if (top > 0) { this.ctx.save(); this.ctx.translate(0, top) }

    const unavailable = unavailableMessage(page, equipment)
    if (unavailable) {
      drawUnavailablePage(this.ctx, w, h, PAGE_TITLE[page], unavailable)
    } else switch (page) {
      case 'RADAR':
        drawRadarPage(
          this.ctx, w, h, radar, state.positionNED, state.attitudeQuat, state.velocityNED,
          lar ? { rMinM: lar.rMinM, rNeM: lar.rNeM, rMaxM: lar.rMaxM, rangeM: lar.rangeM } : undefined, dataLink,
        )
        break
      case 'EW':
        drawEWPage(this.ctx, w, h, rwr, flareCount, chaffCount, timeSec, cmdsStatus)
        break
      case 'STORES':
        drawStoresPage(
          this.ctx, w, h, stores, gunRounds, selectedWeapon, lar,
          this.countermeasureCounts ? { flares: flareCount, chaff: chaffCount } : null,
        )
        break
      case 'DATALINK':
        drawDataLinkPage(this.ctx, w, h, dataLink, state.positionNED)
        break
      case 'FLIR':
        // Tabbed faces are the ones with clickable bezel keys (the A-10).
        if (pod) drawFLIRPage(this.ctx, w, h, pod, state.positionNED, groundTargets, state.attitudeQuat, this.flirImage, this.tabs)
        else {
          this.ctx.fillStyle = '#0a0a0a'
          this.ctx.fillRect(0, 0, w, h)
        }
        break
      case 'MAVERICK':
        drawMaverickPage(this.ctx, w, h, stores, maverick, this.maverickImage)
        break
    }

    if (top > 0) this.ctx.restore()
    if (this.tabs) this.drawTabs()
    const notice = this.notice
    if (notice) this.drawNotice(notice)

    this.texture.needsUpdate = true
  }

  /** Page tabs along the top edge, one over each top bezel key. */
  private drawTabs(): void {
    const ctx = this.ctx
    ctx.fillStyle = '#000000'
    ctx.fillRect(0, 0, this.width, TAB_H)
    ctx.font = '10px monospace'
    ctx.textAlign = 'center'
    this.pages.forEach((p, i) => {
      const cx = tabCenterFraction(i) * this.width
      const current = p === this.page
      ctx.fillStyle = current ? '#ffffff' : p === this.opposite ? '#5c6262' : '#9aa0a0'
      ctx.fillText(PAGE_LABEL[p], cx, 10)
      if (current) {
        ctx.strokeStyle = '#ffffff'
        ctx.lineWidth = 1
        ctx.strokeRect(cx - 21, 1, 42, TAB_H - 2)
      }
    })
    ctx.textAlign = 'left'
  }

  private drawNotice(text: string): void {
    const ctx = this.ctx
    ctx.fillStyle = '#000000'
    ctx.fillRect(0, MFD_SIZE - 18, this.width, 18)
    ctx.font = 'bold 11px monospace'
    ctx.fillStyle = '#ffb000'
    ctx.textAlign = 'center'
    ctx.fillText(text, this.width / 2, MFD_SIZE - 5)
    ctx.textAlign = 'left'
  }

  dispose(): void {
    this.texture.dispose()
  }
}
