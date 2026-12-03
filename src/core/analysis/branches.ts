/**
 * حساسية المسار للشروط الثابتة: يقيّم شرطاً مبنياً من أعداد حرفية ومتغيرات محلية تُسند عدداً
 * حرفياً مرة واحدة فقط، فيحدد الفرع الميت (لا يحمل شيئاً) والفرع المؤكد (إسناده يقتل التلوث).
 *
 * المقيِّم محلل تنازلي صغير بلا eval: أي رمز غير مفهوم أو اسم غير ثابت يعيد null فلا يُستنتج شيء.
 */

import type { LangFamily } from './lexer'

export type Value = number | boolean
export type ConstEnv = ReadonlyMap<string, Value>

const TOKEN = /\s*(\d+(?:\.\d+)?|[A-Za-z_$][\w$]*|==|!=|<=|>=|&&|\|\||[-+*/%()<>!])/y

function tokenize(expr: string): string[] | null {
  const out: string[] = []
  TOKEN.lastIndex = 0
  let at = 0
  while (at < expr.length) {
    if (!expr.slice(at).trim()) break
    TOKEN.lastIndex = at
    const match = TOKEN.exec(expr)
    if (!match) return null
    out.push(match[1])
    at = TOKEN.lastIndex
  }
  return out
}

/** يقيّم تعبيراً ثابتاً؛ null إن احتوى ما لا يُعرف قيمته. */
export function evaluate(expr: string, env: ConstEnv, family: LangFamily = 'java'): Value | null {
  const tokens = tokenize(expr)
  if (!tokens || tokens.length === 0) return null
  let pos = 0
  const peek = () => tokens[pos]
  const next = () => tokens[pos++]
  const num = (v: Value | null) => (typeof v === 'number' ? v : null)
  const hasFloat = tokens.some((token) => token.includes('.'))

  function primary(): Value | null {
    const token = next()
    if (token === undefined) return null
    if (token === '(') {
      const value = or()
      return next() === ')' ? value : null
    }
    if (/^\d/.test(token)) return Number(token)
    if (token === 'true' || token === 'True') return true
    if (token === 'false' || token === 'False') return false
    // استدعاء بلا وسائط لدالة ثابتة في الملف (privateReturnsTrue()): يُبحث عنه بمفتاح name().
    if (/^[A-Za-z_$]/.test(token) && peek() === '(' && tokens?.[pos + 1] === ')') {
      pos += 2
      return env.has(`${token}()`) ? env.get(`${token}()`)! : null
    }
    return env.has(token) ? env.get(token)! : null
  }
  function unary(): Value | null {
    if (peek() === '-') { next(); const v = num(unary()); return v == null ? null : -v }
    if (peek() === '!' || peek() === 'not') { next(); const v = unary(); return typeof v === 'boolean' ? !v : null }
    return primary()
  }
  function multiplicative(): Value | null {
    let left = unary()
    while (peek() === '*' || peek() === '/' || peek() === '%') {
      const op = next()
      const a = num(left), b = num(unary())
      if (a == null || b == null || (op !== '*' && b === 0)) return null
      // قسمة صحيحة كما في Java/Go عند عددين صحيحين.
      // القسمة: صحيحة في Java/Go، حقيقية في JS/Python؛ عدد عشري مع / يُعدّ مجهولاً.
      if (op === '/' && hasFloat) return null
      left = op === '*' ? a * b : op === '%' ? a % b : (family === 'java' || family === 'go') ? Math.trunc(a / b) : a / b
    }
    return left
  }
  function additive(): Value | null {
    let left = multiplicative()
    while (peek() === '+' || peek() === '-') {
      const op = next()
      const a = num(left), b = num(multiplicative())
      if (a == null || b == null) return null
      left = op === '+' ? a + b : a - b
    }
    return left
  }
  function comparison(): Value | null {
    const left = additive()
    const op = peek()
    if (!['<', '>', '<=', '>=', '==', '!='].includes(op ?? '')) return left
    next()
    const right = additive()
    if (left == null || right == null) return null
    switch (op) {
      case '<': return num(left) != null && num(right) != null ? (left as number) < (right as number) : null
      case '>': return num(left) != null && num(right) != null ? (left as number) > (right as number) : null
      case '<=': return num(left) != null && num(right) != null ? (left as number) <= (right as number) : null
      case '>=': return num(left) != null && num(right) != null ? (left as number) >= (right as number) : null
      case '==': return left === right
      default: return left !== right
    }
  }
  function and(): Value | null {
    let left = comparison()
    while (peek() === '&&' || peek() === 'and') {
      next()
      const right = comparison()
      left = typeof left === 'boolean' && typeof right === 'boolean' ? left && right : null
    }
    return left
  }
  function or(): Value | null {
    let left = and()
    while (peek() === '||' || peek() === 'or') {
      next()
      const right = and()
      left = typeof left === 'boolean' && typeof right === 'boolean' ? left || right : null
    }
    return left
  }
  const value = or()
  return pos === tokens.length ? value : null
}

