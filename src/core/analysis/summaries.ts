/**
 * ملخصات الدوال داخل الملف: أي معاملات تصل إلى قيمة الإرجاع بعد معقِّمات الفئة.
 * استدعاء دالة معرّفة في الملف يُستبدل بالوسائط التي يحملها ملخصها فقط (أو بنص فارغ)،
 * فلا يحمل helper(x) تلوثاً إن كان يهرّب x أو يعيد ثابتاً.
 *
 * محافظ: تعريف غير موجود أو مكرر (تحميل زائد)، أو نهاية دالة لا تُحدد، أو تداخل استدعاء ذاتي،
 * أو دالة تقرأ مصدراً بنفسها — كلها تُبقي الاستدعاء كما هو (السلوك السابق).
 */

import { functionEnd } from './constant-proof'
import { inParameterPosition } from './field-constants'
import type { LangFamily } from './lexer'
import type { ProjectIndex } from './project-index'
import type { FlowStep } from './taint'

export type Tracer = (lines: string[], sinkIndex: number, expr: string, family: LangFamily, sanitizer?: RegExp, project?: ProjectIndex) => FlowStep[] | null

interface Summary {
  /** مواضع المعاملات التي تصل إلى الإرجاع. */
  carries: number[]
  /** الإرجاع يحمل مصدراً تقرؤه الدالة بنفسها (طلب، وسيط سطر أوامر). */
  readsSource: boolean
  /** معاملات ضمنية في البداية لا يمررها المستدعي (self/cls في Python). */
  implicit: number
  /** الصنف المعرِّف للدالة (لمطابقة new X().m()). */
  owner: string | null
}

const escape = (name: string) => name.replace(/\$/g, '\\$')

const HEAD: Partial<Record<LangFamily, (name: string) => RegExp>> = {
  // يقبل جسماً على سطر الرأس نفسه: String clean(String v) { return v; }
  java: (n) => new RegExp(String.raw`^\s*(?:(?:public|private|protected|static|final|synchronized)\s+)*(?:<[^>]+>\s*)?(?!(?:return|new|throw|else)\b)[\w.<>\[\],?]+(?:\s*<[^=;()]*>)?\s+${escape(n)}\s*\(([^)]*)\)\s*(?:throws\s+[\w.,\s]+)?(?:\{.*)?$`),
  js: (n) => new RegExp(String.raw`^\s*(?:export\s+)?(?:async\s+)?(?:(?:module\.)?exports\.${escape(n)}\s*=\s*(?:async\s*)?(?:function\s*[\w$]*\s*\(([^)]*)\)|\(([^)]*)\)\s*=>|([\w$]+)\s*=>)|function\s*\*?\s*${escape(n)}\s*\(([^)]*)\)|(?:const|let|var)\s+${escape(n)}\s*=\s*(?:async\s*)?(?:function\s*\(([^)]*)\)|\(([^)]*)\)\s*=>)|(?:static\s+)?${escape(n)}\s*\(([^)]*)\)\s*\{)`),
  py: (n) => new RegExp(String.raw`^\s*(?:async\s+)?def\s+${escape(n)}\s*\(([^)]*)\)`),
  go: (n) => new RegExp(String.raw`^\s*func\s+(?:\([^)]*\)\s*)?${escape(n)}\s*\(([^)]*)\)`)
}


/** يقسم على الفواصل في المستوى الأعلى. */
function splitTop(raw: string): string[] {
  const out: string[] = []
  let depth = 0
  let start = 0
  let quote: string | null = null
  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i]
    if (quote) {
      if (ch === '\\') i++
      else if (ch === quote) quote = null
    } else if (ch === '"' || ch === "'" || ch === '`') quote = ch
    else if ('([{<'.includes(ch)) depth++
    else if (')]}>'.includes(ch)) depth--
    else if (ch === ',' && depth === 0) { out.push(raw.slice(start, i).trim()); start = i + 1 }
  }
  if (raw.slice(start).trim()) out.push(raw.slice(start).trim())
  return out
}

