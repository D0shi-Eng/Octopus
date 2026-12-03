/**
 * برهان «ثوابت فقط» داخل الدالة: تعبير المصرف لا يحمل إلا قيماً حرفية إذا كان كل متغير فيه
 * محلياً (مُعلناً داخل الدالة، وليس معاملاً) وكل كتابة عليه في جسم الدالة كله إسناد قيمة حرفية.
 *
 * محافظ عمداً: استدعاء دالة، أو وصول لعضو (a.b)، أو فهرسة، أو أي كتابة غير حرفية (+=، ++، تفكيك،
 * حلقة for، as، catch)، أو تعذّر تحديد نهاية الدالة — كلها تُسقط البرهان فيبقى الحكم كما كان.
 * لا يعتمد على شروط الفروع: إن كانت كل الإسنادات حرفية فلا مسار يحمل مدخلاً مهما كان الفرع.
 */

import type { LangFamily } from './lexer'
import { enclosingFunction } from './taint'

const LITERAL_ATOM = String.raw`(?:"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|-?\d+(?:\.\d+)?[lLfFdD]?|null|None|nil|undefined|true|false|True|False)`
/** قيمة حرفية بحتة أو دمج قيم حرفية: "a" + "b". */
const LITERAL_EXPR = new RegExp(String.raw`^\s*${LITERAL_ATOM}(?:\s*\+\s*${LITERAL_ATOM})*\s*;?\s*$`)

// self/this/undefined ليست قيماً حرفية: تُعامل أسماءً فلا يُبرهن عليها (مراجعة Codex).
const KEYWORDS = new Set(['null', 'None', 'nil', 'true', 'false', 'True', 'False'])

const escape = (name: string) => name.replace(/\$/g, '\\$')

