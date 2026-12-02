/** تقرير الفحص وما يبقى معلّقاً بعد الإصلاح. */

import type { StopReason } from '../guards/reasons'
import type { Finding, FindingCopy } from './finding'
import type { StackProfile } from './events'

export interface CostSummary {
  inputTokens: number
  outputTokens: number
  estimatedUsd: number
  tokensEstimated: boolean
}

export interface ScannerStatus {
  id: string
  state: 'ran' | 'unavailable' | 'failed' | 'skipped'
  detail?: string
}

export interface FileCoverage {
  path: string
  size: number
  bytesScanned: number
  mode: 'full-text' | 'binary' | 'dependency' | 'unreadable' | 'unscanned'
  reasonAr?: string
  reasonEn?: string
}

export interface IgnoredPath {
  path: string
  reasonAr: string
  reasonEn: string
}

export interface Coverage {
  catalogSize: number
  agentsSelected: number
  agentsRan: number
  agentsSkippedNoLlm: string[]
  filesSeen: number
  filesRead: number
  truncated: boolean
  binaries: number
  dependencyFiles: number
  unscanned: string[]
  unscannedCount: number
  unreadable: string[]
  ignored: IgnoredPath[]
  files: FileCoverage[]
  scanners: ScannerStatus[]
}

export interface GuardSnapshot {
  iterations: number
  tokens: number
  costUsd: number
  elapsedMs: number
  reason: StopReason | null
}

export interface ScanReport {
  id: string
  root: string
  projectName: string
  startedAt: string
  finishedAt: string
  stack: StackProfile
  findings: Finding[]
  coverage: Coverage
  cost: CostSummary
  guard: GuardSnapshot
  notes: string[]
  honestyAr: string
  honestyEn: string
  stopReason: StopReason | null
  /** نتائج أسقطتها البوابة 1 (سطر غير موجود، تعليق، لغة لا تنطبق). تُعرض منفصلة ولا تُعد. */
  rejected?: Finding[]
  /** ملخص الأحكام بعد البوابات. */
  verdicts?: VerdictSummary
  /** المقارنة مع آخر تشغيل؛ null في أول تشغيل. */
  baseline?: BaselineSummary | null
}

export interface BaselineSummary {
  new: number
  unchanged: number
  absent: number
}

export interface VerdictSummary {
  confirmed: number
  needsValidation: number
  rejected: number
  hardening: number
  structural: number
}

export interface CheckResult {
  id: string
  command: string
  args: string[]
  exitCode: number | null
  timedOut: boolean
  outputTail: string
  ok: boolean
  /** أين شُغّل الأمر: حاوية معزولة، الجهاز بموافقة صريحة، أو لم يُشغّل. */
  where?: 'sandbox' | 'host' | 'skipped'
}

export interface FixProposal {
  id: string
  findingId: string
  fingerprint: string
  file: string
  title: string
  rationale: string
  copy?: FindingCopy
  diff: string
  confidence: 'high' | 'medium'
}

export interface VerifyResult {
  checks: CheckResult[]
  iterations: number
  stopReason: StopReason
  unresolvedFindings: Finding[]
  /** ملفات أعاد الفحص الحتمي قراءتها فعلاً؛ نتيجة في ملف خارجها لم يُعَد فحصها (V02). */
  recheckedFiles?: string[]
  unresolvedChecks: CheckResult[]
  notes: string[]
  honestyAr: string
  honestyEn: string
}