/** اسم كل معامل حسب موضعه (يشمل كائن الطلب/الاستجابة الذي تستبعده قائمة المصادر). */
function positionalNames(raw: string, family: LangFamily): string[] {
  return splitTop(raw).map((part) => {
    const cleaned = part.replace(/=.*$/, '').replace(/^\.\.\./, '').replace(/^[*]+/, '').trim()
    if (family === 'go') return cleaned.split(/\s+/)[0] ?? ''
    if (family === 'java') return cleaned.split(/\s+/).pop() ?? ''
    return cleaned.split(/[:\s]/)[0] ?? ''
  })
}

const cache = new WeakMap<string[], Map<string, Summary | null>>()
const active = new Set<string>()

function summarize(lines: string[], name: string, family: LangFamily, sanitizer: RegExp | undefined, trace: Tracer, project?: ProjectIndex): Summary | null {
  const head = HEAD[family]?.(name)
  if (!head) return null
  const key = `${name}\u0000${sanitizer?.source ?? ''}`
  let perFile = cache.get(lines)
  if (!perFile) cache.set(lines, (perFile = new Map()))
  if (perFile.has(key)) return perFile.get(key)!
  // استدعاء ذاتي أو عمق كبير: غير معروف.
  if (active.has(key) || active.size >= 3) return null
  const heads = lines.flatMap((line, index) => (head.test((line ?? '').replace(/\r$/, '')) ? [index] : []))
  let summary: Summary | null = null
  if (heads.length === 1) {
    active.add(key)
    try {
      summary = build(lines, heads[0], head, family, sanitizer, trace, project)
    } finally {
      active.delete(key)
    }
  }
  perFile.set(key, summary)
  return summary
}

function build(lines: string[], at: number, head: RegExp, family: LangFamily, sanitizer: RegExp | undefined, trace: Tracer, project?: ProjectIndex): Summary | null {
  const match = head.exec((lines[at] ?? '').replace(/\r$/, ''))
  const params = positionalNames(match?.slice(1).find((group) => group != null) ?? '', family)
  let end = functionEnd(lines, at, family)
  if (end == null) return null
  // دالة بسطر واحد: يُفصل الرأس عن الجسم في نسخة افتراضية حتى يتعرّف المتتبِّع على الرأس.
  const split = splitOneLiner(lines[at] ?? '', family)
  if (split) {
    lines = [...lines.slice(0, at), split[0], split[1], ...lines.slice(at + 1)]
    end += 1
  }
  const implicit = family === 'py' && (params[0] === 'self' || params[0] === 'cls') ? 1 : 0
  const summary: Summary = { carries: [], readsSource: false, implicit, owner: ownerClass(lines, at) }
  let carriesAny = false
  let returns = 0
  for (let index = at; index <= end; index++) {
    const line = (lines[index] ?? '').replace(/\r$/, '')
    // كل return في السطر، أينما كان: بعد { أو ; أو شرط على السطر نفسه (if (x) return v;).
    for (const expr of returnExpressions(line)) {
      returns++
      const flow = trace(lines, index, expr, family, sanitizer, project)
      const source = flow?.[0]
      if (!source) continue
      if (source.kind === 'source' && params.includes(source.name)) carriesAny = true
      else summary.readsSource = true
    }
  }
  // تقريب آمن: إن حمل أي معامل إلى الإرجاع، تُعدّ كل المعاملات المذكورة في تعابير الإرجاع حاملة
  // (المتتبِّع يعيد أول مسار فقط، فلا يُستنتج منه أن البقية نظيفة).
  if (carriesAny) {
    const mentioned = lines.slice(at, end + 1).flatMap((line) => returnExpressions(line ?? '')).join(' ')
    params.forEach((name, position) => {
      if (position >= implicit && name && new RegExp(String.raw`(?<![\w$.])${escape(name)}(?![\w$])`).test(mentioned)) summary.carries.push(position)
    })
    if (summary.carries.length === 0) summary.readsSource = true
  }
  // عدد كلمات return في الجسم يجب أن يساوي ما قُرئ؛ صيغة غير مفهومة أو غياب return = غير معروف.
  const tokens = lines.slice(at, end + 1).reduce((count, line) => count + (blankStrings(line ?? '').match(/(?<![\w$.])return\b/g)?.length ?? 0), 0)
  return returns > 0 && returns === tokens ? summary : null
}

