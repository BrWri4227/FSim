import { DetailedCockpit } from '../core/DetailedCockpit'

/** Su-35S: dark panel with two very large displays side by side and a standby display between the knees. */
export class Su35SCockpit extends DetailedCockpit {
  constructor() {
    super({
      name: 'Su-35S Cockpit',
      displays: [
        { name: 'LeftMFD', position: [-0.275, 1.0], size: [0.44, 0.38] },
        { name: 'RightMFD', position: [0.275, 1.0], size: [0.44, 0.38] },
      ],
      keypad: { position: [0, 1.275], size: [0.42, 0.065], keys: false },
      screens: [
        { kind: 'flight', position: [0, 0.71], size: [0.15, 0.12] },
        { kind: 'engine', position: [0.3, 0.71], size: [0.22, 0.12] },
      ],
      masterArm: [-0.3, 0.72], gear: [-0.5, 0.715],
      russianStyle: true, paint: 'black', dualThrottle: true,
      canopy: 'bow', canopyHeight: 1.0, mirrors: true, hud: 'rim',
    })
  }
}
