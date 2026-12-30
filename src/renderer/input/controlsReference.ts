import { actionName, keyLabel, preferences, type Action } from './PilotPreferences'

export interface ControlGroup {
  label: string
  actions: Action[]
}

// Keep the editable and read-only keyboards in the same order. Resolve keys
// when drawing so the reference follows remaps and the local keyboard layout.
export const keyboardGroups: ControlGroup[] = [
  { label: 'Flight controls', actions: ['pitchUp', 'pitchDown', 'rollLeft', 'rollRight', 'yawLeft', 'yawRight', 'precision'] },
  { label: 'Power & landing', actions: ['throttleUp', 'throttleDown', 'gear', 'flaps', 'brake', 'parkingBrake', 'speedBrake', 'tailhook', 'catapult'] },
  { label: 'Aircraft systems', actions: ['gLimiter', 'fuelDump', 'jettison', 'eject'] },
  { label: 'Autopilot modes', actions: ['apMaster', 'apHdg', 'apNav', 'apAlt', 'apVs', 'apFlc', 'apSpd'] },
  { label: 'Autopilot targets', actions: ['apHdgLeft', 'apHdgRight', 'apAltDown', 'apAltUp', 'apSpdDown', 'apSpdUp'] },
  { label: 'Wingmen & radio', actions: ['wingmanEngage', 'wingmanCover', 'wingmanRTB', 'wingmanRejoin', 'sayAgain', 'kneeboard'] },
  { label: 'Radar & avionics', actions: ['radarAirGround', 'radarSelectNext', 'radarLockTarget', 'radarUnlock', 'tgpToggle', 'tgpLock', 'tgpUnlock'] },
  { label: 'Targeting pod', actions: ['podControl', 'tgpSnap', 'laserToggle', 'podZoomIn', 'podZoomOut', 'podRecenter', 'podHelp'] },
  { label: 'Weapons', actions: ['fireGun', 'fireMissile', 'cycleMissile', 'cyclePrevWeapon', 'sightMode'] },
  { label: 'Countermeasures', actions: ['flare', 'chaff', 'countermeasuresBoth', 'cmdsProgram', 'cmdsMode'] },
  { label: 'Camera', actions: ['lookBack', 'padlock', 'padlockHold', 'visualTargetCycle'] },
]

const referenceOnly: Array<{ label: string; bindings: [string, string][] }> = [
  { label: 'View & displays', bindings: [
    ['Tab', 'Switch camera'], ['Right drag', 'Free look'], ['Wheel', 'Chase distance'],
    ['Drag picture', 'Slew TGP (control mode)'], ['Wheel', 'TGP zoom (control mode)'],
    ['Insert', 'Flight panel & map'], ['I', 'Helmet display'], ['F1 / F2', 'Left / right display'],
  ] },
  { label: 'Radio & session', bindings: [
    ['Home', 'Cycle tower request'], ['End', 'Send request'], ['N (hold)', 'Scoreboard'],
    ['Num Enter', 'Acknowledge damage / toggle damage page'], ['Esc', 'Pause menu'], ['F11', 'Fullscreen'], ['F12', 'Debug overlay'],
  ] },
  {
    label: 'Controller · Xbox / PlayStation',
    bindings: [
      ['Left stick', 'Roll / pitch'],
      ['Right stick', 'Yaw (X) · throttle (push up / pull down)'],
      ['RT / LT', 'Fire gun / fire missile'],
      ['RB / LB', 'Next weapon / countermeasures'],
      ['A / B / X / Y', 'Gear / speed brake / flaps / wheel brakes'],
      ['D-pad', 'Radar air/ground · select · unlock · lock'],
      ['L3 / R3', 'TGP power / TGP lock'],
      ['Hold L3 / R3', 'TGP control mode / recenter'],
      ['In TGP control', 'Right stick slews · D-pad up / down zooms · left snaps · right lases'],
      ['View / Menu', 'Camera toggle / pause'],
    ],
  },
]

export const quickGroups: ControlGroup[] = [
  { label: 'Flight', actions: ['pitchUp', 'pitchDown', 'precision'] },
  { label: 'Steering', actions: ['rollLeft', 'rollRight', 'yawLeft', 'yawRight'] },
  { label: 'Power & landing', actions: ['throttleUp', 'throttleDown', 'gear', 'flaps'] },
]

type KeyButton = (action: Action) => HTMLButtonElement

export function renderControlsReference(editKey?: KeyButton, quick = false): HTMLElement {
  const grid = document.createElement('div')
  const width = quick ? 188 : editKey ? 265 : 245
  grid.style.cssText = 'display:grid;grid-template-columns:repeat(auto-fit,minmax(min(' + width +
    'px,100%),1fr));gap:12px;font:12px/1.45 monospace;text-align:left;width:100%'

  function section(label: string): HTMLElement {
    const card = document.createElement('section')
    card.style.cssText = 'min-width:0;padding:10px 12px;background:#081c15;border:1px solid #23533d;border-radius:5px'
    const heading = document.createElement('h3')
    heading.style.cssText = 'margin:0 0 5px;color:#8dffbe;font:bold 12px monospace;letter-spacing:1px;text-transform:uppercase'
    heading.textContent = label
    card.append(heading)
    grid.append(card)
    return card
  }

  function row(card: HTMLElement, name: string, binding: string | HTMLButtonElement): void {
    const line = document.createElement('div')
    line.style.cssText = 'display:flex;align-items:center;justify-content:space-between;gap:8px;border-top:1px solid #17392c;color:#c6e6d3;padding:4px 0;overflow-wrap:anywhere'
    const key = typeof binding === 'string' ? document.createElement('kbd') : binding
    if (typeof binding === 'string') {
      key.style.cssText = 'padding:1px 5px;background:#103324;border:1px solid #286048;border-radius:3px;color:#7dffae;font:bold 11px monospace;text-align:center;flex-shrink:0;max-width:48%'
      key.textContent = binding
    } else {
      key.style.padding = '5px 9px'
      key.setAttribute('aria-label', name + ', ' + key.textContent)
    }
    line.append(name, key)
    card.append(line)
  }

  for (const group of quick ? quickGroups : keyboardGroups) {
    const card = section(group.label)
    for (const action of group.actions) {
      row(card, actionName(action), editKey ? editKey(action) : keyLabel(preferences.keys[action]))
    }
  }
  if (!editKey && !quick) {
    for (const group of referenceOnly) {
      const card = section(group.label)
      if (group.label.startsWith('Controller')) {
        card.style.gridColumn = '1 / -1'
        card.style.display = 'grid'
        card.style.gridTemplateColumns = 'repeat(auto-fit,minmax(min(290px,100%),1fr))'
        card.style.columnGap = '24px'
        card.querySelector('h3')!.style.gridColumn = '1 / -1'
      }
      for (const [key, name] of group.bindings) row(card, name, key)
    }
  }
  return grid
}
