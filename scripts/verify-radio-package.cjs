#!/usr/bin/env node
// Checks the radio clip catalog against the source tree, the Vite build and an
// unpacked Windows package:
//
//   node scripts/verify-radio-package.cjs release/win-unpacked
const crypto = require('crypto')
const fs = require('fs')
const path = require('path')

const root = path.resolve(__dirname, '..')
const manifestPath = path.join(root, 'src/renderer/audio/radioManifest.json')
const SPEAKERS = ['jtac', 'wingman', 'awacs', 'player']
/** What the clips were generated from: the game's words, CAS missions included. */
const CATALOGS = ['tools/tts/catalog.json', 'tools/tts/cas11.json']
const DIRECTIONS = ['north', 'north_east', 'east', 'south_east', 'south', 'south_west', 'west', 'north_west']
/** Every step from `from` to `to`, both ends in. */
const steps = (from, to, by) => Array.from({ length: (to - from) / by + 1 }, (_, i) => from + i * by)
/** The CAS JTAC: the 9-lines, the marks and damage reports, and the attack calls. */
const CAS = [
  ...['open_field', 'timber_edge', 'timber_column', 'depot_ridge']
    .flatMap(task => steps(1, 9, 1).map(line => `brief_${task}_line${line}`)),
  'check_fire', 'mark_on_the_way', 'mark_on_top', 'from_mark', 'from_smoke',
  'no_effect', 'damage_only', 'no_targets_destroyed', 'no_targets_remaining', 'destroyed', 'remaining',
  ...['tank', 'truck', 'shelter'].flatMap(unit => [`unit_${unit}`, `unit_${unit}s`]),
  ...steps(1, 6, 1).map(count => `count_${count}`),
  ...DIRECTIONS.map(direction => `dir_${direction}`),
  ...[...steps(50, 500, 50), ...steps(600, 900, 100), ...steps(1000, 9000, 1000)].map(metres => `m_${metres}`),
  'abort', 'wrong_lock', 'wrong_hit', 'from_vehicle', 'from_hits', 'checkfire_friendlies',
  ...['ordnance', 'heading', 'min', 'max', 'sector', 'target'].flatMap(why => [`why_${why}_mid`, `why_${why}_end`]),
].map(id => `jtac.${id}`)
/**
 * Every clip the game can ask for, with the voice check and the development
 * 9-line. Named here, apart from the manifest and catalogs, so that a clip
 * dropped from both is still missed.
 */
const REQUIRED = [
  ...CAS,
  'jtac.sample',
  'player.splash_one',
  ...['fox2', 'guns', 'splash_one', 'hit_ejecting', 'going_down'].map(c => `wingman.${c}`),
  ...['bandit_bra', 'for', 'angels', 'incoming_missile', 'bandit_nose'].map(c => `awacs.${c}`),
  ...Array.from({ length: 10 }, (_, d) => `awacs.digit_${d}`),
  ...Array.from({ length: 9 }, (_, i) => `jtac.brief_dev_line${i + 1}`),
]

/** PCM layout and peak level of a WAV file; throws if it is not playable. */
function readWav(bytes) {
  if (bytes.length < 44 || bytes.toString('ascii', 0, 4) !== 'RIFF' || bytes.toString('ascii', 8, 12) !== 'WAVE') {
    throw new Error('not a RIFF/WAVE file')
  }
  let format
  let data
  for (let at = 12; at + 8 <= bytes.length;) {
    const id = bytes.toString('ascii', at, at + 4)
    const size = bytes.readUInt32LE(at + 4)
    if (at + 8 + size > bytes.length) throw new Error(`truncated ${id.trim()} chunk`)
    const body = bytes.subarray(at + 8, at + 8 + size)
    if (id === 'fmt ') {
      format = {
        code: body.readUInt16LE(0),
        channels: body.readUInt16LE(2),
        rate: body.readUInt32LE(4),
        bits: body.readUInt16LE(14),
      }
    } else if (id === 'data') data = body
    at += 8 + size + (size % 2)
  }
  if (!format || !data || data.length < 2) throw new Error('missing format or empty audio data')
  if (format.code !== 1 || format.channels !== 1 || format.bits !== 16) throw new Error('not 16-bit mono PCM')
  let peak = 0
  for (let i = 0; i + 1 < data.length; i += 2) peak = Math.max(peak, Math.abs(data.readInt16LE(i)))
  return { ...format, durationSec: data.length / 2 / format.rate, peak: peak / 32768 }
}

