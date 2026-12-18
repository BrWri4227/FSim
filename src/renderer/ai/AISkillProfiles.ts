import type { AISkill } from '../types/mission'

export const AI_SKILLS = ['ROOKIE', 'REGULAR', 'VETERAN', 'ACE'] as const satisfies readonly AISkill[]
export const AI_SKILL_LABELS: Record<AISkill, string> = {
  ROOKIE: 'Rookie', REGULAR: 'Regular', VETERAN: 'Veteran', ACE: 'Ace',
}

interface PilotProfile {
  reactionSec: number
  visualRangeScale: number
  pullScale: number
  aimErrorDeg: number
  burstSec: number
  advancedPursuit: boolean
  overshootClosure: number
  aggression: number
  defenseDuration: number
  mistakeChance: number
}

export const AI_PROFILES: Record<AISkill, Readonly<PilotProfile>> = {
  ROOKIE:  { reactionSec: 0.9, visualRangeScale: 0.80, pullScale: 0.70, aimErrorDeg: 2.4, burstSec: 0.28, advancedPursuit: false, overshootClosure: 105, aggression: 0.78, defenseDuration: 0.55, mistakeChance: 0.27 },
  REGULAR: { reactionSec: 0.5, visualRangeScale: 1.00, pullScale: 1.00, aimErrorDeg: 0.7, burstSec: 0.45, advancedPursuit: true,  overshootClosure: 70,  aggression: 1.00, defenseDuration: 0.80, mistakeChance: 0.08 },
  VETERAN: { reactionSec: 0.3, visualRangeScale: 1.10, pullScale: 0.94, aimErrorDeg: 0.4, burstSec: 0.54, advancedPursuit: true,  overshootClosure: 62,  aggression: 1.10, defenseDuration: 0.90, mistakeChance: 0.04 },
  ACE:     { reactionSec: 0.2, visualRangeScale: 1.20, pullScale: 0.90, aimErrorDeg: 0.2, burstSec: 0.62, advancedPursuit: true,  overshootClosure: 53,  aggression: 1.20, defenseDuration: 1.00, mistakeChance: 0.01 },
}
