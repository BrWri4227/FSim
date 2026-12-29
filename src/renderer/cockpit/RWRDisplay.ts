import * as THREE from 'three'
import { showScreen } from './screenTexture'
import type { RWRState } from '../types/radar'
import { RWR_SCOPE_H, RWR_SCOPE_W, drawCountermeasureReadout, drawRWRScope } from './MFDPages/EWPage'

/** Canvas size of the counts readout, px. Same width as the scope so the two line up. */
export const RWR_COUNTS_W = 256
export const RWR_COUNTS_H = 172

/** Mesh names the cockpit model gives its dedicated RWR faces. */
export const RWR_SCOPE_MESH = 'rwr_scope'
export const RWR_COUNTS_MESH = 'rwr_counts'

function bindCanvas(mesh: THREE.Mesh, w: number, h: number): { ctx: CanvasRenderingContext2D; texture: THREE.CanvasTexture } {
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  const ctx = canvas.getContext('2d')!
  const texture = new THREE.CanvasTexture(canvas)
  const mat = mesh.material as THREE.MeshBasicMaterial
  showScreen(mat, texture)
  mat.color.set(0xffffff)
  return { ctx, texture }
}

/**
 * The always-on cockpit RWR: a scope and, under it, the flare and chaff counts.
 * It is not a page, so nothing the pilot does to the two MFDs touches it. The
 * scope uses the same drawing as the EW page, so the same RWR state gives the
 * same picture; the counts are a readout only and have no key behind them.
 */
export class RWRDisplay {
  private readonly scope: { ctx: CanvasRenderingContext2D; texture: THREE.CanvasTexture }
  private readonly counts: { ctx: CanvasRenderingContext2D; texture: THREE.CanvasTexture }

  constructor(scopeMesh: THREE.Mesh, countsMesh: THREE.Mesh) {
    this.scope = bindCanvas(scopeMesh, RWR_SCOPE_W, RWR_SCOPE_H)
    this.counts = bindCanvas(countsMesh, RWR_COUNTS_W, RWR_COUNTS_H)
  }

  update(rwr: RWRState, flareCount: number, chaffCount: number, timeSec: number): void {
    drawRWRScope(this.scope.ctx, RWR_SCOPE_W, RWR_SCOPE_H, rwr, timeSec)
    drawCountermeasureReadout(this.counts.ctx, RWR_COUNTS_W, RWR_COUNTS_H, flareCount, chaffCount)
    this.scope.texture.needsUpdate = true
    this.counts.texture.needsUpdate = true
  }

  dispose(): void {
    this.scope.texture.dispose()
    this.counts.texture.dispose()
  }
}
