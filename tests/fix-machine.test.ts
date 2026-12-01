import { describe, expect, it } from 'vitest'
import { canFix, isFixBusy, nextFixPhase, type FixEvent, type FixPhase } from '../src/renderer/state/fix-machine'

const phases: FixPhase[] = ['planning', 'review', 'applying', 'verifying', 'done']
const events: FixEvent[] = ['opened', 'apply', 'applied', 'verify', 'verified', 'verifyFailed', 'toggle', 'rollback']

describe('fix state machine', () => {
  it('follows the happy path', () => {
    let p: FixPhase = 'planning'
    for (const e of ['opened', 'apply', 'applied', 'verify', 'verified'] as FixEvent[]) p = nextFixPhase(p, e)!
    expect(p).toBe('done')
  })
  it('rejects every input while busy except its own completion', () => {
    for (const p of phases.filter(isFixBusy)) {
      const allowed = events.filter((e) => canFix(p, e))
      expect(allowed.length).toBe(p === 'verifying' ? 2 : 1)
      expect(canFix(p, 'apply')).toBe(false)
      expect(canFix(p, 'rollback')).toBe(false)
      expect(canFix(p, 'toggle')).toBe(false)
    }
  })
  it('failures return to review', () => {
    expect(nextFixPhase('applying', 'applied')).toBe('review')
    expect(nextFixPhase('verifying', 'verifyFailed')).toBe('review')
  })
  it('keeps post-verify actions available', () => {
    expect(canFix('done', 'apply')).toBe(true)
    expect(canFix('done', 'verify')).toBe(true)
    expect(canFix('done', 'toggle')).toBe(true)
  })
  it('every target is a known phase', () => {
    for (const p of phases) for (const e of events) {
      const n = nextFixPhase(p, e)
      if (n) expect(phases).toContain(n)
    }
  })
  it('undefined phase allows nothing', () => expect(canFix(undefined, 'apply')).toBe(false))
})
