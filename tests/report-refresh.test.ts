import { describe, expect, it } from 'vitest'
import type { Finding } from '@core/domain/finding'
import type { CheckResult, ScanReport } from '@core/domain/report'
import { checkStatusLabel } from '@core/report/checks'
import { reportToMarkdown } from '@core/report/markdown'
import { reportWithoutFingerprints } from '@core/report/refresh'

function finding(ruleId: string, fingerprint: string, title: string): Finding {
  return {
    id: ruleId,
    agentId: 'test',
    ruleId,
    severity: 'high',
    title,
    explanation: title,
    suggestion: title,
    fingerprint,
    confidence: 'high',
    copy: {
      titleAr: `عربي ${ruleId}`,
      titleEn: `English ${ruleId}`,
      explanationAr: `شرح ${ruleId}`,
      explanationEn: `Explanation ${ruleId}`,
      suggestionAr: 'اقتراح',
      suggestionEn: 'Suggestion'
    }
  }
}

function report(findings: Finding[]): ScanReport {
  return {
    id: 'r',
    root: '/tmp/shop',
    projectName: 'shop',
    startedAt: '',
    finishedAt: '',
    stack: { languages: ['javascript'], frameworks: [], packageManagers: ['npm'], signals: [] },
    findings,
    coverage: {
      catalogSize: 10,
      agentsSelected: 4,
      agentsRan: 3,
      agentsSkippedNoLlm: [],
      filesSeen: 6,
      filesRead: 6,
      truncated: false,
      binaries: 0,
      dependencyFiles: 0,
      unscanned: [],
      unscannedCount: 0,
      unreadable: [],
      ignored: [],
      files: [],
      scanners: []
    },
    cost: { inputTokens: 0, outputTokens: 0, estimatedUsd: 0, tokensEstimated: false },
    guard: { iterations: 0, tokens: 0, costUsd: 0, elapsedMs: 0, reason: null },
    notes: [],
    honestyAr: 'سُجّلت 3 نتيجة',
    honestyEn: '3 findings were recorded',
    stopReason: null
  }
}

describe('تحديث التقرير بعد الرقعة', () => {
  it('يسقط الملاحظات المقبولة ويحدّث العدد', () => {
    const current = report([
      finding('dom-innerhtml', 'html', 'Raw HTML write'),
      finding('hardcoded-secret-node', 'secret', 'Secret embedded in source'),
      finding('js-eval', 'eval', 'eval executes text')
    ])
    const next = reportWithoutFingerprints(current, ['html', 'secret'])
    expect(next.findings.map((item) => item.ruleId)).toEqual(['js-eval'])
    expect(next.honestyEn).toContain('1 findings')
    expect(next.honestyEn).toContain('not a claim that zero issues remain')
    expect(next.honestyAr).not.toContain('3 نتيجة')
  })

  it('يصف نجاح الأمر وفشله ورمز الخروج', () => {
    const failed: CheckResult = {
      id: 'npm-test',
      command: 'npm',
      args: ['test', '--silent'],
      exitCode: 1,
      timedOut: false,
      outputTail: '',
      ok: false
    }
    const passed: CheckResult = { ...failed, id: 'npm-lint', args: ['run', 'lint'], exitCode: 0, ok: true }
    expect(checkStatusLabel(failed, 'en')).toBe('npm test --silent — failed (exit 1)')
    expect(checkStatusLabel(passed, 'ar')).toBe('npm run lint — نجح (الخروج 0)')
  })

  it('يصدّر Markdown بلغة الواجهة لا بعنوان عربي ثابت', () => {
    const body = reportToMarkdown(report([finding('docker-latest', 'docker', 'صورة حاوية غير مثبتة')]), null, 'en')
    expect(body.startsWith('# Octopus report')).toBe(true)
    expect(body).not.toContain('# تقرير أخطبوط')
    expect(body).toContain('English docker-latest')
    expect(body).not.toContain('صورة حاوية')
  })
})

describe('V07: exports keep verification evidence', () => {
  it('shows verdict, gates and the cross-file flow step file', () => {
    const item = finding('sem.sql.concat', 'fp1', 'SQL injection')
    item.file = 'src/db.js'
    item.verification = {
      verdict: 'confirmed', cls: 'sqli', engines: ['semantic', 'semgrep'], reason: 'r',
      gates: { source: { status: 'pass', detail: '' }, flow: { status: 'pass', detail: '' }, corroboration: { status: 'pass', detail: '' }, execution: { status: 'pass', detail: '' } },
      flow: [{ kind: 'source', name: 'req.query.id', line: 4, file: 'src/routes.js' }, { kind: 'sink', name: 'query', line: 9 }]
    } as unknown as NonNullable<Finding['verification']>
    const body = reportToMarkdown(report([item]), null, 'en')
    expect(body).toContain('Verdict: `confirmed`')
    expect(body).toContain('execution=pass')
    expect(body).toContain('`src/routes.js:4`')
    expect(body).toContain('`src/db.js:9`')
  })
})
