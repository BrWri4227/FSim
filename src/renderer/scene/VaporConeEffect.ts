import * as THREE from 'three'
import { trailTint, type TrailFields } from './TrailSmoke'

/**
 * Transonic vapour cone (Prandtl–Glauert condensation).
 *
 * Near Mach 1 in humid air, the pressure drop over the airframe condenses a
 * thin shell of fog that ends abruptly at the shock wave. Drawn as a bell-shaped
 * open shell with a shader rather than loose particles, so it keeps the shape
 * that makes it recognisable:
 *  - a soft, faint leading edge that thickens aft,
 *  - a sharp, slightly ragged trailing edge where the shock sits,
 *  - fine streaks flowing aft along the surface,
 *  - more opacity at the silhouette, where the eye looks through more of the
 *    thin shell (limb brightening), so it reads as a shell and not a solid.
 * The shock line creeps aft as the jet accelerates through Mach 1, and a few
 * puffs shed off it so the edge breaks up behind the jet.
 *
 * A second, fainter collar forms around the tail.
 *
 * The cone lives in the scene rather than under the aircraft mesh so it is
 * still visible from the cockpit, where the external mesh is hidden.
 */

// The renderer uses a logarithmic depth buffer; a ShaderMaterial without the
// logdepthbuf chunks writes linear depth and is clipped away entirely.
const VERT = /* glsl */ `
  #include <common>
  #include <logdepthbuf_pars_vertex>
  varying vec2 vUv;
  varying vec3 vViewPos;
  varying vec3 vViewNormal;
  void main() {
    vUv = uv;
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    vViewPos = mv.xyz;
    vViewNormal = normalize(normalMatrix * normal);
    gl_Position = projectionMatrix * mv;
    #include <logdepthbuf_vertex>
  }
`

const FRAG = /* glsl */ `
  #include <logdepthbuf_pars_fragment>
  uniform vec3 uTint;
  uniform float uAmount;
  uniform float uTime;
  uniform float uSeed;
  varying vec2 vUv;
  varying vec3 vViewPos;
  varying vec3 vViewNormal;

  float hash(vec2 p) {
    return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
  }
  // Value noise that wraps every 'period' cells in x, so there is no seam
  // where the shell's angle coordinate wraps from 1 back to 0.
  float noiseP(vec2 p, float period) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    float x0 = mod(i.x, period);
    float x1 = mod(i.x + 1.0, period);
    float a = hash(vec2(x0, i.y));
    float b = hash(vec2(x1, i.y));
    float c = hash(vec2(x0, i.y + 1.0));
    float d = hash(vec2(x1, i.y + 1.0));
    return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
  }

  void main() {
    #include <logdepthbuf_fragment>
    float t = vUv.y;   // 0 at the leading edge, 1 at the shock
    float ang = vUv.x; // 0..1 around the axis

    // Ragged shock line that flickers as the shock dances on the airframe.
    float rag = 0.6 * noiseP(vec2(ang * 22.0, uTime * 7.0 + uSeed), 22.0)
              + 0.4 * noiseP(vec2(ang * 57.0, uTime * 13.0 + uSeed * 3.0), 57.0);
    float cut = 1.0 - 0.08 * rag;
    float trailing = 1.0 - smoothstep(cut - 0.02, cut, t);

    // Fog builds up from nothing at the leading edge.
    float lead = smoothstep(0.0, 0.75, t);

    // Densest band just ahead of the shock.
    float rim = smoothstep(cut - 0.22, cut - 0.015, t);

    // Fine streaks flowing aft over the surface.
    float s = 0.6 * noiseP(vec2(ang * 46.0, t * 3.0 - uTime * 1.8 + uSeed), 46.0)
            + 0.4 * noiseP(vec2(ang * 113.0, t * 6.0 - uTime * 3.1 + uSeed * 2.0), 113.0);
    float streak = mix(0.55, 1.25, s);
    // Larger, slower clumps, so it reads as cloud rather than a smooth sheet.
    float clump = noiseP(vec2(ang * 9.0, t * 1.6 - uTime * 0.9 + uSeed * 5.0), 9.0);
    streak *= mix(0.7, 1.15, clump);

    // Thin shell: looking through it edge-on passes through more fog.
    vec3 V = normalize(-vViewPos);
    float ndv = abs(dot(normalize(vViewNormal), V));
    float limb = mix(1.0, clamp(0.35 / (ndv + 0.2), 0.6, 1.6), 0.7);

    float density = (0.55 * lead + 0.6 * rim) * streak * trailing;
    float alpha = clamp(uAmount * density * limb * 1.15, 0.0, 0.92);
    if (alpha < 0.003) discard;

    // Inner face a touch darker, so the shell has some volume.
    float shade = gl_FrontFacing ? 1.0 : 0.86;
    vec3 col = uTint * shade * (0.93 + 0.1 * rim);
    gl_FragColor = vec4(col, alpha);
  }
`

