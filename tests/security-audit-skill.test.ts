import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { loadCatalog } from '@core/agents/load-catalog'
import { bindAgentSkills } from '@core/skills/bind'
import { loadSkillPack } from '@core/skills/load'
import { loadValidators } from '@core/skills/audit-tools'
import { projectStateDir } from '@core/state/paths'
import { existsSync } from 'node:fs'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { scanProject } from '@core/orchestrator/scan'

const skillDir = path.join(process.cwd(), 'catalog', 'skills', 'security-audit')
const sample = path.join(process.cwd(), 'examples', 'vulnerable-shop')

describe('مهارة security-audit', () => {
  it('تحمّل المنهج المنسوخ وتربط الوكيل بملف مناسب', async () => {
    const pack = await loadSkillPack(skillDir)
    expect(pack?.name).toBe('security-audit')
    expect(pack?.files).toContain('WEB-PROTOCOL-AND-AUTH.md')
    expect(pack?.files).toContain('CLIENT-SIDE.md')
    expect(pack?.files.length).toBeGreaterThan(10)
    const { agents } = await loadCatalog(path.join(process.cwd(), 'catalog', 'agents'))
    const xss = agents.find((agent) => agent.id === 'sec.xss')
    expect(bindAgentSkills(xss!).files).toEqual(['CLIENT-SIDE.md'])
    // وكلاء audit.* الوهميون (لم يُشغَّلوا قط) أُزيلوا من الكتالوج.
    expect(agents.some((agent) => agent.id.startsWith('audit.'))).toBe(false)
  })

  it('يفصل الأحكام الثلاثة ويمرر needs_validation على مخطط Cloudflare', async () => {
    const pack = await loadSkillPack(skillDir)
    const validators = loadValidators(pack!)
    const needs = [{
      verdict: 'needs_validation',
      fingerprint: 'needs1',
      title: 'Source line needs a local observation',
      description: 'The source line is present. No exploit was executed.',
      claimed_root_cause: 'hardcoded-secret-node',
      trace: [{ kind: 'sink', file: 'src/config.js', line: 1, scope: 'source', description: 'Assignment was read from source only.' }],
      evidence: [{ file: 'src/config.js', line: 1, description: 'Reviewed the source line and did not run the program.' }],
      blockers: ['No observed local result.'],
      validation_plan: { local: 'Read the cited line. Do not send a live payload.' }
    }]
    const rejected = [{
      verdict: 'rejected',
      fingerprint: 'rej1',
      title: 'Claim without a readable line',
      description: 'The cited line could not be read again.',
      claimed_root_cause: 'missing-line',
      trace: [{ kind: 'sink', file: 'src/missing.js', line: 1, scope: 'source', description: 'The file was not readable.' }],
      evidence: [{ file: 'src/missing.js', line: 1, description: 'A second checker did not find the line.' }],
      reason: 'The source line was not readable, so the claim is rejected.'
    }]
    expect(validators.findings.validateDocument(needs, validators.schema)).toEqual([])
    expect(validators.findings.validateDocument(rejected, validators.schema)).toEqual([])
    expect(validators.findings.validateDocument([{ verdict: 'needs_validation', fingerprint: 'x', severity: { overall_severity: 'high' } }], validators.schema).length).toBeGreaterThan(0)
  })

  it('يبقي العينة المعيبة ويكتب التدقيق خارج المصدر المتتبع', async () => {
    const config = await readFile(path.join(sample, 'src', 'config.js'), 'utf8')
    const render = await readFile(path.join(sample, 'src', 'render.js'), 'utf8')
    const auth = await readFile(path.join(sample, 'src', 'auth.js'), 'utf8')
    expect(config).toContain('sk-live-EXAMPLEKEY123456')
    expect(render).toContain('el.innerHTML')
    expect(auth).toContain('eval(')
    const root = await mkdtemp(path.join(tmpdir(), 'oct-audit-'))
    await import('node:fs/promises').then((fs) => fs.cp(sample, root, { recursive: true }))
    const { agents } = await loadCatalog(path.join(process.cwd(), 'catalog', 'agents'))
    const report = await scanProject({
      root,
      catalog: agents,
      provider: null,
      limits: { maxAgents: 1 },
      skillDir,
      external: async () => ({ statuses: [], findings: [] })
    })
    expect(report.findings.some((finding) => finding.ruleId === 'hardcoded-secret-node')).toBe(true)
    expect(report.notes.some((note) => note.includes('confirmed by two independent engines') || note.includes('مؤكد بشاهدين مستقلين'))).toBe(true)
    // السجل في مجلد الحالة خارج المستودع، ولا شيء يُكتب داخل المشروع المفحوص.
    expect(existsSync(path.join(root, '.octopus'))).toBe(false)
    const written = JSON.parse(await readFile(path.join(projectStateDir(root), 'security-audit', 'findings.json'), 'utf8')) as Array<{ verdict: string; severity?: unknown }>
    expect(written.some((item) => item.verdict === 'confirmed')).toBe(true)
    expect(written.filter((item) => item.verdict === 'confirmed').every((item) => item.severity && !('blockers' in item))).toBe(true)
    expect(report.notes.some((note) => note.includes('ناقص') || note.includes('incomplete'))).toBe(false)
    expect(written.every((item) => item.verdict !== 'needs_validation' || item.severity === undefined)).toBe(true)
    await rm(root, { recursive: true, force: true })
  })
})
