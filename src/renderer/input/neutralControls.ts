import type { ControlInputs } from '../types/aircraft'

/**
 * A hands-off control frame, with any subset overridden.
 *
 * Every producer of {@link ControlInputs} that is not the pilot's own hands —
 * each AI behaviour, each physics test — used to spell out all two dozen fields
 * inline, so adding one field meant editing sixteen call sites and the compiler
 * was the only thing keeping them in step. Build from here instead and set only
 * what the caller actually commands.
 */
export function neutralControls(overrides: Partial<ControlInputs> = {}): ControlInputs {
  return {
    pitch: 0,
    roll: 0,
    yaw: 0,
    throttle: 0,
    fireGun: false,
    fireMissile: false,
    cycleMissile: false,
    cyclePrevWeapon: false,
    dispenseFlare: false,
    dispenseChaff: false,
    cmdsCycleProgram: false,
    cmdsCycleMode: false,
    toggleGear: false,
    cycleFlaps: false,
    brakeHeld: false,
    parkingBrakeToggle: false,
    tailhookToggle: false,
    catapultAction: false,
    speedBrakeToggle: false,
    radarAirGroundToggle: false,
    radarSelectNext: false,
    radarLockTarget: false,
    radarUnlock: false,
    ejectRequested: false,
    fuelDumpToggle: false,
    gLimiterToggle: false,
    jettisonStores: false,
    tgpToggle: false,
    tgpLock: false,
    tgpUnlock: false,
    tgpSnap: false,
    podControlToggle: false,
    podSlewX: 0,
    podSlewY: 0,
    podZoomStep: 0,
    podRecenter: false,
    podHelpToggle: false,
    laserToggle: false,
    wingmanEngage: false,
    wingmanCover: false,
    wingmanRTB: false,
    wingmanRejoin: false,
    lookBack: false,
    padlockToggle: false,
    apMaster: false,
    apHdg: false,
    apNav: false,
    apAlt: false,
    apVs: false,
    apFlc: false,
    apSpd: false,
    apHdgBug: 0,
    apAltBug: 0,
    apSpdBug: 0,
    ...overrides,
  }
}
