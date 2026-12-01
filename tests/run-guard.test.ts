import { describe, expect, it } from 'vitest'
import { DEFAULT_LIMITS } from '@core/domain/limits'
import { RunGuard } from '@core/guards/run-guard'

function guard(partial: Partial<typeof DEFAULT_LIMITS> = {}, now = () => 0) {
  const instance = new RunGuard({ ...DEFAULT_LIMITS, ...partial }, now)
  instance.start()
  return instance
}

describe('حارس الجولة', () => {
  it('يوقف عند تجاوز عدد المحاولات', () => {
    const run = guard({ maxIterations: 2 })
    expect(run.beginIteration().action).toBe('continue')
    expect(run.beginIteration().action).toBe('continue')
    expect(run.beginIteration()).toEqual({ action: 'stop', reason: 'max_iterations' })
  })

  it('يتجاوز المحاولة لكل نتيجة دون إيقاف الجولة كلها', () => {
    const run = guard({ maxAttemptsPerFinding: 1 })
    expect(run.recordFindingAttempt('a').action).toBe('continue')
    expect(run.recordFindingAttempt('a')).toEqual({ action: 'skip_finding', reason: 'max_attempts_per_finding' })
    expect(run.poll().action).toBe('continue')
  })

  it('يرصد الرجوع إلى حالة أقدم للملف', () => {
    const run = guard()
    expect(run.recordFileHash('a.js', 'A').action).toBe('continue')
    expect(run.recordFileHash('a.js', 'A').action).toBe('continue')
    expect(run.recordFileHash('a.js', 'B').action).toBe('continue')
    expect(run.recordFileHash('a.js', 'A')).toEqual({ action: 'stop', reason: 'oscillation' })
  })

  it('يوقف عند تكرار الخطأ نفسه', () => {
    const run = guard()
    expect(run.recordError('same').action).toBe('continue')
    expect(run.recordError('same')).toEqual({ action: 'stop', reason: 'recurring_error' })
  })

  it('يحترم ميزانية الرموز والتكلفة والوقت', () => {
    const run = guard({ maxTokens: 10, maxCostUsd: 1, maxDurationMs: 50 })
    expect(run.addUsage(6, 5, 0)).toEqual({ action: 'stop', reason: 'token_budget' })
    const cost = guard({ maxCostUsd: 0.5 })
    expect(cost.addUsage(0, 0, 0.6)).toEqual({ action: 'stop', reason: 'cost_budget' })
    let now = 0
    const timed = guard({ maxDurationMs: 100 }, () => now)
    now = 150
    expect(timed.poll()).toEqual({ action: 'stop', reason: 'time_budget' })
  })
})
