/** Writes the code-built munitions out for bake_munitions.py. Bundled and run by scripts/bake-jets.mjs. */
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { ATLAS, paintAtlas } from '../../src/renderer/weapons/munitions/MunitionKit'
import { munitionHashes, munitionLibrary } from '../../src/renderer/weapons/munitions/Munitions'

const work = process.argv[2]!
const { shapes, placed } = munitionLibrary()
const { color, height, surface } = paintAtlas(placed)
writeFileSync(join(work, 'paint.raw'), color)
writeFileSync(join(work, 'height.raw'), height)
writeFileSync(join(work, 'surface.raw'), surface)

const { shape, paint } = munitionHashes()
const boxes = [...placed.values()]
writeFileSync(join(work, 'munitions.json'), JSON.stringify({
  size: ATLAS, shapeHash: shape, paintHash: paint,
  swatches: boxes.filter(b => b.island.swatch).map(b => [b.x, b.y, b.w, b.h]),
  meshes: [...shapes].map(([name, { paint: g }]) => ({
    name, position: [...g.getAttribute('position').array], normal: [...g.getAttribute('normal').array],
    uv: [...g.getAttribute('uv').array], index: [...g.index!.array],
  })),
}))
const used = boxes.reduce((n, b) => n + b.w * b.h, 0) / ATLAS ** 2
console.log(`munitions: ${shapes.size} shapes, ${boxes.length} patches, ${Math.round(Math.max(...boxes.map(b => b.pxPerM)))} px/m, ${Math.round(used * 100)}% of the atlas`)
for (const [id, s] of shapes) if (process.env.BAKE_TIMES) console.log(`  ${id}: ${(s.paint.index!.count + (s.glass?.index?.count ?? 0)) / 3} triangles`)
