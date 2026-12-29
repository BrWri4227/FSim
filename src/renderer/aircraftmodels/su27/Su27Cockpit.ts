import { DetailedCockpit } from '../core/DetailedCockpit'

/** Su-27: dials in a tall centre stack under a large attitude ball, big radar scope upper right, threat scope below it. */
export class Su27Cockpit extends DetailedCockpit {
  constructor() {
    super({
      name: 'Su-27 Cockpit',
      displays: [
        { name: 'RadarDisplay', position: [0.4, 1.135], size: [0.29, 0.29] },
        { name: 'AuxDisplay', position: [0.4, 0.81], size: [0.2, 0.2], buttons: false },
      ],
      gauges: [
        { kind: 'attitude', position: [0, 1.195], radius: 0.1 }, { kind: 'compass', position: [0, 0.955], radius: 0.092 },
        { kind: 'airspeed', position: [-0.22, 1.2], radius: 0.075 }, { kind: 'altimeter', position: [-0.22, 1.01], radius: 0.075 },
        { kind: 'aoa', position: [-0.4, 1.215], radius: 0.06 }, { kind: 'gmeter', position: [-0.4, 1.065], radius: 0.06 },
        { kind: 'mach', position: [-0.4, 0.915], radius: 0.055 }, { kind: 'vvi', position: [-0.22, 0.835], radius: 0.065 },
        { kind: 'rpm', position: [0.17, 0.87], radius: 0.05 }, { kind: 'temp', position: [0.17, 0.74], radius: 0.05 },
        { kind: 'rpm', position: [0.05, 0.76], radius: 0.05 }, { kind: 'fuel', position: [-0.07, 0.76], radius: 0.05 },
      ],
      masterArm: [-0.535, 1.14], gear: [-0.5, 0.735],
      russianStyle: true, paint: 'turquoise', dualThrottle: true,
      canopy: 'bow', canopyHeight: 1.0, mirrors: true, hud: 'rim',
    })
  }
}
