/** استشارة دور الإصلاح أو التحقق. لا تكتب ملفاً ولا تتجاوز نتيجة الفحص المحلي. */

import { collectCompletion } from '../providers/collect'
import type { LlmProvider } from '../providers/types'

export async function consultRole(provider: LlmProvider, model: string, role: 'fix' | 'verify', lines: string[]): Promise<string | null> {
  const body = lines.filter(Boolean).slice(0, 12).join('\n')
  if (!body) return null
  try {
    const result = await collectCompletion(provider, {
      model,
      maxTokens: 80,
      messages: [
        { role: 'system', content: `You are the ${role} role. Reply with one sentence. Do not write code, patches, or payloads.` },
        { role: 'user', content: body }
      ]
    })
    const text = result.text.replace(/\s+/g, ' ').trim().slice(0, 280)
    if (!text || result.finishReason === 'error' || result.finishReason === 'timeout') return null
    return role === 'fix' ? `دور الإصلاح: ${text}` : `دور التحقق: ${text}`
  } catch {
    return null
  }
}
