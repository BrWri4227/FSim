import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { buildMissileModel, createMissileModelMaterials, missileModelIds } from '../weapons/MissileModels'

/** Dev-only gallery of every missile model (renderer dev server: /debug/missile-viewer.html). */
const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true })
renderer.setPixelRatio(window.devicePixelRatio)
renderer.setSize(innerWidth, innerHeight)
renderer.shadowMap.enabled = true
renderer.toneMapping = THREE.ACESFilmicToneMapping
document.body.appendChild(renderer.domElement)

const scene = new THREE.Scene()
scene.background = new THREE.Color(0xc9ced2)
scene.add(new THREE.HemisphereLight(0xdfe8f0, 0x50555a, 1.4))
const sun = new THREE.DirectionalLight(0xffffff, 2.4)
sun.position.set(4, 8, 3)
sun.castShadow = true
Object.assign(sun.shadow.camera, { left: -4, right: 4, top: 4, bottom: -4 })
scene.add(sun)
scene.add(new THREE.GridHelper(8, 32, 0x7a8288, 0x9aa1a6))

const ids = missileModelIds()
const mats = createMissileModelMaterials()
const tags: Array<{ el: HTMLDivElement; pos: THREE.Vector3 }> = []
ids.forEach((id, i) => {
  const m = buildMissileModel(id, mats)
  const x = (i - (ids.length - 1) / 2) * 0.75
  m.position.set(x, 0.4, 0)
  m.rotation.z = Math.PI / 4 // show fins in a + from the side
  scene.add(m)
  const el = document.createElement('div')
  el.className = 'tag'
  el.textContent = id
  document.body.appendChild(el)
  tags.push({ el, pos: new THREE.Vector3(x, 0.4, (m.userData.length as number) / 2 + 0.3) })
})

const camera = new THREE.PerspectiveCamera(35, innerWidth / innerHeight, 0.05, 100)
camera.position.set(4.2, 2.6, 3.6)
const controls = new OrbitControls(camera, renderer.domElement)
controls.target.set(0, 0.4, 0)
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
    t.el.style.left = `${(v.x * 0.5 + 0.5) * innerWidth}px`
    t.el.style.top = `${(-v.y * 0.5 + 0.5) * innerHeight}px`
  }
})
;(window as unknown as { __missileView: unknown }).__missileView = { camera, controls, scene }
