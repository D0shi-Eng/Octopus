/**
 * المحلل الدلالي: محرك مستقل عن أنماط الكتالوج. يعمل على كود بلا تعليقات،
 * ويطلب لكل فئة دليلاً من نوعها: مسار تدفق لفئات الحقن، وقيمة حرفية لفئات الإعداد والأسرار.
 */

import { blankStrings, familyOf, stripComments, type LangFamily } from './lexer'
import { traceFlow, type FlowStep } from './taint'

export type VulnClass =
  | 'code-injection' | 'command-injection' | 'sqli' | 'xss' | 'deserialization' | 'path-traversal'
  | 'secret' | 'tls' | 'debug' | 'container-root' | 'image-pin'

/** فئات يكفيها وجود القيمة الحرفية دليلاً، وفئات تحتاج مسار تدفق من مصدر. */
export const LITERAL_CLASSES: ReadonlySet<VulnClass> = new Set(['secret', 'tls', 'debug', 'container-root', 'image-pin'])

export const CWE: Record<VulnClass, string> = {
  'code-injection': 'CWE-95', 'command-injection': 'CWE-78', sqli: 'CWE-89', xss: 'CWE-79',
  deserialization: 'CWE-502', 'path-traversal': 'CWE-22', secret: 'CWE-798', tls: 'CWE-295',
  debug: 'CWE-489', 'container-root': 'CWE-250', 'image-pin': 'CWE-1104'
}

export interface SemanticFinding {
  cls: VulnClass
  cwe: string
  file: string
  line: number
  ruleId: string
  severity: 'critical' | 'high' | 'medium' | 'low'
  /** مسار التدفق لفئات الحقن. غيابه يعني أن المصرف موجود دون مصدر مُثبت. */
  flow: FlowStep[] | null
  literal: boolean
}

interface Rule {
  id: string
  cls: VulnClass
  families: LangFamily[]
  sink: RegExp
  severity: SemanticFinding['severity']
  /** يعيد التعبير الواصل إلى المصرف، أو null إن كان ثابتاً لا يحمل قيمة. */
  expr?: (line: string, match: RegExpExecArray) => string | null
}

