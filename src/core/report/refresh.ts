/** تحديث التقرير بعد قبول رقعة أو بعد إعادة الفحص، دون ادّعاء الصفر. */

import type { Finding } from '../domain/finding'
import type { ScanReport } from '../domain/report'
import { honesty } from './honesty'

export function reportWithFindings(report: ScanReport, findings: Finding[]): ScanReport {
  const words = honesty(report.coverage, findings.length)
  return { ...report, findings, honestyAr: words.ar, honestyEn: words.en }
}

export function reportWithoutFingerprints(report: ScanReport, fingerprints: Iterable<string>): ScanReport {
  const drop = new Set(fingerprints)
  return reportWithFindings(report, report.findings.filter((finding) => !drop.has(finding.fingerprint)))
}
