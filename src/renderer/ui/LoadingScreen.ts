import type { ScenarioDescriptor } from '../types/mission'
import { actionName, keyLabel, preferences, type Action } from '../input/PilotPreferences'
import { readJSON, writeJSON } from '../persistence/Storage'

const KEY_ACTIONS: Action[] = ['pitchUp', 'pitchDown', 'rollLeft', 'rollRight', 'throttleUp', 'throttleDown', 'gear', 'flaps', 'precision']

/**
 * Painted before the flight scene is built (roadmap item 26), so a click on
 * LAUNCH gives immediate feedback. Shows the mission and the keys that matter
 * while terrain, models and sounds prepare.
 */
export class LoadingScreen {
  private el: HTMLDivElement
  private readonly clickedAt = performance.now()

  constructor(scenario: ScenarioDescriptor, aircraftName: string) {
    this.el = document.createElement('div')
    this.el.style.cssText = 'position:fixed;inset:0;z-index:12000;background:#020a06;color:#ceffde;font:13px/1.6 monospace;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:14px;padding:24px;box-sizing:border-box'
    const title = document.createElement('div')
    title.textContent = scenario.name.toUpperCase()
    title.style.cssText = 'font-size:22px;letter-spacing:4px;color:#5dff9e;font-weight:bold'
    const sub = document.createElement('div')
    sub.textContent = aircraftName
    sub.style.color = '#88bb88'
    const brief = document.createElement('div')
    brief.textContent = scenario.briefing ?? scenario.description
    brief.style.cssText = 'max-width:640px;text-align:center;color:#cceecc'
    const keys = document.createElement('div')
    keys.style.cssText = 'display:grid;grid-template-columns:repeat(3,minmax(150px,1fr));gap:4px 22px;font-size:11px;color:#9fdcb7;margin-top:6px'
    for (const action of KEY_ACTIONS) {
      const row = document.createElement('div')
      row.style.cssText = 'display:flex;justify-content:space-between;gap:10px'
      const key = document.createElement('strong')
      key.textContent = keyLabel(preferences.keys[action])
      key.style.color = '#47ff98'
      row.append(actionName(action), key)
      keys.append(row)
    }
    const status = document.createElement('div')
    status.textContent = 'PREPARING TERRAIN, AIRCRAFT AND SOUND…'
    status.style.cssText = 'color:#ffc76a;letter-spacing:2px;font-size:11px;margin-top:10px'
    this.el.append(title, sub, brief, keys, status)
    document.body.append(this.el)
  }

  /** Resolves once the browser has painted this screen. */
  painted(): Promise<void> {
    return new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())))
  }

  /** First flight frame is up: record click-to-first-frame time and go. */
  finish(): number {
    const ms = Math.round(performance.now() - this.clickedAt)
    const history = readJSON<unknown>('launchTimes', [])
    const times = Array.isArray(history) ? history.filter((n): n is number => typeof n === 'number').slice(-19) : []
    writeJSON('launchTimes', [...times, ms])
    console.log(`[FSim] click to first frame: ${ms} ms`)
    this.dispose()
    return ms
  }

  dispose(): void {
    this.el.remove()
  }
}
