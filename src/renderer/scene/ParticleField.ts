import * as THREE from 'three'

/** One particle to emit, in Three.js world coordinates (metres, m/s). */
export interface ParticleSpawn {
  x: number; y: number; z: number
  vx: number; vy: number; vz: number
  /** Seconds before the particle is removed. */
  life: number
  /** World-space diameter at birth and at death, metres. */
  size0: number
  size1: number
  r: number; g: number; b: number
  /** Peak opacity. */
  alpha: number
  /** Velocity loss per second (v *= 1 - drag·dt). */
  drag?: number
  /** Extra loss that grows with speed, per metre travelled (a = -k·v²). */
  dragPerM?: number
  /** Steady drift the drag slows the particle to, m/s. Defaults to still air. */
  driftX?: number
  driftY?: number
  driftZ?: number
  /** Vertical acceleration, m/s² (positive rises, negative falls). */
  rise?: number
  /** 0 = steady, 1 = full glint (dipoles catching the sun). */
  twinkle?: number
  /**
   * Seconds to fade in from nothing. Defaults to a tenth of `life`, which is
   * right for short puffs but leaves a visible gap behind a fast emitter when
   * the particle lives for many seconds.
   */
  fadeIn?: number
  /**
   * Fraction of `life` (0–1) held at full opacity before the fade-out starts.
   * Defaults to 0: the fade starts at birth, which suits short puffs.
   */
  hold?: number
}

export interface ParticleFieldOptions {
  /** Additive for light (flare glow, sparks, glints), normal for smoke. */
  additive: boolean
  /** Smallest on-screen size in pixels, so distant decoys stay visible. */
  minPixels?: number
  /** Edge falloff: higher gives a tighter, hotter centre. */
  falloff?: number
}

const VERT = /* glsl */ `
  #include <common>
  #include <logdepthbuf_pars_vertex>
  attribute float aSize;
  attribute float aAlpha;
  attribute vec3 aColor;
  attribute float aSeed;
  attribute float aTwinkle;
  uniform float uHalfHeightPx;
  uniform float uMinPx;
  uniform float uTime;
  varying vec3 vColor;
  varying float vAlpha;
  void main() {
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    gl_Position = projectionMatrix * mv;
    float px = aSize * projectionMatrix[1][1] * uHalfHeightPx / max(-mv.z, 0.01);
    // A point smaller than the floor is drawn at the floor with its light
    // spread thinner, so a distant decoy reads as a dim dot instead of vanishing.
    float floorPx = max(px, uMinPx);
    gl_PointSize = floorPx;
    // Fades linearly below the floor but never past 35%: a burning flare is
    // visible from kilometres away even when it is far under a pixel wide.
    float coverage = max(px / floorPx, 0.35);
    float glint = pow(0.5 + 0.5 * sin(uTime * 23.0 + aSeed * 61.0), 8.0);
    vAlpha = aAlpha * mix(1.0, 0.08 + 1.6 * glint, aTwinkle) * mix(coverage, 1.0, step(uMinPx, 0.0));
    vColor = aColor;
    #include <logdepthbuf_vertex>
  }
`

const FRAG = /* glsl */ `
  #include <common>
  #include <logdepthbuf_pars_fragment>
  uniform float uFalloff;
  uniform vec3 uTint;
  varying vec3 vColor;
  varying float vAlpha;
  void main() {
    #include <logdepthbuf_fragment>
    vec2 c = gl_PointCoord - 0.5;
    float d2 = dot(c, c) * 4.0;
    if (d2 > 1.0) discard;
    float a = exp(-d2 * uFalloff) * (1.0 - d2) * vAlpha;
    gl_FragColor = vec4(vColor * uTint, a);
  }
`

/**
 * A pooled, single-draw-call particle system for countermeasure effects.
 *
 * Particles live in typed arrays and are integrated on the CPU (a few thousand
 * at most), then uploaded as one `THREE.Points`. Besides simulated particles,
 * `pushTransient` adds points that exist for the current frame only — used for
 * things that follow a moving object exactly, like a flare's burning core.
 */
