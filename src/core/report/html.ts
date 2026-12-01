/** صفحة HTML مستقلة يمكن طباعتها إلى PDF. */

import type { ScanReport, VerifyResult } from '../domain/report'
import { reportToMarkdown } from './markdown'

export function reportToHtml(report: ScanReport, verify?: VerifyResult | null, locale: 'ar' | 'en' = 'ar'): string {
  const body = reportToMarkdown(report, verify, locale).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  const dir = locale === 'ar' ? 'rtl' : 'ltr'
  const title = locale === 'ar' ? 'تقرير أخطبوط' : 'Octopus report'
  return `<!doctype html><html lang="${locale}" dir="${dir}"><meta charset="utf-8"><title>${title}</title>
<style>body{font-family:sans-serif;background:#f6f3ec;color:#1c2420;margin:2rem;line-height:1.7}pre{white-space:pre-wrap}</style>
<pre>${body}</pre></html>`
}
