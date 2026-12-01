/** تطبيق أنماط الوكيل. الرقعة الآمنة لا تُرفق إن لم تناسب لغة الملف. */

import type { AgentDefinition, DetectionPattern } from '../domain/agent'
import type { FileEntry } from '../domain/events'
import type { Finding, SafePatch } from '../domain/finding'
import { withLocale } from '../domain/present'
import { matchAnyGlob } from '../tools/glob'
import { readProjectText } from '../tools/inventory'
import { resolveInside } from '../util/path'
import { disableEvalLine, sqlPlaceholderLine } from '../fix/apply-patch'
import { envNameFromIdentifier, redactQuoted } from '../util/text'
import { shortHash } from '../util/hash'

export async function findingsFromPatterns(
  agent: AgentDefinition,
  root: string,
  files: FileEntry[],
  locale: 'ar' | 'en',
  texts?: Map<string, string>
): Promise<Finding[]> {
  if (!agent.patterns?.length) return []
  const findings: Finding[] = []
  const seen = new Set<string>()
  for (const file of files) {
    if (file.zone === 'dependency' || file.kind === 'binary') continue
    if (agent.globs.length > 0 && !matchAnyGlob(agent.globs, file.path)) continue
    const abs = resolveInside(root, file.path)
    if (!abs) continue
    const text = texts?.get(file.path) ?? (await readProjectText(abs)).text
    if (text == null) continue
    const lines = text.split('\n')
    for (const pattern of agent.patterns) {
      let regex: RegExp
      try {
        regex = new RegExp(pattern.regex, pattern.flags ?? '')
      } catch {
        continue
      }
      lines.forEach((line, index) => {
        regex.lastIndex = 0
        const match = regex.exec(line)
        if (!match) return
        const lineNo = index + 1
        const fingerprint = shortHash(`${file.path}:${lineNo}:${pattern.id}`)
        if (seen.has(fingerprint)) return
        seen.add(fingerprint)
        findings.push({
          id: `f_${fingerprint.slice(0, 10)}`,
          agentId: agent.id,
          ruleId: pattern.id,
          severity: pattern.severity,
          ...withLocale(locale, {
            titleAr: pattern.titleAr,
            titleEn: pattern.titleEn,
            explanationAr: pattern.explanationAr,
            explanationEn: pattern.explanationEn,
            suggestionAr: pattern.suggestionAr,
            suggestionEn: pattern.suggestionEn
          }),
          file: file.path,
          line: lineNo,
          snippet: redactQuoted(line.trim()),
          confidence: pattern.confidence ?? 'medium',
          fingerprint,
          safePatch: buildPatch(file.path, line, lineNo, pattern, match)
        })
      })
    }
  }
  return findings
}

function buildPatch(file: string, line: string, lineNo: number, pattern: DetectionPattern, match: RegExpExecArray): SafePatch | undefined {
  if (!pattern.fix) return undefined
  if (pattern.fix.kind === 'literal-to-env') {
    if (!extensionAllows(file, pattern.fix.style)) return undefined
    const ident = typeof match[1] === 'string' && /^[A-Za-z_][A-Za-z0-9_]*$/.test(match[1]) ? match[1] : undefined
    return { kind: 'literal-to-env', file, line: lineNo, envName: envNameFromIdentifier(match[1] || 'SECRET'), style: pattern.fix.style, ident }
  }
  if (pattern.fix.kind === 'innerhtml-to-text') {
    if (!line.includes('.innerHTML') || !/\.(jsx?|tsx?|mjs|cjs)$/.test(file)) return undefined
    return { kind: 'replace-span', file, line: lineNo, search: '.innerHTML', replace: '.textContent' }
  }
  if (pattern.fix.kind === 'replace' && line.includes(match[0]) && match[0].length < 80) {
    return { kind: 'replace-span', file, line: lineNo, search: match[0], replace: pattern.fix.to }
  }
  if (pattern.fix.kind === 'disable-eval' && disableEvalLine(line)) return { kind: 'disable-eval', file, line: lineNo }
  if (pattern.fix.kind === 'sql-placeholder' && sqlPlaceholderLine(line)) return { kind: 'sql-placeholder', file, line: lineNo }
  return undefined
}

function extensionAllows(file: string, style: string): boolean {
  if (style === 'node') return /\.(jsx?|tsx?|mjs|cjs)$/.test(file)
  if (style === 'python') return file.endsWith('.py')
  if (style === 'shell') return /\.(sh|bash)$/.test(file)
  return false
}
