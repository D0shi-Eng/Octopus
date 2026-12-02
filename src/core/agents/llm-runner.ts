/** حلقة وكيل: نموذج ثم أداة ثم نتيجة، ضمن سقف الخطوات. */

import type { AgentDefinition } from '../domain/agent'
import type { FileEntry } from '../domain/events'
import type { Finding } from '../domain/finding'
import type { RunGuard } from '../guards/run-guard'
import { collectCompletion } from '../providers/collect'
import type { ChatMessage, LlmProvider, ToolSchema } from '../providers/types'
import { findingFromTool, findingsFromText } from './parse-findings'
import { systemPrompt } from './prompt'
import { readProjectText } from '../tools/inventory'
import { matchAnyGlob } from '../tools/glob'
import { dispatchReadTool } from './tool-dispatch'
import { fenceUntrusted } from './untrusted'

const TOOLS: ToolSchema[] = [
  { name: 'list_files', description: 'أسماء الملفات المرشحة', parameters: { type: 'object', properties: { glob: { type: 'string' } } } },
  { name: 'read_file', description: 'قراءة ملف نصي', parameters: { type: 'object', properties: { path: { type: 'string' }, offset: { type: 'number' } }, required: ['path'] } },
  { name: 'search', description: 'بحث محدود', parameters: { type: 'object', properties: { query: { type: 'string' } }, required: ['query'] } },
  {
    name: 'report_finding',
    description: 'تسجيل نتيجة',
    parameters: {
      type: 'object',
      properties: {
        severity: { type: 'string' }, title: { type: 'string' }, explanation: { type: 'string' },
        suggestion: { type: 'string' }, file: { type: 'string' }, line: { type: 'number' }, ruleId: { type: 'string' }
      },
      required: ['severity', 'title', 'explanation', 'suggestion', 'ruleId']
    }
  }
]

export async function runLlmAgent(options: {
  agent: AgentDefinition
  provider: LlmProvider
  model: string
  root: string
  files: FileEntry[]
  locale: 'ar' | 'en'
  guard: RunGuard
  maxSteps: number
  maxFileBytes: number
  texts?: Map<string, string>
  skillExcerpt?: string
  maxFindings?: number
  /** إلغاء المستخدم أو مهلة الجولة: يقطع الطلب الجاري. */
  signal?: AbortSignal
}): Promise<{ findings: Finding[]; inputTokens: number; outputTokens: number; costUsd: number; estimated: boolean; note?: string }> {
  const known = new Set(options.files.map((file) => file.path))
  const cli = options.provider.kind === 'cli'
  const findings: Finding[] = []
  let inputTokens = 0
  let outputTokens = 0
  let costUsd = 0
  let estimated = false
  const reviewed: string[] = []
  const partial: string[] = []
  // الوكيل يرى ملفات لغته فقط؛ إرسال المستودع كله لكل وكيل كان يضاعف التوكنات بعدد الوكلاء.
  const targets = options.files.filter((file) =>
    file.zone !== 'dependency' && file.kind === 'text' && !file.sensitive &&
    (options.agent.globs.length === 0 || matchAnyGlob(options.agent.globs, file.path)))
  let capped = false
  for (let fileIndex = 0; fileIndex < targets.length; fileIndex++) {
    const file = targets[fileIndex]
    const text = options.texts?.get(file.path) ?? (await readProjectText(file.absPath)).text ?? ''
    const total = text.length
    const chunks = Math.max(1, Math.ceil(total / CHUNK))
    let covered = 0
    let stopped = false
    for (let index = 0; index < chunks; index++) {
      if (options.guard.poll().action === 'stop') {
        stopped = true
        break
      }
      const start = index * CHUNK
      const slice = text.slice(start, start + CHUNK)
      covered = Math.min(total, start + slice.length)
      const messages: ChatMessage[] = [
        { role: 'system', content: `${systemPrompt(options.agent, options.locale)}${options.skillExcerpt ? `\n\nSkill excerpt, not the whole method:\n${options.skillExcerpt}` : ''}` },
        {
          role: 'user',
          content: [
            `FILE ${file.path}`,
            `characters ${start}-${covered} of ${total}. Bytes of this file on disk: ${file.size}.`,
            'You have not seen any other characters of this file in this message. Report only evidence present in this slice. Do not invent issues.',
            fenceUntrusted(slice || '(empty file)').text
          ].join('\n')
        }
      ]
      const collected = await completeStep(options, options.agent.id, messages, cli, findings, known, toolsFor(options.agent))
      inputTokens += collected.inputTokens
      outputTokens += collected.outputTokens
      costUsd += collected.costUsd
      estimated = estimated || collected.estimated
      if (collected.note) return { findings, inputTokens, outputTokens, costUsd, estimated, note: collected.note }
      if (collected.shortDelivery) {
        partial.push(`${file.path} @ sent ${collected.sentChars ?? 0} of ${collected.sourceChars ?? total} prompt characters`)
        for (const rest of targets.slice(fileIndex + 1)) partial.push(rest.path)
        break
      }
      if (collected.stopped) {
        stopped = true
        break
      }
      if (options.maxFindings != null && findings.length >= options.maxFindings) {
        capped = true
        break
      }
    }
    if (capped) {
      if (covered >= total) reviewed.push(file.path)
      else partial.push(`${file.path} @ ${covered}/${total}`)
      for (const rest of targets.slice(fileIndex + 1)) partial.push(rest.path)
      break
    }
    if (partial.includes(file.path) || partial.some((item) => item.startsWith(`${file.path} @`))) break
    if (stopped || covered < total) {
      partial.push(`${file.path} @ ${covered}/${total}`)
      for (const rest of targets.slice(fileIndex + 1)) partial.push(rest.path)
      break
    }
    reviewed.push(file.path)
  }
  const note = modelNote(reviewed, partial, options.locale)
  return { findings, inputTokens, outputTokens, costUsd, estimated, note }
}

