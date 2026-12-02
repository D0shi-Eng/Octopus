/**
 * تدفق البيانات بين الدوال والملفات: ملخص لكل دالة (أي وسيط يصل إلى مصرف)، ثم نشر عبر مواقع الاستدعاء.
 * الناتج لكل مصرف: هل يصله مدخل طلب حقيقي، أم وسيط فقط، أم أن كل مستدعيه يمررون ثوابت.
 */

import type { FlowStepView } from '../domain/verification'
import { familyOf, stripComments } from './lexer'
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

/** يحل اسم المستدعى إلى دالة معروفة، أو null. */
export function resolveCall(call: CallInfo, models: Map<string, FileModel>, byName: Map<string, FunctionInfo[]>, files: Set<string>): FunctionInfo | null {
  const model = models.get(call.file)
  if (!model) return null
  const parts = call.callee.split('.')
  const name = parts[parts.length - 1]
  const head = parts.length > 1 ? parts[0] : null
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

  const calls = models.flatMap((model) => model.calls.map((call) => ({ call, target: resolveCall(call, byFile, byName, files) })))
  const constantOnly = new Map<string, { calls: number; constant: number }>()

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
            if (CONSTANT.test(arg)) tally.constant++
            constantOnly.set(summary.sinkKey, tally)
          }
          if (CONSTANT.test(arg)) continue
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
