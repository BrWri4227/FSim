import type { PostFXQuality } from './PostFXManager'

/** Graphics built into the processor, or no graphics hardware at all. */
const BUILT_IN = /swiftshader|llvmpipe|basic render|intel(?!.*\barc\b)|radeon(\(tm\))? graphics|vega \d+ graphics|radeon \d{3}m\b|mali|adreno/i
/** Older or entry-level cards, and Apple chips, which drive very dense screens. */
const MODEST = /\bgt[xs]? ?\d|\bmx ?\d{3}\b|\brx (4|5)\d\d\b|radeon (r[579]|hd)|\barc\b|apple/i

/** A starting point from the GPU's name. The pilot's own choice always wins. */
export function qualityForGpu(name: string): PostFXQuality {
  if (BUILT_IN.test(name)) return 'LOW'
  if (MODEST.test(name)) return 'MEDIUM'
  return 'HIGH'
}

let recommended: PostFXQuality | null = null

/** The graphics level to start this machine on before the pilot has picked one. */
export function recommendedQuality(): PostFXQuality {
  if (recommended) return recommended
  let name = ''
  if (typeof document !== 'undefined' && typeof document.createElement === 'function') {
    try {
      const gl = document.createElement('canvas').getContext?.('webgl2', { powerPreference: 'high-performance' })
      const info = gl?.getExtension('WEBGL_debug_renderer_info')
      if (gl && info) name = String(gl.getParameter(info.UNMASKED_RENDERER_WEBGL))
      gl?.getExtension('WEBGL_lose_context')?.loseContext()
    } catch { /* no WebGL to ask: keep the default */ }
  }
  return recommended = qualityForGpu(name)
}
