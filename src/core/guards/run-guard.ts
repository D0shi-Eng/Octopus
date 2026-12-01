/** حارس الجولة: تكرار، ميزانية، زمن، ذبذبة، وخطأ يعيد نفسه. */

import type { RunLimits } from '../domain/limits'
import type { GuardDecision, StopReason } from './reasons'

const HASH_MEMORY = 6

export class RunGuard {
  private started = false
  private startedAt = 0
  private iterations = 0
  private tokens = 0
  private costUsd = 0
  private reason: StopReason | null = null
  private readonly findingAttempts = new Map<string, number>()
  private readonly fileHashes = new Map<string, string[]>()
  private readonly errors = new Map<string, number>()

  constructor(
    private readonly limits: RunLimits,
    private readonly now: () => number = Date.now
  ) {}

  start(): void {
    this.started = true
    this.startedAt = this.now()
  }

  elapsedMs(): number {
    if (!this.started) return 0
    return Math.max(0, this.now() - this.startedAt)
  }

  snapshot(): {
    iterations: number
    tokens: number
    costUsd: number
    elapsedMs: number
    reason: StopReason | null
  } {
    return {
      iterations: this.iterations,
      tokens: this.tokens,
      costUsd: this.costUsd,
      elapsedMs: this.elapsedMs(),
      reason: this.reason
    }
  }

  addUsage(inputTokens: number, outputTokens: number, costUsd: number): GuardDecision {
    this.tokens += Math.max(0, inputTokens) + Math.max(0, outputTokens)
    this.costUsd += Math.max(0, costUsd)
    return this.poll()
  }

  beginIteration(): GuardDecision {
    this.iterations += 1
    if (this.iterations > this.limits.maxIterations) return this.stop('max_iterations')
    return this.poll()
  }

  recordFindingAttempt(findingId: string): GuardDecision {
    const next = (this.findingAttempts.get(findingId) ?? 0) + 1
    this.findingAttempts.set(findingId, next)
    if (next > this.limits.maxAttemptsPerFinding) {
      return { action: 'skip_finding', reason: 'max_attempts_per_finding' }
    }
    return this.poll()
  }

  /** العودة إلى بصمة أقدم للملف نفسه تُعد ذبذبة. الثبات على الحالة السابقة لا يوقف الجولة. */
  recordFileHash(file: string, hash: string): GuardDecision {
    const history = this.fileHashes.get(file) ?? []
    const previous = history[history.length - 1]
    if (previous === hash) return { action: 'continue' }
    if (history.includes(hash)) return this.stop('oscillation')
    history.push(hash)
    if (history.length > HASH_MEMORY) history.shift()
    this.fileHashes.set(file, history)
    return this.poll()
  }

  /** الظهور الثاني للتوقيع نفسه بعد محاولة إصلاح يوقف الحلقة. */
  recordError(signature: string): GuardDecision {
    const count = (this.errors.get(signature) ?? 0) + 1
    this.errors.set(signature, count)
    if (count >= 2) return this.stop('recurring_error')
    return this.poll()
  }

  mark(reason: StopReason): GuardDecision {
    return this.stop(reason)
  }

  poll(): GuardDecision {
    if (this.reason) return { action: 'stop', reason: this.reason }
    if (this.started && this.elapsedMs() > this.limits.maxDurationMs) return this.stop('time_budget')
    if (this.tokens > this.limits.maxTokens) return this.stop('token_budget')
    if (this.costUsd > this.limits.maxCostUsd) return this.stop('cost_budget')
    return { action: 'continue' }
  }

  private stop(reason: StopReason): GuardDecision {
    this.reason = reason
    return { action: 'stop', reason }
  }
}
