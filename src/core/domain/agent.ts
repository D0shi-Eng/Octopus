/** تعريف وكيل يُحمَّل من ملف إعلاني، لا من نص مثبّت في الواجهة. */

import type { Severity } from './severity'
import type { PatchStyle } from './finding'

export interface DetectionPattern {
  id: string
  regex: string
  flags?: string
  severity: Severity
  titleAr: string
  titleEn: string
  explanationAr: string
  explanationEn: string
  suggestionAr: string
  suggestionEn: string
  confidence?: 'high' | 'medium' | 'low'
  fix?:
    | { kind: 'literal-to-env'; style: PatchStyle }
    | { kind: 'innerhtml-to-text' }
    | { kind: 'replace'; to: string }
    | { kind: 'disable-eval' }
    | { kind: 'sql-placeholder' }
}

export interface AgentDefinition {
  id: string
  nameAr: string
  nameEn: string
  domain: string
  summaryAr: string
  summaryEn: string
  languages: string[]
  frameworks: string[]
  globs: string[]
  tools: string[]
  keywords: string[]
  checklistAr: string[]
  checklistEn: string[]
  fixPrinciplesAr: string[]
  fixPrinciplesEn: string[]
  priority: number
  core: boolean
  patterns?: DetectionPattern[]
  projectRules?: string[]
  /** ملفات مرافقة من مهارة security-audit. لا تُحمَّل كلها في طلب واحد. */
  skills?: string[]
}
