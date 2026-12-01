import { mkdtemp, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { loadCatalog } from '@core/agents/load-catalog'
import { scanProject } from '@core/orchestrator/scan'
import { auditLibraries } from '@core/scanners/libraries'
import { inventory } from '@core/tools/inventory'
import type { ExternalScan } from '@core/scanners/external'

const roots: string[] = []
const quiet: ExternalScan = { statuses: [{ id: 'npm-audit', state: 'skipped' }, { id: 'semgrep', state: 'skipped' }], findings: [] }

afterEach(async () => {
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })))
})

async function temp(): Promise<string> {
  const root = await mkdtemp(path.join(tmpdir(), 'oct-full-'))
  roots.push(root)
  return root
}

describe('تغطية الملفات الكبيرة والثنائية', () => {
  it('يجرد ملفاً أكبر من 2 ميغابايت حتى لو تجاهله git', async () => {
    const root = await temp()
    const body = `${'a'.repeat(200)}\n`.repeat(Math.ceil(2_200_000 / 201))
    await writeFile(path.join(root, 'planted.js'), body)
    await writeFile(path.join(root, '.gitignore'), 'planted.js\n')
    const listed = await inventory(root)
    const file = listed.files.find((item) => item.path === 'planted.js')
    expect(file).toBeTruthy()
    expect(file!.size).toBeGreaterThan(2_000_000)
    expect(file!.zone).toBe('project')
  })

  it('يجد سراً في نهاية ملف أكبر من 180 كيلوبايت و2 ميغابايت', async () => {
    const root = await temp()
    const pad = `${'a'.repeat(200)}\n`.repeat(Math.ceil(2_200_000 / 201))
    await writeFile(path.join(root, 'planted.js'), `${pad}export const apiKey = "sk-live-ENDOFFILE01";\n`)
    const size = (await stat(path.join(root, 'planted.js'))).size
    expect(size).toBeGreaterThan(2_000_000)
    const { agents } = await loadCatalog(path.join(process.cwd(), 'catalog', 'agents'))
    const report = await scanProject({
      root,
      catalog: agents,
      provider: null,
      limits: { maxAgents: 1 },
      external: async () => quiet
    })
    const secret = report.findings.find((finding) => finding.ruleId === 'hardcoded-secret-node' && finding.file === 'planted.js')
    expect(secret).toBeTruthy()
    const covered = report.coverage.files.find((file) => file.path === 'planted.js')
    expect(covered?.mode).toBe('full-text')
    expect(covered?.bytesScanned).toBe(covered?.size)
    expect(covered?.bytesScanned).toBe(size)
    expect(report.coverage.truncated).toBe(false)
    expect(JSON.stringify(report)).not.toContain('ENDOFFILE01')
  })

  it('لا يُسقط ملفاً بامتداد ثنائي من التغطية', async () => {
    const root = await temp()
    const payload = Buffer.concat([Buffer.from('MZ'), Buffer.from('eval(payload)', 'latin1'), Buffer.alloc(32)])
    await writeFile(path.join(root, 'payload.exe'), payload)
    const { agents } = await loadCatalog(path.join(process.cwd(), 'catalog', 'agents'))
    const report = await scanProject({
      root,
      catalog: agents,
      provider: null,
      limits: { maxAgents: 1 },
      external: async () => quiet
    })
    const covered = report.coverage.files.find((file) => file.path === 'payload.exe')
    expect(covered?.mode).toBe('binary')
    expect(covered?.bytesScanned).toBe(payload.length)
    const finding = report.findings.find((item) => item.file === 'payload.exe')
    expect(finding).toBeTruthy()
    expect(finding?.title).not.toMatch(/trojan|worm|virus/i)
    expect(finding?.explanation).toContain('sha256')
  })

  it('لا يخترع إصداراً إن فشل السجل، ويذكر الرقم الذي رجع', async () => {
    const root = await temp()
    await writeFile(path.join(root, 'package.json'), JSON.stringify({ dependencies: { 'left-pad': '1.2.3' } }))
    const listed = await inventory(root)
    const offline = await auditLibraries(root, listed.files, 'en', async () => {
      throw new Error('offline')
    })
    expect(offline.findings).toEqual([])
    expect(offline.status.state).toBe('failed')
    expect(offline.status.detail).not.toMatch(/\d+\.\d+\.\d+/)
    const online = await auditLibraries(root, listed.files, 'en', async () => new Response(JSON.stringify({ version: '1.3.0' }), { status: 200 }))
    expect(online.findings[0]?.explanation).toContain('1.2.3')
    expect(online.findings[0]?.explanation).toContain('1.3.0')
  })
})
