import * as THREE from 'three'
import { sampleTerrainHeightCoarseM, WATER_LEVEL_M } from './TerrainHeight'

/**
 * Shared shading for everything that sits on the terrain (ground tiles, trees).
 *
 * Mountains shadow the land around them via a ray march through a coarse
 * heightmap of the world toward the sun — done per vertex, so it costs a few
 * dozen texture taps per vertex rather than a shadow map that could never cover
 * 300 km. The same heightmap gives valleys an ambient-occlusion term. Because
 * it is evaluated against the live sun uniform, every time-of-day preset gets
 * the right shadows with no rebuild.
 *
 * Fine shadows (aircraft, trees, buildings) still come from the regular
 * three.js shadow map near the camera; both multiply together.
 */

/** Heightmap coverage: ±HEIGHTMAP_HALF_M around the origin. */
const HEIGHTMAP_HALF_M = 163840
const HEIGHTMAP_RES = 1024

export const terrainShadingUniforms = {
  uHeightTex: { value: null as THREE.Texture | null },
  /** xy = world x/z of the texture's (0,0) corner, z = size m, w = 1/size. */
  uHeightRect: { value: new THREE.Vector4(-HEIGHTMAP_HALF_M, -HEIGHTMAP_HALF_M, HEIGHTMAP_HALF_M * 2, 1 / (HEIGHTMAP_HALF_M * 2)) },
  /** Normalised direction toward the sun (or moon), three.js world. */
  uSunDirT: { value: new THREE.Vector3(0.52, 0.83, -0.21) },
  uDetailTex: { value: null as THREE.Texture | null },
}

export function setTerrainSunDirection(dir: THREE.Vector3): void {
  terrainShadingUniforms.uSunDirT.value.copy(dir).normalize()
}

let heightTex: THREE.DataTexture | null = null
let detailTex: THREE.Texture | null = null
let refCount = 0

/** Build the shared textures (once per scene lifetime). */
export function acquireTerrainShading(): void {
  refCount++
  if (heightTex) return
  heightTex = buildHeightTexture()
  detailTex = buildDetailTexture()
  terrainShadingUniforms.uHeightTex.value = heightTex
  terrainShadingUniforms.uDetailTex.value = detailTex
}

export function releaseTerrainShading(): void {
  refCount = Math.max(0, refCount - 1)
  if (refCount > 0) return
  heightTex?.dispose()
  detailTex?.dispose()
  heightTex = null
  detailTex = null
  terrainShadingUniforms.uHeightTex.value = null
  terrainShadingUniforms.uDetailTex.value = null
}

function buildHeightTexture(): THREE.DataTexture {
  const N = HEIGHTMAP_RES
  const data = new Uint16Array(N * N)
  const step = (HEIGHTMAP_HALF_M * 2) / N
  for (let j = 0; j < N; j++) {
    // texel centre, three.js world z
    const z = -HEIGHTMAP_HALF_M + (j + 0.5) * step
    for (let i = 0; i < N; i++) {
      const x = -HEIGHTMAP_HALF_M + (i + 0.5) * step
      const h = Math.max(WATER_LEVEL_M, sampleTerrainHeightCoarseM(-z, x))
      data[j * N + i] = THREE.DataUtils.toHalfFloat(h)
    }
  }
  const tex = new THREE.DataTexture(data, N, N, THREE.RedFormat, THREE.HalfFloatType)
  tex.minFilter = THREE.LinearFilter
  tex.magFilter = THREE.LinearFilter
  tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping
  tex.generateMipmaps = false
  tex.needsUpdate = true
  return tex
}

/**
 * Tileable multi-octave value noise (R) used for albedo breakup at several
 * world scales. Periodic lattice so it repeats seamlessly.
 */
function buildDetailTexture(): THREE.Texture {
  const SIZE = 256
  const data = new Uint8Array(SIZE * SIZE * 4)
  let seed = 1337
  const rand = (): number => {
    seed = (Math.imul(seed, 1664525) + 1013904223) | 0
    return ((seed >>> 8) & 0xffff) / 0xffff
  }
  const octaves = [4, 8, 16, 32, 64]
  const lattices = octaves.map(p => {
    const l = new Float32Array(p * p)
    for (let i = 0; i < l.length; i++) l[i] = rand()
    return l
  })
  const fade = (t: number): number => t * t * (3 - 2 * t)
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      let v = 0
      let amp = 0.5
      let norm = 0
      for (let o = 0; o < octaves.length; o++) {
        const p = octaves[o]!
        const l = lattices[o]!
        const fx = (x / SIZE) * p
        const fy = (y / SIZE) * p
        const ix = Math.floor(fx)
        const iy = Math.floor(fy)
        const tx = fade(fx - ix)
        const ty = fade(fy - iy)
        const x0 = ix % p, x1 = (ix + 1) % p, y0 = iy % p, y1 = (iy + 1) % p
        const a = l[y0 * p + x0]!, b = l[y0 * p + x1]!, c = l[y1 * p + x0]!, d = l[y1 * p + x1]!
        v += amp * (a + (b - a) * tx + (c - a) * ty + (a - b - c + d) * tx * ty)
        norm += amp
        amp *= 0.55
      }
      v /= norm
      // Stretch contrast around the mean
      const byte = Math.max(0, Math.min(255, Math.round(((v - 0.5) * 1.8 + 0.5) * 255)))
      const k = (y * SIZE + x) * 4
      data[k] = data[k + 1] = data[k + 2] = byte
      data[k + 3] = 255
    }
  }
  const tex = new THREE.DataTexture(data, SIZE, SIZE, THREE.RGBAFormat, THREE.UnsignedByteType)
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping
  tex.magFilter = THREE.LinearFilter
  tex.minFilter = THREE.LinearMipmapLinearFilter
  tex.generateMipmaps = true
  tex.anisotropy = 8
  tex.needsUpdate = true
  return tex
}

