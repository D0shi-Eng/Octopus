/** تطبيق رقعة آمنة على نص الملف. الفشل يترك النص كما هو. */

import type { PatchStyle, SafePatch } from '../domain/finding'
import { replaceLine } from '../patch/diff'

export function applySafePatch(content: string, patch: SafePatch): { ok: true; text: string } | { ok: false; error: string } {
  const lines = split(content)
  const index = patch.line - 1
  if (index < 0 || index >= lines.length) return { ok: false, error: 'رقم السطر خارج الملف' }
  const current = lines[index]
  const next = rewriteLine(current, patch)
  if (next == null) return { ok: false, error: 'السطر لا يطابق رقعة آمنة' }
  const updated = replaceLine(content, patch.line, next)
  if (updated == null) return { ok: false, error: 'السطر لم يتغير' }
  return { ok: true, text: updated }
}

function rewriteLine(line: string, patch: SafePatch): string | null {
  if (patch.kind === 'replace-span') return replaceSpan(line, patch.search, patch.replace)
  if (patch.kind === 'disable-eval') return disableEvalLine(line)
  if (patch.kind === 'sql-placeholder') return sqlPlaceholderLine(line)
  return replaceLiteral(line, patch.envName, patch.style, patch.ident)
}

/** يعطّل استدعاء eval واحداً بمعرّف فقط. لا يفسّر النص ولا يشغّله. */
export function disableEvalLine(line: string): string | null {
  const match = line.match(/^(\s*)(return\s+)?eval\s*\(\s*[A-Za-z_$][\w$]*\s*\)\s*;?\s*$/)
  if (!match) return null
  return `${match[1]}${match[2] ? 'return undefined;' : 'undefined;'}`
}

/** يبدّل جمع معرّف واحد في سلسلة SQL بمعامل ?. يفشل إن كان في السطر أكثر من علامة +. */
export function sqlPlaceholderLine(line: string): string | null {
  if ((line.match(/\+/g) ?? []).length !== 1) return null
  const match = line.match(/^(\s*)(return\s+)?(["'])((?:SELECT|INSERT|UPDATE|DELETE)(?:(?!\3).)*)\3\s*\+\s*[A-Za-z_$][\w$]*\s*;?\s*$/i)
  if (!match) return null
  return `${match[1]}${match[2] ?? ''}${match[3]}${match[4]}?${match[3]};`
}

function replaceSpan(line: string, search: string, replace: string): string | null {
  if (!line.includes(search)) return null
  return line.replace(search, replace)
}

function replaceLiteral(line: string, envName: string, style: PatchStyle, ident?: string): string | null {
  const expression = style === 'python' ? `os.environ["${envName}"]` : style === 'shell' ? `"\${${envName}}"` : `process.env.${envName}`
  if (ident && /^[A-Za-z_][A-Za-z0-9_]*$/.test(ident)) {
    const specific = new RegExp('(?:^|[^A-Za-z0-9_])' + ident + '\\s*=\\s*([\'"`])[^\'"`\\n]{6,}\\1')
    const match = specific.exec(line)
    if (!match || match.index === undefined) return null
    const quoted = match[0].slice(match[0].indexOf(match[1]))
    const start = match.index + match[0].length - quoted.length
    return line.slice(0, start) + expression + line.slice(start + quoted.length)
  }
  const match = line.match(/(['"`])[^'"`\n]{6,}\1/)
  if (!match || match.index === undefined) return null
  return line.slice(0, match.index) + expression + line.slice(match.index + match[0].length)
}

function split(content: string): string[] {
  const lines = content.split('\n')
  if (content.endsWith('\n')) lines.pop()
  return lines
}
