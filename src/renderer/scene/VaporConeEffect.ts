import * as THREE from 'three'
import type { CloudCover } from '../physics/WeatherState'
import { trailSunDir, trailTint, type TrailFields } from './TrailSmoke'

/**
 * Transonic vapour (Prandtl–Glauert condensation).
 *
 * Near Mach 1 in humid air, the pressure drop over the airframe condenses fog
 * that ends abruptly at the shock wave. It starts as wisps over the canopy and
 * wings, snaps into a full cone at Mach 1, and tears away soon after.
 *
 * Each cloud is a small volume of fog, drawn as a stack of slices that always
 * face the camera. Slices are depth-tested like anything else, so the airframe
 * sits properly inside the fog, and there is no wrong side to look from:
 *  - see-through at the front, thickening aft and towards the outside,
 *  - a sharp, ragged trailing edge where the shock sits,
 *  - billows sliding aft,
 *  - patches that open and close, so a weak cloud is broken rather than faint.
 * They are wider across the wings than tall, as the lift that makes them is.
 *
 * The clouds live in the scene rather than under the aircraft mesh so they are
 * still visible from the cockpit, where the external mesh is hidden.
 */

const SLICES = 28

/**
 * The cloud's own space has the leading edge at x = 0, the shock at x = −1 and
 * an outer radius of 1. The slices are built in view space around that box.
 */
const VERT = /* glsl */ `
  #include <common>
  #include <logdepthbuf_pars_vertex>
  uniform vec3 uSun;
  varying vec3 vLocal;
  varying vec3 vRay;
  varying vec3 vEye;
  varying vec3 vSunLocal;
  varying float vSpacing;
  varying float vDepth;
  void main() {
    // How far the cloud's box reaches along each view axis.
    vec3 centre = (modelViewMatrix * vec4(-0.5, 0.0, 0.0, 1.0)).xyz;
    mat3 axes = mat3(modelViewMatrix);
    vec3 reach = abs(axes[0]) * 0.5 + abs(axes[1]) + abs(axes[2]);
    // Only the part in front of the camera, which may be inside the cloud.
    float far = centre.z - reach.z;
    float near = min(centre.z + reach.z, -0.6);
    vSpacing = max(near - far, 0.0) / ${SLICES.toFixed(1)};
    // position.z counts slices, farthest first, so they blend back to front.
    vec3 view = vec3(centre.xy + position.xy * reach.xy, min(far + (position.z + 0.5) * vSpacing, -0.6));
    mat4 toLocal = inverse(modelViewMatrix);
    vEye = toLocal[3].xyz;
    vRay = mat3(toLocal) * view;
    vLocal = vEye + vRay;
    vDepth = -view.z;
    vSunLocal = vec3(dot(normalize(modelMatrix[0].xyz), uSun),
                     dot(normalize(modelMatrix[1].xyz), uSun),
                     dot(normalize(modelMatrix[2].xyz), uSun));
    gl_Position = near <= far ? vec4(2.0, 2.0, 2.0, 1.0) : projectionMatrix * vec4(view, 1.0);
    #include <logdepthbuf_vertex>
  }
`

