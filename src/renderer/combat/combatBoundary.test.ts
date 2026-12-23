/**
 * The combat/ folder is render-free: a server can run the hit checks with plain
 * objects, no three, no DOM.
 *
 * Rule, for every non-test `.ts` module in src/renderer/combat (any depth):
 *  - a value import (anything but `import type` / an all-`type` brace list)
 *    must come from './', '../types/' or '../../shared/combat/';
 *  - and it must never be the three package, or a path through /ui/, /audio/,
 *    /scene/, /entities/ or utils/MathUtils.
 * Type-only imports may point anywhere: TypeScript erases them.
 *
 * The scanner is a few regexes over the source text, so it is checked against
 * synthetic sources first: a scanner that silently finds nothing would pass.
 */
import { describe, expect, it } from 'vitest'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'

const COMBAT_DIR = fileURLToPath(new URL('.', import.meta.url))

const ALLOWED_PREFIXES = ['./', '../types/', '../../shared/combat/']
const FORBIDDEN_FRAGMENTS = ['/ui/', '/audio/', '/scene/', '/entities/', 'utils/MathUtils']

interface ImportRef {
  specifier: string
  statement: string
}

function stripComments(src: string): string {
  return src
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .split('\n')
    .map((line) => line.replace(/^\s*\/\/.*$/, ''))
    .join('\n')
}

/** True when a brace list holds only `type X` members (TypeScript elides the import). */
function allInlineTypes(clause: string): boolean {
  const brace = /^\{([\s\S]*)\}$/.exec(clause.trim())
  if (!brace) return false
  const members = brace[1]!.split(',').map((m) => m.trim()).filter((m) => m.length > 0)
  return members.length > 0 && members.every((m) => /^type\s/.test(m))
}

