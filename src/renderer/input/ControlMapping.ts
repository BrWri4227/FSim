import { PAD } from './GamepadManager'

export interface KeyBindings {
  pitchUp:    string
  pitchDown:  string
  rollLeft:   string
  rollRight:  string
  yawLeft:    string
  yawRight:   string
  throttleUp: string
  throttleDown: string
  fireGun:    string
  fireMissile: string
  cycleMissile: string
  cyclePrevWeapon: string
  flare:      string
  chaff:      string
  /** Runs the selected CMDS program for flares and chaff together. */
  countermeasuresBoth: string
  cmdsProgram: string
  cmdsMode:   string
  gear:       string
  flaps:      string
  brake:      string
  /** Set or release the parking brake. */
  parkingBrake: string
  /** Lower or raise the tailhook. */
  tailhook: string
  /** Lower the launch bar, then fire the catapult. */
  catapult: string
  speedBrake: string
  radarAirGround: string
  radarSelectNext: string
  radarLockTarget: string
  radarUnlock: string
  lookBack:   string
  padlock:    string
  eject:      string
  /** Toggle the fuel dump valves. */
  fuelDump:   string
  /** G-limiter override switch: on / off in flight. */
  gLimiter:   string
  /** Emergency jettison of all external stores (guarded: hold to release). */
  jettison:   string
  tgpToggle:  string
  tgpLock:    string
  tgpUnlock:  string
  /** Snap the pod to the 9-line, then the next visible target. */
  tgpSnap:    string
  /** Toggle TGP control mode: the mouse and right stick slew the pod. */
  podControl: string
  podRecenter: string
  podZoomIn:  string
  podZoomOut: string
  /** Show or hide the TGP control hints. */
  podHelp:    string
  /** Targeting pod laser on / off. */
  laserToggle: string
  wingmanEngage: string
  wingmanCover:  string
  wingmanRTB:    string
  wingmanRejoin: string
  /** Ask the JTAC to read the whole 9-line again. */
  sayAgain:   string
  /** Open or close the 9-line kneeboard card. */
  kneeboard:  string
  apMaster:   string
  apHdg:      string
  apAlt:      string
  apVs:       string
  apSpd:      string
  apNav:      string
  apFlc:      string
  apHdgLeft:  string
  apHdgRight: string
  apAltDown:  string
  apAltUp:    string
  apSpdDown:  string
  apSpdUp:    string
}

export const DEFAULT_BINDINGS: KeyBindings = {
  pitchUp:      'KeyS',
  pitchDown:    'KeyW',
  rollLeft:     'KeyA',
  rollRight:    'KeyD',
  yawLeft:      'KeyQ',
  yawRight:     'KeyE',
  throttleUp:   'ShiftLeft',
  throttleDown: 'ControlLeft',
  fireGun:      'Space',
  fireMissile:  'KeyF',
  cycleMissile: 'KeyC',
  cyclePrevWeapon: 'KeyY',
  // Flares, chaff and both sit together under the left hand (Z / X / Caps
  // Lock) so a defence never means reaching across the keyboard. Flares and
  // chaff are separate on purpose: an IR shot and a radar shot want different
  // decoys, and sharing one key meant defending one always spent both.
  flare:        'KeyZ',
  chaff:        'KeyX',
  countermeasuresBoth: 'CapsLock',
  cmdsProgram:  'BracketLeft',
  cmdsMode:     'BracketRight',
  gear:         'KeyG',
  flaps:        'KeyV',
  brake:        'KeyB',
  parkingBrake: 'ArrowLeft',
  tailhook: 'Enter',
  catapult: 'ArrowRight',
  speedBrake:   'KeyH',
  radarAirGround: 'KeyR',
  radarSelectNext: 'KeyT',
  radarLockTarget: 'KeyL',
  radarUnlock:  'KeyU',
  lookBack:     'KeyJ',
  padlock:      'KeyM',
  eject:        'Backquote',
  // Fuel dump and jettison sit together on the far right, away from the flight
  // and weapon keys, so neither can be hit by a stray finger mid-fight.
  fuelDump:     'Delete',
  jettison:     'Backspace',
  // Beside the CMDS keys, clear of the stick hand: overriding the limiter is a
  // deliberate act, not something a stray finger should do mid-turn.
  gLimiter:     'Backslash',
  tgpToggle:    'KeyP',
  tgpLock:      'KeyO',
  tgpUnlock:    'KeyK',
  // The pod's controls.
  podControl:   'F8',
  podRecenter:  'F10',
  podZoomIn:    'PageUp',
  podZoomOut:   'PageDown',
  podHelp:      'ArrowDown',
  tgpSnap:      'ArrowUp',
  laserToggle:  'F9',
  wingmanEngage: 'Digit1',
  wingmanCover:  'Digit2',
  wingmanRTB:    'Digit3',
  wingmanRejoin: 'Digit4',
  // Every letter and digit is taken; F6 and F7 follow the other sim function keys.
  sayAgain:      'F6',
  kneeboard:     'F7',
  // Autopilot panel along the top row, next to the wingman calls; the bug
  // knobs are the punctuation keys under the right hand.
  apMaster:   'Digit5',
  apHdg:      'Digit6',
  apAlt:      'Digit7',
  apVs:       'Digit8',
  apSpd:      'Digit9',
  apNav:      'Digit0',
  apFlc:      'Slash',
  apHdgLeft:  'Comma',
  apHdgRight: 'Period',
  apAltDown:  'Minus',
  apAltUp:    'Equal',
  apSpdDown:  'Semicolon',
  apSpdUp:    'Quote',
}

