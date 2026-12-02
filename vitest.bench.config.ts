import { resolve } from 'node:path'
import { defineConfig } from 'vitest/config'

/** قياس الدقة على مجموعة موسومة. منفصل عن اختبارات القبول لأنه يكتب نتائج. */
export default defineConfig({
  resolve: { alias: { '@core': resolve('src/core'), '@shared': resolve('src/shared') } },
  test: { environment: 'node', include: ['bench/**/*.bench.ts', 'bench/**/*.live.ts'], setupFiles: ['tests/setup-state.ts'], testTimeout: 120_000 }
})
