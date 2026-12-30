import { plan } from '../mission/Excursion'
import { nearestField } from '../scene/Fields'
import { FieldScenery } from '../scene/FieldScenery'
import * as THREE from 'three'
import { frameIndexAt, marksWithin, type ReplayFrame, type ReplayMark, type ReplayMarkKind } from '../mission/Replay'
import { CockpitCamera } from '../camera/CockpitCamera'
import { ExternalCamera } from '../camera/ExternalCamera'
import type { ViewedJet } from '../camera/ViewedJet'
import { SceneManager } from '../scene/SceneManager'
import type { AircraftState } from '../types/aircraft'
import { getAircraftById } from '../data/aircraft/catalog'
import { createNozzlePoints, createPlaceholderAircraftMesh, setGearAnimT } from '../scene/PlaceholderMeshes'
import { MESH_BIAS_QUAT, nedQuatToThree, nedToThree } from '../utils/MathUtils'
import { damageViewFromParts, engineForNozzle, foldWingtipsIntoWings, setLostPartsVisible } from '../scene/DamageVisuals'
import { disposeTrailFields, getTrailFields, layDamageSmoke, PathEmitter, stepTrailFields } from '../scene/TrailSmoke'
import { button, element, panel } from './PilotOptions'
import { ReplayWeapons } from './ReplayWeapons'
import type { ReplayShots } from '../mission/ReplayShots'

/** Colour of each bookmark kind on the timeline. */
export const MARK_COLORS: Record<ReplayMarkKind, string> = {
  'hit-taken': '#ff5a4a',
  'hit-dealt': '#ffd34a',
  'near-miss': '#6fd6ff',
  kill: '#ffffff',
  impact: '#ff9a3c',
}
/** Jumping to a bookmark starts this long before it, so the lead-up is seen. */
const MARK_PREROLL_SEC = 2
/** Frames are three simulation steps apart. */
const END_SLACK_SEC = 0.06

export interface ReplayViewOptions {
  /** Events to bookmark on the timeline. */
  marks?: readonly ReplayMark[]
  /** Missile and gun paths, and where they hit. */
  shots?: ReplayShots
  /** Open paused at this sim time (seconds) instead of the start. */
  startTime?: number
}

