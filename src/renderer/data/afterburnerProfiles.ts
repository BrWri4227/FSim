/**
 * How each jet's afterburner looks: plume size, colour, shock-diamond train.
 *
 * Nozzle radii match each exterior model's own nozzle mesh (`b.nozzle` rOut),
 * so the flame fills the nozzle it comes out of. The rest is from photo and
 * video reference:
 *
 * - Shock diamonds come from slightly over-expanded supersonic exhaust and
 *   glow because unburnt fuel reignites at each shock. More diamonds and a
 *   longer train mean a bigger, higher-pressure-ratio engine (the F-35's F135
 *   regularly shows eight to ten).
 * - Flame colour depends heavily on camera white balance, so the distinctions
 *   here are kept modest: US engines (F100, F110, F404, F414, F135) are most
 *   often seen with a pink-violet to blue core inside an orange sheath;
 *   Russian engines (RD-33, AL-31F, AL-41F1) are most often photographed
 *   with a fuller orange-yellow plume.
 * - The F-22's 2D nozzles flatten the plume and mix it with ambient air
 *   quickly for infrared stealth, so its flame is flatter, shorter and fainter,
 *   with banded hot zones rather than round diamonds.
 */

export interface AfterburnerProfile {
  /** Exit radius (m). For a 2D nozzle this is the half-width. */
  nozzleRadiusM: number
  /** Plume height ÷ width at the nozzle; 1 for round nozzles. */
  aspect: number
  /** Length of a full-afterburner plume, in nozzle radii. */
  lengthRadii: number
  /** Core flame colour at the nozzle and at the tip (linear RGB 0..1). */
  coreBase: [number, number, number]
  coreTip: [number, number, number]
  /** Outer sheath colour at the nozzle and at the tip. */
  outerBase: [number, number, number]
  outerTip: [number, number, number]
  /** Shock diamonds visible in the core at full afterburner. */
  diamonds: number
  /** Diamond brightness, 0..1.5. */
  diamondGain: number
  /** Overall plume brightness multiplier. */
  intensity: number
}

const US_CORE_BASE: [number, number, number] = [1.0, 0.85, 0.95]
const US_CORE_TIP: [number, number, number] = [0.55, 0.45, 1.0]
const US_OUTER_BASE: [number, number, number] = [1.0, 0.55, 0.3]
const US_OUTER_TIP: [number, number, number] = [0.85, 0.25, 0.45]

const RU_CORE_BASE: [number, number, number] = [1.0, 0.95, 0.75]
const RU_CORE_TIP: [number, number, number] = [1.0, 0.6, 0.3]
const RU_OUTER_BASE: [number, number, number] = [1.0, 0.6, 0.2]
const RU_OUTER_TIP: [number, number, number] = [0.9, 0.3, 0.1]

