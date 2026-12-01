/** محوّل واحد لكل مزوّد يتحدث بروتوكول أوبن إيه آي، بما فيه المحلي. */

import { estimateTokensFromText } from './cost'
import { postJson } from './http'
import { readSseData } from './sse'
import type { CompletionRequest, LlmProvider, StreamPart, ToolCall } from './types'

export interface OpenAiCompatibleOptions {
  id: string
  labelAr: string
  labelEn: string
  baseUrl: string
  defaultModel: string
  models: string[]
  apiKey: string
  fetchImpl?: typeof fetch
}

export function createOpenAiCompatible(options: OpenAiCompatibleOptions): LlmProvider {
  const fetchImpl = options.fetchImpl ?? fetch
  const base = options.baseUrl.replace(/\/$/, '')
  return {
    id: options.id,
    labelAr: options.labelAr,
    labelEn: options.labelEn,
    kind: 'openai-compatible',
    defaultModel: options.defaultModel,
    models: options.models,
    complete(request) {
      return streamOpenAi(base, options.apiKey, request, fetchImpl)
    }
  }
}

async function* streamOpenAi(base: string, apiKey: string, request: CompletionRequest, fetchImpl: typeof fetch): AsyncIterable<StreamPart> {
  const response = await postJson(
    `${base}/chat/completions`,
    { authorization: `Bearer ${apiKey}` },
    {
      model: request.model,
      messages: request.messages.map(toMessage),
      tools: request.tools?.map((tool) => ({
        type: 'function',
        function: { name: tool.name, description: tool.description, parameters: tool.parameters }
      })),
      temperature: request.temperature ?? 0.1,
      max_tokens: request.maxTokens ?? 1600,
      stream: true,
      stream_options: { include_usage: true }
    },
    request.signal,
    fetchImpl
  )
  if (!response.body) return
  const tools = new Map<number, { id: string; name: string; args: string }>()
  let sawUsage = false
  let text = ''
  for await (const data of readSseData(response.body)) {
    if (data === '[DONE]') break
    const json = JSON.parse(data) as {
      choices?: Array<{ delta?: { content?: string; tool_calls?: Array<{ index: number; id?: string; function?: { name?: string; arguments?: string } }> } }>
      usage?: { prompt_tokens?: number; completion_tokens?: number }
    }
    if (json.usage) {
      sawUsage = true
      yield { type: 'usage', usage: { inputTokens: json.usage.prompt_tokens ?? 0, outputTokens: json.usage.completion_tokens ?? 0, estimated: false } }
    }
    const delta = json.choices?.[0]?.delta
    if (delta?.content) {
      text += delta.content
      yield { type: 'text', text: delta.content }
    }
    for (const call of delta?.tool_calls ?? []) {
      const acc = tools.get(call.index) ?? { id: '', name: '', args: '' }
      if (call.id) acc.id = call.id
      if (call.function?.name) acc.name += call.function.name
      if (call.function?.arguments) acc.args += call.function.arguments
      tools.set(call.index, acc)
    }
  }
  for (const acc of tools.values()) {
    const call: ToolCall = { id: acc.id || `call_${acc.name}`, name: acc.name, arguments: acc.args || '{}' }
    yield { type: 'tool_call', call }
  }
  if (!sawUsage) {
    yield {
      type: 'usage',
      usage: {
        inputTokens: estimateTokensFromText(JSON.stringify(request.messages)),
        outputTokens: estimateTokensFromText(text),
        estimated: true
      }
    }
  }
  yield { type: 'done', finishReason: 'stop' }
}

function toMessage(message: CompletionRequest['messages'][number]): Record<string, unknown> {
  if (message.role === 'tool') return { role: 'tool', tool_call_id: message.toolCallId, content: message.content }
  if (message.toolCalls?.length) {
    return {
      role: 'assistant',
      content: message.content || null,
      tool_calls: message.toolCalls.map((call) => ({
        id: call.id,
        type: 'function',
        function: { name: call.name, arguments: call.arguments }
      }))
    }
  }
  return { role: message.role, content: message.content }
}
