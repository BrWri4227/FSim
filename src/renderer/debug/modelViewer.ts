import * as THREE from 'three'
import { viewScale } from '../camera/ExternalCamera'
import { buildStoreMesh, createPlaceholderAircraftMesh, createNozzlePoints, getGroundClearance, setFlapsVisible, setGearAnimT, setGearVisible } from '../scene/PlaceholderMeshes'
import { GunDoor } from '../scene/GunPorts'
import { WeaponBayRig } from '../scene/WeaponBays'
import { weaponBaysOf } from '../data/weaponBays'
import { AfterburnerEffect } from '../scene/AfterburnerEffect'
import { getAfterburnerProfile } from '../data/afterburnerProfiles'
import { getAircraftById } from '../data/aircraft/catalog'
import { createControlSurfaceRig, updateControlSurfaceRig, type ControlSurfaceRig } from '../scene/ControlSurfaces'
import { AIRCRAFT_IDS } from '../../shared/registry/ids'
import { preloadJetAssets } from '../aircraftmodels/core/JetAssets'
import { preloadMunitionAssets } from '../weapons/munitions/Munitions'
import { fuelTankFor } from '../data/weapons/fuelTanks'
import { stationStore } from '../data/weapons/stationLoadout'

await Promise.all([preloadJetAssets('/models/'), preloadMunitionAssets('/models/')])

/**
 * Dev-only aircraft model viewer (renderer dev server: /debug/model-viewer.html?id=f16c).
 * Four viewports — top, side, front (orthographic, 1 grid square = 1 m) and a
 * 3/4 perspective — for checking the procedural exteriors against 3-view drawings.
 * The aircraft list is the shared registry, in roster order.
 */

const params = new URLSearchParams(location.search)
const select = document.getElementById('id') as HTMLSelectElement
const gearBox = document.getElementById('gear') as HTMLInputElement
const flapsBox = document.getElementById('flaps') as HTMLInputElement
const brakeBox = document.getElementById('brake') as HTMLInputElement
const spinBox = document.getElementById('spin') as HTMLInputElement
const exerciseBox = document.getElementById('exercise') as HTMLInputElement
const storesBox = document.getElementById('stores') as HTMLInputElement
const gearTSlider = document.getElementById('gearT') as HTMLInputElement
const cycleGearBox = document.getElementById('cycleGear') as HTMLInputElement
gearTSlider.value = params.get('gearT') ?? '1'
cycleGearBox.checked = params.get('cycle') === '1'
const info = document.getElementById('info') as HTMLSpanElement
for (const id of AIRCRAFT_IDS) select.add(new Option(id, id))
select.value = params.get('id') ?? 'f16c'
gearBox.checked = params.get('gear') !== '0'
storesBox.checked = params.get('stores') === '1'
brakeBox.checked = params.get('brake') === '1'

const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true })
renderer.setPixelRatio(window.devicePixelRatio)
renderer.shadowMap.enabled = true
renderer.toneMapping = THREE.ACESFilmicToneMapping
document.body.appendChild(renderer.domElement)

const scene = new THREE.Scene()
scene.background = new THREE.Color(0xc9ced2)
scene.add(new THREE.HemisphereLight(0xdfe8f0, 0x50555a, 1.4))
const sun = new THREE.DirectionalLight(0xffffff, 2.2)
sun.position.set(12, 20, 8)
sun.castShadow = true
sun.shadow.mapSize.set(2048, 2048)
Object.assign(sun.shadow.camera, { left: -15, right: 15, top: 15, bottom: -15 })
scene.add(sun)
const fill = new THREE.DirectionalLight(0xe8eef5, 1.3)
fill.position.set(-14, 6, -10)
scene.add(fill)
const grid = new THREE.GridHelper(40, 40, 0x7a8288, 0x9aa1a6)
scene.add(grid)

let model: THREE.Group | null = null
let rig: ControlSurfaceRig = { panels: [], nozzles: [] }
/** ?throttle=1 lights the engines. */
let flames: AfterburnerEffect[] = []
/** ?gun=1 holds the gun door open. */
let gunDoor: GunDoor | null = null
function load(): void {
  if (model) scene.remove(model)
  const id = select.value
  model = createPlaceholderAircraftMesh(id, 'USA')
  setGearVisible(model, gearBox.checked)
  setFlapsVisible(model, flapsBox.checked)
  rig = createControlSurfaceRig(model)
  gunDoor = new GunDoor(model)
  // ?bays=1 opens every weapon bay (0..1 for part way).
  new WeaponBayRig(model).pose(weaponBaysOf(id).map(() => Number(params.get('bays') ?? 0)))
  for (const f of flames) f.dispose()
  flames = params.get('throttle') ? createNozzlePoints(model).map((n, i) => new AfterburnerEffect(n, getAfterburnerProfile(id), i * 1.7)) : []
  model.position.y = getGroundClearance(id, gearBox.checked)
  if (storesBox.checked) {
    // Fill every station (fuel tanks where allowed), placed exactly as Aircraft does.
    for (const hp of getAircraftById(id)?.hardpoints ?? []) {
      const category = hp.compatibleTypes.includes('FUEL_TANK') ? 'FUEL_TANK' : hp.compatibleTypes[0]!
      // ?W3=mk82*3 hangs a particular load on a station.
      const spec = getAircraftById(id)!, asked = params.get(hp.id)
      const load = asked ? stationStore(spec, hp.id, asked).store : undefined
      const store = load ? buildStoreMesh(load.category, hp.pylonM, load.weaponId, load.mount?.capacity) : asked === 'none' ? null : buildStoreMesh(category, hp.pylonM, category === 'FUEL_TANK' ? fuelTankFor(spec.nation).id : undefined)
      if (!store) continue
      const [nx, ny, nz] = hp.posBodyM
      store.position.set(nx, -nz, ny)
      model.add(store)
    }
  }
  scene.add(model)
  const box = new THREE.Box3().setFromObject(model)
  const size = box.getSize(new THREE.Vector3())
  let meshes = 0
  model.traverse(o => { if (o instanceof THREE.Mesh) meshes++ })
  info.textContent = `length ${size.z.toFixed(2)} m · span ${size.x.toFixed(2)} m · height ${size.y.toFixed(2)} m · ${meshes} meshes · ${createNozzlePoints(model).length} nozzle(s)`
  params.set('id', id)
  if (gearBox.checked) params.delete('gear'); else params.set('gear', '0')
  if (storesBox.checked) params.set('stores', '1'); else params.delete('stores')
  history.replaceState(null, '', `?${params.toString()}`)
}
select.onchange = gearBox.onchange = storesBox.onchange = load
// Flaps only change the rig command, so they run out at flap speed instead of the model reloading.
flapsBox.onchange = () => { if (model) setFlapsVisible(model, flapsBox.checked) }
load()

