/** Writes the code-built F-16 out for bake_f16.py. Bundled and run by scripts/bake-f16.mjs. */
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import * as THREE from 'three'
import { f16SourceHash, isBakedSource } from '../../src/renderer/aircraftmodels/f16c/F16Assets'
import { F16CExterior } from '../../src/renderer/aircraftmodels/f16c/F16CExterior'
import { paintHeight } from '../../src/renderer/aircraftmodels/f16c/F16Paint'

const out = process.argv[2]!
const jet = new F16CExterior({ landingGearDown: true, variant: 'code' })
jet.updateMatrixWorld(true)

const meshes: object[] = []
const seen = new Set<string>()
jet.traverse(o => {
  if (!(o instanceof THREE.Mesh) || !isBakedSource(o)) return
  if (seen.has(o.name)) throw new Error(`two baked meshes are named ${o.name}`)
  seen.add(o.name)
  const g = o.geometry as THREE.BufferGeometry
  const index = g.index ? [...g.index.array] : [...Array(g.getAttribute('position').count).keys()]
  const uv = g.getAttribute('uv')
  meshes.push({
    name: o.name,
    matrix: o.matrixWorld.toArray(),
    position: [...g.getAttribute('position').array],
    normal: [...g.getAttribute('normal').array],
    uv: o.material === jet.skinMaterial && uv ? [...uv.array] : null,
    index,
  })
})

const height = paintHeight(200)
writeFileSync(join(out, 'height.raw'), height.data)
writeFileSync(join(out, 'f16.json'), JSON.stringify({ hash: f16SourceHash(jet), height: [height.width, height.height], meshes }))
console.log(`exported ${meshes.length} meshes, hash ${f16SourceHash(jet)}`)