/** يزيل النصوص الحرفية من التعبير؛ يرفض قوالب JS (`${}`) ونصوص f في Python. */
function withoutStrings(expr: string): string | null {
  if (/`/.test(expr) || /(?<![\w$])[fF][rR]?["']/.test(expr)) return null
  return expr.replace(/"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'/g, '""')
}

/** أسماء التعبير إن كان مكوّناً من قيم حرفية وأسماء ومعامل + وأقواس فقط؛ وإلا null. */
function plainIdentifiers(expr: string): string[] | null {
  const bare = withoutStrings(expr)
  if (bare == null) return null
  // لا استدعاءات ولا أعضاء ولا فهرسة: أي منها قد يعيد مدخلاً لا نراه.
  if (/[\w$)\]]\s*[.(\[]/.test(bare) || /[^\w$\s"'+(),;.]/.test(bare.replace(/""/g, ''))) return null
  const names = bare.replace(/""/g, ' ').match(/[A-Za-z_$][\w$]*/g) ?? []
  return [...new Set(names.filter((name) => !KEYWORDS.has(name) && !/^\d/.test(name)))]
}

/** نهاية الدالة (شاملة) بموازنة الأقواس أو بالبادئة في Python؛ null إن لم تُحدَّد. */
export function functionEnd(lines: string[], head: number, family: LangFamily): number | null {
  if (family === 'py') {
    const indent = (line: string) => /^[ \t]*/.exec(line)![0].replace(/\t/g, '    ').length
    const base = indent(lines[head] ?? '')
    let last = head
    for (let index = head + 1; index < lines.length && index < head + 600; index++) {
      const text = lines[index] ?? ''
      if (!text.trim()) continue
      if (indent(text) <= base) return last
      last = index
    }
    return last < lines.length - 1 && last >= head + 600 ? null : last
  }
  let depth = 0
  let opened = false
  for (let index = head; index < lines.length && index < head + 600; index++) {
    for (const ch of (lines[index] ?? '').replace(/"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'/g, '""')) {
      if (ch === '{') { depth++; opened = true } else if (ch === '}') depth--
    }
    if (opened && depth <= 0) return index
  }
  return null
}

const DECLARATION: Partial<Record<LangFamily, (name: string) => RegExp>> = {
  java: (n) => new RegExp(String.raw`(?:^\s*(?:final\s+)?|[;{(]\s*)(?!(?:return|throw|else|new|case|yield|assert)\b)[\w.<>\[\]?,]+\s+${escape(n)}\s*(?:=(?!=)|;)`),
  js: (n) => new RegExp(String.raw`\b(?:let|const|var)\s+${escape(n)}\b`),
  go: (n) => new RegExp(String.raw`(?:\bvar\s+${escape(n)}\b|(?<![\w.])${escape(n)}\s*:=)`)
}

/** هل الاسم محلي في الدالة؟ Python: أي إسناد داخلها يجعله محلياً ما لم يُعلن global/nonlocal. */
function isLocal(body: string[], depths: number[], sinkOffset: number, name: string, family: LangFamily): boolean {
  if (family === 'py') return !body.some((line) => new RegExp(String.raw`\b(?:global|nonlocal)\b[^\n]*\b${escape(name)}\b`).test(line))
  const declaration = DECLARATION[family]
  if (!declaration) return false
  // إعلان واحد فقط، في المستوى الأعلى لجسم الدالة، وقبل المصرف: إعلان داخل كتلة فرعية قد يحجب
  // ربطاً خارجياً (حقلاً أو متغيراً أعلى) هو ما يقرؤه المصرف فعلاً.
  const found = body.map((line, index) => (declaration(name).test(line) ? index : -1)).filter((index) => index >= 0)
  return found.length === 1 && depths[found[0]] === 1 && found[0] < sinkOffset
}

/** عمق الأقواس قبل كل سطر من رأس الدالة إلى نهايتها؛ جسم الدالة في العمق 1. */
function braceDepths(lines: string[], from: number, to: number): number[] {
  const out: number[] = []
  let depth = 0
  for (let index = from; index <= to; index++) {
    out.push(depth)
    for (const ch of (lines[index] ?? '').replace(/"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'/g, '""')) {
      if (ch === '{') depth++
      else if (ch === '}') depth--
    }
  }
  return out
}

/** كل كتابة على الاسم في جسم الدالة إسناد قيمة حرفية؛ وتوجد كتابة واحدة على الأقل. */
function literalWritesOnly(body: string[], name: string): boolean {
  const n = escape(name)
  const write = new RegExp(String.raw`(?<![\w$.])${n}\s*(?::=|=(?!=))\s*(.*)$`)
  const otherWrite = new RegExp([
    String.raw`(?<![\w$.])${n}\s*(?:[-+*/%|&^]|<<|>>|\?\?|\|\||&&)=`,
    String.raw`(?<![\w$.])${n}\s*(?:\+\+|--)|(?:\+\+|--)\s*${n}(?![\w$])`,
    String.raw`\bfor\b[^\n]*(?<![\w$.])${n}(?![\w$])[^\n]*(?:\bin\b|\bof\b|:)`,
    String.raw`\bas\s+${n}\b|\bcatch\s*\([^)]*\b${n}\b`,
    String.raw`(?<![\w$.])${n}\s*,[^=\n]*(?::=|=(?!=))|,\s*${n}\s*(?:,|:=|=(?!=))`,
    String.raw`[\[{][^\]}\n]*(?<![\w$.])${n}(?![\w$])[^\]}\n]*[\]}]\s*=(?!=)`,
    String.raw`\b(?:scanf|sscanf|fscanf|read|readinto)\s*\([^)]*&?\b${n}\b`,
    // إسناد مُعلَّن النوع (q: str = ...) وتسريب العنوان (&q) كتابتان لا يراهما الإسناد البسيط.
    String.raw`(?<![\w$.])${n}\s*:(?!=)[^=\n]*=(?!=)`,
    // نمط case في Python يعيد ربط الأسماء الملتقطة، وinstanceof بنمط في Java يعلن اسماً (مراجعة Codex R9).
    String.raw`^\s*case\b[^\n]*(?<![\w$.'"])${n}(?![\w$'"])`,
    String.raw`\binstanceof\s+[\w.<>\[\]]+\s+${n}\b`,
    // استيراد داخل الدالة يعيد ربط الاسم (from inputs import q — مراجعة Codex T2).
    String.raw`^\s*(?:from\s+\S+\s+)?import\b[^\n]*(?<![\w$.])${n}(?![\w$])`,
    String.raw`(?<![&\w$)\]])&\s*${n}(?![\w$])`
  ].join('|'))
  let writes = 0
  for (const line of body) {
    if (otherWrite.test(line)) return false
    const match = write.exec(line)
    if (!match) continue
    writes++
    const rhs = match[1].replace(/;\s*$/, '').trim()
    // طرف أيمن فارغ يعني إسناداً يكمل في السطر التالي: قيمته غير مرئية فلا تُعدّ حرفية.
    if (!rhs || !LITERAL_EXPR.test(rhs)) return false
  }
  return writes > 0
}

/**
 * يعيد وصف البرهان إن كان تعبير المصرف ثوابت فقط داخل دالته، وإلا null.
 * `lines` مُزالة التعليقات، و`sinkIndex` يبدأ من الصفر.
 */
export function constantOnlyProof(lines: string[], sinkIndex: number, sinkExpr: string, family: LangFamily): string | null {
  const names = plainIdentifiers(sinkExpr)
  if (names == null) return null
  const fn = enclosingFunction(lines, sinkIndex, family)
  if (!fn) return null
  const end = functionEnd(lines, fn.index, family)
  if (end == null || end < sinkIndex) return null
  const body = lines.slice(fn.index + 1, end + 1).map((line) => line.replace(/\r$/, ''))
  const depths = braceDepths(lines, fn.index, end).slice(1)
  const sinkOffset = sinkIndex - fn.index - 1
  // أنماط match/case في Python تلتقط أسماءً وقد تمتد على أسطر؛ لا يُبرهن داخل دالة تحويها (مراجعة Codex S4).
  if (family === 'py' && names.length > 0 && body.some((line) => /^\s*match\b.*:\s*$/.test(line))) return null
  for (const name of names) {
    if (fn.params.includes(name)) return null
    if (!isLocal(body, depths, sinkOffset, name, family) || !literalWritesOnly(body, name)) return null
  }
  return names.length
    ? `Every assignment to ${names.join(', ')} in the enclosing function is a literal constant; no untrusted value reaches the sink.`
    : 'The sink argument is built from literal constants only.'
}
