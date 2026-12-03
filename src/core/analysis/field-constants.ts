/**
 * ثوابت مستوى الصنف/الوحدة لشروط المسار: حقل أو ثابت وحدة يُسند قيمة منطقية أو عدداً صحيحاً حرفياً
 * عند إعلانه ولا يُكتب في أي موضع آخر من الملف، ودالة بلا وسائط جسمها return لتعبير ثابت.
 *
 * محافظ: أي كتابة أخرى (x = …، this.x = …، x++، global x)، أو إعلان مكرر، أو اسم يُقرأ مؤهَّلاً من خارج
 * الملف (IO.x) — كلها تُسقط الاسم فيبقى الشرط مجهولاً كما كان. نطاق الحقل في Java ملف واحد لأن الحقل
 * الخاص لا يُكتب من خارجه، والحقل العام غير النهائي يُقبل فقط إن كان final (قد يُكتب من ملف آخر).
 */

import { evaluate, type ConstEnv, type Value } from './branches'
import type { LangFamily } from './lexer'

const LITERAL = String.raw`(true|false|True|False|-?\d+)`

const DECLARATION: Partial<Record<LangFamily, RegExp>> = {
  java: new RegExp(String.raw`^\s*((?:(?:private|public|protected|static|final|volatile)\s+)+)(?:boolean|int|long|short|byte)\s+([A-Za-z_$][\w$]*)\s*=\s*${LITERAL}\s*;\s*$`),
  js: new RegExp(String.raw`^(?:export\s+)?const\s+([A-Za-z_$][\w$]*)\s*=\s*${LITERAL}\s*;?\s*$`),
  py: new RegExp(String.raw`^([A-Za-z_][\w]*)\s*(?::\s*(?:bool|int)\s*)?=\s*${LITERAL}\s*$`)
}

