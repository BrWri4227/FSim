import * as THREE from 'three'
import { STANDS_N, STAND_E } from './airbase/AirbaseLayout'
import { HOME, type Field } from './Fields'
import { CATAPULTS, CARRIER, onLine } from './Carrier'
import type { DeckGear } from '../physics/CarrierOps'

type Phase = NonNullable<DeckGear['cat']>['phase']
const yellow = 0xffcc09, green = 0x269653, blue = 0x2461ce, purple = 0x963fba
const boots = 0x22252a, pants = 0x545b53, tape = 0xf2f1d9
const smooth = THREE.MathUtils.smoothstep

function joint(parent: THREE.Object3D, x: number, y: number, z: number) {
  const node = new THREE.Object3D()
  node.position.set(x, y, z)
  parent.add(node)
  return node
}

/** Local forward is +Z. The skeleton stays off-scene, driving one batch per site. */
function person(color: number, wands = false) {
  const root = new THREE.Object3D()
  const parts: THREE.Object3D[] = []
  const part = (parent: THREE.Object3D, tint: number, x: number, y: number, z: number,
    width: number, height: number, depth: number) => {
    const node = joint(parent, x, y, z)
    node.scale.set(width, height, depth)
    node.userData.tint = tint
    parts.push(node)
    return node
  }
  const hips = joint(root, 0, 0.93, 0)
  const chest = joint(hips, 0, 0, 0)
  part(chest, color, 0, 0.27, 0, 0.42, 0.56, 0.29)
  part(chest, boots, 0, 0.02, 0, 0.4, 0.07, 0.28)
  part(chest, tape, 0, 0.16, 0, 0.425, 0.045, 0.30)
  const head = joint(chest, 0, 0.53, 0)
  part(head, 0x996345, 0, 0.115, 0.02, 0.19, 0.24, 0.21)
  part(head, wands ? tape : color, 0, 0.225, 0, 0.26, 0.135, 0.29)
  part(head, 0x192633, 0, 0.15, 0.078, 0.235, 0.09, 0.18)
  part(head, tape, 0, 0.245, 0, 0.05, 0.103, 0.295)
  const limbs = [-1, 1].map(side => {
    part(head, boots, side * 0.126, 0.13, 0, 0.066, 0.145, 0.12)
    part(chest, tape, side * 0.11, 0.4, 0, 0.045, 0.29, 0.285)
    const arm = joint(chest, side * 0.233, 0.48, 0)
    part(arm, color, 0, -0.13, 0, 0.145, 0.345, 0.15)
    const elbow = joint(arm, 0, -0.29, 0)
    part(elbow, color, 0, -0.122, 0, 0.112, 0.29, 0.12)
    part(elbow, boots, 0, -0.31, 0, 0.105, 0.15, 0.11)
    if (wands) part(elbow, 0xff4714, 0, -0.55, 0, 0.045, 0.39, 0.045)
    const thigh = joint(hips, side * 0.123, 0, 0)
    part(thigh, pants, 0, -0.19, 0, 0.186, 0.48, 0.21)
    const knee = joint(thigh, 0, -0.415, 0)
    part(knee, pants, 0, -0.19, 0, 0.155, 0.45, 0.17)
    const ankle = joint(knee, 0, -0.415, 0)
    part(ankle, boots, 0, -0.03, 0.049, 0.16, 0.14, 0.29)
    return { side, arm, elbow, thigh, knee, ankle }
  })

  function pose(time: number, lift = 0, fire = 0) {
    const sway = Math.sin(time * 1.8)
    head.rotation.y = 0.29 * Math.sin(time) * (1 - fire)
    chest.rotation.x = 0.022 * sway + fire * 0.48
    const bend = Math.PI / 2 * fire
    hips.position.y = 0.515 + 0.415 * Math.cos(bend)
    for (const { side, arm, elbow, thigh, knee, ankle } of limbs) {
      // Front shin stays vertical, rear shin folds back onto the deck.
      thigh.rotation.x = side < 0 ? -bend : 0
      knee.rotation.x = bend
      ankle.rotation.x = side < 0 ? 0 : -bend
      const signal = wands ? 1.85 + 0.52 * sway : 0.14 + 0.03 * sway
      arm.rotation.z = side * (signal * (1 - lift) + 0.34 * lift) * (1 - fire)
      arm.rotation.x = -0.12 - (side < 0 ? 2.76 * lift : 0.35 * lift)
      elbow.rotation.x = -0.22 - 0.08 * sway
      if (fire && color === yellow) {
        arm.rotation.x = THREE.MathUtils.lerp(arm.rotation.x, side < 0 ? -2.05 : -0.35, fire)
        elbow.rotation.x *= 1 - fire
      }
    }
  }
  return { root, parts, pose }
}

