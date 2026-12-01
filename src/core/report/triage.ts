/** تجميع الملاحظات حسب الملف حتى لا يظهر التقرير جداراً واحداً. */

import type { Finding } from '../domain/finding'
import { SEVERITIES, type Severity, type SeverityFilter } from '../domain/severity'

export function countsBySeverity(findings: Finding[]): Record<Severity, number> {
  const counts = { critical: 0, high: 0, medium: 0, low: 0, info: 0 }
  for (const finding of findings) counts[finding.severity] += 1
  return counts
}

/** أول درجة فيها ملاحظات. إن خلت كلها فالعرض هو الكل. */
export function firstBusySeverity(findings: Finding[]): SeverityFilter {
  const counts = countsBySeverity(findings)
  return SEVERITIES.find((severity) => counts[severity] > 0) ?? 'all'
}

export function groupByFile(findings: Finding[]): Array<{ file: string; items: Finding[] }> {
  const groups = new Map<string, Finding[]>()
  for (const finding of findings) {
    const key = finding.file || ''
    const list = groups.get(key) ?? []
    list.push(finding)
    groups.set(key, list)
  }
  return [...groups.entries()].map(([file, items]) => ({ file, items }))
}
