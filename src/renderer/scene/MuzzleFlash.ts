import * as THREE from 'three'
import { RIBBON_GLSL } from './RoundRenderer'

/**
 * A gun's muzzle flash: a ragged tongue of flame along the bore and a burst of
 * spikes round the muzzle. Both are redrawn differently for every shot, so a
 * long burst flickers rather than glowing steadily.
 *
 * Local space: the muzzle at the origin, firing along −Z.
 */

// logdepthbuf chunks: see RoundRenderer.
const VERT = /* glsl */ `
  #include <common>
  #include <logdepthbuf_pars_vertex>
  uniform vec2 uSize;
  varying vec2 vP;
  ${RIBBON_GLSL}
  void main() {
    vP = position.xy;
    vec3 base = (modelViewMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
    #ifdef TONGUE
      vec3 tip = (modelViewMatrix * vec4(0.0, 0.0, -uSize.y, 1.0)).xyz;
      vec3 p = ribbon(tip, base, position.x, 0.5 - 0.5 * position.y, 0.0, uSize.x);
    #else
      vec3 p = base + vec3(position.xy * uSize, 0.0);
    #endif
    gl_Position = projectionMatrix * vec4(p, 1.0);
    #include <logdepthbuf_vertex>
  }
`

const FRAG = /* glsl */ `
  #include <common>
  #include <logdepthbuf_pars_fragment>
  uniform float uSeed;
  uniform float uIntensity;
  varying vec2 vP;
  float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float noise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x),
               mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y);
  }
  void main() {
    #include <logdepthbuf_fragment>
    float heat;
    #ifdef TONGUE
      float s = 0.5 + 0.5 * vP.y;
      float wide = smoothstep(0.0, 0.22, s + 0.05) * pow(1.0 - s, 0.8);
      float ragged = noise(vec2(vP.x * 2.5 + uSeed, s * 7.0 - uSeed));
      heat = wide * (0.55 + 0.75 * ragged) - abs(vP.x);
      heat = clamp(heat * 1.8, 0.0, 1.0) * (1.0 - 0.5 * s);
    #else
      float r = length(vP), a = atan(vP.y, vP.x);
      float spikes = pow(noise(vec2(cos(a), sin(a)) * 3.2 + uSeed), 2.0);
      heat = clamp((0.25 + 0.95 * spikes) - r, 0.0, 1.0);
      heat = max(heat, 0.8 * exp(-14.0 * r * r));
    #endif
    vec3 col = mix(vec3(1.0, 0.22, 0.03), vec3(1.0, 0.62, 0.22), smoothstep(0.0, 0.4, heat));
    col = mix(col, vec3(1.0, 0.94, 0.8), smoothstep(0.35, 0.85, heat));
    gl_FragColor = vec4(col * (0.8 + 1.6 * heat), smoothstep(0.0, 0.35, heat) * uIntensity);
  }
`

function part(name: string, tongue: boolean): THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial> {
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({
    vertexShader: VERT,
    fragmentShader: FRAG,
    defines: tongue ? { TONGUE: '' } : {},
    uniforms: { uSize: { value: new THREE.Vector2(1, 1) }, uSeed: { value: 0 }, uIntensity: { value: 0 } },
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  }))
  mesh.name = name
  mesh.frustumCulled = false
  mesh.renderOrder = 6
  return mesh
}

/** Seconds a shot's flash takes to die. */
const FLASH_SEC = 0.04

export class MuzzleFlash {
  readonly group = new THREE.Group()
  private readonly tongue = part('muzzle-tongue', true)
  private readonly burst = part('muzzle-burst', false)
  private leftSec = 0
  /** A round has left since the last frame drawn: draw a new shape. */
  private fresh = false

  /** @param scale 1 for a 20 mm gun */
  constructor(private readonly scale: number) {
    this.group.name = 'muzzle-flash'
    this.group.visible = false
    this.group.add(this.tongue, this.burst)
  }

  get active(): boolean { return this.leftSec > 0 }

  fire(): void {
    this.leftSec = FLASH_SEC
    this.fresh = true
  }

  /** Simulation time passing. */
  update(dt: number): void {
    this.leftSec = Math.max(0, this.leftSec - dt)
  }

  /** Once per frame drawn. */
  draw(): void {
    this.group.visible = this.active
    if (!this.active) return
    const t = this.tongue.material.uniforms, b = this.burst.material.uniforms
    if (this.fresh) {
      this.fresh = false
      const s = this.scale * (0.75 + 0.5 * Math.random())
      t.uSize!.value.set(0.2 * s, 1.5 * s * (0.8 + 0.4 * Math.random()))
      b.uSize!.value.setScalar(0.42 * s)
      t.uSeed!.value = Math.random() * 50
      b.uSeed!.value = Math.random() * 50
    }
    t.uIntensity!.value = b.uIntensity!.value = Math.min(1, 0.35 + this.leftSec / FLASH_SEC)
  }

  dispose(): void {
    this.group.removeFromParent()
    for (const m of [this.tongue, this.burst]) { m.geometry.dispose(); m.material.dispose() }
  }
}
