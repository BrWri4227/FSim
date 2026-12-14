import type { AircraftState, ControlInputs } from '../types/aircraft'
import type { TimeOfDayPreset } from '../scene/TimeOfDay'

export interface ReplayFrame {
  time: number
  position: AircraftState['positionNED']
  orientation: AircraftState['attitudeQuat']
  pitch: number
  roll: number
  yaw: number
  throttle: number
  knots: number
  g: number
  gear: number
  aircraft: string
  light: TimeOfDayPreset
}

/** Sample the 60 Hz simulation every third step. Never serialize pilot data. */
export class Replay {
  private frames: ReplayFrame[] = []
  private index = 0
  private tick = 0
  constructor(private aircraft: string, private light: TimeOfDayPreset) {}
  record(time: number, s: AircraftState, c: ControlInputs): void {
    if (this.tick++ % 3 !== 0) return
    this.frames[this.index] = {
      time, position: [...s.positionNED], orientation: [...s.attitudeQuat],
      pitch: c.pitch, roll: c.roll, yaw: c.yaw, throttle: s.throttle,
      knots: s.iasKts, g: s.gCurrent, gear: s.gearPosition, aircraft: this.aircraft, light: this.light,
    }
    this.index = (this.index + 1) % 401
  }
  snapshot(): ReplayFrame[] {
    return this.frames.slice(this.index).concat(this.frames.slice(0, this.index))
  }
}