const CHUNK = 12_000

async function completeStep(
  options: {
    provider: LlmProvider
    model: string
    guard: RunGuard
    maxSteps: number
    root: string
    files: FileEntry[]
    signal?: AbortSignal
    texts?: Map<string, string>
  },
  agentId: string,
  messages: ChatMessage[],
  cli: boolean,
  findings: Finding[],
  known: Set<string>,
  tools: ToolSchema[]
): Promise<{ inputTokens: number; outputTokens: number; costUsd: number; estimated: boolean; note?: string; stopped?: boolean; shortDelivery?: boolean; sentChars?: number; sourceChars?: number }> {
  let inputTokens = 0
  let outputTokens = 0
  let costUsd = 0
  let estimated = false
  const steps = cli ? 1 : options.maxSteps
  for (let step = 0; step < steps; step++) {
    if (options.guard.poll().action === 'stop') return { inputTokens, outputTokens, costUsd, estimated, stopped: true }
    const collected = await collectCompletion(options.provider, { model: options.model, messages, tools: cli ? undefined : tools, temperature: 0.1, maxTokens: 1200, signal: options.signal })
    inputTokens += collected.usage.inputTokens
    outputTokens += collected.usage.outputTokens
    costUsd += collected.costUsd
    estimated = estimated || collected.usage.estimated
    if (collected.finishReason === 'error' || collected.finishReason === 'timeout') {
      return { inputTokens, outputTokens, costUsd, estimated, note: collected.text }
    }
    if (
      collected.promptSourceChars != null &&
      collected.promptSentChars != null &&
      collected.promptSentChars < collected.promptSourceChars
    ) {
      findings.push(...findingsFromText(agentId, collected.text, known))
      return {
        inputTokens, outputTokens, costUsd, estimated,
        shortDelivery: true,
        sentChars: collected.promptSentChars,
        sourceChars: collected.promptSourceChars
      }
    }
    if (options.guard.addUsage(collected.usage.inputTokens, collected.usage.outputTokens, collected.costUsd).action === 'stop') {
      return { inputTokens, outputTokens, costUsd, estimated, stopped: true }
    }
    if (collected.toolCalls.length === 0) {
      findings.push(...findingsFromText(agentId, collected.text, known))
      break
    }
    messages.push({ role: 'assistant', content: collected.text, toolCalls: collected.toolCalls })
    for (const call of collected.toolCalls) {
      const args = parseArgs(call.arguments)
      if (call.name === 'report_finding') {
        const finding = findingFromTool(agentId, args, known)
        if (finding) findings.push(finding)
        messages.push({ role: 'tool', toolCallId: call.id, content: finding ? 'recorded' : 'rejected' })
      } else {
        const result = await dispatchReadTool(call.name, args, options.root, options.files, options.texts)
        messages.push({ role: 'tool', toolCallId: call.id, content: JSON.stringify(result).slice(0, 8_000) })
      }
    }
  }
  return { inputTokens, outputTokens, costUsd, estimated }
}

function modelNote(reviewed: string[], partial: string[], locale: 'ar' | 'en'): string | undefined {
  if (reviewed.length === 0 && partial.length === 0) return undefined
  if (locale === 'ar') {
    const full = reviewed.length ? `النموذج استلم النص كاملاً على دفعات: ${reviewed.join('، ')}.` : ''
    const rest = partial.length ? `النموذج لم يرَ بقية: ${partial.slice(0, 8).join('، ')}.` : ''
    return `${full} ${rest}`.trim()
  }
  const full = reviewed.length ? `The model received the full text in chunks: ${reviewed.join(', ')}.` : ''
  const rest = partial.length ? `The model did not see the rest: ${partial.slice(0, 8).join(', ')}.` : ''
  return `${full} ${rest}`.trim()
}

function toolsFor(agent: AgentDefinition): ToolSchema[] {
  const names = new Set(agent.tools?.length ? agent.tools : TOOLS.map((tool) => tool.name))
  return TOOLS.filter((tool) => names.has(tool.name))
}

function parseArgs(raw: string): Record<string, unknown> {
  try {
    const value = JSON.parse(raw) as unknown
    return value && typeof value === 'object' ? (value as Record<string, unknown>) : {}
  } catch {
    return {}
  }
}
