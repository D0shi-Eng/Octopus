/**
 * تحميل محلل Tree-sitter (WASM) عند الحاجة فقط، مرة واحدة لكل لغة.
 * القواعد من حزمة @vscode/tree-sitter-wasm (MIT). غيابها لا يوقف الفحص: يُرجع null ويعود المحلل المعجمي.
 */

import { createRequire } from 'node:module'
import path from 'node:path'

const require = createRequire(import.meta.url)

export type SyntaxLang = 'javascript' | 'typescript' | 'tsx' | 'python' | 'go' | 'java' | 'c-sharp' | 'php' | 'ruby' | 'rust'

const EXT: Record<string, SyntaxLang> = {
  js: 'javascript', mjs: 'javascript', cjs: 'javascript', jsx: 'javascript',
  ts: 'typescript', mts: 'typescript', cts: 'typescript', tsx: 'tsx',
  py: 'python', go: 'go', java: 'java', cs: 'c-sharp', php: 'php', rb: 'ruby', rs: 'rust'
}

export function syntaxLangOf(file: string): SyntaxLang | null {
  const ext = file.split('.').pop()?.toLowerCase() ?? ''
  return EXT[ext] ?? null
}

type TreeSitter = typeof import('@vscode/tree-sitter-wasm')
export type SyntaxNode = import('@vscode/tree-sitter-wasm').Node
type Parser = import('@vscode/tree-sitter-wasm').Parser

let runtime: Promise<TreeSitter | null> | null = null
const parsers = new Map<SyntaxLang, Promise<Parser | null>>()

function wasmDir(): string {
  return path.dirname(require.resolve('@vscode/tree-sitter-wasm'))
}

async function loadRuntime(): Promise<TreeSitter | null> {
  try {
    const ts = require('@vscode/tree-sitter-wasm') as TreeSitter
    const dir = wasmDir()
    await ts.Parser.init({ locateFile: (file: string) => path.join(dir, file) })
    return ts
  } catch {
    return null
  }
}

export async function parserFor(lang: SyntaxLang): Promise<Parser | null> {
  let pending = parsers.get(lang)
  if (!pending) {
    pending = (async () => {
      runtime ??= loadRuntime()
      const ts = await runtime
      if (!ts) return null
      try {
        const language = await ts.Language.load(path.join(wasmDir(), `tree-sitter-${lang}.wasm`))
        const parser = new ts.Parser()
        parser.setLanguage(language)
        return parser
      } catch {
        return null
      }
    })()
    parsers.set(lang, pending)
  }
  return pending
}

/**
 * يحلل النص ويمرر العقدة الجذر إلى use، ثم يحرر الشجرة دائماً: ذاكرة WASM لا تُحرَّر تلقائياً.
 * يجب ألا تُحتفظ بأي عقدة بعد عودة use.
 */
export async function withSyntaxTree<T>(file: string, text: string, use: (root: SyntaxNode) => T): Promise<T | null> {
  const lang = syntaxLangOf(file)
  if (!lang) return null
  const parser = await parserFor(lang)
  const tree = parser?.parse(text)
  if (!tree) return null
  try {
    return use(tree.rootNode)
  } finally {
    tree.delete()
  }
}
