import { describe, expect, it } from 'vitest'
import * as THREE from 'three'
import { skipUnlitLamps } from './LampCulling'

describe('lamp culling', () => {
  it('guards the point lights in the installed three.js, and only those', () => {
    const before = THREE.ShaderChunk.lights_fragment_begin
    const after = skipUnlitLamps(before)
    expect(after.replace('if ( directLight.visible ) ', '')).toBe(before)
    const guard = after.indexOf('if ( directLight.visible )')
    expect(guard).toBeGreaterThan(after.indexOf('NUM_POINT_LIGHTS > 0'))
    expect(guard).toBeLessThan(after.indexOf('NUM_SPOT_LIGHTS > 0'))
    expect(skipUnlitLamps(after)).toBe(after)
  })
})
