import { CARRIER } from '../scene/Carrier'
import { AI_SKILLS, AI_SKILL_LABELS } from '../ai/AISkillProfiles'
import { loadSettings, saveSettings } from '../persistence/Settings'
import { renderControlsReference } from '../input/controlsReference'
import { choices, flags, plan, ranges, savePlan } from '../mission/Excursion'
import { FIELDS } from '../scene/Fields'
import { actions, actionName, defaults, keyLabel, preferences as p, persist, readLayout, rememberLabel, validKey, type Action } from '../input/PilotPreferences'

export function element<K extends keyof HTMLElementTagNameMap>(tag: K, text = '', css = ''): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag)
  el.textContent = text
  el.style.cssText = css
  return el
}
export function button(label: string, click: () => void): HTMLButtonElement {
  const b = element('button', label, 'font:bold 12px monospace;color:#afffc7;background:#0a291e;border:1px solid #358263;padding:10px 14px;cursor:pointer;letter-spacing:1px')
  b.onclick = click
  return b
}
export function panel(): HTMLDivElement {
  const div = element('div', '', 'position:fixed;inset:0;z-index:15000;background:#020908ed;color:#ceffde;font:14px/1.55 monospace;overflow:auto;padding:4vh 5vw;box-sizing:border-box')
  document.body.append(div)
  return div
}

const style = 'background:#09241b;color:#afffc7;border:1px solid #358263;padding:6px;max-width:145px'
const gridCSS = 'display:grid;grid-template-columns:repeat(auto-fit,minmax(245px,1fr));gap:10px 22px;margin:12px 0'
const rowCSS = 'display:flex;align-items:center;justify-content:space-between'
export function aiDifficultyControl(): HTMLLabelElement {
  const label = element('label', 'AI difficulty', 'display:flex;align-items:center;gap:12px')
  const select = element('select', '', style)
  for (const skill of AI_SKILLS) select.add(new Option(AI_SKILL_LABELS[skill], skill))
  select.value = loadSettings().aiSkill
  select.onchange = () => {
    const skill = AI_SKILLS.find(option => option === select.value)
    if (skill) saveSettings({ aiSkill: skill })
  }
  label.append(select)
  return label
}

function flightSetup(): HTMLElement {
  const root = element('details', '', 'margin:14px 0;border:1px solid #358263;padding:12px')
  root.append(element('summary', 'FREE FLIGHT  /  INSTRUCTOR  /  DISPLAYS', 'cursor:pointer;font-weight:bold'))
  const grid = element('div', '', gridCSS)
  root.append(element('p', 'Enable custom solo setup to override the loadout for Free Flight. Cruise uses the coordinates and altitude below. Airport approaches use the runway position and approach speed.'), grid)
  const labels = { custom: 'Use custom solo setup', coordination: 'Coordinated turns (auto rudder)', events: 'Changing winds', formation: 'Formation cues',
    fuelInfo: 'Fuel estimates', north: 'North (km)', east: 'East (km)', speed: 'Speed (kt)', altitude: 'Altitude MSL (m)',
    wind: 'Wind (m/s)', direction: 'Wind from (deg)', traffic: 'AI wingmen', fuel: 'Fuel (%)', brightness: 'HUD brightness (%)',
    lighting: 'Instrument lights (%)', light: 'Time of day', tint: 'HUD color', instructor: 'Instructor', route: 'Scenic route',
    weather: 'Weather', units: 'Display units' }
  for (const k of Object.keys(flags) as (keyof typeof flags)[]) {
    const row = element('label', labels[k], rowCSS)
    const check = element('input')
    check.type = 'checkbox'
    check.checked = plan[k]
    check.onchange = () => { plan[k] = check.checked; savePlan() }
    row.append(check)
    grid.append(row)
  }
  for (const k of Object.keys(choices) as (keyof typeof choices)[]) {
    const row = element('label', labels[k], rowCSS)
    const select = element('select', '', style)
    for (const v of choices[k]) select.add(new Option(v, v))
    select.value = plan[k]
    select.onchange = () => { Object.assign(plan, { [k]: select.value }); savePlan() }
    row.append(select)
    grid.append(row)
  }
  for (const k of Object.keys(ranges) as (keyof typeof ranges)[]) {
    const row = element('label', labels[k], rowCSS)
    const input = element('input', '', style + ';width:78px')
    input.type = 'number'
    input.min = String(ranges[k][0])
    input.max = String(ranges[k][1])
    input.value = String(plan[k])
    input.onchange = () => {
      if (input.value && input.checkValidity()) plan[k] = +input.value
      input.value = String(plan[k])
      savePlan()
    }
    row.append(input)
    grid.append(row)
  }
  root.append(element('p', 'Insert opens the moving map, camera controls and cockpit switches during flight.'))
  return root
}

