/** قنوات ذاكرة المشروع والمحادثة. الذاكرة وسجلات التدقيق في مجلد الحالة، لا داخل المستودع. */

import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { buildChatContext, chatSystemPrompt, localChatReply, normalizeEffort, type ChatFindingRef } from '@core/chat/context'
import { loadMemory, rememberChat, rememberDecision, saveMemory, summarizeMemory } from '@core/memory/project-memory'
import { collectCompletion } from '@core/providers/collect'
import { projectStateDir } from '@core/state/paths'
import { realRoot } from '@core/util/path'
import { catalogDir } from '../../paths'
import { resolveProvider } from '../../provider'
import { readSettings } from '../../settings-file'
import { handle } from '../guard'

export function registerMemoryHandlers(): void {
  handle('memory:layers', async (_event, root: string) => {
    const project = realRoot(String(root ?? ''))
    if (!project) return null
    const memory = await loadMemory(project)
    return { summary: summarizeMemory(memory), auditRecords: await auditRecordCount(project), chats: memory.chats }
  })
  handle('memory:decide', async (_event, root: string, fingerprint: string, action: string) => {
    const project = realRoot(String(root ?? ''))
    if (!project) throw new Error('المسار ليس مجلداً')
    if (action !== 'accepted' && action !== 'rejected') throw new Error('قرار غير معروف')
    if (typeof fingerprint !== 'string' || !fingerprint) throw new Error('بصمة ناقصة')
    const memory = await loadMemory(project)
    rememberDecision(memory, { fingerprint, action, at: new Date().toISOString() })
    await saveMemory(project, memory)
    return summarizeMemory(memory)
  })
  handle('chat:ask', (_event, body: unknown) => askChat(body))
}

/** عدد سجلات التدقيق من مجلد الحالة (كان يُقرأ خطأً من داخل المستودع بعد نقل الحالة). */
export async function auditRecordCount(project: string): Promise<number | null> {
  try {
    const raw = JSON.parse(await readFile(path.join(projectStateDir(project), 'security-audit', 'findings.json'), 'utf8')) as unknown
    return Array.isArray(raw) ? raw.length : null
  } catch {
    return null
  }
}

async function askChat(body: unknown) {
  const settings = readSettings()
  const messages = sanitizeChat(body)
  const packed = chatPayload(body)
  const clean = await readFile(path.join(path.dirname(catalogDir()), 'skills', 'clean-code', 'SKILL.md'), 'utf8').catch(() => '')
  const field = (name: string) => (body && typeof body === 'object' && name in body ? (body as Record<string, unknown>)[name] : undefined)
  const effort = normalizeEffort(field('effort') ?? 'medium')
  const requestedModel = typeof field('model') === 'string' ? (field('model') as string) : ''
  const project = typeof field('root') === 'string' ? realRoot(field('root') as string) : null
  const lastUser = [...messages].reverse().find((item) => item.role === 'user')?.content
  const resolved = await resolveProvider({ ...settings.roles.analyze, model: requestedModel || settings.roles.analyze.model })
  if (!resolved.provider) {
    const text = localChatReply(settings.locale)
    await persistChat(project, lastUser, text, 'local')
    return { ok: false, source: 'local' as const, text, included: packed.included, omitted: packed.omitted }
  }
  const result = await collectCompletion(resolved.provider, {
    model: resolved.model,
    maxTokens: effort === 'low' ? 280 : effort === 'medium' ? 700 : effort === 'high' ? 1200 : 1600,
    messages: [{ role: 'system', content: chatSystemPrompt(settings.locale, packed.text, clean.slice(0, 2_000), effort) }, ...messages]
  })
  const failed = result.finishReason === 'error' || result.finishReason === 'timeout'
  const text = result.text.slice(0, 4_000) || localChatReply(settings.locale)
  await persistChat(project, lastUser, text, failed ? 'local' : 'model')
  return { ok: !failed, source: failed ? 'local' as const : 'model' as const, text, included: packed.included, omitted: packed.omitted }
}

async function persistChat(root: string | null, user: string | undefined, assistant: string, source: 'local' | 'model'): Promise<void> {
  if (!root) return
  const memory = await loadMemory(root)
  if (user) rememberChat(memory, { role: 'user', content: user, at: new Date().toISOString() })
  rememberChat(memory, { role: 'assistant', content: assistant, source, at: new Date().toISOString() })
  await saveMemory(root, memory)
}

function chatPayload(body: unknown): { text: string; included: number; omitted: number } {
  if (!body || typeof body !== 'object' || !('findings' in body) || !Array.isArray(body.findings)) return { text: '', included: 0, omitted: 0 }
  const findings: ChatFindingRef[] = body.findings.slice(0, 500).flatMap((item) => {
    if (!item || typeof item !== 'object') return []
    const row = item as Partial<ChatFindingRef>
    if (typeof row.fingerprint !== 'string' || typeof row.ruleId !== 'string') return []
    return [{
      fingerprint: row.fingerprint.slice(0, 80),
      severity: typeof row.severity === 'string' ? row.severity.slice(0, 20) : 'info',
      file: typeof row.file === 'string' ? row.file.slice(0, 240) : '',
      line: typeof row.line === 'number' ? row.line : null,
      ruleId: row.ruleId.slice(0, 80),
      title: typeof row.title === 'string' ? row.title.slice(0, 180) : '',
      safePatch: row.safePatch === true
    }]
  })
  const focus = 'focusFingerprint' in body && typeof body.focusFingerprint === 'string' ? body.focusFingerprint : null
  return buildChatContext(findings, focus)
}

function sanitizeChat(body: unknown): Array<{ role: 'user' | 'assistant'; content: string }> {
  if (!body || typeof body !== 'object' || !('messages' in body) || !Array.isArray(body.messages)) return []
  return body.messages.slice(-8).flatMap((item) => {
    if (!item || typeof item !== 'object') return []
    const role = 'role' in item && item.role === 'assistant' ? 'assistant' : 'user'
    const content = 'content' in item && typeof item.content === 'string' ? item.content.slice(0, 2_000) : ''
    return content.trim() ? [{ role, content }] : []
  })
}
