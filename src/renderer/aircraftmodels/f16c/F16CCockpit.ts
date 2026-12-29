import { DetailedCockpit } from '../core/DetailedCockpit'

/** F-16C: two displays outboard, flight dials on the centre column between the knees, stick on the right console. */
export class F16CCockpit extends DetailedCockpit {
  constructor() {
    super({
      name: 'F-16C Cockpit',
      displays: [
        { name: 'LeftMFD', position: [-0.37, 1.0], size: [0.32, 0.32] },
        { name: 'RightMFD', position: [0.37, 1.0], size: [0.32, 0.32] },
      ],
      keypad: { position: [0, 1.24], size: [0.28, 0.17], keys: true },
      gauges: [
        { kind: 'airspeed', position: [-0.075, 1.085], radius: 0.052 }, { kind: 'altimeter', position: [0.075, 1.085], radius: 0.052 },
        { kind: 'attitude', position: [0, 0.95], radius: 0.068 },
        { kind: 'aoa', position: [-0.5, 1.265], radius: 0.036 }, { kind: 'gmeter', position: [-0.4, 1.265], radius: 0.036 },
        { kind: 'rpm', position: [0.3, 1.265], radius: 0.036 }, { kind: 'temp', position: [0.4, 1.265], radius: 0.036 },
        { kind: 'fuel', position: [0.5, 1.265], radius: 0.036 },
      ],
      screens: [{ kind: 'nav', position: [0, 0.76], size: [0.2, 0.2] }],
      masterArm: [-0.29, 1.262], gear: [-0.5, 0.72],
      sideStick: true, dualThrottle: false, pedestal: true, canopy: 'bubble', canopyHeight: 1.0,
    })
  }
}
