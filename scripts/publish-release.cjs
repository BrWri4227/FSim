#!/usr/bin/env node
/**
 * Publish the built Windows installer as a GitHub release that installed
 * copies will auto-update from (src/main/updater.ts).
 *
 *   npm run release:win                       # CI, build, package, publish
 *   node scripts/publish-release.cjs notes.md # publish only, with release notes
 *
 * Uploads the three files electron-updater needs: the installer, its blockmap
 * (for small differential downloads) and latest.yml (the version manifest it
 * polls). A release without latest.yml is invisible to the updater.
 *
 * Needs the GitHub CLI (`gh`), signed in with push access. Refuses to publish
 * from a dirty tree or a commit that isn't on GitHub, because the build ID baked
 * into the app (version+commit) must name a commit everyone can see.
 */
const { execFileSync } = require('child_process')
const { existsSync, readFileSync } = require('fs')
const { join } = require('path')

const root = join(__dirname, '..')
const run = (cmd, args, opts = {}) =>
  execFileSync(cmd, args, { cwd: root, stdio: ['ignore', 'pipe', 'inherit'], ...opts }).toString().trim()
const fail = msg => { console.error(`publish-release: ${msg}`); process.exit(1) }

const { version } = JSON.parse(readFileSync(join(root, 'package.json'), 'utf-8'))
const tag = `v${version}`
const exe = `FSim-Setup-${version}.exe`
const files = [exe, `${exe}.blockmap`, 'latest.yml'].map(f => join(root, 'release', f))
for (const f of files) if (!existsSync(f)) fail(`missing ${f} — run npm run dist:win first`)

const manifest = readFileSync(files[2], 'utf-8')
if (!manifest.includes(`version: ${version}`) || !manifest.includes(exe)) {
  fail(`release/latest.yml does not describe ${exe}; rebuild with npm run dist:win`)
}

if (run('git', ['status', '--porcelain', '--untracked-files=no'])) fail('working tree has uncommitted changes')
const head = run('git', ['rev-parse', 'HEAD'])
run('git', ['fetch', '-q', 'origin'])
if (!run('git', ['branch', '-r', '--contains', head])) fail(`commit ${head.slice(0, 7)} is not pushed to GitHub`)

const existingTag = run('git', ['tag', '--list', tag])
if (existingTag) {
  if (run('git', ['rev-list', '-n', '1', tag]) !== head) fail(`tag ${tag} already exists on another commit; bump the version`)
} else {
  run('git', ['tag', '-a', tag, '-m', `FSim ${version}`])
}
execFileSync('git', ['push', '-q', 'origin', tag], { cwd: root, stdio: 'inherit' })

const notes = process.argv[2]
const args = ['release', 'create', tag, ...files, '--verify-tag', '--latest', '--title', `FSim ${version}`]
args.push(...(notes ? ['--notes-file', notes] : ['--generate-notes']))
execFileSync('gh', args, { cwd: root, stdio: 'inherit' })
console.log(`Published ${tag}. Installed copies from 0.2.3 on will offer it from the main menu.`)
