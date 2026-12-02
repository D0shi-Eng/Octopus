/** تحديث التقرير بعد قبول رقعة أو بعد إعادة الفحص، دون ادّعاء الصفر. */

import type { Finding } from '../domain/finding'
import type { ScanReport } from '../domain/report'
import { honesty } from './honesty'
import { engineOf } from '../verify/classify'

export function reportWithFindings(report: ScanReport, findings: Finding[]): ScanReport {
  const words = honesty(report.coverage, findings.length)
  return { ...report, findings, honestyAr: words.ar, honestyEn: words.en }
}

export function reportWithoutFingerprints(report: ScanReport, fingerprints: Iterable<string>): ScanReport {
  const drop = new Set(fingerprints)
  return reportWithFindings(report, report.findings.filter((finding) => !drop.has(finding.fingerprint)))
}

/** محركات تعيد التحقق بعد الإصلاح تشغيلها فعلاً (الفحص الحتمي). غيرها لا يُعاد. */
const RECHECKED = new Set(['catalog', 'project-rule'])

/**
 * التقرير بعد التحقق من الإصلاح: نتائج المحركات المعاد تشغيلها تُستبدل بنتيجة إعادة الفحص،
 * ونتائج بقية المحركات (دلالي، نموذج، اعتماديات، بنيوي، خارجي) تبقى معلّمة «لم يُعَد فحصها»
 * بدل أن تختفي كأنها حُلّت.
 */
export function reportAfterFixVerify(report: ScanReport, rescanned: Finding[], recheckedFiles?: string[]): ScanReport {
  const readable = recheckedFiles ? new Set(recheckedFiles) : null
  const rechecked = (finding: Finding) => RECHECKED.has(engineOf(finding)) && (!readable || !finding.file || readable.has(finding.file))
  const kept = report.findings
    .filter((finding) => !rechecked(finding))
    .map((finding) => ({ ...finding, recheck: 'not-rechecked' as const }))
  const seen = new Set(kept.map((finding) => finding.fingerprint))
  return reportWithFindings(report, [...kept, ...rescanned.filter((finding) => !seen.has(finding.fingerprint))])
}

/**
 * تقرير جلسة الإصلاح من التقرير الموثوق في العملية الرئيسية فقط: الطلب القادم من الواجهة
 * يضيّق القائمة ببصمات موجودة ولا يضيف نتيجة ولا رقعة ولا يغيّر الجذر.
 */
export function narrowTrustedReport(trusted: ScanReport, requested: unknown): ScanReport {
  const list = (requested as { findings?: unknown } | null)?.findings
  const wanted = new Set(Array.isArray(list) ? list.map((item) => (item as { fingerprint?: unknown } | null)?.fingerprint).filter((value): value is string => typeof value === 'string') : [])
  return { ...trusted, findings: trusted.findings.filter((finding) => wanted.has(finding.fingerprint)) }
}
