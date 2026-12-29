/**
 * Rebuilds src/renderer/public/models/ from the jets and munitions in code.
 *   node scripts/bake-jets.mjs            the pilot, every jet and the munitions
 *   node scripts/bake-jets.mjs f15c f22   only these jets
 *   node scripts/bake-jets.mjs munitions  only the missiles, bombs, pods, tanks and racks
 * Needs Blender 5.x; set BLENDER_PATH if it is not in the default folder.
 */
import { spawn, spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const { buildSync } = createRequire(import.meta.url)('esbuild')
const models = join(root, 'src/renderer/public/models'), scripts = join(root, 'scripts/blender')
const blender = process.env.BLENDER_PATH ?? 'C:/Program Files/Blender Foundation/Blender 5.2/blender.exe'
if (!existsSync(blender)) throw new Error(`Blender not found at ${blender}; set BLENDER_PATH`)

const ALL = ['f15c', 'f16c', 'fa18c', 'fa18e', 'mig29', 'su27', 'su35', 'f22', 'f35a', 'su57', 'a10c']
const asked = process.argv.slice(2)
for (const id of asked) if (id !== 'munitions' && !ALL.includes(id)) throw new Error(`unknown jet ${id}; one of ${ALL.join(', ')}, or munitions`)
const ids = asked.length ? asked.filter(id => id !== 'munitions') : ALL
/** Each bake uses several cores and about 1.5 GB. */
const AT_ONCE = 3

/** Wait for one of the AT_ONCE bake slots, shared by every copy of this script on the machine. */
async function slot() {
  for (;;) {
    for (let i = 0; i < AT_ONCE; i++) {
      const file = join(tmpdir(), `fsim-bake-slot-${i}`)
      try {
        writeFileSync(file, String(process.pid), { flag: 'wx' })
        return () => rmSync(file, { force: true })
      } catch {
        // Taken; free it if its owner has gone.
        try { process.kill(Number(readFileSync(file, 'utf8')), 0) } catch (e) { if (e.code === 'ESRCH') rmSync(file, { force: true }) }
      }
    }
    await new Promise(r => setTimeout(r, 400))
  }
}

/** Runs a Blender script, showing its output only if it fails. */
function bake(script, args, label) {
  return new Promise((done, fail) => {
    const start = Date.now()
    let log = ''
    const p = spawn(blender, ['-b', '--factory-startup', '--python-exit-code', '1', '--python', join(scripts, script), '--', ...args])
    for (const s of [p.stdout, p.stderr]) s.on('data', d => { log += d })
    p.on('error', fail)
    p.on('close', code => {
      if (code !== 0) return fail(new Error(`${label} failed (${code})\n${log.slice(-4000)}`))
      console.log(`${label}: ${((Date.now() - start) / 1000).toFixed(0)} s  ${log.match(/^TRIANGLES.*$/m)?.[0] ?? ''}`)
      if (process.env.BAKE_TIMES) console.log(log.match(/^STAGE.*$/gm)?.join(' | '))
      done()
    })
  })
}

const size = (dir, files) => files.map(f => `${f} ${(statSync(join(dir, f)).size / 1024).toFixed(0)} KB`).join(', ')
const work = mkdtempSync(join(tmpdir(), 'fsim-jets-'))

/** Bundle one of the exporters and run it. */
function exportModels(script, args) {
  const bundle = join(work, `${script}.mjs`)
  buildSync({ entryPoints: [join(scripts, script)], outfile: bundle, bundle: true, platform: 'node', format: 'esm', logLevel: 'warning' })
  if (spawnSync(process.execPath, [bundle, ...args], { stdio: 'inherit' }).status !== 0) throw new Error(`${script} failed`)
}

async function bakeMunitions() {
  const src = join(work, 'munitions'), out = join(models, 'munitions')
  mkdirSync(src, { recursive: true })
  mkdirSync(out, { recursive: true })
  exportModels('exportMunitions.ts', [src])
  const release = await slot()
  try { await bake('bake_munitions.py', [src, out], 'munitions') } finally { release() }
  console.log(`  ${size(out, ['paint.webp', 'normal.webp', 'orm.webp'])}`)
}

async function bakeJets() {
  // The sculpt takes the longest and rarely changes, so its scene is kept between runs.
  const recipe = createHash('sha1')
  for (const f of ['common.py', 'pilot.py', 'bake_pilot.py']) recipe.update(readFileSync(join(scripts, f)))
  const blend = join(tmpdir(), `fsim-pilot-${recipe.digest('hex').slice(0, 12)}.blend`)
  exportModels('exportJet.ts', [work, ...ids])

  if (!existsSync(blend) || !existsSync(join(models, 'pilot/pilot.glb'))) {
    mkdirSync(join(models, 'pilot'), { recursive: true })
    await bake('bake_pilot.py', [blend, join(models, 'pilot')], 'pilot')
  }
  const queue = [...ids]
  await Promise.all(Array.from({ length: AT_ONCE }, async () => {
    for (let id = queue.shift(); id; id = queue.shift()) {
      const out = join(models, id)
      mkdirSync(out, { recursive: true })
      const release = await slot()
      try { await bake('bake_jet.py', [join(work, id), blend, out], id) } finally { release() }
      console.log(`  ${size(out, [`${id}.glb`, 'paint.webp', 'normal.webp', 'orm.webp'])}`)
    }
  }))
}

try {
  if (!asked.length || asked.includes('munitions')) await bakeMunitions()
  if (ids.length) await bakeJets()
} finally {
  rmSync(work, { recursive: true, force: true })
}
