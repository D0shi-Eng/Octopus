/** تقدير التكلفة لكل مليون رمز. الأرقام تقريبية وتُعلَّم كذلك في التقرير. */

import type { TokenUsage } from './types'

const PER_MILLION: Record<string, [number, number]> = {
  'gpt-4o-mini': [0.15, 0.6], 'gpt-4o': [2.5, 10], 'gpt-4.1-mini': [0.4, 1.6],
  'claude-3-5-haiku-latest': [0.8, 4], 'claude-3-5-sonnet-latest': [3, 15], 'claude-3-7-sonnet-latest': [3, 15],
  'deepseek-chat': [0.27, 1.1], 'deepseek-reasoner': [0.55, 2.19],
  'grok-3-mini': [0.3, 0.5], 'grok-3': [3, 15], 'grok-2': [2, 10],
  'gemini-2.0-flash': [0.1, 0.4], 'gemini-2.5-flash': [0.15, 0.6], 'gemini-2.5-pro': [1.25, 10],
  'qwen-turbo': [0.05, 0.2], 'qwen-plus': [0.4, 1.2], 'qwen-max': [1.6, 6.4],
  'glm-4-flash': [0.1, 0.1], 'glm-4.5': [0.6, 2.2], 'glm-4.5-air': [0.2, 1.1]
}

const LOCAL_FREE = new Set(['rules', 'llama3.1', 'qwen2.5-coder', 'deepseek-coder', 'local-model', 'cli-session'])

export function estimateCostUsd(model: string, usage: TokenUsage): number {
  if (LOCAL_FREE.has(model)) return 0
  const price = PER_MILLION[model] ?? [1, 3]
  return (usage.inputTokens * price[0] + usage.outputTokens * price[1]) / 1_000_000
}

export function estimateTokensFromText(text: string): number {
  return Math.max(1, Math.ceil(text.length / 4))
}
