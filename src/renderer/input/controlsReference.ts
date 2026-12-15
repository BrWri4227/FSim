import { actions, actionName, keyLabel, preferences } from './PilotPreferences'
/**
 * Human-readable keyboard reference, shared by the Loadout screen and the
 * in-flight Pause menu. Keep in sync with [DEFAULT_BINDINGS] in ./ControlMapping.
 */

export interface ControlGroup {
  label: string
  bindings: Array<[key: string, description: string]>
}

export const CONTROLS_REFERENCE: ControlGroup[] = [
  {
    label: 'FLIGHT',
    bindings: [
      ['W / S', 'Pitch down / up'],
      ['A / D', 'Roll left / right'],
      ['Q / E', 'Yaw left / right'],
      ['Shift', 'Throttle up'],
      ['Ctrl', 'Throttle down'],
      ['G', 'Landing gear toggle'],
      ['V', 'Flaps cycle (UP → TO → LDG)'],
      ['B', 'Wheel brakes (hold)'],
      ['H', 'Speed brake toggle'],
      ['Delete', 'Fuel dump on / off (stops at the dump floor)'],
      ['\\', 'G-limiter override on / off (pull past the placard G; watch for G-LOC)'],
    ],
  },
  {
    label: 'WEAPONS',
    bindings: [
      ['Space', 'Fire gun'],
      ['F', 'Fire missile / release bomb'],
      ['C / Y', 'Next / previous weapon'],
      ['Backspace (tap)', 'Jettison drop tanks only'],
      ['Backspace (hold)', 'Emergency jettison — drop all stores'],
    ],
  },
  {
    label: 'COUNTERMEASURES',
    bindings: [
      ['Z', 'Flares — defeat an IR missile'],
      ['X', 'Chaff — defeat a radar missile'],
      ['Caps Lock', 'Flares + chaff — run the full program'],
      ['[', 'Next CMDS program (single / burst / long)'],
      [']', 'CMDS mode — MAN, or SEMI to auto-dispense on missile warning'],
    ],
  },
  {
    label: 'RADAR / AVIONICS',
    bindings: [
      ['R', 'Air ⇄ ground: radar and weapons'],
      ['T', 'Radar select next track'],
      ['L', 'Lock selected target (STT)'],
      ['U', 'Unlock STT'],
      ['P / O / K', 'TGP power / lock / unlock'],
    ],
  },
  {
    label: 'VIEW',
    bindings: [
      ['Home / End', 'Cycle / send tower request (ground crew radio)'],
      ['Insert', 'Flight panel, map and camera'],
      ['Tab', 'Toggle cockpit / external camera'],
      ['J (hold)', 'Look back over your shoulder'],
      ['M', 'Padlock the locked bandit'],
      ['Right-drag', 'Free look'],
    ],
  },
  {
    label: 'AUTOPILOT',
    bindings: [
      ['5', 'Autopilot — hold heading + altitude / disconnect all'],
      ['6 / 7', 'Heading hold / altitude hold'],
      ['8 / 9', 'Vertical-speed hold / speed hold (autothrottle)'],
      [', / .', 'Heading bug left / right'],
      ['- / =', 'Altitude bug (or VS bug in VS mode) down / up'],
      ["; / '", 'Speed bug slower / faster'],
      ['Stick / throttle', 'Moving the stick or throttle disconnects that axis'],
    ],
  },
  {
    label: 'WINGMEN',
    bindings: [
      ['1', 'Engage — attack your target'],
      ['2', 'Cover me'],
      ['3', 'Return to base'],
      ['4', 'Rejoin formation'],
    ],
  },
  {
    label: 'MISC',
    bindings: [
      ['N (hold)', 'Scoreboard'],
      ['I', 'Toggle helmet display (HMD, cockpit view)'],
      ['F1 / F2', 'Cycle left / right MFD page'],
      ['F11', 'Toggle fullscreen'],
      ['F12', 'Toggle debug overlay'],
      ['Esc', 'Pause menu'],
      ['` (backtick)', 'Eject'],
    ],
  },
  {
    label: 'CONTROLLER (Xbox / PlayStation)',
    bindings: [
      ['Left stick', 'Roll / pitch'],
      ['Right stick', 'Yaw (X) · throttle (push up / pull down)'],
      ['RT / LT', 'Fire gun / fire missile'],
      ['RB / LB', 'Next weapon / countermeasures'],
      ['A / B / X / Y', 'Gear / speed brake / flaps / wheel brakes'],
      ['D-pad', 'Radar air/ground · select · unlock · lock'],
      ['L3 / R3', 'TGP power / TGP lock'],
      ['View / Menu', 'Camera toggle / pause'],
      ['Mouse (right-drag)', 'Cockpit freelook'],
    ],
  },
]

/** Build the controls-reference grid as a detached element. */
export function renderControlsReference(): HTMLElement {
  const grid = document.createElement('div')
  grid.style.cssText =
    'display:grid;grid-template-columns:repeat(auto-fit,minmax(min(220px,100%),1fr));gap:12px'

  const mapping = document.createElement('div')
  mapping.style.cssText = 'grid-column:1/-1;display:grid;grid-template-columns:repeat(auto-fit,minmax(210px,1fr));gap:6px 18px;font-size:11px'
  for (const a of actions) {
    const line = document.createElement('div')
    line.style.cssText = 'display:flex;justify-content:space-between;color:#abdfbd'
    const key = document.createElement('strong')
    key.style.color = '#47ff98'
    key.textContent = keyLabel(preferences.keys[a])
    line.append(actionName(a), key)
    mapping.append(line)
  }
  grid.append(mapping)
  const fixed = document.createElement('div')
  fixed.textContent = 'Esc - pause / Insert - flight panel / Tab - camera / N - scores / I - helmet / F1 and F2 - displays / right drag - look / Home - cycle tower request / End - send'
  fixed.style.gridColumn = '1/-1'
  grid.append(fixed)
  for (const group of CONTROLS_REFERENCE.filter(g => g.label.startsWith('CONTROLLER'))) {
    const col = document.createElement('div')
    col.style.cssText = 'font-size:11px'
    col.innerHTML =
      `<div style="color:#aaffcc;margin-bottom:4px;letter-spacing:1px">${group.label}</div>` +
      group.bindings
        .map(
          ([key, desc]) =>
            `<div style="display:flex;justify-content:space-between;gap:8px;margin:2px 0">` +
            `<span style="color:#00ff88;min-width:100px">${key}</span>` +
            `<span style="color:#88bb88">${desc}</span></div>`
        )
        .join('')
    grid.appendChild(col)
  }
  return grid
}
