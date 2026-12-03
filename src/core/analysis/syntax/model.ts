/**
 * نموذج الشيفرة المستخرج من الشجرة النحوية: دوال، استدعاءات، استيرادات.
 * مستقل عن اللغة بعد الاستخراج، فيبني عليه رسم الاستدعاءات وكاشفات المعمارية.
 */

import type { SyntaxNode } from './parser'
import { withSyntaxTree, syntaxLangOf, type SyntaxLang } from './parser'

export interface FunctionInfo {
  file: string
  name: string
  params: string[]
  startLine: number
  endLine: number
  exported: boolean
  /** الصنف الحاوي للدالة (طريقة)، أو null لدالة حرة. */
  owner?: string | null
  /** نص الجسم بلا توقيع، لكشف الوظائف الوهمية. */
  bodyText: string
}

export interface CallInfo {
  file: string
  line: number
  callee: string
  args: string[]
  /** اسم الدالة الحاوية أو null للمستوى الأعلى. */
  caller: string | null
}

export interface ImportInfo {
  file: string
  local: string
  imported: string
  source: string
}

export interface FileModel {
  file: string
  lang: SyntaxLang
  functions: FunctionInfo[]
  calls: CallInfo[]
  imports: ImportInfo[]
  exports: string[]
  lines: number
}

const FUNCTION_TYPES = new Set([
  'function_declaration', 'function_definition', 'method_definition', 'method_declaration',
  'function_item', 'generator_function_declaration', 'arrow_function', 'function_expression', 'function'
])
const CALL_TYPES = new Set(['call_expression', 'call', 'method_invocation', 'invocation_expression', 'function_call_expression', 'member_call_expression'])

function lineOf(node: SyntaxNode): number {
  return node.startPosition.row + 1
}

function functionName(node: SyntaxNode): string | null {
  const named = node.childForFieldName('name')
  if (named) return named.text
  // const f = () => {} / const f = function () {}
  const parent = node.parent
  if (parent && (parent.type === 'variable_declarator' || parent.type === 'assignment_expression')) {
    const target = parent.childForFieldName('name') ?? parent.childForFieldName('left')
    if (target) return target.text.split('.').pop() ?? null
  }
  if (parent && parent.type === 'pair') return parent.childForFieldName('key')?.text ?? null
  return null
}

function paramNames(node: SyntaxNode): string[] {
  const list = node.childForFieldName('parameters') ?? node.childForFieldName('parameter')
  if (!list) return []
  if (list.type === 'identifier') return [list.text]
  const names: string[] = []
  for (const child of list.namedChildren) {
    if (!child) continue
    const id = child.type === 'identifier' ? child : (child.childForFieldName('name') ?? child.childForFieldName('pattern') ?? child.descendantsOfType('identifier')[0])
    const text = id?.text ?? ''
    if (/^[A-Za-z_$][\w$]*$/.test(text) && text !== 'self' && text !== 'cls') names.push(text)
  }
  return names
}

function isExported(node: SyntaxNode, name: string, lang: SyntaxLang): boolean {
  if (lang === 'go') return /^[A-Z]/.test(name)
  if (lang === 'python') {
    return !name.startsWith('_') && node.parent?.type === 'module'
  }
  let current: SyntaxNode | null = node
  for (let depth = 0; current && depth < 4; depth++) {
    if (current.type === 'export_statement') return true
    // CommonJS: exports.f = function …، module.exports.f = …، module.exports = { f() {} }
    if (current.type === 'assignment_expression' && /^(?:module\.)?exports(?:\.|$)/.test(current.childForFieldName('left')?.text ?? '')) return true
    current = current.parent
  }
  return false
}

const CLASS_TYPES = new Set(['class_declaration', 'class_definition', 'class', 'abstract_class_declaration'])

/** اسم أقرب صنف يحوي العقدة دون المرور بدالة أخرى؛ null لدالة حرة. */
function ownerClass(node: SyntaxNode): string | null {
  let current = node.parent
  while (current) {
    if (CLASS_TYPES.has(current.type)) return current.childForFieldName('name')?.text ?? null
    if (FUNCTION_TYPES.has(current.type)) return null
    current = current.parent
  }
  return null
}

function enclosingFunctionName(node: SyntaxNode): string | null {
  let current = node.parent
  while (current) {
    if (FUNCTION_TYPES.has(current.type)) return functionName(current)
    current = current.parent
  }
  return null
}

function calleeName(node: SyntaxNode): string {
  // Java: method_invocation يحمل المستقبِل في الحقل object (this.repo.save، helper.run).
  if (node.type === 'method_invocation') {
    const object = node.childForFieldName('object')?.text
    const name = node.childForFieldName('name')?.text ?? ''
    return (object ? `${object}.${name}` : name).replace(/\s+/g, '')
  }
  const fn = node.childForFieldName('function') ?? node.childForFieldName('name') ?? node.namedChildren[0]
  return (fn?.text ?? '').replace(/\s+/g, '')
}

function callArgs(node: SyntaxNode): string[] {
  const args = node.childForFieldName('arguments')
  return args ? args.namedChildren.filter((child): child is SyntaxNode => Boolean(child)).map((child) => child.text) : []
}

