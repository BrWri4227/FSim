import * as THREE from 'three'
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js'
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js'
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js'
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js'
import { GEffectPass, type GEffectInputs } from './GEffectPass'
import { GpuTimer } from './GpuTimer'
import { ResolutionGovernor } from './ResolutionGovernor'

export type PostFXQuality = 'HIGH' | 'MEDIUM' | 'LOW'

export const POSTFX_QUALITIES: readonly PostFXQuality[] = ['HIGH', 'MEDIUM', 'LOW']

export const POSTFX_QUALITY_LABELS: Record<PostFXQuality, string> = {
  HIGH:   'High — full bloom, soft shadows',
  MEDIUM: 'Medium — half-res bloom, hard shadows',
  LOW:    'Low — no bloom, no shadows',
}

/**
 * Renderer-level cost knobs for the same quality setting, consumed by
 * `SceneManager`. Shadow map size and device pixel ratio dominate GPU cost far
 * more than the post chain does, so the LOW preset has to reach them too or the
 * setting does nothing for the people who need it.
 */
export const RENDER_QUALITY: Record<PostFXQuality, {
  shadows: boolean
  shadowMapSize: number
  /** Half-width of the sun's shadow box around the camera, m. */
  shadowExtentM: number
  softShadows: boolean
  maxPixelRatio: number
  /** Individual trees are drawn out to this range, m (0 = none). */
  treeRadiusM: number
  treeShadows: boolean
  /** Trees keep their full model out to this range, m. */
  treeDetailM: number
}> = {
  // 4096 needs 128 MB of video memory for this one map. On a card already nearly
  // full it rendered about ten times slower than 3072 (90 ms against 8).
  HIGH:   { shadows: true,  shadowMapSize: 3072, shadowExtentM: 1500, softShadows: true,  maxPixelRatio: 2,   treeRadiusM: 6000, treeShadows: true,  treeDetailM: 1200 },
  MEDIUM: { shadows: true,  shadowMapSize: 2048, shadowExtentM: 1400, softShadows: false, maxPixelRatio: 1.5, treeRadiusM: 4000, treeShadows: true,  treeDetailM: 800 },
  LOW:    { shadows: false, shadowMapSize: 512,  shadowExtentM: 1000, softShadows: false, maxPixelRatio: 1,   treeRadiusM: 2500, treeShadows: false, treeDetailM: 300 },
}

const QUALITY_PRESETS: Record<PostFXQuality, { strength: number; radius: number; threshold: number; halfResBloom: boolean; bloomEnabled: boolean }> = {
  HIGH:   { strength: 0.45, radius: 0.40, threshold: 0.88, halfResBloom: false, bloomEnabled: true },
  MEDIUM: { strength: 0.40, radius: 0.35, threshold: 0.90, halfResBloom: true,  bloomEnabled: true },
  LOW:    { strength: 0.30, radius: 0.30, threshold: 0.92, halfResBloom: true,  bloomEnabled: false },
}

export class PostFXManager {
  private composer: EffectComposer
  private gPass: GEffectPass
  private bloomPass: UnrealBloomPass
  private quality: PostFXQuality = 'HIGH'
  private timeOfDayBloomStrength: number | null = null
  private viewportW = 1
  private viewportH = 1
  private readonly timer: GpuTimer
  private readonly governor = new ResolutionGovernor(1)

  constructor(private renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera, quality: PostFXQuality = 'HIGH') {
    this.timer = new GpuTimer(renderer)
    this.composer = new EffectComposer(renderer)
    // Sizes are worked out here, in whole pixels, rather than by the composer.
    this.composer.setPixelRatio(1)
    this.composer.addPass(new RenderPass(scene, camera))

    this.bloomPass = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.45, 0.40, 0.88)
    this.composer.addPass(this.bloomPass)

    this.gPass = new GEffectPass()
    this.composer.addPass(this.gPass)

    // The composer renders into linear HDR targets, and three.js skips tone
    // mapping and sRGB encoding for anything not drawn straight to the screen.
    // Without this pass the frame reached the display as raw linear values:
    // shadows and night scenes crushed to black, highlights clipped, and the
    // per-time-of-day exposure had no effect at all.
    this.composer.addPass(new OutputPass())

    this.setQuality(quality)
  }

  setQuality(quality: PostFXQuality): void {
    this.quality = quality
    const preset = QUALITY_PRESETS[quality]
    this.bloomPass.enabled = preset.bloomEnabled
    this.bloomPass.radius = preset.radius
    this.bloomPass.threshold = preset.threshold
    this.applyBloomStrength()
    this.applyBloomResolution()
  }

  getQuality(): PostFXQuality {
    return this.quality
  }

  setGEffect(e: GEffectInputs): void {
    this.gPass.setEffect(e)
  }

  /** Override the bloom strength for the current time-of-day (day = subtle, night = punchy). */
  setBloomStrength(strength: number): void {
    this.timeOfDayBloomStrength = strength
    this.applyBloomStrength()
  }

  /**
   * Time-of-day sets the absolute look; quality scales it relative to HIGH.
   * Kept as separate inputs because the two are set independently and in
   * either order — a bare assignment from one would clobber the other.
   */
  private applyBloomStrength(): void {
    const preset = QUALITY_PRESETS[this.quality]
    const base = this.timeOfDayBloomStrength ?? preset.strength
    const scale = preset.strength / QUALITY_PRESETS.HIGH.strength
    this.bloomPass.strength = base * scale
  }

  /** Share of the full resolution the scene is drawn at right now, per axis. */
  get renderScale(): number { return this.governor.scale }

  /**
   * Draw the frame. `intervalMs` is the real time since the last one: when the
   * GPU cannot keep up, the scene is drawn with fewer pixels and stretched over
   * the full canvas. HUD text is a separate canvas and always stays sharp.
   */
  render(intervalMs = 0): void {
    if (this.governor.frame(intervalMs, this.timer.read())) this.applySize()
    this.timer.begin()
    this.composer.render()
    this.timer.end()
  }

  setSize(w: number, h: number): void {
    this.viewportW = w
    this.viewportH = h
    this.governor.setLines(h * this.renderer.getPixelRatio())
    this.applySize()
  }

  private applySize(): void {
    const scale = this.renderer.getPixelRatio() * this.governor.scale
    this.composer.setSize(Math.max(1, Math.round(this.viewportW * scale)), Math.max(1, Math.round(this.viewportH * scale)))
    this.applyBloomResolution()
  }

  private applyBloomResolution(): void {
    const preset = QUALITY_PRESETS[this.quality]
    const scale = this.renderer.getPixelRatio() * this.governor.scale * (preset.halfResBloom ? 0.5 : 1)
    const w = Math.max(1, Math.floor(this.viewportW * scale))
    const h = Math.max(1, Math.floor(this.viewportH * scale))
    this.bloomPass.resolution.set(w, h)
    this.bloomPass.setSize(w, h)
  }

  dispose(): void {
    this.timer.dispose()
    for (const pass of this.composer.passes) pass.dispose()
    this.composer.dispose()
  }
}
