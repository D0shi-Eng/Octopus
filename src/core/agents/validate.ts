/** التحقق من ملف الوكيل قبل إدخاله إلى السجل. */

import type { AgentDefinition } from '../domain/agent'
import { isSeverity } from '../domain/severity'

export function validateAgent(value: unknown): AgentDefinition | string {
  if (!value || typeof value !== 'object') return 'التعريف ليس كائناً'
  const agent = value as Partial<AgentDefinition>
  if (!agent.id || !/^[a-z0-9._-]+$/.test(agent.id)) return 'معرّف غير صالح'
  if (!agent.nameAr || !agent.nameEn || !agent.domain) return 'الاسم أو المجال ناقص'
  if (!Array.isArray(agent.checklistAr) || agent.checklistAr.length === 0) return 'قائمة الفحص فارغة'
  if (!Array.isArray(agent.checklistEn) || agent.checklistEn.length === 0) return 'قائمة الفحص الإنجليزية فارغة'
  if (agent.checklistEn.some((item) => typeof item !== 'string' || /[\u0600-\u06FF]/.test(item))) return 'قائمة الفحص الإنجليزية فيها نص عربي'
  if (!Array.isArray(agent.globs) || !Array.isArray(agent.languages) || !Array.isArray(agent.frameworks)) return 'الحقول القوائم ناقصة'
  if (typeof agent.priority !== 'number') return 'الأولوية ناقصة'
  for (const pattern of agent.patterns ?? []) {
    if (!isSeverity(pattern.severity)) return `خطورة غير معروفة في ${pattern.id}`
    try {
      RegExp(pattern.regex)
    } catch {
      return `تعبير غير صالح في ${pattern.id}`
    }
  }
  return agent as AgentDefinition
}
