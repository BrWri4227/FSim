import { plan } from '../mission/Excursion'
import { nearestField } from '../scene/Fields'
import { FieldScenery } from '../scene/FieldScenery'
import * as THREE from 'three'
import type { ReplayFrame } from '../mission/Replay'
import { SceneManager } from '../scene/SceneManager'
import { getAircraftById } from '../data/aircraft/catalog'
import { createPlaceholderAircraftMesh, setGearAnimT } from '../scene/PlaceholderMeshes'
import { MESH_BIAS_QUAT, nedQuatToThree, nedToThree } from '../utils/MathUtils'
import { button, element, panel } from './PilotOptions'

export function viewReplay(frames: ReplayFrame[], onClose?: () => void): void {
  const first = frames[0]
  if (!first) return
  const root = panel()
  root.style.padding = '0'
  root.style.overflow = 'hidden'
  const canvas = element('canvas', '', 'display:block')
  const bar = element('div', '', 'position:absolute;bottom:18px;left:5%;width:90%;background:#041310ed;padding:14px;box-sizing:border-box;text-align:center')
  const data = element('div', '', 'font-weight:bold;margin:4px 0 10px;white-space:pre-wrap')
  const rail = element('input', '', 'display:block;width:100%;accent-color:#51fa98;margin:8px auto')
  rail.type = 'range'
  rail.min = '0'
  rail.max = String(frames.length - 1)
  rail.step = '0.01'
  rail.value = '0'
  const cue = element('div', '⌖', 'position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);color:#68ff94;font:38px monospace;text-shadow:0 2px 4px black')
  root.append(canvas, cue, bar)
  const world = new SceneManager(canvas, first.light, 'LOW')
  const scenery = new FieldScenery(world.scene, first.light)
  const camera = world.camera
  const jet = createPlaceholderAircraftMesh(first.aircraft, getAircraftById(first.aircraft)?.nation ?? 'USA')
  world.scene.add(jet)
  const trail = new THREE.Line(new THREE.BufferGeometry().setFromPoints(frames.map(f => nedToThree(f.position))),
    new THREE.LineBasicMaterial({ color: 0x44ffbb }))
  world.scene.add(trail)
  let view = 'CHASE'
  let playing = true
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
    world.scene.remove(jet, trail)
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
  }
  window.addEventListener('keydown', escape, true)
  bar.append(data, rail, play, ...['COCKPIT', 'CHASE', 'RUNWAY'].map(name => button(name, () => { view = name })), button('CLOSE', close))
  function draw(now: number): void {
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
    const q = nedQuatToThree(a.orientation).slerp(nedQuatToThree(b.orientation), t)
    jet.position.copy(nedToThree(a.position)).lerp(nedToThree(b.position), t)
    jet.quaternion.copy(q).multiply(MESH_BIAS_QUAT)
    setGearAnimT(jet, a.gear)
    jet.visible = trail.visible = view !== 'COCKPIT'
    cue.hidden = jet.visible
    camera.fov = 65
    if (view === 'COCKPIT') {
      camera.position.copy(jet.position)
      camera.quaternion.copy(q)
    } else {
      if (view === 'CHASE') camera.position.set(0, 9, 32).applyQuaternion(q).add(jet.position)
      else {
        const field = nearestField(a.position[0], a.position[1])
        camera.position.set(field.east + 110, field.elevation + 32,
          -field.north + Math.sign(frames[frames.length - 1]!.position[0] - first!.position[0] || 1) * (field.half - 310))
        camera.fov = THREE.MathUtils.clamp(4500 / camera.position.distanceTo(jet.position), 1, 55)
      }
      camera.lookAt(jet.position)
    }
    camera.updateProjectionMatrix()
    scenery.update(a.time)
    world.updateSky(camera)
    world.render(camera)
    data.textContent = view + '    ' + (a.time - first!.time).toFixed(1) + ' s    ' +
      (plan.units === 'Metric'
        ? Math.round(a.knots * 1.852) + ' KM/H    ' + Math.round(-a.position[2]) + ' M    '
        : Math.round(a.knots) + ' KT    ' + Math.round(-a.position[2] * 3.28084) + ' FT    ') +
      a.g.toFixed(1) + ' G    ' +
      'Pitch ' + a.pitch.toFixed(2) + '   Roll ' + a.roll.toFixed(2) + '   Yaw ' + a.yaw.toFixed(2) +
      '   Power ' + Math.round(a.throttle * 100) + '%'
    raf = requestAnimationFrame(draw)
  }
  raf = requestAnimationFrame(draw)
}