type Member = ReturnType<typeof person>

function batch(members: Member[], x: number, y: number, z: number) {
  const parts = members.flatMap(m => m.parts)
  const mesh = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.48, 0.5, 1, 10),
    new THREE.MeshStandardMaterial({ roughness: 0.82 }), parts.length)
  mesh.name = 'Ground crew'
  mesh.position.set(x, y, z)
  mesh.castShadow = true
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage)
  const tint = new THREE.Color()
  parts.forEach((p, i) => mesh.setColorAt(i, tint.setHex(p.userData.tint)))
  function flush() {
    for (const m of members) m.root.updateMatrixWorld()
    parts.forEach((p, i) => mesh.setMatrixAt(i, p.matrixWorld))
    mesh.instanceMatrix.needsUpdate = true
  }
  flush()
  mesh.computeBoundingSphere()
  mesh.boundingSphere!.radius += 2
  return { mesh, flush }
}

export function apronCrew(field: Field) {
  const home = field === HOME
  const members = (home ? STANDS_N : [-150, -75, 0, 75, 150]).flatMap(n => {
    const marshal = person(yellow, true), tech = person(0xfa691c)
    marshal.root.position.set(home ? STAND_E - 19 : 165, 0, -n - 5)
    marshal.root.rotation.y = home ? 1.82 : -1.57
    tech.root.position.set(home ? STAND_E + 3 : 176, 0, -n + 12)
    tech.root.rotation.y = home ? -2.9 : -2.3
    return [marshal, tech]
  })
  const { mesh, flush } = batch(members, field.east, field.elevation + (home ? 0.02 : 0.065), -field.north)
  return { mesh, update(time: number) {
    members.forEach((m, i) => m.pose(time + i * 1.7))
    flush()
  } }
}

export function deckCrew() {
  const stations = CATAPULTS.map((line, i) => {
    const side = i % 2 === 0 ? 1 : -1
    const heading = -THREE.MathUtils.degToRad(line.headingDeg)
    const station = (color: number, along: number, offset: number) => {
      const member = person(color)
      const p = onLine(line, along, side * offset)
      member.root.position.set(p.right, 0, -p.fwd)
      member.root.rotation.y = heading - side * 1.57
      return member
    }
    const shooter = station(yellow, 11, 8.6)
    const operator = station(green, 1, 9.2)
    let last: Phase | undefined, since = 0, previousTime = -Infinity
    let fire = 0, lift = 0, turn = 0
    let startFire = 0, startLift = 0, startTurn = 0
    function update(phase: Phase | undefined, time: number) {
      if (last !== phase || time < previousTime) {
        since = time
        startFire = time < previousTime ? 0 : fire
        startLift = time < previousTime ? 0 : lift
        startTurn = time < previousTime ? 0 : turn
      }
      previousTime = time
      last = phase
      const age = time - since
      const launching = phase === 'stroke'
      fire = THREE.MathUtils.lerp(startFire, launching ? 1 : 0, smooth(age, 0, launching ? 0.38 : 0.86))
      lift = THREE.MathUtils.lerp(startLift, phase === 'ready' || launching ? 1 : 0, smooth(age, 0, 0.48))
      turn = THREE.MathUtils.lerp(startTurn, launching ? 1 : 0, smooth(age, 0, launching ? 0.29 : 0.86))
      shooter.root.rotation.y = heading - side * THREE.MathUtils.lerp(0.61, Math.PI, turn)
      shooter.pose(time + i, lift, fire)
      operator.pose(time + i + 2, phase === 'spotting' ? 0.65 : 0, fire)
    }
    return { shooter, operator, update }
  })
  const support = ([
    [blue, 22, -41], [blue, 23, -44], [purple, 21, -62], [0xf9f9f5, 24, -68],
  ] as const).map(([color, right, fwd]) => {
    const member = person(color)
    member.root.position.set(right, 0, -fwd)
    member.root.rotation.y = -1.9
    return member
  })
  const { mesh, flush } = batch([...stations.flatMap(s => [s.shooter, s.operator]), ...support],
    CARRIER.east, CARRIER.deckM, -CARRIER.north)
  return { mesh, stations, update(time: number) {
    support.forEach((m, i) => m.pose(time + i))
    flush()
  } }
}
