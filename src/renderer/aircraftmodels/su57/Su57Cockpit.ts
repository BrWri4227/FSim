import { DetailedCockpit } from '../core/DetailedCockpit'

/** Su-57: two frameless wide displays, a third low on the right, side stick and a clean dark panel. */
export class Su57Cockpit extends DetailedCockpit {
  constructor() {
    super({
      name: 'Su-57 Cockpit',
      displays: [
        { name: 'LeftLargeDisplay', position: [-0.285, 1.075], size: [0.52, 0.42], buttons: false },
        { name: 'RightLargeDisplay', position: [0.285, 1.075], size: [0.52, 0.42], buttons: false },
      ],
      screens: [
        { kind: 'nav', position: [0.36, 0.74], size: [0.26, 0.18] },
        { kind: 'engine', position: [0, 0.74], size: [0.28, 0.16] },
      ],
      masterArm: [-0.3, 0.74], gear: [-0.5, 0.735],
      russianStyle: true, paint: 'black', sideStick: true, dualThrottle: true,
      canopy: 'bow', canopyHeight: 1.0, hud: 'rim',
    })
  }
}
