/** تصدير التقرير إلى ماركداون مع حجب الأسرار. */

import { presentText } from '../domain/present'
import type { ScanReport, VerifyResult } from '../domain/report'
import { redactSecrets } from '../util/text'
import { checkStatusLabel } from './checks'
import { STOP_LABEL_AR, STOP_LABEL_EN } from './honesty'

export function reportToMarkdown(report: ScanReport, verify?: VerifyResult | null, locale: 'ar' | 'en' = 'ar'): string {
  const ar = locale === 'ar'
  const stop = ar ? STOP_LABEL_AR : STOP_LABEL_EN
  const lines = [
    ar ? `# تقرير أخطبوط — ${report.projectName}` : `# Octopus report — ${report.projectName}`,
    '',
    ar ? report.honestyAr : report.honestyEn,
    '',
    report.stopReason ? `${ar ? 'سبب التوقف أثناء الفحص' : 'Scan stop'}: ${stop[report.stopReason]}` : '',
    '',
    ar ? '## التغطية' : '## Coverage',
    '',
    `- ${ar ? 'اللغات' : 'Languages'}: ${report.stack.languages.join(ar ? '، ' : ', ') || (ar ? 'غير محددة' : 'not detected')}`,
    `- ${ar ? 'الأطر' : 'Frameworks'}: ${report.stack.frameworks.join(ar ? '، ' : ', ') || (ar ? 'غير محددة' : 'not detected')}`,
    `- ${ar ? 'نص قُرئ بالكامل' : 'Text fully read'}: ${report.coverage.filesRead}`,
    `- ${ar ? 'فحص ثنائي' : 'Binary scan'}: ${report.coverage.binaries}`,
    `- ${ar ? 'اعتماديات لم تُقرأ حرفاً حرفاً' : 'Dependency files not character-read'}: ${report.coverage.dependencyFiles}`,
    `- ${ar ? 'تعذّرت قراءته' : 'Unreadable'}: ${report.coverage.unreadable.join(ar ? '، ' : ', ') || (ar ? 'لا شيء' : 'none')}`,
    `- ${ar ? 'لم يُفحص بعد التوقف' : 'Unscanned after stop'}: ${report.coverage.unscannedCount ? `${report.coverage.unscannedCount} — ${report.coverage.unscanned.slice(0, 8).join(ar ? '، ' : ', ')}` : (ar ? 'لا شيء' : 'none')}`,
    `- ${ar ? 'مستثنى ومذكور' : 'Excluded and listed'}: ${report.coverage.ignored.map((item) => `${item.path} (${locale === 'ar' ? item.reasonAr : item.reasonEn})`).join(ar ? '؛ ' : '; ') || (ar ? 'لا شيء' : 'none')}`,
    `- ${ar ? 'تكلفة تقديرية' : 'Estimated cost'}: $${report.cost.estimatedUsd.toFixed(4)}`,
    '',
    ar ? '## النتائج' : '## Findings',
    ''
  ]
  if (report.findings.length === 0) lines.push(ar ? 'لا نتائج داخل هذه التغطية.' : 'No findings inside this coverage.')
  for (const finding of report.findings) {
    const shown = {
      title: presentText(finding.title, finding.copy?.titleAr, finding.copy?.titleEn, locale),
      explanation: presentText(finding.explanation, finding.copy?.explanationAr, finding.copy?.explanationEn, locale),
      suggestion: presentText(finding.suggestion, finding.copy?.suggestionAr, finding.copy?.suggestionEn, locale)
    }
    lines.push(`### ${finding.severity} — ${shown.title}`, '', `- ${ar ? 'الوكيل' : 'Agent'}: \`${finding.agentId}\``)
    if (finding.file) lines.push(`- ${ar ? 'الموضع' : 'Location'}: \`${finding.file}${finding.line ? `:${finding.line}` : ''}\``)
    lines.push(`- ${ar ? 'الشرح' : 'Explanation'}: ${shown.explanation}`, `- ${ar ? 'الاقتراح' : 'Suggestion'}: ${shown.suggestion}`)
    if (finding.snippet) lines.push(`- ${ar ? 'مقتطف' : 'Snippet'}: \`${finding.snippet}\``)
    // الحكم والبوابات في التصدير حتى يميّز القارئ المؤكد من المرشّح (V07).
    const check = finding.verification
    if (check) {
      const g = check.gates
      lines.push(`- ${ar ? 'الحكم' : 'Verdict'}: \`${check.verdict}\` · ${ar ? 'البوابات' : 'Gates'}: source=${g.source.status}, flow=${g.flow.status}, corroboration=${g.corroboration.status}, execution=${g.execution.status}`)
      for (const step of check.flow ?? []) lines.push(`  - ${step.kind} \`${step.file ?? finding.file ?? ''}:${step.line}\` ${step.name}`)
    }
    lines.push('')
  }
  if (verify) {
    lines.push(ar ? '## التحقق' : '## Verification', '', ar ? verify.honestyAr : verify.honestyEn, '', `${ar ? 'سبب التوقف' : 'Stop'}: ${stop[verify.stopReason]}`, '')
    if (verify.unresolvedFindings.length) {
      lines.push(ar ? '### ما بقي معلّقاً' : '### Still unresolved', '')
      for (const finding of verify.unresolvedFindings) {
        lines.push(`- ${presentText(finding.title, finding.copy?.titleAr, finding.copy?.titleEn, locale)}${finding.file ? ` (${finding.file})` : ''}`)
      }
      lines.push('')
    }
    if (verify.checks.length) {
      lines.push(ar ? '### أوامر التحقق' : '### Verification commands', '')
      for (const check of verify.checks) lines.push(`- ${checkStatusLabel(check, locale)}`)
    }
  }
  return redactSecrets(lines.join('\n'))
}
