import * as THREE from 'three'
import { AIAircraft } from '../ai/AIAircraft'
import { preloadJetAssets } from '../aircraftmodels/core/JetAssets'
import type { DetailedJetId } from '../aircraftmodels/core/JetSpecs'
import { getAircraftById } from '../data/aircraft/catalog'
import { stationStore } from '../data/weapons/stationLoadout'
import { Aircraft } from '../entities/Aircraft'
import { stepTrailFields } from '../scene/TrailSmoke'
import { nedToThree } from '../utils/MathUtils'
import { preloadMunitionAssets } from '../weapons/munitions/Munitions'

/**
 * Dev-only launch viewer (renderer dev server: /debug/launch-viewer.html):
 * one jet flying straight and firing, with the camera flying alongside.
 *   ?id=f22&station=MB1&weapon=aim120b
 *   ?az=&el=&dist=   camera round the jet, degrees and metres
 *   ?speed=0.25      slow motion; repeats every 4 s
 *   ?t=0.6           hold this many seconds after the trigger
 */
const params = new URLSearchParams(location.search)
const num = (k: string, d: number) => Number(params.get(k) ?? d)
const id = params.get('id') ?? 'f22', station = params.get('station') ?? 'MB1', weapon = params.get('weapon') ?? 'aim120b'
await Promise.all([preloadJetAssets('/models/', [id as DetailedJetId]), preloadMunitionAssets('/models/')])

const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true, logarithmicDepthBuffer: true })
renderer.setSize(innerWidth, innerHeight)
renderer.toneMapping = THREE.ACESFilmicToneMapping
document.body.appendChild(renderer.domElement)
const scene = new THREE.Scene()
scene.background = new THREE.Color(0x7f9db8)
scene.add(new THREE.HemisphereLight(0xdfe8f0, 0x8a8f94, 2.2))
const sun = new THREE.DirectionalLight(0xffffff, 2.2)
sun.position.set(12, 8, 8)
scene.add(sun)

const spec = getAircraftById(id)!
const { store, error } = stationStore(spec, station, weapon)
if (!store) throw new Error(error ?? 'no store')
const jet = new AIAircraft(spec, [store], scene, 'FLY_STRAIGHT', [0, 0, -5000], [250, 0, 0])
jet.missiles.setRng(() => 1)
const target = new Aircraft(getAircraftById('su27')!, [], new THREE.Scene(), 'target')
const camera = new THREE.PerspectiveCamera(40, innerWidth / innerHeight, 0.1, 5000)
const az = num('az', 120) * Math.PI / 180, el = num('el', -15) * Math.PI / 180, dist = num('dist', 18)
const offset = new THREE.Vector3(Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el)).multiplyScalar(dist)

const DT = 1 / 60
let clock = 0
function restart(): void {
  clock = 0
  store!.remainingRounds = 1
  jet.state.loadedStores[0]!.remainingRounds = 1
  jet.bayDoors.reset()
  jet.missiles.clear()
  jet.state.positionNED = [0, 0, -5000]
  jet.state.velocityNED = [250, 0, 0]
  target.state.positionNED = [30000, 0, -5000]
  if (store!.category === 'IR_MISSILE') jet.fireIRMissile(target)
  else jet.fireBVRMissile(target)
}
function step(): void {
  clock += DT
  jet.bayDoors.step(DT)
  const p = jet.state.positionNED
  jet.state.positionNED = [p[0] + 250 * DT, p[1], p[2]]
  jet.updateMissiles(DT, [target])
  jet.updateMesh(DT)
  jet.updateWeaponMeshes(DT)
  stepTrailFields(scene, DT)
}
restart()
const hold = params.get('t'), speed = num('speed', 0.25)
let owed = 0, last = performance.now()
if (hold !== null) while (clock < Number(hold)) step()
renderer.setAnimationLoop(now => {
  if (hold === null) {
    owed += Math.min(0.1, (now - last) / 1000) * speed
    for (; owed >= DT; owed -= DT) step()
    if (clock > 4) restart()
  }
  last = now
  const at = nedToThree(jet.state.positionNED)
  camera.position.copy(at).add(offset)
  camera.lookAt(at.x, at.y + num('lookY', -1), at.z)
  renderer.render(scene, camera)
})
