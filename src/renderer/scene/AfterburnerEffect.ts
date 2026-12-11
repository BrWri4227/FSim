import * as THREE from 'three'

/**
 * Jet engine exhaust: nozzle glow at dry power, a layered afterburner flame
 * with shock diamonds once the burner lights.
 *
 * The flame is two open cones drawn with a shader rather than flat-coloured
 * meshes: alpha falls off along the plume and toward the silhouette edges,
 * so it reads as a soft flame from any angle instead of a solid cone, and the
 * shock diamonds are bright bands inside the core rather than separate meshes.
 *
 * Geometry runs along local −X from the nozzle point, matching the nozzle
 * objects from `createNozzlePoints`.
 */

const FLAME_VERT = /* glsl */ `
  varying float vAlong;
  varying float vEdge;
  void main() {
    // CylinderGeometry uv.y: 0 at the base (nozzle), 1 at the tip.
    vAlong = uv.y;
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    vec3 n = normalize(normalMatrix * normal);
    vEdge = abs(dot(n, normalize(-mv.xyz)));
    gl_Position = projectionMatrix * mv;
  }
`

const FLAME_FRAG = /* glsl */ `
  uniform vec3 uBase;
  uniform vec3 uTip;
  uniform float uOpacity;
  uniform float uTime;
  uniform float uDiamonds;
  uniform float uDiamondGain;
  varying float vAlong;
  varying float vEdge;
  void main() {
    float fade = pow(1.0 - vAlong, 1.6);
    float edge = pow(vEdge, 1.4);
    float flicker = 0.9 + 0.1 * sin(uTime * 41.0 + vAlong * 17.0);
    vec3 col = mix(uBase, uTip, vAlong);
    // Shock diamonds: periodic bright bands that fade down the plume.
    float band = pow(0.5 + 0.5 * cos(vAlong * uDiamonds * 6.2832 - uTime * 3.0), 10.0);
    float diamonds = band * uDiamondGain * (1.0 - vAlong);
    float a = uOpacity * (fade * edge * flicker + diamonds * edge);
    gl_FragColor = vec4(col * (1.0 + diamonds * 1.5), a);
  }
`

function makeFlameMaterial(base: THREE.Color, tip: THREE.Color, diamonds: number): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    vertexShader: FLAME_VERT,
    fragmentShader: FLAME_FRAG,
    uniforms: {
      uBase: { value: base },
      uTip: { value: tip },
      uOpacity: { value: 0 },
      uTime: { value: 0 },
      uDiamonds: { value: diamonds },
      uDiamondGain: { value: 0 },
    },
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  })
}

/** Unit-length open cone: base radius 1 at x = 0, tip radius `tip` at x = −1. */
function makeFlameGeometry(tipRadius: number): THREE.BufferGeometry {
  const g = new THREE.CylinderGeometry(tipRadius, 1, 1, 24, 12, true)
  g.translate(0, 0.5, 0)
  g.rotateZ(Math.PI / 2)
  return g
}

let glowTex: THREE.Texture | undefined
function nozzleGlowTexture(): THREE.Texture {
  if (glowTex) return glowTex
  const c = document.createElement('canvas')
  c.width = c.height = 64
  const ctx = c.getContext('2d')!
  const g = ctx.createRadialGradient(32, 32, 0, 32, 32, 32)
  g.addColorStop(0, 'rgba(255,255,255,1)')
  g.addColorStop(0.25, 'rgba(255,220,170,0.8)')
  g.addColorStop(0.6, 'rgba(255,120,40,0.25)')
  g.addColorStop(1, 'rgba(0,0,0,0)')
  ctx.fillStyle = g
  ctx.fillRect(0, 0, 64, 64)
  glowTex = new THREE.CanvasTexture(c)
  return glowTex
}

/** Burner light-off and shut-down rates (level per second). */
const AB_LIGHT_RATE = 4
const AB_CUT_RATE = 6

export class AfterburnerEffect {
  private readonly outer: THREE.Mesh
  private readonly core: THREE.Mesh
  private readonly glow: THREE.Sprite
  private readonly outerMat: THREE.ShaderMaterial
  private readonly coreMat: THREE.ShaderMaterial
  private readonly light: THREE.PointLight | null
  /** Smoothed burner level 0..1, so the flame lights and dies rather than popping. */
  private abLevel = 0
  private time: number

