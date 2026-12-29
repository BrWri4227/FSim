import { DetailedCockpit } from '../core/DetailedCockpit'

/** F-15C: radar scope high on the left, threat scope high on the right, round dials everywhere else. */
export class F15CCockpit extends DetailedCockpit {
  constructor() {
    super({
      name: 'F-15C Cockpit',
      displays: [
        { name: 'RadarScope', position: [-0.38, 1.135], size: [0.27, 0.27] },
        { name: 'AuxDisplay', position: [0.38, 1.135], size: [0.27, 0.27] },
      ],
      keypad: { position: [0, 1.255], size: [0.3, 0.12], keys: false },
      gauges: [
        { kind: 'airspeed', position: [-0.145, 1.1], radius: 0.052 },
        { kind: 'attitude', position: [0, 1.06], radius: 0.075 },
        { kind: 'altimeter', position: [0.145, 1.1], radius: 0.052 },
        { kind: 'aoa', position: [-0.145, 0.965], radius: 0.045 },
        { kind: 'vvi', position: [0.145, 0.965], radius: 0.045 },
        { kind: 'compass', position: [0, 0.87], radius: 0.078 },
        { kind: 'gmeter', position: [-0.145, 0.85], radius: 0.045 },
        { kind: 'mach', position: [0.145, 0.85], radius: 0.045 },
        { kind: 'rpm', position: [0.28, 0.88], radius: 0.045 }, { kind: 'rpm', position: [0.4, 0.88], radius: 0.045 },
        { kind: 'fuel', position: [0.52, 0.88], radius: 0.045 },
        { kind: 'temp', position: [0.28, 0.76], radius: 0.045 }, { kind: 'temp', position: [0.4, 0.76], radius: 0.045 },
      ],
      masterArm: [-0.5, 0.88], gear: [-0.5, 0.74],
      canopy: 'bow', canopyHeight: 1.0, mirrors: true, hud: 'rim',
    })
  }
}
