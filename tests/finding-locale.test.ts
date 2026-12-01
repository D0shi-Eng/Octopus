import { cp, mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { loadCatalog } from '@core/agents/load-catalog'
import { presentText } from '@core/domain/present'
import { scanProject } from '@core/orchestrator/scan'

const sample = path.join(process.cwd(), 'examples', 'vulnerable-shop')

function shown(title: string, arabic: string | undefined, english: string | undefined, locale: 'ar' | 'en') {
  return presentText(title, arabic, english, locale)
}

describe('لغة الملاحظات', () => {
  it('يعرض قواعد المشروع والأنماط بلغة الواجهة ويمكن قلبها', async () => {
    const root = await mkdtemp(path.join(tmpdir(), 'oct-locale-'))
    await cp(sample, root, { recursive: true })
    const { agents } = await loadCatalog(path.join(process.cwd(), 'catalog', 'agents'))
    const report = await scanProject({
      root,
      catalog: agents,
      provider: null,
      locale: 'en',
      limits: { maxAgents: 1, commandTimeoutMs: 15_000 },
      external: async () => ({ statuses: [], findings: [] })
    })
    const rules = ['docker-latest', 'wildcard-deps', 'tracked-env', 'hardcoded-secret-node', 'sql-concat']
    for (const ruleId of rules) {
      const finding = report.findings.find((item) => item.ruleId === ruleId)
      expect(finding, ruleId).toBeTruthy()
      const english = shown(finding!.title, finding!.copy?.titleAr, finding!.copy?.titleEn, 'en')
      const arabic = shown(finding!.title, finding!.copy?.titleAr, finding!.copy?.titleEn, 'ar')
      expect(english, ruleId).toMatch(/[A-Za-z]/)
      expect(english, ruleId).not.toMatch(/[\u0600-\u06FF]/)
      expect(arabic, ruleId).toMatch(/[\u0600-\u06FF]/)
      const explanation = shown(finding!.explanation, finding!.copy?.explanationAr, finding!.copy?.explanationEn, 'en')
      expect(explanation, ruleId).not.toMatch(/[\u0600-\u06FF]/)
    }
    await rm(root, { recursive: true, force: true })
  })
})
