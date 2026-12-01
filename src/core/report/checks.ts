/** وصف مقروء لنتيجة أمر التحقق: نجح أو فشل ورمز الخروج. */

import type { CheckResult } from '../domain/report'

export function checkStatusLabel(check: CheckResult, locale: 'ar' | 'en'): string {
  const command = [check.command, ...check.args].join(' ').trim()
  if (check.timedOut) return locale === 'ar' ? `${command} — انتهت المهلة` : `${command} — timed out`
  if (check.ok) return locale === 'ar' ? `${command} — نجح (الخروج 0)` : `${command} — passed (exit 0)`
  const code = check.exitCode === null ? (locale === 'ar' ? 'غير معروف' : 'unknown') : String(check.exitCode)
  return locale === 'ar' ? `${command} — فشل (الخروج ${code})` : `${command} — failed (exit ${code})`
}
