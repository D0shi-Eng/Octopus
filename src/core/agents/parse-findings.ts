/** تحويل JSON النموذج إلى نتائج بعد التحقق من الملف والخطورة. */

import type { Finding } from '../domain/finding'
import { isSeverity } from '../domain/severity'
import { extractJsonObject } from '../util/json'
import { shortHash } from '../util/hash'
import { redactQuoted, redactSecrets } from '../util/text'

export function findingsFromText(agentId: string, text: string, knownFiles: Set<string>): Finding[] {
  const parsed = extractJsonObject(text)
  if (!parsed || typeof parsed !== 'object' || !('findings' in parsed)) return []
  const list = (parsed as { findings?: unknown }).findings
  return Array.isArray(list) ? list.slice(0, 12).flatMap((item) => normalize(agentId, item, knownFiles)) : []
}

export function findingFromTool(agentId: string, args: unknown, knownFiles: Set<string>): Finding | null {
  return normalize(agentId, args, knownFiles)[0] ?? null
}

function normalize(agentId: string, item: unknown, knownFiles: Set<string>): Finding[] {
  if (!item || typeof item !== 'object') return []
  const row = item as Record<string, unknown>
  const severity = typeof row.severity === 'string' && isSeverity(row.severity) ? row.severity : null
  const title = text(row.title)
  const explanation = text(row.explanation)
  const suggestion = text(row.suggestion)
  if (!severity || !title || !explanation || !suggestion) return []
  // مرجع ملف لا وجود له يُرفض ولا يتحول إلى نتيجة بلا ملف.
  if (row.file != null && !(typeof row.file === 'string' && knownFiles.has(row.file))) return []
  const file = typeof row.file === 'string' ? row.file : undefined
  const line = typeof row.line === 'number' && row.line > 0 ? Math.floor(row.line) : undefined
  const ruleId = modelRuleId(row.ruleId)
  const fingerprint = shortHash(`${agentId}:${ruleId}:${file ?? ''}:${line ?? 0}:${title}`)
  return [{
    id: `m_${fingerprint.slice(0, 10)}`,
    agentId,
    ruleId,
    severity,
    title: redactSecrets(title).slice(0, 180),
    explanation: redactSecrets(explanation).slice(0, 700),
    suggestion: redactSecrets(suggestion).slice(0, 400),
    file,
    line,
    snippet: typeof row.snippet === 'string' ? redactQuoted(row.snippet).slice(0, 200) : undefined,
    confidence: 'low',
    fingerprint
  }]
}

/**
 * معرّف قاعدة النموذج في نطاق model.* دائماً: النموذج لا يستطيع انتحال محرك موثوق
 * (npm-audit، sem.*، semgrep-…) فيتجاوز بوابات التحقق. المحارف خارج [\w.-] تُحذف.
 */
export function modelRuleId(raw: unknown): string {
  const clean = typeof raw === 'string' ? raw.replace(/[^\w.-]/g, '').slice(0, 72) : ''
  return `model.${clean.replace(/^model\./, '') || 'llm'}`
}

function text(value: unknown): string {
  return typeof value === 'string' ? value.trim() : ''
}
