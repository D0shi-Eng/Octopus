/** نصوص كل اهتمام. الأنماط لكل عائلة لغات في language-regex.mjs. */

import { regexFor } from './language-regex.mjs'

const copy = {
  security: {
    titleAr: 'حوض أمن في ملف اللغة',
    titleEn: 'Security sink in a language file',
    explanationAr: 'السطر يطابق تنفيذاً ديناميكياً أو HTML خاماً أو إلغاء تحقق.',
    explanationEn: 'The line matches dynamic execution, raw HTML, or disabled verification.',
    suggestionAr: 'أبعد الإدخال غير الموثوق عن هذا الاستدعاء.',
    suggestionEn: 'Keep untrusted input away from this call.'
  },
  bugs: {
    titleAr: 'مسار خطأ أو مقارنة هشة',
    titleEn: 'Empty error path or loose comparison',
    explanationAr: 'التقاط فارغ أو مقارنة فضفاضة يخفيان العطل.',
    explanationEn: 'An empty catch or a loose comparison hides the failure.',
    suggestionAr: 'سجّل الخطأ أو ضيّق المقارنة.',
    suggestionEn: 'Log the error or tighten the comparison.'
  },
  performance: {
    titleAr: 'عمل متكرر أو قراءة واسعة',
    titleEn: 'Repeated work or an unbounded read',
    explanationAr: 'تحليل متكرر أو تحديد كل الأعمدة أو حلقات متداخلة على المسار نفسه.',
    explanationEn: 'Repeated parsing, selecting every column, or nested loops on the same path.',
    suggestionAr: 'احسب مرة واحدة أو ضيّق القراءة.',
    suggestionEn: 'Compute once or narrow the read.'
  },
  concurrency: {
    titleAr: 'مهمة بلا حد إلغاء ظاهر',
    titleEn: 'Task without a visible cancellation limit',
    explanationAr: 'انطلاق مهمة متكررة أو متزامنة بلا أثر إلغاء في السطر نفسه.',
    explanationEn: 'A repeated or concurrent task starts without a cancellation mark on the same line.',
    suggestionAr: 'اربط المهمة بإلغاء أو مهلة.',
    suggestionEn: 'Tie the task to cancellation or a timeout.'
  },
  testing: {
    titleAr: 'اختبار متوقف',
    titleEn: 'Skipped test',
    explanationAr: 'اختبار مُعلَّم بالتخطي لا يثبت السلوك.',
    explanationEn: 'A test marked skip does not lock the behavior.',
    suggestionAr: 'أزل التخطي أو اذكر السبب في التقرير.',
    suggestionEn: 'Remove the skip or record why it remains.'
  },
  reliability: {
    titleAr: 'مهلة أو تحقق مُعطَّل',
    titleEn: 'Timeout or verification disabled',
    explanationAr: 'السطر يلغي مهلة أو تحقق شهادة.',
    explanationEn: 'The line disables a timeout or certificate verification.',
    suggestionAr: 'أرجع مهلة محددة وتحققاً مفعلاً.',
    suggestionEn: 'Restore a finite timeout and verification.'
  },
  errors: {
    titleAr: 'خطأ مبتلع',
    titleEn: 'Swallowed error',
    explanationAr: 'الالتقاط فارغ أو يمر بصمت.',
    explanationEn: 'The handler is empty or continues silently.',
    suggestionAr: 'أعد رمي الخطأ أو سجّله مع سببه.',
    suggestionEn: 'Rethrow the error or log it with its cause.'
  },
  data: {
    titleAr: 'تمثيل مال أو زمن هش',
    titleEn: 'Fragile money or time representation',
    explanationAr: 'عدد عائم لمبلغ، أو زمن بلا منطقة ظاهرة في السطر.',
    explanationEn: 'A float for an amount, or a clock read without a zone on the same line.',
    suggestionAr: 'استخدم نوعاً عشرياً أو زمناً بمنطقة.',
    suggestionEn: 'Use a decimal type or a zoned time.'
  }
}

/** يعيد null إن لم يكن للغة نمط خاص بهذا الاهتمام. */
export function languagePattern(langId, concern, nameEn, nameAr) {
  const item = copy[concern]
  if (!item) throw new Error(`لا نمط لاهتمام ${concern}`)
  const regex = regexFor(concern, langId)
  if (!regex) return null
  return {
    id: `lang.${langId}.${concern}`,
    regex,
    severity: concern === 'security' ? 'medium' : 'info',
    confidence: 'low',
    titleAr: `${item.titleAr}: ${nameAr}`,
    titleEn: `${item.titleEn}: ${nameEn}`,
    explanationAr: item.explanationAr,
    explanationEn: item.explanationEn,
    suggestionAr: item.suggestionAr,
    suggestionEn: item.suggestionEn
  }
}