const FRAG = /* glsl */ `
  precision highp sampler3D;
  #include <common>
  #include <logdepthbuf_pars_fragment>
  uniform sampler3D uNoise;
  uniform vec3 uTint;
  uniform float uAmount;
  uniform float uDensity;
  uniform float uSize;
  uniform float uTime;
  uniform float uSeed;
  varying vec3 vLocal;
  varying vec3 vRay;
  varying vec3 vEye;
  varying vec3 vSunLocal;
  varying float vSpacing;
  varying float vDepth;

  void main() {
    // Each pixel samples at its own depth within the slice, which hides the slices.
    float dither = fract(52.9829189 * fract(dot(gl_FragCoord.xy + 5.588238 * floor(fract(uTime) * 60.0), vec2(0.06711056, 0.00583715)))) - 0.5;
    float stretch = 1.0 + dither * vSpacing / vDepth;
    // The renderer uses a logarithmic depth buffer; a ShaderMaterial that does
    // not write it is clipped away entirely.
    #if defined( USE_LOGDEPTHBUF )
      gl_FragDepth = vIsPerspective == 0.0 ? gl_FragCoord.z : log2(1.0 + vDepth * stretch) * logDepthBufFC * 0.5;
    #endif

    vec3 p = vEye + vRay * stretch;
    float t = -p.x;              // 0 at the leading edge, 1 at the shock
    float rho = length(p.yz);
    if (t <= 0.0 || t >= 1.0 || rho >= 1.0) discard;

    // Billows, stretched along the flow and sliding aft.
    vec3 np = vec3(p.x * 0.09 + uTime * 0.16 + uSeed, p.y * 0.17, p.z * 0.17);
    float n1 = texture(uNoise, np).r;
    float n2 = texture(uNoise, np * vec3(2.3, 2.7, 2.7) + vec3(uTime * 0.2, 0.31, 0.77)).r;
    float n3 = texture(uNoise, np * vec3(5.1, 6.9, 6.9) + vec3(uTime * 0.5, 0.63, 0.19)).r;
    float cloud = clamp((0.5 * n1 + 0.31 * n2 + 0.19 * n3 - 0.5) * 1.7 + 0.5, 0.0, 1.0);

    // The bell opens quickly, then flares gently to the shock. Its skin is lumpy.
    float bell = (0.2 + 0.8 * pow(t, 0.65)) * (0.84 + 0.16 * cloud);
    float q = rho / bell;
    if (q >= 1.0) discard;
    float radial = (1.0 - smoothstep(0.8, 1.0, q)) * mix(0.3, 1.0, smoothstep(0.15, 0.8, q));

    // Ragged shock line that flickers as the shock dances on the airframe.
    float cut = 0.99 - 0.13 * (0.6 * n2 + 0.4 * n3) - 0.05 * (1.0 - q);
    float trailing = 1.0 - smoothstep(cut - 0.03, cut, t);
    // Builds from nothing at the leading edge to its densest at the shock.
    float body = 0.2 * smoothstep(0.0, 0.25, t) + 0.35 * smoothstep(0.15, 0.85, t)
               + 0.5 * smoothstep(cut - 0.32, cut - 0.04, t);

    // A weak cloud is patchy, not evenly thin.
    float open = 1.0 - uAmount;
    float cover = smoothstep(open - 0.3, open + 0.25, cloud);

    float tau = uDensity / uSize * vSpacing * body * radial * cover * (0.3 + 1.4 * cloud) * trailing;
    float alpha = 1.0 - exp(-tau);
    if (alpha < 0.002) discard;

    // Soft light from the sunward side; hollows between billows are darker.
    vec3 n = normalize(vec3(0.35, p.yz / max(rho, 0.05)));
    float lit = 0.5 + 0.5 * dot(n, vSunLocal) * smoothstep(0.0, 0.5, q);
    gl_FragColor = vec4(uTint * mix(0.66, 1.08, lit) * mix(0.84, 1.06, cloud), alpha);
  }
`

/** A stack of unit quads; z is the slice number. */
function makeSliceGeometry(): THREE.BufferGeometry {
  const pos: number[] = [], index: number[] = []
  for (let i = 0; i < SLICES; i++) {
    pos.push(-1, -1, i, 1, -1, i, 1, 1, i, -1, 1, i)
    const b = i * 4
    index.push(b, b + 1, b + 2, b, b + 2, b + 3)
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  g.setIndex(index)
  return g
}

let noiseTexture: THREE.Data3DTexture | null = null
/** Tiling 3-D noise shared by every cloud for the life of the app. */
function getNoise(): THREE.Data3DTexture {
  if (noiseTexture) return noiseTexture
  const N = 32
  const data = new Uint8Array(N * N * N)
  for (let i = 0; i < data.length; i++) data[i] = Math.random() * 256
  const t = new THREE.Data3DTexture(data, N, N, N)
  t.format = THREE.RedFormat
  t.wrapS = t.wrapT = t.wrapR = THREE.RepeatWrapping
  t.minFilter = t.magFilter = THREE.LinearFilter
  t.needsUpdate = true
  return noiseTexture = t
}

/** Airframe stations along the body +X axis, metres from the aircraft origin. */
export interface VaporConeFit {
  noseX: number
  tailX: number
  spanM: number
}

const ss = (a: number, b: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)))
  return t * t * (3 - 2 * t)
}

const COVER_HUMIDITY: Record<CloudCover, number> = { CLEAR: 0.42, SCATTERED: 0.65, BROKEN: 0.85, OVERCAST: 1 }

/** How readily the air condenses, 0..1: cloudy skies, and the damp air near the surface. */
export function airHumidity(cover: CloudCover, altitudeM: number): number {
  const damp = 0.2 * (1 - ss(150, 900, altitudeM))
  return Math.min(1, COVER_HUMIDITY[cover] + damp) * (1 - ss(2000, 5500, altitudeM))
}

export interface VaporStages {
  /** Wisps over the canopy and wings. */
  wisps: number
  /** The full cone. */
  cone: number
  /** The collar around the tail. */
  tail: number
}

