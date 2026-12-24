import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts'],
    globals: false,
    // The CAS tests fly whole sorties and take close to vitest's 5 s default on an
    // idle machine, so a busy one or a CI runner went over it.
    testTimeout: 30_000,
    // Stands up the sliver of DOM that renderer construction touches, so entity
    // and scene code can be unit-tested without pulling in jsdom.
    setupFiles: ['src/test/canvasStub.ts'],
  },
})
