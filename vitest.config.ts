import { resolve } from 'node:path'
import { defineConfig } from 'vitest/config'

/** الاختبارات تستورد النواة مباشرة بلا نافذة إلكترون. */
export default defineConfig({
  resolve: { alias: { '@core': resolve('src/core'), '@shared': resolve('src/shared') } },
  test: { environment: 'node', include: ['tests/**/*.test.ts'], setupFiles: ['tests/setup-state.ts'], testTimeout: 30_000 }
})
