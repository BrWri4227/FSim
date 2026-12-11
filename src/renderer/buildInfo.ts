import { UNKNOWN_BUILD } from '../shared/network/MultiplayerTypes'

/** Injected by electron.vite.config.ts. Absent under vitest and the browser-only renderer. */
declare const __APP_BUILD__: string | undefined

/** This build's id (`version+commit`), or `dev` where there is none to report. */
export const APP_BUILD: string =
  typeof __APP_BUILD__ === 'string' && __APP_BUILD__.length > 0 ? __APP_BUILD__ : UNKNOWN_BUILD
