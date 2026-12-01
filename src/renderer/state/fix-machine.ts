/** آلة حالة جولة الإصلاح: كل انتقال مسموح مُعلن هنا، وما عداه مرفوض. */

export type FixPhase = 'planning' | 'review' | 'applying' | 'verifying' | 'done'

export type FixEvent =
  | 'opened' // اكتمل تجهيز الرقع
  | 'apply' // بدء كتابة المقبول
  | 'applied' // انتهت الكتابة (نجاحًا أو فشلًا) فنعود للمراجعة
  | 'verify' // بدء إعادة الفحص
  | 'verified' // انتهى التحقق بنجاح
  | 'verifyFailed' // فشل التحقق فنعود للمراجعة
  | 'toggle' // قبول رقعة أو تركها
  | 'rollback' // التراجع عن الجولة

// جدول الانتقالات: المرحلة الحالية ← الحدث ← المرحلة التالية.
const TRANSITIONS: Record<FixPhase, Partial<Record<FixEvent, FixPhase>>> = {
  planning: { opened: 'review' },
  review: { apply: 'applying', verify: 'verifying', toggle: 'review', rollback: 'review' },
  applying: { applied: 'review' },
  verifying: { verified: 'done', verifyFailed: 'review' },
  done: { apply: 'applying', verify: 'verifying', toggle: 'done', rollback: 'done' }
}

export function nextFixPhase(phase: FixPhase, event: FixEvent): FixPhase | null {
  return TRANSITIONS[phase][event] ?? null
}

export function canFix(phase: FixPhase | undefined, event: FixEvent): boolean {
  return phase !== undefined && nextFixPhase(phase, event) !== null
}

/** المراحل التي تعمل فيها عملية غير متزامنة ولا يُقبل فيها إدخال. */
export function isFixBusy(phase: FixPhase): boolean {
  return phase === 'planning' || phase === 'applying' || phase === 'verifying'
}