/** [الرأس، الجسم] إن كان جسم الدالة على سطر الرأس نفسه؛ وإلا null. */
function splitOneLiner(line: string, family: LangFamily): [string, string] | null {
  const text = line.replace(/\r$/, '')
  if (family === 'py') {
    const match = /^(\s*(?:async\s+)?def\s+\w+\s*\([^)]*\)\s*(?:->[^:]+)?:)(.+)$/.exec(text)
    return match && match[2].trim() ? [match[1], `${/^\s*/.exec(text)![0]}    ${match[2].trim()}`] : null
  }
  const brace = blankStrings(text).indexOf('{')
  return brace >= 0 && text.slice(brace + 1).trim() ? [text.slice(0, brace + 1), text.slice(brace + 1)] : null
}

/** أقرب class/struct فوق الرأس (للتحقق من new X().m()). */
function ownerClass(lines: string[], at: number): string | null {
  for (let index = at; index >= 0 && index >= at - 400; index--) {
    const match = /\b(?:class|interface|enum|record|struct)\s+([A-Za-z_]\w*)/.exec(lines[index] ?? '')
    if (match) return match[1]
  }
  return null
}

const blankStrings = (text: string) => text.replace(/"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|`(?:[^`\\]|\\.)*`/g, '""')

/** تعابير return في السطر، كلٌّ حتى ; في المستوى الأعلى أو حتى أقواس الإغلاق الأخيرة. */
function returnExpressions(line: string): string[] {
  const blank = blankStrings(line)
  const out: string[] = []
  for (const match of blank.matchAll(/(?<![\w$.])return\b/g)) {
    let expr = line.slice(match.index + match[0].length)
    const semicolon = firstTopLevelSemicolon(expr)
    expr = (semicolon >= 0 ? expr.slice(0, semicolon) : expr.replace(/\s*\}+\s*$/, '')).trim()
    if (expr) out.push(expr)
  }
  return out
}

function firstTopLevelSemicolon(text: string): number {
  let quote: string | null = null
  let depth = 0
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]
    if (quote) {
      if (ch === '\\') i++
      else if (ch === quote) quote = null
    } else if (ch === '"' || ch === "'" || ch === '`') quote = ch
    else if ('([{'.includes(ch)) depth++
    else if (')]}'.includes(ch)) depth--
    else if (ch === ';' && depth <= 0) return i
  }
  return -1
}

