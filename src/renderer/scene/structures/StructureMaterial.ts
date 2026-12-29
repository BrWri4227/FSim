import * as THREE from 'three'
import { Surface } from './StructureKit'

/**
 * The one material every scenery structure shares. A per-vertex surface id
 * picks a pattern drawn from the local position, so nothing needs UVs or
 * textures. Patterns fade out once they are finer than a pixel.
 */
export class StructureMaterial extends THREE.MeshStandardMaterial {
  private readonly night = { value: 0 }
  /** Light bounced off the ground, which keeps shaded walls from going black. */
  private readonly bounce = { value: 0 }

  constructor() {
    super({ vertexColors: true, roughness: 0.85, metalness: 0.05 })
    this.setNight(0)
  }

  /** 0 = day, 1 = night: lights windows, lamps and interiors. */
  setNight(night: number): void {
    this.night.value = night
    this.bounce.value = 0.19 * (1 - night) + 0.014
  }

  override customProgramCacheKey(): string { return 'structure' }

  override onBeforeCompile(shader: THREE.WebGLProgramParametersWithUniforms): void {
    shader.uniforms.uNight = this.night
    shader.uniforms.uBounce = this.bounce
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', /* glsl */`#include <common>
        attribute float surface;
        varying vec3 vPartPos;
        varying vec3 vPartNormal;
        varying float vSurface;`)
      .replace('#include <begin_vertex>', /* glsl */`#include <begin_vertex>
        vPartPos = position;
        vPartNormal = normal;
        vSurface = surface;`)
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', /* glsl */`#include <common>
        uniform float uNight;
        uniform float uBounce;
        varying vec3 vPartPos;
        varying vec3 vPartNormal;
        varying float vSurface;
        float partHash(vec2 p) {
          vec3 q = fract(vec3(p.xyx) * 0.1031);
          q += dot(q, q.yzx + 33.33);
          return fract((q.x + q.y) * q.z);
        }
        float partNoise(vec2 p) {
          vec2 i = floor(p), f = fract(p);
          f = f * f * (3.0 - 2.0 * f);
          return mix(mix(partHash(i), partHash(i + vec2(1.0, 0.0)), f.x),
                     mix(partHash(i + vec2(0.0, 1.0)), partHash(i + vec2(1.0, 1.0)), f.x), f.y);
        }
        // 1 on a line of the given width every 'period' metres, softened by the pixel size.
        float partLine(float x, float period, float width, float px) {
          float d = abs(fract(x / period + 0.5) - 0.5) * period;
          return (1.0 - smoothstep(width * 0.5, width * 0.5 + px, d)) * (1.0 - smoothstep(0.15, 0.5, px / period));
        }`)
      .replace('#include <color_fragment>', /* glsl */`#include <color_fragment>
        int part = int(vSurface + 0.5);
        vec3 partGlow = vec3(0.0);
        float partRough = 0.85;
        {
          vec3 pn = normalize(vPartNormal);
          bool wall = abs(pn.y) < 0.6;
          vec2 side = normalize(vec2(pn.z, -pn.x) + 1e-5);
          vec2 st = wall ? vec2(dot(vPartPos.xz, side), vPartPos.y) : vPartPos.xz;
          float px = max(length(fwidth(vPartPos)), 1e-4);
          float grain = partNoise(st * 0.09) * 0.6 + partNoise(st * 0.45) * 0.4;
          float shade = 0.9 + 0.2 * grain;
          if (part == ${Surface.CONCRETE}) {
            shade *= 1.0 - 0.26 * max(partLine(st.x, 5.0, 0.07, px), partLine(st.y, 3.0, 0.07, px));
            if (wall) shade *= 1.0 - 0.17 * smoothstep(0.45, 1.0, partNoise(vec2(st.x * 0.4, st.y * 0.05)));
          } else if (part == ${Surface.CLADDING}) {
            float fade = 1.0 - smoothstep(0.1, 0.45, px);
            shade *= 1.0 + 0.13 * sin(st.x * 7.0) * fade;
            shade *= 1.0 - 0.25 * partLine(st.x, 6.0, 0.1, px);
          } else if (part == ${Surface.ROOF}) {
            shade *= 1.0 - 0.3 * partLine(vPartPos.x, 1.5, 0.12, px);
            shade *= 0.88 + 0.24 * partHash(vec2(floor(vPartPos.x / 6.0), 3.0));
          } else if (part == ${Surface.INTERIOR}) {
            // Lit from the ceiling: floor brightest, walls darker by facing, seams between panels.
            float lit = pn.y > 0.6 ? 0.55 : pn.y < -0.3 ? 0.2 : 0.28 + 0.16 * abs(pn.z);
            shade *= 1.0 - 0.3 * partLine(st.x, 5.0, 0.25, px);
            partGlow = diffuseColor.rgb * vec3(1.0, 0.84, 0.58) * uNight * lit * shade;
          } else if (part == ${Surface.WINDOW}) {
            float frame = max(partLine(st.x, 1.5, 0.12, px), partLine(st.y, 3.0, 0.12, px));
            float room = partHash(floor(vec2(st.x / 3.0, st.y / 3.0)) + 7.0);
            partGlow = vec3(1.0, 0.74, 0.4) * uNight * (1.0 - frame) * (room > 0.4 ? 0.35 + 0.75 * room : 0.02);
            shade = 1.0;
            diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.32), frame);
            partRough = 0.15;
          } else if (part == ${Surface.LAMP}) {
            shade = 1.0;
            partGlow = diffuseColor.rgb * (0.12 + 2.4 * uNight);
          } else if (part == ${Surface.ASPHALT}) {
            shade = 0.82 + 0.36 * grain;
            partRough = 0.95;
          } else {
            partRough = 0.65;
          }
          diffuseColor.rgb *= shade;
        }`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = partRough;')
      .replace('#include <emissivemap_fragment>', /* glsl */`#include <emissivemap_fragment>
        totalEmissiveRadiance += diffuseColor.rgb * vec3(1.2, 1.0, 0.76) * uBounce + partGlow;`)
  }
}