// ── GLSL ────────────────────────────────────────────────────────────────────

const VERTEX_PARS = /* glsl */`
  uniform sampler2D uHeightTex;
  uniform vec4 uHeightRect;
  uniform vec3 uSunDirT;
  varying vec3 vTerrWorld;
  varying float vTerrSun;
  varying float vTerrAO;

  float terrH(vec2 xz) {
    vec2 uv = (xz - uHeightRect.xy) * uHeightRect.w;
    return texture2D(uHeightTex, uv).r;
  }

  bool terrInMap(vec2 xz) {
    vec2 uv = (xz - uHeightRect.xy) * uHeightRect.w;
    return uv.x > 0.0 && uv.y > 0.0 && uv.x < 1.0 && uv.y < 1.0;
  }

  // Soft sun visibility from a march through the heightmap toward the sun.
  float terrSunVisibility(vec3 wp) {
    if (!terrInMap(wp.xz)) return 1.0;
    float horiz = length(uSunDirT.xz);
    if (horiz < 1e-3) return 1.0;
    vec2 dir = uSunDirT.xz / horiz;
    float rise = uSunDirT.y / horiz;          // metres up per metre along the ground
    // The heightmap is coarse (~320 m texels); start above whichever is higher,
    // the true surface or the coarse one, so bumps don't shadow themselves.
    float y0 = max(wp.y, terrH(wp.xz)) + 12.0;
    float vis = 1.0;
    float t = 260.0;
    for (int i = 0; i < 24; i++) {
      float rayY = y0 + t * rise;
      float h = terrH(wp.xz + dir * t);
      float pen = t * 0.03 + 20.0;            // penumbra widens with distance
      vis = min(vis, smoothstep(-pen, pen, rayY - h));
      if (rayY > 4600.0) break;               // above the highest terrain
      t = t * 1.24 + 60.0;
    }
    return vis;
  }

  // Valley occlusion of the sky: how much the surrounding terrain rises above us.
  float terrAmbientOcclusion(vec3 wp) {
    if (!terrInMap(wp.xz)) return 1.0;
    float y0 = max(wp.y, terrH(wp.xz) - 30.0);
    float occ = 0.0;
    for (int i = 0; i < 8; i++) {
      float a = float(i) * 0.7853982;
      vec2 o = vec2(cos(a), sin(a));
      float rise1 = max(0.0, terrH(wp.xz + o * 700.0) - y0) / 700.0;
      float rise2 = max(0.0, terrH(wp.xz + o * 1800.0) - y0) / 1800.0;
      occ += min(1.0, max(rise1, rise2));
    }
    return 1.0 - clamp(occ / 8.0 * 1.1, 0.0, 0.55);
  }
`

const FRAGMENT_PARS = /* glsl */`
  varying vec3 vTerrWorld;
  varying float vTerrSun;
  varying float vTerrAO;
`

/**
 * Patch a MeshStandardMaterial so its direct light is shadowed by terrain and
 * its ambient light occluded by valleys. `perInstance` evaluates once per
 * instanced object (trees) instead of per vertex.
 */
