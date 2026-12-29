import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { setSkyReflection } from '../aircraftmodels/core/SkyReflection'
import { getTimeOfDayConfig, type TimeOfDayPreset } from '../scene/TimeOfDay'
import { buildStoreMesh } from '../scene/PlaceholderMeshes'
import type { WeaponCategory } from '../types/aircraft'
import { buildMunition, createMunitionMaterials, preloadMunitionAssets } from '../weapons/munitions/Munitions'
import { MUNITIONS, type MunitionId } from '../weapons/munitions/MunitionShapes'

/**
 * Dev-only gallery of every munition under the game's own light
 * (renderer dev server: /debug/missile-viewer.html).
 *   ?ids=gbu12,gbu38       only these
 *   ?store=BOMB:mk82:3     hung on a rack and pylon instead (category:id:rounds, comma separated)
 *   ?az=&el=&dist=&z=      camera round a point z metres ahead of the middle
 *   ?baked=0               paint drawn in code, as when the files are missing
 *   ?tod=NIGHT             another time of day
 */
const params = new URLSearchParams(location.search)
const num = (k: string, d: number) => Number(params.get(k) ?? d)
if (params.get('baked') !== '0') await preloadMunitionAssets('/models/')

const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true, logarithmicDepthBuffer: true })
renderer.setPixelRatio(window.devicePixelRatio)
renderer.setSize(innerWidth, innerHeight)
renderer.shadowMap.enabled = true
renderer.shadowMap.type = THREE.PCFSoftShadowMap
renderer.toneMapping = THREE.ACESFilmicToneMapping
document.body.appendChild(renderer.domElement)

const cfg = getTimeOfDayConfig((params.get('tod') ?? 'DAY') as TimeOfDayPreset)
setSkyReflection(cfg.sky)
renderer.toneMappingExposure = cfg.exposure
const scene = new THREE.Scene()
scene.background = new THREE.Color(0xa9b4bb)
scene.add(new THREE.AmbientLight(cfg.ambientColor, cfg.ambientIntensity), new THREE.HemisphereLight(cfg.hemiSky, cfg.hemiGround, cfg.hemiIntensity))
const sun = new THREE.DirectionalLight(cfg.sunColor, cfg.sunIntensity)
sun.position.set(6, 9, 4)
sun.castShadow = true
sun.shadow.mapSize.set(4096, 4096)
sun.shadow.normalBias = 0.01
Object.assign(sun.shadow.camera, { left: -6, right: 6, top: 8, bottom: -8, near: 0.1, far: 40 })
scene.add(sun)

const items: { name: string; object: THREE.Object3D; size: number }[] = []
const stores = params.get('store')
if (stores) {
  for (const spec of stores.split(',')) {
    const [category, id, rounds] = spec.split(':')
    const g = buildStoreMesh(category as WeaponCategory, num('pylon', 0.4), id, Number(rounds ?? 1))
    if (g) { g.rotation.y = -Math.PI / 2; items.push({ name: spec, object: g, size: 0.6 }) }
  }
} else {
  const asked = params.get('ids')?.split(',')
  for (const id of Object.keys(MUNITIONS) as MunitionId[]) {
    if (asked ? !asked.includes(id) : id === 'agm65') continue
    const object = buildMunition(id, createMunitionMaterials())
    items.push({ name: id, object, size: Math.max(0.2, MUNITIONS[id].radius * 1.6) })
  }
}
const tags: { el: HTMLDivElement; pos: THREE.Vector3 }[] = []
const total = items.reduce((n, i) => n + i.size, 0)
let y = total
let triangles = 0
for (const { name, object, size } of items) {
  y -= size
  // Laid out like a rack of shelves; ?row=1 stands them side by side instead.
  if (params.get('row')) object.position.x = -(y + size - total / 2) * 1.5; else object.position.y = y + size
  scene.add(object)
  object.traverse(o => { if (o instanceof THREE.Mesh) { const g = o.geometry as THREE.BufferGeometry; triangles += (g.index?.count ?? 0) / 3 } })
  const el = document.createElement('div')
  el.className = 'tag'
  el.textContent = name
  document.body.appendChild(el)
  tags.push({ el, pos: object.position.clone().add(new THREE.Vector3(0, 0, -2.75)) })
}
document.getElementById('info')!.textContent = `${items.length} models, ${triangles.toLocaleString()} triangles`

const camera = new THREE.PerspectiveCamera(num('fov', 30), innerWidth / innerHeight, 0.02, 200)
const controls = new OrbitControls(camera, renderer.domElement)
const az = num('az', 90) * Math.PI / 180, el = num('el', 8) * Math.PI / 180, dist = num('dist', Math.max(5, total * 2))
controls.target.set(0, params.get('row') ? 0 : total / 2 + num('y', 0), num('z', 0))
// az 0 looks at the nose, 90 at the +X side, 180 at the tail.
camera.position.set(Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el)).multiplyScalar(dist).add(controls.target)
controls.update()

addEventListener('resize', () => {
  renderer.setSize(innerWidth, innerHeight)
  camera.aspect = innerWidth / innerHeight
  camera.updateProjectionMatrix()
})

const v = new THREE.Vector3()
renderer.setAnimationLoop(() => {
  controls.update()
  renderer.render(scene, camera)
  for (const t of tags) {
    v.copy(t.pos).project(camera)
    t.el.style.left = `${Math.min(0.97, Math.max(0.03, v.x * 0.5 + 0.5)) * innerWidth}px`
    t.el.style.top = `${(-v.y * 0.5 + 0.5) * innerHeight}px`
  }
})
Object.assign(window, { munitionView: { camera, controls, scene, renderer } })