/**
 * Unit bell along local −X: leading edge at x = 0 (radius `r0`), shock at
 * x = −1 (radius 1). uv.y runs 0 → 1 from the leading edge to the shock.
 */
function makeBellGeometry(r0: number): THREE.BufferGeometry {
  const pts: THREE.Vector2[] = []
  const N = 18
  for (let i = 0; i < N; i++) {
    const t = i / (N - 1)
    // Opens quickly behind the leading edge, then flares gently to the shock.
    const r = r0 + (1 - r0) * Math.pow(t, 0.6)
    pts.push(new THREE.Vector2(r, -t))
  }
  const g = new THREE.LatheGeometry(pts, 48)
  // Lathe axis is +Y; turn it onto +X so −t runs aft along −X.
  g.rotateZ(-Math.PI / 2)
  return g
}

function makeMaterial(seed: number): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    vertexShader: VERT,
    fragmentShader: FRAG,
    uniforms: {
      uTint: { value: new THREE.Color(1, 1, 1) },
      uAmount: { value: 0 },
      uTime: { value: 0 },
      uSeed: { value: seed },
    },
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
  })
}

/** Airframe stations along the body +X axis, metres from the aircraft origin. */
export interface VaporConeFit {
  noseX: number
  tailX: number
  spanM: number
}

/** How strongly the cone shows at a given Mach and altitude, 0..1. */
export function vaporConeStrength(mach: number, altitudeM: number): number {
  const ss = (a: number, b: number, x: number): number => {
    const t = Math.min(1, Math.max(0, (x - a) / (b - a)))
    return t * t * (3 - 2 * t)
  }
  // Forms just below Mach 1, peaks through it, gone shortly after.
  const band = ss(0.93, 0.985, mach) * (1 - ss(1.015, 1.07, mach))
  // Needs the humid low air.
  const humid = 1 - ss(1500, 5000, altitudeM)
  return band * humid
}

/** Shed puffs keep this fraction of the jet's speed, so they stream aft. */
const SHED_VEL = 0.85

const _q = new THREE.Quaternion()
const _p = new THREE.Vector3()
const _radial = new THREE.Vector3()
const _tint = new THREE.Color()

export class VaporConeEffect {
  private readonly main: THREE.Mesh
  private readonly tail: THREE.Mesh
  private readonly mainMat: THREE.ShaderMaterial
  private readonly tailMat: THREE.ShaderMaterial
  private readonly geo: THREE.BufferGeometry
  /** Smoothed strength, so the cone blooms and dies rather than popping. */
  private level = 0
  private time = Math.random() * 100
  private shedDebt = 0

  constructor(private readonly scene: THREE.Scene, private readonly fit: VaporConeFit) {
    this.geo = makeBellGeometry(0.2)
    this.mainMat = makeMaterial(Math.random() * 50)
    this.tailMat = makeMaterial(Math.random() * 50)
    this.main = new THREE.Mesh(this.geo, this.mainMat)
    this.tail = new THREE.Mesh(this.geo, this.tailMat)
    for (const m of [this.main, this.tail]) {
      m.visible = false
      m.renderOrder = 4
      scene.add(m)
    }
  }

