import { DEFAULT_BINDINGS } from './ControlMapping'
import { readJSON, writeJSON } from '../persistence/Storage'

export const defaults = { ...DEFAULT_BINDINGS, precision: 'ShiftRight' }
export type Action = keyof typeof defaults
export const actions = Object.keys(defaults) as Action[]
const reserved = new Set(['KeyI', 'KeyN', 'Tab', 'Escape', 'F1', 'F2', 'F11', 'F12', 'MetaLeft', 'MetaRight'])
const initial = {
  keys: defaults, hud: 100, outline: true, captions: true, engine: 80, radio: 85, warnings: 100,
  crew: true, checklist: false, gust: 5, onboarded: false,
}
export type Preferences = typeof initial
export function validKey(code: string): boolean {
  return !reserved.has(code) && /^(Key[A-Z]|Digit\d|Arrow(Left|Right|Up|Down)|Numpad\w+|F[3-9]|F10|Shift(Left|Right)|Control(Left|Right)|Space|Enter|Backspace|Delete|Insert|Home|End|PageUp|PageDown|CapsLock|Backquote|Minus|Equal|BracketLeft|BracketRight|Backslash|IntlBackslash|Semicolon|Quote|Comma|Period|Slash)$/.test(code)
}
export function restore(raw: unknown): Preferences {
  const prefs = { ...initial, keys: { ...defaults } }
  if (!raw || typeof raw !== 'object') return prefs
  const x = raw as Partial<Preferences>
  for (const key of ['outline', 'captions', 'crew', 'checklist', 'onboarded'] as const) {
    if (typeof x[key] === 'boolean') prefs[key] = x[key]
  }
  for (const key of ['hud', 'engine', 'radio', 'warnings', 'gust'] as const) {
    const n = x[key]
    const [lo, hi] = key === 'hud' ? [85, 135] : key === 'gust' ? [0, 12] : [0, 100]
    if (typeof n === 'number' && n >= lo && n <= hi) prefs[key] = n
  }
  const keys = { ...defaults, ...x.keys }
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
export function actionName(action: Action): string {
  return action.replace(/([A-Z])/g, ' $1').replace(/^./, c => c.toUpperCase())
}

