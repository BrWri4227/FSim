/**
 * Rebuilds src/renderer/public/models/f16c/ from the F-16 in code.
 *   node scripts/bake-f16.mjs
 * Needs Blender 5.x; set BLENDER_PATH if it is not in the default folder.
 */
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, rmSync, statSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const { buildSync } = createRequire(import.meta.url)('esbuild')
const out = join(root, 'src/renderer/public/models/f16c')
const blender = process.env.BLENDER_PATH ?? 'C:/Program Files/Blender Foundation/Blender 5.2/blender.exe'
if (!existsSync(blender)) throw new Error(`Blender not found at ${blender}; set BLENDER_PATH`)

const work = mkdtempSync(join(tmpdir(), 'fsim-f16-'))
const run = (cmd, args) => {
  const r = spawnSync(cmd, args, { stdio: ['ignore', 'inherit', 'inherit'] })
  if (r.status !== 0) throw new Error(`${cmd} failed (${r.status ?? r.error})`)
}
try {
  const bundle = join(work, 'export.mjs')
  buildSync({ entryPoints: [join(root, 'scripts/blender/exportF16.ts')], outfile: bundle, bundle: true, platform: 'node', format: 'esm', logLevel: 'warning' })
  run(process.execPath, [bundle, work])
  mkdirSync(out, { recursive: true })
  run(blender, ['-b', '--factory-startup', '--python-exit-code', '1', '--python', join(root, 'scripts/blender/bake_f16.py'), '--', work, out])
  for (const f of ['f16c.glb', 'normal.webp', 'orm.webp', 'pilot_color.webp', 'pilot_normal.webp', 'manifest.json']) console.log(`${f}: ${(statSync(join(out, f)).size / 1024).toFixed(0)} KB`)
} finally {
  rmSync(work, { recursive: true, force: true })
}
