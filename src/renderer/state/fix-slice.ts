/** شريحة الإصلاح: كل انتقال يمر عبر آلة الحالة (fix-machine) ومربوط بالجولة والمشروع اللذين بدأاه. */

import { useState } from 'react'
import type { GitBackupReason } from '@core/fix/git-reason'
import type { FixProposal, VerifyResult } from '@core/domain/report'
import { reportAfterFixVerify, reportWithoutFingerprints } from '@core/report/refresh'
import { canFix, nextFixPhase, type FixEvent, type FixPhase } from './fix-machine'
import { errorText, type SessionContext } from './session'

export interface FixState {
  runId: string
  proposals: FixProposal[]
  gitMode: string
  gitReason?: GitBackupReason
  accepted: Record<string, boolean>
  phase: FixPhase
  verify: VerifyResult | null
  applied: string[]
}

export interface FixSlice {
  fix: FixState | null
  resetFix: () => void
  startFix: () => Promise<void>
  toggleFix: (id: string) => void
  applyFix: () => Promise<void>
  verifyFix: () => Promise<void>
  rollback: () => Promise<void>
}

export function useFixSlice(session: SessionContext): FixSlice {
  const [fix, setFix] = useState<FixState | null>(null)
  const { generation, setReport, setError, setView } = session

  // ينقل المرحلة عبر الآلة فقط، ويتجاهل الانتقال إن تغيّرت الجولة أو كان غير مسموح.
  const stepFix = (runId: string, event: FixEvent, patch: Partial<FixState> = {}) =>
    setFix((current) => {
      if (!current || current.runId !== runId) return current
      const phase = nextFixPhase(current.phase, event)
      return phase ? { ...current, ...patch, phase } : current
    })

  return {
    fix,
    resetFix: () => setFix(null),
    startFix: async () => {
      if (!session.report || !window.octopus) return
      setView('fix')
      setFix({ runId: '', proposals: [], gitMode: '', accepted: {}, phase: 'planning', verify: null, applied: [] })
      const started = generation.current
      try {
        const opened = await window.octopus.openFix(session.report)
        if (generation.current !== started) return
        const accepted: Record<string, boolean> = {}
        for (const proposal of opened.proposals) accepted[proposal.id] = false
        setFix({ runId: opened.runId, proposals: opened.proposals, gitMode: opened.git.mode, gitReason: opened.git.reason, accepted, phase: 'review', verify: null, applied: [] })
      } catch (caught) {
        if (generation.current !== started) return
        setError(errorText(caught, 'تعذّر تجهيز الإصلاح'))
        setFix(null)
        setView('report')
      }
    },
    toggleFix: (id) => {
      setFix((current) => (current && canFix(current.phase, 'toggle') ? { ...current, accepted: { ...current.accepted, [id]: !current.accepted[id] } } : current))
    },
    applyFix: async () => {
      if (!fix || !window.octopus || !canFix(fix.phase, 'apply')) return
      const { runId, proposals } = fix
      const ids = Object.entries(fix.accepted).filter(([, on]) => on).map(([id]) => id)
      stepFix(runId, 'apply')
      const started = generation.current
      try {
        const result = await window.octopus.applyFix(runId, ids)
        if (generation.current !== started) return
        const appliedIds = new Set(result.applied)
        const fingerprints = proposals.filter((item) => appliedIds.has(item.id)).map((item) => item.fingerprint)
        setReport((current) => (current ? reportWithoutFingerprints(current, fingerprints) : current))
        stepFix(runId, 'applied', { applied: result.applied })
      } catch (caught) {
        setError(errorText(caught, 'تعذّر التطبيق'))
        stepFix(runId, 'applied')
      }
    },
    verifyFix: async () => {
      if (!fix || !window.octopus || !canFix(fix.phase, 'verify')) return
      const runId = fix.runId
      stepFix(runId, 'verify')
      const started = generation.current
      try {
        const verify = await window.octopus.verifyFix(runId)
        if (generation.current !== started) return
        setReport((current) => (current ? reportAfterFixVerify(current, verify.unresolvedFindings, verify.recheckedFiles) : current))
        stepFix(runId, 'verified', { verify })
      } catch (caught) {
        setError(errorText(caught, 'تعذّر التحقق'))
        stepFix(runId, 'verifyFailed')
      }
    },
    rollback: async () => {
      if (!fix || !window.octopus || !canFix(fix.phase, 'rollback')) return
      await window.octopus.rollbackFix(fix.runId)
      setReport(() => session.baseline)
      setFix(null)
      setView('report')
    }
  }
}
