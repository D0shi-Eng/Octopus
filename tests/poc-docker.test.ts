/**
 * تكامل حقيقي للبوابة 4: حاوية Docker فعلية بلا شبكة. يحتاج خدمة Docker تعمل؛
 * بدونها يُعلن الاختبار تخطيه صراحة بسبب البيئة (لا يُحسب نجاحاً).
 */
import { cp, mkdtemp, rm } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { loadCatalog } from '@core/agents/load-catalog'
import { scanProject } from '@core/orchestrator/scan'
import { dockerBinary, dockerReady } from '@core/sandbox/docker'

const bin = dockerBinary()
const ready = bin ? await dockerReady(bin) : false

describe.skipIf(!ready)('البوابة 4 في Docker (يتطلب خدمة Docker)', () => {
  it('يثبت eval وXSS وSQLi بالتنفيذ في الحاوية، ولا يكتب داخل المشروع', async () => {
    const root = await mkdtemp(path.join(tmpdir(), 'oct-poc-'))
    try {
      await cp(path.join(process.cwd(), 'examples', 'vulnerable-shop'), root, { recursive: true })
      const { agents } = await loadCatalog(path.join(process.cwd(), 'catalog', 'agents'))
      const report = await scanProject({ root, catalog: agents, provider: null, external: async () => ({ statuses: [], findings: [] }), poc: true })
      const note = report.coverage.scanners.find((item) => item.id === 'poc-sandbox')?.detail
      const executed = report.findings.filter((item) => item.verification?.gates.execution.status === 'pass')
      expect(executed.map((item) => item.verification!.cls).sort(), String(note)).toEqual(expect.arrayContaining(['code-injection', 'sqli', 'xss']))
      expect(report.coverage.scanners.find((item) => item.id === 'poc-sandbox')?.state).toBe('ran')
      expect(existsSync(path.join(root, '.octopus-poc'))).toBe(false)
    } finally {
      await rm(root, { recursive: true, force: true })
    }
  }, 300_000)
})