/** How far each cloud has formed at a given Mach, 0..1, in air that can feed it. */
export function vaporStages(mach: number): VaporStages {
  return {
    wisps: ss(0.91, 0.955, mach) * (1 - ss(1.02, 1.05, mach)),
    cone: ss(0.968, 0.995, mach) * (1 - ss(1.03, 1.075, mach)),
    tail: ss(0.985, 1.01, mach) * (1 - ss(1.04, 1.085, mach)),
  }
}

/** One cloud: its mesh, and its strength smoothed so it blooms and tears rather than popping. */
class Cloud {
  readonly mesh: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>
  level = 0
  private readonly phase = Math.random() * 50

  constructor(scene: THREE.Scene, geo: THREE.BufferGeometry, private readonly density: number) {
    this.mesh = new THREE.Mesh(geo, new THREE.ShaderMaterial({
      vertexShader: VERT,
      fragmentShader: FRAG,
      uniforms: {
        uTint: { value: new THREE.Color(1, 1, 1) },
        uSun: { value: new THREE.Vector3(0, 1, 0) },
        uNoise: { value: getNoise() },
        uAmount: { value: 0 },
        uSize: { value: 1 },
        uDensity: { value: density },
        uTime: { value: 0 },
        uSeed: { value: this.phase },
      },
      transparent: true,
      depthWrite: false,
    }))
    this.mesh.visible = false
    // The slices are placed by the shader, so its bounds mean nothing.
    this.mesh.frustumCulled = false
    this.mesh.renderOrder = 4
    scene.add(this.mesh)
  }

  /** Move towards `target` and return whether there is anything to draw. */
  step(target: number, time: number, dt: number, tint: THREE.Color, sun: THREE.Vector3): boolean {
    // The shock is unsteady: the cloud keeps thinning and refilling.
    const t = time + this.phase
    const flutter = 0.86 + 0.09 * Math.sin(t * 13.1) + 0.05 * Math.sin(t * 31.7 + 1.1)
    const want = target * flutter
    this.level += THREE.MathUtils.clamp(want - this.level, -7 * dt, 6 * dt)
    this.mesh.visible = this.level > 0.02
    const u = this.mesh.material.uniforms
    u.uAmount!.value = this.level
    u.uDensity!.value = this.density * (0.35 + 0.65 * this.level)
    u.uTime!.value = time
    ;(u.uTint!.value as THREE.Color).copy(tint)
    ;(u.uSun!.value as THREE.Vector3).copy(sun)
    return this.mesh.visible
  }

  hide(): void {
    this.level = 0
    this.mesh.visible = false
  }
}

/** Shed wisps keep this fraction of the jet's speed, so they stream aft. */
const SHED_VEL = 0.85
/** Places around the shock line where wisps tear off, drifting slowly round it. */
const SHED_SPOTS = 6

const _p = new THREE.Vector3()
const _radial = new THREE.Vector3()
const _tint = new THREE.Color()

export class VaporConeEffect {
  private readonly geo = makeSliceGeometry()
  private readonly cone: Cloud
  private readonly tail: Cloud
  private readonly canopy: Cloud
  private readonly wings: Cloud
  private readonly clouds: Cloud[]
  private time = Math.random() * 100
  private shedDebt = 0

  constructor(private readonly scene: THREE.Scene, private readonly fit: VaporConeFit) {
    this.cone = new Cloud(scene, this.geo, 7)
    this.tail = new Cloud(scene, this.geo, 2)
    this.canopy = new Cloud(scene, this.geo, 3)
    this.wings = new Cloud(scene, this.geo, 10)
    this.clouds = [this.cone, this.tail, this.canopy, this.wings]
  }

