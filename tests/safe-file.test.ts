import { mkdtemp, readFile, symlink, writeFile } from 'node:fs/promises'
import { spawnSync } from 'node:child_process'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { readJson } from '@core/skills/audit-tools'
import { readBoundedUtf8, SafeFileError, vendorNoFollowAvailable, writeBoundedUtf8 } from '@core/skills/safe-file'

describe('قراءة التدقيق بلا تتبع رابط', () => {
  it('يبقي رفض واجهة Cloudflare حين لا تتوفر أعلام النظام', () => {
    const source = readFileSyncVendor()
    expect(source).toContain('OS no-follow and nonblocking input protection is unavailable')
    expect(source).not.toContain("platform === 'win32'")
  })

  it('يقرأ ملفاً عادياً ويرفض الرابط والخروج والحجم', async () => {
    expect(vendorNoFollowAvailable()).toBe(process.platform !== 'win32')
    const root = await mkdtemp(path.join(tmpdir(), 'octopus-safe-'))
    const file = path.join(root, 'notes', 'findings.json')
    await writeBoundedUtf8(root, file, '{"ok":true}\n', 100)
    expect(readBoundedUtf8(root, file, 100)).toBe('{"ok":true}\n')
    const nested = path.join(root, '.octopus', 'security-audit', 'findings.json')
    writeBoundedUtf8(root, nested, '[]\n', 100)
    expect(await readFile(nested, 'utf8')).toBe('[]\n')
    expect(await readJson(root, file)).toEqual({ ok: true })
    expect(() => readBoundedUtf8(root, path.join(root, '..', 'secret.txt'), 100)).toThrow(SafeFileError)
    await writeFile(path.join(root, 'outside-target.txt'), 'secret-value')
    await symlink(path.join(root, 'outside-target.txt'), path.join(root, 'leak.json'))
    expect(() => readBoundedUtf8(root, path.join(root, 'leak.json'), 100)).toThrow(/symlink/)
    const outside = await mkdtemp(path.join(tmpdir(), 'octopus-out-'))
    await symlink(outside, path.join(root, 'linked-dir'))
    expect(() => readBoundedUtf8(root, path.join(root, 'linked-dir', 'x.json'), 100)).toThrow(/symlink/)
    expect(() => writeBoundedUtf8(root, file, 'x'.repeat(101), 100)).toThrow(/exceeds/)
    expect(await readFile(path.join(root, 'leak.json'), 'utf8')).toBe('secret-value')
  })

  it('يرفض أنبوباً إن أمكن إنشاؤه', async () => {
    if (process.platform === 'win32') return
    const root = await mkdtemp(path.join(tmpdir(), 'octopus-fifo-'))
    const fifo = path.join(root, 'pipe.json')
    const made = spawnSync('mkfifo', [fifo])
    if (made.status !== 0) return
    expect(() => readBoundedUtf8(root, fifo, 100)).toThrow(/regular file/)
  })
})

function readFileSyncVendor(): string {
  return spawnSync(process.execPath, ['-e', "process.stdout.write(require('node:fs').readFileSync('catalog/skills/security-audit/validate-findings.cjs','utf8'))"], { encoding: 'utf8' }).stdout
}
