import * as THREE from 'three'

/**
 * Altitude-aware atmospheric haze.
 *
 * three.js fog is uniform in every direction: a ray climbing into clear air at
 * 10 km fogs exactly as fast as one skimming the ground. Real haze lives in the
 * boundary layer and thins out exponentially with height, which is why from
 * altitude the ground below is sharp and only the far horizon washes out. With
 * uniform fog sized to the weather's visibility, the whole ground under a jet
 * at cruise altitude dissolved into a flat grey wall.
 *
 * Model: extinction density d(y) = d0 · exp(-y / H), integrated analytically
 * along the camera → fragment ray (optical depth τ), fog factor = 1 − e^(−τ).
 * `d0` comes from the meteorological visibility (Koschmieder: 2 % contrast
 * remains at the visibility distance at ground level, so d0 = ln 50 / V).
 *
 * The renderer only knows built-in fog types, so this rides on THREE.Fog's
 * `near` / `far` uniforms (density / scale height) and swaps the global fog
 * shader chunks once. Every built-in material picks it up with no per-material
 * plumbing.
 */

/** ln(50): optical depth at which 2 % contrast remains. */
export const KOSCHMIEDER_TAU = Math.log(50)

/**
 * Beyond this horizontal range from the camera everything fades fully to haze,
 * so the edge of the finite terrain sheet never shows against the sky.
 */
export const HAZE_FULL_RANGE_M = 140000
const HAZE_FADE_START_M = 105000

export class HeightFog extends THREE.Fog {
  constructor(color: THREE.ColorRepresentation, densityAtSeaLevel: number, scaleHeightM: number) {
    super(color, densityAtSeaLevel, scaleHeightM)
    installHeightFogChunks()
  }

  /** Extinction coefficient at sea level, 1/m. */
  get density(): number { return this.near }
  set density(v: number) { this.near = v }

  /** Height over which density falls by e, m. */
  get scaleHeight(): number { return this.far }
  set scaleHeight(v: number) { this.far = v }
}

/** Sea-level density for a given meteorological visibility. */
export function densityForVisibility(visibilityM: number): number {
  return KOSCHMIEDER_TAU / Math.max(visibilityM, 300)
}

/**
 * CPU mirror of the shader's optical depth, for tests and for anything that
 * wants to know how hazy a line of sight is.
 */
export function opticalDepth(
  density: number,
  scaleHeightM: number,
  fromY: number,
  toY: number,
  distanceM: number,
): number {
  const yc = Math.max(fromY, 0)
  const yp = Math.max(toY, 0)
  const k = (yp - yc) / scaleHeightM
  const f = Math.abs(k) > 1e-4 ? (1 - Math.exp(-k)) / k : 1 - k * 0.5
  return density * distanceM * Math.exp(-yc / scaleHeightM) * f
}

export function fogFactor(
  density: number,
  scaleHeightM: number,
  fromY: number,
  toY: number,
  distanceM: number,
): number {
  return 1 - Math.exp(-opticalDepth(density, scaleHeightM, fromY, toY, distanceM))
}

/** GLSL shared by the fog chunk and the sky shader so both haze identically. */
export const HEIGHT_FOG_GLSL = /* glsl */`
  float heightFogDepth(float density, float scaleH, float yc, float yp, float dist) {
    yc = max(yc, 0.0);
    yp = max(yp, 0.0);
    float k = (yp - yc) / scaleH;
    float f = abs(k) > 1e-4 ? (1.0 - exp(-k)) / k : 1.0 - k * 0.5;
    return density * dist * exp(-yc / scaleH) * f;
  }
`

let installed = false

// Install at import so no material can compile against the stock chunks first.
installHeightFogChunks()

function installHeightFogChunks(): void {
  if (installed) return
  installed = true

  THREE.ShaderChunk.fog_pars_vertex = /* glsl */`
#ifdef USE_FOG
  varying vec3 vFogOffset;
#endif
`
  // mvPosition is view space; rotating it back by the view matrix's transpose
  // gives the camera → vertex vector in world axes without a matrix inverse.
  THREE.ShaderChunk.fog_vertex = /* glsl */`
#ifdef USE_FOG
  vFogOffset = transpose(mat3(viewMatrix)) * mvPosition.xyz;
#endif
`
  THREE.ShaderChunk.fog_pars_fragment = /* glsl */`
#ifdef USE_FOG
  uniform vec3 fogColor;
  varying vec3 vFogOffset;
  #ifdef FOG_EXP2
    uniform float fogDensity;
  #else
    uniform float fogNear;
    uniform float fogFar;
  #endif
  ${HEIGHT_FOG_GLSL}
#endif
`
  THREE.ShaderChunk.fog_fragment = /* glsl */`
#ifdef USE_FOG
  float fogDist = length(vFogOffset);
  #ifdef FOG_EXP2
    float fogFactor = 1.0 - exp(-fogDensity * fogDensity * fogDist * fogDist);
  #else
    float fogTau = heightFogDepth(fogNear, fogFar, cameraPosition.y, cameraPosition.y + vFogOffset.y, fogDist);
    float fogFactor = 1.0 - exp(-fogTau);
    fogFactor = max(fogFactor, smoothstep(${HAZE_FADE_START_M.toFixed(1)}, ${HAZE_FULL_RANGE_M.toFixed(1)}, length(vFogOffset.xz)));
  #endif
  gl_FragColor.rgb = mix(gl_FragColor.rgb, fogColor, fogFactor);
#endif
`
}
