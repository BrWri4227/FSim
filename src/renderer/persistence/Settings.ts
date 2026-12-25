import type { SightMode } from '../weapons/AimingPicture'
import type { AISkill } from '../types/mission'
import { AI_SKILLS } from '../ai/AISkillProfiles'
/**
 * Persisted pilot preferences — aircraft/loadout choices and flight options that
 * should survive an app restart. Backed by [Storage].
 */
import { resolveSessionUrl } from '../network/sessionAddress'
import { sanitizeCallsign } from '../../shared/network/validation'
import { getAircraftById } from '../data/aircraft/catalog'
import { getScenarioById } from '../mission/scenarios'
import { readJSON, writeJSON } from './Storage'
import type { PostFXQuality } from '../postfx/PostFXManager'
import { recommendedQuality } from '../postfx/recommendQuality'
import type { TimeOfDayPreset } from '../scene/TimeOfDay'
import type { WeatherPreset } from '../physics/WeatherPresets'
import type { Team } from '../network/MultiplayerTypes'
import { DEFAULT_SESSION_PORT, DEFAULT_TEAM, isTeam, isValidSessionPort } from '../network/MultiplayerTypes'
import { LOADOUT_PRESET_IDS, type LoadoutPreset } from '../data/hardpoints/presets'
import { DEFAULT_PREFLIGHT, sanitizePreflight, type PreflightConfig } from '../data/preflight'

const KEY = 'settings'

/** hardpointId → weaponId, per aircraft. `"none"` is a valid stored value. */
export type LoadoutMap = Record<string, Record<string, string>>

/**
 * A session address the player saved, so the handful of ports they actually run
 * stop being something to memorise. Concurrent sessions on one box are separate
 * processes on separate ports, so the port is what distinguishes them.
 */
export interface SavedServer {
  /** What the player calls it. Falls back to `host:port` when blank. */
  label: string
  host: string
  port: number
}

/** Keeps a stray list in localStorage from growing without bound. */
export const MAX_SAVED_SERVERS = 20

export interface PilotSettings {
  sightMode: SightMode
  aiSkill: AISkill
  lastAircraftId: string | null
  lastScenarioId: string | null
  glocEnabled: boolean
  autoRudder: boolean
  invertPitch: boolean
  /** Helmet-mounted display in the cockpit view, toggled in flight with I. */
  hmdEnabled: boolean
  masterVolume: number
  postFXQuality: PostFXQuality
  lastTimeOfDay: TimeOfDayPreset
  lastWeatherPreset: WeatherPreset
  /** Shown to other players in LAN sessions. Empty falls back to the peer id. */
  callsign: string
  /** Side last chosen in a LAN session. */
  lastTeam: Team
  /** Loadout preset last chosen in the lobby. */
  lastLoadoutPreset: LoadoutPreset
  loadoutByAircraft: LoadoutMap
  /** Fuel load, dispenser split, CMDS program and bingo from the loadout screen. */
  preflight: PreflightConfig
  /** Port last used to host or join. Doubles as the session picker. */
  lastSessionPort: number
  /** Address last joined, so the field is not empty on every visit. */
  lastJoinHost: string
  /** The player's own bookmarks. Not a directory — nothing discovers these. */
  savedServers: SavedServer[]
}

export const DEFAULT_SETTINGS: PilotSettings = {
  sightMode: 'COMBINED',
  aiSkill: 'REGULAR',
  lastAircraftId: null,
  lastScenarioId: null,
  // Off by default: a newcomer who greys out in their first hard turn has no way
  // to connect the blackout to the G they pulled. Opt in once they know the game.
  glocEnabled: false,
  autoRudder: true,
  invertPitch: false,
  hmdEnabled: true,
  // Leaves headroom over the voice chat the group will be on.
  masterVolume: 0.8,
  postFXQuality: 'HIGH',
  lastTimeOfDay: 'DAY',
  lastWeatherPreset: 'CLEAR',
  callsign: '',
  lastTeam: DEFAULT_TEAM,
  lastLoadoutPreset: 'BALANCED',
  loadoutByAircraft: {},
  preflight: DEFAULT_PREFLIGHT,
  lastSessionPort: DEFAULT_SESSION_PORT,
  lastJoinHost: '127.0.0.1',
  savedServers: [],
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value)
}

function validHost(value: unknown, port: number): value is string {
  if (typeof value !== 'string' || value.length > 255) return false
  try {
    resolveSessionUrl(value, port)
    return true
  } catch {
    return false
  }
}

function sanitizeLoadouts(raw: unknown): LoadoutMap {
  if (!isRecord(raw)) return {}
  const result: LoadoutMap = {}
  for (const [id, selection] of Object.entries(raw)) {
    if (!getAircraftById(id) || !isRecord(selection)) continue
    result[id] = Object.fromEntries(Object.entries(selection).filter(
      (entry): entry is [string, string] => typeof entry[1] === 'string' && entry[1].length <= 100,
    ))
  }
  return result
}

