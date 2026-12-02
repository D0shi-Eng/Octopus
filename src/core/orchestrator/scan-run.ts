/** حالة جولة فحص واحدة تتشاركها المراحل: الحارس، النتائج، الملاحظات، حالة الماسحات، والاستهلاك. */

import type { ScanEvent } from '../domain/events'
import type { Finding } from '../domain/finding'
import type { RunLimits } from '../domain/limits'
import type { ScannerStatus } from '../domain/report'
import type { RunGuard } from '../guards/run-guard'
import type { StopReason } from '../guards/reasons'

export class ScanRun {
  readonly findings: Finding[] = []
  readonly notes: string[] = []
  scanners: ScannerStatus[] = []
  stopReason: StopReason | null = null
  usage = { inputTokens: 0, outputTokens: 0, costUsd: 0, estimated: false }

  constructor(
    readonly limits: RunLimits,
    readonly locale: 'ar' | 'en',
    readonly guard: RunGuard,
    readonly emit: (event: ScanEvent) => void,
    private readonly signal?: AbortSignal
  ) {
    // إشارة واحدة للإلغاء ومهلة الجولة تصل إلى الطلبات الجارية نفسها، لا إلى حلقة الاستطلاع فقط (S06).
    const deadline = AbortSignal.timeout(Math.max(1, limits.maxDurationMs))
    this.abortSignal = signal ? AbortSignal.any([signal, deadline]) : deadline
  }

  readonly abortSignal: AbortSignal

  /** يوقف الجولة عند الإلغاء أو عند أي سقف من أسقف الحارس. */
  stopped(): boolean {
    if (this.signal?.aborted) {
      this.stopReason = 'aborted'
      return true
    }
    const decision = this.guard.poll()
    if (decision.action === 'stop') {
      this.stopReason = decision.reason
      this.emit({ type: 'guard', reason: decision.reason })
      return true
    }
    return false
  }

  /** يضيف نتيجة غير مكررة ضمن السقف. */
  addFinding(finding: Finding): boolean {
    if (this.findings.some((item) => item.fingerprint === finding.fingerprint)) return false
    if (this.findings.length >= this.limits.maxFindings) {
      this.stopReason = 'max_findings'
      return false
    }
    this.findings.push(finding)
    return true
  }

  addUsage(delta: { inputTokens: number; outputTokens: number; costUsd: number; estimated?: boolean }): void {
    this.usage.inputTokens += delta.inputTokens
    this.usage.outputTokens += delta.outputTokens
    this.usage.costUsd += delta.costUsd
    this.usage.estimated = this.usage.estimated || Boolean(delta.estimated)
  }

  note(message: string): void {
    if (!this.notes.includes(message)) this.notes.push(message)
  }

  scanner(status: ScannerStatus): void {
    this.scanners = [...this.scanners.filter((item) => item.id !== status.id), status]
  }
}
