/**
 * A CAS sortie (from the air start unless told otherwise) with the jet's own weapons working, and the
 * handles the report tests need. Files using it mock the explosion pools and
 * the kneeboard themselves (vi.mock is per file).
 */
import { createSeededRng } from '../renderer/combat/rng'
import { BOMB_SPECS } from '../renderer/data/weapons/bombs'
import type { MapPoint } from '../renderer/mission/cas/Brief'
import { PASS_QUIET_SEC } from '../renderer/mission/cas/CasBda'
import { OPEN_FIELD } from '../renderer/mission/scenarios'
import { getTerrainHeightAtNED } from '../renderer/scene/TerrainHeight'
import type { Vec3 } from '../renderer/types/common'
import type { ScenarioDescriptor } from '../renderer/types/mission'
import { casStartScenario, type CasStart } from '../renderer/ui/CasBriefingScreen'
import { DT, launchSortie, settle, type SortieOptions } from './casSession'

const ground = (p: MapPoint): number => getTerrainHeightAtNED([p.north, p.east, 0])

export async function casSortie(
  scenario: ScenarioDescriptor, options: SortieOptions & { start?: CasStart } = {},
) {
  const s = await launchSortie(casStartScenario(scenario, options.start ?? 'air'), { weapons: true, ...options })
  s.controls.fireGun = false
  s.player.state.invincible = true // The air defences are not what is on trial.
  s.player.gun.setRng(createSeededRng(1))
  s.player.rockets.setRng(createSeededRng(2))
  s.player.bombs.setRng(createSeededRng(3))

  const units = [...s.em.getGroundTargets()]
  const place = (unit: (typeof units)[number]): MapPoint =>
    ({ north: unit.state.positionNED[0], east: unit.state.positionNED[1] })
  /** Open ground well clear of every unit. */
  const clear: MapPoint = { north: place(units[0]!).north - 900, east: place(units[0]!).east - 900 }

  /** The jet is held south of `at`, nose on it, above it. */
  const aim = { at: clear }
  const pose = () => {
    const backM = 600
    const heightM = 200
    const speed = 150
    const pitch = -Math.atan2(heightM, backM)
    const q: [number, number, number, number] = [Math.cos(pitch / 2), 0, Math.sin(pitch / 2), 0]
    const velocity: Vec3 = [speed * Math.cos(pitch), 0, -speed * Math.sin(pitch)]
    const position: Vec3 = [aim.at.north - backM, aim.at.east, -(ground(aim.at) + heightM)]
    Object.assign(s.player.state, {
      positionNED: position, velocityNED: velocity, attitudeQuat: q, onGround: false,
      sv: [...position, ...velocity, ...q, 0, 0, 0],
    })
  }
  const fly = async (ticks: number) => {
    for (let i = 0; i < ticks; i++) {
      pose()
      s.flight.tick(DT)
    }
    await settle()
  }
  const flySec = (sec: number) => fly(Math.round(sec / DT))
  /** Squeeze the trigger at a point for a few ticks. */
  const burst = async (at: MapPoint, ticks = 20) => {
    aim.at = at
    s.controls.fireGun = true
    await fly(ticks)
    s.controls.fireGun = false
  }
  /** Let a bomb go over a point, from a standstill so that it falls onto it. */
  const bomb = (id: string, at: MapPoint, aboveM: number, aimNED?: Vec3) => {
    s.player.bombs.drop(
      BOMB_SPECS[id]!, [at.north, at.east, -(ground(at) + aboveM)], [0, 0, 0], [1, 0, 0, 0], undefined, aimNED)
  }
  const kill = (...dead: typeof units) => { for (const unit of dead) unit.applyDamage(1e9) }
  /** An impact of the player's own, as a weapon reports one. */
  const impact = (at: MapPoint = clear) => s.bus.emit({
    kind: 'IMPACT', shooterId: 'player', weaponId: 'gau8', weaponClass: 'GUN', impactNED: [at.north, at.east, 0],
  })
  /** The damage reports put on the radio. */
  const reports = () => s.radio.calls.filter(call => /remaining/i.test(call.text))
  const said = () => reports().map(call => call.text)
  /** Long enough for an open pass to close. */
  const quiet = () => flySec(PASS_QUIET_SEC + 1)

  return { ...s, units, place, clear, aim, fly, flySec, burst, bomb, kill, impact, reports, said, quiet }
}

/** Open Field, with its units by name. */
export async function openFieldSortie(options: SortieOptions = {}) {
  const s = await casSortie(OPEN_FIELD, options)
  const tanks = s.units.filter(u => u.spec.id === 't90')
  const truck = s.units.find(u => u.spec.id === 'ural')!
  const aaa = s.units.find(u => u.spec.id === 'zu232')!
  return { ...s, tanks, truck, aaa }
}
