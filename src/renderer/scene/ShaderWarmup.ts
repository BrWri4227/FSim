import * as THREE from 'three'
import { cloneUnclipped } from './ClonedMaterial'

/**
 * Compile the shaders of everything in `scene`, hidden or not, plus `extras`:
 * things that only appear mid-fight (missiles, explosion debris). Call once,
 * after the scene is built and before its first frame, while the loading screen
 * is still up. A shader first met in flight freezes the game while it compiles.
 *
 * Three.js bakes the scene's lights, shadows and output format into each shader,
 * so this has to run with the real scene and, like the real frame, with a render
 * target bound. Compiling an object by itself builds a variant nothing uses.
 *
 * `extras` materials must not be disposed afterwards, or their shaders go too.
 */
export function warmupSceneShaders(
  renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera, extras: readonly THREE.Object3D[],
): void {
  const root = new THREE.Group()
  root.add(...extras)
  scene.add(root)
  const target = new THREE.WebGLRenderTarget(1, 1)
  const previous = renderer.getRenderTarget()
  renderer.setRenderTarget(target)
  renderer.compile(scene, camera)
  renderer.setRenderTarget(previous)
  target.dispose()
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