export class ParticleField {
  private readonly cap: number
  private count = 0
  private transientCount = 0

  // Simulation state, one entry per live particle.
  private readonly pos: Float32Array
  private readonly vel: Float32Array
  private readonly age: Float32Array
  private readonly life: Float32Array
  private readonly size0: Float32Array
  private readonly size1: Float32Array
  private readonly color: Float32Array
  private readonly alpha: Float32Array
  private readonly drag: Float32Array
  private readonly dragPerM: Float32Array
  private readonly drift: Float32Array
  private readonly rise: Float32Array
  private readonly seed: Float32Array
  private readonly twinkle: Float32Array
  private readonly fadeIn: Float32Array
  private readonly hold: Float32Array

  // GPU buffers: live particles first, then this frame's transients.
  private readonly gPos: Float32Array
  private readonly gSize: Float32Array
  private readonly gAlpha: Float32Array
  private readonly gColor: Float32Array
  private readonly gSeed: Float32Array
  private readonly gTwinkle: Float32Array

  private readonly geom = new THREE.BufferGeometry()
  private readonly mat: THREE.ShaderMaterial
  private readonly points: THREE.Points
  private readonly bufSize = new THREE.Vector2()

  constructor(private readonly scene: THREE.Scene, capacity: number, transientCapacity: number, opts: ParticleFieldOptions) {
    this.cap = capacity
    const total = capacity + transientCapacity
    this.pos = new Float32Array(capacity * 3)
    this.vel = new Float32Array(capacity * 3)
    this.age = new Float32Array(capacity)
    this.life = new Float32Array(capacity)
    this.size0 = new Float32Array(capacity)
    this.size1 = new Float32Array(capacity)
    this.color = new Float32Array(capacity * 3)
    this.alpha = new Float32Array(capacity)
    this.drag = new Float32Array(capacity)
    this.dragPerM = new Float32Array(capacity)
    this.drift = new Float32Array(capacity * 3)
    this.rise = new Float32Array(capacity)
    this.seed = new Float32Array(capacity)
    this.twinkle = new Float32Array(capacity)
    this.fadeIn = new Float32Array(capacity)
    this.hold = new Float32Array(capacity)

    this.gPos = new Float32Array(total * 3)
    this.gSize = new Float32Array(total)
    this.gAlpha = new Float32Array(total)
    this.gColor = new Float32Array(total * 3)
    this.gSeed = new Float32Array(total)
    this.gTwinkle = new Float32Array(total)
    this.transientCap = transientCapacity

    const dyn = (arr: Float32Array, n: number) => {
      const a = new THREE.BufferAttribute(arr, n)
      a.setUsage(THREE.DynamicDrawUsage)
      return a
    }
    this.geom.setAttribute('position', dyn(this.gPos, 3))
    this.geom.setAttribute('aSize', dyn(this.gSize, 1))
    this.geom.setAttribute('aAlpha', dyn(this.gAlpha, 1))
    this.geom.setAttribute('aColor', dyn(this.gColor, 3))
    this.geom.setAttribute('aSeed', dyn(this.gSeed, 1))
    this.geom.setAttribute('aTwinkle', dyn(this.gTwinkle, 1))
    this.geom.setDrawRange(0, 0)

    this.mat = new THREE.ShaderMaterial({
      vertexShader: VERT,
      fragmentShader: FRAG,
      uniforms: {
        uHalfHeightPx: { value: 400 },
        uMinPx: { value: opts.minPixels ?? 0 },
        uTime: { value: 0 },
        uFalloff: { value: opts.falloff ?? 2.0 },
        uTint: { value: new THREE.Color(1, 1, 1) },
      },
      transparent: true,
      depthWrite: false,
      blending: opts.additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    })

    this.points = new THREE.Points(this.geom, this.mat)
    // Particles span kilometres and the bounds change every frame.
    this.points.frustumCulled = false
    // Smoke draws before the additive glow so the glow is never darkened by it.
    this.points.renderOrder = opts.additive ? 11 : 10
    this.points.onBeforeRender = (renderer) => {
      // The scene may be drawn at a lower resolution than the canvas.
      const height = renderer.getRenderTarget()?.height ?? renderer.getDrawingBufferSize(this.bufSize).y
      this.mat.uniforms.uHalfHeightPx!.value = height * 0.5
    }
    scene.add(this.points)
  }

