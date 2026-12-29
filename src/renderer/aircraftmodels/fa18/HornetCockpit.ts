import { DetailedCockpit } from '../core/DetailedCockpit'

/**
 * F/A-18 cockpit: two displays either side of the up-front controller, a
 * moving-map display low in the centre and a centre stick. The C has a keypad
 * and a cluster of standby dials; the E has a touch panel and a bigger map.
 */
export class HornetCockpit extends DetailedCockpit {
  constructor(variant: 'C' | 'E' = 'C') {
    const e = variant === 'E'
    super({
      name: `F/A-18${variant} Hornet Cockpit`,
      displays: [
        { name: 'LeftMFD', position: [-0.37, 1.105], size: [0.32, 0.32] },
        { name: 'RightMFD', position: [0.37, 1.105], size: [0.32, 0.32] },
      ],
      keypad: { position: [0, 1.185], size: [0.27, 0.23], keys: !e },
      screens: e
        ? [
          { kind: 'nav', position: [0, 0.84], size: [0.36, 0.36] },
          { kind: 'engine', position: [-0.36, 0.8], size: [0.24, 0.17] },
          { kind: 'flight', position: [0.36, 0.8], size: [0.2, 0.17] },
        ]
        : [
          { kind: 'nav', position: [0, 0.88], size: [0.27, 0.27] },
          { kind: 'engine', position: [-0.32, 0.82], size: [0.24, 0.14] },
        ],
      gauges: e ? [] : [
        { kind: 'attitude', position: [0.23, 0.82], radius: 0.05 },
        { kind: 'airspeed', position: [0.36, 0.84], radius: 0.045 }, { kind: 'altimeter', position: [0.48, 0.84], radius: 0.045 },
        { kind: 'vvi', position: [0.36, 0.725], radius: 0.045 }, { kind: 'aoa', position: [0.48, 0.725], radius: 0.045 },
      ],
      masterArm: [-0.535, 0.83], gear: [-0.5, 0.71],
      paint: e ? 'black' : 'grey', dualThrottle: true, pedestal: !e,
      canopy: 'bow', canopyHeight: 0.96, mirrors: true,
    })
  }
}
