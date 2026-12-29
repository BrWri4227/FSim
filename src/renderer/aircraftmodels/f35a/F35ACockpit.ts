import { DetailedCockpit } from '../core/DetailedCockpit'

/** F-35A: a single wide touch display, a standby instrument below it, and no head-up display on the glareshield. */
export class F35ACockpit extends DetailedCockpit {
  constructor() {
    super({
      name: 'F-35A Cockpit',
      displays: [], panoramic: [1.1, 0.46],
      screens: [{ kind: 'flight', position: [0, 0.715], size: [0.15, 0.12] }],
      masterArm: [-0.32, 0.72], gear: [-0.5, 0.72],
      paint: 'black', sideStick: true, dualThrottle: false, canopy: 'thinbow', canopyHeight: 0.98, hud: 'none',
    })
  }
}