const tail = (line: string, match: RegExpExecArray) => line.slice(match.index + match[0].length)
const nonConstant = (expr: string) => (/^\s*(['"`])[^'"`$]*\1\s*[,);]?\s*$/.test(expr) ? null : expr)
/** الوسيط الأول نص حرفي ثابت: الشيفرة المنفذة ثابتة والبيانات تصل كقيم فقط (globals/locals). */
const codeArgument = (expr: string) => (/^\s*(['"])(?:(?!\1)[^\\]|\\.)*\1\s*(?:,|\))/.test(expr) ? null : nonConstant(expr))
const concatenated = (expr: string) => (/\+|\$\{|%\s*[(\w]|\.format\s*\(|\bf["']/.test(expr) ? expr : null)

const SQL = /(['"`]|\bf["'])\s*(?:SELECT|INSERT\s+INTO|UPDATE|DELETE\s+FROM)\b[^'"`]*\1?/i

const RULES: Rule[] = [
  { id: 'sem.js.eval', cls: 'code-injection', families: ['js'], sink: /\beval\s*\(|\bnew\s+Function\s*\(/, severity: 'high', expr: (l, m) => codeArgument(tail(l, m)) },
  { id: 'sem.py.eval', cls: 'code-injection', families: ['py'], sink: /(?<![\w.])(?:eval|exec)\s*\(/, severity: 'high', expr: (l, m) => codeArgument(tail(l, m)) },
  { id: 'sem.py.shell', cls: 'command-injection', families: ['py'], sink: /\bsubprocess\.(?:call|run|Popen|check_output|check_call)\s*\((?=.*shell\s*=\s*True)|\bos\.(?:system|popen)\s*\(/, severity: 'high', expr: (l, m) => tail(l, m) },
  { id: 'sem.js.exec', cls: 'command-injection', families: ['js'], sink: /\b(?:child_process\.)?exec(?:Sync)?\s*\(/, severity: 'high', expr: (l, m) => concatenated(tail(l, m)) },
  { id: 'sem.go.shell', cls: 'command-injection', families: ['go'], sink: /exec\.Command(?:Context)?\s*\((?:[^,]*,)?\s*"(?:sh|bash|cmd(?:\.exe)?)"\s*,\s*"(?:-c|\/c|\/C)"\s*,/, severity: 'high', expr: (l, m) => tail(l, m) },
  { id: 'sem.sql.concat', cls: 'sqli', families: ['js', 'py', 'go'], sink: SQL, severity: 'high', expr: (l, m) => concatenated(l.slice(m.index)) },
  { id: 'sem.js.html', cls: 'xss', families: ['js'], sink: /\.(?:inner|outer)HTML\s*=(?!=)|\bdocument\.write(?:ln)?\s*\(|dangerouslySetInnerHTML\s*=\s*\{\{\s*__html\s*:/, severity: 'medium', expr: (l, m) => nonConstant(tail(l, m)) },
  { id: 'sem.py.deser', cls: 'deserialization', families: ['py'], sink: /\bpickle\.loads?\s*\(|\bmarshal\.loads?\s*\(|\byaml\.load\s*\((?![^)]*Loader\s*=\s*(?:yaml\.)?(?:Safe|Base)Loader)|\byaml\.unsafe_load\s*\(/, severity: 'high', expr: (l, m) => tail(l, m) },
  { id: 'sem.py.path', cls: 'path-traversal', families: ['py'], sink: /\bopen\s*\(\s*(?=os\.path\.join\(|f["']|[^)]*\+)/, severity: 'medium', expr: (l, m) => tail(l, m) },
  { id: 'sem.js.path', cls: 'path-traversal', families: ['js'], sink: /\b(?:fs\.)?(?:readFile|readFileSync|createReadStream|sendFile)\s*\(\s*(?=path\.join\(|[^)]*\+|`)/, severity: 'medium', expr: (l, m) => tail(l, m) },
  // استجابة HTML مبنية بقالب نصي يُدرج قيمة: res.send(`<div>${x}</div>`)
  { id: 'sem.js.send-html', cls: 'xss', families: ['js'], sink: /\.send\s*\(\s*`[^`]*<[a-z][^`]*\$\{/i, severity: 'medium', expr: (l, m) => l.slice(m.index) },
  // pathlib: (BASE / name).read_bytes() — الاسم المتغير يُلحق بالمسار مباشرة.
  { id: 'sem.py.pathlib', cls: 'path-traversal', families: ['py'], sink: /\(\s*[A-Za-z_][\w.]*\s*\/\s*[A-Za-z_]\w*\s*\)\s*\.(?:read_bytes|read_text|open|write_text|write_bytes)\s*\(/, severity: 'medium', expr: (_l, m) => m[0] },
  { id: 'sem.go.path', cls: 'path-traversal', families: ['go'], sink: /\bos\.(?:ReadFile|Open|OpenFile|Create|WriteFile)\s*\(\s*(?=filepath\.Join\(|path\.Join\(|[^)]*\+)/, severity: 'medium', expr: (l, m) => tail(l, m) },
  // كتابة HTML منسّق مباشرة إلى ResponseWriter.
  { id: 'sem.go.html', cls: 'xss', families: ['go'], sink: /\bfmt\.Fprintf\s*\(\s*\w+\s*,\s*"[^"]*<[a-z][^"]*%[sv]/i, severity: 'medium', expr: (l, m) => tail(l, m) },
  { id: 'sem.js.tls', cls: 'tls', families: ['js'], sink: /rejectUnauthorized\s*:\s*false\b|NODE_TLS_REJECT_UNAUTHORIZED\s*=\s*['"]?0/, severity: 'high' },
  { id: 'sem.py.tls', cls: 'tls', families: ['py'], sink: /\bverify\s*=\s*False\b|ssl\._create_unverified_context\s*\(|CERT_NONE\b/, severity: 'high' },
  { id: 'sem.go.tls', cls: 'tls', families: ['go'], sink: /InsecureSkipVerify\s*:\s*true\b/, severity: 'high' },
  { id: 'sem.py.debug', cls: 'debug', families: ['py'], sink: /^\s*DEBUG\s*=\s*True\b/, severity: 'medium' },
  { id: 'sem.docker.root', cls: 'container-root', families: ['docker'], sink: /^\s*USER\s+(?:root|0)(?::\S+)?\s*$/i, severity: 'medium' },
  { id: 'sem.docker.latest', cls: 'image-pin', families: ['docker'], sink: /^\s*FROM\s+(?:--\S+\s+)?[^\s:@]+(?::latest)?(?:\s+AS\s+\S+)?\s*$/i, severity: 'low' }
]

const SECRET_NAME = /(\w*?(?:api[_-]?key|apikey|secret|token|passw(?:or)?d|pwd|private[_-]?key|access[_-]?key)\w*)/i
const KNOWN_PREFIX = /^(?:sk-|sk_live_|rk_live_|ghp_|gho_|github_pat_|xox[abp]-|AKIA|ASIA|AIza|glpat-)/
const PLACEHOLDER = /^(?:x+|\*+|changeme|change[-_]?me|example|placeholder|your[-_].*|<.*>|\$\{.*\}|todo|none|null|test|dummy|secret|password)$/i

export function entropy(value: string): number {
  const counts = new Map<string, number>()
  for (const ch of value) counts.set(ch, (counts.get(ch) ?? 0) + 1)
  let bits = 0
  for (const count of counts.values()) {
    const p = count / value.length
    bits -= p * Math.log2(p)
  }
  return bits
}

/** قيمة حرفية تبدو سراً حقيقياً: بادئة معروفة، أو طول وتنوع كافيان. */
export function looksLikeSecret(value: string): boolean {
  if (value.length < 8 || PLACEHOLDER.test(value) || /\s/.test(value)) return false
  if (KNOWN_PREFIX.test(value)) return true
  return value.length >= 10 && entropy(value) >= 3.0 && /[A-Za-z]/.test(value) && /[\d\-_]/.test(value)
}

function secretAt(line: string, family: LangFamily): boolean {
  if (family === 'env') {
    const match = /^\s*(?:export\s+)?([A-Za-z_][\w]*)\s*=\s*['"]?([^'"#\s]+)/.exec(line)
    return Boolean(match && SECRET_NAME.test(match[1]) && looksLikeSecret(match[2]))
  }
  const match = new RegExp(`${SECRET_NAME.source}['"]?\\s*(?::=|=|:)\\s*(['"])([^'"\\n]{8,})\\2`, 'i').exec(line)
  return Boolean(match && looksLikeSecret(match[3] ?? ''))
}

/** blankStrings يحفظ الطول، فالحرف يبقى كما هو فقط إن كان خارج نص حرفي. */
function startsInCode(line: string, at: number): boolean {
  return blankStrings(line)[at] === line[at]
}

export function analyzeFile(file: string, text: string): SemanticFinding[] {
  const family = familyOf(file)
  if (family === 'other' || family === 'sh') return []
  const code = stripComments(text, family)
  const out: SemanticFinding[] = []
  code.forEach((line, index) => {
    if (!line.trim()) return
    if ((family === 'js' || family === 'py' || family === 'go' || family === 'env') && secretAt(line, family)) {
      out.push({ cls: 'secret', cwe: CWE.secret, file, line: index + 1, ruleId: 'sem.secret.literal', severity: 'high', flow: null, literal: true })
    }
    for (const rule of RULES) {
      if (!rule.families.includes(family)) continue
      // المصرف يجب أن يبدأ في الكود لا داخل نص حرفي؛ تبقى الوسائط الحرفية (مثل "sh" "-c") قابلة للمطابقة.
      // SQL وحده نصّي بطبيعته.
      const match = rule.sink.exec(line)
      if (!match) continue
      if (rule.cls !== 'sqli' && !startsInCode(line, match.index)) continue
      if (LITERAL_CLASSES.has(rule.cls)) {
        out.push({ cls: rule.cls, cwe: CWE[rule.cls], file, line: index + 1, ruleId: rule.id, severity: rule.severity, flow: null, literal: true })
        continue
      }
      const expr = rule.expr ? rule.expr(line, match) : line
      if (expr == null) continue
      const flow = traceFlow(code, index, expr, family)
      out.push({ cls: rule.cls, cwe: CWE[rule.cls], file, line: index + 1, ruleId: rule.id, severity: flow ? rule.severity : 'low', flow, literal: false })
    }
  })
  return dedupe(out)
}

function dedupe(items: SemanticFinding[]): SemanticFinding[] {
  const seen = new Set<string>()
  return items.filter((item) => {
    const key = `${item.file}:${item.line}:${item.cls}`
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
}
