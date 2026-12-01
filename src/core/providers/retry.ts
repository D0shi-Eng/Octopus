/** إعادة المحاولة عند الضغط أو خطأ الخادم، ما لم يُبث نص بالفعل. */

import { isRetryableError, ProviderRequestError } from './errors'
import type { CompletionRequest, LlmProvider, StreamPart } from './types'

export interface RetryPolicy {
  maxAttempts: number
  sleep: (ms: number) => Promise<void>
}

export const defaultSleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))

export function withRetry(inner: LlmProvider, policy: RetryPolicy = { maxAttempts: 3, sleep: defaultSleep }): LlmProvider {
  return {
    id: inner.id,
    labelAr: inner.labelAr,
    labelEn: inner.labelEn,
    kind: inner.kind,
    defaultModel: inner.defaultModel,
    models: inner.models,
    complete(request) {
      return retrying(inner, request, policy)
    }
  }
}

async function* retrying(inner: LlmProvider, request: CompletionRequest, policy: RetryPolicy): AsyncIterable<StreamPart> {
  let attempt = 0
  while (true) {
    let emitted = false
    try {
      for await (const part of inner.complete(request)) {
        if (part.type === 'text' || part.type === 'tool_call') emitted = true
        yield part
      }
      return
    } catch (error) {
      attempt += 1
      if (emitted || !isRetryableError(error) || attempt >= policy.maxAttempts) throw error
      const hinted = error instanceof ProviderRequestError ? error.retryAfterMs : null
      await policy.sleep(hinted ?? Math.min(8_000, 400 * 2 ** (attempt - 1)))
    }
  }
}
