import { DetailedCockpit } from '../core/DetailedCockpit'

/** F-22A: one large centre display with smaller ones around it, no round dials, nothing in the way of the canopy. */
export class F22ARaptorCockpit extends DetailedCockpit {
  constructor() {
    super({
      name: 'F-22A Raptor Cockpit',
      displays: [
        { name: 'LeftMFD', position: [-0.4, 1.0], size: [0.29, 0.29] },
        { name: 'RightMFD', position: [0.4, 1.0], size: [0.29, 0.29] },
      ],
      keypad: { position: [0, 1.25], size: [0.28, 0.14], keys: true },
      screens: [
        { kind: 'nav', position: [0, 0.985], size: [0.34, 0.34] },
        { kind: 'flight', position: [-0.27, 1.25], size: [0.17, 0.1] },
        { kind: 'engine', position: [0.27, 1.25], size: [0.17, 0.1] },
        { kind: 'engine', position: [0, 0.71], size: [0.28, 0.13] },
      ],
      masterArm: [-0.46, 1.25], gear: [-0.48, 0.73],
      paint: 'black', sideStick: true, dualThrottle: true, canopy: 'onepiece', hud: 'rim',
    })
  }
}
