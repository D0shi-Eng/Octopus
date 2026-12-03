/**
 * تدفق البيانات بين الدوال والملفات: ملخص لكل دالة (أي وسيط يصل إلى مصرف)، ثم نشر عبر مواقع الاستدعاء.
 * الناتج لكل مصرف: هل يصله مدخل طلب حقيقي، أم وسيط فقط، أم أن كل مستدعيه يمررون ثوابت.
 */

import type { FlowStepView } from '../domain/verification'
import { constantOnlyProof } from './constant-proof'
import { familyOf, stripComments } from './lexer'
import { heritageIndex, receiverType, typeImport } from './receiver-types'
import type { SemanticFinding } from './semantic'
import type { CallInfo, FileModel, FunctionInfo } from './syntax/model'
import { traceFlow } from './taint'

export type Reach = 'request' | 'parameter' | 'constant-only'

export interface SinkReach {
  origin: Reach
  trace: FlowStepView[]
  detail: string
  /** للأصل parameter: هل الدالة مصدّرة (واجهة عامة يصلها مستدعٍ خارجي)؟ */
  exported?: boolean
}

interface Summary {
  cls: string
  sinkKey: string
  trace: FlowStepView[]
}

const key = (file: string, line: number, cls: string) => `${file}:${line}:${cls}`
const CONSTANT = /^\s*(?:(['"`])[^'"`$]*\1|-?\d+(?:\.\d+)?|true|false|null|None|nil|undefined)\s*$/

function resolveModule(fromFile: string, source: string, files: Set<string>): string | null {
  const dir = fromFile.includes('/') ? fromFile.slice(0, fromFile.lastIndexOf('/')) : ''
  const candidates: string[] = []
  if (source.startsWith('.')) {
    const parts = [...(dir ? dir.split('/') : []), ...source.split('/')]
    const stack: string[] = []
    for (const part of parts) {
      if (part === '.' || part === '') continue
      if (part === '..') stack.pop()
      else stack.push(part)
    }
    const base = stack.join('/').replace(/\.(m|c)?js$/, '')
    for (const ext of ['.ts', '.tsx', '.js', '.mjs', '.cjs', '.jsx', '/index.ts', '/index.js']) candidates.push(`${base}${ext}`)
    candidates.push(stack.join('/'))
  } else {
    // بايثون: app.repo → app/repo.py
    const base = source.replace(/^\.+/, '').replace(/\./g, '/')
    candidates.push(`${base}.py`, `${dir ? `${dir}/` : ''}${base}.py`, `${base}/__init__.py`)
  }
  return candidates.find((item) => files.has(item)) ?? null
}

/** نصوص الملفات لحل أنواع المستقبِلات. */
export type TextOf = (file: string) => string | undefined

/**
 * فهارس تُبنى مرة واحدة لكل تحليل (مراجعة Codex R10): الطرق حسب (الصنف، الاسم)، والتنفيذات حسب الأساس.
 * بدونها لا تُحل استدعاءات الكائنات (السلوك السابق).
 */
export interface ReceiverContext {
  textOf: TextOf
  methods: Map<string, FunctionInfo[]>
  implementations: Map<string, string[]>
  /** تخطيط كل ملف ونطاق كل حقل، يُحسبان مرة واحدة. */
  layouts: Map<string, FileLayout>
  fieldScopes: Map<string, string>
}

export function receiverContext(models: Map<string, FileModel>, textOf: TextOf): ReceiverContext {
  const methods = new Map<string, FunctionInfo[]>()
  for (const model of models.values()) for (const fn of model.functions) {
    if (!fn.owner) continue
    const k = `${fn.owner}\u0000${fn.name}`
    methods.set(k, [...(methods.get(k) ?? []), fn])
  }
  return { textOf, methods, layouts: new Map(), fieldScopes: new Map(), implementations: heritageIndex([...models.keys()].map((file) => textOf(file) ?? '')) }
}

/** يحل اسم المستدعى إلى دالة معروفة، أو null. */
export function resolveCall(call: CallInfo, models: Map<string, FileModel>, byName: Map<string, FunctionInfo[]>, files: Set<string>, ctx?: ReceiverContext): FunctionInfo | null {
  const model = models.get(call.file)
  if (!model) return null
  const parts = call.callee.split('.')
  const name = parts[parts.length - 1]
  const head = parts.length > 1 ? parts[0] : null
  // this.m(x) / self.m(x): طريقة في صنف المستدعي نفسه.
  if ((head === 'this' || head === 'self') && parts.length === 2) {
    const caller = model.functions.find((fn) => fn.name === call.caller && fn.startLine <= call.line && fn.endLine >= call.line)
    const local = model.functions.filter((fn) => fn.name === name && (caller?.owner == null || fn.owner === caller.owner))
    return local.length === 1 ? local[0] : null
  }
  // كائن مُنمَّط (حقل محقون، معامل، new X()): طريقة الصنف أو تنفيذه الوحيد في المشروع.
  if (head && ctx) {
    const method = methodOfReceiver(parts.slice(0, -1).join('.'), name, call, models, ctx)
    if (method) return method
  }
  if (!head) {
    const local = model.functions.find((fn) => fn.name === name)
    if (local) return local
    const imported = model.imports.find((item) => item.local === name)
    if (imported) {
      const target = resolveModule(call.file, imported.source, files)
      return target ? models.get(target)?.functions.find((fn) => fn.name === imported.imported && fn.exported) ?? null : null
    }
    if (model.lang === 'go') {
      const dir = call.file.slice(0, call.file.lastIndexOf('/') + 1)
      return (byName.get(name) ?? []).find((fn) => fn.file.startsWith(dir) && !fn.file.slice(dir.length).includes('/')) ?? null
    }
    return null
  }
  const namespace = model.imports.find((item) => item.local === head && (item.imported === '*' || model.lang === 'python'))
  if (namespace) {
    const target = resolveModule(call.file, namespace.imported === '*' ? namespace.source : `${namespace.source}.${namespace.imported}`, files)
      ?? resolveModule(call.file, namespace.source, files)
    return target ? models.get(target)?.functions.find((fn) => fn.name === name) ?? null : null
  }
  if (model.lang === 'go') {
    const matches = (byName.get(name) ?? []).filter((fn) => fn.exported && fn.file.split('/').slice(-2, -1)[0] === head)
    return matches.length === 1 ? matches[0] : null
  }
  return null
}

/** طريقة name في صنف المستقبِل، أو في التنفيذ الوحيد لواجهته؛ null إن لم تُحدَّد بلا لبس. */
function methodOfReceiver(receiver: string, name: string, call: CallInfo, models: Map<string, FileModel>, ctx: ReceiverContext): FunctionInfo | null {
  const scope = receiverScope(receiver, call, models, ctx)
  const type = scope ? receiverType(scope, receiver) : null
  if (!type) return null
  // ربط اسم النوع في هذا الملف (T4): مستعار ← لا يُحل؛ مستورد ← ملف الصنف يجب أن يطابق المسار؛
  // غير مستورد ← في Java الحزمة نفسها مقبولة، وفي غيرها يجب أن يُعرَّف الصنف في الملف نفسه.
  const binding = typeImport(ctx.textOf(call.file) ?? '', type)
  if (binding?.aliased) return null
  const lang = models.get(call.file)?.lang
  const allowed = (fn: FunctionInfo) => {
    const path = fn.file.replace(/\.[^./]+$/, '')
    if (binding) return path === binding.path || path.endsWith(`/${binding.path}`) || path.endsWith(`/${binding.path}/index`) || path.endsWith(`/${binding.path}/__init__`)
    return lang === 'java' || fn.file === call.file
  }
  const direct = (ctx.methods.get(`${type}\u0000${name}`) ?? []).filter(allowed)
  if (direct.length === 1) return direct[0]
  if (direct.length > 1) return null
  const impls = ctx.implementations.get(type) ?? []
  const candidates = impls.length === 1 ? ctx.methods.get(`${impls[0]}\u0000${name}`) ?? [] : []
  return candidates.length === 1 ? candidates[0] : null
}

/**
 * النص الذي يُستنتج منه نوع المستقبِل (مراجعة Codex R7): this.x/self.x ← الملف (حقول الصنف ومُنشئه)؛
 * اسم مربوط في دالة الاستدعاء (معامل أو متغير محلي) ← نص تلك الدالة وحدها؛ غير ذلك ← ما هو خارج كل
 * الدوال (حقول الصنف وثوابت الوحدة)، فلا يتسرّب نوع من دالة أخرى.
 */
function receiverScope(receiver: string, call: CallInfo, models: Map<string, FileModel>, ctx: ReceiverContext): string | null {
  const layout = fileLayout(call.file, models, ctx)
  if (!layout) return null
  const field = /^(?:this|self)\s*\.\s*([A-Za-z_$][\w$]*)$/.exec(receiver)?.[1]
  if (field) {
    // حقل الصنف: إعلانه خارج الدوال، وإسنادات this.x/self.x صراحةً، ومعاملات TS الخاصة في المُنشئ —
    // لا متغيرات محلية بالاسم نفسه في دوال أخرى (مراجعة Codex S9).
    const k = `${call.file}\u0000${field}`
    const known = ctx.fieldScopes.get(k)
    if (known != null) return known
    const pattern = new RegExp(String.raw`\b(?:this|self)\s*\.\s*${field.replace(/\$/g, '\\$')}\s*=(?!=)|\b(?:private|public|protected|readonly)\s+${field.replace(/\$/g, '\\$')}\b`)
    const scope = [layout.outside, ...layout.lines.filter((line) => pattern.test(line))].join('\n')
    ctx.fieldScopes.set(k, scope)
    return scope
  }
  if (!/^[A-Za-z_$][\w$]*$/.test(receiver)) return null
  const caller = layout.innermost[call.line] ?? null
  const n = receiver.replace(/\$/g, '\\$')
  if (caller) {
    const body = layout.lines.slice(caller.startLine - 1, caller.endLine).join('\n')
    const bound = caller.params.includes(receiver) || new RegExp(String.raw`(?<![\w$.])${n}\s*(?::[^=\n]*)?=(?!=)|[\w>\]]\s+${n}\s*[;=,):]|\b(?:const|let|var)\s+${n}\b`).test(body)
    if (bound) return body
  }
  return layout.outside
}

interface FileLayout {
  lines: string[]
  /** نص ما خارج كل الدوال (حقول الأصناف وثوابت الوحدة). */
  outside: string
  /** أصغر دالة تحوي كل سطر (1-based). */
  innermost: Array<FunctionInfo | undefined>
}

/** تخطيط الملف يُحسب مرة واحدة لكل تحليل (مراجعة Codex S11). */
function fileLayout(file: string, models: Map<string, FileModel>, ctx: ReceiverContext): FileLayout | null {
  const cached = ctx.layouts.get(file)
  if (cached) return cached
  const text = ctx.textOf(file)
  if (text == null) return null
  const lines = text.split('\n')
  const innermost: Array<FunctionInfo | undefined> = new Array(lines.length + 2)
  const functions = [...(models.get(file)?.functions ?? [])].sort((a, b) => (b.endLine - b.startLine) - (a.endLine - a.startLine))
  // من الأكبر إلى الأصغر: الأصغر يكتب أخيراً فيبقى الأعمق.
  for (const fn of functions) for (let line = fn.startLine; line <= fn.endLine && line <= lines.length; line++) innermost[line] = fn
  const outside = lines.filter((_, index) => !innermost[index + 1]).join('\n')
  const layout = { lines, outside, innermost }
  ctx.layouts.set(file, layout)
  return layout
}

/**
 * Callbacks: apply(data, handler) حيث apply(v, fn) تستدعي fn(v) ← استدعاء مُركَّب handler(v) داخل apply،
 * فتنتقل ملخصات handler إلى معاملات apply ثم إلى مستدعيها. يُقبل وسيط اسمٌ يُحل إلى دالة معروفة فقط.
 */
function callbackCalls(direct: Array<{ call: CallInfo; target: FunctionInfo | null }>, models: Map<string, FileModel>, byName: Map<string, FunctionInfo[]>, files: Set<string>, ctx: ReceiverContext): Array<{ call: CallInfo; target: FunctionInfo | null }> {
  const out: Array<{ call: CallInfo; target: FunctionInfo | null }> = []
  for (const { call, target } of direct) {
    if (!target) continue
    call.args.forEach((arg, index) => {
      const param = target.params[index]
      if (!param || !/^[A-Za-z_$][\w$.]*$/.test(arg)) return
      // معامل يُعاد إسناده داخل الدالة لا يُعرف أنه ما زال الـ callback المُمرَّر (مراجعة Codex R8).
      const p = param.replace(/\$/g, '\\$')
      // وكذلك هدف حلقة أو with/except/case أو := (مراجعة Codex S10).
      if (new RegExp(String.raw`(?<![\w$.])${p}\s*(?:[-+*/%|&^]|\?\?|\|\||&&)?=(?![=>])|(?<![\w$.])${p}\s*:=|\bfor\b[^\n]*(?<![\w$.])${p}(?![\w$])[^\n]*\b(?:in|of)\b|\bas\s+${p}\b|^\s*case\b[^\n]*\b${p}\b|\b(?:const|let|var)\s+${p}\b`, 'm').test(target.bodyText)) return
      const callback = resolveCall({ ...call, callee: arg, args: [] }, models, byName, files, ctx)
      if (!callback || callback === target) return
      // الحافة تُثبَّت في موقع الاستدعاء الخارجي بوسائطه هو (مراجعة Codex T3): وسيط fn(v) الداخلي يُستبدل
      // بالوسيط المقابل لـ v في هذا الاستدعاء، فلا يُدمج ملخص الـ callback في ملخص الدالة الوسيطة فيُطبَّق
      // على استدعاء آخر مرّر callback مختلفاً. وسيط داخلي ليس معاملاً للدالة الوسيطة لا يُعرف فيُسقط الحافة.
      for (const inner of models.get(target.file)?.calls ?? []) {
        if (inner.callee !== param || inner.line < target.startLine || inner.line > target.endLine) continue
        const mapped = inner.args.map((value) => {
          const position = target.params.indexOf(value.trim())
          return position >= 0 ? call.args[position] : undefined
        })
        if (mapped.some((value) => value == null)) continue
        out.push({ call: { ...call, callee: arg, args: mapped as string[] }, target: callback })
      }
    })
  }
  return out
}

function enclosing(models: Map<string, FileModel>, file: string, line: number): FunctionInfo | null {
  const fns = models.get(file)?.functions.filter((fn) => fn.startLine <= line && fn.endLine >= line) ?? []
  return fns.sort((a, b) => (a.endLine - a.startLine) - (b.endLine - b.startLine))[0] ?? null
}

export function analyzeReach(models: FileModel[], semantic: SemanticFinding[], texts: Map<string, string>): Map<string, SinkReach> {
  const byFile = new Map(models.map((model) => [model.file, model]))
  const byName = new Map<string, FunctionInfo[]>()
  for (const model of models) for (const fn of model.functions) byName.set(fn.name, [...(byName.get(fn.name) ?? []), fn])
  const files = new Set(models.map((model) => model.file))
  const code = new Map<string, string[]>()
  const linesOf = (file: string) => {
    if (!code.has(file)) code.set(file, stripComments(texts.get(file) ?? '', familyOf(file)))
    return code.get(file)!
  }

  // دالة تُمرَّر قيمةً (socket.on('message', handle)، app.get('/', handler)) نقطة دخول محتملة لا دالة داخلية (N09).
  const passedAsValue = new Set(models.flatMap((model) => model.calls).flatMap((call) => call.args).filter((arg) => /^[A-Za-z_$][\w$]*$/.test(arg)))
  const entry = (fn: FunctionInfo) => fn.exported || passedAsValue.has(fn.name)

  const result = new Map<string, SinkReach>()
  // ملخص: دالة → فهرس وسيط → مصارف يصلها.
  const summaries = new Map<FunctionInfo, Map<number, Summary[]>>()
  const addSummary = (fn: FunctionInfo, index: number, summary: Summary): boolean => {
    const map = summaries.get(fn) ?? new Map<number, Summary[]>()
    summaries.set(fn, map)
    const list = map.get(index) ?? []
    if (list.some((item) => item.sinkKey === summary.sinkKey)) return false
    list.push(summary)
    map.set(index, list)
    return true
  }

  for (const sink of semantic) {
    if (sink.literal || !sink.flow) continue
    const sinkKey = key(sink.file, sink.line, sink.cls)
    const steps: FlowStepView[] = sink.flow.map((step) => ({ ...step, file: step.file ?? sink.file }))
    const fn = enclosing(byFile, sink.file, sink.line)
    const source = sink.flow[0]
    const paramIndex = fn ? fn.params.indexOf(source.name) : -1
    if (!fn || paramIndex < 0) {
      result.set(sinkKey, { origin: 'request', trace: steps, detail: `Untrusted request value ${source.name} reaches the sink in the same function.` })
      continue
    }
    result.set(sinkKey, { origin: 'parameter', trace: steps, exported: entry(fn), detail: `Parameter ${source.name} of ${fn.name} reaches the sink; no caller with request data was found.` })
    addSummary(fn, paramIndex, { cls: sink.cls, sinkKey, trace: steps })
  }

  const ctx = receiverContext(byFile, (file) => texts.get(file))
  const direct = models.flatMap((model) => model.calls.map((call) => ({ call, target: resolveCall(call, byFile, byName, files, ctx) })))
  const calls = [...direct, ...callbackCalls(direct, byFile, byName, files, ctx)]
  const constantOnly = new Map<string, { calls: number; constant: number }>()
  // وسيط ثابت: قيمة حرفية، أو اسم محلي ثبت أن كل كتاباته في دالة المستدعي حرفية (برهان الثوابت).
  const constantArg = (call: CallInfo, arg: string) => CONSTANT.test(arg) ||
    (/^[A-Za-z_$][\w$]*$/.test(arg) && constantOnlyProof(linesOf(call.file), call.line - 1, arg, familyOf(call.file)) != null)

  for (let round = 0; round < 6; round++) {
    let changed = false
    for (const { call, target } of calls) {
      const params = target ? summaries.get(target) : undefined
      if (!target || !params) continue
      for (const [index, sinks] of params) {
        const arg = call.args[index]
        if (arg == null) continue
        for (const summary of sinks) {
          const tally = constantOnly.get(summary.sinkKey) ?? { calls: 0, constant: 0 }
          if (round === 0) {
            tally.calls++
            if (constantArg(call, arg)) tally.constant++
            constantOnly.set(summary.sinkKey, tally)
          }
          if (constantArg(call, arg)) continue
          const callStep: FlowStepView = { line: call.line, kind: 'propagation', name: `${call.callee}(${arg.slice(0, 40)})`, file: call.file }
          const lines = linesOf(call.file)
          const flow = traceFlow(lines, call.line - 1, arg, familyOf(call.file))
          const caller = enclosing(byFile, call.file, call.line)
          const origin = flow?.[0]
          if (origin && origin.kind === 'source' && !(caller?.params.includes(origin.name))) {
            const trace = [{ ...origin, file: call.file }, callStep, ...summary.trace]
            const current = result.get(summary.sinkKey)
            if (current?.origin !== 'request') {
              result.set(summary.sinkKey, { origin: 'request', trace, detail: `Request value ${origin.name} in ${call.file}:${origin.line} flows through ${call.callee}() to the sink.` })
              changed = true
            }
          } else if (origin && caller) {
            const index2 = caller.params.indexOf(origin.name)
            if (index2 >= 0 && addSummary(caller, index2, { cls: summary.cls, sinkKey: summary.sinkKey, trace: [callStep, ...summary.trace] })) changed = true
          }
        }
      }
    }
    if (!changed) break
  }

  // دالة غير مصدّرة وكل مستدعيها يمررون ثوابت: المصرف لا يصله مدخل خارجي.
  for (const [sinkKey, tally] of constantOnly) {
    const reach = result.get(sinkKey)
    if (!reach || reach.origin !== 'parameter' || tally.calls === 0 || tally.constant !== tally.calls) continue
    const [file, line] = sinkKey.split(':')
    const fn = enclosing(byFile, file, Number(line))
    if (fn && !entry(fn)) {
      result.set(sinkKey, { origin: 'constant-only', trace: reach.trace, detail: `${fn.name} is not exported and all ${tally.calls} call site(s) pass constants.` })
    }
  }
  return result
}
