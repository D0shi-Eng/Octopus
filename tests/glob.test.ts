import { describe, expect, it } from 'vitest'
import { matchAnyGlob, matchGlob } from '@core/tools/glob'

describe('مطابقة الأنماط', () => {
  it('تطابق الامتدادات والأقواس', () => {
    expect(matchGlob('**/*.{js,ts}', 'src/app.ts')).toBe(true)
    expect(matchGlob('**/*.{js,ts}', 'src/app.py')).toBe(false)
    expect(matchGlob('**/Dockerfile', 'Dockerfile')).toBe(true)
    expect(matchGlob('**/Dockerfile', 'src/Dockerfile')).toBe(true)
    expect(matchGlob('**/Dockerfile', 'src/NotDockerfile')).toBe(false)
    expect(matchAnyGlob(['**/*.py', '**/*.go'], 'main.go')).toBe(true)
  })
})