const WRITE = /(?<![\w$.])([A-Za-z_$][\w$]*)\s*(?:[-+*/%|&^]?=(?!=)|:=|\+\+|--)|(?:\+\+|--)\s*([A-Za-z_$][\w$]*)/g
const INT_ASSIGN = /(?<![\w$.])([A-Za-z_$][\w$]*)\s*(?::=|=(?!=))\s*(-?\d+)\s*;?\s*$/

/** متغيرات تُكتب مرة واحدة فقط في النطاق، وتلك الكتابة عدد صحيح حرفي. */
export function literalIntegers(lines: string[], from: number, to: number): Map<string, number> {
  const writes = new Map<string, number>()
  const values = new Map<string, number>()
  for (let index = from; index <= to && index < lines.length; index++) {
    const text = (lines[index] ?? '').replace(/\r$/, '')
    for (const match of text.matchAll(WRITE)) {
      const name = match[1] ?? match[2]
      writes.set(name, (writes.get(name) ?? 0) + 1)
    }
    const literal = INT_ASSIGN.exec(text)
    if (literal) values.set(literal[1], Number(literal[2]))
  }
  return new Map([...values].filter(([name]) => writes.get(name) === 1))
}

/** محتوى القوسين المتوازنين بدءاً من موضع القوس المفتوح، وموضع ما بعد الإغلاق. */
function balanced(text: string, open: number): { inner: string; end: number } | null {
  let depth = 0
  for (let i = open; i < text.length; i++) {
    if (text[i] === '(') depth++
    else if (text[i] === ')' && --depth === 0) return { inner: text.slice(open + 1, i), end: i + 1 }
  }
  return null
}

