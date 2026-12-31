import * as THREE from 'three'

const up = new THREE.Vector3(0, 1, 0)
const V = THREE.Vector3

/** Follow local control pivots without introducing world-space jitter. */
export class PilotBody {
  readonly group = new THREE.Group()
  private readonly suit = new THREE.MeshStandardMaterial({ color: 0x505638, roughness: 0.92 })
  private readonly leather = new THREE.MeshStandardMaterial({ color: 0x20221e, roughness: 0.68 })
  private readonly trim = new THREE.MeshStandardMaterial({ color: 0x33392a })
  private readonly round = new THREE.SphereGeometry(1, 12, 9)
  private readonly tube = new THREE.CylinderGeometry(1, 1, 1, 12)
  private readonly animate: Array<(breath: number) => void> = []

  constructor(root: THREE.Object3D) {
    this.group.name = 'PilotBody'
    this.group.visible = false
    const pedals = root.getObjectsByProperty('name', 'RudderPedal')
    for (const side of [-1, 1]) {
      const grip = root.getObjectByName(side > 0 ? 'YokeRight' : 'YokeLeft')
        ?? root.getObjectByName(side > 0 ? 'ControlStickGrip' : 'ThrottleGrip')
      if (grip) this.arm(side, grip)
      const pedal = pedals.find(obj => Math.sign(obj.parent!.position.x + obj.position.x) === side)
      if (pedal) this.leg(side, pedal)
    }
    root.add(this.group)
  }

  private piece(material: THREE.Material, geometry: THREE.BufferGeometry = this.round) {
    const mesh = new THREE.Mesh(geometry, material)
    this.group.add(mesh)
    return mesh
  }

  private limb(radius: number) {
    const tube = this.piece(this.suit, this.tube)
    const joint = this.piece(this.suit)
    joint.scale.setScalar(radius)
    const cuff = this.piece(this.trim, this.tube)
    const direction = new V()
    return (a: THREE.Vector3, b: THREE.Vector3) => {
      joint.position.copy(a)
      tube.position.lerpVectors(a, b, 0.5)
      tube.scale.set(radius, direction.subVectors(b, a).length(), radius)
      tube.quaternion.setFromUnitVectors(up, direction.normalize())
      cuff.position.lerpVectors(a, b, 0.88)
      cuff.scale.set(radius * 1.05, 0.041, radius * 1.05)
      cuff.quaternion.copy(tube.quaternion)
    }
  }

  private anchor(control: THREE.Object3D, point: THREE.Vector3): void {
    point.copy(control.position)
    for (let pivot = control.parent; pivot && pivot !== this.group.parent; pivot = pivot.parent) {
      pivot.updateMatrix()
      point.applyMatrix4(pivot.matrix)
    }
  }

  private arm(side: number, grip: THREE.Object3D): void {
    const overhand = grip.name === 'ThrottleGrip'
    const shoulder = new V(side * 0.21, 1.23, 0.51)
    const elbow = new V(), wrist = new V()
    const upper = this.limb(0.072), lower = this.limb(0.059)
    const palm = this.piece(this.leather)
    palm.name = side > 0 ? 'StickHand' : 'ThrottleHand'
    palm.scale.set(0.06, 0.073, 0.064)
    const knuckles = this.piece(this.trim)
    knuckles.scale.set(0.046, 0.043, 0.018)
    const fingers = Array.from({ length: 4 }, () => this.piece(this.leather))
    const thumb = this.piece(this.leather)
    thumb.scale.set(0.022, 0.042, 0.027)
    this.animate.push(breath => {
      this.anchor(grip, wrist)
      shoulder.y = 1.23 + breath
      elbow.lerpVectors(shoulder, wrist, 0.5)
      elbow.y -= 0.19 - breath * 0.5
      elbow.x += side * 0.065
      elbow.z += 0.08
      palm.position.copy(wrist)
      palm.position.z += 0.042
      palm.position.x += side * 0.032
      if (overhand) {
        // A horizontal throttle bar is held overhand.
        palm.position.x += 0.055
        palm.position.y += 0.042
        palm.scale.set(0.075, 0.055, 0.078)
      }
      knuckles.position.copy(palm.position)
      knuckles.position.y += 0.034
      knuckles.position.z += 0.042
      knuckles.rotation.x = -0.65
      thumb.position.copy(wrist)
      thumb.position.x -= side * 0.034
      thumb.position.y += 0.032
      thumb.position.z += 0.028
      if (overhand) thumb.position.x += 0.046
      for (let i = 0; i < fingers.length; i++) {
        const finger = fingers[i]!
        finger.position.copy(wrist)
        finger.position.y += (i - 1.5) * 0.024
        finger.position.x += side * 0.031
        finger.position.z -= 0.012
        finger.scale.set(0.03, 0.014, 0.045)
        if (overhand) {
          finger.position.set(palm.position.x + (i - 1.5) * 0.029, wrist.y + 0.034, wrist.z - 0.036)
          finger.scale.set(0.015, 0.04, 0.034)
          finger.rotation.x = 0.58
        }
      }
      upper(shoulder, elbow)
      lower(elbow, palm.position)
    })
  }

  private leg(side: number, pedal: THREE.Object3D): void {
    const hip = new V(side * 0.14, 0.51, 0.37)
    const knee = new V(), foot = new V()
    const thigh = this.limb(0.105), shin = this.limb(0.085)
    const boot = this.piece(this.leather)
    boot.name = side > 0 ? 'RightBoot' : 'LeftBoot'
    boot.scale.set(0.076, 0.09, 0.17)
    boot.rotation.x = -0.38
    this.animate.push(() => {
      this.anchor(pedal, foot)
      foot.y += 0.115
      foot.z += 0.066
      boot.position.copy(foot)
      knee.lerpVectors(hip, foot, 0.47)
      knee.y += 0.23
      thigh(hip, knee)
      shin(knee, foot)
    })
  }

  update(seconds: number, enabled: boolean): void {
    this.group.visible = enabled
    if (enabled) for (const pose of this.animate) pose(0.006 * Math.sin(seconds * 1.45))
  }

  dispose(): void {
    this.group.removeFromParent()
    for (const resource of [this.suit, this.leather, this.trim, this.round, this.tube]) resource.dispose()
  }
}
