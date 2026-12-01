/** جملة الصدق الثابتة. لا ندّعي خلو المشروع من العيوب. */

import type { Coverage } from '../domain/report'
import type { StopReason } from '../guards/reasons'

export function honesty(coverage: Coverage, findingCount: number): { ar: string; en: string } {
  const skipped = coverage.agentsSkippedNoLlm.length
  return {
    ar: [
      findingCount === 0 ? 'لم تُسجَّل نتائج ضمن التغطية الحالية.' : `سُجّلت ${findingCount} نتيجة ضمن التغطية الحالية.`,
      `شُغّل ${coverage.agentsRan} وكيلاً من ${coverage.agentsSelected} مختاراً، والكتالوج فيه ${coverage.catalogSize}.`,
      skipped ? `بقيت ${skipped} من طابور النموذج بلا استدعاء. الفحص المحلي للوكلاء المطابقين اكتمل.` : 'طابور النموذج استُدعي أو أوقفه الحارس.',
      `قُرئ ${coverage.filesRead} ملفاً نصياً بالكامل، وفُحص ${coverage.binaries} ملفاً كبيانات ثنائية.`,
      coverage.dependencyFiles
        ? `ملفات الاعتماديات ${coverage.dependencyFiles} وُوجِهت للمكتبات والملفات التنفيذية ولم تُراجع حرفاً حرفاً كشيفرة المشروع.`
        : 'لا مجلد اعتماديات في هذا الجرد.',
      coverage.unscannedCount
        ? `توقف الفحص قبل ${coverage.unscannedCount} ملفاً، منها: ${coverage.unscanned.slice(0, 8).join('، ')}.`
        : 'لم يُستبعد ملف مشروع بسبب حجمه.',
      coverage.ignored.length ? `بقيت مستثناة ومعروضة: ${coverage.ignored.slice(0, 4).map((item) => item.path).join('، ')}.` : 'لا مسارات مستثناة.',
      'هذا ليس حكماً بأن المشروع سليم، ولا بأن العيوب المتبقية صفر.'
    ].join(' '),
    en: [
      findingCount === 0 ? 'No findings were recorded within the current coverage.' : `${findingCount} findings were recorded within the current coverage.`,
      `Ran ${coverage.agentsRan} of ${coverage.agentsSelected} selected agents. The catalog holds ${coverage.catalogSize}.`,
      skipped ? `${skipped} agents in the model queue were not called. Matching local inspectors still ran.` : 'The model queue was called, or the guard stopped it.',
      `${coverage.filesRead} text files were fully read, and ${coverage.binaries} files were scanned as binaries.`,
      coverage.dependencyFiles
        ? `${coverage.dependencyFiles} dependency files were checked for libraries and executables, not read character by character as project source.`
        : 'No dependency directory was in this inventory.',
      coverage.unscannedCount
        ? `The scan stopped before ${coverage.unscannedCount} files, including: ${coverage.unscanned.slice(0, 8).join(', ')}.`
        : 'No project file was dropped because of its size.',
      coverage.ignored.length ? `Still excluded, and listed: ${coverage.ignored.slice(0, 4).map((item) => item.path).join(', ')}.` : 'No paths were excluded.',
      'This is not a claim that the project is clean, and not a claim that zero issues remain.'
    ].join(' ')
  }
}

export const STOP_LABEL_AR: Record<StopReason, string> = {
  completed: 'اكتملت الجولة ضمن السقف',
  max_iterations: 'بلغ عدد محاولات الإصلاح السقف',
  token_budget: 'بلغت ميزانية الرموز السقف',
  cost_budget: 'بلغت ميزانية التكلفة السقف',
  time_budget: 'بلغ الوقت السقف',
  oscillation: 'رُصد تردد بين حالتين للملف نفسه',
  recurring_error: 'تكرر الخطأ نفسه بعد الإصلاح',
  max_findings: 'بلغ عدد النتائج السقف',
  no_safe_progress: 'لا يوجد تقدم آمن إضافي',
  aborted: 'أوقفت الجولة'
}

export const STOP_LABEL_EN: Record<StopReason, string> = {
  completed: 'The run finished within the cap',
  max_iterations: 'Fix attempts hit the iteration cap',
  token_budget: 'The token budget was reached',
  cost_budget: 'The cost budget was reached',
  time_budget: 'The time budget was reached',
  oscillation: 'The same file oscillated between states',
  recurring_error: 'The same error returned after a fix',
  max_findings: 'The findings cap was reached',
  no_safe_progress: 'No further safe progress',
  aborted: 'The run was stopped'
}
