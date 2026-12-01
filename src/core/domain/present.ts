/** اختيار نص الملاحظة حسب لغة الواجهة الحالية. */

import type { Finding, FindingCopy } from './finding'

export function withLocale(locale: 'ar' | 'en', copy: FindingCopy): Pick<Finding, 'title' | 'explanation' | 'suggestion' | 'copy'> {
  return {
    title: locale === 'ar' ? copy.titleAr : copy.titleEn,
    explanation: locale === 'ar' ? copy.explanationAr : copy.explanationEn,
    suggestion: locale === 'ar' ? copy.suggestionAr : copy.suggestionEn,
    copy
  }
}

export function presentText(primary: string, arabic: string | undefined, english: string | undefined, locale: 'ar' | 'en'): string {
  if (locale === 'en') return english || primary
  return arabic || primary
}
