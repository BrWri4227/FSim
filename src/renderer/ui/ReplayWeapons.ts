import * as THREE from 'three'
import { pathVisible, tracePath, type ReplayShots, type ShotHit, type ShotPath, type ShotSide } from '../mission/ReplayShots'
import { nedToThree } from '../utils/MathUtils'

export const SHOT_COLORS: Record<ShotSide, string> = { own: '#ffd34a', friendly: '#6fb7ff', enemy: '#ff5a4a' }
/** Rounds are drawn dimmer than missiles, and those that hit at full strength. */
const ROUND_GAIN = 0.45
/** How long a hit stays marked (s). */
export const HIT_SHOWN_SEC = 2.5
const MAX_VERTICES = 60_000
const MAX_HEADS = 2_000

/** The missiles and gunfire of a replay: their paths in the world, and hit markers over it. */
export class ReplayWeapons {
  shown = true
  private readonly paths: ShotPath[]
  private readonly hits: ShotHit[]
  private readonly lines: THREE.LineSegments<THREE.BufferGeometry, THREE.LineBasicMaterial>
  /** Where the missiles still flying are. */
  private readonly heads: THREE.Points<THREE.BufferGeometry, THREE.PointsMaterial>
  private readonly colors = Object.fromEntries(
    Object.entries(SHOT_COLORS).map(([side, css]) => [side, new THREE.Color(css)])) as Record<ShotSide, THREE.Color>

  constructor(private readonly scene: THREE.Scene, shots: ReplayShots | undefined, from: number, to: number) {
    // Those seen in this clip, newest first: with too much to draw, the oldest go without.
    this.paths = (shots?.paths ?? [])
      .filter(p => p.points.length >= 8 && p.points[0]! <= to && p.points[p.points.length - 4]! >= from)
      .sort((a, b) => b.points[0]! - a.points[0]!)
    this.hits = (shots?.hits ?? []).filter(h => h.time >= from && h.time <= to + 0.5)
    const buffers = (n: number): THREE.BufferGeometry => {
      const g = new THREE.BufferGeometry()
      for (const name of ['position', 'color']) {
        g.setAttribute(name, new THREE.BufferAttribute(new Float32Array(n * 3), 3).setUsage(THREE.DynamicDrawUsage))
      }
      g.setDrawRange(0, 0)
      return g
    }
    const segments = this.paths.reduce((n, p) => n + p.points.length / 4 - 1, 0)
    this.lines = new THREE.LineSegments(buffers(Math.min(MAX_VERTICES, segments * 2)), new THREE.LineBasicMaterial({ vertexColors: true }))
    this.heads = new THREE.Points(buffers(Math.min(MAX_HEADS, this.paths.length)),
      new THREE.PointsMaterial({ vertexColors: true, size: 7, sizeAttenuation: false }))
    // The buffers change every frame, so bounds worked out once would be wrong.
    this.lines.frustumCulled = this.heads.frustumCulled = false
    scene.add(this.lines, this.heads)
  }

  get empty(): boolean { return this.paths.length === 0 && this.hits.length === 0 }

  /** Lay out every path as it was at `time`. */
  update(time: number): void {
    this.lines.visible = this.heads.visible = this.shown
    if (!this.shown) return
    const line = this.lines.geometry, head = this.heads.geometry
    const linePos = line.attributes.position as THREE.BufferAttribute
    const lineCol = line.attributes.color as THREE.BufferAttribute
    const headPos = head.attributes.position as THREE.BufferAttribute
    const headCol = head.attributes.color as THREE.BufferAttribute
    let n = 0, h = 0
    for (const path of this.paths) {
      if (!pathVisible(path, time)) continue
      const { r, g, b } = this.colors[path.side]
      const gain = path.kind === 'missile' || path.hit ? 1 : ROUND_GAIN
      const at = tracePath(path, time, (from, to) => {
        if (n + 2 > linePos.count) return
        for (const p of [from, to]) {
          linePos.setXYZ(n, p[1], -p[2], -p[0])
          lineCol.setXYZ(n++, r * gain, g * gain, b * gain)
        }
      })
      if (!at || path.kind !== 'missile' || h >= headPos.count) continue
      headPos.setXYZ(h, at[1], -at[2], -at[0])
      headCol.setXYZ(h++, r, g, b)
    }
    line.setDrawRange(0, n)
    head.setDrawRange(0, h)
    for (const a of [linePos, lineCol, headPos, headCol]) a.needsUpdate = true
  }

  /** Ring each recent hit on the overlay, naming the missiles. */
  drawHits(ink: CanvasRenderingContext2D, camera: THREE.Camera, time: number, width: number, height: number): void {
    if (!this.shown) return
    ink.save()
    ink.lineWidth = 2
    ink.font = 'bold 13px monospace'
    ink.shadowColor = '#000'
    ink.shadowBlur = 4
    for (const hit of this.hits) {
      const age = time - hit.time
      if (age < 0 || age > HIT_SHOWN_SEC) continue
      const p = nedToThree(hit.position).project(camera)
      if (p.z < -1 || p.z > 1) continue
      const x = (p.x + 1) * width / 2, y = (1 - p.y) * height / 2
      const size = hit.label ? 14 : 5
      ink.globalAlpha = 1 - 0.8 * age / HIT_SHOWN_SEC
      ink.strokeStyle = ink.fillStyle = SHOT_COLORS[hit.side]
      ink.beginPath()
      ink.arc(x, y, size, 0, 2 * Math.PI)
      ink.stroke()
      if (hit.label) ink.fillText(hit.label + ' HIT', x + size + 6, y + 4)
    }
    ink.restore()
  }

  dispose(): void {
    this.scene.remove(this.lines, this.heads)
    for (const o of [this.lines, this.heads]) {
      o.geometry.dispose()
      o.material.dispose()
    }
  }
}