const CALL = /(?<![\w$])(?:new\s+[\w.]+\s*\([^()]*\)\s*\.\s*|(?:this|self)\s*\.\s*)?([A-Za-z_$][\w$]*)\s*\(/g

/** يستبدل كل استدعاء لدالة معرّفة في الملف بالوسائط التي يحملها ملخصها. */
export function resolveLocalCalls(expr: string, lines: string[], family: LangFamily, sanitizer: RegExp | undefined, trace: Tracer, project?: ProjectIndex): string {
  if (!HEAD[family] || !expr.includes('(')) return expr
  const edits: Array<{ from: number; to: number; text: string }> = []
  for (const match of expr.matchAll(CALL)) {
    const before = expr.slice(0, match.index).trimEnd()
    // طريقة على كائن آخر (param.trim()) ليست الدالة المحلية؛ يُقبل استدعاء مباشر أو عبر this/self/new X().
    // أو مؤهَّل باسم وحدة في المشروع (pages.render(x)، MemberInput.html(x)) فيُلخَّص من ملف تلك الوحدة.
    let target = lines
    let name = match[1]
    // دالة مساعدة مستوردة بالاسم (from helpers import clean / import { clean } from './helpers'):
    // تُلخَّص من ملف وحدتها إن لم تُعرَّف محلياً.
    const named = !before.endsWith('.') && !/^new\s|^(?:this|self)\s*\./.test(match[0]) ? importedHelper(lines, name, family) : null
    if (named && !boundLocally(lines, name, family)) {
      const module = project?.modulePath(named.path, family)
      // الاسم يُعاد ربطه داخل الوحدة نفسها (clean = lambda v: v بعد def clean): التعريف المقروء قد لا يكون
      // ما يُستورد فعلاً (مراجعة Codex S6).
      if (!module || rebinds(module.join('\n'), named.imported, family, false)) continue
      target = module
      name = named.imported
    }
    if (before.endsWith('.') && !/^new\s|^(?:this|self)\s*\./.test(match[0])) {
      const qualifier = /(?<![\w$.])([A-Za-z_$][\w$]*)\s*\.$/.exec(before)?.[1]
      const module = qualifier && boundToModule(lines, qualifier, family) ? project?.module(qualifier, family) : null
      if (!module) continue
      target = module
    }
    const open = match.index + match[0].length - 1
    const close = closing(expr, open)
    if (close < 0) continue
    const summary = summarize(target, name, family, sanitizer, trace, project)
    if (!summary || summary.readsSource) continue
    // new X().m(): الدالة يجب أن تكون معرّفة في الصنف X نفسه.
    const created = /^new\s+([\w.]+)/.exec(match[0])?.[1]?.split('.').pop()
    if (created && created !== summary.owner) continue
    const args = splitTop(expr.slice(open + 1, close))
    const carried = summary.carries.map((position) => args[position - summary.implicit]).filter(Boolean)
    edits.push({ from: match.index, to: close + 1, text: carried.length ? `(${carried.join(' + ')})` : '""' })
  }
  let out = expr
  for (const edit of edits.reverse()) {
    if (edits.some((other) => other !== edit && other.from <= edit.from && other.to >= edit.to)) continue
    out = out.slice(0, edit.from) + edit.text + out.slice(edit.to)
  }
  return out
}

/**
 * المؤهِّل مربوط فعلاً بوحدة بالاسم نفسه: require/import في JS، وimport في Python، واسم صنف
 * في Java لا يحجبه متغير محلي. ربط غير مثبت يُبقي الاستدعاء حاملاً لوسائطه (مراجعة Codex).
 */
function boundToModule(lines: string[], qualifier: string, family: LangFamily): boolean {
  const q = escape(qualifier)
  const file = lines.join('\n')
  const shadowed = new RegExp(String.raw`(?:\b(?:const|let|var|def|class|function)\s+${q}\b|(?<![\w$.])${q}\s*=(?!=)|[\w>\]]\s+${q}\s*[=;,)])`)
  if (family === 'js') {
    const path = String.raw`['"][^'"]*\b${q}(?:\.[cm]?[jt]s)?['"]`
    return new RegExp(String.raw`\b(?:const|let|var)\s+${q}\s*=\s*require\(\s*${path}\s*\)|\bimport\s+(?:\*\s+as\s+)?${q}\s+from\s+${path}`).test(file)
  }
  if (family === 'py') return new RegExp(String.raw`^\s*(?:import\s+(?:[\w.]+\.)?${q}\b|from\s+[\w.]+\s+import\s+(?:[\w\s,]*,\s*)?${q}\b)`, 'm').test(file) && !new RegExp(String.raw`^\s*${q}\s*=(?!=)`, 'm').test(file)
  if (family === 'java') return /^[A-Z]/.test(qualifier) && !shadowed.test(file)
  return false
}

/** الوحدة (اسم الملف دون امتداد) والاسم الأصلي لدالة مستوردة بالاسم في JS أو Python؛ وإلا null. */
/**
 * مسار الوحدة (lib/helpers) والاسم الأصلي لدالة مستوردة بالاسم في JS أو Python؛ وإلا null.
 * JS: مسار نسبي فقط (الحزمة الخارجية ليست في المشروع). Python: المسار المنقّط كاملاً (مراجعة Codex R6).
 * استيرادان للاسم المحلي نفسه = ملتبس.
 */
function importedHelper(lines: string[], local: string, family: LangFamily): { path: string; imported: string } | null {
  const file = lines.join('\n')
  const found: Array<{ path: string; imported: string }> = []
  if (family === 'js') {
    for (const match of file.matchAll(/\bimport\s*\{([^}]*)\}\s*from\s*['"]([^'"]+)['"]|\b(?:const|let|var)\s*\{([^}]*)\}\s*=\s*require\(\s*['"]([^'"]+)['"]\s*\)/g)) {
      const list = match[1] ?? match[3]
      const source = match[2] ?? match[4]
      for (const part of list.split(',')) {
        const spec = new RegExp(String.raw`^\s*([\w$]+)\s*(?:(?:as|:)\s*([\w$]+))?\s*$`).exec(part)
        if (!spec || (spec[2] ?? spec[1]) !== local) continue
        // مسار خارجي أو بصعود (..): لا يُطبَّع دون معرفة موقع الملف المستورِد، فلا يُحل (مراجعة Codex S5).
        if (!source.startsWith('.') || source.split('/').includes('..')) return null
        found.push({ path: source.replace(/\.[cm]?[jt]sx?$/, '').split('/').filter((seg) => seg !== '.' && seg !== '..' && seg).join('/'), imported: spec[1] })
      }
    }
  } else if (family === 'py') {
    for (const match of file.matchAll(/^\s*from\s+([\w.]+)\s+import\s+\(?([^)\n]+)\)?/gm)) {
      for (const part of match[2].split(',')) {
        const spec = new RegExp(String.raw`^\s*(\w+)(?:\s+as\s+(\w+))?\s*$`).exec(part)
        if (spec && (spec[2] ?? spec[1]) === local) found.push({ path: match[1].replace(/^\.+/, '').replace(/\./g, '/'), imported: spec[1] })
      }
    }
  }
  return found.length === 1 && found[0].path ? found[0] : null
}

