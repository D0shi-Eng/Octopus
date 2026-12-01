/** مزوّد اختبار يعيد أحداثاً جاهزة ويسجّل الطلبات. */

import type { CompletionRequest, LlmProvider, StreamPart } from './types'

export class ScriptedProvider implements LlmProvider {
  readonly id = 'mock'
  readonly labelAr = 'مزوّد تجريبي'
  readonly labelEn = 'Mock'
  readonly kind = 'mock' as const
  readonly defaultModel = 'mock'
  readonly models = ['mock']
  readonly calls: CompletionRequest[] = []
  private index = 0

  constructor(private readonly steps: Array<(request: CompletionRequest) => StreamPart[]>) {}

  async *complete(request: CompletionRequest): AsyncIterable<StreamPart> {
    this.calls.push(request)
    const step = this.steps[Math.min(this.index, Math.max(0, this.steps.length - 1))]
    this.index += 1
    if (!step) return
    for (const part of step(request)) yield part
  }
}
