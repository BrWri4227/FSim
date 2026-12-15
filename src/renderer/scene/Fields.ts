export interface Field {
  name: string
  north: number
  east: number
  elevation: number
  half: number
}

export const HOME: Field = { name: 'Home', north: 0, east: 0, elevation: 50, half: 2500 }
export const SATELLITES: Field[] = [
  { name: 'Cape Coast', north: 31000, east: 33500, elevation: 32, half: 1750 },
  { name: 'Pine Valley', north: -35000, east: -10000, elevation: 480, half: 1600 },
  { name: 'West Outpost', north: -21000, east: -33000, elevation: 190, half: 1450 },
  { name: 'Gull Island', north: 45000, east: 49000, elevation: 19, half: 1300 },
]
export const FIELDS = [HOME, ...SATELLITES]

export function nearestField(n: number, e: number): Field {
  let best = HOME, distance = Infinity
  for (const field of FIELDS) {
    const d = (n - field.north) ** 2 + (e - field.east) ** 2
    if (d < distance) { distance = d; best = field }
  }
  return best
}

export function approachStart(field: Field, referenceKts: number) {
  // A little excess speed for configuration changes and density at height.
  const speed = (referenceKts + 14) / 1.94384 * (1 + (field.elevation + 333) / 20000)
  return {
    positionNED: [field.north - field.half - 6000, field.east, -field.elevation - 333] as [number, number, number],
    velocityNED: [speed, 0, speed * Math.tan(Math.PI / 60)] as [number, number, number],
  }
}
