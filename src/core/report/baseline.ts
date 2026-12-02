/**
 * خط الأساس: مقارنة بصمات نتائج هذا التشغيل ببصمات آخر تشغيل محفوظ للمشروع.
 * أول تشغيل لا يملك خط أساس، فلا يُوسم شيء بأنه «جديد» دون مرجع.
 */
import type { Finding } from '../domain/finding'
import type { BaselineSummary } from '../domain/report'

export interface BaselineInput {
  hadPreviousRun: boolean
  previous: string[]
}

export function applyBaseline(findings: Finding[], input: BaselineInput): BaselineSummary | null {
  if (!input.hadPreviousRun) return null
  const before = new Set(input.previous)
  const now = new Set<string>()
  const summary: BaselineSummary = { new: 0, unchanged: 0, absent: 0 }
  for (const finding of findings) {
    now.add(finding.fingerprint)
    finding.baseline = before.has(finding.fingerprint) ? 'unchanged' : 'new'
    summary[finding.baseline]++
  }
  for (const fingerprint of before) if (!now.has(fingerprint)) summary.absent++
  return summary
}
