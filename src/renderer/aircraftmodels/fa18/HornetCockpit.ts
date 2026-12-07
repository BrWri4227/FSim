import { DetailedCockpit } from "../core/DetailedCockpit";

/**
 * F/A-18C / E cockpit: two upper MFDs either side of the UFC, a centre
 * moving-map display below, a four-gauge standby cluster and a centre stick.
 * Built on {@link DetailedCockpit} so it shares the panel mounting, HUD frame
 * and sim adaptation with every other aircraft.
 */
export class HornetCockpit extends DetailedCockpit {
  constructor() {
    super({
      name: "F/A-18 Hornet Cockpit",

      displays: [
        { name: "LeftMFD", position: [-0.36, 1.03, -0.98], size: [0.38, 0.33] },
        { name: "RightMFD", position: [0.36, 1.03, -0.98], size: [0.38, 0.33] },
        { name: "CenterDisplay", position: [0, 0.68, -1.08], size: [0.39, 0.29] },
      ], gauges: [
        { position: [-0.48, 0.73, -1.1] }, { position: [-0.37, 0.71, -1.1] },
        { position: [0.37, 0.71, -1.1] }, { position: [0.48, 0.73, -1.1] },
      ], sideStick: false, dualThrottle: true,
    });
  }
}
