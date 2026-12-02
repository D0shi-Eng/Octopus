/**
 * كاشفات بنيوية مبنية على نموذج الشيفرة (Tree-sitter): كل نتيجة تحمل دليلها الرقمي أو النصي.
 * الطول وحده لا يُعد عيباً: الملف الضخم يُذكر مع مقاييسه كملاحظة صيانة، لا كثغرة.
 */

import type { FileModel, FunctionInfo } from '../analysis/syntax/model'

export type ArchKind =
  | 'god-file' | 'long-function' | 'dead-export' | 'phantom-function'
  | 'broken-import' | 'missing-wiring' | 'import-cycle'

export interface ArchIssue {
  kind: ArchKind
  file: string
  line: number
  title: string
  evidence: string
}

export const LIMITS = { fileLines: 800, fileFunctions: 40, functionLines: 120 }

const ENTRY = /(^|\/)(main|index|app|server|cli|preload|boot|setup|manage|__main__|conftest)\.[a-z]+$|(^|\/)(bin|scripts|migrations)\//i
const TEST = /(^|\/)(tests?|__tests__|spec|e2e|bench|examples?)\/|\.(test|spec|bench)\.[a-z]+$/i

/** جسم فارغ أو «غير منفّذ» فقط. */
export function isPhantomBody(body: string): boolean {
  const inner = body.replace(/^\s*[{:]?/, '').replace(/[}]?\s*$/, '')
    .replace(/\/\/[^\n]*|\/\*[\s\S]*?\*\/|#[^\n]*/g, '')
    .replace(/(['"`])[^'"`]*\1\s*$/, (m) => (m.length < 80 ? m : ''))
    .trim()
  if (inner === '' || inner === 'pass' || inner === '...') return true
  return /^(?:throw\s+new\s+Error\s*\(\s*(['"`])(?:not\s*implemented|todo|tbd|stub)[^'"`]*\1\s*\);?|raise\s+NotImplementedError(?:\([^)]*\))?|panic\(\s*"(?:not implemented|todo)[^"]*"\s*\)|return\s*;?|return\s+(?:null|None|undefined|\{\}|\[\])\s*;?)$/i.test(inner)
}

function relativeResolve(from: string, source: string, files: Set<string>): string | null | undefined {
  if (!source.startsWith('.')) return undefined
  const dir = from.includes('/') ? from.slice(0, from.lastIndexOf('/')) : ''
  const stack: string[] = []
  for (const part of [...(dir ? dir.split('/') : []), ...source.split('/')]) {
    if (part === '.' || part === '') continue
    if (part === '..') stack.pop()
    else stack.push(part)
  }
  const base = stack.join('/')
  const stem = base.replace(/\.(m|c)?js$/, '')
  const candidates = [base, ...['.ts', '.tsx', '.js', '.mjs', '.cjs', '.jsx', '.json', '/index.ts', '/index.js'].map((ext) => `${stem}${ext}`)]
  return candidates.find((item) => files.has(item)) ?? null
}

export function detectArchitecture(models: FileModel[], texts: Map<string, string>, allFiles: string[]): ArchIssue[] {
  const issues: ArchIssue[] = []
  const files = new Set(allFiles)
  const production = models.filter((model) => !TEST.test(model.file))

  // 1) ملفات ضخمة ودوال طويلة: مقاييس صريحة.
  for (const model of production) {
    if (model.lines > LIMITS.fileLines || model.functions.length > LIMITS.fileFunctions) {
      issues.push({ kind: 'god-file', file: model.file, line: 1, title: 'Oversized module', evidence: `${model.lines} lines, ${model.functions.length} functions, ${model.exports.length} exports (limits ${LIMITS.fileLines} lines / ${LIMITS.fileFunctions} functions).` })
    }
    for (const fn of model.functions) {
      const length = fn.endLine - fn.startLine + 1
      if (length > LIMITS.functionLines) issues.push({ kind: 'long-function', file: model.file, line: fn.startLine, title: `Long function ${fn.name}`, evidence: `${length} lines (limit ${LIMITS.functionLines}).` })
    }
  }

  // 2) تصدير لا يستورده ولا يستدعيه أحد، ولا يُذكر نصاً في أي ملف آخر.
  const usedNames = new Set<string>()
  for (const model of models) {
    for (const item of model.imports) usedNames.add(item.imported)
    for (const call of model.calls) usedNames.add(call.callee.split('.').pop() ?? call.callee)
  }
  for (const model of production) {
    if (ENTRY.test(model.file)) continue
    for (const name of model.exports) {
      if (usedNames.has(name)) continue
      const mentioned = [...texts.entries()].some(([file, text]) => file !== model.file && new RegExp(`\\b${name}\\b`).test(text))
      if (mentioned) continue
      const fn = model.functions.find((item) => item.name === name)
      issues.push({ kind: 'dead-export', file: model.file, line: fn?.startLine ?? 1, title: `Unused export ${name}`, evidence: `No import, call or mention of ${name} in any other project file.` })
    }
  }

  // 3) دالة وهمية: جسمها فارغ أو «غير منفّذ» بينما يستدعيها كود آخر أو تُصدَّر.
  const called = new Map<string, number>()
  for (const model of models) for (const call of model.calls) {
    const name = call.callee.split('.').pop() ?? call.callee
    called.set(name, (called.get(name) ?? 0) + 1)
  }
  for (const model of production) {
    for (const fn of model.functions) {
      if (!fn.bodyText || !isPhantomBody(fn.bodyText)) continue
      const calls = called.get(fn.name) ?? 0
      if (calls === 0 && !fn.exported) continue
      if (/^(?:noop|_?noop\w*|constructor|__init__|toString)$/i.test(fn.name)) continue
      issues.push({ kind: 'phantom-function', file: model.file, line: fn.startLine, title: `Phantom implementation ${fn.name}`, evidence: `Body is empty or a not-implemented stub; called ${calls} time(s)${fn.exported ? ', exported' : ''}.` })
    }
  }

  // 4) استيراد نسبي لا يشير إلى ملف موجود.
  for (const model of models) {
    for (const item of model.imports) {
      const target = relativeResolve(model.file, item.source, files)
      if (target === null) {
        const line = (texts.get(model.file) ?? '').split('\n').findIndex((row) => row.includes(item.source)) + 1
        issues.push({ kind: 'broken-import', file: model.file, line: line || 1, title: `Broken import ${item.source}`, evidence: `No file resolves ${item.source} from ${model.file}.` })
      }
    }
  }

  issues.push(...ipcWiring(texts))
  issues.push(...importCycles(models, files))
  return dedupe(issues)
}

/** قنوات IPC: استدعاء بلا معالج، أو معالج بلا مستدعٍ. */
function ipcWiring(texts: Map<string, string>): ArchIssue[] {
  const invoked = new Map<string, { file: string; line: number }>()
  const handled = new Map<string, { file: string; line: number }>()
  for (const [file, text] of texts) {
    if (TEST.test(file)) continue
    text.split('\n').forEach((row, index) => {
      for (const match of row.matchAll(/ipcRenderer\.(?:invoke|send|sendSync)\(\s*['"`]([\w:.-]+)['"`]/g)) invoked.set(match[1], { file, line: index + 1 })
      for (const match of row.matchAll(/(?:ipcMain\.(?:handle|on|once|handleOnce)|\bhandle)\(\s*['"`]([\w:.-]+)['"`]/g)) handled.set(match[1], { file, line: index + 1 })
    })
  }
  if (invoked.size === 0 || handled.size === 0) return []
  const out: ArchIssue[] = []
  for (const [channel, at] of invoked) if (!handled.has(channel)) out.push({ kind: 'missing-wiring', ...at, title: `IPC channel ${channel} has no handler`, evidence: `The renderer calls ${channel}; no ipcMain handler registers it.` })
  for (const [channel, at] of handled) if (!invoked.has(channel)) out.push({ kind: 'missing-wiring', ...at, title: `IPC handler ${channel} is never called`, evidence: `Main registers ${channel}; no renderer code invokes it.` })
  return out
}

/** دورات الاستيراد النسبي (Tarjan). */
function importCycles(models: FileModel[], files: Set<string>): ArchIssue[] {
  const edges = new Map<string, string[]>()
  for (const model of models) {
    const targets = model.imports.map((item) => relativeResolve(model.file, item.source, files)).filter((item): item is string => typeof item === 'string')
    edges.set(model.file, [...new Set(targets)])
  }
  let counter = 0
  const index = new Map<string, number>()
  const low = new Map<string, number>()
  const stack: string[] = []
  const onStack = new Set<string>()
  const cycles: string[][] = []
  const visit = (node: string) => {
    index.set(node, counter)
    low.set(node, counter++)
    stack.push(node)
    onStack.add(node)
    for (const next of edges.get(node) ?? []) {
      if (!index.has(next)) {
        visit(next)
        low.set(node, Math.min(low.get(node)!, low.get(next)!))
      } else if (onStack.has(next)) low.set(node, Math.min(low.get(node)!, index.get(next)!))
    }
    if (low.get(node) === index.get(node)) {
      const component: string[] = []
      let item: string | undefined
      do {
        item = stack.pop()
        if (item) {
          onStack.delete(item)
          component.push(item)
        }
      } while (item && item !== node)
      if (component.length > 1) cycles.push(component.sort())
    }
  }
  for (const node of edges.keys()) if (!index.has(node)) visit(node)
  return cycles.map((cycle) => ({ kind: 'import-cycle' as const, file: cycle[0], line: 1, title: 'Import cycle', evidence: `Modules import each other: ${cycle.join(' → ')}.` }))
}

function dedupe(issues: ArchIssue[]): ArchIssue[] {
  const seen = new Set<string>()
  return issues.filter((item) => {
    const id = `${item.kind}:${item.file}:${item.line}:${item.title}`
    if (seen.has(id)) return false
    seen.add(id)
    return true
  })
}

export type { FunctionInfo }
