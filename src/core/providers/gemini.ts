/** محوّل جيميناي: المفتاح في الاستعلام والنص داخل المرشحين. */

import { estimateTokensFromText } from './cost'
import { postJson } from './http'
import { readSseData } from './sse'
import type { CompletionRequest, LlmProvider, StreamPart } from './types'

export function createGemini(options: {
  apiKey: string
  baseUrl?: string
  defaultModel: string
  models: string[]
  fetchImpl?: typeof fetch
}): LlmProvider {
  const fetchImpl = options.fetchImpl ?? fetch
  const base = (options.baseUrl || 'https://generativelanguage.googleapis.com/v1beta').replace(/\/$/, '')
  return {
    id: 'gemini',
    labelAr: 'جيميناي',
    labelEn: 'Google Gemini',
    kind: 'gemini',
    defaultModel: options.defaultModel,
    models: options.models,
    complete(request) {
      return stream(base, options.apiKey, request, fetchImpl)
    }
  }
}

async function* stream(base: string, apiKey: string, request: CompletionRequest, fetchImpl: typeof fetch): AsyncIterable<StreamPart> {
  const system = request.messages.filter((item) => item.role === 'system').map((item) => item.content).join('\n\n')
  const url = `${base}/models/${encodeURIComponent(request.model)}:streamGenerateContent?alt=sse&key=${encodeURIComponent(apiKey)}`
  const response = await postJson(
    url,
    {},
    {
      systemInstruction: system ? { parts: [{ text: system }] } : undefined,
      contents: request.messages.filter((item) => item.role !== 'system').map((item) => ({
        role: item.role === 'assistant' ? 'model' : 'user',
        parts: [{ text: item.content }]
      })),
      generationConfig: { temperature: request.temperature ?? 0.1, maxOutputTokens: request.maxTokens ?? 1600 }
    },
    request.signal,
    fetchImpl
  )
  if (!response.body) return
  let text = ''
  let inputTokens = 0
  let outputTokens = 0
  let sawUsage = false
  for await (const data of readSseData(response.body)) {
    const json = JSON.parse(data) as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>
      usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number }
    }
    const part = json.candidates?.[0]?.content?.parts?.map((item) => item.text ?? '').join('') ?? ''
    if (part) {
      text += part
      yield { type: 'text', text: part }
    }
    if (json.usageMetadata) {
      inputTokens = json.usageMetadata.promptTokenCount ?? inputTokens
      outputTokens = json.usageMetadata.candidatesTokenCount ?? outputTokens
      sawUsage = true
    }
  }
  if (!sawUsage) {
    inputTokens = estimateTokensFromText(JSON.stringify(request.messages))
    outputTokens = estimateTokensFromText(text)
  }
  yield { type: 'usage', usage: { inputTokens, outputTokens, estimated: !sawUsage } }
  yield { type: 'done', finishReason: 'stop' }
}
