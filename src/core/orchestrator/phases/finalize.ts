/** المرحلة الأخيرة: سجلات security-audit، بناء التقرير الصادق، وحفظ ذاكرة المشروع خارج المستودع. */

import path from 'node:path'
import type { StackProfile, FileEntry } from '../../domain/events'
import type { Coverage, ScanReport } from '../../domain/report'
import type { ProjectMemory } from '../../memory/project-memory'
import { saveMemory } from '../../memory/project-memory'
import { honesty } from '../../report/honesty'
import { runSecurityAudit } from '../../skills/run-audit'
import { projectStateDir } from '../../state/paths'
import { shortHash } from '../../util/hash'
import type { VerifyOutput } from '../../verify/pipeline'
import type { ScanRun } from '../scan-run'
import { applyBaseline } from '../../report/baseline'

export async function writeAudit(run: ScanRun, options: { root: string; stateDir?: string; skillRoot: string; verified: VerifyOutput; stack: StackProfile; files: FileEntry[] }): Promise<void> {
  try {
    const audit = await runSecurityAudit({
      stateDir: projectStateDir(options.root, options.stateDir),
      root: options.root,
      skillDir: options.skillRoot,
      findings: [...options.verified.kept, ...options.verified.rejected],
      stack: options.stack,
      files: options.files
    })
    run.notes.push(audit.summaryAr, audit.summaryEn)
    run.scanner({ id: 'security-audit', state: audit.validatorsPassed ? 'ran' : 'failed', detail: audit.summaryEn })
  } catch (error) {
    const message = error instanceof Error ? error.message : 'audit failed'
    run.notes.push(`تعذّر كتابة تدقيق security-audit: ${message}`, `The security-audit write failed: ${message}`)
    run.scanner({ id: 'security-audit', state: 'failed', detail: message })
  }
}

export async function buildReport(run: ScanRun, options: {
  root: string
  startedAt: string
  stack: StackProfile
  coverage: Omit<Coverage, 'scanners'>
  verified: VerifyOutput
  memory: ProjectMemory
  stateDir?: string
}): Promise<ScanReport> {
  if (run.findings.length >= run.limits.maxFindings) run.stopReason = run.stopReason ?? 'max_findings'
  const coverage: Coverage = { ...options.coverage, scanners: run.scanners }
  const words = honesty(coverage, run.findings.length)
  const report: ScanReport = {
    id: shortHash(`${options.root}:${options.startedAt}`).slice(0, 12),
    root: options.root,
    projectName: path.basename(options.root),
    startedAt: options.startedAt,
    finishedAt: new Date().toISOString(),
    stack: options.stack,
    findings: run.findings,
    coverage,
    cost: { inputTokens: run.usage.inputTokens, outputTokens: run.usage.outputTokens, estimatedUsd: run.usage.costUsd, tokensEstimated: run.usage.estimated },
    guard: run.guard.snapshot(),
    notes: run.notes,
    honestyAr: words.ar,
    honestyEn: words.en,
    stopReason: run.stopReason,
    rejected: options.verified.rejected,
    verdicts: options.verified.summary,
    baseline: applyBaseline(run.findings, { hadPreviousRun: options.memory.runs.length > 0, previous: options.memory.findings.map((item) => item.fingerprint) })
  }
  options.memory.runs.push({ id: report.id, at: report.finishedAt, findingCount: run.findings.length, stopReason: run.stopReason })
  options.memory.findings = run.findings.map((finding) => ({
    fingerprint: finding.fingerprint, ruleId: finding.ruleId, file: finding.file, line: finding.line, severity: finding.severity, title: finding.title
  }))
  await saveMemory(options.root, options.memory, options.stateDir)
  return report
}
