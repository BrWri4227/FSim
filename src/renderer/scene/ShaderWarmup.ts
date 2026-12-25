import * as THREE from 'three'
import { cloneUnclipped } from './ClonedMaterial'

/**
 * Ready everything in `scene`, hidden or not, plus `extras`: things that only
 * appear mid-fight (missiles, explosion debris, the next wave's jets). Call once,
 * after the scene is built and before its first frame, while the loading screen
 * is still up. A shader first met in flight freezes the game while it compiles.
 *
 * Three.js bakes the scene's lights, shadows and output format into each shader,
 * so this has to run with the real scene and, like the real frame, with a render
 * target bound. Compiling an object by itself builds a variant nothing uses.
 *
 * Compiling alone is not enough: the driver may finish a shader, and pictures and
 * shapes only reach the GPU, when something is first drawn. So the extras are
 * also drawn once, into a single pixel.
 *
 * `extras` materials must not be disposed afterwards, or their shaders go too.
 */
export function warmupSceneShaders(
  renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera, extras: readonly THREE.Object3D[],
): void {
  const root = new THREE.Group()
  root.add(...extras)
  // The camera is not looking at them. Draw them (and their shadows) regardless.
  const culled: THREE.Object3D[] = []
  root.traverse(o => { if (o.frustumCulled) { o.frustumCulled = false; culled.push(o) } })
  scene.add(root)
  const target = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType })
  const previous = renderer.getRenderTarget()
  renderer.setRenderTarget(target)
  renderer.compile(scene, camera)
  renderer.render(scene, camera)
  // Asking for a program's uniforms waits until the driver has finished it.
  for (const program of renderer.info.programs ?? []) program.getUniforms()
  renderer.setRenderTarget(previous)
  target.dispose()
  for (const o of culled) o.frustumCulled = true
  scene.remove(root)
}

/**
 * A copy of a jet as every other jet is drawn: without the clipping planes the
 * player's own carries, which make its shaders different ones.
 */
export function unclippedCopy(jet: THREE.Object3D): THREE.Object3D {
  const copy = jet.clone(true)
  copy.traverse(o => {
    if (!(o instanceof THREE.Mesh)) return
    const own = (m: THREE.Material): THREE.Material => {
      const c = cloneUnclipped(m)
      c.clippingPlanes = null
      return c
    }
    o.material = Array.isArray(o.material) ? o.material.map(own) : own(o.material)
  })
  return copy
}