  /**
   * @param nozzleRadiusM exit radius of this nozzle
   * @param withLight one light per aircraft is enough; more forces shader recompiles
   */
  constructor(parent: THREE.Object3D, private readonly nozzleRadiusM: number, phase = 0, withLight = false) {
    this.time = phase

    this.outerMat = makeFlameMaterial(new THREE.Color(1.0, 0.62, 0.32), new THREE.Color(0.9, 0.25, 0.35), 0)
    this.outer = new THREE.Mesh(makeFlameGeometry(0.35), this.outerMat)
    this.outer.frustumCulled = false
    this.outer.renderOrder = 5
    parent.add(this.outer)

    this.coreMat = makeFlameMaterial(new THREE.Color(1.0, 0.95, 0.85), new THREE.Color(0.55, 0.7, 1.0), 5)
    this.core = new THREE.Mesh(makeFlameGeometry(0.2), this.coreMat)
    this.core.frustumCulled = false
    this.core.renderOrder = 6
    parent.add(this.core)

    this.glow = new THREE.Sprite(new THREE.SpriteMaterial({
      map: nozzleGlowTexture(),
      color: 0xffa060,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      transparent: true,
    }))
    parent.add(this.glow)

    this.light = withLight ? new THREE.PointLight(0xffa060, 0, 30) : null
    if (this.light) parent.add(this.light)
  }

  /**
   * @param throttle 0..1 engine throttle (0 = engine out)
   * @param abThreshold throttle at which the burner lights
   */
  update(throttle: number, abThreshold: number, dt: number): void {
    this.time += dt
    const thr = THREE.MathUtils.clamp(throttle, 0, 1)
    const abTarget = thr >= abThreshold ? THREE.MathUtils.clamp((thr - abThreshold) / Math.max(1 - abThreshold, 1e-3), 0, 1) * 0.6 + 0.4 : 0
    const rate = abTarget > this.abLevel ? AB_LIGHT_RATE : AB_CUT_RATE
    this.abLevel += THREE.MathUtils.clamp(abTarget - this.abLevel, -rate * dt, rate * dt)
    const ab = this.abLevel
    const r = this.nozzleRadiusM

    // Nozzle glow: a dull red-orange at dry power, white-hot with the burner.
    const dry = thr * (1 - ab)
    const glowMat = this.glow.material as THREE.SpriteMaterial
    glowMat.color.setRGB(1, 0.55 + 0.4 * ab, 0.3 + 0.55 * ab)
    glowMat.opacity = Math.min(1, 0.15 + 0.35 * dry + 0.65 * ab)
    this.glow.scale.setScalar(r * (1.6 + 0.6 * thr + 1.8 * ab))
    this.glow.visible = thr > 0.02
    this.glow.position.x = -r * 0.15

    const flameOn = ab > 0.01
    this.outer.visible = flameOn
    this.core.visible = flameOn
    if (flameOn) {
      const pulse = 1 + 0.04 * Math.sin(this.time * 23) + 0.03 * Math.sin(this.time * 57)
      const len = r * (7 + 9 * ab) * pulse
      this.outer.scale.set(len, r * 0.95, r * 0.95)
      this.core.scale.set(len * 0.72, r * 0.62, r * 0.62)
      this.outerMat.uniforms.uOpacity!.value = 0.55 * ab
      this.coreMat.uniforms.uOpacity!.value = 0.9 * ab
      this.coreMat.uniforms.uDiamondGain!.value = 0.9 * ab
    }
    this.outerMat.uniforms.uTime!.value = this.time
    this.coreMat.uniforms.uTime!.value = this.time

    if (this.light) {
      this.light.color.setRGB(1, 0.6 + 0.3 * ab, 0.35 + 0.5 * ab)
      this.light.intensity = 1.5 * thr + 10 * ab
      this.light.distance = 20 + 30 * ab
    }
  }

  dispose(): void {
    this.outer.geometry.dispose()
    this.core.geometry.dispose()
    this.outerMat.dispose()
    this.coreMat.dispose()
    ;(this.glow.material as THREE.SpriteMaterial).dispose()
  }
}
