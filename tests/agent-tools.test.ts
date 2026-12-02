import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import type { AgentDefinition } from '@core/domain/agent'
import { dispatchAuditTool } from '@core/agents/audit-dispatch'
import { compileSearch, dispatchReadTool } from '@core/agents/tool-dispatch'
import { FixSession } from '@core/orchestrator/fix-session'
import { scanProject } from '@core/orchestrator/scan'
import { loadMemory, priorDecision } from '@core/memory/project-memory'
import { ScriptedProvider } from '@core/providers/scripted'
import type { FileEntry } from '@core/domain/events'
import type { Finding } from '@core/domain/finding'
import type { ScanReport } from '@core/domain/report'

const skillDir = path.join(process.cwd(), 'catalog', 'skills', 'security-audit')

describe('أدوات الوكلاء والذاكرة', () => {
  it('البحث نص حرفي لا تعبير منتظم من النموذج (S07)', () => {
    // الرموز تُطابق حرفياً، فلا تراجع أسّي ممكن مهما كان الشكل.
    expect(compileSearch('(?:(?:a|aa))*$')?.test('a'.repeat(5000) + 'b')).toBe(false)
    expect(compileSearch('eval(')?.test('x = eval(code)')).toBe(true)
    expect(compileSearch('innerHTML')?.test('el.innerHTML = name')).toBe(true)
    expect(compileSearch('a')).toBeNull()
    expect(compileSearch('eval|exec')?.test('exec(x)')).toBe(true)
  })

  it('تُنفَّذ أدوات التدقيق المعلنة وترفض مساراً خارج المجلد', async () => {
    const root = await mkdtemp(path.join(tmpdir(), 'oct-audit-tool-'))
    const denied = await dispatchAuditTool('write_audit', { file: '../package.json', value: { ok: true } }, root, skillDir)
    expect(denied).toEqual({ error: 'ملف تدقيق غير مسموح' })
    const record = [{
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
    expect(await dispatchAuditTool('validate_findings', { records: record }, root, skillDir)).toEqual({ ok: true, errors: [] })
    expect((await dispatchAuditTool('write_audit', { file: 'findings.json', value: record }, root, skillDir) as { ok: boolean }).ok).toBe(true)
    const read = await dispatchAuditTool('read_audit', { file: 'findings.json' }, root, skillDir) as { value: unknown[] }
    expect(Array.isArray(read.value)).toBe(true)
    await rm(root, { recursive: true, force: true })
  })

  it('يقصّ نتائج النموذج عند السقف ولا يرسل بقية الملفات', async () => {
    const root = await mkdtemp(path.join(tmpdir(), 'oct-llm-cap-'))
    await writeFile(path.join(root, 'a.js'), 'const a = 1\n')
    await writeFile(path.join(root, 'b.js'), 'const b = 2\n')
    const provider = new ScriptedProvider([
      () => [
        { type: 'text', text: '{"findings":[{"severity":"low","title":"أول","explanation":"ظاهر في الشريحة.","suggestion":"راجع يدوياً.","file":"a.js","line":1,"ruleId":"one"}]}' },
        { type: 'usage', usage: { inputTokens: 5, outputTokens: 5, estimated: false } },
        { type: 'done', finishReason: 'stop' }
      ],
      () => [
        { type: 'text', text: '{"findings":[{"severity":"low","title":"ثان","explanation":"ظاهر في الشريحة.","suggestion":"راجع يدوياً.","file":"b.js","line":1,"ruleId":"two"}]}' },
        { type: 'usage', usage: { inputTokens: 5, outputTokens: 5, estimated: false } },
        { type: 'done', finishReason: 'stop' }
      ]
    ])
    const report = await scanProject({
      root,
      catalog: [sampleAgent()],
      provider,
      model: 'mock',
      limits: { maxLlmFindings: 1, maxAgents: 2 },
      external: async () => ({ statuses: [], findings: [] }),
      skillDir
    })
    expect(provider.calls.length).toBe(1)
    expect(report.findings.filter((finding) => finding.agentId === 'sec.sample')).toHaveLength(1)
    await rm(root, { recursive: true, force: true })
  })

  it('قبول رقعة واحدة لا يسجّل رفض الباقي', async () => {
    const root = await mkdtemp(path.join(tmpdir(), 'oct-fix-mem-'))
    await writeFile(path.join(root, 'a.js'), 'export const apiKey = "sk-live-EXAMPLEKEY123456";\nexport const token = "sk-live-OTHERKEY123456789";\n')
    const report = blankReport(root, [
      finding('one', 1, 'apiKey'),
      finding('two', 2, 'token')
    ])
    const session = new FixSession({ root, catalog: [], limits: { maxIterations: 1, commandTimeoutMs: 1_000 } })
    const opened = await session.open(report)
    expect(opened.proposals.length).toBe(2)
    await session.apply([opened.proposals[0].id])
    const memory = await loadMemory(root)
    expect(priorDecision(memory, opened.proposals[0].fingerprint)).toBe('accepted')
    expect(priorDecision(memory, opened.proposals[1].fingerprint)).toBeUndefined()
    const text = await readFile(path.join(root, 'a.js'), 'utf8')
    expect(text).toContain('process.env.API_KEY')
    expect(text).toContain('OTHERKEY')
    await rm(root, { recursive: true, force: true })
  })

  it('قائمة الملفات تحترم النمط', async () => {
    const files: FileEntry[] = [
      { path: 'src/a.js', absPath: 'a', size: 1, language: 'javascript', sensitive: false, kind: 'text', zone: 'project' },
      { path: 'README.md', absPath: 'b', size: 1, language: null, sensitive: false, kind: 'text', zone: 'project' }
    ]
    const listed = await dispatchReadTool('list_files', { glob: '**/*.js' }, 'C:\\unused', files) as { shown: string[] }
    expect(listed.shown).toEqual(['src/a.js'])
  })
})

function sampleAgent(): AgentDefinition {
  return {
    id: 'sec.sample',
    nameAr: 'عينة',
    nameEn: 'Sample',
    domain: 'security',
    summaryAr: 'عينة',
    summaryEn: 'Sample',
    languages: ['javascript'],
    frameworks: [],
    globs: ['**/*.js'],
    tools: ['list_files', 'read_file', 'search', 'report_finding'],
    keywords: ['const'],
    checklistAr: ['ابحث في الشريحة'],
    checklistEn: ['Search the slice'],
    fixPrinciplesAr: ['لا تكتب الملف'],
    fixPrinciplesEn: ['Do not write the file'],
    priority: 20,
    core: true
  }
}

function finding(id: string, line: number, ident: string): Finding {
  return {
    id,
    agentId: 'sec.secrets',
    ruleId: 'hardcoded-secret-node',
    severity: 'critical',
    title: 'سر',
    explanation: 'قيمة حرفية',
    suggestion: 'انقلها',
    file: 'a.js',
    line,
    confidence: 'high',
    fingerprint: `fp-${id}`,
    safePatch: { kind: 'literal-to-env', file: 'a.js', line, envName: ident === 'apiKey' ? 'API_KEY' : 'TOKEN', style: 'node', ident }
  }
}

function blankReport(root: string, findings: Finding[]): ScanReport {
  return {
    id: 'r',
    root,
    projectName: 't',
    startedAt: '2026-01-01T00:00:00.000Z',
    finishedAt: '2026-01-01T00:00:00.000Z',
    stack: { languages: ['javascript'], frameworks: [], packageManagers: [], signals: [] },
    findings,
    coverage: {
      catalogSize: 0, agentsSelected: 0, agentsRan: 0, agentsSkippedNoLlm: [], filesSeen: 1, filesRead: 1,
      truncated: false, binaries: 0, dependencyFiles: 0, unscanned: [], unscannedCount: 0, unreadable: [], ignored: [], files: [], scanners: []
    },
    cost: { inputTokens: 0, outputTokens: 0, estimatedUsd: 0, tokensEstimated: false },
    guard: { iterations: 0, tokens: 0, costUsd: 0, elapsedMs: 0, reason: null },
    notes: [],
    honestyAr: 'ليس حكماً',
    honestyEn: 'not a claim',
    stopReason: null
  }
}
