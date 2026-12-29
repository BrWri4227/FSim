import * as THREE from 'three'
import { SceneManager } from '../scene/SceneManager'
import { TIME_OF_DAY_PRESETS, type TimeOfDayPreset } from '../scene/TimeOfDay'
import { sampleTerrainHeightM } from '../scene/Terrain'
import { FieldScenery } from '../scene/FieldScenery'

/**
 * Dev-only environment viewer (renderer dev server: /debug/env-viewer.html).
 * Builds the real SceneManager (terrain, trees, sky, lighting, haze) with a
 * free-fly camera, for judging scenery without flying a mission.
 *
 * URL: ?view=<preset>&tod=DAY|DAWN|DUSK|NIGHT, or ?x=&y=&z=&yaw=&pitch= (three.js
 * world: +x east, +y up, +z south; yaw 0 looks north, degrees).
 */

interface ViewPreset { label: string; x: number; z: number; agl: number; yaw: number; pitch: number }

const VIEWS: Record<string, ViewPreset> = {
  runway:    { label: 'Runway threshold', x: -60,   z: 2700,   agl: 6,    yaw: 0,   pitch: -2 },
  approach:  { label: 'Final approach',   x: 400,   z: 3600,   agl: 130,  yaw: -10, pitch: -6 },
  farmland:  { label: 'Farmland 1.7 km',  x: -4000, z: 6000,   agl: 1700, yaw: 170, pitch: -5 },
  forest:    { label: 'Forest low level', x: 2000,  z: 30000,  agl: 60,   yaw: 240, pitch: -8 },
  mountains: { label: 'Mountain range',   x: 2000,  z: 30000,  agl: 520,  yaw: 180, pitch: -4 },
  coast:     { label: 'Coastline',        x: 37000, z: -29500, agl: 80,   yaw: 20,  pitch: -6 },
  bridge:    { label: 'Lake Bridge',      x: 16250, z: -13650, agl: 130,  yaw: 62,  pitch: -4 },
  dam:       { label: 'South Dam',        x: 16950, z: -13250, agl: 95,   yaw: 145, pitch: -5 },
  rig:       { label: 'Ocean Platform',   x: 42790, z: -38800, agl: 130,  yaw: 48,  pitch: -12 },
  tower:     { label: 'Tower and ops',    x: 505,   z: 330,    agl: 28,   yaw: 125, pitch: -6 },
  hangars:   { label: 'Hangars',          x: 450,   z: -20,    agl: 22,   yaw: 65,  pitch: -5 },
  satellite: { label: 'Cape Coast',       x: 33560, z: -30800, agl: 35,   yaw: 55,  pitch: -9 },
  cruise:    { label: 'Cruise 6 km',      x: 0,     z: 0,      agl: 6000, yaw: 20,  pitch: -18 },
}

const params = new URLSearchParams(location.search)
const canvas = document.getElementById('c') as HTMLCanvasElement
const viewSel = document.getElementById('view') as HTMLSelectElement
const todSel = document.getElementById('tod') as HTMLSelectElement
const info = document.getElementById('info') as HTMLSpanElement

for (const [k, v] of Object.entries(VIEWS)) viewSel.add(new Option(v.label, k))
for (const t of TIME_OF_DAY_PRESETS) todSel.add(new Option(t, t))

const tod = (params.get('tod') ?? 'DAY') as TimeOfDayPreset
todSel.value = tod
const sm = new SceneManager(canvas, tod, 'HIGH')
let fields = new FieldScenery(sm.scene, tod)
const cam = sm.camera
let yaw = 0
let pitch = 0

function groundY(x: number, z: number): number {
  return Math.max(3, sampleTerrainHeightM(-z, x))
}

function applyView(key: string): void {
  const v = VIEWS[key] ?? VIEWS.runway!
  viewSel.value = key in VIEWS ? key : 'runway'
  cam.position.set(v.x, groundY(v.x, v.z) + v.agl, v.z)
  yaw = v.yaw
  pitch = v.pitch
}

if (params.has('x')) {
  const x = Number(params.get('x')), z = Number(params.get('z') ?? 0)
  cam.position.set(x, Number(params.get('y') ?? groundY(x, z) + 300), z)
  yaw = Number(params.get('yaw') ?? 0)
  pitch = Number(params.get('pitch') ?? 0)
} else {
  applyView(params.get('view') ?? 'runway')
}

viewSel.onchange = () => applyView(viewSel.value)
todSel.onchange = () => {
  const preset = todSel.value as TimeOfDayPreset
  sm.applyTimeOfDay(preset)
  fields.dispose()
  fields = new FieldScenery(sm.scene, preset)
}

const keys = new Set<string>()
addEventListener('keydown', e => keys.add(e.code))
addEventListener('keyup', e => keys.delete(e.code))
let dragging = false
canvas.addEventListener('pointerdown', () => { dragging = true })
addEventListener('pointerup', () => { dragging = false })
addEventListener('pointermove', e => {
  if (!dragging) return
  yaw += e.movementX * 0.15
  pitch = THREE.MathUtils.clamp(pitch - e.movementY * 0.15, -89, 89)
})

/** Exposed for automated screenshots. */
;(window as unknown as Record<string, unknown>).__envViewer = { THREE, sm, applyView, setCam: (x: number, y: number, z: number, yw: number, p: number) => { cam.position.set(x, y, z); yaw = yw; pitch = p } }

let last = performance.now()
let fps = 60
function frame(now: number): void {
  const dt = Math.min(0.1, (now - last) / 1000)
  last = now
  fps = fps * 0.95 + (1 / Math.max(1e-3, dt)) * 0.05
  cam.rotation.set(THREE.MathUtils.degToRad(pitch), THREE.MathUtils.degToRad(-yaw), 0, 'YXZ')
  const speed = (keys.has('ShiftLeft') ? 2500 : 250) * dt
  const fwd = new THREE.Vector3(0, 0, -1).applyQuaternion(cam.quaternion)
  const right = new THREE.Vector3(1, 0, 0).applyQuaternion(cam.quaternion)
  if (keys.has('KeyW')) cam.position.addScaledVector(fwd, speed)
  if (keys.has('KeyS')) cam.position.addScaledVector(fwd, -speed)
  if (keys.has('KeyD')) cam.position.addScaledVector(right, speed)
  if (keys.has('KeyA')) cam.position.addScaledVector(right, -speed)
  if (keys.has('KeyE')) cam.position.y += speed
  if (keys.has('KeyQ')) cam.position.y -= speed
  cam.updateMatrixWorld()

  fields.update(now / 1000)
  sm.updateSky(cam, dt)
  sm.updateSunFollow(cam.position)
  sm.render(cam)
  const p = cam.position
  info.textContent = `x ${p.x.toFixed(0)}  z ${p.z.toFixed(0)}  y ${p.y.toFixed(0)}  AGL ${(p.y - groundY(p.x, p.z)).toFixed(0)}  yaw ${yaw.toFixed(0)}  pitch ${pitch.toFixed(0)}  ${sm.renderer.info.render.calls} calls  ${(sm.renderer.info.render.triangles / 1e6).toFixed(2)}M tris  ${fps.toFixed(0)} fps`
  requestAnimationFrame(frame)
}
requestAnimationFrame(frame)
