import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

describe('تثبيت إصدار Electron', () => {
  it('يعلن 45.2.3 بلا مدى ويرفض الشجرة المدموجة', () => {
    const pkg = JSON.parse(readFileSync('package.json', 'utf8')) as { devDependencies: { electron: string } }
    expect(pkg.devDependencies.electron).toBe('45.2.3')
    expect(readFileSync('electron-builder.yml', 'utf8')).toMatch(/electronVersion:\s*45\.2\.3/)
    const output = execFileSync(process.execPath, ['scripts/assert-electron-pin.mjs'], { encoding: 'utf8' })
    expect(output).toContain('45.2.3')
  })
})