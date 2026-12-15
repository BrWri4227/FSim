import * as THREE from 'three'
import { isRaining } from '../physics/WeatherState'

// Body-space glass. The camera can look around inside the shell. No screen
// texture, scene capture, or changes to the common cockpit materials.
const vertexShader = `
  varying vec3 local;
  void main() {
    local = position;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
  }`
const fragmentShader = `
  varying vec3 local;
  uniform vec3 sun;
  uniform float light, rain, travel;
  float hash(vec2 p) {
    vec3 a = fract(p.xyx * vec3(.1031,.1030,.0973));
    a += dot(a, a.yzx + 33.33);
    return fract((a.x + a.y) * a.z);
  }
  void main() {
    vec3 d = normalize(local);
    float edge = smoothstep(-.21, .04, d.y);
    float reflection = smoothstep(.35, .99, abs(d.x)) * (.4 + .6 * cos(13.*d.y + d.z));
    float alignSun = max(0., dot(d, sun));
    float glow = pow(alignSun, 24.) * light;
    vec2 uv = vec2(atan(d.x, -d.z), asin(clamp(d.y,-1.,1.)));
    vec2 line = vec2(uv.x, uv.y + .28*uv.x + .09*uv.x*uv.x) * vec2(8., 180.);
    float scratch = step(.92, hash(floor(line))) * (1.-smoothstep(.01,.11,abs(fract(line.y)-.5)));
    float drops = 0.;
    if (rain > 0.) {
      // Follow the curvature from the windscreen towards the rear.
      vec2 cell = vec2(atan(d.x, d.y), acos(clamp(-d.z,-1.,1.))) * vec2(32., 14.);
      cell.y -= travel * (.7 + hash(vec2(floor(cell.x), 1.)));
      float h = hash(floor(cell));
      vec2 q = fract(cell) - vec2(.25+.5*h,.5);
      float r = length(q * vec2(1.,.62));
      drops = step(.68,h) * (1.-smoothstep(.02,.13,r)) * (.45 + .55*smoothstep(-.06,.06,q.y));
    }
    float alpha = edge * (.04 * max(0.,reflection) + glow * (.105 + .2*scratch) + .38*drops);
    gl_FragColor = vec4(mix(vec3(.72,.88,1.),vec3(1.,.92,.72),glow), alpha);
  }`

export class Canopy {
  private readonly uniforms = {
    sun: { value: new THREE.Vector3() }, light: { value: 0 },
    rain: { value: 0 }, travel: { value: 0 },
  }
  private readonly inverse = new THREE.Quaternion()
  private readonly glass = new THREE.Mesh(new THREE.SphereGeometry(1.25, 40, 24),
    new THREE.ShaderMaterial({ uniforms: this.uniforms, vertexShader, fragmentShader,
      transparent: true, depthWrite: false, side: THREE.BackSide }))
  private readonly shade = new THREE.ShaderMaterial({
    uniforms: this.uniforms, vertexShader, transparent: true, depthWrite: false,
    polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1,
    fragmentShader: `
      varying vec3 local;
      uniform vec3 sun;
      uniform float light;
      void main() {
        vec2 p = local.xz + .45 * sun.xz / max(.18,sun.y);
        float rib = abs(abs(p.x) - .34 + .18*p.y);
        float bow = abs(p.y - .28 + .32*p.x*p.x);
        float shadow = 1.-smoothstep(.014,.045,min(rib,bow));
        gl_FragColor = vec4(.01,.015,.02,shadow*.42*light*smoothstep(.02,.28,sun.y));
      }`,
  })
  private readonly shadow?: THREE.Mesh
  private lastTime = 0

  constructor(private cockpit: THREE.Group) {
    cockpit.add(this.glass)
    const shield = cockpit.getObjectByName('Glareshield')
    if (shield instanceof THREE.Mesh) {
      this.shadow = new THREE.Mesh(shield.geometry, this.shade)
      shield.add(this.shadow)
    }
  }

  update(enabled: boolean, sun: THREE.Vector3, intensity: number, t: number, altitude: number, ias: number): void {
    this.glass.visible = enabled
    if (this.shadow) this.shadow.visible = enabled
    const u = this.uniforms
    u.sun.value.copy(sun).applyQuaternion(this.inverse.copy(this.cockpit.quaternion).invert())
    u.light.value = Math.min(1, intensity / 2)
    u.rain.value = isRaining(altitude) ? 1 : 0
    u.travel.value += Math.max(0, t - this.lastTime) * Math.min(10, ias * 0.025)
    this.lastTime = t
  }

  dispose(): void {
    this.glass.removeFromParent()
    this.shadow?.removeFromParent()
    this.shade.dispose()
    this.glass.geometry.dispose()
    this.glass.material.dispose()
  }
}