/**
 * الاسم مربوط محلياً بغير الاستيراد: تعريف دالة، أو معامل، أو إسناد، أو حلقة/with/except/case —
 * عندها لا يُعرف أن الاستدعاء يصل إلى الدالة المستوردة (مراجعة Codex R5).
 */
function boundLocally(lines: string[], name: string, family: LangFamily): boolean {
  const head = HEAD[family]?.(name)
  if (head && lines.some((line) => head.test((line ?? '').replace(/\r$/, '')))) return true
  return rebinds(lines.join('\n'), name, family, true)
}

/**
 * ربط للاسم غير سطر الاستيراد: إسناد، معامل (أي موضع معامل، بما فيه طرق TS بنوع إرجاع — S8)،
 * حلقة، with/except/case، global، أو تعريف ثانٍ. يُستخدم للملف المستورِد ولوحدة الدالة نفسها (S6).
 */
function rebinds(rawText: string, name: string, family: LangFamily, importer: boolean): boolean {
  const n = escape(name)
  const isImport = (line: string) => /^\s*(?:import\b|from\s+\S+\s+import\b|export\s*\{[^}]*\}\s*from\b)|\brequire\s*\(/.test(line)
  // في الملف المستورِد سطر الاستيراد هو الربط المتوقع؛ في وحدة الدالة أي استيراد للاسم يستبدل تعريفها (T5).
  if (!importer && rawText.split('\n').some((line) => isImport(line) && new RegExp(String.raw`(?<![\w$.])${n}(?![\w$])`).test(line))) return true
  const text = rawText.split('\n').filter((line) => !isImport(line)).join('\n')
  const heads = HEAD[family]?.(name)
  if (heads && text.split('\n').filter((line) => heads.test(line.replace(/\r$/, ''))).length > 1) return true
  const binding = new RegExp([
    String.raw`(?<![\w$.])${n}\s*(?:[-+*/%|&^]|\*\*|\/\/|>>>|<<|>>|\?\?|\|\||&&)?=(?![=>])`,
    String.raw`(?<![\w$.])${n}\s*:=`,
    String.raw`\b(?:const|let|var|class)\s+${n}\b`,
    String.raw`\b(?:def|function)\b[^(\n]*\([^)]*(?<![\w$.])${n}(?![\w$])`,
    String.raw`\([^()]*(?<![\w$.])${n}(?![\w$])[^()]*\)\s*=>|(?<![\w$.])${n}\s*=>`,
    String.raw`\blambda\b[^:\n]*\b${n}\b`,
    String.raw`\bfor\b[^\n]*(?<![\w$.])${n}(?![\w$])[^\n]*\b(?:in|of)\b|\bas\s+${n}\b|\bcatch\s*\(\s*${n}\b|^\s*case\b[^\n]*\b${n}\b|\b(?:global|nonlocal)\b[^\n]*\b${n}\b`
  ].join('|'), 'm')
  return binding.test(text) || inParameterPosition(text, n)
}

function closing(text: string, open: number): number {
  let depth = 0
  for (let i = open; i < text.length; i++) {
    if (text[i] === '(') depth++
    else if (text[i] === ')' && --depth === 0) return i
  }
  return -1
}