export function pilotOptions(): void {
  const root = panel()
  const body = element('div', '', 'max-width:890px;margin:auto')
  root.append(body)
  const top = element('div', '', 'display:flex;align-items:center;justify-content:space-between;position:sticky;top:0;background:#051610;padding:8px 12px;z-index:2')
  const close = () => { window.removeEventListener('keydown', capture, true); root.remove() }
  const status = element('span', 'Changes save automatically', 'color:#ffc76a;font-size:12px')
  top.append(element('strong', 'PILOT SETTINGS'), status, button('DONE', close))
  const grid = element('div', '', 'display:grid;grid-template-columns:repeat(auto-fit,minmax(260px,1fr));gap:12px 30px;margin:20px auto')
  body.append(top, grid)
  grid.append(aiDifficultyControl())
  const preview = element('div', '◆ BLUE   ◇ RED     250 KT    +05°    5,000 FT', 'text-align:center;color:#50ff87;font-weight:bold;padding:24px 0;background:linear-gradient(110deg,#b0cbdb 0%,#df8649 50%,#314943 85%)')
  const update = () => {
    preview.style.fontSize = p.hud * 0.15 + 'px'
    preview.style.textShadow = p.outline ? '0 1px 3px black, 0 0 3px black' : ''
    persist()
  }
  for (const [key, label] of [['hud','HUD size'],['engine','Engines'],['radio','Radio'],['warnings','Warnings'],['gust','Crosswind gusts'],
    ['motion','Head motion'],['vibration','Vibration']] as const) {
    const row = element('label', '', 'display:flex;justify-content:space-between;align-items:center')
    const range = element('input')
    range.type = 'range'
    range.min = key === 'hud' ? '85' : '0'
    range.max = key === 'hud' ? '135' : key === 'gust' ? '12' : '100'
    range.value = String(p[key])
    range.style.accentColor = '#4ae987'
    const value = element('span')
    const refresh = () => { value.textContent = label + '  ' + p[key] + (key === 'gust' ? ' m/s' : '%') }
    range.oninput = () => { p[key] = Number(range.value); refresh(); update() }
    refresh()
    row.append(value, range)
    grid.append(row)
  }
  for (const [key, label] of [['outline','Dark HUD outline'],['captions','Warning captions'],['crew','Ground crew radio'],['checklist','Preflight checklist (solo)'],
    ['speedFov','Speed-sensitive field of view'],['guidance','Approach guidance'],['flareCue','Flare prompt'],
    ['rollArrest','Arrest roll on stick release'],
    ['wheelThrottle','Mouse wheel adjusts throttle (1% steps)'],['energy','Speed and energy trends'],['stabilize','Head stabilization'],['pilotBody','Pilot body'],
    ['canopy','Canopy effects'],['reducedMotion','Reduced motion']] as const) {
    const row = element('label')
    const check = element('input')
    check.type = 'checkbox'
    check.checked = p[key]
    check.onchange = () => { p[key] = check.checked; update() }
    row.append(check, ' ' + label)
    grid.append(row)
  }
  for (const [key, label, choices] of [
    ['chase', 'Chase view', ['Close', 'Standard', 'Wide']],
    ['approach', 'Solo Free Flight start', ['Cruise', ...FIELDS.map(field => field.name), CARRIER.name]],
  ] as const) {
    const row = element('label', label, 'display:flex;justify-content:space-between;align-items:center')
    const select = element('select', '', 'background:#09241b;color:#afffc7;border:1px solid #358263;padding:5px')
    for (const choice of choices) select.add(new Option(choice, choice))
    select.value = p[key]
    select.onchange = () => { p[key] = select.value; update() }
    row.append(select)
    grid.append(row)
  }
  body.append(element('p', 'Choose an airport to start 6 km from its runway with gear and flaps down. Carrier starts an F/A-18C or E on final to the ship; other aircraft start at cruise. In flight, press Home to cycle tower requests and End to transmit.'))
  body.append(flightSetup(), preview, element('h3', 'KEYBOARD'), element('p', 'Select a command and press a key. Esc cancels. Tab, I, N and system shortcuts are reserved. Hold Precision for 35% stick travel. Hold Precision and tap throttle up or down for a 1% step.'))
  const history: (typeof p.keys)[] = []
  let pending: Action | null = null
  const keys = element('div', '', 'margin:16px 0')
  const draw = () => {
    keys.replaceChildren(renderControlsReference(a => {
      const key = button(a === pending ? 'PRESS KEY' : keyLabel(p.keys[a]), () => {
        pending = a
        status.textContent = 'Listening for ' + actionName(a)
        draw()
      })
      key.title = p.keys[a]
      return key
    }))
  }
  const commit = (next: typeof p.keys) => {
    Object.assign(p.keys, next)
    pending = null
    status.textContent = 'Saved'
    persist()
    draw()
  }
  function capture(e: KeyboardEvent): void {
    if (!pending && e.code !== 'Escape') return
    e.stopImmediatePropagation()
    e.preventDefault()
    if (e.repeat) return
    if (e.code === 'Escape') {
      if (!pending) return close()
      pending = null
      status.textContent = 'Cancelled'
      return draw()
    }
    if (!pending) return
    if (!validKey(e.code)) { status.textContent = 'Reserved key. Try another.'; return }
    const conflict = actions.find(a => a !== pending && p.keys[a] === e.code)
    if (conflict) { status.textContent = 'Already used by ' + actionName(conflict); return }
    rememberLabel(e)
    history.push({ ...p.keys })
    commit({ ...p.keys, [pending]: e.code })
  }
  body.append(button('UNDO', () => { const prior = history.pop(); if (prior) commit(prior) }),
    button('RESET KEYS', () => { history.push({ ...p.keys }); commit(defaults) }), keys)
  window.addEventListener('keydown', capture, true)
  draw()
  update()
  void readLayout().then(draw)
}

