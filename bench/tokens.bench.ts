/**
 * كفاءة السياق: كم حرفاً يُرسل إلى النموذج في جولة فحص.
 * A/B عادل داخل الكود نفسه: globs فارغة = السلوك القديم (كل ملف لكل وكيل).
 */
import { cp, mkdtemp, rm, writeFile, mkdir } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { expect, it } from 'vitest'
import { loadCatalog } from '@core/agents/load-catalog'
import { scanProject } from '@core/orchestrator/scan'
import { ScriptedProvider } from '@core/providers/scripted'
import type { AgentDefinition } from '@core/domain/agent'

async function measure(agents: AgentDefinition[], root: string) {
  const provider = new ScriptedProvider([() => [{ type: 'text', text: '{"findings":[]}' }, { type: 'done', finishReason: 'stop' }]])
  await scanProject({ root, catalog: agents, provider, external: async () => ({ statuses: [], findings: [] }), limits: { maxAgents: 8, maxTokens: 2_000_000, maxCostUsd: 50 } })
  const chars = provider.calls.reduce((sum, call) => sum + call.messages.reduce((n, m) => n + (typeof m.content === 'string' ? m.content.length : 0), 0), 0)
  return { calls: provider.calls.length, chars }
}

it('context sent to the model: before vs after agent file scoping', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'oct-tokens-'))
  // مشروع متعدد اللغات: JS + Python + Go + Dockerfile.
  for (const project of ['vulnerable-shop', 'py-vuln', 'go-vuln']) await cp(path.join('bench', 'corpus', project), path.join(root, project), { recursive: true })
  await mkdir(path.join(root, 'docs'), { recursive: true })
  await writeFile(path.join(root, 'docs', 'notes.md'), '# notes\n'.repeat(400))
  const { agents } = await loadCatalog(path.join(process.cwd(), 'catalog', 'agents'))
  const after = await measure(agents, root)
  const before = await measure(agents.map((agent) => ({ ...agent, globs: [] })), root)
  const result = { before, after, reduction: +(1 - after.chars / before.chars).toFixed(3) }
  console.log(JSON.stringify(result))
  await writeFile(path.join('bench', 'results', 'tokens.json'), JSON.stringify(result, null, 2))
  await rm(root, { recursive: true, force: true })
  expect(after.chars).toBeLessThanOrEqual(before.chars)
})