export const AFTERBURNER_PROFILES: Record<string, AfterburnerProfile> = {
  // F100-PW-220, twin. Long plume, pink-violet core, clear diamonds.
  f15c: {
    nozzleRadiusM: 0.47, aspect: 1, lengthRadii: 17,
    coreBase: US_CORE_BASE, coreTip: US_CORE_TIP, outerBase: US_OUTER_BASE, outerTip: US_OUTER_TIP,
    diamonds: 5, diamondGain: 1.0, intensity: 1.0,
  },
  // F110-GE-129, single. Big single torch, orange sheath, bright diamonds.
  f16c: {
    nozzleRadiusM: 0.46, aspect: 1, lengthRadii: 19,
    coreBase: [1.0, 0.88, 0.9], coreTip: [0.65, 0.45, 1.0], outerBase: [1.0, 0.58, 0.28], outerTip: [0.9, 0.3, 0.35],
    diamonds: 6, diamondGain: 1.1, intensity: 1.1,
  },
  // F119, twin 2D nozzles. Flattened, short, faint; banded rather than round.
  f22: {
    nozzleRadiusM: 0.5, aspect: 0.5, lengthRadii: 11,
    coreBase: [1.0, 0.9, 0.8], coreTip: [0.8, 0.55, 0.75], outerBase: [1.0, 0.6, 0.35], outerTip: [0.7, 0.3, 0.35],
    diamonds: 4, diamondGain: 0.45, intensity: 0.7,
  },
  // F135, single, the largest fighter engine flying. Very long, very bright,
  // long diamond train.
  f35a: {
    nozzleRadiusM: 0.55, aspect: 1, lengthRadii: 22,
    coreBase: [1.0, 0.95, 0.95], coreTip: [0.6, 0.55, 1.0], outerBase: [1.0, 0.62, 0.32], outerTip: [0.85, 0.3, 0.45],
    diamonds: 9, diamondGain: 1.3, intensity: 1.25,
  },
  // F404, twin. Smaller engine: shorter plume, orange with a pink core.
  fa18c: {
    nozzleRadiusM: 0.42, aspect: 1, lengthRadii: 15,
    coreBase: US_CORE_BASE, coreTip: [0.75, 0.45, 0.85], outerBase: US_OUTER_BASE, outerTip: US_OUTER_TIP,
    diamonds: 5, diamondGain: 0.9, intensity: 0.9,
  },
  // F414, twin. Hotter than the F404; famous for vivid blue-violet diamonds.
  fa18e: {
    nozzleRadiusM: 0.42, aspect: 1, lengthRadii: 17,
    coreBase: [0.95, 0.85, 1.0], coreTip: [0.45, 0.45, 1.0], outerBase: US_OUTER_BASE, outerTip: US_OUTER_TIP,
    diamonds: 6, diamondGain: 1.3, intensity: 1.05,
  },
  // RD-33, twin, widely spaced. Orange-yellow, moderate length, soft diamonds.
  mig29: {
    nozzleRadiusM: 0.45, aspect: 1, lengthRadii: 16,
    coreBase: RU_CORE_BASE, coreTip: RU_CORE_TIP, outerBase: RU_OUTER_BASE, outerTip: RU_OUTER_TIP,
    diamonds: 4, diamondGain: 0.75, intensity: 1.0,
  },
  // AL-31F, twin. Long, full orange plume.
  su27: {
    nozzleRadiusM: 0.52, aspect: 1, lengthRadii: 19,
    coreBase: RU_CORE_BASE, coreTip: RU_CORE_TIP, outerBase: RU_OUTER_BASE, outerTip: RU_OUTER_TIP,
    diamonds: 5, diamondGain: 0.9, intensity: 1.1,
  },
  // AL-41F1S (117S), twin vectoring nozzles. Brighter, yellower core than the
  // AL-31F.
  su35: {
    nozzleRadiusM: 0.54, aspect: 1, lengthRadii: 20,
    coreBase: [1.0, 0.97, 0.85], coreTip: [1.0, 0.7, 0.4], outerBase: [1.0, 0.65, 0.25], outerTip: [0.9, 0.35, 0.15],
    diamonds: 6, diamondGain: 1.0, intensity: 1.15,
  },
  // AL-41F1 (izdeliye 117), twin, widely spaced. Like the Su-35, slightly
  // paler and with a faint violet tip.
  su57: {
    nozzleRadiusM: 0.52, aspect: 1, lengthRadii: 20,
    coreBase: [1.0, 0.96, 0.9], coreTip: [0.9, 0.6, 0.75], outerBase: [1.0, 0.62, 0.28], outerTip: [0.85, 0.32, 0.3],
    diamonds: 6, diamondGain: 1.0, intensity: 1.15,
  },
  // TF34-GE-100A, twin, no afterburner. The entry exists so the roster table is
  // complete and sizes the nozzle glow; AfterburnerEffect never lights a flame
  // for an engine whose afterburnerThrottleMin is 1 (the intensity is 0 as well).
  a10c: {
    nozzleRadiusM: 0.34, aspect: 1, lengthRadii: 1,
    coreBase: US_CORE_BASE, coreTip: US_CORE_TIP, outerBase: US_OUTER_BASE, outerTip: US_OUTER_TIP,
    diamonds: 0, diamondGain: 0, intensity: 0,
  },
  // CFM56-7B, twin, no afterburner: sizes the nozzle glow only.
  b738: {
    nozzleRadiusM: 0.45, aspect: 1, lengthRadii: 1,
    coreBase: US_CORE_BASE, coreTip: US_CORE_TIP, outerBase: US_OUTER_BASE, outerTip: US_OUTER_TIP,
    diamonds: 0, diamondGain: 0, intensity: 0,
  },
}

/** Fallback for any airframe without its own entry. */
export const DEFAULT_AFTERBURNER_PROFILE: AfterburnerProfile = AFTERBURNER_PROFILES.f15c!

export function getAfterburnerProfile(aircraftId: string): AfterburnerProfile {
  return AFTERBURNER_PROFILES[aircraftId] ?? DEFAULT_AFTERBURNER_PROFILE
}