export function applyTerrainLighting(mat: THREE.MeshStandardMaterial, opts: {
  perInstance?: boolean
  /** Extra fragment GLSL run after the albedo is set (has vTerrWorld). */
  albedoGLSL?: string
  albedoPars?: string
  /** Extra vertex varyings/pars + body (after world pos). */
  vertexPars?: string
  vertexBody?: string
  cacheKey: string
}): void {
  mat.onBeforeCompile = shader => {
    shader.uniforms.uHeightTex = terrainShadingUniforms.uHeightTex
    shader.uniforms.uHeightRect = terrainShadingUniforms.uHeightRect
    shader.uniforms.uSunDirT = terrainShadingUniforms.uSunDirT
    shader.uniforms.uDetailTex = terrainShadingUniforms.uDetailTex

    const worldExpr = opts.perInstance
      ? 'modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)'
      : '(modelMatrix * vec4(transformed, 1.0))'
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${VERTEX_PARS}\n${opts.vertexPars ?? ''}`)
      .replace('#include <project_vertex>', `#include <project_vertex>
        vec4 terrWorld4 = ${worldExpr};
        vTerrWorld = terrWorld4.xyz;
        vTerrSun = terrSunVisibility(terrWorld4.xyz);
        vTerrAO = terrAmbientOcclusion(terrWorld4.xyz);
        ${opts.vertexBody ?? ''}`)

    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${FRAGMENT_PARS}\n${opts.albedoPars ?? ''}`)
      .replace('#include <color_fragment>', `#include <color_fragment>\n${opts.albedoGLSL ?? ''}`)
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
        reflectedLight.directDiffuse *= vTerrSun;
        reflectedLight.directSpecular *= vTerrSun;
        reflectedLight.indirectDiffuse *= vTerrAO;`)
  }
  mat.customProgramCacheKey = () => opts.cacheKey
}

/** Ground-tile albedo detail: multi-scale noise breakup and farmland patchwork. */
export const GROUND_ALBEDO_PARS = /* glsl */`
  uniform sampler2D uDetailTex;
  varying vec2 vTerrMask;

  float terrHash12(vec2 p) {
    vec3 p3 = fract(vec3(p.xyx) * 0.1031);
    p3 += dot(p3, p3.yzx + 33.33);
    return fract((p3.x + p3.y) * p3.z);
  }
`

export const GROUND_ALBEDO_GLSL = /* glsl */`
  {
    vec2 wxz = vTerrWorld.xz;
    float camDist = length(vTerrWorld - cameraPosition);
    float n1 = texture2D(uDetailTex, wxz / 6100.0).r;
    float n2 = texture2D(uDetailTex, wxz / 830.0 + 0.37).r;
    float n3 = texture2D(uDetailTex, wxz / 110.0 + 0.71).r;
    float n4 = texture2D(uDetailTex, wxz / 13.0 + 0.19).r;
    float midFade = 1.0 - smoothstep(2500.0, 12000.0, camDist);
    float fineFade = 1.0 - smoothstep(250.0, 1500.0, camDist);

    // Farmland: an irregular patchwork of fields on flat lowland.
    float fieldAmt = vTerrMask.x;
    if (fieldAmt > 0.01) {
      vec2 fp = mat2(0.94, -0.34, 0.34, 0.94) * wxz;
      vec2 cellSize = vec2(460.0, 310.0);
      vec2 g = fp / cellSize;
      // Offset alternate rows so the grid doesn't read as a grid.
      g.x += terrHash12(vec2(floor(g.y), 3.7)) * 0.9;
      vec2 cid = floor(g);
      vec2 fr = fract(g);
      // Split some cells into two strips.
      float split = terrHash12(cid + 5.1);
      if (split > 0.55) { cid.x += step(0.5, fr.x) * 0.5; fr.x = fract(fr.x * 2.0); }
      float h = terrHash12(cid);
      vec3 fc;
      if (h < 0.30) fc = vec3(0.070, 0.120, 0.022);        // green crop
      else if (h < 0.46) fc = vec3(0.230, 0.185, 0.058);    // ripe grain
      else if (h < 0.58) fc = vec3(0.115, 0.078, 0.045);    // ploughed soil
      else if (h < 0.80) fc = vec3(0.085, 0.125, 0.030);    // pasture
      else fc = vec3(0.180, 0.152, 0.070);                  // stubble
      fc *= 0.9 + 0.2 * terrHash12(cid + 9.3);
      // Blend toward the underlying ground so fields don't read as paint.
      fc = mix(fc, diffuseColor.rgb, 0.4);
      // Hedgerows / tracks between fields
      vec2 edgeM = min(fr, 1.0 - fr) * cellSize;
      float edge = min(edgeM.x, edgeM.y);
      float hedgeFade = 1.0 - smoothstep(3000.0, 9000.0, camDist);
      float hedge = (1.0 - smoothstep(2.5, 7.0, edge)) * hedgeFade;
      fc = mix(fc, vec3(0.05, 0.075, 0.03), hedge * 0.8);
      // Not every lowland cell is farmed
      float farmed = smoothstep(0.45, 0.6, terrHash12(cid + 21.7) * 0.6 + fieldAmt * 0.5);
      diffuseColor.rgb = mix(diffuseColor.rgb, fc, fieldAmt * farmed);
    }

    float v = (n1 - 0.5) * 0.32
            + (n2 - 0.5) * 0.26 * midFade
            + (n3 - 0.5) * 0.16 * fineFade
            + (n4 - 0.5) * 0.10 * (1.0 - smoothstep(40.0, 300.0, camDist));
    // Forest canopy reads as clumps of crowns, not flat paint.
    float canopy = texture2D(uDetailTex, wxz / 42.0 + 0.53).r * 0.6 + n3 * 0.4;
    v += (canopy - 0.5) * 0.55 * vTerrMask.y * midFade;
    diffuseColor.rgb *= 1.0 + v;
  }
`
