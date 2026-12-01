/** تجميع التدفق إلى نص واستدعاءات وتكلفة. */

import { estimateCostUsd } from './cost'
import type { CompletionRequest, LlmProvider, TokenUsage, ToolCall } from './types'

export interface CollectedCompletion {
  text: string
  toolCalls: ToolCall[]
  usage: TokenUsage
  costUsd: number
  finishReason: string
  promptSourceChars?: number
  promptSentChars?: number
}

export async function collectCompletion(provider: LlmProvider, request: CompletionRequest): Promise<CollectedCompletion> {
  let text = ''
  const toolCalls: ToolCall[] = []
  let usage: TokenUsage = { inputTokens: 0, outputTokens: 0, estimated: true }
  let finishReason = 'stop'
  let promptSourceChars: number | undefined
  let promptSentChars: number | undefined
  for await (const part of provider.complete(request)) {
    if (part.type === 'text') text += part.text
    else if (part.type === 'tool_call') toolCalls.push(part.call)
    else if (part.type === 'usage') usage = part.usage
    else if (part.type === 'done') {
      finishReason = part.finishReason
      promptSourceChars = part.promptSourceChars
      promptSentChars = part.promptSentChars
    }
  }
  return { text, toolCalls, usage, costUsd: estimateCostUsd(request.model, usage), finishReason, promptSourceChars, promptSentChars }
}