  private readonly transientCap: number

  get liveCount(): number { return this.count }

  /** The drawable, e.g. for shader warm-up with `renderer.compile`. */
  get object(): THREE.Points { return this.points }

  /** Scene-lighting multiplier on every particle's colour (smoke darkens at night). */
  setTint(r: number, g: number, b: number): void {
    ;(this.mat.uniforms.uTint!.value as THREE.Color).setRGB(r, g, b)
  }

  spawn(p: ParticleSpawn): void {
    if (this.count >= this.cap) return
    const i = this.count++
    const i3 = i * 3
    this.pos[i3] = p.x; this.pos[i3 + 1] = p.y; this.pos[i3 + 2] = p.z
    this.vel[i3] = p.vx; this.vel[i3 + 1] = p.vy; this.vel[i3 + 2] = p.vz
    this.age[i] = 0
    this.life[i] = Math.max(0.01, p.life)
    this.size0[i] = p.size0
    this.size1[i] = p.size1
    this.color[i3] = p.r; this.color[i3 + 1] = p.g; this.color[i3 + 2] = p.b
    this.alpha[i] = p.alpha
    this.drag[i] = p.drag ?? 0
    this.dragPerM[i] = p.dragPerM ?? 0
    this.drift[i3] = p.driftX ?? 0; this.drift[i3 + 1] = p.driftY ?? 0; this.drift[i3 + 2] = p.driftZ ?? 0
    this.rise[i] = p.rise ?? 0
    this.seed[i] = Math.random()
    this.twinkle[i] = p.twinkle ?? 0
    this.fadeIn[i] = Math.max(1e-3, p.fadeIn ?? this.life[i]! * 0.1)
    this.hold[i] = Math.min(0.95, Math.max(0, p.hold ?? 0))
  }

  /** A point drawn this frame only, at a fixed size and opacity. */
  pushTransient(x: number, y: number, z: number, size: number, r: number, g: number, b: number, alpha: number): void {
    if (this.transientCount >= this.transientCap) return
    const i = this.cap + this.transientCount++
    const i3 = i * 3
    this.gPos[i3] = x; this.gPos[i3 + 1] = y; this.gPos[i3 + 2] = z
    this.gSize[i] = size
    this.gAlpha[i] = alpha
    this.gColor[i3] = r; this.gColor[i3 + 1] = g; this.gColor[i3 + 2] = b
    this.gSeed[i] = 0
    this.gTwinkle[i] = 0
  }

