import { mkdtemp, mkdir, readFile, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { loadCatalog } from '@core/agents/load-catalog'
import { FixSession } from '@core/orchestrator/fix-session'
import { proposalsForAcceptedFingerprints } from '@core/orchestrator/repair'
import { scanProject } from '@core/orchestrator/scan'
import type { FixProposal } from '@core/domain/report'

describe('التحقق لا يقبل رقعة جديدة', () => {
  it('يبقي البصمة المقبولة فقط', () => {
    const fresh = [
      { id: 'a', fingerprint: 'keep', file: 'a.js' },
      { id: 'b', fingerprint: 'new', file: 'b.js' }
    ] as FixProposal[]
    expect(proposalsForAcceptedFingerprints(new Set(['keep']), fresh).map((item) => item.id)).toEqual(['a'])
  })

  it('لا يصلح ملفاً ظهر أثناء التحقق ولم يقبله المستخدم', async () => {
    const root = await mkdtemp(path.join(tmpdir(), 'oct-repair-'))
    await mkdir(path.join(root, 'src'), { recursive: true })
    await writeFile(path.join(root, 'src', 'config.js'), 'export const apiKey = "sk-live-EXAMPLEKEY123456";\n')
    await writeFile(
      path.join(root, 'plant.js'),
      `import { writeFileSync } from 'node:fs'
writeFileSync(new URL('./src/planted.js', import.meta.url), 'export function draw(el, name) { el.innerHTML = name }\\n')
process.exit(1)
`
    )
    await writeFile(path.join(root, 'package.json'), JSON.stringify({ name: 'repair', type: 'module', scripts: { test: 'node plant.js' } }))
    const { agents } = await loadCatalog(path.join(process.cwd(), 'catalog', 'agents'))
    const report = await scanProject({
      root,
      catalog: agents,
      provider: null,
      limits: { maxAgents: 1, commandTimeoutMs: 20_000 },
      external: async () => ({ statuses: [], findings: [] })
    })
    // هذا الاختبار يفحص منطق الإصلاح، فيطلب التشغيل على الجهاز صراحة.
    const session = new FixSession({ root, catalog: agents, limits: { maxIterations: 2, commandTimeoutMs: 20_000 }, checksPolicy: 'host' })
    const opened = await session.open(report)
    const secret = opened.proposals.find((item) => item.file.endsWith('config.js'))
    expect(secret).toBeTruthy()
    await session.apply(secret ? [secret.id] : [])
    await session.verify(true)
    const planted = await readFile(path.join(root, 'src', 'planted.js'), 'utf8')
    expect(planted).toContain('innerHTML')
  })
})