/**
 * Controller button map, keyed to the W3C "standard" gamepad layout shared by
 * Xbox and PlayStation pads. Sticks and triggers are handled as analog axes in
 * {@link ../input/GamepadManager}:
 *   - Left stick   → roll (X) / pitch (Y)
 *   - Right stick  → yaw (X) / throttle (Y, push up for more thrust)
 * Actions with no controller binding (wingman calls, TGP unlock, eject,
 * parking brake, tailhook, catapult, look-back, padlock, say again, kneeboard) stay keyboard-only by design — the standard layout has no
 * free buttons left. TGP control mode borrows buttons while it is on: hold L3
 * toggles it, hold R3 recenters, and the D-pad works the pod instead of the radar. `countermeasures` still dispenses flares *and* chaff on the
 * pad for the same reason, though the keyboard now separates them.
 */
export interface GamepadBindings {
  fireGun: number
  fireMissile: number
  cycleMissile: number
  countermeasures: number
  toggleGear: number
  speedBrake: number
  cycleFlaps: number
  wheelBrake: number
  radarAirGround: number
  radarSelectNext: number
  radarUnlock: number
  radarLockTarget: number
  tgpToggle: number
  tgpLock: number
  /** D-pad buttons the pod takes over in TGP control mode. */
  podZoomIn: number
  podZoomOut: number
  tgpSnap: number
  laserToggle: number
  cameraToggle: number
  pause: number
}

export const DEFAULT_GAMEPAD_BINDINGS: GamepadBindings = {
  fireGun:         PAD.RT,
  fireMissile:     PAD.LT,
  cycleMissile:    PAD.RB,
  countermeasures: PAD.LB,
  toggleGear:      PAD.A,
  speedBrake:      PAD.B,
  cycleFlaps:      PAD.X,
  wheelBrake:      PAD.Y,
  radarAirGround:  PAD.DPAD_UP,
  radarSelectNext: PAD.DPAD_DOWN,
  radarUnlock:     PAD.DPAD_LEFT,
  radarLockTarget: PAD.DPAD_RIGHT,
  tgpToggle:       PAD.L3,
  tgpLock:         PAD.R3,
  podZoomIn:       PAD.DPAD_UP,
  podZoomOut:      PAD.DPAD_DOWN,
  tgpSnap:         PAD.DPAD_LEFT,
  laserToggle:     PAD.DPAD_RIGHT,
  cameraToggle:    PAD.VIEW,
  pause:           PAD.MENU,
}