export function viewReplay(frames: ReplayFrame[], onClose?: () => void, options: ReplayViewOptions = {}): void {
  const first = frames[0]
  if (!first) return
  const marks = marksWithin(frames, options.marks ?? [])
  const root = panel()
  root.style.padding = '0'
  root.style.overflow = 'hidden'
  const canvas = element('canvas', '', 'display:block')
  const bar = element('div', '', 'position:absolute;bottom:18px;left:5%;width:90%;background:#041310ed;padding:14px;box-sizing:border-box;text-align:center')
  const data = element('div', '', 'font-weight:bold;margin:4px 0 10px;white-space:pre-wrap')
  const rail = element('input', '', 'display:block;width:100%;accent-color:#51fa98;margin:0 auto 8px')
  rail.type = 'range'
  rail.min = '0'
  rail.max = String(frames.length - 1)
  rail.step = '0.01'
  rail.value = '0'
  // Bookmarks sit in a strip just above the rail, at the frame they happened.
  const strip = element('div', '', 'position:relative;height:16px;margin:4px 8px 0')
  const span = Math.max(1, frames.length - 1)
  const jumpTo = (time: number): void => {
    rail.value = String(frameIndexAt(frames, time - MARK_PREROLL_SEC))
    playing = true
  }
  for (const m of marks) {
    const tick = element('div', '', `position:absolute;top:0;width:6px;height:14px;margin-left:-3px;cursor:pointer;` +
      `background:${MARK_COLORS[m.kind]};border-radius:2px;box-shadow:0 0 3px #000`)
    tick.style.left = (frameIndexAt(frames, m.time) / span * 100) + '%'
    tick.title = markText(m, first.time)
    tick.onclick = () => jumpTo(m.time)
    strip.append(tick)
  }
  const nearestMark = (dir: 1 | -1): ReplayMark | undefined => {
    const now = frames[Math.floor(+rail.value)]!.time + MARK_PREROLL_SEC
    return dir > 0
      ? marks.find(m => m.time > now + 0.25)
      : [...marks].reverse().find(m => m.time < now - 0.25)
  }
  const cue = element('div', '⌖', 'position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);color:#68ff94;font:38px monospace;text-shadow:0 2px 4px black')
  root.append(canvas, cue, bar)
  const review = element('canvas', '', 'position:absolute;inset:0;width:100%;height:100%;pointer-events:none')
  root.insertBefore(review, bar)
  const trace = element('canvas', '', 'width:100%;height:26px;display:block')
  trace.width = 1200
  trace.height = 52
  trace.title = 'Aim error magnitude over time'
  const pen = trace.getContext('2d')
  if (pen) {
    const peak = frames.reduce((max, f) => f.aim ? Math.max(max, Math.hypot(f.aim.horizontal, f.aim.vertical)) : max, 1)
    pen.strokeStyle = '#ffc763'
    pen.lineWidth = 2
    pen.beginPath()
    let previous: string | undefined
    frames.forEach((f, i) => {
      if (f.aim) {
        const x = i / span * (trace.width - 1)
        const y = 50 - 48 * Math.hypot(f.aim.horizontal, f.aim.vertical) / peak
        if (previous === f.aim.target) pen.lineTo(x, y)
        else pen.moveTo(x, y)
      }
      previous = f.aim?.target
    })
    pen.stroke()
  }
  let showAim = true
  const toggle = button('AIM OVERLAY ON', () => {
    showAim = !showAim
    toggle.textContent = showAim ? 'AIM OVERLAY ON' : 'AIM OVERLAY OFF'
    toggle.setAttribute('aria-pressed', String(showAim))
  })
  toggle.setAttribute('aria-pressed', 'true')
  const world = new SceneManager(canvas, first.light, 'LOW')
  const scenery = new FieldScenery(world.scene, first.light)
  const camera = world.camera
  const jet = createPlaceholderAircraftMesh(first.aircraft, getAircraftById(first.aircraft)?.nation ?? 'USA')
  world.scene.add(jet)
  foldWingtipsIntoWings(jet)
  const weapons = new ReplayWeapons(world.scene, options.shots, first.time, frames.at(-1)!.time)
  const weaponToggle = button('WEAPON PATHS ON', () => {
    weapons.shown = !weapons.shown
    weaponToggle.textContent = weapons.shown ? 'WEAPON PATHS ON' : 'WEAPON PATHS OFF'
    weaponToggle.setAttribute('aria-pressed', String(weapons.shown))
  })
  weaponToggle.setAttribute('aria-pressed', 'true')
  const trail = new THREE.Line(new THREE.BufferGeometry().setFromPoints(frames.map(f => nedToThree(f.position))),
    new THREE.LineBasicMaterial({ color: 0x44ffbb }))
  world.scene.add(trail)
  // Damage as it was at each moment: parts gone, engines smoking or burning.
  const nozzles = createNozzlePoints(jet)
  const smokeFields = getTrailFields(world.scene)
  const smokeEmitters = nozzles.map(() => new PathEmitter())
  const nozzleWorld = new THREE.Vector3()
  let shownDamage = -1
  let view = 'CHASE'
  // The flight's own cameras: right-drag looks around, the wheel moves the chase view in and out.
  const chase = new ExternalCamera(root)
  const cockpit = new CockpitCamera(root)
  const setView = (name: string): void => {
    view = name
    chase.setActive(name === 'CHASE')
    cockpit.setActive(name === 'COCKPIT')
  }
  setView(view)
  // A flight paused behind the replay has cameras too, and must not turn with these.
  for (const type of ['mousedown', 'wheel']) root.addEventListener(type, e => e.stopPropagation())
  root.oncontextmenu = e => e.preventDefault()
  const jetSpec = getAircraftById(first.aircraft) ?? { pilotEyePointM: [0, 0, 0] as [number, number, number], cockpitFovDeg: 65 }
  let playing = options.startTime === undefined
  if (options.startTime !== undefined) rail.value = String(frameIndexAt(frames, options.startTime - MARK_PREROLL_SEC))
  let last = performance.now()
  let raf = 0
  const play = button('PAUSE', () => {
    if (+rail.value >= frames.length - 1) rail.value = '0'
    playing = !playing
  })
  rail.oninput = () => { playing = false }
  const close = () => {
    cancelAnimationFrame(raf)
    window.removeEventListener('keydown', escape, true)
    chase.dispose()
    cockpit.dispose()
    world.scene.remove(jet, trail)
    weapons.dispose()
    disposeTrailFields(world.scene)
    trail.geometry.dispose()
    trail.material.dispose()
    scenery.dispose()
    world.dispose()
    world.renderer.forceContextLoss()
    root.remove()
    onClose?.()
  }
  function escape(e: KeyboardEvent): void {
    e.stopImmediatePropagation()
    if (e.code === 'Escape') close()
    else if (e.code === 'Tab') {
      e.preventDefault()
      setView(view === 'CHASE' ? 'COCKPIT' : 'CHASE')
    }
  }
  window.addEventListener('keydown', escape, true)
  const markButtons = marks.length > 0
    ? [button('◀ MARK', () => { const m = nearestMark(-1); if (m) jumpTo(m.time) }),
       button('MARK ▶', () => { const m = nearestMark(1); if (m) jumpTo(m.time) })]
    : []
  bar.append(data, ...(frames.some(f => f.aim) ? [trace, toggle] : []), ...(marks.length > 0 ? [strip] : []), rail, play, ...markButtons,
    ...(weapons.empty ? [] : [weaponToggle]),
    ...['COCKPIT', 'CHASE', 'RUNWAY'].map(name => button(name, () => setView(name))), button('CLOSE', close),
    element('div', 'Right drag to look around · Scroll to zoom in chase view · Tab for cockpit or chase', 'margin-top:8px;font-size:11px;color:#88bb88'))
  function draw(now: number): void {
    const wasPlaying = playing
    const elapsedSec = Math.min(0.1, Math.max(0, now - last) / 1000)
    if (playing) {
      const idx = Math.floor(+rail.value)
      const interval = (frames[idx + 1]?.time ?? frames[idx]!.time + 0.05) - frames[idx]!.time
      rail.value = String(+rail.value + Math.max(0, now - last) / (1000 * Math.max(0.01, interval)))
    }
    last = now
    if (+rail.value >= frames.length - 1) playing = false
    play.textContent = playing ? 'PAUSE' : 'PLAY'
    const i = Math.floor(+rail.value)
    const a = frames[i]!, b = frames[i + 1] ?? a
    const t = +rail.value - i
    const shown = poseBetween(a, b, t)
    const q = nedQuatToThree(shown.attitudeQuat)
    jet.position.copy(nedToThree(shown.positionNED))
    jet.quaternion.copy(q).multiply(MESH_BIAS_QUAT)
    setGearAnimT(jet, a.gear)
    const mask = a.damage ?? 0
    const damage = damageViewFromParts(mask)
    if (mask !== shownDamage) {
      shownDamage = mask
      setLostPartsVisible(jet, damage.lost)
    }
    jet.updateMatrixWorld(true)
    const dtFrame = (b.time - a.time) || 0.05
    const vx = (b.position[1] - a.position[1]) / dtFrame
    const vy = -(b.position[2] - a.position[2]) / dtFrame
    const vz = -(b.position[0] - a.position[0]) / dtFrame
    for (let n = 0; n < nozzles.length; n++) {
      const eng = engineForNozzle(damage, n, nozzles.length)
      if (eng.smoke <= 0 || !wasPlaying) { smokeEmitters[n]!.reset(); continue }
      nozzles[n]!.getWorldPosition(nozzleWorld)
      layDamageSmoke(smokeFields, smokeEmitters[n]!, nozzleWorld.x, nozzleWorld.y, nozzleWorld.z, vx, vy, vz, eng.smoke, eng.burning)
    }
    stepTrailFields(world.scene, wasPlaying ? elapsedSec : 0)
    jet.visible = trail.visible = view !== 'COCKPIT'
    const viewed: ViewedJet = { spec: jetSpec, state: shown }
    if (view === 'COCKPIT') cockpit.update(camera, viewed, elapsedSec)
    else if (view === 'CHASE') chase.update(camera, viewed, elapsedSec)
    else {
      const field = nearestField(a.position[0], a.position[1])
      camera.position.set(field.east + 110, field.elevation + 32,
        -field.north + Math.sign(frames[frames.length - 1]!.position[0] - first!.position[0] || 1) * (field.half - 310))
      camera.fov = THREE.MathUtils.clamp(4500 / camera.position.distanceTo(jet.position), 1, 55)
      camera.near = 0.5
      camera.up.set(0, 1, 0)
      camera.lookAt(jet.position)
      camera.updateProjectionMatrix()
    }
    // The last frame can be a few steps before the hit that ended the flight.
    const time = a.time + t * dtFrame + (+rail.value >= frames.length - 1 ? END_SLACK_SEC : 0)
    weapons.update(time)
    scenery.update(a.time)
    world.updateSky(camera, wasPlaying ? elapsedSec : 0)
    world.render(camera)
    // The boresight cross stays on the nose while the pilot looks around.
    const nose = new THREE.Vector3(0, 0, -1000).applyQuaternion(q).add(camera.position).project(camera)
    cue.style.display = view === 'COCKPIT' && Math.abs(nose.z) <= 1 ? '' : 'none'
    cue.style.left = (nose.x + 1) * 50 + '%'
    cue.style.top = (1 - nose.y) * 50 + '%'
    if (review.width !== review.clientWidth) review.width = review.clientWidth
    if (review.height !== review.clientHeight) review.height = review.clientHeight
    const ink = review.getContext('2d')
    if (ink) {
      const { width, height } = review
      ink.clearRect(0, 0, width, height)
      weapons.drawHits(ink, camera, time, width, height)
      if (showAim && a.aim) {
        ink.fillStyle = '#ffc763'
        ink.font = 'bold 15px monospace'
        ink.fillText('AIM OFFSET   R ' + a.aim.horizontal.toFixed(1) + '°   UP ' + a.aim.vertical.toFixed(1) + '°', 18, 32)
      }
    }
    data.textContent = view + '    ' + (a.time - first!.time).toFixed(1) + ' s    ' +
      (plan.units === 'Metric'
        ? Math.round(a.knots * 1.852) + ' KM/H    ' + Math.round(-a.position[2]) + ' M    '
        : Math.round(a.knots) + ' KT    ' + Math.round(-a.position[2] * 3.28084) + ' FT    ') +
      a.g.toFixed(1) + ' G    ' +
      'Pitch ' + a.pitch.toFixed(2) + '   Roll ' + a.roll.toFixed(2) + '   Yaw ' + a.yaw.toFixed(2) +
      '   Power ' + Math.round(a.throttle * 100) + '%'
    const current = marks.find(m => Math.abs(m.time - a.time) <= 1.5)
    if (current) data.textContent += '\n' + markText(current, first!.time)
    raf = requestAnimationFrame(draw)
  }
  raf = requestAnimationFrame(draw)
}


/** The jet's pose `t` (0..1) of the way from one frame to the next. */
export function poseBetween(a: ReplayFrame, b: ReplayFrame, t: number): Pick<AircraftState, 'positionNED' | 'attitudeQuat'> {
  const [aw, ax, ay, az] = a.orientation, [bw, bx, by, bz] = b.orientation
  const q = new THREE.Quaternion(ax, ay, az, aw).slerp(new THREE.Quaternion(bx, by, bz, bw), t)
  const at = (i: 0 | 1 | 2): number => a.position[i] + (b.position[i] - a.position[i]) * t
  return { positionNED: [at(0), at(1), at(2)], attitudeQuat: [q.w, q.x, q.y, q.z] }
}

/** One bookmark as a line of text: when, what, and how many. */
export function markText(m: ReplayMark, startTime: number): string {
  const t = (m.time - startTime).toFixed(1) + ' s'
  const times = m.count > 1 ? '  ×' + m.count : ''
  return t + '  ' + m.label + times
}
