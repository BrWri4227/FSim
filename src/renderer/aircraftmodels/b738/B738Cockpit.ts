import * as THREE from 'three'
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { createDial, createGearLamps, createScreen, type CockpitReadings, type Instrument } from '../core/Instruments'
import type { Autopilot } from '../../avionics/Autopilot'
import { mToFt } from '../../utils/Units'

type Point = [number, number, number]
const centre = 0.56 // Aircraft centreline, relative to the captain
const rubber = 0x191c20, charcoal = 0x30353b, slate = 0x58636e, trim = 0x879098
const ivory = 0xdcdcd1, steel = 0x929799, red = 0xb32923, amber = 0xe89929
const V = THREE.Vector3

function group(parent: THREE.Group, name: string, x: number, y: number, z: number, tilt = 0) {
  const g = new THREE.Group()
  g.name = name
  g.position.set(x, y, z)
  g.rotation.x = tilt
  parent.add(g)
  return g
}

/** Airliner cabin in metres. The adapter moves the captain's eye to the camera. */
export class B738Cockpit extends THREE.Group {
  private readonly paint = new Map<number, THREE.MeshStandardMaterial>()
  private readonly fixed = new THREE.Group()
  private readonly instruments: Instrument[] = []
  private readonly columns: THREE.Group[] = []
  private readonly wheels: THREE.Group[] = []
  private readonly thrust = group(this, 'ThrustLevers', centre, 0.55, 0.04)
  private readonly gear = group(this, 'GearLever', centre + 0.205, 0.99, -0.73)
  private readonly brake = group(this, 'SpeedBrake', centre - 0.16, 0.57, 0.04)
  private readonly flaps = group(this, 'FlapLever', centre + 0.16, 0.57, 0.04)
  private readonly pedals: THREE.Group[] = []
  private modeCanvas?: CanvasRenderingContext2D
  private modeTexture?: THREE.CanvasTexture
  private lastModes = ''

  constructor() {
    super()
    this.name = 'Boeing 737-800 Cockpit'
    this.cabin()
    this.mainPanel()
    this.pedestal()
    this.overhead()
    for (const x of [0, centre * 2]) this.station(x)
    // Batch the hundreds of fixed keys, panels and fasteners by finish.
    this.fixed.updateMatrixWorld()
    const batches = new Map<THREE.Material, THREE.BufferGeometry[]>()
    this.fixed.traverse(obj => {
      if (!(obj instanceof THREE.Mesh)) return
      const geometry = obj.geometry.index ? obj.geometry.toNonIndexed() : obj.geometry
      geometry.applyMatrix4(obj.matrixWorld)
      if (!batches.has(obj.material)) batches.set(obj.material, [])
      batches.get(obj.material)!.push(geometry)
    })
    for (const [material, parts] of batches) {
      const mesh = new THREE.Mesh(mergeGeometries(parts), material)
      mesh.name = 'Airframe_' + material.name
      this.add(mesh)
    }
    this.fixed.clear()
  }

  private finish(color: number) {
    if (!this.paint.has(color)) {
      const mat = new THREE.MeshStandardMaterial({ color, roughness: color === steel ? 0.4 : 0.82,
        metalness: color === steel ? 0.45 : 0.04, side: THREE.DoubleSide })
      mat.name = color.toString(16)
      this.paint.set(color, mat)
    }
    return this.paint.get(color)!
  }

  private box(parent: THREE.Group, color: number, at: Point, size: Point, radius = 0) {
    const geo = radius ? new RoundedBoxGeometry(...size, 1, radius) : new THREE.BoxGeometry(...size)
    const mesh = new THREE.Mesh(geo, this.finish(color))
    mesh.position.set(...at)
    parent.add(mesh)
    return mesh
  }

