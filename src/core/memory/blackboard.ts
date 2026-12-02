/** سبورة الجولة: نتائج بلا تكرار، وملكية الملفات عند التعديل. */

import type { Finding } from '../domain/finding'

/** فئة النتيجة لإزالة التكرار: نتيجتان على السطر نفسه بفئتين مختلفتين شاهدان مستقلان. */
export type KindOf = (finding: Finding) => string

export class Blackboard {
  constructor(private readonly kindOf: KindOf = () => '') {}

  readonly findings: Finding[] = []
  readonly notes: string[] = []
  private readonly seen = new Set<string>()
  private readonly claims = new Map<string, string>()

  addFinding(finding: Finding): boolean {
    const sink = `${finding.file ?? ''}:${finding.line ?? 0}:${this.kindOf(finding)}:${(finding.snippet ?? '').slice(0, 160)}`
    if (this.seen.has(finding.fingerprint) || (finding.file && finding.line && this.seen.has(sink))) return false
    this.seen.add(finding.fingerprint)
    if (finding.file && finding.line) this.seen.add(sink)
    this.findings.push(finding)
    return true
  }

  claim(file: string, agentId: string): 'ok' | 'conflict' {
    const owner = this.claims.get(file)
    if (owner && owner !== agentId) {
      this.notes.push(`تعارض على ${file} بين ${owner} و${agentId}، وسيُسلسل التعديل`)
      return 'conflict'
    }
    this.claims.set(file, agentId)
    return 'ok'
  }
}
