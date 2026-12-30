import * as THREE from 'three'
import type { TimeOfDayPreset } from '../scene/TimeOfDay'

/**
 * Night lighting inside the cockpit: backlit legends and dials, dimmed
 * displays, and the colour of the flood lamps.
 *
 * The backlighting is emissive, not lamps: the painted artwork is its own glow
 * map, so white legends shine, the paint round them barely does, and nothing
 * outside the cockpit is lit. By day nothing here touches a material.
 */

/** How far the cockpit is into its night lighting: 0 = off, 1 = full. */
const LIGHT_LEVEL: Record<TimeOfDayPreset, number> = { DAY: 0, DAWN: 0.45, DUSK: 0.6, NIGHT: 1 }
export function cockpitLightLevel(preset: TimeOfDayPreset): number { return LIGHT_LEVEL[preset] }

export interface CockpitLamps {
  /** Backlighting of legends, dials and needles. */
  legend: number
  /** Flood lamps over the consoles and panel. */
  flood: number
}

/**
 * NVIS Green A (MIL-STD-3009: u' 0.088, v' 0.543), brought just inside what a
 * monitor can show. Goggle-compatible cockpits use it for legends and floods.
 */
const NVIS_GREEN: CockpitLamps = { legend: 0x4dff8f, flood: 0x5cff98 }
/** Dimmed filament lamps. The MiG-29 has a lamp over each dial, light-guide legends and a white flood. */
const WARM_WHITE: CockpitLamps = { legend: 0xffe0b4, flood: 0xffe6c8 }

/** Goggle-compatible green is the default; the older cockpits and the airliner have white lamps. */
const WHITE_LIT = new Set(['mig29', 'su27', 'f15c', 'b738'])
export function lampsFor(aircraftId: string): CockpitLamps {
  return WHITE_LIT.has(aircraftId) ? WARM_WHITE : NVIS_GREEN
}

/** Backlighting strength at 100 %. Even at the setting's 150 % this stays under the bloom threshold (0.88). */
const LEGEND_GLOW = 0.58
/** Display brightness at full night, as a share of day. */
const NIGHT_DISPLAY = 0.8

const isDisplay = (name: string): boolean =>
  name === 'mfd_left' || name === 'mfd_right' || name.startsWith('rwr_') || name.startsWith('Screen_')

function inDial(obj: THREE.Object3D): boolean {
  for (let o: THREE.Object3D | null = obj; o; o = o.parent) if (o.name.startsWith('Dial_')) return true
  return false
}

export class CockpitLighting {
  readonly level: number
  readonly lamps: CockpitLamps
  private readonly lit = new Set<THREE.MeshStandardMaterial>()
  private readonly clones = new Map<THREE.Material, THREE.MeshStandardMaterial>()
  private brightness = -1

  constructor(cockpit: THREE.Object3D, aircraftId: string, timeOfDay: TimeOfDayPreset) {
    this.level = cockpitLightLevel(timeOfDay)
    this.lamps = lampsFor(aircraftId)
    if (this.level === 0) return

    const legend = new THREE.Color(this.lamps.legend)
    const dimmed = new Set<THREE.Material>()
    cockpit.traverse(obj => {
      if (!(obj instanceof THREE.Mesh)) return
      const material = obj.material as THREE.Material | THREE.Material[]
      if (isDisplay(obj.name) && material instanceof THREE.MeshBasicMaterial) {
        if (!dimmed.has(material)) material.color.multiplyScalar(THREE.MathUtils.lerp(1, NIGHT_DISPLAY, this.level))
        dimmed.add(material)
      } else if (inDial(obj)) {
        // Needles and markers share one material between all cockpits, so light a copy.
        if (material instanceof THREE.MeshStandardMaterial && (material.map || material.emissiveIntensity < 1)) {
          obj.material = this.cloneOf(material, legend)
        }
      } else if (!obj.name.endsWith('Wear')) {
        for (const m of Array.isArray(material) ? material : [material]) {
          if (m instanceof THREE.MeshStandardMaterial && m.map) this.light(m, legend)
        }
      }
    })
  }

  private cloneOf(material: THREE.MeshStandardMaterial, legend: THREE.Color): THREE.MeshStandardMaterial {
    let copy = this.clones.get(material)
    if (!copy) {
      copy = material.clone()
      this.clones.set(material, copy)
      this.light(copy, legend)
    }
    return copy
  }

  /** Turn a painted surface into a backlit one, blending from its daytime glow by the light level. */
  private light(m: THREE.MeshStandardMaterial, legend: THREE.Color): void {
    if (this.lit.has(m)) return
    const night = m.color.clone().multiply(legend).multiplyScalar(LEGEND_GLOW)
    m.emissive.multiplyScalar(m.emissiveIntensity).lerp(night, this.level)
    if (m.map) m.emissiveMap = m.map
    this.lit.add(m)
  }

  /** The pilot's instrument lights setting, percent. Cheap to call every frame. */
  setBrightness(percent: number): void {
    if (percent === this.brightness) return
    this.brightness = percent
    for (const m of this.lit) m.emissiveIntensity = percent / 100
  }

  dispose(): void {
    for (const m of this.clones.values()) m.dispose()
  }
}
