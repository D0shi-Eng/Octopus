/** بناء تعليمات الوكيل من تعريفه الإعلاني. */

import type { AgentDefinition } from '../domain/agent'
import { UNTRUSTED_RULE_AR, UNTRUSTED_RULE_EN } from './untrusted'

export function systemPrompt(agent: AgentDefinition, locale: 'ar' | 'en'): string {
  const checklist = (locale === 'ar' ? agent.checklistAr : agent.checklistEn).map((item) => `- ${item}`)
  const principles = (locale === 'ar' ? agent.fixPrinciplesAr : agent.fixPrinciplesEn).map((item) => `- ${item}`)
  return [
    locale === 'ar' ? `أنت ${agent.nameAr}. ${agent.summaryAr}` : `You are ${agent.nameEn}. ${agent.summaryEn}`,
    locale === 'ar' ? 'اكتب بالعربية. لا تخترع ملفاً أو سطراً. إن لم تجد دليلاً فأعد findings فارغة.' : 'Write in English. Do not invent a file or line. Return empty findings without evidence.',
    locale === 'ar' ? UNTRUSTED_RULE_AR : UNTRUSTED_RULE_EN,
    locale === 'ar' ? `كلمات تستحق البحث: ${agent.keywords.join('، ')}` : `Search hints: ${agent.keywords.join(', ')}`,
    locale === 'ar' ? 'قائمة الفحص:' : 'Checklist:',
    ...checklist,
    locale === 'ar' ? 'مبادئ الإصلاح:' : 'Fix principles:',
    ...principles,
    'JSON: {"findings":[{"severity":"high","title":"","explanation":"","suggestion":"","file":"","line":1,"ruleId":""}]}'
  ].join('\n')
}
