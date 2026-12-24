import { describe, expect, it } from 'vitest'
import * as THREE from 'three'
import { unclippedCopy, warmupSceneShaders } from './ShaderWarmup'

describe('shader warm-up', () => {
  it('compiles the real scene, extras included, with a render target bound', () => {
    const scene = new THREE.Scene()
    const extra = new THREE.Mesh()
    let bound: unknown = null
    const calls: Array<{ scene: unknown; hadExtra: boolean; target: unknown }> = []
    const renderer = {
      getRenderTarget: () => bound,
      setRenderTarget: (t: unknown) => { bound = t },
      compile: (s: THREE.Scene) => {
        let hadExtra = false
        s.traverse(o => { if (o === extra) hadExtra = true })
        calls.push({ scene: s, hadExtra, target: bound })
      },
    } as unknown as THREE.WebGLRenderer
    warmupSceneShaders(renderer, scene, new THREE.Camera(), [extra])
    expect(calls).toHaveLength(1)
    expect(calls[0]!.scene).toBe(scene)
    expect(calls[0]!.hadExtra).toBe(true)
    expect(calls[0]!.target).toBeInstanceOf(THREE.WebGLRenderTarget)
    expect(bound).toBeNull()
    expect(scene.children).toHaveLength(0)
  })

  it('copies a jet without its clipping planes and leaves the original alone', () => {
    const mat = new THREE.MeshStandardMaterial({ clippingPlanes: [new THREE.Plane()] })
    const jet = new THREE.Group().add(new THREE.Mesh(new THREE.BoxGeometry(), mat))
    const copy = unclippedCopy(jet).children[0] as THREE.Mesh
    expect((copy.material as THREE.Material).clippingPlanes).toBeNull()
    expect(mat.clippingPlanes).toHaveLength(1)
  })
})
