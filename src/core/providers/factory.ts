/** إنشاء المزوّد من المعرّف. المحرك المحلي ليس نموذجاً لغوياً. */

import { createAnthropic } from './anthropic'
import { createGemini } from './gemini'
import { createOpenAiCompatible } from './openai-compatible'
import { presetById } from './presets'
import { withRetry, type RetryPolicy } from './retry'
import type { LlmProvider } from './types'

export interface CreateProviderOptions {
  apiKey?: string
  baseUrl?: string
  model?: string
  fetchImpl?: typeof fetch
  retry?: RetryPolicy
}

export function createProvider(id: string, options: CreateProviderOptions = {}): LlmProvider {
  const preset = presetById(id)
  if (!preset) throw new Error(`مزوّد غير معروف: ${id}`)
  if (preset.kind === 'local-rules') throw new Error('المحرك المحلي لا يستخدم واجهة النموذج')
  const model = options.model || preset.defaultModel
  const models = preset.models.includes(model) ? preset.models : [model, ...preset.models]
  const baseUrl = options.baseUrl || preset.baseUrl
  const provider =
    preset.kind === 'anthropic'
      ? createAnthropic({ apiKey: options.apiKey ?? '', baseUrl, defaultModel: model, models, fetchImpl: options.fetchImpl })
      : preset.kind === 'gemini'
        ? createGemini({ apiKey: options.apiKey ?? '', baseUrl, defaultModel: model, models, fetchImpl: options.fetchImpl })
        : createOpenAiCompatible({
            id: preset.id,
            labelAr: preset.labelAr,
            labelEn: preset.labelEn,
            baseUrl,
            defaultModel: model,
            models,
            apiKey: options.apiKey ?? '',
            fetchImpl: options.fetchImpl
          })
  return withRetry(provider, options.retry)
}

export function keyProblem(id: string, apiKey: string): string | null {
  const preset = presetById(id)
  if (!preset) return 'مزوّد غير معروف'
  if (preset.kind === 'local-rules' || preset.keyOptional) return null
  if (!apiKey.trim()) return 'المفتاح مطلوب لهذا المزوّد'
  return null
}
