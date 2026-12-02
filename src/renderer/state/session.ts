/** ما تتشاركه الشرائح عن المشروع المفتوح. `generation` يزيد مع كل فتح مشروع فتُهمل نتائج جولة قديمة (A03). */

import type { MutableRefObject } from 'react'
import type { ScanReport } from '@core/domain/report'

export type View = 'home' | 'scan' | 'report' | 'fix' | 'chat' | 'settings'

export interface SessionContext {
  project: string | null
  report: ScanReport | null
  baseline: ScanReport | null
  generation: MutableRefObject<number>
  setReport: (update: (current: ScanReport | null) => ScanReport | null) => void
  setError: (message: string | null) => void
  setView: (view: View) => void
}

export const errorText = (caught: unknown, fallback: string): string => (caught instanceof Error ? caught.message : fallback)