function checkManifest(manifest, errors) {
  if (manifest.directory !== 'radio/') errors.push(`unexpected clip directory ${manifest.directory}`)
  const seen = new Set()
  const voices = new Map()
  for (const clip of manifest.clips) {
    if (seen.has(clip.id)) errors.push(`duplicate id ${clip.id}`)
    seen.add(clip.id)
    if (!/^[a-z]+\.[a-z0-9_]+$/.test(clip.id)) errors.push(`invalid id ${clip.id}`)
    // The file name is fixed by the id, so no entry can point outside the folder.
    if (clip.file !== `${clip.id}.wav`) errors.push(`invalid path for ${clip.id}: ${clip.file}`)
    if (!SPEAKERS.includes(clip.speaker) || !clip.id.startsWith(`${clip.speaker}.`)) {
      errors.push(`wrong speaker for ${clip.id}: ${clip.speaker}`)
    }
    if (!clip.voice || !clip.phrase || !clip.spoken) errors.push(`${clip.id} lacks voice, phrase or spoken form`)
    voices.set(clip.speaker, (voices.get(clip.speaker) ?? new Set()).add(clip.voice))
  }
  for (const id of REQUIRED) if (!seen.has(id)) errors.push(`required clip ${id} is not in the manifest`)
  for (const [speaker, used] of voices) {
    if (used.size !== 1) errors.push(`${speaker} has more than one voice: ${[...used]}`)
  }
  const distinct = new Set(['jtac', 'wingman', 'awacs'].map(s => [...(voices.get(s) ?? [])][0]))
  if (distinct.size !== 3) errors.push('JTAC, wingman and AWACS must have three different voices')
  checkAuthored(manifest, errors)
}

/** The manifest holds exactly the authored clips, saying and showing what was authored. */
function checkAuthored(manifest, errors) {
  const authored = new Map()
  for (const name of CATALOGS) {
    for (const clip of JSON.parse(fs.readFileSync(path.join(root, name), 'utf8')).clips) {
      if (authored.has(clip.id)) errors.push(`duplicate id ${clip.id} in the catalogs`)
      authored.set(clip.id, clip)
    }
  }
  const listed = new Set()
  for (const clip of manifest.clips) {
    listed.add(clip.id)
    const want = authored.get(clip.id)
    if (!want) errors.push(`${clip.id} is in the manifest but was never authored`)
    else {
      for (const field of ['speaker', 'phrase', 'spoken']) {
        if (clip[field] !== want[field]) errors.push(`${clip.id}: ${field} differs from the catalog`)
      }
    }
  }
  for (const id of authored.keys()) if (!listed.has(id)) errors.push(`authored clip ${id} is not in the manifest`)
}

function checkClips(manifest, label, directory, errors) {
  if (!fs.existsSync(directory)) {
    errors.push(`${label}: missing folder ${directory}`)
    return
  }
  for (const clip of manifest.clips) {
    const file = path.join(directory, path.basename(clip.file))
    try {
      const bytes = fs.readFileSync(file)
      const wav = readWav(bytes)
      if (wav.rate !== manifest.sampleRate) throw new Error(`sample rate ${wav.rate}`)
      if (Math.abs(wav.durationSec - clip.durationSec) > 0.01) throw new Error(`duration ${wav.durationSec.toFixed(3)}s`)
      if (wav.peak < 0.05) throw new Error('silent')
      if (crypto.createHash('sha256').update(bytes).digest('hex') !== clip.sha256) throw new Error('SHA-256 differs from the manifest')
    } catch (err) {
      errors.push(`${label}: ${clip.id}: ${err.code === 'ENOENT' ? 'missing' : err.message}`)
    }
  }
  const listed = new Set(manifest.clips.map(c => c.file))
  for (const name of fs.readdirSync(directory)) {
    if (!listed.has(name)) errors.push(`${label}: file not in the manifest: ${name}`)
  }
}

function main() {
  const unpacked = process.argv[2]
  if (!unpacked) {
    console.error('usage: node scripts/verify-radio-package.cjs <unpacked app folder>')
    process.exit(2)
  }
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'))
  const errors = []
  checkManifest(manifest, errors)
  const resources = path.resolve(unpacked, 'resources')
  const folders = [
    ['source', path.join(root, 'src/renderer/public/sounds/radio')],
    ['build', path.join(root, 'dist-electron/renderer/sounds/radio')],
    ['package', path.join(resources, 'app.asar.unpacked/dist-electron/renderer/sounds/radio')],
  ]
  for (const [label, directory] of folders) checkClips(manifest, label, directory, errors)

  // The catalog compiled into the packaged renderer must be this one, or the
  // package is stale. asar stores files uncompressed, so its text is searchable.
  const asar = path.join(resources, 'app.asar')
  if (!fs.existsSync(asar)) errors.push(`package: missing ${asar}`)
  else {
    const packed = fs.readFileSync(asar)
    const stale = manifest.clips.filter(c => !packed.includes(c.sha256)).map(c => c.id)
    if (stale.length) errors.push(`package: the bundled catalog lacks ${stale.join(', ')}`)
  }

  if (errors.length) {
    console.error(errors.join('\n'))
    console.error(`FAIL: ${errors.length} problem(s)`)
    process.exit(1)
  }
  console.log(`OK: ${manifest.clips.length} clips verified in source, build and package (${unpacked})`)
}

module.exports = { REQUIRED, checkManifest, checkClips }
if (require.main === module) main()
