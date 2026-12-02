/**
 * تتبّع تدفق داخل الدالة: مصدر (وسيط دالة أو قيمة طلب) → متغيرات وسيطة → مصرف.
 * تقريبي ومحافظ: إن لم يُعثر على مسار يبقى الحكم «يحتاج تحقق» ولا يُرفض.
 */

import type { LangFamily } from './lexer'

export interface FlowStep {
  line: number
  kind: 'source' | 'propagation' | 'sink'
  name: string
}

const REQUEST_SOURCE: Record<string, RegExp> = {
  js: /\b(?:req|request)\.(?:query|body|params|headers|cookies)\b|\bprocess\.argv\b|\blocation\.(?:search|hash)\b|\bdocument\.cookie\b/,
  py: /\brequest\.(?:args|form|values|json|data|GET|POST|cookies|headers)\b|\bsys\.argv\b|\binput\s*\(/,
  go: /\br\.URL\.Query\(\)|\br\.FormValue\s*\(|\br\.PostFormValue\s*\(|\bos\.Args\b|\br\.Body\b/,
  sh: /\$[1-9@*]/
}

const FUNC_HEAD: Record<string, RegExp> = {
  js: /(?:function\s*\*?\s*[\w$]*\s*\(([^)]*)\)|\(([^()]*)\)\s*=>|([\w$]+)\s*=>|^\s*(?:async\s+)?[\w$]+\s*\(([^)]*)\)\s*\{)/,
  py: /^\s*(?:async\s+)?def\s+\w+\s*\(([^)]*)\)/,
  go: /^\s*func\s+(?:\([^)]*\)\s*)?\w+\s*\(([^)]*)\)/
}

const ASSIGN: Record<string, RegExp> = {
  js: /(?:\b(?:const|let|var)\s+)?([\w$]+)\s*=(?!=)\s*(.+)/,
  py: /^\s*([A-Za-z_]\w*)\s*=(?!=)\s*(.+)/,
  go: /([A-Za-z_]\w*)(?:\s*,\s*[A-Za-z_]\w*)*\s*:?=(?!=)\s*(.+)/
}

export function paramNames(raw: string, family: LangFamily): string[] {
  return raw
    .split(',')
    .map((part) => part.trim())
    .filter(Boolean)
    .map((part) => {
      const cleaned = part.replace(/=.*$/, '').replace(/^\.\.\./, '').replace(/^[*]+/, '').trim()
      if (family === 'go') return cleaned.split(/\s+/)[0] ?? ''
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

/** الطرف الأيمن كله استدعاء تحويل رقمي واحد (لا جزء من تعبير أكبر). */
const NUMERIC_CONVERSION: Record<string, RegExp> = {
  py: /^(?:int|float|bool|decimal\.Decimal|Decimal|uuid\.UUID)\s*\([^()]*\)$/,
  js: /^(?:Number|parseInt|parseFloat|Boolean|Math\.(?:floor|ceil|round|trunc))\s*\([^()]*\)\s*;?$/,
  go: /^strconv\.(?:Atoi|ParseInt|ParseUint|ParseFloat|ParseBool)\s*\([^()]*\)$/
}

const word = (name: string) => new RegExp(`(?<![\\w$.])${name.replace(/\$/g, '\\$')}(?![\\w$])`)

/**
 * يعيد مسار التدفق إن كان تعبير المصرف يحمل قيمة ملوّثة.
 * sinkExpr هو جزء السطر الذي يصل إلى المصرف (الوسيط أو الطرف الأيمن).
 */
export function traceFlow(lines: string[], sinkIndex: number, sinkExpr: string, family: LangFamily): FlowStep[] | null {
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
  for (let index = start + (fn ? 1 : 0); index < sinkIndex; index++) {
    const text = lines[index] ?? ''
    const match = assign?.exec(text)
    if (!match) continue
    const [, target, rhs] = match
    if (!target || !rhs) continue
    if (source && source.test(rhs)) {
      tainted.set(target, [{ line: index + 1, kind: 'source', name: (source.exec(rhs)?.[0] ?? 'request').trim() }])
      continue
    }
    // التحويل الرقمي الكامل يقطع التلوث: الناتج عدد لا يحمل شيفرة أو مساراً.
    if (NUMERIC_CONVERSION[family]?.test(rhs.trim())) {
      tainted.delete(target)
      continue
    }
    for (const [name, steps] of tainted) {
      if (name !== target && word(name).test(rhs)) {
        tainted.set(target, [...steps, { line: index + 1, kind: 'propagation', name: target }])
        break
      }
    }
  }
  for (const [name, steps] of tainted) {
    if (word(name).test(sinkExpr)) return [...steps, { line: sinkIndex + 1, kind: 'sink', name }]
  }
  return null
}
