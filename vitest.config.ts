import { availableParallelism } from 'node:os'
import { defineConfig } from 'vitest/config'
import { BaseSequencer, type TestSpecification } from 'vitest/node'

// Cold CI runners have no timing history. Spread the slow suites over the
// shards and start them first so real-time match timers overlap other work.
const slowSuites = [
  'AttackAssessor', 'CoopMission.integration', 'CasSortie', 'GameServer',
  'CoopCas.integration', 'Handover.integration', 'CoopCasDepartures.integration',
  'countermeasures', 'CoopCasRadio.integration', 'CoopCasGrade.integration',
  'FullSession.integration', 'CoopCasRespawn.integration', 'HitRate.integration',
  'CoopCasDebrief.integration', 'CoopCasMarks.integration', 'jetVariants',
].map(name => '/' + name + '.test.ts')

function priority(file: TestSpecification): number {
  const index = slowSuites.findIndex(suffix => file.moduleId.endsWith(suffix))
  return index < 0 ? slowSuites.length : index
}

class CiSequencer extends BaseSequencer {
  async shard(files: TestSpecification[]) {
    const { index, count } = this.ctx.config.shard!
    // Never depend on runner-local cache or filesystem order for membership.
    return [...files]
      .sort((a, b) => priority(a) - priority(b) || (a.moduleId < b.moduleId ? -1 : a.moduleId > b.moduleId ? 1 : 0))
      .filter((_, i) => i % count === index - 1)
  }

  async sort(files: TestSpecification[]) {
    return (await super.sort(files)).sort((a, b) => priority(a) - priority(b))
  }
}

export default defineConfig({
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts'],
    globals: false,
    pool: 'threads',
    maxWorkers: Math.min(8, Math.max(2, availableParallelism() - 1)),
    sequence: process.env.CI ? { sequencer: CiSequencer } : {},
    // The CAS tests fly whole sorties and take close to vitest's 5 s default on an
    // idle machine, so a busy one or a CI runner went over it.
    testTimeout: 30_000,
    // Stands up the sliver of DOM that renderer construction touches, so entity
    // and scene code can be unit-tested without pulling in jsdom.
    setupFiles: ['src/test/canvasStub.ts'],
  },
})
