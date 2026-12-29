import * as THREE from 'three'

/**
 * Put a canvas that is redrawn every frame on a display face with its colours as painted.
 *
 * Marking the texture sRGB would do the same, but uploading a canvas to an sRGB texture is
 * slow enough to cost several milliseconds a frame for a pair of displays, so the
 * face's shader does the conversion and the upload stays a plain copy.
 * The curve is softer than true sRGB (2.2): distant one-pixel lines are averaged with the
 * black around them before it is applied, and the full curve made them too dim to read.
 */
export function showScreen(mat: THREE.MeshBasicMaterial, texture: THREE.CanvasTexture): void {
  mat.map = texture
  mat.onBeforeCompile = shader => {
    shader.fragmentShader = shader.fragmentShader.replace('#include <map_fragment>', /* glsl */`
      #include <map_fragment>
      diffuseColor.rgb = pow(diffuseColor.rgb, vec3(1.7));
    `)
  }
  mat.customProgramCacheKey = () => 'cockpit-screen'
  mat.needsUpdate = true
}
