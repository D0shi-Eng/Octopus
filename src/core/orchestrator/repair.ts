/** إعادة تطبيق الرقع المقبولة سابقاً فقط، بحسب البصمة لا بحسب نتيجة جديدة. */

import type { FixProposal } from '../domain/report'

export function proposalsForAcceptedFingerprints(accepted: Set<string>, fresh: FixProposal[]): FixProposal[] {
  return fresh.filter((item) => accepted.has(item.fingerprint))
}
