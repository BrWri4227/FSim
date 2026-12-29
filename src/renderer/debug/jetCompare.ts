import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { setSkyReflection } from '../aircraftmodels/core/SkyReflection'
import { preloadJetAssets } from '../aircraftmodels/core/JetAssets'
import { DETAILED_JETS, JET_SPECS, type DetailedJetId } from '../aircraftmodels/core/JetSpecs'
import { JET_VARIANTS, setJetVariant, type JetVariant } from '../aircraftmodels/core/jetVariant'
import { createControlSurfaceRig, updateControlSurfaceRig } from '../scene/ControlSurfaces'
import { applyDamageTint, createPlaceholderAircraftMesh, getGroundClearance, setGearAnimT } from '../scene/PlaceholderMeshes'
import { Sky } from '../scene/Sky'
import { getTimeOfDayConfig, TIME_OF_DAY_PRESETS, type TimeOfDayPreset } from '../scene/TimeOfDay'

/**
 * Dev-only: one jet's three versions side by side under the game's own sun, fill
 * lights and exposure (/debug/jet-compare.html?jet=f15c&show=all&angle=front&tod=DAY).
 * Drag any panel to orbit; all panels share one camera.
 */
interface Angle { eye: [number, number, number]; at: [number, number, number]; fov: number }
const params = new URLSearchParams(location.search)
const id = (DETAILED_JETS as string[]).includes(params.get('jet') ?? '') ? params.get('jet') as DetailedJetId : 'f16c'
const [seatUp, seatAft] = JET_SPECS[id].seat
const clear = getGroundClearance(id, true)
/** Longer jets are seen from proportionally further away. */
const LENGTH_M: Record<DetailedJetId, number> = { f16c: 15, f15c: 19.4, fa18c: 17.1, fa18e: 18.3, mig29: 17.3, su27: 21.9, su35: 21.9, f22: 18.9, f35a: 15.7, su57: 20.1, a10c: 16.3 }
const k = LENGTH_M[id] / 15
const headY = clear + 0.9 + seatUp, headZ = -3.3 + seatAft
const ANGLES: Record<string, Angle> = {
  front: { eye: [10.5 * k, 4.2 * k, -15 * k], at: [0, clear, -0.6], fov: 32 },
  rear: { eye: [8.5 * k, 4.6 * k, 15.5 * k], at: [0, clear, 1.2], fov: 32 },
  cockpit: { eye: [3.6, headY + 1.3, headZ - 4.3], at: [0, headY - 0.25, headZ], fov: 32 },
  side: { eye: [22 * k, 3, 0], at: [0, clear + 0.5, 0], fov: 40 },
  tail: { eye: [4.2, 3.6, 11.5 * k], at: [0, clear + 0.5, 7 * k], fov: 32 },
  top: { eye: [0.01, 24 * k, 0], at: [0, clear, 0], fov: 40 },
  below: { eye: [7 * k, -9 * k, -11 * k], at: [0, clear, 0], fov: 36 },
  chase: { eye: [9, 9, 32], at: [0, 2, 0], fov: 32 },
}
const LABELS: Record<JetVariant, string> = { current: 'A · Current', code: 'B · Code-only', blender: 'C · Blender detail' }

const el = <T extends HTMLElement>(id: string) => document.getElementById(id) as T
const show = el<HTMLSelectElement>('show'), angle = el<HTMLSelectElement>('angle'), tod = el<HTMLSelectElement>('tod')
const exercise = el<HTMLInputElement>('exercise'), gear = el<HTMLInputElement>('gear'), fire = el<HTMLInputElement>('fire')
const jetSel = el<HTMLSelectElement>('jet')
for (const j of DETAILED_JETS) jetSel.add(new Option(j, j))
jetSel.value = id
jetSel.onchange = () => { params.set('jet', jetSel.value); location.search = params.toString() }
for (const v of ['all', ...JET_VARIANTS]) show.add(new Option(v === 'all' ? 'all three' : LABELS[v as JetVariant], v))
for (const a of Object.keys(ANGLES)) angle.add(new Option(a, a))
for (const t of TIME_OF_DAY_PRESETS) tod.add(new Option(t, t))
show.value = params.get('show') ?? 'all'
angle.value = params.get('angle') ?? 'front'
tod.value = params.get('tod') ?? 'DAY'

const BAR = 40
const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true, logarithmicDepthBuffer: true })
renderer.setPixelRatio(devicePixelRatio)
renderer.shadowMap.enabled = true
renderer.shadowMap.type = THREE.PCFSoftShadowMap
renderer.toneMapping = THREE.ACESFilmicToneMapping
document.body.append(renderer.domElement)

const scene = new THREE.Scene()
const sky = new Sky(scene)
const sun = new THREE.DirectionalLight()
sun.castShadow = true
sun.shadow.mapSize.set(2048, 2048)
sun.shadow.normalBias = 0.03
Object.assign(sun.shadow.camera, { left: -11, right: 11, top: 11, bottom: -11, near: 1, far: 90 })
const ambient = new THREE.AmbientLight(), hemi = new THREE.HemisphereLight()
const ramp = new THREE.Mesh(new THREE.PlaneGeometry(400, 400), new THREE.MeshStandardMaterial({ color: 0x8b8d88, roughness: 0.95 }))
ramp.rotation.x = -Math.PI / 2
ramp.receiveShadow = true
scene.add(sun, ambient, hemi, ramp)

