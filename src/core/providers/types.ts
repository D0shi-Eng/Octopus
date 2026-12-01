/** واجهة المزوّد الواحدة. كل محوّل يكيّفها دون أن يعرف الوكيل البروتوكول. */

export interface ToolSchema {
  name: string
  description: string
  parameters: Record<string, unknown>
}

export interface ToolCall {
  id: string
  name: string
  arguments: string
}

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant' | 'tool'
  content: string
  toolCallId?: string
  toolCalls?: ToolCall[]
}

export interface CompletionRequest {
  model: string
  messages: ChatMessage[]
  tools?: ToolSchema[]
  temperature?: number
  maxTokens?: number
  signal?: AbortSignal
}

export interface TokenUsage {
  inputTokens: number
  outputTokens: number
  estimated: boolean
}

export type StreamPart =
  | { type: 'text'; text: string }
  | { type: 'tool_call'; call: ToolCall }
  | { type: 'usage'; usage: TokenUsage }
  | { type: 'done'; finishReason: string; promptSourceChars?: number; promptSentChars?: number }

export type ProviderKind = 'openai-compatible' | 'anthropic' | 'gemini' | 'local-rules' | 'mock' | 'cli'

export interface LlmProvider {
  readonly id: string
  readonly labelAr: string
  readonly labelEn: string
  readonly kind: ProviderKind
  readonly defaultModel: string
  readonly models: string[]
  complete(request: CompletionRequest): AsyncIterable<StreamPart>
}

export interface ProviderPreset {
  id: string
  labelAr: string
  labelEn: string
  kind: ProviderKind
  baseUrl: string
  defaultModel: string
  models: string[]
  keyOptional?: boolean
  docsAr: string
  docsEn: string
}