  private knob(parent: THREE.Group, color: number, at: Point, radius: number, depth: number) {
    const mesh = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, depth, 16), this.finish(color))
    mesh.position.set(...at)
    mesh.rotation.x = Math.PI / 2
    parent.add(mesh)
    return mesh
  }

  private beam(parent: THREE.Group, color: number, a: Point, b: Point, width: number, depth = width) {
    const delta = new V(...b).sub(new V(...a))
    const mesh = this.box(parent, color, new V(...a).lerp(new V(...b), 0.5).toArray(),
      [width, delta.length() + 0.01, depth], width * 0.18)
    mesh.quaternion.setFromUnitVectors(new V(0, 1, 0), delta.normalize())
  }

  private cabin() {
    const shell = group(this.fixed, 'Cabin', centre, 0, 0)
    this.box(shell, charcoal, [0, -0.05, 0.18], [2.84, 0.1, 3.16])
    this.box(shell, slate, [0, 1.08, 1.69], [2.84, 2.16, 0.1])
    this.box(shell, charcoal, [0, 1, 1.62], [0.8, 2, 0.08], 0.024)
    this.box(shell, steel, [-0.29, 0.96, 1.55], [0.14, 0.032, 0.06], 0.01)
    this.box(shell, trim, [0, 2.17, 0.39], [2.84, 0.14, 2.65])
    this.box(shell, charcoal, [0, 0.64, -1.25], [2.84, 1.28, 0.16])
    this.box(shell, rubber, [0, 1.29, -1.03], [2.78, 0.075, 0.66], 0.018)
    this.beam(shell, charcoal, [0, 1.31, -1.29], [0, 2.11, -0.84], 0.085)
    for (const s of [-1, 1]) {
      const bottom: Point[] = [[0, 1.31, -1.29], [s * 1.11, 1.31, -0.91],
        [s * 1.41, 1.17, 0.16], [s * 1.41, 1.17, 0.94]]
      const top: Point[] = [[0, 2.08, -0.84], [s * 1.04, 2.08, -0.56],
        [s * 1.32, 2.08, 0.16], [s * 1.32, 2.08, 0.94]]
      for (let i = 1; i < top.length; i++) {
        this.beam(shell, charcoal, bottom[i - 1]!, bottom[i]!, 0.084)
        this.beam(shell, trim, top[i - 1]!, top[i]!, 0.14, 0.21)
        this.beam(shell, slate, bottom[i]!, top[i]!, i === 2 ? 0.056 : 0.104)
        this.beam(shell, rubber, bottom[i]!, top[i]!, 0.12, 0.045)
      }
      this.box(shell, slate, [s * 1.41, 0.58, 0.26], [0.12, 1.18, 2.86])
      this.box(shell, trim, [s * 1.37, 1.58, 1.33], [0.18, 1.08, 0.82])
      this.box(shell, charcoal, [s * 1.21, 0.415, 0.19], [0.33, 0.83, 1.86], 0.035)
      this.box(shell, slate, [s * 1.261, 1.06, -0.36], [0.266, 0.31, 0.82], 0.02)
      this.beam(shell, rubber, [s * 0.96, 1.35, -0.96], [s * 0.35, 1.39, -1.16], 0.018)
      this.beam(shell, rubber, [s * 0.19, 1.39, -1.22], [s * 0.72, 1.39, -1.04], 0.022)
    }
  }

  private mount(instrument: Instrument, at: Point, tilt = 0) {
    instrument.object.position.set(...at)
    instrument.object.rotation.x = tilt
    this.add(instrument.object)
    this.instruments.push(instrument)
  }

  private mainPanel() {
    const p = group(this.fixed, 'Main panel', centre, 0, 0)
    this.box(p, slate, [0, 0.95, -0.84], [2.25, 0.56, 0.19], 0.024)
    this.box(p, rubber, [0, 1.33, -0.72], [2.29, 0.045, 0.31], 0.018)
    this.box(p, charcoal, [0, 1.25, -0.73], [2.24, 0.13, 0.24], 0.017)
    for (const x of [-0.74, -0.403, 0, 0.403, 0.74]) {
      this.box(p, charcoal, [x, 0.983, -0.735], [0.328, 0.33, 0.045], 0.016)
      this.box(p, rubber, [x, 0.983, -0.71], [0.302, 0.304, 0.016], 0.01)
      for (const dx of [-0.15, 0.15]) for (const dy of [-0.15, 0.15]) {
        this.knob(p, steel, [x + dx, 0.983 + dy, -0.71], 0.004, 0.008)
      }
      const kind = x === 0 ? 'engine' : Math.abs(x) > 0.5 ? 'flight' : 'nav'
      this.mount(createScreen(kind, 0.284, 0.284, false), [centre + x, 0.983, -0.701])
    }
    for (const s of [-1, 1]) {
      for (const y of [1.075, 0.92]) {
        this.mount(createDial(y > 1 ? 'compass' : 'altimeter', 0.066, false, this.finish(rubber)),
          [centre + s * 1.004, y, -0.716])
      }
      for (let i = 0; i < 6; i++) {
        const x = s * (0.44 + i * 0.1)
        this.knob(p, rubber, [x, 0.773, -0.735], 0.028, 0.026)
        this.knob(p, trim, [x, 0.773, -0.712], 0.018, 0.034)
      }
      for (let i = 0; i < 3; i++) {
        const x = s * (0.565 + i * 0.095)
        this.knob(p, rubber, [x, 1.26, -0.604], 0.033, 0.025)
        this.knob(p, ivory, [x, 1.26, -0.58], 0.02, 0.03)
        for (let k = -1; k <= 1; k++) this.box(p, slate, [x + k * 0.027, 1.207, -0.604], [0.022, 0.019, 0.023], 0.003)
      }
      for (let i = 0; i < 2; i++) this.box(p, i ? red : amber, [s * (0.87 + i * 0.075), 1.25, -0.604], [0.062, 0.052, 0.03], 0.006)
    }
    for (const [i, kind] of (['airspeed', 'attitude', 'altimeter'] as const).entries()) {
      this.mount(createDial(kind, 0.033, false, this.finish(charcoal)), [centre - 0.201, 1.104 - i * 0.095, -0.726])
    }
    this.mount(createGearLamps(0.022), [centre + 0.203, 1.117, -0.743])
    this.box(p, rubber, [0.205, 0.99, -0.741], [0.032, 0.16, 0.014])
    this.box(this.gear, steel, [0, 0, 0.05], [0.012, 0.018, 0.1])
    this.knob(this.gear, rubber, [0, 0, 0.103], 0.03, 0.026).rotation.set(0, 0, Math.PI / 2)
    this.modePanel(p)
  }

  private modePanel(p: THREE.Group) {
    this.box(p, slate, [0, 1.25, -0.601], [0.98, 0.128, 0.026], 0.007)
    for (let i = 0; i < 6; i++) {
      const x = (i - 2.5) * 0.16
      this.knob(p, ivory, [x, 1.217, -0.567], 0.023, 0.05)
      this.box(p, charcoal, [x, 1.228, -0.541], [0.004, 0.019, 0.004])
      for (const s of [-1, 1]) this.box(p, charcoal, [x + s * 0.053, 1.215, -0.582], [0.037, 0.034, 0.02], 0.005)
    }
    this.box(p, rubber, [0, 1.273, -0.588], [0.96, 0.064, 0.002])
    if (typeof document === 'undefined') return
    const canvas = document.createElement('canvas')
    canvas.width = 1920
    canvas.height = 128
    const ctx = canvas.getContext('2d')
    if (!ctx?.fillText) return
    this.modeCanvas = ctx
    this.modeTexture = new THREE.CanvasTexture(canvas)
    this.modeTexture.colorSpace = THREE.SRGBColorSpace
    this.modeTexture.anisotropy = 8
    const face = new THREE.Mesh(new THREE.PlaneGeometry(0.96, 0.064),
      new THREE.MeshBasicMaterial({ map: this.modeTexture }))
    face.name = 'Screen_MCP'
    face.position.set(centre, 1.273, -0.586)
    this.add(face)
  }

  updateModePanel(ap: Autopilot) {
    const ctx = this.modeCanvas
    if (!ctx || !this.modeTexture) return
    const fields = [
      ['A/T', ap.spdActive ? 'SPD' : 'OFF'],
      ['IAS / MACH', Math.round(ap.targetIasKts).toString()],
      ['HEADING', Math.round(ap.targetHdgDeg).toString().padStart(3, '0')],
      ['ALTITUDE', Math.round(mToFt(ap.targetAltM)).toString()],
      ['VERT SPEED', Math.round(ap.targetVsMps * 60 / 0.3048).toString()],
      ['A/P', ap.flightModesEngaged ? 'CMD' : 'OFF'],
    ] as const
    const key = fields.join('|')
    if (key === this.lastModes) return
    this.lastModes = key
    ctx.fillStyle = '#515b65'
    ctx.fillRect(0, 0, 1920, 128)
    ctx.textAlign = 'center'
    fields.forEach(([label, value], i) => {
      const x = i * 320 + 160
      ctx.fillStyle = '#101317'
      ctx.fillRect(x - 134, 47, 268, 78)
      ctx.fillStyle = '#f2edda'
      ctx.font = 'bold 40px sans-serif'
      ctx.fillText(label, x, 39)
      ctx.fillStyle = value === 'CMD' || value === 'SPD' ? '#7af79e' : '#ffedd3'
      ctx.font = 'bold 75px monospace'
      ctx.fillText(value, x, 113, 260)
    })
    this.modeTexture.needsUpdate = true
  }

  private pedestal() {
    const p = group(this.fixed, 'Pedestal', centre, 0, 0)
    this.box(p, charcoal, [0, 0.29, 0.322], [0.56, 0.58, 1.136], 0.03)
    this.box(p, charcoal, [0, 0.223, -0.498], [0.56, 0.446, 0.52], 0.018)
    const bay = group(p, 'CDU bay', 0, 0.652, -0.534, -0.96)
    this.box(bay, slate, [0, 0, -0.05], [0.792, 0.53, 0.1], 0.015)
    for (const s of [-1, 1]) {
      const x = s * 0.253
      this.box(bay, rubber, [x, 0, 0.01], [0.26, 0.486, 0.04], 0.013)
      const face = group(this, s < 0 ? 'LeftMFD' : 'RightMFD', centre + x, 0.652, -0.534, -0.96)
      face.translateY(0.114)
      face.add(new THREE.Mesh(new THREE.PlaneGeometry(0.202, 0.202), new THREE.MeshBasicMaterial()))
      for (let i = 0; i < 6; i++) {
        for (const dx of [-0.115, 0.115]) this.box(bay, trim, [x + dx, 0.2 - 0.034 * i, 0.034], [0.019, 0.012, 0.012])
        for (let j = 0; j < 7; j++) this.box(bay, j < 3 ? slate : charcoal,
          [x + (j - 3) * 0.034, -0.018 - i * 0.037, 0.034], [0.029, 0.029, 0.014], 0.004)
      }
      const lever = s < 0 ? this.brake : this.flaps
      this.box(lever, steel, [0, 0.092, 0], [0.016, 0.185, 0.023])
      this.box(lever, ivory, [0, 0.19, 0], [0.069, 0.039, 0.043], 0.009)
      this.box(this.thrust, steel, [s * 0.042, 0.127, 0], [0.023, 0.254, 0.051], 0.009)
      this.knob(this.thrust, ivory, [s * 0.048, 0.255, 0], 0.037, 0.089).rotation.set(0, 0, Math.PI / 2)
      this.box(this.thrust, rubber, [s * 0.043, 0.218, -0.041], [0.073, 0.022, 0.073], 0.008)
      this.knob(p, rubber, [s * 0.239, 0.56, 0.047], 0.153, 0.028).rotation.set(0, 0, Math.PI / 2)
      for (const offset of [-0.095, 0.095]) this.box(p, ivory, [s * 0.239, 0.672, 0.047 + offset], [0.03, 0.025, 0.024])
      for (const dx of [0.042, 0.16]) this.box(p, rubber, [s * dx, 0.585, 0.04], [0.029, 0.012, 0.31])
    }
    this.box(bay, rubber, [0, 0.108, 0.012], [0.232, 0.236, 0.03], 0.009)
    const lower = createScreen('keypad', 0.211, 0.211, false)
    this.mount(lower, [centre, 0.652, -0.534], -0.96)
    lower.object.translateY(0.108).translateZ(0.029)
    const radios = group(p, 'Radios', 0, 0.58, 0.56, -Math.PI / 2)
    this.switchBank(radios, 3, 3, 0.16, 0.18)
  }

  private switchBank(parent: THREE.Group, cols: number, rows: number, w: number, h: number) {
    for (let i = 0; i < cols; i++) for (let j = 0; j < rows; j++) {
      const x = (i - (cols - 1) / 2) * w, y = (j - (rows - 1) / 2) * h
      this.box(parent, slate, [x, y, 0.009], [w - 0.005, h - 0.005, 0.018], 0.005)
      for (const s of [-1, 1]) {
        this.box(parent, rubber, [x + s * 0.031, y + 0.044, 0.02], [0.05, 0.028, 0.01])
        this.box(parent, (i + j) % 4 ? charcoal : 0x477994, [x + s * 0.031, y + 0.044, 0.027], [0.043, 0.019, 0.005])
        this.knob(parent, steel, [x + s * 0.036, y - 0.026, 0.023], 0.019, 0.016)
        if ((i + j) % 3 === 0) this.knob(parent, ivory, [x + s * 0.036, y - 0.026, 0.045], 0.016, 0.038)
        else this.beam(parent, ivory, [x + s * 0.036, y - 0.026, 0.03], [x + s * 0.036, y - 0.044, 0.069], 0.011)
      }
    }
  }

  private overhead() {
    const roof = group(this.fixed, 'OverheadPanel', centre, 2.016, -0.017, 1.37)
    this.box(roof, charcoal, [0, 0, -0.049], [0.91, 1.2, 0.1], 0.02)
    this.switchBank(roof, 5, 6, 0.17, 0.19)
    for (const x of [-0.47, 0.47]) this.box(roof, trim, [x, 0, 0], [0.04, 1.22, 0.076], 0.012)

    // One alpha-tested sheet lets the cabin lighting dim all printed legends together.
    if (typeof document === 'undefined') return
    const canvas = document.createElement('canvas')
    canvas.width = 1700
    canvas.height = 2280
    const ctx = canvas.getContext('2d')
    if (!ctx?.fillText) return
    const rows = [
      ['FLT CONTROL', 'BATTERY', 'EQUIP COOL', 'WINDOW HEAT', 'AIR TEMP'],
      ['SPOILER', 'STANDBY PWR', 'EMER EXIT', 'PROBE HEAT', 'TRIM AIR'],
      ['NAV SOURCE', 'BUS TRANS', 'SIGNS', 'ANTI ICE', 'RECIRC FAN'],
      ['DISPLAYS', 'GENERATOR', 'WIPERS', 'HYD PUMPS', 'PACKS'],
      ['FUEL PUMPS', 'APU GEN', 'LIGHTS', 'ENG START', 'BLEED AIR'],
      ['LANDING', 'TAXI', 'APU', 'POSITION', 'LOGO'],
    ]
    ctx.fillStyle = '#f8efdc'
    ctx.font = 'bold 32px sans-serif'
    ctx.textAlign = 'center'
    rows.forEach((row, j) => row.forEach((label, i) => {
      ctx.fillText(label, 170 + i * 340, 50 + j * 380, 300)
    }))
    const map = new THREE.CanvasTexture(canvas)
    map.colorSpace = THREE.SRGBColorSpace
    map.anisotropy = 8
    const legends = new THREE.Mesh(new THREE.PlaneGeometry(0.85, 1.14),
      new THREE.MeshStandardMaterial({ map, alphaTest: 0.35 }))
    legends.name = 'OverheadLegends'
    legends.position.copy(roof.position)
    legends.rotation.copy(roof.rotation)
    legends.translateZ(0.019)
    this.add(legends)
  }

  private station(x: number) {
    const seat = group(this.fixed, 'Seat', x, 0, 0)
    this.box(seat, charcoal, [0, 0.245, 0.423], [0.405, 0.49, 0.44], 0.03)
    this.box(seat, 0x646a70, [0, 0.51, 0.392], [0.51, 0.119, 0.53], 0.048)
    this.box(seat, 0x646a70, [0, 0.96, 0.69], [0.512, 0.922, 0.157], 0.059).rotation.x = 0.12
    this.box(seat, 0x939492, [0, 1.46, 0.722], [0.367, 0.22, 0.17], 0.056)
    const column = group(this, 'ControlColumn', x, 0.12, -0.175)
    const wheel = group(column, 'Yoke', 0, 0.797, 0.122)
    this.columns.push(column)
    this.wheels.push(wheel)
    this.beam(column, charcoal, [0, 0, 0], [0, 0.797, 0.066], 0.074)
    this.knob(wheel, rubber, [0, 0, -0.03], 0.067, 0.107)
    this.box(wheel, charcoal, [0, -0.007, 0.031], [0.121, 0.117, 0.02], 0.015)
    this.box(wheel, ivory, [0, -0.009, 0.043], [0.089, 0.075, 0.005])
    for (let i = 0; i < 6; i++) this.box(wheel, charcoal, [0, 0.016 - i * 0.01, 0.046], [0.071, 0.003, 0.002])
    for (const s of [-1, 1]) {
      this.box(seat, charcoal, [s * 0.248, 0.79, 0.45], [0.06, 0.069, 0.36], 0.024)
      this.beam(wheel, rubber, [0, 0, 0], [s * 0.125, -0.067, 0], 0.046)
      this.beam(wheel, rubber, [s * 0.125, -0.067, 0], [s * 0.173, -0.022, 0.003], 0.046)
      const grip = this.box(wheel, rubber, [s * 0.173, 0.035, 0.005], [0.049, 0.147, 0.055], 0.02)
      grip.name = s < 0 ? 'YokeLeft' : 'YokeRight'
      this.box(wheel, s < 0 ? red : trim, [s * 0.149, 0.087, 0.017], [0.029, 0.024, 0.035], 0.006)
      const pedal = group(this, 'PedalPivot', x + s * 0.158, 0.047, -0.667)
      this.pedals.push(pedal)
      this.box(pedal, steel, [0, 0.102, 0], [0.039, 0.205, 0.04])
      this.box(pedal, charcoal, [0, 0.213, 0.032], [0.137, 0.16, 0.048], 0.012).name = 'RudderPedal'
    }
  }

  animateControls(pitch: number, roll: number, throttle: number, yaw: number) {
    for (const column of this.columns) column.rotation.x = pitch * 0.155
    for (const wheel of this.wheels) wheel.rotation.z = -roll * 1.35
    this.thrust.rotation.x = (0.5 - throttle) * 0.95
    this.pedals.forEach((p, i) => { p.rotation.x = (i % 2 ? -1 : 1) * yaw * 0.32 })
  }

  updateInstruments(r: CockpitReadings) {
    for (const instrument of this.instruments) instrument.update(r)
    this.gear.rotation.x = (r.gearPosition - 0.5) * 1.3
    this.brake.rotation.x = r.speedBrake ? 0.53 : -0.48
    this.flaps.rotation.x = (r.flaps - 1) * 0.5
  }
}
