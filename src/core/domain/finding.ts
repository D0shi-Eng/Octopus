/** شكل النتيجة والإصلاح الآمن. السر لا يُخزَّن داخل الرقعة. */

import type { Severity } from './severity'
import type { Verification } from './verification'

export type PatchStyle = 'node' | 'python' | 'shell'

export type SafePatch =
  | { kind: 'literal-to-env'; file: string; line: number; envName: string; style: PatchStyle; ident?: string }
  | { kind: 'replace-span'; file: string; line: number; search: string; replace: string }
  | { kind: 'disable-eval'; file: string; line: number }
  | { kind: 'sql-placeholder'; file: string; line: number }

export interface FindingCopy {
  titleAr: string
  titleEn: string
  explanationAr: string
  explanationEn: string
  suggestionAr: string
  suggestionEn: string
}

export interface Finding {
  id: string
  agentId: string
  ruleId: string
  severity: Severity
  title: string
  explanation: string
  suggestion: string
  /** النصان معاً حتى يتبدل العرض مع لغة الواجهة دون إعادة فحص. */
  copy?: FindingCopy
  file?: string
  line?: number
  snippet?: string
  confidence: 'high' | 'medium' | 'low'
  fingerprint: string
  safePatch?: SafePatch
  priorDecision?: 'accepted' | 'rejected'
  /** موقعها من آخر تشغيل للمشروع؛ يغيب في أول تشغيل. */
  baseline?: 'new' | 'unchanged'
  /** حكم بوابات التحقق. غيابه يعني أن النتيجة لم تمر بالتحقق بعد. */
  verification?: Verification
  /** بعد التحقق من إصلاح: نتيجة محرك لم يُعِد التحقق تشغيله، فبقيت كما هي دون حكم جديد. */
  recheck?: 'not-rechecked'
}

export interface DecisionRecord {
  fingerprint: string
  action: 'accepted' | 'rejected'
  at: string
}
