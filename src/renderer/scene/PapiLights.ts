import * as THREE from 'three'
import { FIELDS, type Field } from './Fields'
import { PAPI_FROM_THRESHOLD_M, PAPI_SETTINGS_DEG, papiWhite, RWY_HALF_W } from './airbase/AirbaseLayout'

const WHITE = new THREE.Color(0xfff2d0)
const RED = new THREE.Color(0xff1808)

/** Lamp height above the field. */
const LAMP_H_M = 0.8
/** Runway edge to the nearest unit, and the real gap between units. */
const EDGE_GAP_M = 15
const UNIT_GAP_M = 9
/**
 * Least angle between lamps as drawn (rad), about 4 px on a 900-line screen.
 * True spacing falls under 2 px by 3 km, where the four lamps blur into one, so
 * far away they are drawn further apart. Colours always use the true position.
 */
const MIN_GAP_RAD = 0.007
/** Lamps are not drawn past this range. */
const VISIBLE_M = 15000

/** Share of the way to the viewer that lamps are drawn at. */
const PULL = 0.25
const drawn = new THREE.Vector3()

export interface PapiUnit {
  field: Field
  runway: '36' | '18'
  /** 0 = nearest the runway. */
  index: number
  /** three.js world position of the box. */
  position: THREE.Vector3
}

/** Every PAPI box: four on the pilot's left at both ends of every field. */
export function papiUnits(): PapiUnit[] {
  return FIELDS.flatMap(field => (['36', '18'] as const).flatMap(runway => {
    const side = approachSide(runway)
    return PAPI_SETTINGS_DEG.map((_, index) => ({
      field, runway, index,
      position: new THREE.Vector3(
        field.east - side * (RWY_HALF_W + EDGE_GAP_M + index * UNIT_GAP_M),
        field.elevation + LAMP_H_M,
        -field.north + side * (field.half - PAPI_FROM_THRESHOLD_M)),
    }))
  }))
}

/** z direction the lamps face: 36 is approached from the south (+z). */
const approachSide = (runway: PapiUnit['runway']) => runway === '36' ? 1 : -1

/**
 * PAPI for all fields: coloured from the viewer's actual glide angle, and shown
 * only to viewers on the approach side. The lamps are solid discs of constant
 * pixel size rather than additive glows, which wash out against sunlit grass.
 */
export class PapiLights {
  readonly group = new THREE.Group()
  readonly points: THREE.Points<THREE.BufferGeometry, THREE.PointsMaterial>
  private readonly units = papiUnits()
  private readonly boxes: THREE.InstancedMesh

  constructor() {
    this.boxes = new THREE.InstancedMesh(new THREE.BoxGeometry(2.5, 1.2, 1.5),
      new THREE.MeshStandardMaterial({ color: 0xd8683a, roughness: 0.8 }), this.units.length)
    const at = new THREE.Matrix4()
    this.units.forEach(({ position: p }, i) => this.boxes.setMatrixAt(i, at.makeTranslation(p.x, p.y, p.z)))
    this.boxes.frustumCulled = false

    const geometry = new THREE.BufferGeometry()
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(this.units.length * 3), 3))
    geometry.setAttribute('color', new THREE.Float32BufferAttribute(new Float32Array(this.units.length * 4), 4))
    this.points = new THREE.Points(geometry, new THREE.PointsMaterial({
      map: makeLampSprite(), sizeAttenuation: false, transparent: true, depthWrite: false,
      vertexColors: true, toneMapped: false,
    }))
    this.points.frustumCulled = false
    this.setNight(0)
    this.group.add(this.boxes, this.points)
  }

  /** 0 = day, 1 = night. */
  setNight(night: number): void {
    this.points.material.size = 3 + 0.5 * night
  }

  update(camera: THREE.Vector3): void {
    const at = this.points.geometry.getAttribute('position') as THREE.BufferAttribute
    const color = this.points.geometry.getAttribute('color') as THREE.BufferAttribute
    this.units.forEach(({ runway, index, position: p }, i) => {
      const side = approachSide(runway)
      const range = Math.hypot(camera.x - p.x, camera.z - p.z)
      const lit = (camera.z - p.z) * side > 0 && range < VISIBLE_M
      const elevDeg = THREE.MathUtils.radToDeg(Math.atan2(camera.y - p.y, range))
      const c = papiWhite(elevDeg)[index] ? WHITE : RED
      color.setXYZW(i, c.r, c.g, c.b, lit ? 1 : 0)
      const spread = (index + 1) * Math.max(0, range * MIN_GAP_RAD - UNIT_GAP_M)
      // Pulled in along the sight line: same place on screen, but in front of the
      // box and of the ground, which would otherwise cut off the lower half.
      drawn.set(p.x - side * spread, p.y, p.z).lerp(camera, PULL)
      at.setXYZ(i, drawn.x, drawn.y, drawn.z)
    })
    at.needsUpdate = color.needsUpdate = true
  }

  dispose(): void {
    this.group.removeFromParent()
    this.boxes.geometry.dispose()
    ;(this.boxes.material as THREE.Material).dispose()
    this.boxes.dispose()
    this.points.geometry.dispose()
    this.points.material.map?.dispose()
    this.points.material.dispose()
  }
}

/** A solid disc with a soft rim. */
function makeLampSprite(): THREE.DataTexture {
  const size = 32
  const data = new Uint8Array(size * size * 4).fill(255)
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const r = Math.hypot((x + 0.5) / size * 2 - 1, (y + 0.5) / size * 2 - 1)
      data[(y * size + x) * 4 + 3] = Math.round(255 * THREE.MathUtils.clamp((1 - r) / 0.3, 0, 1))
    }
  }
  const texture = new THREE.DataTexture(data, size, size, THREE.RGBAFormat)
  texture.magFilter = texture.minFilter = THREE.LinearFilter
  texture.needsUpdate = true
  return texture
}
