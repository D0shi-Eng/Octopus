import { mkdtemp, mkdir, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { dispatchReadTool } from '@core/agents/tool-dispatch'
import { isEnvPath, isSensitivePath } from '@core/tools/sensitive'
import { spawnCaptured } from '@core/tools/spawn-file'
import { isTrustedSender } from '@shared/ipc-sender'

describe('حماية الملفات الحساسة', () => {
  it('يكشف ملف البيئة بمسار ويندوز وبحروف كبيرة', () => {
    expect(isSensitivePath('config\\.env')).toBe(true)
    expect(isSensitivePath('.ENV')).toBe(true)
    expect(isSensitivePath('a\\.env.production')).toBe(true)
    expect(isSensitivePath('.env.example')).toBe(false)
  })

  it('يكشف المفاتيح الخاصة وملفات الاعتماد', () => {
    for (const file of ['id_rsa', '.ssh/id_ed25519', 'certs/server.pem', 'tls.key', 'store.p12', 'cert.pfx', '.npmrc', '.pypirc', '.netrc', '.git-credentials']) {
      expect(isSensitivePath(file), file).toBe(true)
    }
    expect(isSensitivePath('id_rsa.pub')).toBe(false)
    expect(isSensitivePath('src/keyboard.ts')).toBe(false)
  })

  it('isEnvPath يبقى خاصاً بملفات البيئة', () => {
    expect(isEnvPath('x/.env')).toBe(true)
    expect(isEnvPath('server.pem')).toBe(false)
  })

  it('read_file يرفض ملف البيئة الممرَّر بفاصل ويندوز أو بمسار ملتف', async () => {
    const root = await mkdtemp(path.join(tmpdir(), 'oct-sens-'))
    await mkdir(path.join(root, 'config'), { recursive: true })
    await writeFile(path.join(root, 'config', '.env'), 'TOKEN=sk-live-SECRETVALUE')
    for (const rel of ['config\\.env', 'config/./.env', 'src/../config/.env']) {
      const result = (await dispatchReadTool('read_file', { path: rel }, root, [])) as Record<string, unknown>
      expect(JSON.stringify(result), rel).not.toContain('SECRETVALUE')
    }
  })
})

describe('مصدر نداءات IPC', () => {
  it('يقبل صفحة التطبيق وخادم التطوير فقط', () => {
    expect(isTrustedSender('file:///C:/Program%20Files/Octopus/resources/app.asar/out/renderer/index.html', undefined)).toBe(true)
    expect(isTrustedSender('http://localhost:5173/', 'http://localhost:5173')).toBe(true)
    expect(isTrustedSender('http://localhost:5173/', undefined)).toBe(false)
    expect(isTrustedSender('https://evil.example/renderer/index.html', undefined)).toBe(false)
    expect(isTrustedSender('file:///C:/tmp/evil.html', undefined)).toBe(false)
    expect(isTrustedSender(undefined, undefined)).toBe(false)
  })
})

describe('حدود مخرجات العمليات', () => {
  it('المهلة تنهي العملية وتعيد timedOut', async () => {
    const started = Date.now()
    const result = await spawnCaptured(process.execPath, ['-e', 'setTimeout(()=>{},60000)'], { timeoutMs: 500 })
    expect(result.timedOut).toBe(true)
    expect(Date.now() - started).toBeLessThan(10_000)
  })

  it('لا يجمع مخرجات بلا حد في الذاكرة', async () => {
    const script = 'const b="x".repeat(1<<20);for(let i=0;i<40;i++)process.stdout.write(b)'
    const result = await spawnCaptured(process.execPath, ['-e', script], { timeoutMs: 20_000 })
    expect(result.exitCode).toBe(0)
    expect(result.stdout.length).toBeLessThanOrEqual(12_000)
  })
})