/** Every import or re-export in `src` that survives to runtime. */
function valueImports(src: string): ImportRef[] {
  const code = stripComments(src)
  const out: ImportRef[] = []

  // import X from '...', import { a, type B } from '...', import * as N from '...'
  // export { a } from '...', export * from '...'
  const fromRe = /^\s*(import|export)\s+(type\s+)?([^'";]*?)\s+from\s+['"]([^'"]+)['"]/gm
  for (const m of code.matchAll(fromRe)) {
    const isTypeOnly = m[2] !== undefined || allInlineTypes(m[3]!)
    if (!isTypeOnly) out.push({ specifier: m[4]!, statement: m[0].trim() })
  }

  // Side-effect import: import '...'
  for (const m of code.matchAll(/^\s*import\s+['"]([^'"]+)['"]/gm)) {
    out.push({ specifier: m[1]!, statement: m[0].trim() })
  }

  // Dynamic import(...) at runtime. A bare `import('x').T` in a type position
  // (no await, followed by a dot) is a type reference and is erased.
  for (const m of code.matchAll(/(await\s+)?import\(\s*['"]([^'"]+)['"]\s*\)(\s*\.)?/g)) {
    const typePosition = m[1] === undefined && m[3] !== undefined
    if (!typePosition) out.push({ specifier: m[2]!, statement: m[0].trim() })
  }

  return out
}

/** Why a value import breaks the render-free rule, or null when it is fine. */
function violation(specifier: string): string | null {
  if (specifier === 'three' || specifier.startsWith('three/')) return 'imports the three package'
  const fragment = FORBIDDEN_FRAGMENTS.find((f) => specifier.includes(f))
  if (fragment) return `imports through ${fragment}`
  if (!ALLOWED_PREFIXES.some((p) => specifier.startsWith(p))) return "is not under './', '../types/' or '../../shared/combat/'"
  return null
}

function combatModules(dir: string): string[] {
  const files: string[] = []
  for (const name of readdirSync(dir)) {
    const full = join(dir, name)
    if (statSync(full).isDirectory()) files.push(...combatModules(full))
    else if (name.endsWith('.ts') && !name.endsWith('.test.ts') && !name.endsWith('.d.ts')) files.push(full)
  }
  return files.sort()
}

describe('boundary scanner self-check', () => {
  it('finds value imports and ignores type-only ones', () => {
    const src = [
      "import * as THREE from 'three'",
      "import type { Aircraft } from '../entities/Aircraft'",
      "import { type Vec3, type Quat } from '../types/common'",
      "import { isAirframeLost } from '../types/damage'",
      "import { DEFAULT_AIR_HIT_VOLUME, type HitVolume } from './HitVolume'",
      'import {',
      '  playSound,',
      "} from '../audio/Sounds'",
      "export { foo } from '../ui/Hud'",
      "import '../scene/sideEffect'",
      "const m = await import('../entities/Bomb')",
      "type Q = import('../entities/Aircraft').Aircraft",
      "// import { nope } from 'three'",
      "/* import { nope } from '../ui/x' */",
    ].join('\n')
    expect(valueImports(src).map((r) => r.specifier)).toEqual([
      'three',
      '../types/damage',
      './HitVolume',
      '../audio/Sounds',
      '../ui/Hud',
      '../scene/sideEffect',
      '../entities/Bomb',
    ])
  })

  it('flags each forbidden specifier and allows the local prefixes', () => {
    expect(violation('three')).not.toBeNull()
    expect(violation('three/examples/jsm/foo')).not.toBeNull()
    expect(violation('../ui/Hud')).not.toBeNull()
    expect(violation('../audio/Sounds')).not.toBeNull()
    expect(violation('../scene/TerrainHeight')).not.toBeNull()
    expect(violation('../entities/Aircraft')).not.toBeNull()
    expect(violation('../utils/MathUtils')).not.toBeNull()
    expect(violation('../weapons/Warhead')).not.toBeNull()
    expect(violation('node:fs')).not.toBeNull()
    expect(violation('./HitVolume')).toBeNull()
    expect(violation('../types/damage')).toBeNull()
  })

  it('combat code may import the shared combat rules and nothing else outside', () => {
    expect(violation('../../shared/combat/groundRules')).toBeNull()
    for (const outside of [
      '../../shared/network/validation', '../../shared/registry/ids', '../../shared/combat',
      '../mission/scenarios', '../data/groundTargets/catalog', '../network/MultiplayerClient',
    ]) {
      expect(violation(outside), outside).not.toBeNull()
    }
  })
})

describe('combat/ is render-free', () => {
  const modules = combatModules(COMBAT_DIR)

  it('finds the combat modules', () => {
    const names = modules.map((f) => relative(COMBAT_DIR, f).replace(/\\/g, '/'))
    expect(names).toEqual(expect.arrayContaining(['HitResolver.ts', 'Hittable.ts', 'HitVolume.ts', 'CombatEvents.ts']))
  })

  for (const file of modules) {
    const name = relative(COMBAT_DIR, file).replace(/\\/g, '/')
    it(`${name} value-imports only from the allowed folders`, () => {
      const bad = valueImports(readFileSync(file, 'utf8'))
        .map((r) => ({ ...r, why: violation(r.specifier) }))
        .filter((r) => r.why !== null)
        .map((r) => `${r.statement}  <- ${r.why}`)
      expect(bad).toEqual([])
    })
  }

  it('HitResolver loads and runs with no document and plain objects', async () => {
    const g = globalThis as { document?: unknown }
    const saved = g.document
    // The suite-wide canvas stub defines `document`; take it away so any
    // DOM touch while loading or running the resolver throws.
    delete g.document
    try {
      const { proximityFuse, pointProximity, blastTargets } = await import('./HitResolver')
      const target = {
        entityId: 't1',
        kind: 'AIR' as const,
        targetClass: 'FIGHTER' as const,
        positionNED: [10, 9, -5000] as [number, number, number],
        velocityNED: [-300, 0, 0] as [number, number, number],
        volume: { shape: 'SPHERE' as const, radiusM: 5 },
        isDestroyed: () => false,
      }
      const fuse = proximityFuse([0, 0, -5000], [900, 0, 0], target, 1 / 60, 12)
      expect(fuse.detonate).toBe(true)
      expect(fuse.missDistanceM).toBeCloseTo(9, 6)
      expect(pointProximity([10, 9, -5000], target, 1)).not.toBeNull()
      expect(blastTargets([0, 0, -5000], 20, [target])).toHaveLength(1)
      expect(g.document).toBeUndefined()
    } finally {
      g.document = saved
    }
  })
})
