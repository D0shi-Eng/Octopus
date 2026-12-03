/**
 * تتبّع تدفق داخل الدالة: مصدر (وسيط دالة أو قيمة طلب) → متغيرات وسيطة → مصرف.
 * تقريبي ومحافظ: إن لم يُعثر على مسار يبقى الحكم «يحتاج تحقق» ولا يُرفض.
 */

import { branchFacts, chooseTernary, literalIntegers, type ConstEnv } from './branches'
import { CONTAINER_VERBS, ContainerModel } from './container-model'
import { fileConstants } from './field-constants'
import type { ProjectIndex } from './project-index'
import { resolveLocalCalls } from './summaries'
import type { LangFamily } from './lexer'

export interface FlowStep {
  /** الملف عند عبور التدفق حدود الملف؛ غيابه يعني ملف النتيجة. */
  file?: string
  line: number
  kind: 'source' | 'propagation' | 'sink'
  name: string
}

const REQUEST_SOURCE: Record<string, RegExp> = {
  js: /\b(?:req|request)\.(?:query|body|params|headers|cookies)\b|\bprocess\.argv\b|\blocation\.(?:search|hash)\b|\bdocument\.cookie\b/,
  py: /\brequest\.(?:args|form|values|json|data|GET|POST|cookies|headers)\b|\bsys\.argv\b|\binput\s*\(/,
  go: /\br\.URL\.Query\(\)|\br\.FormValue\s*\(|\br\.PostFormValue\s*\(|\bos\.Args\b|\br\.Body\b/,
  // واجهة Servlet القياسية: كل ما يقرؤه الخادم من الطلب.
  java: /\b\w*[rR]equest\.(?:getParameter(?:Values|Map|Names)?|getHeader(?:s|Names)?|getCookies|getQueryString|getInputStream|getReader|getPathInfo|getRequestURI|getRequestURL|getPart|getParts)\s*\(|\bargs\s*\[/,
  sh: /\$[1-9@*]/
}

const FUNC_HEAD: Record<string, RegExp> = {
  // صيغة الطريقة name(...) { لا تشمل كلمات التحكم: if (x) { ليس رأس دالة.
  js: /(?:function\s*\*?\s*[\w$]*\s*\(([^)]*)\)|\(([^()]*)\)\s*=>|([\w$]+)\s*=>|^\s*(?:async\s+)?(?!(?:if|for|while|switch|catch|with|return|else|do)\b)[\w$]+\s*\(([^)]*)\)\s*\{)/,
  py: /^\s*(?:async\s+)?def\s+\w+\s*\(([^)]*)\)/,
  go: /^\s*func\s+(?:\([^)]*\)\s*)?\w+\s*\(([^)]*)\)/,
  java: /^\s*(?:(?:public|private|protected|static|final|synchronized|abstract)\s+)*(?:<[^>]+>\s*)?(?!(?:else|return|new|throw)\b)[\w.<>\[\],?]+\s+(?!(?:if|for|while|switch|catch|synchronized)\b)\w+\s*\(([^)]*)\)\s*(?:throws\s+[\w.,\s]+)?\{?\s*$/
}

const ASSIGN: Record<string, RegExp> = {
  js: /(?:\b(?:const|let|var)\s+)?([\w$]+)\s*=(?!=)\s*(.+)/,
  py: /^\s*([A-Za-z_]\w*)\s*=(?!=)\s*(.+)/,
  go: /([A-Za-z_]\w*)(?:\s*,\s*[A-Za-z_]\w*)*\s*:?=(?!=)\s*(.+)/,
  // النوع قد يحوي مسافات داخل المعاملات العامة: Map<String, Object> m = ...
  java: /^\s*(?:final\s+)?(?:[\w.\[\]?]+(?:<[^=;()]*>)?(?:\[\])*\s+)?([A-Za-z_]\w*)\s*=(?!=)\s*(.+)/
}

export function paramNames(raw: string, family: LangFamily): string[] {
  return raw
    .split(',')
    .map((part) => part.trim())
    .filter(Boolean)
    .map((part) => {
      const cleaned = part.replace(/=.*$/, '').replace(/^\.\.\./, '').replace(/^[*]+/, '').trim()
      if (family === 'go') return cleaned.split(/\s+/)[0] ?? ''
      // Java: النوع قبل الاسم؛ كائنات الطلب والاستجابة ليست قيماً ملوّثة بذاتها، المصدر ما يُقرأ منها.
      if (family === 'java') return /^(?:final\s+)?[\w.]*(?:Request|Response|Session|Context|Model|Connection|Statement)\b/.test(cleaned) ? '' : (cleaned.split(/\s+/).pop() ?? '')
      return cleaned.split(/[:\s]/)[0] ?? ''
    })
    .filter((name) => /^[A-Za-z_$][\w$]*$/.test(name) && name !== 'self' && name !== 'cls')
}

/** أقرب رأس دالة فوق السطر، أو null. الأسطر هنا مُزالة التعليقات. */
export function enclosingFunction(lines: string[], sinkIndex: number, family: LangFamily): { index: number; params: string[] } | null {
  const head = FUNC_HEAD[family]
  if (!head) return null
  for (let index = sinkIndex; index >= 0 && index >= sinkIndex - 200; index--) {
    const match = head.exec(lines[index] ?? '')
    if (match) {
      const raw = match.slice(1).find((group) => group != null) ?? ''
      return { index, params: paramNames(raw, family) }
    }
  }
  return null
}

// يقبل الإسناد المركّب في أول السطر أو بعد شرط أو كتلة على السطر نفسه: if (x) html += y.
const AUGMENTED = /(?:^|[;{)]|\belse)\s*([A-Za-z_$][\w$]*)\s*(?:\+|\|\||\?\?|\|)=\s*(.+)/

/** تعديل حاوية في مكانها: parts.append(x)، list.push(x)، sb.append(x). المعامل الملوّث يلوّث الحاوية. */
const MUTATION = /(?<![\w$.])([A-Za-z_$][\w$]*)\.(append|extend|push|unshift|add|addAll|insert|put|putAll|set|concat|update|write|writelines|setdefault)\s*\((.*)\)/

/** تعيين بمفتاح أو فهرس: d["k"] = v، xs[0] = v. */
const SUBSCRIPT_ASSIGN = /^\s*([A-Za-z_$][\w$]*)\s*\[([^\[\]]+)\]\s*=(?!=)\s*(.+)/

/** الطرف الأيمن كله استدعاء تحويل رقمي واحد (لا جزء من تعبير أكبر). */
const NUMERIC_CONVERSION: Record<string, RegExp> = {
  py: /^(?:int|float|bool|decimal\.Decimal|Decimal|uuid\.UUID)\s*\((?:[^()]|\([^()]*\))*\)$/,
  js: /^(?:Number|parseInt|parseFloat|Boolean|Math\.(?:floor|ceil|round|trunc))\s*\((?:[^()]|\([^()]*\))*\)\s*;?$/,
  go: /^strconv\.(?:Atoi|ParseInt|ParseUint|ParseFloat|ParseBool)\s*\((?:[^()]|\([^()]*\))*\)$/,
  java: /^(?:Integer|Long|Short|Byte|Double|Float|Boolean)\.(?:parse\w+|valueOf)\s*\((?:[^()]|\([^()]*\))*\)\s*;?$/
}

const word = (name: string) => new RegExp(`(?<![\\w$.])${name.replace(/\$/g, '\\$')}(?![\\w$])`)

/**
 * يعيد مسار التدفق إن كان تعبير المصرف يحمل قيمة ملوّثة.
 * sinkExpr هو جزء السطر الذي يصل إلى المصرف (الوسيط أو الطرف الأيمن).
 */
/**
 * يحذف استدعاءات المعقِّم من التعبير قبل فحص التلوث: escape(x) لا يحمل x إلى مصرف HTML.
 * المعقِّم خاص بالفئة؛ تهريب HTML لا يحمي SQL، فلا يُمرَّر إلا لفئته.
 */
export function withoutSanitizers(expr: string, sanitizer?: RegExp): string {
  if (!sanitizer) return expr
  let out = expr
  for (let guard = 0; guard < 5; guard++) {
    const next = out.replace(new RegExp(String.raw`(?:${sanitizer.source})\s*\((?:[^()]|\([^()]*\))*\)`, 'g'), '""')
    if (next === out) break
    out = next
  }
  return out
}

/** ثوابت الشروط: ثوابت الملف (حقول/وحدة) ثم محليات الدالة فوقها. */
function constantsAt(lines: string[], from: number, sinkIndex: number, family: LangFamily): ConstEnv {
  return new Map([...fileConstants(lines, family), ...literalIntegers(lines, from, Math.min(lines.length - 1, sinkIndex + 300))])
}

/** المصرف داخل فرع شرطه ثابت كاذب في دالته: لا يُنفَّذ أبداً. */
export function deadSink(lines: string[], sinkIndex: number, family: LangFamily): boolean {
  const fn = enclosingFunction(lines, sinkIndex, family)
  if (!fn) return false
  const env = constantsAt(lines, fn.index, sinkIndex, family)
  return branchFacts(lines, fn.index, sinkIndex, family, env, bodyIndentOf(lines, fn.index)).dead.has(sinkIndex)
}

export function traceFlow(lines: string[], sinkIndex: number, rawSinkExpr: string, family: LangFamily, sanitizer?: RegExp, project?: ProjectIndex): FlowStep[] | null {
  // المعقِّم يُزال أولاً، ثم يُستبدل كل استدعاء لدالة محلية بما يحمله ملخصها.
  const clean = (expr: string) => resolveLocalCalls(withoutSanitizers(expr, sanitizer), lines, family, sanitizer, traceFlow, project)
  const sinkExpr = clean(rawSinkExpr)
  const source = REQUEST_SOURCE[family]
  if (source && source.test(sinkExpr)) {
    return [
      { line: sinkIndex + 1, kind: 'source', name: (source.exec(sinkExpr)?.[0] ?? 'request').trim() },
      { line: sinkIndex + 1, kind: 'sink', name: 'sink' }
    ]
  }
  const fn = enclosingFunction(lines, sinkIndex, family)
  const tainted = new Map<string, FlowStep[]>()
  const start = fn ? fn.index : Math.max(0, sinkIndex - 60)
  if (fn) for (const name of fn.params) tainted.set(name, [{ line: fn.index + 1, kind: 'source', name }])
  const assign = ASSIGN[family]
  const bodyIndent = bodyIndentOf(lines, fn ? fn.index : null)
  const containers = new ContainerModel(family)
  // تلوث حاوية يصل إلى كل أسمائها المستعارة (b = a ثم b.put(x) يلوّث a).
  const taintContainer = (name: string, steps: FlowStep[]) => {
    for (const member of [name, ...containers.aliasesOf(name)]) if (!tainted.has(member)) tainted.set(member, steps)
  }
  // قراءة دقيقة لعنصر نظيف (vals.get(1) بعد إزالة الملوّث) تُستبدل بنص فارغ قبل فحص الانتشار.
  const reads = (expr: string) => withoutLookups(containers.cleanReads(expr), tainted)
  const carries = (expr: string) => Boolean(source?.test(expr)) || [...tainted.keys()].some((name) => word(name).test(reads(expr)))
  // حساسية المسار: الشروط الثابتة تحدد فروعاً ميتة (تُتجاهل) ومؤكدة (إسنادها يقتل التلوث).
  const env = constantsAt(lines, start, sinkIndex, family)
  const facts = branchFacts(lines, start, sinkIndex, family, env, bodyIndent)
  for (let index = start + (fn ? 1 : 0); index < sinkIndex; index++) {
    if (facts.dead.has(index)) continue
    const text = facts.statement.get(index) ?? lines[index] ?? ''
    // مستوى جسم الدالة: بالأقواس في لغاتها (البادئة قد تكذب)، وبالبادئة في Python أو بلا رأس دالة.
    const nested = fn && family !== 'py' ? facts.depth.get(index) !== 1 : indentOf(lines[index] ?? '') > bodyIndent
    const bodyLevel = facts.definite.has(index) || (!facts.inline.has(index) && !nested)
    // مستوى الكتلة لنموذج الحاويات: عمق الأقواس أو البادئة؛ فارغ لعبارة شرطية على السطر نفسه.
    const level = facts.inline.has(index) ? null : fn && family !== 'py' ? facts.depth.get(index) ?? null : indentOf(lines[index] ?? '')
    containers.observe(text, (arg) => carries(clean(arg)), bodyLevel, level)
    const subscript = SUBSCRIPT_ASSIGN.exec(text)
    if (subscript) {
      const [, container, key, rawRhs] = subscript
      const dirty = carries(clean(rawRhs))
      containers.subscriptAssigned(container, key, dirty, bodyLevel, level)
      if (dirty) taintContainer(container, [{ line: index + 1, kind: 'propagation', name: container }])
      continue
    }
    const mutation = MUTATION.exec(text)
    // md.update(x) ليست حاوية؛ الفعل الملتبس يُقبل فقط لحاوية أُنشئت في الدالة.
    if (mutation && !tainted.has(mutation[1]) && (CONTAINER_VERBS.has(mutation[2]) || containers.knows(mutation[1]))) {
      const [, container, , rawArgs] = mutation
      const args = reads(clean(rawArgs))
      const step = source?.test(args)
        ? [{ line: index + 1, kind: 'source' as const, name: (source.exec(args)?.[0] ?? 'request').trim() }]
        : [...tainted].find(([name]) => word(name).test(args))?.[1]
      if (step) {
        taintContainer(container, [...step, { line: index + 1, kind: 'propagation', name: container }])
        continue
      }
    }
    // الإسناد المركّب يُبقي التلوث القائم ويضيف تلوث الطرف الأيمن: x += y.
    const augmented = AUGMENTED.exec(text)
    if (augmented) {
      const [, target, rawRhs] = augmented
      const rhs = clean(rawRhs)
      if (tainted.has(target)) continue
      const step = source?.test(rhs)
        ? [{ line: index + 1, kind: 'source' as const, name: (source.exec(rhs)?.[0] ?? 'request').trim() }]
        : [...tainted].find(([name]) => word(name).test(rhs))?.[1]
      if (step) tainted.set(target, source?.test(rhs) ? step : [...step, { line: index + 1, kind: 'propagation', name: target }])
      continue
    }
    const match = assign?.exec(text)
    if (!match) continue
    const [, target, rawRhs] = match
    if (!target || !rawRhs) continue
    const rhs = chooseTernary(clean(rawRhs), env, family)
    containers.assigned(target, rhs, level ?? Number.MAX_SAFE_INTEGER)
    // التحويل الرقمي الكامل يقطع التلوث قبل فحص المصدر: int(request.args["id"]) عدد لا شيفرة.
    // داخل فرع لا يقطعه (N02): مسار آخر قد يترك القيمة نصاً ملوّثاً.
    if (NUMERIC_CONVERSION[family]?.test(rhs.trim().replace(/;$/, ''))) {
      if (bodyLevel) tainted.delete(target)
      continue
    }
    if (source && source.test(rhs)) {
      tainted.set(target, [{ line: index + 1, kind: 'source', name: (source.exec(rhs)?.[0] ?? 'request').trim() }])
      continue
    }
    // التحويل الرقمي الكامل يقطع التلوث: الناتج عدد لا يحمل شيفرة أو مساراً.
    const carried = reads(rhs)
    // إسناد يعتمد على قيمته السابقة يبقيها ملوّثة (N01): v = v.strip().
    if (tainted.has(target) && word(target).test(carried)) continue
    const from = [...tainted].find(([name]) => name !== target && word(name).test(carried))
    if (from) {
      tainted.set(target, [...from[1], { line: index + 1, kind: 'propagation', name: target }])
    } else if (bodyLevel) {
      // إسناد قيمة نظيفة في مستوى جسم الدالة (لا داخل فرع) يقتل التلوث السابق: x = "42".
      // داخل فرع يبقى التلوث (تحليل «قد»): مسار آخر قد يحمل القيمة الملوّثة.
      tainted.delete(target)
    }
  }
  const atSink = reads(sinkExpr)
  for (const [name, steps] of tainted) {
    if (word(name).test(atSink)) return [...steps, { line: sinkIndex + 1, kind: 'sink', name }]
  }
  return null
}

const indentOf = (line: string) => /^[ \t]*/.exec(line)![0].replace(/\t/g, '    ').length

/** مسافة البادئة لأول سطر في جسم الدالة. */
function bodyIndentOf(lines: string[], fnIndex: number | null): number {
  if (fnIndex == null) return 0
  for (let index = fnIndex + 1; index < lines.length && index < fnIndex + 20; index++) {
    if ((lines[index] ?? '').trim()) return indentOf(lines[index])
  }
  return 0
}

/**
 * البحث في كائن غير ملوّث بمفتاح ملوّث يعيد قيمة من الكائن لا من المدخل:
 * NAMES[key]، NAMES.get(key). يُستبدل التعبير بنص فارغ قبل فحص الانتشار.
 */
export function withoutLookups(expr: string, tainted: Map<string, unknown>): string {
  return expr
    .replace(/\b([A-Za-z_$][\w$]*)\s*\[[^\[\]]*\]/g, (whole, base: string) => (tainted.has(base) ? whole : '""'))
    .replace(/\b([A-Za-z_][\w]*)\.get\s*\(([^()]*)\)/g, (whole, base: string, inner: string) => (tainted.has(base) || inner.includes(',') || /^(?:request|req|r|params|query|args|form|os)$/.test(base) ? whole : '""'))
}