/** صافي الأقواس المفتوحة في السطر خارج النصوص الحرفية. */
export function braceDelta(text: string): number {
  let delta = 0
  for (const ch of text.replace(/"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|`(?:[^`\\]|\\.)*`/g, '""')) {
    if (ch === '{') delta++
    else if (ch === '}') delta--
  }
  return delta
}

function blockEnd(lines: string[], from: number, startColumn: number): number | null {
  let depth = 0
  for (let index = from; index < lines.length && index < from + 400; index++) {
    const text = index === from ? (lines[index] ?? '').slice(startColumn) : (lines[index] ?? '')
    for (const ch of text.replace(/"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'/g, '""')) {
      if (ch === '{') depth++
      else if (ch === '}' && --depth === 0) return index
    }
  }
  return null
}

export interface BranchFacts {
  /** أسطر داخل فرع لا يُنفَّذ أبداً. */
  dead: Set<number>
  /** أسطر داخل فرع يُنفَّذ دائماً: إسنادها يعامَل كإسناد في جسم الدالة. */
  definite: Set<number>
  /** نص العبارة بعد إزالة بادئة if (...) أو else على السطر نفسه. */
  statement: Map<number, string>
  /** أسطر عبارتها داخل فرع شرطي على السطر نفسه (تحليل «قد» ما لم تكن مؤكدة). */
  inline: Set<number>
  /** عمق الأقواس قبل كل سطر بدءاً من رأس الدالة (لغات الأقواس)؛ جسم الدالة في العمق 1. */
  depth: Map<number, number>
}

/** يحلل بنية if/else في النطاق (لغات الأقواس وPython). */
export function branchFacts(lines: string[], from: number, to: number, family: LangFamily, env: ConstEnv, bodyIndent: number): BranchFacts {
  const facts: BranchFacts = { dead: new Set(), definite: new Set(), statement: new Map(), inline: new Set(), depth: new Map() }
  let depth = 0
  // «مؤكد» فقط لشرط في المستوى الأعلى لجسم الدالة؛ داخل فرع غير ثابت يبقى «قد».
  let topLevel = false
  const mark = (set: Set<number>, a: number, b: number) => {
    if (set === facts.definite && !topLevel) return
    for (let i = a; i <= b; i++) set.add(i)
  }
  for (let index = from; index <= to && index < lines.length; index++) {
    const text = (lines[index] ?? '').replace(/\r$/, '')
    facts.depth.set(index, depth)
    // التداخل من الأقواس في لغاتها (لا من البادئة)، ومن البادئة في Python.
    topLevel = family === 'py' ? /^[ \t]*/.exec(text)![0].replace(/\t/g, '    ').length <= bodyIndent : depth === 1
    if (family !== 'py') depth += braceDelta(text)
    if (family === 'py') {
      const head = /^(\s*)if\s+(.+):\s*$/.exec(text)
      if (!head) continue
      const value = evaluate(head[2], env, family)
      if (typeof value !== 'boolean') continue
      const indent = head[1].length
      const { end: thenEnd, next } = pyBlock(lines, index, indent)
      const elseLine = next != null && new RegExp(`^\\s{${indent}}else\\s*:\\s*$`).test(lines[next] ?? '') ? next : null
      const elseEnd = elseLine != null ? pyBlock(lines, elseLine, indent).end : null
      mark(value ? facts.definite : facts.dead, index + 1, thenEnd)
      if (elseLine != null && elseEnd != null) mark(value ? facts.dead : facts.definite, elseLine + 1, elseEnd)
      continue
    }
    const head = /^\s*if\s*\(/.exec(text)
    const elseOnly = /^\s*(?:\}\s*)?else\s+(?!if\b)(?!\{)(\S.*)$/.exec(text)
    if (elseOnly && !head) {
      facts.statement.set(index, elseOnly[1])
      facts.inline.add(index)
    }
    if (!head) continue
    const condition = balanced(text, text.indexOf('(', head[0].length - 1))
    if (!condition) continue
    const rest = text.slice(condition.end).trim()
    const value = evaluate(condition.inner, env, family)
    const known = typeof value === 'boolean'
    let thenLast = index
    if (rest.startsWith('{')) {
      const end = blockEnd(lines, index, text.indexOf('{', condition.end))
      if (end == null) continue
      thenLast = end
      if (known) mark(value ? facts.definite : facts.dead, index + 1, end - 1)
    } else if (rest) {
      facts.statement.set(index, rest)
      facts.inline.add(index)
      if (known) mark(value ? facts.definite : facts.dead, index, index)
    } else continue
    if (!known) continue
    // الفرع else: على سطر الإغلاق نفسه (} else {) أو في أول سطر غير فارغ بعده.
    let elseIndex = /\}\s*else\b/.test(lines[thenLast] ?? '') && thenLast !== index ? thenLast : null
    if (elseIndex == null) {
      let probe = thenLast + 1
      while (probe < lines.length && !(lines[probe] ?? '').trim()) probe++
      if (/^\s*(?:\}\s*)?else\b(?!\s+if\b)/.test(lines[probe] ?? '')) elseIndex = probe
    }
    if (elseIndex == null) continue
    const elseText = lines[elseIndex] ?? ''
    if (/\belse\s*\{/.test(elseText)) {
      const end = blockEnd(lines, elseIndex, elseText.search(/\belse\s*\{/))
      if (end != null) mark(value ? facts.dead : facts.definite, elseIndex + 1, end - 1)
    } else {
      mark(value ? facts.dead : facts.definite, elseIndex, elseIndex)
    }
  }
  return facts
}

function pyBlock(lines: string[], head: number, indent: number): { end: number; next: number | null } {
  let end = head
  for (let index = head + 1; index < lines.length; index++) {
    const text = lines[index] ?? ''
    if (!text.trim()) continue
    if (/^\s*/.exec(text)![0].length <= indent) return { end, next: index }
    end = index
  }
  return { end, next: null }
}

/** يختار فرع الشرط الثلاثي إن كان شرطه ثابتاً: c ? a : b، أو a if c else b في Python. */
export function chooseTernary(rhs: string, env: ConstEnv, family: LangFamily): string {
  if (family === 'py') {
    const match = /^(.*?)\s+if\s+(.+?)\s+else\s+(.+)$/.exec(rhs)
    if (!match) return rhs
    const value = evaluate(match[2], env, family)
    return typeof value === 'boolean' ? (value ? match[1] : match[3]) : rhs
  }
  let depth = 0
  let question = -1
  for (let i = 0; i < rhs.length; i++) {
    const ch = rhs[i]
    if (ch === '(' || ch === '[' || ch === '{') depth++
    else if (ch === ')' || ch === ']' || ch === '}') depth--
    else if (ch === '"' || ch === "'") { const close = rhs.indexOf(ch, i + 1); if (close < 0) return rhs; i = close }
    else if (depth === 0 && ch === '?' && rhs[i + 1] !== '.' && rhs[i + 1] !== '?' && rhs[i - 1] !== '?') {
      if (question >= 0) return rhs
      question = i
    } else if (depth === 0 && ch === ':' && question >= 0) {
      const value = evaluate(rhs.slice(0, question), env, family)
      return typeof value === 'boolean' ? (value ? rhs.slice(question + 1, i) : rhs.slice(i + 1)) : rhs
    }
  }
  return rhs
}
