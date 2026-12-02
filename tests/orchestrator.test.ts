import { cp, mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { loadCatalog } from '@core/agents/load-catalog'
import { FixSession } from '@core/orchestrator/fix-session'
import { scanProject } from '@core/orchestrator/scan'
import { ScriptedProvider } from '@core/providers/scripted'
import type { ExternalScan } from '@core/scanners/external'

const sample = path.join(process.cwd(), 'examples', 'vulnerable-shop')
const roots: string[] = []
const quiet: ExternalScan = {
  statuses: [
    { id: 'npm-audit', state: 'skipped' },
    { id: 'semgrep', state: 'skipped' }
  ],
  findings: []
}

async function copySample(): Promise<string> {
  const root = await mkdtemp(path.join(tmpdir(), 'oct-scan-'))
  await cp(sample, root, { recursive: true })
  roots.push(root)
  return root
}

afterEach(async () => {
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })))
})

describe('المنسق', () => {
  it('يفحص المشروع التجريبي ويحجب السر ويوقف الإصلاح بصدق', async () => {
    const root = await copySample()
    const { agents } = await loadCatalog(path.join(process.cwd(), 'catalog', 'agents'))
    const provider = new ScriptedProvider([
      () => [
        {
          type: 'text',
          text: '{"findings":[{"severity":"medium","title":"خصم يُطرح كقيمة","explanation":"الدالة تطرح النسبة بدل ضرب السعر بالمتبقي.","suggestion":"ارجع price * (1 - discount) بعد التحقق من المدى.","file":"src/discount.js","line":4,"ruleId":"discount-logic"}]}'
        },
        { type: 'usage', usage: { inputTokens: 20, outputTokens: 30, estimated: false } },
        { type: 'done', finishReason: 'stop' }
      ]
    ])
    const report = await scanProject({
      root,
      catalog: agents,
      provider,
      model: 'mock',
      limits: { maxAgents: 1, maxStepsPerAgent: 2, commandTimeoutMs: 20_000 },
      external: async () => quiet
    })
    const rules = new Set(report.findings.map((finding) => finding.ruleId))
    expect(rules.has('hardcoded-secret-node')).toBe(true)
    expect(rules.has('dom-innerhtml')).toBe(true)
    expect(rules.has('js-eval')).toBe(true)
    expect(rules.has('sql-concat')).toBe(true)
    expect(rules.has('tls-disable')).toBe(true)
    expect(rules.has('tracked-env')).toBe(true)
    expect(rules.has('wildcard-deps')).toBe(true)
    expect(rules.has('docker-latest')).toBe(true)
    expect(rules.has('model.discount-logic')).toBe(true)
    const dumped = JSON.stringify(report)
    expect(dumped).not.toContain('EXAMPLEKEY')
    expect(dumped).not.toContain('super-secret-value')
    expect(report.honestyAr).toContain('ليس حكماً')
    expect(report.coverage.catalogSize).toBeGreaterThanOrEqual(500)
    expect(report.coverage.agentsRan).toBeGreaterThan(40)
    expect(report.coverage.agentsRan).toBeLessThan(report.coverage.catalogSize)
    expect(provider.calls.length).toBeGreaterThan(0)

    const session = new FixSession({ root, catalog: agents, limits: { maxIterations: 2, commandTimeoutMs: 30_000 } })
    const opened = await session.open(report)
    expect(opened.git.mode).toBe('backup')
    expect(opened.proposals.length).toBeGreaterThanOrEqual(2)
    const applied = await session.apply(opened.proposals.map((item) => item.id))
    expect(applied.applied.length).toBeGreaterThan(0)
    const config = await readFile(path.join(root, 'src/config.js'), 'utf8')
    const render = await readFile(path.join(root, 'src/render.js'), 'utf8')
    const auth = await readFile(path.join(root, 'src/auth.js'), 'utf8')
    const query = await readFile(path.join(root, 'src/query.js'), 'utf8')
    const http = await readFile(path.join(root, 'src/http.js'), 'utf8')
    expect(config).not.toContain('sk-live-')
    expect(config).toContain('process.env')
    expect(render).toContain('textContent')
    expect(render).not.toContain('innerHTML')
    expect(auth).not.toContain('eval(')
    expect(auth).toContain('eval disabled by Octopus security patch')
    // لا رقعة SQL آلية (F02): وضع ? بلا ربط قيمة يكسر الاستعلام، فيبقى السطر للمراجعة اليدوية.
    expect(query).toContain('+ id')
    expect(query).not.toContain('id = ?')
    expect(http).toContain('rejectUnauthorized: true')
    expect(http).not.toContain('rejectUnauthorized: false')

    const verify = await session.verify(true)
    expect(['no_safe_progress', 'recurring_error', 'max_iterations']).toContain(verify.stopReason)
    expect(verify.unresolvedFindings.some((finding) => finding.ruleId === 'js-eval')).toBe(false)
    expect(verify.unresolvedChecks.length).toBeGreaterThan(0)
    expect(verify.honestyAr).toContain('ليس حكماً')
    expect(verify.iterations).toBeLessThanOrEqual(2)

    await session.rollback()
    const restored = await readFile(path.join(root, 'src/config.js'), 'utf8')
    expect(restored).toContain('sk-live-EXAMPLEKEY123456')
  })
})