const ortho = (eye: THREE.Vector3, up: THREE.Vector3) => {
  const cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 200)
  cam.position.copy(eye)
  cam.up.copy(up)
  cam.lookAt(0, eye.y === 60 ? 0 : 2, 0)
  return cam
}
const views = [
  { cam: ortho(new THREE.Vector3(0, 60, 0), new THREE.Vector3(0, 0, -1)), label: 'top' },
  { cam: ortho(new THREE.Vector3(-60, 2, 0), new THREE.Vector3(0, 1, 0)), label: 'side' },
  { cam: ortho(new THREE.Vector3(0, 2, -60), new THREE.Vector3(0, 1, 0)), label: 'front' },
  { cam: new THREE.PerspectiveCamera(32, 1, 0.1, 400), label: '3/4' },
]

let lastT = performance.now() / 1000
/** Stick sweep when "exercise controls" is on; otherwise ?pitch=&roll=&yaw=&aoa= (static). */
function driveControls(t: number): void {
  const dt = Math.min(0.1, t - lastT)
  lastT = t
  const num = (k: string, d = 0) => Number(params.get(k) ?? d)
  const ex = exerciseBox.checked
  updateControlSurfaceRig(rig, {
    pitch: ex ? Math.sin(t * 1.3) : num('pitch'),
    roll: ex ? Math.sin(t * 0.9 + 1) : num('roll'),
    yaw: ex ? Math.sin(t * 0.7 + 2) : num('yaw'),
    flaps: flapsBox.checked ? 2 : 0,
    alphaDeg: ex ? 10 + 10 * Math.sin(t * 0.5) : num('aoa', 2),
    speedBrake: brakeBox.checked,
    gearDown: gearBox.checked,
  }, !ex && (params.get('pitch') || params.get('roll') || params.get('yaw') || params.get('aoa')) ? 10 : dt)
}

function frame(): void {
  const w = window.innerWidth, h = window.innerHeight - 30
  renderer.setSize(window.innerWidth, window.innerHeight)
  renderer.setScissorTest(true)
  const t = performance.now() / 1000
  driveControls(t)
  for (const f of flames) f.update(Number(params.get('throttle')), getAircraftById(select.value)?.engine.afterburnerThrottleMin ?? 1, 1 / 60)
  gunDoor?.update(params.get('gun') === '1', 1 / 60)
  // Gear travel: slider, or a slow down/up cycle. Same pose function the sim uses.
  if (model && gearBox.checked) {
    const gt = cycleGearBox.checked ? 0.5 - 0.5 * Math.cos(t * 0.8) : Number(gearTSlider.value)
    setGearAnimT(model, gt)
  }
  const persp = views[3]!.cam as THREE.PerspectiveCamera
  const az = spinBox.checked ? t * 0.4 : Number(params.get('az') ?? -2.3)
  const dist = Number(params.get('dist') ?? (params.get('view') ? 24 : 30) * viewScale(getAircraftById(select.value) ?? undefined))
  // ?el=-0.2 looks up at the belly from below.
  const el = Number(params.get('el') ?? 0.3)
  persp.position.set(Math.sin(az) * dist, dist * el, Math.cos(az) * dist + Number(params.get('lookZ') ?? 0))
  persp.lookAt(0, Number(params.get('lookY') ?? (el < 0 ? 0 : 1.5)), Number(params.get('lookZ') ?? 0))
  const only = params.get('view') // top | side | front | 3/4 → single full-window view
  const half = (only ? 10.5 : 12) * viewScale(getAircraftById(select.value) ?? undefined)
  views.forEach((v, i) => {
    if (only && v.label !== only) return
    const vx = only ? 0 : (i % 2) * (w / 2), vy = only ? 0 : (i < 2 ? h / 2 : 0)
    const vw = only ? w : w / 2, vh = only ? h : h / 2
    renderer.setViewport(vx, vy, vw, vh)
    renderer.setScissor(vx, vy, vw, vh)
    const aspect = vw / vh
    if (v.cam instanceof THREE.OrthographicCamera) {
      Object.assign(v.cam, { left: -half * aspect, right: half * aspect, top: half, bottom: -half })
      v.cam.updateProjectionMatrix()
    } else {
      v.cam.aspect = aspect
      v.cam.updateProjectionMatrix()
    }
    grid.visible = v.label === 'top' || v.label === '3/4'
    renderer.render(scene, v.cam)
  })
  requestAnimationFrame(frame)
}
frame()
