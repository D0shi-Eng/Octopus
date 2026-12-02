import { describe, expect, it } from 'vitest'
import { createAnthropic } from '@core/providers/anthropic'
import { collectCompletion } from '@core/providers/collect'
import { estimateCostUsd } from '@core/providers/cost'
import { createGemini } from '@core/providers/gemini'
import { createOpenAiCompatible } from '@core/providers/openai-compatible'
import { withRetry } from '@core/providers/retry'
import type { CompletionRequest } from '@core/providers/types'

const request: CompletionRequest = { model: 'gpt-4o-mini', messages: [{ role: 'user', content: 'ping' }] }

function sse(body: string, status = 200): Response {
  const stream = new ReadableStream({
    start(controller) {
      controller.enqueue(new TextEncoder().encode(body))
      controller.close()
    }
  })
  return new Response(stream, { status, headers: status === 200 ? { 'content-type': 'text/event-stream' } : undefined })
}

describe('محوّلات المزوّدين', () => {
  it('يقرأ تدفق أوبن إيه آي المتوافق', async () => {
    const provider = createOpenAiCompatible({
      id: 'deepseek',
      labelAr: 'ديب سيك',
      labelEn: 'DeepSeek',
      baseUrl: 'https://example.test/v1',
      defaultModel: 'deepseek-chat',
      models: ['deepseek-chat'],
      apiKey: 'test',
      fetchImpl: async () =>
        sse('data: {"choices":[{"delta":{"content":"أهلا"}}]}\n\ndata: {"usage":{"prompt_tokens":3,"completion_tokens":2}}\n\ndata: [DONE]\n\n')
    })
    const result = await collectCompletion(provider, { ...request, model: 'deepseek-chat' })
    expect(result.text).toBe('أهلا')
    expect(result.usage.inputTokens).toBe(3)
    expect(result.costUsd).toBeGreaterThan(0)
  })

  it('يعيد المحاولة عند 429 ولا يعيدها عند 400', async () => {
    let calls = 0
    const flaky = createOpenAiCompatible({
      id: 'openai',
      labelAr: 'أوبن إيه آي',
      labelEn: 'OpenAI',
      baseUrl: 'https://example.test/v1',
      defaultModel: 'gpt-4o-mini',
      models: ['gpt-4o-mini'],
      apiKey: 'k',
      fetchImpl: async () => {
        calls += 1
        if (calls === 1) return new Response('later', { status: 429 })
        return sse('data: {"choices":[{"delta":{"content":"ok"}}]}\n\ndata: [DONE]\n\n')
      }
    })
    const retried = withRetry(flaky, { maxAttempts: 3, sleep: async () => undefined })
    const result = await collectCompletion(retried, request)
    expect(result.text).toBe('ok')
    expect(calls).toBe(2)

    let badCalls = 0
    const bad = withRetry(
      createOpenAiCompatible({
        id: 'openai',
        labelAr: 'أوبن إيه آي',
        labelEn: 'OpenAI',
        baseUrl: 'https://example.test/v1',
        defaultModel: 'gpt-4o-mini',
        models: ['gpt-4o-mini'],
        apiKey: 'k',
        fetchImpl: async () => {
          badCalls += 1
          return new Response('no', { status: 400 })
        }
      }),
      { maxAttempts: 3, sleep: async () => undefined }
    )
    // الخطأ حالة صريحة لا استثناء يُسقط الجولة.
    const failed = await collectCompletion(bad, request)
    expect(failed.finishReason).toBe('error')
    expect(failed.text).toMatch(/400/)
    expect(badCalls).toBe(1)
  })

  it('يقرأ تدفق أنثروبيك وجيميناي', async () => {
    const anthropic = createAnthropic({
      apiKey: 'k',
      baseUrl: 'https://example.test',
      defaultModel: 'claude-3-5-haiku-latest',
      models: ['claude-3-5-haiku-latest'],
      fetchImpl: async () =>
        sse(
          [
            'data: {"type":"message_start","message":{"usage":{"input_tokens":5}}}\n\n',
            'data: {"type":"content_block_delta","delta":{"text":"تم"}}\n\n',
            'data: {"type":"message_delta","usage":{"output_tokens":1}}\n\n'
          ].join('')
        )
    })
    const a = await collectCompletion(anthropic, { model: 'claude-3-5-haiku-latest', messages: [{ role: 'user', content: 'x' }] })
    expect(a.text).toBe('تم')
    expect(a.usage.outputTokens).toBe(1)

    const gemini = createGemini({
      apiKey: 'k',
      baseUrl: 'https://example.test',
      defaultModel: 'gemini-2.0-flash',
      models: ['gemini-2.0-flash'],
      fetchImpl: async () =>
        sse('data: {"candidates":[{"content":{"parts":[{"text":"حسن"}]}}],"usageMetadata":{"promptTokenCount":2,"candidatesTokenCount":1}}\n\n')
    })
    const g = await collectCompletion(gemini, { model: 'gemini-2.0-flash', messages: [{ role: 'user', content: 'x' }] })
    expect(g.text).toBe('حسن')
    expect(estimateCostUsd('llama3.1', g.usage)).toBe(0)
  })
})