const CONSTANT_METHOD: Partial<Record<LangFamily, RegExp>> = {
  java: /^\s*((?:(?:private|public|protected|static|final)\s+)*)(?:boolean|int|long|short|byte)\s+([A-Za-z_$][\w$]*)\s*\(\s*\)\s*(?:\{.*)?$/
}

/** طريقة لا يمكن تجاوزها (private/static/final): وحدها يُعرف جسمها عند الاستدعاء (مراجعة Codex R1). */
const NOT_OVERRIDABLE = /\b(?:private|static|final)\b/

const KEYWORDS = new Set(['return', 'throw', 'new', 'case', 'else', 'yield', 'assert', 'instanceof', 'if', 'while', 'do', 'in', 'of'])

const parse = (raw: string): Value => (/^(?:true|True)$/.test(raw) ? true : /^(?:false|False)$/.test(raw) ? false : Number(raw))

const cache = new WeakMap<string[], Map<string, Value>>()

/** ثوابت الملف (حقول، ثوابت وحدة، دوال ثابتة بلا وسائط). */
export function fileConstants(lines: string[], family: LangFamily): ConstEnv {
  const cached = cache.get(lines)
  if (cached) return cached
  const out = new Map<string, Value>()
  cache.set(lines, out)
  const declaration = DECLARATION[family]
  if (!declaration) return out
  const text = lines.join('\n')
  // Java: الحقول والطرق في نطاق صنفها؛ ملف بأكثر من صنف قد يقرأ اسماً من صنف آخر أو من أب (مراجعة Codex S2).
  if (family === 'java' && (text.match(/(?<![\w$.])(?:class|interface|enum|record)\s+[A-Za-z_$]/g)?.length ?? 0) !== 1) return out
  const declared = new Map<string, { value: Value; count: number }>()
  for (const line of lines) {
    const match = declaration.exec((line ?? '').replace(/\r$/, ''))
    if (!match) continue
    const [modifiers, name, raw] = family === 'java' ? [match[1], match[2], match[3]] : ['', match[1], match[2]]
    // حقل Java عام أو محمي غير نهائي قد يُكتب من ملف آخر.
    if (family === 'java' && /\b(?:public|protected)\b/.test(modifiers) && !/\bfinal\b/.test(modifiers)) continue
    if (family === 'java' && !/\b(?:private|public|protected)\b/.test(modifiers) && !/\bfinal\b/.test(modifiers)) continue
    const entry = declared.get(name)
    declared.set(name, { value: parse(raw), count: (entry?.count ?? 0) + 1 })
  }
  for (const [name, { value, count }] of declared) {
    if (count === 1 && writesOf(text, name) === 1 && !shadowed(text, name, family)) out.set(name, value)
  }
  addConstantMethods(lines, family, out)
  return out
}

const COMPOUND = String.raw`(?:>>>|<<|>>|\*\*|\/\/|\?\?|\|\||&&|[-+*/%|&^@])?`

/** عدد الكتابات على الاسم في الملف كله، بما فيها this.x = و self.x = و ++/-- و global. */
function writesOf(text: string, name: string): number {
  const n = name.replace(/\$/g, '\\$')
  // >>>= في Java وJS (مراجعة Codex R4) و**= و//= في Python.
  const plain = text.match(new RegExp(String.raw`(?<![\w$])(?:(?:this|self|cls)\s*\.\s*)?${n}\s*${COMPOUND}=(?!=)`, 'g'))?.length ?? 0
  const step = text.match(new RegExp(String.raw`(?<![\w$])${n}\s*(?:\+\+|--)|(?:\+\+|--)\s*(?:(?:this|self)\s*\.\s*)?${n}(?![\w$])`, 'g'))?.length ?? 0
  const global = new RegExp(String.raw`\b(?:global|nonlocal)\b[^\n]*\b${n}\b`).test(text) ? 1 : 0
  // كتابة عبر كائن آخر (obj.x = …) لا تخص هذا الصنف بالضرورة، لكنها تُحسب احتياطاً.
  const qualified = text.match(new RegExp(String.raw`[\w$\]\)]\s*\.\s*${n}\s*${COMPOUND}=(?!=)`, 'g'))?.length ?? 0
  // إسناد متعدد أو تفكيك: FLAG, other = … / [FLAG, x] = … / other, FLAG = … (مراجعة Codex T1).
  const tuple = text.match(new RegExp(String.raw`(?<![\w$.])${n}\s*,[^=\n]*=(?!=)|,\s*${n}\s*(?:,[^=\n]*)?=(?!=)|[\[(]\s*${n}\s*,[^\n]*[\])]\s*=(?!=)`, 'g'))?.length ?? 0
  return plain + step + global + qualified + tuple
}

/** معامل أو متغير محلي بالاسم نفسه يحجب الحقل في نطاقه: لا يُستنتج شيء. */
function shadowed(text: string, name: string, family: LangFamily): boolean {
  const n = name.replace(/\$/g, '\\$')
  if (family === 'java') {
    const typed = [...text.matchAll(new RegExp(String.raw`([\w$.]+(?:<[^<>;()]*>)?(?:\[\])*)\s+${n}\s*[=;,):]`, 'g'))]
    return typed.filter((match) => !KEYWORDS.has(match[1])).length > 1
  }
  // Python: الاستيراد يعيد الربط أيضاً (from config import FLAG — مراجعة Codex R3)، وكذلك case/with/except.
  // def/class بالاسم نفسه يعيد ربطه أيضاً (مراجعة Codex S3).
  if (family === 'py') return new RegExp(String.raw`\b(?:def|class)\s+${n}\b|\bdef\s+\w+\s*\([^)]*\b${n}\b|\bfor\s+[^\n]*\b${n}\b[^\n]*\bin\b|\bas\s+${n}\b|\blambda\b[^:\n]*\b${n}\b|^\s*(?:from\s+\S+\s+)?import\b[^\n]*\b${n}\b|^\s*case\b[^\n]*\b${n}\b|\b${n}\s*:=`, 'm').test(text)
  if ((text.match(new RegExp(String.raw`\b(?:const|let|var)\s+${n}\b`, 'g'))?.length ?? 0) > 1) return true
  if (new RegExp(String.raw`(?<![\w$.])${n}\s*=>|\bcatch\s*\(\s*${n}\b|\bimport\b[^\n]*\b${n}\b|\b(?:function|class)\s+${n}\b`).test(text)) return true
  return inParameterPosition(text, n)
}

/**
 * الاسم في موضع معامل أو تفكيك: بعد ( أو , أو { وقبل , أو ) أو = أو : أو } — يشمل طرق الأصناف وتلميحات
 * الأنواع والقيم الافتراضية المتداخلة (مراجعة Codex R2/S7/S8). شرط if/while/switch/return (x) مستثنى.
 * محافظ: يُعدّ تمرير الاسم وسيطاً f(x) ربطاً أيضاً، فيُسقط الاستنتاج بدل أن يخطئ.
 */
export function inParameterPosition(text: string, escapedName: string): boolean {
  const n = escapedName
  return new RegExp(String.raw`(?:(?<!\b(?:if|while|switch|return|typeof|await|case)\s*)\(|,|\{)\s*(?:\.\.\.)?${n}\s*(?:\?\s*)?[,)=:}]`).test(text)
}

/** دالة Java بلا وسائط جسمها return واحد لتعبير يُقيَّم ثابتاً من ثوابت الملف. */
function addConstantMethods(lines: string[], family: LangFamily, env: Map<string, Value>): void {
  const head = CONSTANT_METHOD[family]
  if (!head) return
  const counts = new Map<string, number>()
  const found = new Map<string, Value>()
  for (let index = 0; index < lines.length; index++) {
    const match = head.exec((lines[index] ?? '').replace(/\r$/, ''))
    if (!match) continue
    const name = match[2]
    counts.set(name, (counts.get(name) ?? 0) + 1)
    if (!NOT_OVERRIDABLE.test(match[1])) continue
    const body = methodBody(lines, index)
    if (!body) continue
    const ret = /^return\s+(.+?)\s*;$/.exec(body)
    const value = ret ? evaluate(ret[1], env, family) : null
    if (value != null) found.set(name, value)
  }
  for (const [name, value] of found) if (counts.get(name) === 1) env.set(`${name}()`, value)
}

/** نص جسم الدالة إن كان عبارة واحدة بين قوسين؛ وإلا null. */
function methodBody(lines: string[], head: number): string | null {
  const chunk: string[] = []
  let depth = 0
  let opened = false
  for (let index = head; index < lines.length && index < head + 8; index++) {
    const line = lines[index] ?? ''
    for (const ch of line) {
      if (ch === '{') { depth++; opened = true } else if (ch === '}') depth--
    }
    chunk.push(line)
    if (opened && depth === 0) {
      const joined = chunk.join(' ')
      const inner = joined.slice(joined.indexOf('{') + 1, joined.lastIndexOf('}')).trim()
      return inner.includes(';') && inner.indexOf(';') === inner.length - 1 ? inner : null
    }
  }
  return null
}
