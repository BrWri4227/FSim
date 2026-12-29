import { CARRIER } from '../scene/Carrier'
import { FIELDS } from '../scene/Fields'
import { DEFAULT_BINDINGS } from './ControlMapping'
import { readJSON, writeJSON } from '../persistence/Storage'

export const defaults = { ...DEFAULT_BINDINGS, precision: 'ShiftRight', sightMode: 'F3', padlockHold: 'F4', visualTargetCycle: 'F5' }
export type Action = keyof typeof defaults
export const actions = Object.keys(defaults) as Action[]
const reserved = new Set(['KeyI', 'KeyN', 'Tab', 'Escape', 'F1', 'F2', 'F11', 'F12', 'MetaLeft', 'MetaRight'])
const initial = {
  keys: defaults, hud: 100, outline: true, captions: true, engine: 80, radio: 85, warnings: 100,
  speedFov: false, chase: 'Standard', approach: 'Cruise', guidance: true, flareCue: true,
  motion: 55, vibration: 35, reducedMotion: false, stabilize: true, pilotBody: false, canopy: true, energy: true,
  rollArrest: false, wheelThrottle: false, crew: true, checklist: false, gust: 5, onboarded: false,
}
export type Preferences = typeof initial
export function validKey(code: string): boolean {
  return !reserved.has(code) && /^(Key[A-Z]|Digit\d|Arrow(Left|Right|Up|Down)|Numpad\w+|F[3-9]|F10|Shift(Left|Right)|Control(Left|Right)|Space|Enter|Backspace|Delete|Insert|Home|End|PageUp|PageDown|CapsLock|Backquote|Minus|Equal|BracketLeft|BracketRight|Backslash|IntlBackslash|Semicolon|Quote|Comma|Period|Slash)$/.test(code)
}
export function restore(raw: unknown): Preferences {
  const prefs = { ...initial, keys: { ...defaults } }
  if (!raw || typeof raw !== 'object') return prefs
  const x = raw as Partial<Preferences>
  if (x.chase && ['Close', 'Standard', 'Wide'].includes(x.chase)) prefs.chase = x.chase
  if (x.approach && (x.approach === CARRIER.name || FIELDS.some(field => field.name === x.approach))) prefs.approach = x.approach
  for (const key of ['rollArrest', 'wheelThrottle', 'speedFov', 'guidance', 'flareCue', 'reducedMotion', 'stabilize', 'pilotBody', 'canopy', 'energy', 'outline', 'captions', 'crew', 'checklist', 'onboarded'] as const) {
    if (typeof x[key] === 'boolean') prefs[key] = x[key]
  }
  for (const key of ['motion', 'vibration', 'hud', 'engine', 'radio', 'warnings', 'gust'] as const) {
    const n = x[key]
    const [lo, hi] = key === 'hud' ? [85, 135] : key === 'gust' ? [0, 12] : [0, 100]
    if (typeof n === 'number' && n >= lo && n <= hi) prefs[key] = n
  }
  const keys = { ...defaults, ...x.keys }
  // Older preferences may already use a newer action's default for something else.
  // Every action added after the first release belongs in this list: a
  // collision left unresolved drops all of the saved keys.
  const occupied = new Set(actions.filter(action => x.keys?.[action] !== undefined).map(action => keys[action]))
  for (const action of ['sightMode', 'padlockHold', 'visualTargetCycle', 'sayAgain', 'kneeboard',
    'podControl', 'podRecenter', 'podZoomIn', 'podZoomOut', 'podHelp', 'tgpSnap', 'laserToggle', 'parkingBrake', 'tailhook', 'catapult'] as const) {
    if (x.keys?.[action] !== undefined || !occupied.has(keys[action])) continue
    const free = ['F6', 'F7', 'F8', 'F9', 'F10', 'PageUp', 'PageDown', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight',
      'NumpadAdd', 'NumpadSubtract', 'NumpadMultiply', 'NumpadDivide', ...Object.values(defaults)].find(code =>
      !occupied.has(code) && !actions.some(other => other !== action && keys[other] === code))
    if (free) {
      keys[action] = free
      occupied.add(free)
    }
  }
  if (actions.every(a => typeof keys[a] === 'string' && validKey(keys[a])) &&
      new Set(actions.map(a => keys[a])).size === actions.length) {
    for (const action of actions) prefs.keys[action] = keys[action]
  }
  return prefs
}
export const preferences = restore(readJSON('preferences', null))
export function persist(): void { writeJSON('preferences', preferences) }

const labels = new Map<string, string>()
export function keyLabel(code: string): string {
  return labels.get(code) ?? code.replace(/^(Key|Digit)/, '').replace(/(Left|Right)$/, ' $1')
}
export async function readLayout(): Promise<void> {
  const keyboard = (navigator as Navigator & { keyboard?: { getLayoutMap(): Promise<Map<string, string>> } }).keyboard
  try {
    const map = await keyboard?.getLayoutMap()
    map?.forEach((label, code) => { if (label.trim()) labels.set(code, label.toUpperCase()) })
  } catch { /* Unavailable on some file origins. Capture shows the local label. */ }
}
export function rememberLabel(event: KeyboardEvent): void {
  if (event.key.length === 1 && event.key.trim()) labels.set(event.code, event.key.toUpperCase())
}
const actionLabels: Partial<Record<Action, string>> = {
  precision: 'Precision (hold)', gear: 'Landing gear', brake: 'Wheel brakes (hold)', parkingBrake: 'Parking brake',
  tailhook: 'Tailhook (Hornets)', catapult: 'Launch bar / catapult (Hornets)',
  gLimiter: 'G-limiter override', cmdsMode: 'CMDS mode', cmdsProgram: 'CMDS program',
  wingmanRTB: 'Return to base', wingmanEngage: 'Engage', wingmanCover: 'Cover me', wingmanRejoin: 'Rejoin',
  apMaster: 'Autopilot master', apHdg: 'Heading hold', apAlt: 'Altitude hold', apVs: 'Vertical speed hold',
  apSpd: 'Speed hold', apNav: 'Steer to waypoint', apFlc: 'Climb / descend at speed', apHdgLeft: 'Heading left', apHdgRight: 'Heading right',
  apAltDown: 'Altitude / VS down', apAltUp: 'Altitude / VS up', apSpdDown: 'Speed down', apSpdUp: 'Speed up',
  sightMode: 'Switch sight mode', padlockHold: 'Padlock (hold)', visualTargetCycle: 'Cycle visual target',
  sayAgain: 'Say again (9-line)', kneeboard: 'Kneeboard (9-line)',
  lookBack: 'Look back (hold)', tgpToggle: 'TGP power', tgpLock: 'TGP lock', tgpUnlock: 'TGP unlock',
  podControl: 'TGP control mode', podRecenter: 'TGP recenter', podZoomIn: 'TGP zoom in', podZoomOut: 'TGP zoom out',
  podHelp: 'TGP control hints', tgpSnap: 'TGP snap to target', laserToggle: 'TGP laser on / off',
  radarAirGround: 'Air / ground', radarSelectNext: 'Next track', radarLockTarget: 'Lock target',
  countermeasuresBoth: 'Both', cycleMissile: 'Next weapon', cyclePrevWeapon: 'Previous weapon',
}

export function actionName(action: Action): string {
  return actionLabels[action] ?? action.replace(/([A-Z])/g, ' $1').replace(/^./, c => c.toUpperCase())
}

