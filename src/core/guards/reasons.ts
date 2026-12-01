/** أسباب التوقف الصريحة. لا تُخفى عن التقرير. */

export const STOP_REASONS = [
  'completed',
  'max_iterations',
  'token_budget',
  'cost_budget',
  'time_budget',
  'oscillation',
  'recurring_error',
  'max_findings',
  'no_safe_progress',
  'aborted'
] as const

export type StopReason = (typeof STOP_REASONS)[number]

export type GuardDecision =
  | { action: 'continue' }
  | { action: 'skip_finding'; reason: 'max_attempts_per_finding' }
  | { action: 'stop'; reason: StopReason }
