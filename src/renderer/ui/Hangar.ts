import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { bakedTexturesReady } from '../aircraftmodels/core/JetAssets'
import { AIRCRAFT_ROSTER } from '../data/aircraft/catalog'
import { viewScale } from '../camera/ExternalCamera'
import { createPlaceholderAircraftMesh, getGroundClearance, setGearAnimT } from '../scene/PlaceholderMeshes'
import { MESH_BIAS_QUAT } from '../utils/MathUtils'
import { button, element, panel } from './PilotOptions'

/** Inspect the actual exterior in a separate, on-demand renderer. */
export function hangar(): void {
  const root = panel()
  root.style.cssText += ';padding:0;overflow:hidden'
  const renderer = new THREE.WebGLRenderer({ antialias: true })
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = THREE.PCFSoftShadowMap
  renderer.setPixelRatio(Math.min(devicePixelRatio, 1.6))
  const scene = new THREE.Scene()
  scene.background = new THREE.Color(0x162328)
  const camera = new THREE.PerspectiveCamera(48, 1, 0.05, 130)
  const controls = new OrbitControls(camera, renderer.domElement)
  controls.target.set(0, 1.7, 0)
  controls.maxDistance = 24
  controls.minDistance = 3
  controls.maxPolarAngle = Math.PI / 2
  const key = new THREE.DirectionalLight(0xffedd8, 2.8)
  key.position.set(9, 18, -12)
  key.castShadow = true
  key.shadow.mapSize.set(1024, 1024)
  Object.assign(key.shadow.camera, { left: -16, right: 16, top: 16, bottom: -16, far: 55 })
  key.shadow.camera.updateProjectionMatrix()
  key.shadow.normalBias = 0.025
  const rim = new THREE.DirectionalLight(0xa2dbff, 3)
  rim.position.set(-8, 5, 4)
  scene.add(key, rim, new THREE.HemisphereLight(0xd9eeff, 0x84969f, 1.6))
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(110, 110), new THREE.MeshStandardMaterial({ color: 0x3b484e }))
  floor.rotation.x = -Math.PI / 2
  floor.position.y = -0.01
  floor.receiveShadow = true
  scene.add(floor, new THREE.GridHelper(80, 40, 0x689285, 0x465960))
  const frame = new THREE.BoxGeometry()
  const steel = new THREE.MeshStandardMaterial({ color: 0x29363d })
  const lamp = new THREE.MeshBasicMaterial({ color: 0xd6fbff })
  function beam(x: number, y: number, z: number, w: number, h: number, l: number, lit = false) {
    const mesh = new THREE.Mesh(frame, lit ? lamp : steel)
    mesh.scale.set(w, h, l)
    mesh.position.set(x, y, z)
    scene.add(mesh)
  }
  for (let i = -36; i <= 36; i += 6) {
    beam(0, 16, i, 54, 0.6, 0.65)
    for (const side of [-1, 1]) {
      beam(side * 26, 8, i, 0.6, 16, 0.6)
      beam(side * 13, 15.6, i, 17, 0.15, 0.32, true)
    }
  }
  for (const side of [-1, 1]) {
    beam(side * 27, 8, 0, 0.5, 16, 80)
    beam(0, 8, side * 39, 54, 16, 0.5)
    beam(side * 27 - side * 0.4, 3, 0, 0.2, 0.16, 77, true)
    beam(0, 4, side * 38.6, 54, 0.15, 0.2, true)
  }
  const bar = element('div', '', 'position:absolute;left:4%;top:5%;display:flex;gap:14px;flex-wrap:wrap;align-items:center;background:#03120fee;padding:14px')
  const select = element('select', '', 'font:bold 15px monospace;background:#102e26;color:#aeffca;padding:8px')
  for (const spec of AIRCRAFT_ROSTER) select.add(new Option(spec.displayName, spec.id))
  const caption = element('span')
  let model: THREE.Group | undefined
  const draw = () => {
    renderer.render(scene, camera)
  }
  const disposeObjects = (group: THREE.Object3D) => group.traverse(o => {
    if (o instanceof THREE.Mesh || o instanceof THREE.Line) {
      o.geometry.dispose()
      for (const m of Array.isArray(o.material) ? o.material : [o.material]) m.dispose()
    }
  })
  function load(): void {
    if (model) { model.removeFromParent(); disposeObjects(model) }
    const spec = AIRCRAFT_ROSTER[select.selectedIndex]!
    model = createPlaceholderAircraftMesh(spec.id, spec.nation)
    model.quaternion.copy(MESH_BIAS_QUAT)
    model.position.y = getGroundClearance(spec.id, true)
    setGearAnimT(model, 1)
    model.traverse(o => { if (o instanceof THREE.Mesh) o.castShadow = true })
    scene.add(model)
    caption.textContent = spec.mass.wingspanM.toFixed(1) + ' m span   /   WASD to move / Drag to orbit · Scroll to zoom'
    controls.target.set(0, 1.7 * viewScale(spec), 0)
    // A big aircraft needs the camera further off, but still inside the walls.
    const back = Math.min(1.45, viewScale(spec))
    camera.position.set(17 * back, 5 * back, -20 * back)
    controls.maxDistance = 24 * back
    const shade = 16 * back
    Object.assign(key.shadow.camera, { left: -shade, right: shade, top: shade, bottom: -shade })
    key.shadow.camera.updateProjectionMatrix()
    controls.update()
    draw()
    // The first look at a jet starts its paint loading; draw again when it is in.
    void bakedTexturesReady().then(() => { if (root.isConnected) draw() })
  }
  function resize(): void {
    renderer.setSize(innerWidth, innerHeight)
    camera.aspect = innerWidth / innerHeight
    camera.updateProjectionMatrix()
    draw()
  }
  function close(): void {
    window.removeEventListener('resize', resize)
    window.removeEventListener('keydown', escape, true)
    controls.dispose()
    disposeObjects(scene)
    renderer.dispose()
    renderer.forceContextLoss()
    root.remove()
  }
  function escape(e: KeyboardEvent): void {
    if (e.code === 'Escape') { e.stopPropagation(); close(); return }
    if (!['KeyW', 'KeyA', 'KeyS', 'KeyD'].includes(e.code)) return
    e.preventDefault()
    const dir = camera.getWorldDirection(new THREE.Vector3())
    dir.y = 0
    dir.normalize()
    if (e.code === 'KeyA' || e.code === 'KeyD') dir.cross(camera.up)
    dir.multiplyScalar(e.code === 'KeyS' || e.code === 'KeyA' ? -0.45 : 0.45)
    const next = camera.position.clone().add(dir)
    if (Math.abs(next.x) > 25 || Math.abs(next.z) > 37) return
    camera.position.copy(next)
    controls.target.add(dir)
    controls.update()
    draw()
  }
  bar.append(select, caption, button('GROUND VIEW', () => {
    controls.target.set(0, 1.65, 0)
    camera.position.set(10, 1.65, -12)
    controls.update()
  }), button('CLOSE', close))
  root.append(renderer.domElement, bar)
  select.onchange = load
  controls.addEventListener('change', draw)
  window.addEventListener('resize', resize)
  window.addEventListener('keydown', escape, true)
  resize()
  load()
  requestAnimationFrame(() => { if (root.isConnected) draw() })
}
