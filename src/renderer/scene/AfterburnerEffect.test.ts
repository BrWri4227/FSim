import { describe, expect, it } from 'vitest'
import * as THREE from 'three'
import { AfterburnerEffect } from './AfterburnerEffect'
import { getAfterburnerProfile } from '../data/afterburnerProfiles'
import { drawThrottleBar } from '../ui/HUDElements/ThrottleBar'

/** Flame meshes are the two non-sprite, non-light children the effect adds. */
function flames(parent: THREE.Object3D): THREE.Mesh[] {
  return parent.children.filter((o): o is THREE.Mesh => o instanceof THREE.Mesh)
}

function settle(effect: AfterburnerEffect, throttle: number, abThreshold: number): void {
  for (let i = 0; i < 60; i++) effect.update(throttle, abThreshold, 1 / 60)
}

describe('afterburner flame', () => {
  it('lights at the afterburner detent on a jet that has one', () => {
    const nozzle = new THREE.Object3D()
    const effect = new AfterburnerEffect(nozzle, getAfterburnerProfile('f16c'))
    settle(effect, 1, 0.75)
    expect(flames(nozzle).every(m => m.visible)).toBe(true)
  })

  it('never lights on an engine with no afterburner, even at full throttle', () => {
    const nozzle = new THREE.Object3D()
    const effect = new AfterburnerEffect(nozzle, getAfterburnerProfile('a10c'))
    settle(effect, 1, 1)
    expect(flames(nozzle)).toHaveLength(2)
    expect(flames(nozzle).every(m => !m.visible)).toBe(true)
  })
})

describe('nozzle light', () => {
  it('stays one visible light in the scene when the jet is hidden, just dark', () => {
    const scene = new THREE.Scene()
    const jet = new THREE.Group()
    const nozzle = new THREE.Object3D()
    nozzle.position.set(-5, 0, 0)
    jet.add(nozzle)
    scene.add(jet)
    const effect = new AfterburnerEffect(nozzle, getAfterburnerProfile('f16c'), 0, scene)
    jet.position.set(100, 200, 300)
    settle(effect, 1, 0.75)
    const [light] = scene.children.filter((o): o is THREE.PointLight => o instanceof THREE.PointLight)
    expect(light!.intensity).toBeGreaterThan(0)
    expect(light!.position.toArray()).toEqual([95, 200, 300])
    jet.visible = false
    effect.lightOff()
    expect(light!.visible).toBe(true)
    expect(light!.intensity).toBe(0)
    effect.dispose()
    expect(scene.children).toEqual([jet])
  })
})

describe('throttle bar', () => {
  function draw(throttle: number, abThreshold: number): string[] {
    const texts: string[] = []
    const ctx = new Proxy({}, {
      get: (_t, prop) => {
        if (prop === 'fillText') return (text: string) => { texts.push(text) }
        return () => undefined
      },
      set: () => true,
    }) as unknown as CanvasRenderingContext2D
    drawThrottleBar(ctx, 0, 0, throttle, abThreshold, 1)
    return texts
  }

  it('labels the afterburner zone only when the engine has one', () => {
    expect(draw(1, 0.75)).toContain('AB')
    expect(draw(1, 1)).toEqual(['THR'])
  })
})
