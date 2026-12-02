/**
 * تدفق القوالب عبر الملفات: قيمة طلب تُمرَّر إلى قالب (render_template / res.render)
 * ثم يعرضها القالب بلا تهريب (`|safe`، `<%-`، `{{{ }}}`، autoescape false).
 * المصدر في ملف الكود والمصرف في ملف القالب؛ كل حلقة تُثبت بالسطر.
 */

import { familyOf, stripComments, type LangFamily } from './lexer'
import { CWE, SANITIZER, type SemanticFinding } from './semantic'

const XSS_SANITIZER = SANITIZER.xss
import { traceFlow, type FlowStep } from './taint'

interface Binding {
  template: string
  variable: string
  /** مسار التدفق من مصدر الطلب حتى سطر الاستدعاء. */
  flow: FlowStep[]
  file: string
}

const RENDER: Partial<Record<LangFamily, RegExp>> = {
  py: /\brender_template\s*\(\s*(['"])([^'"]+)\1\s*,/,
  js: /\.render\s*\(\s*(['"`])([^'"`]+)\1\s*,\s*\{/
}

const TEMPLATE_EXT = /\.(?:html?|jinja2?|j2|ejs|hbs|handlebars|mustache|njk)$/i

/** تعبير المعامل المسمّى من نص الاستدعاء: name=expr (بايثون) أو name: expr (JS). */
function namedArgs(call: string, family: LangFamily): Array<{ name: string; expr: string }> {
  const sep = family === 'py' ? /([A-Za-z_]\w*)\s*=(?!=)\s*/g : /([A-Za-z_$][\w$]*)\s*:\s*/g
  const marks = [...call.matchAll(sep)]
  return marks.map((mark, i) => {
    const start = mark.index! + mark[0].length
    const end = i + 1 < marks.length ? marks[i + 1].index! : call.length
    return { name: mark[1], expr: balancedTail(call.slice(start, end)) }
  })
}

/** يحذف من الذيل الفواصل وأقواس الإغلاق الزائدة فقط، فيبقى escape(x(…)) متوازناً. */
function balancedTail(expr: string): string {
  let out = expr.replace(/[,\s]+$/, '')
  const count = (text: string, ch: string) => text.split(ch).length - 1
  while (/[)}]$/.test(out)) {
    const close = out.endsWith(')') ? [')', '('] : ['}', '{']
    if (count(out, close[0]) <= count(out, close[1])) break
    out = out.slice(0, -1).replace(/[,\s]+$/, '')
  }
  return out
}

/** نص الاستدعاء من السطر حتى توازن الأقواس (يمتد عبر أسطر). */
function callText(lines: string[], start: number, from: number): { text: string; lastLine: number } {
  let depth = 0
  let text = ''
  for (let index = start; index < lines.length && index < start + 30; index++) {
    const line = index === start ? lines[index].slice(from) : lines[index]
    for (const ch of line) {
      if (ch === '(') depth++
      else if (ch === ')') depth--
      text += ch
      if (depth === 0 && text.includes('(')) return { text, lastLine: index }
    }
    text += ' '
  }
  return { text, lastLine: start }
}

function bindings(file: string, text: string): Binding[] {
  const family = familyOf(file)
  const render = RENDER[family]
  if (!render) return []
  const lines = stripComments(text, family)
  const out: Binding[] = []
  lines.forEach((line, index) => {
    const match = render.exec(line)
    if (!match) return
    const call = callText(lines, index, match.index)
    for (const arg of namedArgs(call.text.slice(match[0].length), family)) {
      // تهريب HTML قبل تمرير القيمة للقالب يقطع التدفق (N05).
      const flow = traceFlow(lines, index, arg.expr, family, XSS_SANITIZER)
      if (flow?.[0]?.kind === 'source' && !/^\s*(['"`])[^'"`]*\1\s*$/.test(arg.expr)) {
        out.push({ template: match[2], variable: arg.name, flow, file })
      }
    }
  })
  return out
}

/** أسطر القالب التي تعرض المتغير بلا تهريب. */
function rawOutputs(text: string, variable: string): number[] {
  const v = variable.replace(/\$/g, '\\$')
  const raw = [
    new RegExp(`\\{\\{-?\\s*${v}\\b[^}]*\\|\\s*safe\\b`),
    new RegExp(`<%-\\s*${v}\\b`),
    new RegExp(`\\{\\{\\{\\s*${v}\\b`)
  ]
  const lines = text.split('\n')
  const out: number[] = []
  let autoescapeOff = false
  const interpolation = new RegExp(`^\\{\\{-?\\s*${v}\\b`)
  lines.forEach((line, index) => {
    // الرموز بترتيبها في السطر: {% autoescape false %}{{ x }}{% endautoescape %} على سطر واحد (N11).
    let hit = raw.some((re) => re.test(line))
    for (const token of line.matchAll(/\{%-?\s*(autoescape\s+false|autoescape\s+true|endautoescape)\b|\{\{-?\s*[\w$.]+/g)) {
      if (token[1]?.startsWith('autoescape') && /false/.test(token[1])) autoescapeOff = true
      else if (token[1]) autoescapeOff = false
      else if (autoescapeOff && interpolation.test(token[0])) hit = true
    }
    if (hit) out.push(index + 1)
  })
  return out
}

/** مطابقة اسم القالب بملفه: نفس المسار النسبي أو ملف ينتهي به (مع امتداد افتراضي لـ res.render). */
function templateFiles(name: string, files: string[]): string[] {
  const wanted = name.replace(/^\.?\//, '')
  return files.filter((file) => TEMPLATE_EXT.test(file) && (file.endsWith(`/${wanted}`) || file === wanted || file.replace(TEMPLATE_EXT, '').endsWith(`/${wanted}`) || file.replace(TEMPLATE_EXT, '') === wanted))
}

/** قالب Jinja مضمّن: tpl = env.from_string('…{{ x | safe }}…') ثم tpl.render(x=value). */
function inlineTemplates(file: string, text: string): SemanticFinding[] {
  if (familyOf(file) !== 'py') return []
  const lines = stripComments(text, 'py')
  const out: SemanticFinding[] = []
  lines.forEach((line, index) => {
    const def = /\b([A-Za-z_]\w*)\s*=\s*[\w.]*from_string\s*\(\s*[rbu]?(['"])(.*?)\2/.exec(line)
    if (!def) return
    const [, name, , body] = def
    for (let next = index + 1; next < lines.length && next <= index + 15; next++) {
      const call = new RegExp(`\\b${name}\\.render\\s*\\(`).exec(lines[next] ?? '')
      if (!call) continue
      const args = namedArgs(callText(lines, next, call.index + call[0].length - 1).text, 'py')
      for (const arg of args) {
        const flow = traceFlow(lines, next, arg.expr, 'py')
        if (!flow?.[0] || rawOutputs(body, arg.name).length === 0) continue
        out.push({
          cls: 'xss', cwe: CWE.xss, file, line: index + 1, ruleId: 'sem.template.raw', severity: 'medium', literal: false,
          flow: [...flow.slice(0, -1), { line: next + 1, kind: 'propagation', name: `${name}.render(${arg.name})` }, { line: index + 1, kind: 'sink', name: arg.name }]
        })
      }
      break
    }
  })
  return out
}

export function analyzeTemplates(texts: Map<string, string>): SemanticFinding[] {
  const files = [...texts.keys()]
  const out: SemanticFinding[] = [...[...texts].flatMap(([file, text]) => inlineTemplates(file, text))]
  const seen = new Set<string>()
  for (const [file, text] of texts) {
    for (const binding of bindings(file, text)) {
      for (const tpl of templateFiles(binding.template, files)) {
        for (const line of rawOutputs(texts.get(tpl) ?? '', binding.variable)) {
          const key = `${tpl}:${line}`
          if (seen.has(key)) continue
          seen.add(key)
          const origin = binding.flow[0]
          out.push({
            cls: 'xss', cwe: CWE.xss, file: tpl, line, ruleId: 'sem.template.raw', severity: 'medium', literal: false,
            flow: [
              { ...origin, file: binding.file },
              { file: binding.file, line: binding.flow[binding.flow.length - 1].line, kind: 'propagation', name: `${binding.template}.${binding.variable}` },
              { line, kind: 'sink', name: binding.variable }
            ]
          })
        }
      }
    }
  }
  return out
}
