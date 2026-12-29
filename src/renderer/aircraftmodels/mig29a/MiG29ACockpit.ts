import { DetailedCockpit } from '../core/DetailedCockpit'

/** MiG-29A: turquoise panel of round metric dials, with the radar and threat scopes together at the upper right. */
export class MiG29ACockpit extends DetailedCockpit {
  constructor() {
    super({
      name: 'MiG-29A Cockpit',
      displays: [
        { name: 'RadarDisplay', position: [0.19, 1.145], size: [0.25, 0.25], buttons: false },
        { name: 'AuxDisplay', position: [0.465, 1.145], size: [0.2, 0.2], buttons: false },
      ],
      gauges: [
        { kind: 'airspeed', position: [-0.48, 1.21], radius: 0.066 }, { kind: 'altimeter', position: [-0.31, 1.21], radius: 0.066 },
        { kind: 'attitude', position: [-0.1, 1.17], radius: 0.09 },
        { kind: 'aoa', position: [-0.48, 1.04], radius: 0.06 }, { kind: 'vvi', position: [-0.31, 1.04], radius: 0.06 },
        { kind: 'compass', position: [-0.1, 0.945], radius: 0.085 },
        { kind: 'mach', position: [-0.31, 0.885], radius: 0.055 }, { kind: 'gmeter', position: [0.08, 0.92], radius: 0.055 },
        { kind: 'rpm', position: [0.23, 0.92], radius: 0.055 }, { kind: 'rpm', position: [0.365, 0.92], radius: 0.055 },
        { kind: 'fuel', position: [0.5, 0.92], radius: 0.055 },
        { kind: 'temp', position: [0.23, 0.775], radius: 0.055 }, { kind: 'temp', position: [0.365, 0.775], radius: 0.055 },
      ],
      masterArm: [-0.48, 0.885], gear: [-0.47, 0.735],
      russianStyle: true, paint: 'turquoise', dualThrottle: true, pedestal: true,
      canopy: 'bow', canopyHeight: 0.94, mirrors: true,
    })
  }
}
