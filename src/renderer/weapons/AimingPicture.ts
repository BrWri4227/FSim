import type { Aircraft } from '../entities/Aircraft'
import type { AircraftState, GunSpec } from '../types/aircraft'
import { offAxisDeg, quatRotateVec, v3len, v3sub } from '../utils/MathUtils'
import { GunSight } from './GunSight'

export type SightMode = 'COMBINED' | 'PIPPER_ONLY'

const ACQUIRE_RANGE_M = 2000
const ACQUIRE_CONE_DEG = 30

export class AimingPicture {
  mode: SightMode = 'COMBINED'
  target: Aircraft | null = null
  private lossRemainingSec = 0
  private explicitId: string | null = null
  private cycleRequested = false

  get noTrack(): boolean { return this.lossRemainingSec > 1e-9 }

  constructor(private readonly sight = new GunSight()) {}

  requestTargetCycle(): void { this.cycleRequested = true }

  clear(): void {
    this.target = null
    this.explicitId = null
    this.cycleRequested = false
    this.lossRemainingSec = 0
    this.sight.clear()
  }

  cycleMode(): SightMode {
    this.mode = this.mode === 'COMBINED' ? 'PIPPER_ONLY' : 'COMBINED'
    return this.mode
  }

  get solution() { return this.sight.solution }
  get wingspanM(): number { return this.target?.spec.mass.wingspanM ?? 0 }

  update(
    dt: number,
    own: AircraftState,
    opponents: readonly Aircraft[],
    gun: GunSpec | null,
    lockedId: string | null,
    selectedId: string | null,
  ): void {
    const nose = quatRotateVec(own.attitudeQuat, [1, 0, 0])
    const contacts = opponents.flatMap(target => {
      if (target.state === own || target.state.ejected || target.damage.structuralFailure) return []
      const offset = v3sub(target.state.positionNED, own.positionNED)
      const range = v3len(offset)
      if (!Number.isFinite(range) || range === 0 || !target.state.velocityNED.every(Number.isFinite)) return []
      return [{ target, range, angle: offAxisDeg(nose, offset) }]
    })
    const visual = contacts.filter(contact => contact.range <= ACQUIRE_RANGE_M && contact.angle <= ACQUIRE_CONE_DEG)
    const retained = visual.find(contact => contact.target.entityId === this.target?.entityId)
    const directed = [lockedId, selectedId].map(id => contacts.find(contact =>
      contact.target.entityId === id && contact.range <= (gun?.maxRangeM ?? 0) && contact.angle <= 90,
    )).find(contact => contact !== undefined)
    visual.sort((a, b) => a.range - b.range || (a.target.entityId < b.target.entityId ? -1 : Number(a.target.entityId > b.target.entityId)))
    if (this.cycleRequested) {
      const current = visual.findIndex(contact => contact.target.entityId === this.target?.entityId)
      this.explicitId = visual.length ? visual[(current + 1) % visual.length]!.target.entityId : null
      this.cycleRequested = false
    }
    const explicit = visual.find(contact => contact.target.entityId === this.explicitId)
    if (this.target && !explicit && !retained && (this.explicitId !== null || directed?.target.entityId !== this.target.entityId)) {
      this.target = null
      this.explicitId = null
      this.lossRemainingSec = 1.2
    } else {
      this.target = (explicit ?? retained ?? directed ?? visual[0])?.target ?? null
      this.lossRemainingSec = this.target ? 0 : Math.max(0, this.lossRemainingSec - Math.max(0, dt))
    }
    this.sight.updateTarget(dt, own, gun, this.target)
  }
}
