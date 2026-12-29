import * as THREE from 'three'
import type { Vec3 } from '../types/common'

/**
 * Pooled renderer for gun rounds and tracers (HIT-08).
 *
 * One InstancedMesh per renderer: a unit streak, stretched along each round's
 * velocity and drawn additively. Rounds are pushed fresh every frame between
 * begin() and end(); nothing is added to or removed from the scene per round,
 * so a 65 rounds-per-second gun or a battery of AAA costs one draw call.
 *
 * Each streak is a flat ribbon that turns to face the camera, with a white-hot
 * core, a soft coloured edge and a tail that fades out. Seen end on, as from the
 * cockpit that fired it, it is a round glowing dot.
 *
 * Positions come in as NED and are converted inline (x = east, y = up,
 * z = south), without allocating.
 */
export interface RoundRendererOptions {
  /** Most streaks drawn at once; extra pushes in a frame are dropped. */
  capacity?: number
  /** Streak colour. */
  color?: number
  /** Streak radius (m), out to the edge of its glow. */
  radiusM?: number
}

/**
 * GLSL: a corner of a ribbon from `tail` to `head` (view space) facing the
 * camera. `x` is -1..1 across it and `cap` -1..1 past its ends, for round tips.
 */
export const RIBBON_GLSL = /* glsl */ `
  vec3 ribbon(vec3 head, vec3 tail, float x, float end, float cap, float w) {
    vec3 p = mix(head, tail, end);
    vec3 n = cross(head - tail, p);
    float l = length(n);
    // End on there is no "across": any will do, and the caps make it a dot.
    vec3 side = l > 1e-5 ? n / l : vec3(1.0, 0.0, 0.0);
    vec3 along = normalize(cross(side, p));
    return p + side * x * w + along * cap * w;
  }
`

// The renderer uses a logarithmic depth buffer; a ShaderMaterial without the
// logdepthbuf chunks writes linear depth and is clipped away entirely.
const STREAK_VERT = /* glsl */ `
  #include <common>
  #include <logdepthbuf_pars_vertex>
  uniform float uRadius;
  varying vec2 vAcross;
  varying float vEnd;
  varying float vGain;
  ${RIBBON_GLSL}
  void main() {
    mat4 m = modelViewMatrix * instanceMatrix;
    vec3 head = (m * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
    vec3 tail = (m * vec4(0.0, -1.0, 0.0, 1.0)).xyz;
    float gain = length(instanceMatrix[0].xyz);
    // Far away a streak stays about two pixels wide and dims instead of breaking up.
    float r = uRadius * gain;
    float w = max(r, 0.0009 * length(mix(head, tail, uv.y)));
    vGain = gain * max(0.3, sqrt(r / w));
    vAcross = vec2(position.x, position.z);
    vEnd = uv.y;
    gl_Position = projectionMatrix * vec4(ribbon(head, tail, position.x, uv.y, position.z, w), 1.0);
    #include <logdepthbuf_vertex>
  }
`

const STREAK_FRAG = /* glsl */ `
  #include <logdepthbuf_pars_fragment>
  uniform vec3 uColor;
  varying vec2 vAcross;
  varying float vEnd;
  varying float vGain;
  void main() {
    #include <logdepthbuf_fragment>
    float d = length(vAcross);
    float glow = pow(max(0.0, 1.0 - d), 1.5);
    float core = smoothstep(0.45, 0.1, d);
    float fade = pow(1.0 - vEnd, 1.3);
    vec3 col = uColor * glow * 1.4 + mix(uColor, vec3(1.0, 0.95, 0.85), 0.75) * core * 2.0 * fade;
    gl_FragColor = vec4(col, fade * vGain);
  }
`

/** Four rows of two corners: head cap, head, tail, tail cap. uv.y is 0 at the head, 1 at the tail. */
function streakGeometry(): THREE.BufferGeometry {
  const pos: number[] = [], uv: number[] = [], index: number[] = []
  for (const [end, cap] of [[0, 1], [0, 0], [1, 0], [1, -1]] as const) {
    for (const x of [-1, 1]) {
      pos.push(x, 0, cap)
      uv.push((x + 1) / 2, end)
    }
  }
  for (let r = 0; r < 6; r += 2) index.push(r, r + 1, r + 2, r + 1, r + 3, r + 2)
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2))
  g.setIndex(index)
  return g
}

const _m = new THREE.Matrix4()
const _pos = new THREE.Vector3()
const _dir = new THREE.Vector3()
const _q = new THREE.Quaternion()
const _scale = new THREE.Vector3()
const UP = new THREE.Vector3(0, 1, 0)

export class RoundRenderer {
  readonly mesh: THREE.InstancedMesh
  private readonly capacity: number
  private count = 0

  constructor(private readonly scene: THREE.Scene, opts: RoundRendererOptions = {}) {
    this.capacity = opts.capacity ?? 512
    const mat = new THREE.ShaderMaterial({
      vertexShader: STREAK_VERT,
      fragmentShader: STREAK_FRAG,
      uniforms: {
        uColor: { value: new THREE.Color(opts.color ?? 0xffb347) },
        uRadius: { value: opts.radiusM ?? 0.12 },
      },
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    })
    this.mesh = new THREE.InstancedMesh(streakGeometry(), mat, this.capacity)
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage)
    this.mesh.frustumCulled = false
    this.mesh.count = 0
    this.mesh.name = 'round-renderer'
    scene.add(this.mesh)
  }

  begin(): void {
    this.count = 0
  }

  /**
   * Draw one streak ending at `positionNED`, trailing back along
   * `velocityNED` for `lengthM` metres. `gain` scales its width and brightness.
   * Returns false once the pool is full.
   */
  push(positionNED: Vec3, velocityNED: Vec3, lengthM: number, gain = 1): boolean {
    if (this.count >= this.capacity) return false
    const speed = Math.hypot(velocityNED[0], velocityNED[1], velocityNED[2])
    if (speed < 1e-3) return true
    _pos.set(positionNED[1], -positionNED[2], -positionNED[0])
    _dir.set(velocityNED[1] / speed, -velocityNED[2] / speed, -velocityNED[0] / speed)
    _q.setFromUnitVectors(UP, _dir)
    _scale.set(gain, Math.max(0.01, lengthM), gain)
    _m.compose(_pos, _q, _scale)
    this.mesh.setMatrixAt(this.count++, _m)
    return true
  }

  end(): void {
    this.mesh.count = this.count
    this.mesh.instanceMatrix.needsUpdate = true
  }

  get drawnCount(): number {
    return this.count
  }

  dispose(): void {
    this.scene.remove(this.mesh)
    this.mesh.geometry.dispose()
    ;(this.mesh.material as THREE.Material).dispose()
    this.mesh.dispose()
  }
}
