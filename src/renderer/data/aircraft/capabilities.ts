import type { AircraftSpec } from '../../types/aircraft'

/**
 * Whether the airframe carries a search radar. Reads the aircraft's sensor
 * data: a spec that says nothing about its sensors has one, which is every jet
 * on the roster except the ones that declare `sensors.radar: false`.
 *
 * Shared by the entity layer (the radar only runs when fitted) and the mission
 * text and menus (which word themselves for a jet without one).
 */
export function hasOnboardRadar(spec: Pick<AircraftSpec, 'sensors'>): boolean {
  return spec.sensors?.radar !== false
}
