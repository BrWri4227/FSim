/** Writes code-built jets out for bake_jet.py. Bundled and run by scripts/bake-jets.mjs. */
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import * as THREE from 'three'
import { isBakedSource, jetSourceHash } from '../../src/renderer/aircraftmodels/core/JetAssets'
import { jetLayout, jetPaintHash } from '../../src/renderer/aircraftmodels/core/JetDetails'
import { paintHeight, paintPixels } from '../../src/renderer/aircraftmodels/core/JetPaint'
import { JET_SPECS, type DetailedJetId } from '../../src/renderer/aircraftmodels/core/JetSpecs'
import { createExterior } from '../../src/renderer/scene/PlaceholderMeshes'

const [work, ...ids] = process.argv.slice(2) as [string, ...DetailedJetId[]]
/** Longest side of the panel-line height map, pixels. */
const HEIGHT_MAX = 5120

for (const id of ids) {
  const out = join(work, id)
  mkdirSync(out, { recursive: true })
  const jet = createExterior(id, 'code')
  jet.updateMatrixWorld(true)

  const meshes: object[] = []
  const seen = new Set<string>()
  jet.traverse(o => {
    if (!(o instanceof THREE.Mesh) || !isBakedSource(o)) return
    if (seen.has(o.name)) throw new Error(`${id}: two baked meshes are named ${o.name}`)
    seen.add(o.name)
    const g = o.geometry as THREE.BufferGeometry
    const uv = g.getAttribute('uv')
    meshes.push({
      name: o.name,
      matrix: o.matrixWorld.toArray(),
      position: [...g.getAttribute('position').array],
      normal: [...g.getAttribute('normal').array],
      uv: o.material === jet.mats.skin && uv ? [...uv.array] : null,
      index: g.index ? [...g.index.array] : [...Array(g.getAttribute('position').count).keys()],
    })
  })

  const spec = JET_SPECS[id], layout = jetLayout(jet, id)
  const height = paintHeight(spec.paint, jet.b.shapes, layout, Math.min(200, HEIGHT_MAX / Math.max(layout.w, layout.h)))
  const paint = paintPixels(spec.paint, jet.b.shapes, layout)
  writeFileSync(join(out, 'height.raw'), height.data)
  writeFileSync(join(out, 'paint.raw'), paint.data)
  writeFileSync(join(out, 'jet.json'), JSON.stringify({
    id, hash: jetSourceHash(jet), paintHash: jetPaintHash(jet, id), seat: spec.seat, wide: spec.wide, nozzle: spec.nozzle,
    nozzles: jet.b.nozzles.map((n, i) => ({ ...n, at: jet.nozzleAnchors[i] })),
    height: [height.width, height.height], paint: [paint.width, paint.height], meshes,
  }))
  console.log(`${id}: ${meshes.length} meshes, paint ${paint.width}×${paint.height}`)
}