  /**
   * @param pos aircraft world position
   * @param bodyQ world orientation of the body frame (+X forward, +Y up)
   * @param fwd,right,up world body axes
   * @param vel world velocity (m/s)
   * @param target strength 0..1 from {@link vaporConeStrength}
   */
  update(
    f: TrailFields,
    pos: THREE.Vector3, bodyQ: THREE.Quaternion,
    fwd: THREE.Vector3, right: THREE.Vector3, up: THREE.Vector3,
    vel: THREE.Vector3, mach: number, target: number, dt: number,
  ): void {
    const rate = target > this.level ? 3 : 5
    this.level += THREE.MathUtils.clamp(target - this.level, -rate * dt, rate * dt)
    const lv = this.level
    if (lv < 0.01) {
      this.main.visible = this.tail.visible = false
      this.shedDebt = 0
      return
    }
    this.time += dt
    const { noseX, tailX, spanM } = this.fit
    const L = Math.max(noseX - tailX, 1)

    // The shock slides aft as the jet accelerates through Mach 1.
    const s = THREE.MathUtils.smoothstep(mach, 0.95, 1.03)
    // The shock dances on the airframe a little.
    const wob = 1 + 0.025 * Math.sin(this.time * 9.3) + 0.015 * Math.sin(this.time * 23.7)

    // Main cone: leading edge around the canopy, shock near the wing trailing edge.
    const lead = noseX - L * 0.17
    const shock = noseX - L * (0.52 + 0.12 * s) * wob
    const mainLen = Math.max(lead - shock, 0.5)
    const mainR = spanM * (0.42 + 0.1 * s) * wob
    _q.copy(bodyQ)
    this.place(this.main, pos, _q, fwd, lead, mainLen, mainR)
    this.mainMat.uniforms.uAmount!.value = lv
    this.mainMat.uniforms.uTime!.value = this.time

    // Tail collar: fainter, and mostly once the jet is right at Mach 1.
    const tailAmt = lv * (0.25 + 0.4 * s)
    const tLead = tailX + L * 0.24
    const tShock = tailX + L * 0.04
    const tailR = spanM * 0.3 * (1 + 0.03 * Math.sin(this.time * 11.1 + 1.3))
    this.place(this.tail, pos, _q, fwd, tLead, Math.max(tLead - tShock, 0.5), tailR)
    this.tailMat.uniforms.uAmount!.value = tailAmt
    this.tailMat.uniforms.uTime!.value = this.time

    _tint.setRGB(...trailTint(this.scene))
    ;(this.mainMat.uniforms.uTint!.value as THREE.Color).copy(_tint)
    ;(this.tailMat.uniforms.uTint!.value as THREE.Color).copy(_tint)

    // Puffs shedding off the shock line, so the edge breaks up behind the jet.
    if (f.frozen) return
    this.shedDebt += 260 * lv * dt
    while (this.shedDebt >= 1) {
      this.shedDebt -= 1
      const ang = Math.random() * Math.PI * 2
      const r = mainR * (0.85 + Math.random() * 0.2)
      _radial.copy(right).multiplyScalar(Math.cos(ang)).addScaledVector(up, Math.sin(ang))
      _p.copy(pos).addScaledVector(fwd, shock - Math.random() * 0.8).addScaledVector(_radial, r)
      // The field steps this puff once more this frame after the jet has
      // already moved, so start it one step back or it jumps ahead of the shock.
      _p.addScaledVector(vel, -SHED_VEL * dt)
      const life = 0.12 + Math.random() * 0.14
      f.smoke.spawn({
        x: _p.x, y: _p.y, z: _p.z,
        // Lags the jet a little, so the puffs stream aft from the shock.
        vx: vel.x * SHED_VEL + _radial.x * 4,
        vy: vel.y * SHED_VEL + _radial.y * 4,
        vz: vel.z * SHED_VEL + _radial.z * 4,
        life,
        fadeIn: life * 0.15,
        size0: 1.2, size1: 3.4,
        r: 0.97, g: 0.98, b: 1.0,
        alpha: 0.28 * lv,
      })
    }
  }

  private place(
    m: THREE.Mesh, pos: THREE.Vector3, q: THREE.Quaternion,
    fwd: THREE.Vector3, leadX: number, len: number, radius: number,
  ): void {
    m.visible = true
    m.position.copy(pos).addScaledVector(fwd, leadX)
    m.quaternion.copy(q)
    m.scale.set(len, radius, radius)
  }

  hide(): void {
    this.level = 0
    this.shedDebt = 0
    this.main.visible = this.tail.visible = false
  }

  dispose(): void {
    this.scene.remove(this.main)
    this.scene.remove(this.tail)
    this.geo.dispose()
    this.mainMat.dispose()
    this.tailMat.dispose()
  }
}
