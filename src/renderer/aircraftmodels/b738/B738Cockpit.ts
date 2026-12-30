import * as THREE from 'three'
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js'
import { DetailedCockpit } from '../core/DetailedCockpit'

/**
 * 737-800 flight deck, flown from the middle by one very busy pilot: the wide
 * glass panel, framed windscreen, twin thrust levers on a centre pedestal and
 * the overhead panel. The stick is the game's, not the real yoke.
 */
export class B738Cockpit extends DetailedCockpit {
  constructor() {
    super({
      name: 'Boeing 737-800 Cockpit',
      displays: [
        { name: 'LeftMFD', position: [-0.36, 1.1], size: [0.31, 0.31] },
        { name: 'RightMFD', position: [0.36, 1.1], size: [0.31, 0.31] },
      ],
      screens: [
        { kind: 'engine', position: [0, 1.12], size: [0.27, 0.26] },
        { kind: 'nav', position: [0, 0.82], size: [0.3, 0.27] },
        { kind: 'flight', position: [0.36, 0.8], size: [0.2, 0.17] },
      ],
      masterArm: [-0.44, 0.83], gear: [-0.3, 0.76],
      paint: 'grey', dualThrottle: true, pedestal: true, hud: 'rim',
      canopy: 'framed', canopyHeight: 0.96,
    })
    this.createOverhead()
  }

  /** Overhead panel: rows of switches in the roof, above the forward view. */
  private createOverhead(): void {
    const roof = new THREE.Group()
    roof.name = 'OverheadPanel'
    roof.position.set(0, 2.16, -0.12)
    roof.rotation.x = 0.3
    const plate = new THREE.Mesh(new RoundedBoxGeometry(0.74, 0.05, 0.62, 2, 0.015), this.materials.panel)
    roof.add(plate)
    const COLS = 9, ROWS = 6
    const switches = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.008, 0.012, 0.035, 8), this.materials.pointer, COLS * ROWS)
    const at = new THREE.Matrix4()
    for (let i = 0; i < COLS * ROWS; i++) {
      at.makeTranslation(((i % COLS) / (COLS - 1) - 0.5) * 0.62, -0.04, (Math.floor(i / COLS) / (ROWS - 1) - 0.5) * 0.5)
      switches.setMatrixAt(i, at)
    }
    roof.add(switches)
    this.add(roof)
  }
}