  /**
   * @param pos aircraft world position
   * @param bodyQ world orientation of the body frame (+X forward, +Y up)
   * @param fwd,right,up world body axes
   * @param vel world velocity (m/s)
   * @param humidity 0..1 from {@link airHumidity}
   * @param load 0..1, how hard the wing is working
   */
  update(
    f: TrailFields,
    pos: THREE.Vector3, bodyQ: THREE.Quaternion,
    fwd: THREE.Vector3, right: THREE.Vector3, up: THREE.Vector3,
    vel: THREE.Vector3, mach: number, humidity: number, load: number, dt: number,
  ): void {
    const stages = vaporStages(mach)
    const feed = humidity <= 0 ? 0 : Math.min(1, humidity * (1 + 0.4 * load))
    if (feed * Math.max(stages.wisps, stages.cone, stages.tail) <= 0 && this.clouds.every(c => c.level <= 0.02)) {
      this.hide()
      return
    }
    this.time += dt
    _tint.setRGB(...trailTint(this.scene))
    const sun = trailSunDir(this.scene)
    const step = (c: Cloud, target: number): boolean => c.step(target * feed, this.time, dt, _tint, sun)

    const { noseX, tailX, spanM } = this.fit
    const L = Math.max(noseX - tailX, 1)
    const at = (frac: number): number => noseX - L * frac

    // The shock slides aft as the jet accelerates through Mach 1, dancing a little.
    const s = ss(0.97, 1.05, mach)
    const wob = 1 + 0.02 * Math.sin(this.time * 9.3) + 0.012 * Math.sin(this.time * 23.7)

    const shock = at((0.56 + 0.16 * s) * wob)
    const coneR = spanM * (0.55 + 0.1 * s) * wob
    const coneRV = coneR * 0.76
    if (step(this.cone, stages.cone)) {
      this.place(this.cone, pos, bodyQ, fwd, up, at(0.16 + 0.06 * s), shock, coneR, coneRV, 0)
    }
    if (step(this.tail, stages.tail * 0.75)) {
      this.place(this.tail, pos, bodyQ, fwd, up, at(0.78), at(0.97), spanM * 0.27, spanM * 0.22, 0)
    }
    if (step(this.canopy, stages.wisps * 0.9)) {
      this.place(this.canopy, pos, bodyQ, fwd, up, at(0.2), at(0.34 + 0.03 * s), L * 0.075, L * 0.06, L * 0.045)
    }
    if (step(this.wings, Math.min(1, stages.wisps * (0.8 + 0.4 * load)))) {
      this.place(this.wings, pos, bodyQ, fwd, up, at(0.4), at(0.66 + 0.06 * s), spanM * 0.44, spanM * 0.07, spanM * 0.03)
    }

    // Wisps tearing off the shock line in clumps, so the edge breaks up behind the jet.
    if (f.frozen || !this.cone.mesh.visible) return
    const lv = this.cone.level
    this.shedDebt += 220 * lv * dt
    while (this.shedDebt >= 1) {
      this.shedDebt -= 1
      const spot = Math.floor(Math.random() * SHED_SPOTS)
      const drift = Math.sin(this.time * (0.7 + spot * 0.23) + spot * 2.1)
      const ang = (spot + 0.6 * drift) / SHED_SPOTS * Math.PI * 2 + (Math.random() - 0.5) * 0.35
      const r = 0.7 + Math.random() * 0.3
      _radial.copy(right).multiplyScalar(Math.cos(ang) * coneR).addScaledVector(up, Math.sin(ang) * coneRV)
      _p.copy(pos).addScaledVector(fwd, shock + 0.3 - Math.random() * 0.8).addScaledVector(_radial, r)
      _radial.normalize()
      // The field steps this puff once more this frame after the jet has
      // already moved, so start it one step back or it jumps ahead of the shock.
      _p.addScaledVector(vel, -SHED_VEL * dt)
      const life = 0.05 + Math.random() * Math.random() * 0.16
      f.smoke.spawn({
        x: _p.x, y: _p.y, z: _p.z,
        // Lags the jet a little, so the wisps stream aft from the shock.
        vx: vel.x * SHED_VEL + _radial.x * 3,
        vy: vel.y * SHED_VEL + _radial.y * 3,
        vz: vel.z * SHED_VEL + _radial.z * 3,
        life,
        fadeIn: life * 0.15,
        size0: 0.7 + Math.random() * 0.6, size1: 2.2,
        r: 0.97, g: 0.98, b: 1.0,
        alpha: 0.2 * lv,
      })
    }
  }

  /** Fit a cloud between two body stations, `rise` metres above the centreline. */
  private place(
    c: Cloud, pos: THREE.Vector3, q: THREE.Quaternion, fwd: THREE.Vector3, up: THREE.Vector3,
    leadX: number, shockX: number, radiusH: number, radiusV: number, rise: number,
  ): void {
    c.mesh.position.copy(pos).addScaledVector(fwd, leadX).addScaledVector(up, rise)
    c.mesh.quaternion.copy(q)
    c.mesh.scale.set(Math.max(leadX - shockX, 0.5), radiusV, radiusH)
    c.mesh.material.uniforms.uSize!.value = radiusH
  }

  hide(): void {
    this.shedDebt = 0
    for (const c of this.clouds) c.hide()
  }

  dispose(): void {
    for (const c of this.clouds) {
      this.scene.remove(c.mesh)
      c.mesh.material.dispose()
    }
    this.geo.dispose()
  }
}