function collectImports(root: SyntaxNode, file: string, lang: SyntaxLang): ImportInfo[] {
  const out: ImportInfo[] = []
  if (lang === 'javascript' || lang === 'typescript' || lang === 'tsx') {
    for (const stmt of root.descendantsOfType('import_statement')) {
      if (!stmt) continue
      const source = stmt.childForFieldName('source')?.text.replace(/^['"`]|['"`]$/g, '') ?? ''
      for (const spec of stmt.descendantsOfType('import_specifier')) {
        if (!spec) continue
        const imported = spec.childForFieldName('name')?.text ?? ''
        const local = spec.childForFieldName('alias')?.text ?? imported
        if (imported) out.push({ file, local, imported, source })
      }
      for (const ns of stmt.descendantsOfType('namespace_import')) {
        const id = ns?.descendantsOfType('identifier')[0]?.text
        if (id) out.push({ file, local: id, imported: '*', source })
      }
    }
    // CommonJS: const store = require('./store') ← نطاق كامل؛ const { a, b: c } = require('./x') ← أسماء.
    for (const decl of root.descendantsOfType('variable_declarator')) {
      const value = decl?.childForFieldName('value')
      const call = /^require\s*\(\s*['"`]([^'"`]+)['"`]\s*\)$/.exec(value?.text ?? '')
      const target = decl?.childForFieldName('name')
      if (!call || !target) continue
      if (target.type === 'identifier') out.push({ file, local: target.text, imported: '*', source: call[1] })
      else if (target.type === 'object_pattern') {
        for (const part of target.namedChildren) {
          if (!part) continue
          if (part.type === 'shorthand_property_identifier_pattern') out.push({ file, local: part.text, imported: part.text, source: call[1] })
          else if (part.type === 'pair_pattern') {
            const key = part.childForFieldName('key')?.text
            const val = part.childForFieldName('value')?.text
            if (key && val) out.push({ file, local: val, imported: key, source: call[1] })
          }
        }
      }
    }
  }
  if (lang === 'python') {
    for (const stmt of root.descendantsOfType('import_from_statement')) {
      if (!stmt) continue
      const source = stmt.childForFieldName('module_name')?.text ?? ''
      for (const name of stmt.childrenForFieldName('name')) {
        if (!name) continue
        const imported = name.type === 'aliased_import' ? (name.childForFieldName('name')?.text ?? '') : name.text
        const local = name.type === 'aliased_import' ? (name.childForFieldName('alias')?.text ?? imported) : imported
        if (imported) out.push({ file, local, imported, source })
      }
    }
  }
  return out
}

/** يبني نموذج ملف واحد، أو null إن لم تتوفر قواعد للغته. */
export async function buildFileModel(file: string, text: string): Promise<FileModel | null> {
  const lang = syntaxLangOf(file)
  if (!lang) return null
  return withSyntaxTree(file, text, (root) => modelFromTree(file, text, lang, root))
}

/** يستخرج القيم النصية فقط؛ لا عقدة تبقى بعد تحرير الشجرة. */
function modelFromTree(file: string, text: string, lang: SyntaxLang, root: SyntaxNode): FileModel {
  const functions: FunctionInfo[] = []
  const calls: CallInfo[] = []
  const stack: SyntaxNode[] = [root]
  while (stack.length) {
    const node = stack.pop()!
    if (FUNCTION_TYPES.has(node.type)) {
      const name = functionName(node)
      if (name) {
        const body = node.childForFieldName('body')
        functions.push({
          file, name, params: paramNames(node), startLine: lineOf(node), endLine: node.endPosition.row + 1,
          exported: isExported(node, name, lang), owner: ownerClass(node), bodyText: body?.text ?? ''
        })
      }
    } else if (CALL_TYPES.has(node.type)) {
      const callee = calleeName(node)
      if (callee) calls.push({ file, line: lineOf(node), callee, args: callArgs(node), caller: enclosingFunctionName(node) })
    }
    for (let index = node.namedChildCount - 1; index >= 0; index--) {
      const child = node.namedChild(index)
      if (child) stack.push(child)
    }
  }
  // CommonJS: module.exports = { run, other: helper } يصدّر الدوال المعرّفة بأسمائها (N09).
  for (const assign of root.descendantsOfType('assignment_expression')) {
    if (!assign || !/^(?:module\.)?exports$/.test(assign.childForFieldName('left')?.text ?? '')) continue
    const right = assign.childForFieldName('right')
    if (right?.type !== 'object') continue
    for (const part of right.namedChildren) {
      const name = part?.type === 'shorthand_property_identifier' ? part.text : part?.type === 'pair' ? part.childForFieldName('value')?.text : null
      for (const fn of functions) if (name && fn.name === name) fn.exported = true
    }
  }
  const exports = functions.filter((item) => item.exported).map((item) => item.name)
  for (const stmt of root.descendantsOfType('export_statement')) {
    for (const spec of stmt?.descendantsOfType('export_specifier') ?? []) {
      const name = spec?.childForFieldName('name')?.text
      if (name && !exports.includes(name)) exports.push(name)
    }
  }
  return { file, lang, functions, calls, imports: collectImports(root, file, lang), exports, lines: text.split('\n').length }
}
