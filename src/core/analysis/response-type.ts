/**
 * هل تكتب الاستجابة HTML عند المصرف؟ يُكبَت مصرف XSS فقط إن أعلنت الدالة نوعاً غير HTML
 * على المستقبِل نفسه الذي يكتب إليه المصرف، في المستوى الأعلى لجسم الدالة (لا داخل فرع)،
 * ويحكم آخر إعلان قبل المصرف بالترتيب (ولو تعدد على السطر نفسه). أي شك يُبقي المصرف.
 */

import { braceDelta } from './branches'
import type { LangFamily } from './lexer'
import { enclosingFunction } from './taint'

/** إعلانات النوع لكل لغة: المجموعة 1 المستقبِل، والبقية القيمة. */
const DECLARATION: Partial<Record<LangFamily, RegExp>> = {
  java: /\b(\w+)\s*\.\s*(?:setContentType\s*\(\s*"([^"]*)"|(?:setHeader|addHeader)\s*\(\s*"Content-Type"\s*,\s*"([^"]*)")/gi,
  js: /\b(\w+)\s*\.\s*(?:(?:type|contentType)\s*\(\s*['"]([^'"]*)['"]|(?:set|header|setHeader)\s*\(\s*['"]Content-Type['"]\s*,\s*['"]([^'"]*)['"])/gi,
  go: /\b(\w+)\s*\.\s*Header\(\)\s*\.\s*Set\s*\(\s*"Content-Type"\s*,\s*"([^"]*)"/gi
}

/** مستقبِل الاستجابة الذي يكتب إليه المصرف؛ يحل كاتب Java المستعار (out = response.getWriter()). */
function sinkReceiver(code: string[], head: number, index: number, family: LangFamily): string | null {
  const line = code[index] ?? ''
  if (family === 'java') {
    const direct = /\b(\w+)\s*\.\s*getWriter\s*\(\)/.exec(line)?.[1]
    if (direct) return direct
    const writer = /\b(\w+)\s*\.\s*(?:print|println|write|printf|format|append)\s*\(/.exec(line)?.[1]
    for (let at = index; writer && at >= head; at--) {
      const bound = new RegExp(String.raw`\b${writer}\s*=\s*(\w+)\s*\.\s*getWriter\s*\(\)`).exec(code[at] ?? '')
      if (bound) return bound[1]
    }
    return null
  }
  if (family === 'js') return /\b(\w+)(?:\s*\.\s*(?:status|type|set|header|contentType)\s*\([^()]*\))*\s*\.\s*send\s*\(/.exec(line)?.[1] ?? null
  if (family === 'go') return /\bfmt\.Fprint\w*\s*\(\s*(\w+)/.exec(line)?.[1] ?? /\b(\w+)\s*\.\s*Write\s*\(/.exec(line)?.[1] ?? null
  return null
}

export function htmlResponse(code: string[], index: number, family: LangFamily): boolean {
  const pattern = DECLARATION[family]
  const fn = enclosingFunction(code, index, family)
  if (!pattern || !fn) return true
  const receiver = sinkReceiver(code, fn.index, index, family)
  if (!receiver) return true
  let declared: string | null = null
  let depth = 0
  for (let at = fn.index; at <= index; at++) {
    const line = code[at] ?? ''
    // داخل فرع (عمق > 1) قد لا يُنفَّذ الإعلان، فلا يُعتد به.
    if (depth === 1 || at === fn.index) {
      for (const match of line.matchAll(pattern)) {
        if (match[1] === receiver) declared = match.slice(2).find((value) => value != null) ?? declared
      }
    }
    depth += braceDelta(line)
  }
  return declared == null || /html/i.test(declared)
}
