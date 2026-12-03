import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { loadCatalog } from '../src/core/agents/load-catalog'
import { scanProject } from '../src/core/orchestrator/scan'

const roots: string[] = []
afterEach(async () => { for (const root of roots.splice(0)) await rm(root, { recursive: true, force: true }) })

// ثغرة SQL بسطرين: الدمج (يشير إليه الكتالوج) والتنفيذ (يبلّغ عنده المحلل الدلالي).
// يجب أن تبقى ثغرة واحدة بشاهدين مستقلين، لا نتيجتين بشاهد واحد لكل منهما (وُجد على blind5).
describe('witnesses on two lines of one SQL flow', () => {
  it('merge into one confirmed finding at the execute line', async () => {
    const root = await mkdtemp(path.join(tmpdir(), 'oct-merge-'))
    roots.push(root)
    await writeFile(path.join(root, 'package.json'), '{"name":"m","private":true}')
    await writeFile(path.join(root, 'store.js'), [
      "const { Pool } = require('pg')",
      'const db = new Pool()',
      'exports.search = async request => {',
      "  const statement = \"SELECT tracking FROM parcels WHERE recipient = '\" + request.filter + \"'\"",
      '  return (await db.query(statement)).rows',
      '}'
    ].join('\n'))
    const { agents } = await loadCatalog(path.join(process.cwd(), 'catalog', 'agents'))
    const stateDir = await mkdtemp(path.join(tmpdir(), 'oct-merge-state-'))
    roots.push(stateDir)
    const report = await scanProject({ root, catalog: agents, external: async () => ({ statuses: [], findings: [] }), locale: 'en', stateDir, poc: false } as Parameters<typeof scanProject>[0])
    const sqli = report.findings.filter((finding) => finding.verification?.cls === 'sqli')
    expect(sqli).toHaveLength(1)
    expect(sqli[0].line).toBe(5)
    expect(sqli[0].verification?.engines.length).toBeGreaterThanOrEqual(2)
    expect(sqli[0].verification?.verdict).toBe('confirmed')
  }, 60_000)
})
