/** أسقف التشغيل التي تمنع الدوران بلا نهاية. */

export interface RunLimits {
  maxIterations: number
  maxAttemptsPerFinding: number
  maxAgents: number
  maxStepsPerAgent: number
  maxTokens: number
  maxCostUsd: number
  maxDurationMs: number
  maxFiles: number
  maxFileBytes: number
  maxFindings: number
  commandTimeoutMs: number
  maxLlmFindings: number
  /** عدد وكلاء النموذج المتزامنين. */
  llmConcurrency: number
}

export const DEFAULT_LIMITS: RunLimits = {
  maxIterations: 3,
  maxAttemptsPerFinding: 2,
  maxAgents: 8,
  maxStepsPerAgent: 6,
  maxTokens: 200_000,
  maxCostUsd: 2,
  maxDurationMs: 10 * 60 * 1000,
  maxFiles: 400,
  maxFileBytes: 180_000,
  maxFindings: 200,
  commandTimeoutMs: 60_000,
  maxLlmFindings: 40,
  llmConcurrency: 2
}

export function mergeLimits(partial?: Partial<RunLimits>): RunLimits {
  const next: RunLimits = { ...DEFAULT_LIMITS }
  if (!partial) return next
  for (const key of Object.keys(DEFAULT_LIMITS) as (keyof RunLimits)[]) {
    const value = partial[key]
    if (typeof value === 'number' && Number.isFinite(value) && value >= 0) next[key] = value
  }
  return next
}
