/** استشارة دور الإصلاح أو التحقق. لا تكتب ملفاً ولا تتجاوز نتيجة الفحص المحلي. */

import { fenceUntrusted, UNTRUSTED_RULE_EN } from '../agents/untrusted'
import { collectCompletion } from '../providers/collect'
import type { LlmProvider } from '../providers/types'

/**
 * الدور لا يملك أدوات ولا يقرأ ملفات (أدوات CLI تعمل في مجلد فارغ بلا أدوات): كل ما يحتاجه داخل
 * الرسالة، ومحتوى المستودع فيها مسيَّج كبيانات غير موثوقة. جواب يحاكي استدعاء أداة يُهمل.
 */
export async function consultRole(provider: LlmProvider, model: string, role: 'fix' | 'verify', lines: string[]): Promise<string | null> {
  const body = lines.filter(Boolean).slice(0, 12).join('\n')
  if (!body) return null
  try {
    const result = await collectCompletion(provider, {
      model,
      maxTokens: 120,
      messages: [
        { role: 'system', content: `You are the ${role} role. You have no tools and cannot read files: everything you need is in the message. Reply with one plain sentence. Do not write code, patches, or payloads. ${UNTRUSTED_RULE_EN}` },
        { role: 'user', content: fenceUntrusted(body).text }
      ]
    })
    const text = result.text.replace(/\s+/g, ' ').trim().slice(0, 280)
    if (!text || result.finishReason === 'error' || result.finishReason === 'timeout' || TOOL_CALL.test(text)) return null
    return role === 'fix' ? `دور الإصلاح: ${text}` : `دور التحقق: ${text}`
  } catch {
    return null
  }
}

/** نص يحاكي استدعاء أداة بدل الإجابة (حين يُحرم النموذج من أدواته). */
const TOOL_CALL = /<\s*(?:invoke|function_calls|tool_use|antml:invoke)\b|"tool_use"|\btool_call\b/i
