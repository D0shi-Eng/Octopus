import { mkdtemp, mkdir, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { inventory } from '@core/tools/inventory'
import { resolveInside } from '@core/util/path'

describe('احتواء المسار', () => {
  it('يرفض الرابط الرمزي الذي يخرج من المشروع', async () => {
    const root = await mkdtemp(path.join(tmpdir(), 'oct-root-'))
    const outside = await mkdtemp(path.join(tmpdir(), 'oct-out-'))
    await writeFile(path.join(root, 'ok.js'), 'export const value = 1\n')
    await writeFile(path.join(outside, 'secret.txt'), 'sk-live-OUTSIDESECRET')
    await symlink(path.join(outside, 'secret.txt'), path.join(root, 'leak.js'))
    await symlink(outside, path.join(root, 'escape-dir'))
    await mkdir(path.join(outside, 'nested'), { recursive: true })
    await writeFile(path.join(outside, 'nested', 'hidden.js'), 'export const apiKey = "sk-live-HIDDENKEY12"\n')

    expect(resolveInside(root, 'leak.js')).toBeNull()
    expect(resolveInside(root, 'escape-dir/nested/hidden.js')).toBeNull()
    expect(resolveInside(root, '../secret.txt')).toBeNull()
    const listed = await inventory(root)
    const dumped = JSON.stringify(listed)
    expect(dumped).not.toContain('OUTSIDESECRET')
    expect(dumped).not.toContain('HIDDENKEY')
    expect(listed.files.some((file) => file.path === 'ok.js')).toBe(true)
    expect(listed.files.some((file) => file.path.includes('leak') || file.path.includes('escape-dir'))).toBe(false)
  })

  it('يبقي ملفاً يبدأ اسمه بنقطتين داخل الجذر', async () => {
    const root = await mkdtemp(path.join(tmpdir(), 'oct-dots-'))
    await writeFile(path.join(root, '..kept.js'), 'export const kept = 1\n')
    const listed = await inventory(root)
    expect(listed.files.some((file) => file.path.endsWith('..kept.js'))).toBe(true)
    expect(resolveInside(root, '..kept.js')).toBeTruthy()
  })
})
