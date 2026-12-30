/**
 * Ballpark sustained level turn rate (deg/s) vs combat CAS from EM-style charts.
 * Higher ω toward corner; F/A-18 capped lower by 7.5g structural limit in this sim.
 */
const SUSTAINED_TURN_RATE_DEG_S: Record<string, { min: number; max: number }> = {
  f22:   { min: 18, max: 28 },
  f35a:  { min: 14, max: 22 },
  f16c:  { min: 16, max: 26 },
  f15c:  { min: 14, max: 24 },
  fa18c: { min: 12, max: 21 },
  fa18e: { min: 12, max: 20 },
  mig29: { min: 17, max: 27 },
  su57:  { min: 17, max: 28 },
  su27:  { min: 16, max: 26 },
  su35:  { min: 16, max: 27 },
  // Straight-wing attacker: ballpark band, set when the A-10C was tuned. See the
  // sustainedTurn condition and its provenance in envelopes.ts.
  a10c:  { min: 10, max: 18 },
  // Airliner: 2.5 g is all the turn there is.
  b738:  { min: 4, max: 11 },
}

export function sustainedTurnRateRefDegS(specId: string): { min: number; max: number } | undefined {
  return SUSTAINED_TURN_RATE_DEG_S[specId]
}

/** Ids with a turn-table entry; exists for rosterCompleteness.test.ts. */
export function sustainedTurnTableIds(): readonly string[] {
  return Object.keys(SUSTAINED_TURN_RATE_DEG_S)
}
