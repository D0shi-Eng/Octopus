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
  return { ok: true, text: withPythonOsImport(updated, patch) }
}

function rewriteLine(line: string, patch: SafePatch): string | null {
  if (patch.kind === 'replace-span') return replaceSpan(line, patch.search, patch.replace)
  if (patch.kind === 'disable-eval') return disableEvalLine(line)
  // رقعة SQL القديمة كانت تضع ? بلا ربط قيمة فتكسر الاستعلام؛ لم تعد تُعرض ولا تُطبَّق.
  if (patch.kind === 'sql-placeholder') return null
  return replaceLiteral(line, patch.envName, patch.style, patch.ident)
}

/** يعطّل استدعاء eval واحداً بمعرّف فقط. لا يفسّر النص ولا يشغّله. */
export function disableEvalLine(line: string): string | null {
  const match = line.match(/^(\s*)(return\s+)?eval\s*\(\s*[A-Za-z_$][\w$]*\s*\)\s*;?\s*$/)
  if (!match) return null
  // فشل صريح بدل قيمة صامتة: السلوك المعتمد على eval يظهر للمطوّر فوراً ولا يُخفى.
  return `${match[1]}throw new Error('eval disabled by Octopus security patch: review required');`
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

/** رقعة Python تستعمل os.environ: يُضاف import os إن غاب حتى لا تنكسر الوحدة. */
function withPythonOsImport(text: string, patch: SafePatch): string {
  if (patch.kind !== 'literal-to-env' || patch.style !== 'python') return text
  // الاسم os مربوط فعلاً: import os أو ضمن قائمة، لا import os as x (F02).
  if (/^[ \t]*import[ \t]+(?:[\w.]+(?:[ \t]+as[ \t]+\w+)?[ \t]*,[ \t]*)*os[ \t]*(?:,|#|$)/m.test(text)) return text
  const eol = text.includes('\r\n') ? '\r\n' : '\n'
  const lines = text.split(eol)
  const at = pythonPreambleEnd(lines)
  return [...lines.slice(0, at), 'import os', ...lines.slice(at)].join(eol)
}

/** موضع أول سطر بعد shebang والترميز وسلسلة توثيق الوحدة وكل from __future__ import. */
function pythonPreambleEnd(lines: string[]): number {
  let index = 0
  if (/^#!/.test(lines[0] ?? '')) index++
  if (/^\s*#.*coding[:=]/.test(lines[index] ?? '')) index++
  const doc = /^\s*[rRuU]?("""|''')/.exec(lines[index] ?? '')
  if (doc) {
    const quote = doc[1]
    const rest = (lines[index] ?? '').slice((lines[index] ?? '').indexOf(quote) + 3)
    if (rest.includes(quote)) index++
    else {
      index++
      while (index < lines.length && !lines[index].includes(quote)) index++
      index++
    }
  }
  let end = index
  for (let probe = index; probe < lines.length; probe++) {
    if (/^\s*from\s+__future__\s+import\b/.test(lines[probe])) end = probe + 1
    else if (!/^\s*(?:#.*)?$/.test(lines[probe])) break
  }
  return end
}

function split(content: string): string[] {
  const lines = content.split('\n')
  if (content.endsWith('\n')) lines.pop()
  return lines
}