  /** Integrate live particles by `dt` and upload everything for this frame. */
  update(dt: number, timeSec: number): void {
    // Age and cull (swap-remove keeps the live set packed).
    for (let i = this.count - 1; i >= 0; i--) {
      this.age[i]! += dt
      if (this.age[i]! >= this.life[i]!) this.removeAt(i)
    }

    const n = this.count
    for (let i = 0; i < n; i++) {
      const i3 = i * 3
      const dx = this.drift[i3]!, dy = this.drift[i3 + 1]!, dz = this.drift[i3 + 2]!
      const ux = this.vel[i3]! - dx, uy = this.vel[i3 + 1]! - dy, uz = this.vel[i3 + 2]! - dz
      let k = Math.max(0, 1 - this.drag[i]! * dt)
      const q = this.dragPerM[i]!
      if (q > 0) k /= 1 + q * Math.sqrt(ux * ux + uy * uy + uz * uz) * dt
      this.vel[i3] = ux * k + dx
      this.vel[i3 + 1] = uy * k + dy + this.rise[i]! * dt
      this.vel[i3 + 2] = uz * k + dz
      this.pos[i3]! += this.vel[i3]! * dt
      this.pos[i3 + 1]! += this.vel[i3 + 1]! * dt
      this.pos[i3 + 2]! += this.vel[i3 + 2]! * dt

      const t = this.age[i]! / this.life[i]!
      // Quick fade-in so nothing pops, then a long ease-out.
      const fadeIn = Math.min(1, this.age[i]! / this.fadeIn[i]!)
      const h = this.hold[i]!
      const tf = t <= h ? 0 : (t - h) / (1 - h)
      const fadeOut = (1 - tf) * (1 - tf)
      this.gPos[i3] = this.pos[i3]!
      this.gPos[i3 + 1] = this.pos[i3 + 1]!
      this.gPos[i3 + 2] = this.pos[i3 + 2]!
      // Size grows fast at first and then slows, like smoke spreading out.
      const grow = 1 - (1 - t) * (1 - t)
      this.gSize[i] = this.size0[i]! + (this.size1[i]! - this.size0[i]!) * grow
      this.gAlpha[i] = this.alpha[i]! * fadeIn * fadeOut
      this.gColor[i3] = this.color[i3]!
      this.gColor[i3 + 1] = this.color[i3 + 1]!
      this.gColor[i3 + 2] = this.color[i3 + 2]!
      this.gSeed[i] = this.seed[i]!
      this.gTwinkle[i] = this.twinkle[i]!
    }

    // Move transients down to sit right after the live particles.
    const tn = this.transientCount
    if (tn > 0 && n < this.cap) {
      this.gPos.copyWithin(n * 3, this.cap * 3, (this.cap + tn) * 3)
      this.gSize.copyWithin(n, this.cap, this.cap + tn)
      this.gAlpha.copyWithin(n, this.cap, this.cap + tn)
      this.gColor.copyWithin(n * 3, this.cap * 3, (this.cap + tn) * 3)
      this.gSeed.copyWithin(n, this.cap, this.cap + tn)
      this.gTwinkle.copyWithin(n, this.cap, this.cap + tn)
    }
    const drawn = n + tn
    this.transientCount = 0

    this.mat.uniforms.uTime!.value = timeSec
    this.geom.setDrawRange(0, drawn)
    for (const name of ['position', 'aSize', 'aAlpha', 'aColor', 'aSeed', 'aTwinkle']) {
      const attr = this.geom.getAttribute(name) as THREE.BufferAttribute
      const itemSize = attr.itemSize
      attr.clearUpdateRanges()
      if (drawn > 0) attr.addUpdateRange(0, drawn * itemSize)
      attr.needsUpdate = true
    }
    this.points.visible = drawn > 0
  }

  private removeAt(i: number): void {
    const last = --this.count
    if (i === last) return
    const i3 = i * 3, l3 = last * 3
    for (let k = 0; k < 3; k++) {
      this.pos[i3 + k] = this.pos[l3 + k]!
      this.vel[i3 + k] = this.vel[l3 + k]!
      this.color[i3 + k] = this.color[l3 + k]!
      this.drift[i3 + k] = this.drift[l3 + k]!
    }
    this.age[i] = this.age[last]!
    this.life[i] = this.life[last]!
    this.size0[i] = this.size0[last]!
    this.size1[i] = this.size1[last]!
    this.alpha[i] = this.alpha[last]!
    this.drag[i] = this.drag[last]!
    this.dragPerM[i] = this.dragPerM[last]!
    this.rise[i] = this.rise[last]!
    this.seed[i] = this.seed[last]!
    this.twinkle[i] = this.twinkle[last]!
    this.fadeIn[i] = this.fadeIn[last]!
    this.hold[i] = this.hold[last]!
  }

  dispose(): void {
    this.scene.remove(this.points)
    this.geom.dispose()
    this.mat.dispose()
  }
}
