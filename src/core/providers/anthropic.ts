/** محوّل أنثروبيك: رأس المفتاح وتدفق الأحداث مختلفان. */

import { estimateTokensFromText } from './cost'
import { postJson } from './http'
import { readSseData } from './sse'
import type { CompletionRequest, LlmProvider, StreamPart } from './types'

export function createAnthropic(options: {
  apiKey: string
  baseUrl?: string
  defaultModel: string
  models: string[]
  fetchImpl?: typeof fetch
}): LlmProvider {
  const fetchImpl = options.fetchImpl ?? fetch
  const base = (options.baseUrl || 'https://api.anthropic.com').replace(/\/$/, '')
  return {
    id: 'anthropic',
    labelAr: 'أنثروبيك',
    labelEn: 'Anthropic',
    kind: 'anthropic',
    defaultModel: options.defaultModel,
    models: options.models,
    complete(request) {
      return stream(base, options.apiKey, request, fetchImpl)
    }
  }
}

async function* stream(base: string, apiKey: string, request: CompletionRequest, fetchImpl: typeof fetch): AsyncIterable<StreamPart> {
  const system = request.messages.filter((item) => item.role === 'system').map((item) => item.content).join('\n\n')
  const response = await postJson(
    `${base}/v1/messages`,
    { 'x-api-key': apiKey, 'anthropic-version': '2023-06-01' },
    {
      model: request.model,
      max_tokens: request.maxTokens ?? 1600,
      temperature: request.temperature ?? 0.1,
      // كتلة النظام ثابتة عبر مقاطع الملف الواحد، فتُعلَّم للتخزين المؤقت (تُتجاهل تحت حد الطول الأدنى).
      system: system ? [{ type: 'text', text: system, cache_control: { type: 'ephemeral' } }] : undefined,
      stream: true,
      messages: request.messages.filter((item) => item.role !== 'system').map(toAnthropic),
      tools: request.tools?.map((tool) => ({ name: tool.name, description: tool.description, input_schema: tool.parameters }))
    },
    request.signal,
    fetchImpl
  )
  if (!response.body) return
  let inputTokens = 0
  let outputTokens = 0
  let sawUsage = false
  let text = ''
  let toolName = ''
  let toolId = ''
  let toolArgs = ''
  for await (const data of readSseData(response.body)) {
    const json = JSON.parse(data) as {
      type?: string
      message?: { usage?: { input_tokens?: number } }
      content_block?: { type?: string; id?: string; name?: string }
      delta?: { text?: string; partial_json?: string }
      usage?: { output_tokens?: number }
    }
    if (json.type === 'message_start') {
      inputTokens = json.message?.usage?.input_tokens ?? 0
      sawUsage = true
    }
    if (json.type === 'content_block_start' && json.content_block?.type === 'tool_use') {
      toolId = json.content_block.id ?? ''
      toolName = json.content_block.name ?? ''
      toolArgs = ''
    }
    if (json.type === 'content_block_delta' && json.delta?.text) {
      text += json.delta.text
      yield { type: 'text', text: json.delta.text }
    }
    if (json.delta?.partial_json) toolArgs += json.delta.partial_json
    if (json.type === 'content_block_stop' && toolName) {
      yield { type: 'tool_call', call: { id: toolId || toolName, name: toolName, arguments: toolArgs || '{}' } }
      toolName = ''
    }
    if (json.type === 'message_delta' && json.usage?.output_tokens) {
      outputTokens = json.usage.output_tokens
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

function toAnthropic(message: CompletionRequest['messages'][number]): Record<string, unknown> {
  if (message.role === 'tool') {
    return { role: 'user', content: [{ type: 'tool_result', tool_use_id: message.toolCallId, content: message.content }] }
  }
  if (message.toolCalls?.length) {
    return {
      role: 'assistant',
      content: message.toolCalls.map((call) => ({
        type: 'tool_use',
        id: call.id,
        name: call.name,
        input: parse(call.arguments)
      }))
    }
  }
  return { role: message.role === 'assistant' ? 'assistant' : 'user', content: message.content }
}

function parse(raw: string): unknown {
  try {
    return JSON.parse(raw)
  } catch {
    return {}
  }
}
