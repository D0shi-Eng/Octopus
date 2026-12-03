/**
 * هل تكتب الاستجابة HTML عند المصرف؟ يُكبَت مصرف XSS فقط إن أعلنت الدالة نوعاً غير HTML
 * على المستقبِل نفسه الذي يكتب إليه المصرف، في المستوى الأعلى لجسم الدالة (لا داخل فرع)،
 * ويحكم آخر إعلان قبل المصرف بالترتيب (ولو تعدد على السطر نفسه). أي شك يُبقي المصرف.
 */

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

const blank = (text: string) => text.replace(/"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|`(?:[^`\\]|\\.)*`/g, '""')

export function htmlResponse(code: string[], index: number, family: LangFamily): boolean {
  const pattern = DECLARATION[family]
  const fn = enclosingFunction(code, index, family)
  if (!pattern || !fn) return true
  const receiver = sinkReceiver(code, fn.index, index, family)
  if (!receiver) return true
  // يُعتد بالإعلان فقط إن بقيت كتلته مفتوحة عند المصرف (على مسار التنفيذ نفسه)؛ إعلان في كتلة
  // أُغلقت قبله (فرع شقيق أو if (false)) قد لا يكون نُفِّذ.
  const open: number[] = []
  let nextId = 0
  const declarations: Array<{ block: number | null; value: string }> = []
  for (let at = fn.index; at <= index; at++) {
    const line = code[at] ?? ''
    for (const match of line.matchAll(pattern)) {
      const value = match.slice(2).find((item) => item != null)
      if (match[1] === receiver && value != null) declarations.push({ block: open.length ? open[open.length - 1] : null, value })
    }
    if (at === index) break
    for (const ch of blank(line)) {
      if (ch === '{') open.push(nextId++)
      else if (ch === '}') open.pop()
    }
  }
  const live = declarations.filter((item) => item.block === null || open.includes(item.block))
  const last = live.length ? live[live.length - 1] : null
  if (!last || /html/i.test(last.value)) return true
  // إعلان HTML محتمل بعد آخر إعلان مؤكد (ولو في فرع أُغلق) قد يكون نافذاً على مسار ما: لا كبت.
  const after = declarations.slice(declarations.indexOf(last) + 1)
  return after.some((item) => /html/i.test(item.value))
}