function applyTime(): void {
  const cfg = getTimeOfDayConfig(tod.value as TimeOfDayPreset)
  sun.position.set(...cfg.sunDirThree).multiplyScalar(45)
  sun.color.setHex(cfg.sunColor); sun.intensity = cfg.sunIntensity
  ambient.color.setHex(cfg.ambientColor); ambient.intensity = cfg.ambientIntensity
  hemi.color.setHex(cfg.hemiSky); hemi.groundColor.setHex(cfg.hemiGround); hemi.intensity = cfg.hemiIntensity
  renderer.toneMappingExposure = cfg.exposure
  sky.applyTimeOfDay(cfg)
  setSkyReflection(cfg.sky)
}

const t0 = performance.now()
const loaded = (await preloadJetAssets('/models/')).includes(id)
const loadMs = performance.now() - t0

const jets = JET_VARIANTS.map(variant => {
  setJetVariant(variant)
  const start = performance.now()
  const mesh = createPlaceholderAircraftMesh(id, 'USA')
  const buildMs = performance.now() - start
  mesh.position.y = clear
  setGearAnimT(mesh, 1)
  mesh.visible = false
  scene.add(mesh)
  let triangles = 0
  mesh.traverse(o => {
    if (o instanceof THREE.Mesh) { const g = o.geometry as THREE.BufferGeometry; triangles += (g.index?.count ?? g.getAttribute('position').count) / 3 }
  })
  const tag = document.createElement('div')
  tag.className = 'tag'
  tag.textContent = LABELS[variant] + (variant === 'blender' && !loaded ? ' (assets missing: showing B)' : '')
  document.body.append(tag)
  return { variant, mesh, rig: createControlSurfaceRig(mesh), tag, triangles, buildMs }
})
setJetVariant('blender')

const camera = new THREE.PerspectiveCamera(32, 1, 0.1, 200000)
const controls = new OrbitControls(camera, renderer.domElement)
function applyAngle(): void {
  const a = ANGLES[angle.value] ?? ANGLES.front!
  ramp.visible = angle.value !== 'below'
  camera.position.set(...a.eye)
  controls.target.set(...a.at)
  camera.fov = a.fov
  controls.update()
}
applyTime(); applyAngle()
tod.onchange = applyTime
angle.onchange = applyAngle
fire.onchange = () => jets.forEach(j => applyDamageTint(j.mesh, fire.checked ? 1 : 0, fire.checked))

el('stats').textContent = jets.map(j => `${j.variant}: ${j.triangles.toLocaleString()} tris`).join(' · ')

let last = performance.now() / 1000
function draw(): void {
  const t = performance.now() / 1000, dt = Math.min(0.1, t - last)
  last = t
  const w = innerWidth, h = innerHeight - BAR
  renderer.setSize(w, h)
  renderer.setScissorTest(true)
  const visible = jets.filter(j => show.value === 'all' || show.value === j.variant)
  // Side by side the panels are stacked wide; a single jet fills the window.
  const pw = w / visible.length
  camera.aspect = pw / h
  // Hold the horizontal view so narrow panels do not crop the wings.
  const base = (ANGLES[angle.value] ?? ANGLES.front!).fov
  camera.fov = 2 * Math.atan(Math.tan(base * Math.PI / 360) * Math.max(1, 1.45 / camera.aspect)) * 180 / Math.PI
  camera.updateProjectionMatrix()
  for (const j of jets) { j.mesh.visible = false; j.tag.style.display = 'none' }
  visible.forEach((j, i) => {
    const ex = exercise.checked
    updateControlSurfaceRig(j.rig, { pitch: ex ? Math.sin(t * 1.3) : 0, roll: ex ? Math.sin(t * 0.9) : 0, yaw: ex ? Math.sin(t * 0.7) : 0, flaps: ex ? 2 : 0, alphaDeg: ex ? 12 : 2, speedBrake: ex }, dt)
    setGearAnimT(j.mesh, gear.checked ? 0.5 + 0.5 * Math.cos(t) : 1)
    j.mesh.visible = true
    j.tag.style.display = ''
    j.tag.style.left = `${i * pw + 8}px`
    renderer.setViewport(i * pw, 0, pw, h)
    renderer.setScissor(i * pw, 0, pw, h)
    renderer.render(scene, camera)
    j.mesh.visible = false
  })
}
renderer.setAnimationLoop(draw)

/** Frame cost of `count` jets of one variant, for the console: `await jetBench('blender')`. */
async function bench(variant: JetVariant | 'none', count = 8, frames = 200): Promise<number> {
  renderer.setAnimationLoop(null)
  setJetVariant(variant === 'none' ? 'current' : variant)
  const group = new THREE.Group()
  for (let i = 0; variant !== 'none' && i < count; i++) {
    const m = createPlaceholderAircraftMesh(id, 'USA')
    m.position.set((i % 4 - 1.5) * 11, 3, Math.floor(i / 4) * 17 - 8)
    group.add(m)
  }
  scene.add(group)
  const cam = new THREE.PerspectiveCamera(50, 16 / 9, 0.1, 200000)
  cam.position.set(-16, 16, -34)
  cam.lookAt(0, 2, 0)
  const target = new THREE.WebGLRenderTarget(1920, 1080, { samples: 4 })
  renderer.setScissorTest(false)
  renderer.setRenderTarget(target)
  const px = new Uint8Array(4)
  // Reading a pixel back makes the browser wait for the GPU, so this is CPU + GPU.
  const run = (n: number) => { for (let i = 0; i < n; i++) renderer.render(scene, cam); renderer.readRenderTargetPixels(target, 0, 0, 1, 1, px) }
  run(40)
  const start = performance.now()
  run(frames)
  const ms = (performance.now() - start) / frames
  renderer.setRenderTarget(null)
  target.dispose()
  scene.remove(group)
  setJetVariant('blender')
  renderer.setAnimationLoop(draw)
  return ms
}
Object.assign(window, { jetBench: bench, jetStats: { loadMs, loaded, jets: jets.map(({ variant, triangles, buildMs }) => ({ variant, triangles, buildMs })) } })
