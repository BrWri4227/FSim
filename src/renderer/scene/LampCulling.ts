import * as THREE from 'three'

const POINT_LIGHT_SHADE = 'RE_Direct( directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );'

/**
 * Three.js works out every lamp's full shading for every pixel on screen, even
 * where its light has already faded to nothing. The cockpit's lamps reach under
 * 3 m, yet the whole landscape paid for them. This skips a lamp wherever it adds
 * exactly nothing, so the picture is the same.
 *
 * Returns the patched chunk; throws if three.js no longer has the expected line.
 */
export function skipUnlitLamps(chunk: string): string {
  if (chunk.includes('if ( directLight.visible ) RE_Direct')) return chunk
  const lamps = chunk.indexOf('NUM_POINT_LIGHTS > 0')
  const at = chunk.indexOf(POINT_LIGHT_SHADE, lamps)
  if (lamps < 0 || at < 0) throw new Error('three.js point light shader has changed')
  return chunk.slice(0, at) + 'if ( directLight.visible ) ' + chunk.slice(at)
}

/** Apply to every lit material. Has to run before the first shader compiles. */
export function installLampCulling(): void {
  THREE.ShaderChunk.lights_fragment_begin = skipUnlitLamps(THREE.ShaderChunk.lights_fragment_begin)
}