// Migrate partial v1 records field by field. Unknown fields never override defaults.
function sanitizeSettings(raw: unknown): PilotSettings {
  const s = isRecord(raw) ? raw : {}
  const d = DEFAULT_SETTINGS
  const port = isValidSessionPort(s.lastSessionPort) ? s.lastSessionPort : d.lastSessionPort
  return {
    lastAircraftId: typeof s.lastAircraftId === 'string' && getAircraftById(s.lastAircraftId) ? s.lastAircraftId : null,
    lastScenarioId: typeof s.lastScenarioId === 'string' && getScenarioById(s.lastScenarioId) ? s.lastScenarioId : null,
    sightMode: oneOf(s.sightMode, ['COMBINED', 'PIPPER_ONLY'], d.sightMode),
    aiSkill: oneOf(s.aiSkill, AI_SKILLS, d.aiSkill),
    glocEnabled: typeof s.glocEnabled === 'boolean' ? s.glocEnabled : d.glocEnabled,
    autoRudder: typeof s.autoRudder === 'boolean' ? s.autoRudder : d.autoRudder,
    invertPitch: typeof s.invertPitch === 'boolean' ? s.invertPitch : d.invertPitch,
    hmdEnabled: typeof s.hmdEnabled === 'boolean' ? s.hmdEnabled : d.hmdEnabled,
    masterVolume: typeof s.masterVolume === 'number' && s.masterVolume >= 0 && s.masterVolume <= 1
      ? s.masterVolume : d.masterVolume,
    postFXQuality: oneOf(s.postFXQuality, ['HIGH', 'MEDIUM', 'LOW'], d.postFXQuality),
    lastTimeOfDay: oneOf(s.lastTimeOfDay, ['DAWN', 'DAY', 'DUSK', 'NIGHT'], d.lastTimeOfDay),
    lastWeatherPreset: oneOf(s.lastWeatherPreset, ['CLEAR', 'SCATTERED', 'BROKEN', 'OVERCAST'], d.lastWeatherPreset),
    callsign: sanitizeCallsign(s.callsign),
    lastTeam: isTeam(s.lastTeam) ? s.lastTeam : d.lastTeam,
    lastLoadoutPreset: oneOf(s.lastLoadoutPreset, LOADOUT_PRESET_IDS, d.lastLoadoutPreset),
    loadoutByAircraft: sanitizeLoadouts(s.loadoutByAircraft),
    preflight: sanitizePreflight(s.preflight),
    lastSessionPort: port,
    lastJoinHost: validHost(s.lastJoinHost, port) ? s.lastJoinHost.trim() : d.lastJoinHost,
    savedServers: sanitizeSavedServers(s.savedServers),
  }
}

function oneOf<T extends string>(value: unknown, options: readonly T[], fallback: T): T {
  return options.find(option => option === value) ?? fallback
}

export function loadSettings(): PilotSettings {
  const raw = readJSON<unknown>(KEY, {})
  const settings = sanitizeSettings(raw)
  // Nothing chosen yet: start from what this machine's GPU can carry.
  if (!isRecord(raw) || raw.postFXQuality === undefined) settings.postFXQuality = recommendedQuality()
  return settings
}

/**
 * localStorage is hand-editable and survives across versions, so treat the
 * stored list as untrusted input rather than as a `SavedServer[]`.
 */
function sanitizeSavedServers(raw: unknown): SavedServer[] {
  if (!Array.isArray(raw)) return []
  const out: SavedServer[] = []
  for (const entry of raw) {
    if (typeof entry !== 'object' || entry === null) continue
    const { label, host, port } = entry as Partial<SavedServer>
    if (!isValidSessionPort(port) || !validHost(host, port)) continue
    out.push({
      label: typeof label === 'string' ? label.slice(0, 40) : '',
      host: host.trim().slice(0, 255),
      port,
    })
    if (out.length >= MAX_SAVED_SERVERS) break
  }
  return out
}

/** Shallow-merge a patch into the stored settings and persist. Returns the merged value. */
export function saveSettings(patch: Partial<PilotSettings>): PilotSettings {
  const merged = sanitizeSettings({ ...loadSettings(), ...patch })
  writeJSON(KEY, merged)
  return merged
}

/** Persist the weapon selection for one aircraft without disturbing other fields. */
export function saveLoadoutFor(aircraftId: string, selection: Record<string, string>): void {
  const current = loadSettings()
  current.loadoutByAircraft[aircraftId] = { ...selection }
  writeJSON(KEY, current)
}

export function loadoutFor(aircraftId: string): Record<string, string> {
  return loadSettings().loadoutByAircraft[aircraftId] ?? {}
}
