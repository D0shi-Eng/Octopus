/** تحويل المشكلات البنيوية إلى نتائج تقرير بمحرك «architecture». */

import type { Finding } from '../domain/finding'
import { shortHash } from '../util/hash'
import type { ArchIssue, ArchKind } from './detectors'

const SEVERITY: Record<ArchKind, Finding['severity']> = {
  'god-file': 'low', 'long-function': 'info', 'dead-export': 'info', 'phantom-function': 'medium',
  'broken-import': 'high', 'missing-wiring': 'medium', 'import-cycle': 'low'
}

const SUGGEST: Record<ArchKind, string> = {
  'god-file': 'Split the module by responsibility.',
  'long-function': 'Extract cohesive steps into named functions.',
  'dead-export': 'Remove the export or wire it where it is needed.',
  'phantom-function': 'Implement the function or remove the calls that rely on it.',
  'broken-import': 'Fix the import path or add the missing module.',
  'missing-wiring': 'Register the missing handler or remove the unused channel.',
  'import-cycle': 'Break the cycle by moving shared code into a lower layer.'
}

export function archFindings(issues: ArchIssue[]): Finding[] {
  return issues.map((issue) => {
    const fingerprint = shortHash(`arch:${issue.kind}:${issue.file}:${issue.line}:${issue.title}`)
    return {
      id: `a_${fingerprint.slice(0, 10)}`,
      agentId: 'architecture',
      ruleId: `arch.${issue.kind}`,
      severity: SEVERITY[issue.kind],
      title: issue.title,
      explanation: issue.evidence,
      suggestion: SUGGEST[issue.kind],
      file: issue.file,
      line: issue.line,
      confidence: 'high',
      fingerprint
    }
  })
}
