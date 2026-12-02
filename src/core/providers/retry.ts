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

function abortableSleep(sleep: (ms: number) => Promise<void>, ms: number, signal?: AbortSignal): Promise<void> {
  if (!signal) return sleep(ms)
  return new Promise((resolve) => {
    const done = () => { signal.removeEventListener('abort', done); resolve() }
    signal.addEventListener('abort', done, { once: true })
    void sleep(ms).then(done)
  })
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
      // Retry-After من الخادم يُحدّ بدقيقة، والانتظار يُقطع عند الإلغاء أو مهلة الجولة (S06).
      if (request.signal?.aborted) throw error
      await abortableSleep(policy.sleep, Math.min(60_000, hinted ?? Math.min(8_000, 400 * 2 ** (attempt - 1))), request.signal)
      if (request.signal?.aborted) throw error
    }
  }
}
