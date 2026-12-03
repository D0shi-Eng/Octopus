/**
 * المحلل الدلالي: محرك مستقل عن أنماط الكتالوج. يعمل على كود بلا تعليقات،
 * ويطلب لكل فئة دليلاً من نوعها: مسار تدفق لفئات الحقن، وقيمة حرفية لفئات الإعداد والأسرار.
 */

import { constantOnlyProof } from './constant-proof'
import type { ProjectIndex } from './project-index'
import { htmlResponse } from './response-type'
import { blankStrings, familyOf, stripComments, type LangFamily } from './lexer'
import { deadSink, traceFlow, type FlowStep } from './taint'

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
  /** برهان أن المصرف لا يتلقى إلا ثوابت داخل دالته (constant-proof). */
  constantOnly?: string
  /** شاهد رفض فقط (برهان ثوابت لقاعدة تشترط التدفق): يدخل التحقق ولا يُعرض نتيجةً مستقلة. */
  witnessOnly?: boolean
}

/** معقِّمات معروفة لكل فئة (أسماء الدوال). */
export const SANITIZER: Partial<Record<VulnClass, RegExp>> = {
  xss: /\b(?:(?:[\w]+\.)*(?:escape|escapeHtml|escapeHTML|escape_html|html_escape|htmlEscape|htmlspecialchars|escapeHtml4|escapeXml|sanitize|sanitizeHtml|sanitize_html|xss)(?![\w])|bleach\.clean|DOMPurify\.sanitize|encodeURIComponent|html\.EscapeString|template\.HTMLEscapeString|encodeForHTML\w*|Encode\.forHtml\w*|htmlEscape)/,
  'command-injection': /\b(?:shlex\.quote|pipes\.quote|shellescape|escapeshellarg)/,
  'path-traversal': /\b(?:os\.path\.basename|path\.basename|filepath\.Base|secure_filename)/
}

interface Rule {
  id: string
  cls: VulnClass
  families: LangFamily[]
  sink: RegExp
  severity: SemanticFinding['severity']
  /** يعيد التعبير الواصل إلى المصرف، أو null إن كان ثابتاً لا يحمل قيمة. */
  expr?: (line: string, match: RegExpExecArray) => string | null
  /** شرط سياقي على الملف/الدالة (مثل: معالج مسار Flask). */
  context?: (lines: string[], index: number) => boolean
  /** لا يُبلَّغ إلا بمسار تدفق مُثبت؛ المصرف وحده شائع جداً ليكون إشارة. */
  requireFlow?: boolean
}

/** السطر داخل دالة مزيّنة بمسار Flask/Blueprint (@app.route، @bp.get…). */
function inFlaskRoute(lines: string[], index: number): boolean {
  for (let i = index; i >= 0 && i >= index - 200; i--) {
    if (!/^\s*(?:async\s+)?def\s+\w+/.test(lines[i] ?? '')) continue
    for (let j = i - 1; j >= 0 && /^\s*@/.test(lines[j] ?? ''); j--) {
      if (/^\s*@\w+\.(?:route|get|post|put|patch|delete)\s*\(/.test(lines[j])) return true
    }
    return false
  }
  return false
}

const tail = (line: string, match: RegExpExecArray) => line.slice(match.index + match[0].length)
const nonConstant = (expr: string) => (/^\s*(['"`])[^'"`$]*\1\s*[,);]?\s*$/.test(expr) ? null : expr)
/** الوسيط الأول نص حرفي ثابت: الشيفرة المنفذة ثابتة والبيانات تصل كقيم فقط (globals/locals). */
const codeArgument = (expr: string) => (/^\s*(['"])(?:(?!\1)[^\\]|\\.)*\1\s*(?:,|\))/.test(expr) ? null : nonConstant(expr))
/** جسم new Function هو الوسيط الأخير؛ ما قبله أسماء معاملات. */
const functionBody = (expr: string) => {
  let depth = 0
  let quote: string | null = null
  let last = 0
  for (let i = 0; i < expr.length; i++) {
    const ch = expr[i]
    if (quote) { if (ch === '\\') i++; else if (ch === quote) quote = null; continue }
    if (ch === '"' || ch === "'" || ch === '`') quote = ch
    else if (ch === '(' || ch === '[' || ch === '{') depth++
    else if (ch === ')' || ch === ']' || ch === '}') { if (depth === 0) return nonConstant(expr.slice(last, i)); depth-- }
    else if (ch === ',' && depth === 0) last = i + 1
  }
  return nonConstant(expr.slice(last))
}
const concatenated = (expr: string) => (/\+|\$\{|%\s*[(\w]|\.format\s*\(|\bf["']/.test(expr) ? expr : null)

// Java بلا استيفاء نصي: محتوى النص الحرفي لا يحمل متغيراً، فيُفرَّغ قبل تتبع التلوث ("... id = ?").
const javaArgs = (l: string, m: RegExpExecArray) => blankStrings(tail(l, m))

// أسماء عامة (query/prepare/raw) مصرف SQL فقط مع مستقبِل قاعدة بيانات؛ execute وQuery/Exec محددة بذاتها (N12).
const SQL_RECEIVER = /(?:\b(?:db|conn\w*|connection|cursor|cur|pool|client|knex|sequelize|session|database|tx|trx|pg|mysql|sqlite\w*|engine|repo\w*|model|Model)\s*\.\s*(?:query|prepare|raw)\b)|\.(?:execute|executemany|executescript|Query|QueryRow|QueryContext|QueryRowContext|Exec|ExecContext)\s*\(/
const sqlReceiver = (lines: string[], index: number) => SQL_RECEIVER.test(lines[index] ?? '')

const SQL = /(['"`]|\bf["'])\s*(?:SELECT|INSERT\s+INTO|UPDATE|DELETE\s+FROM)\b[^'"`]*\1?/i

const firstIdentifier = (l: string, m: RegExpExecArray) => /^[A-Za-z_$][\w$]*/.exec(tail(l, m))?.[0] ?? null
/**
 * exec العاري يطابق RegExp.exec ودوال محلية: يُقبل فقط إن رُبط الاسم نفسه بـ child_process
 * (import { exec } / const { execSync } = require(...)) ولم يُعرَّف محلياً بقيمة أخرى.
 * المستقبِل الصريح (child_process.exec، cp.exec حيث cp = require('child_process')) مقبول.
 */
function execBoundToChildProcess(code: string[], index: number): boolean {
  const line = code[index] ?? ''
  const receiver = /\b([A-Za-z_$][\w$]*)\s*\.\s*exec(?:Sync)?\s*\(/.exec(line)?.[1]
  const file = code.join('\n')
  if (receiver) return receiver === 'child_process' || new RegExp(String.raw`\b${receiver}\s*=\s*require\(\s*['"](?:node:)?child_process['"]\s*\)|import\s+(?:\*\s+as\s+)?${receiver}\s+from\s+['"](?:node:)?child_process['"]`).test(file)
  const name = /(?<![\w$.])(exec(?:Sync)?)\s*\(/.exec(line)?.[1]
  if (!name) return false
  const imported = new RegExp(String.raw`(?:\{[^}]*\b${name}\b[^}]*\}\s*=\s*require\(\s*['"](?:node:)?child_process['"]\s*\)|import\s*\{[^}]*\b${name}\b[^}]*\}\s*from\s*['"](?:node:)?child_process['"]|\b${name}\s*=\s*require\(\s*['"](?:node:)?child_process['"]\s*\)\s*\.\s*${name}\b)`).test(file)
  const shadowed = new RegExp(String.raw`\b(?:const|let|var|function)\s+${name}\b(?!\s*=\s*require\(\s*['"](?:node:)?child_process)`).test(file)
  return imported && !shadowed
}

/**
 * الأسماء العامة execute/query/update تطابق كائنات غير SQL (MessageDigest.update): يُستبعد
 * المستقبِل فقط إن أُعلن بنوع معروف أنه ليس SQL؛ النوع المجهول يبقى مصرفاً (تحفظ).
 */
function notNonSqlReceiver(code: string[], index: number): boolean {
  const line = code[index] ?? ''
  if (/\.(?:executeQuery|executeUpdate|executeLargeUpdate|addBatch|prepareStatement|prepareCall|queryFor\w+)\s*\(/.test(line)) return true
  const receiver = /\b([A-Za-z_]\w*)\s*\.\s*(?:execute|query|update|batchUpdate)\s*\(/.exec(line)?.[1]
  if (!receiver) return true
  const declared = code.map((text) => new RegExp(String.raw`([\w.]+)(?:<[^>]*>)?\s+${receiver}\s*[=;]`).exec(text)?.[1]).find(Boolean)
  return !declared || !/(?:MessageDigest|Mac|Signature|Cipher|Checksum|CRC32|Adler32|Digest|Hasher|KeyAgreement)$/.test(declared)
}

const RULES: Rule[] = [
  { id: 'sem.js.eval', cls: 'code-injection', families: ['js'], sink: /\beval\s*\(/, severity: 'high', expr: (l, m) => codeArgument(tail(l, m)) },
  { id: 'sem.js.function', cls: 'code-injection', families: ['js'], sink: /\bnew\s+Function\s*\(/, severity: 'high', expr: (l, m) => functionBody(tail(l, m)) },
  { id: 'sem.py.eval', cls: 'code-injection', families: ['py'], sink: /(?<![\w.])(?:eval|exec)\s*\(/, severity: 'high', expr: (l, m) => codeArgument(tail(l, m)) },
  { id: 'sem.py.shell', cls: 'command-injection', families: ['py'], sink: /\bsubprocess\.(?:call|run|Popen|check_output|check_call)\s*\((?=.*shell\s*=\s*True)|\bos\.(?:system|popen)\s*\(/, severity: 'high', expr: (l, m) => tail(l, m) },
  { id: 'sem.js.exec', cls: 'command-injection', families: ['js'], sink: /\b(?:child_process\.)?exec(?:Sync)?\s*\(/, severity: 'high', expr: (l, m) => concatenated(tail(l, m)) },
  { id: 'sem.go.shell', cls: 'command-injection', families: ['go'], sink: /exec\.Command(?:Context)?\s*\((?:[^,]*,)?\s*"(?:sh|bash|cmd(?:\.exe)?)"\s*,\s*"(?:-c|\/c|\/C)"\s*,/, severity: 'high', expr: (l, m) => tail(l, m) },
  // تنفيذ استعلام من متغير بُني في مكان آخر: db.execute(sql)، r.DB.Query(q)، db.prepare(statement).
  { id: 'sem.sql.exec-var', cls: 'sqli', families: ['js', 'py', 'go'], sink: /\.(?:execute|executemany|executescript|query|prepare|raw|Query|QueryRow|QueryContext|QueryRowContext|Exec|ExecContext)\s*\(\s*(?:ctx\s*,\s*)?(?=[A-Za-z_$][\w$]*\s*[,)])/, severity: 'high', expr: (l, m) => /^[A-Za-z_$][\w$]*/.exec(tail(l, m))?.[0] ?? null, requireFlow: true, context: sqlReceiver },
  { id: 'sem.sql.concat', cls: 'sqli', families: ['js', 'py', 'go', 'java'], sink: SQL, severity: 'high', expr: (l, m) => concatenated(l.slice(m.index)) },
  // Java: واجهات JDBC وRuntime وjava.io وServlet القياسية. التدفق يأتي من getParameter وأخواتها.
  { id: 'sem.java.sql', cls: 'sqli', families: ['java'], sink: /\.(?:executeQuery|executeUpdate|executeLargeUpdate|execute|addBatch|prepareStatement|prepareCall|queryForObject|queryForList|queryForMap|queryForRowSet|query|update|batchUpdate)\s*\(/, severity: 'high', expr: javaArgs, requireFlow: true, context: notNonSqlReceiver },
  { id: 'sem.java.exec', cls: 'command-injection', families: ['java'], sink: /\bRuntime\.getRuntime\(\)\s*\.exec\s*\(|\.exec\s*\((?=[^)]*\b(?:cmd|command|args)\b)|\bnew\s+ProcessBuilder\s*\(|\.command\s*\(/, severity: 'high', expr: javaArgs, requireFlow: true },
  { id: 'sem.java.path', cls: 'path-traversal', families: ['java'], sink: /\bnew\s+(?:java\.io\.)?(?:File|FileInputStream|FileOutputStream|FileReader|FileWriter|RandomAccessFile)\s*\(|\b(?:Paths\.get|Path\.of|Files\.(?:newInputStream|newOutputStream|readAllBytes|readAllLines|readString|write|lines|newBufferedReader))\s*\(/, severity: 'medium', expr: javaArgs, requireFlow: true },
  { id: 'sem.java.xss', cls: 'xss', families: ['java'], sink: /\.getWriter\(\)\s*\.(?:print|println|write|printf|format|append)\s*\(|\b(?:out|writer|pw|printWriter)\.(?:print|println|write|printf|format|append)\s*\(/, severity: 'medium', expr: javaArgs, requireFlow: true, context: (code, index) => htmlResponse(code, index, 'java') },
  { id: 'sem.js.html', cls: 'xss', families: ['js'], sink: /\.(?:inner|outer)HTML\s*=(?!=)|\bdocument\.write(?:ln)?\s*\(|dangerouslySetInnerHTML\s*=\s*\{\{\s*__html\s*:/, severity: 'medium', expr: (l, m) => nonConstant(tail(l, m)) },
  { id: 'sem.py.deser', cls: 'deserialization', families: ['py'], sink: /\bpickle\.loads?\s*\(|\bmarshal\.loads?\s*\(|\byaml\.load\s*\((?![^)]*Loader\s*=\s*(?:yaml\.)?(?:Safe|Base)Loader)|\byaml\.unsafe_load\s*\(/, severity: 'high', expr: (l, m) => tail(l, m) },
  { id: 'sem.py.path', cls: 'path-traversal', families: ['py'], sink: /\bopen\s*\(\s*(?=os\.path\.join\(|f["']|[^)]*\+)/, severity: 'medium', expr: (l, m) => tail(l, m) },
  { id: 'sem.js.path', cls: 'path-traversal', families: ['js'], sink: /\b(?:fs\.)?(?:readFile|readFileSync|createReadStream|sendFile)\s*\(\s*(?=path\.join\(|[^)]*\+|`)/, severity: 'medium', expr: (l, m) => tail(l, m) },
  // دالة تعيد HTML بقالب نصي يُدرج قيمة بلا تهريب.
  { id: 'sem.js.html-return', cls: 'xss', families: ['js'], sink: /\breturn\s*`[^`]*<[a-z!][^`]*\$\{/i, severity: 'medium', expr: (l, m) => l.slice(m.index), requireFlow: true },
  // استجابة HTML مبنية بقالب نصي يُدرج قيمة: res.send(`<div>${x}</div>`)
  { id: 'sem.js.send-html', cls: 'xss', families: ['js'], sink: /\.send\s*\(\s*`[^`]*<[a-z][^`]*\$\{/i, severity: 'medium', expr: (l, m) => l.slice(m.index) },
  // pathlib: (BASE / name).read_bytes() — الاسم المتغير يُلحق بالمسار مباشرة.
  { id: 'sem.py.pathlib', cls: 'path-traversal', families: ['py'], sink: /\(\s*[A-Za-z_][\w.]*\s*\/\s*[A-Za-z_]\w*\s*\)\s*\.(?:read_bytes|read_text|open|write_text|write_bytes)\s*\(/, severity: 'medium', expr: (_l, m) => m[0] },
  // قراءة/كتابة ملف من متغير يحمل مساراً مُركّباً من مدخل (السطر السابق: join أو /).
  { id: 'sem.js.path-var', cls: 'path-traversal', families: ['js'], sink: /\b(?:fs\.)?(?:promises\.)?(?:readFile|readFileSync|createReadStream|createWriteStream|writeFile|writeFileSync|unlink|unlinkSync|sendFile|download)\s*\(\s*(?=[A-Za-z_$][\w$]*\s*[,)])/, severity: 'medium', expr: (l, m) => /^[A-Za-z_$][\w$]*/.exec(tail(l, m))?.[0] ?? null, requireFlow: true },
  { id: 'sem.py.path-var', cls: 'path-traversal', families: ['py'], sink: /\b([A-Za-z_]\w*)\.(?:read_bytes|read_text|write_text|write_bytes|open|unlink)\s*\(|\bopen\s*\(\s*(?=[A-Za-z_]\w*\s*[,)])|\bsend_file\s*\(\s*(?=[A-Za-z_]\w*\s*[,)])/, severity: 'medium', expr: (l, m) => m[1] ?? /^[A-Za-z_]\w*/.exec(tail(l, m))?.[0] ?? null, requireFlow: true },
  { id: 'sem.go.path-var', cls: 'path-traversal', families: ['go'], sink: /\bos\.(?:ReadFile|Open|OpenFile|Create|WriteFile|Remove)\s*\(\s*(?=[A-Za-z_]\w*\s*[,)])|\bhttp\.ServeFile\s*\(\s*\w+\s*,\s*\w+\s*,\s*(?=[A-Za-z_]\w*\s*\))/, severity: 'medium', expr: (l, m) => /^[A-Za-z_]\w*/.exec(tail(l, m))?.[0] ?? null, requireFlow: true },
  { id: 'sem.go.path', cls: 'path-traversal', families: ['go'], sink: /\bos\.(?:ReadFile|Open|OpenFile|Create|WriteFile)\s*\(\s*(?=filepath\.Join\(|path\.Join\(|[^)]*\+)/, severity: 'medium', expr: (l, m) => tail(l, m) },
  // معالج Flask يعيد نصاً ملوّثاً: الاستجابة الافتراضية text/html.
  { id: 'sem.py.flask-return', cls: 'xss', families: ['py'], sink: /^\s*return\s+(?!(?:jsonify|json\.dumps|escape|markupsafe\.escape|html\.escape|Response|make_response|redirect|render_template|abort|send_file|send_from_directory|url_for)\s*\()/, severity: 'medium', expr: (l, m) => nonConstant(tail(l, m)), context: inFlaskRoute, requireFlow: true },
  // كتابة HTML منسّق مباشرة إلى ResponseWriter.
  { id: 'sem.go.html', cls: 'xss', families: ['go'], sink: /\bfmt\.Fprintf\s*\(\s*\w+\s*,\s*"[^"]*<[a-z][^"]*%[sv]/i, severity: 'medium', expr: (l, m) => tail(l, m), context: (code, index) => htmlResponse(code, index, 'go') },
  // مصارف بمعامل متغير (يُشترط تدفق): الأمر أو الصفحة بُنيا في سطر سابق.
  { id: 'sem.js.exec-var', cls: 'command-injection', families: ['js'], sink: /(?:\b(?:child_process|cp|childProcess)\.|(?<![\w$.]))exec(?:Sync)?\s*\(\s*(?=[A-Za-z_$][\w$]*\s*[,)])/, severity: 'high', expr: firstIdentifier, requireFlow: true, context: execBoundToChildProcess },
  // Express: إرسال نص يحمل مدخلاً دون نوع غير HTML صريح (النص الافتراضي text/html).
  { id: 'sem.js.send-var', cls: 'xss', families: ['js'], sink: /\bres(?:\.(?:status|type|set|header)\([^()]*\))*\.send\s*\(\s*(?=[A-Za-z_$][\w$]*\s*\))/, severity: 'medium', expr: firstIdentifier, requireFlow: true, context: (code, index) => htmlResponse(code, index, 'js') },
  { id: 'sem.js.unserialize', cls: 'deserialization', families: ['js'], sink: /(?<![\w$])(?:[A-Za-z_$][\w$]*\.)?unserialize\s*\(/, severity: 'high', expr: (l, m) => tail(l, m), requireFlow: true },
  { id: 'sem.go.fprint-var', cls: 'xss', families: ['go'], sink: /\bfmt\.Fprint(?:ln)?\s*\(\s*(?:w|rw|writer|resp|res|response)\s*,\s*(?=[A-Za-z_]\w*\s*\))|\b(?:w|rw|writer)\.Write\s*\(\s*\[\]byte\s*\(\s*(?=[A-Za-z_]\w*\s*\))/, severity: 'medium', expr: firstIdentifier, requireFlow: true, context: (code, index) => htmlResponse(code, index, 'go') },
  // استجابة Python بنوع HTML صريح، أو HttpResponse (HTML افتراضياً ما لم يُحدَّد نوع آخر).
  { id: 'sem.py.response-html', cls: 'xss', families: ['py'], sink: /\bResponse\s*\((?=.*(?:mimetype|content_type)\s*=\s*['"]text\/html)|\bHttpResponse\s*\((?!.*content_type\s*=\s*['"](?!text\/html))/, severity: 'medium', expr: (l, m) => tail(l, m), requireFlow: true },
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
/** named: مفتاح ملف بيئة اسمه اسم سر؛ الاسم نفسه دليل فتُقبل قيمة كلمات بشرطات. */
export function looksLikeSecret(value: string, named = false): boolean {
  if (value.length < 8 || PLACEHOLDER.test(value) || /\s/.test(value)) return false
  if (KNOWN_PREFIX.test(value)) return true
  // قيمة عشوائية تحمل رقماً أو حالة أحرف مختلطة؛ تسمية كلمات بشرطات (private_key_block) ليست سراً.
  return value.length >= 10 && entropy(value) >= 3.0 && /[A-Za-z]/.test(value) && (/\d/.test(value) || (/[a-z]/.test(value) && /[A-Z]/.test(value)) || (named && /[-_]/.test(value)))
}

function secretAt(line: string, family: LangFamily): boolean {
  if (family === 'env') {
    const match = /^\s*(?:export\s+)?([A-Za-z_][\w]*)\s*=\s*['"]?([^'"#\s]+)/.exec(line)
    return Boolean(match && SECRET_NAME.test(match[1]) && looksLikeSecret(match[2], true))
  }
  const match = new RegExp(`${SECRET_NAME.source}['"]?\\s*(?::=|=|:)\\s*[bBrRuU]{0,2}(['"])([^'"\\n]{8,})\\2`, 'i').exec(line)
  if (match && looksLikeSecret(match[3] ?? '')) return true
  // اسم ينتهي بـ KEY (SIGNING_KEY…): يكفي فقط مع جسم عالي العشوائية (16 hex أو 24 base64).
  const keyed = /\b([A-Za-z_]\w*_KEY|[a-z]\w*Key)\b['"]?\s*(?::=|=|:)\s*[bBrRuU]{0,2}(['"])([^'"\n]{16,})\2/.exec(line)
  return Boolean(keyed && /[A-Fa-f0-9]{16,}|[A-Za-z0-9+/]{24,}/.test(keyed[3]) && looksLikeSecret(keyed[3]))
}

/** blankStrings يحفظ الطول، فالحرف يبقى كما هو فقط إن كان خارج نص حرفي. */
function startsInCode(line: string, at: number): boolean {
  return blankStrings(line)[at] === line[at]
}

/** أسماء مستعارة لمصارف الأوامر: const sh = util.promisify(exec). */
function aliasRules(code: string[], family: LangFamily): Rule[] {
  if (family !== 'js') return []
  const names = new Set<string>()
  for (const line of code) {
    const match = /\b(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*(?:util\.)?promisify\s*\(\s*(?:child_process\.|cp\.)?exec\s*\)/.exec(line)
    if (match) names.add(match[1])
  }
  if (names.size === 0) return []
  const sink = new RegExp(String.raw`(?<![\w$.])(?:${[...names].map((n) => n.replace(/\$/g, '\\$')).join('|')})\s*\(`)
  return [{ id: 'sem.js.exec-alias', cls: 'command-injection', families: ['js'], sink, severity: 'high', expr: (l, m) => nonConstant(tail(l, m)), requireFlow: true }]
}

/** `project` يتيح ملخصات الدوال المستدعاة من ملفات أخرى (Module.fn(x)). */
export function analyzeFile(file: string, text: string, project?: ProjectIndex): SemanticFinding[] {
  const family = familyOf(file)
  if (family === 'other' || family === 'sh') return []
  const code = stripComments(text, family)
  const out: SemanticFinding[] = []
  const rules = [...RULES, ...aliasRules(code, family)]
  code.forEach((line, index) => {
    if (!line.trim()) return
    if ((family === 'js' || family === 'py' || family === 'go' || family === 'env') && secretAt(line, family)) {
      out.push({ cls: 'secret', cwe: CWE.secret, file, line: index + 1, ruleId: 'sem.secret.literal', severity: 'high', flow: null, literal: true })
    }
    for (const rule of rules) {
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
      if (rule.context && !rule.context(code, index)) continue
      const expr = rule.expr ? rule.expr(line, match) : line
      if (expr == null) continue
      // مصرف في فرع لا يُنفَّذ أبداً (شرط ثابت كاذب): لا تدفق، ويُرفض بالدليل.
      const dead = deadSink(code, index, family)
      const flow = dead ? null : traceFlow(code, index, expr, family, SANITIZER[rule.cls], project)
      // التحقق يطابق بالسطر؛ برهان الثوابت يجب أن يصح لكل تطابق للمصرف في السطر، لا للأول فقط (مراجعة Codex S1).
      // (عدّ التطابقات وحده خاطئ: نمط SQL يطابق عدة كلمات داخل نص حرفي واحد.)
      const constantOnly = dead ? 'The sink is inside a branch whose condition is always false; it never executes.' : flow ? null : provenForEveryMatch(code, index, line, rule, family)
      // قاعدة تشترط التدفق: بلا تدفق تبقى صامتة، إلا إذا ثبت أن المصرف لا يحمل إلا ثوابت؛ عندها تُصدر
      // شاهد رفض فقط (witnessOnly) يصل إلى بوابة التحقق لدحض ادعاء محرك آخر، ولا يصبح نتيجة مستقلة.
      if (rule.requireFlow && !flow && !constantOnly) continue
      const witnessOnly = Boolean(rule.requireFlow && !flow)
      out.push({ cls: rule.cls, cwe: CWE[rule.cls], file, line: index + 1, ruleId: rule.id, severity: flow ? rule.severity : 'low', flow, literal: false, ...(constantOnly ? { constantOnly } : {}), ...(witnessOnly ? { witnessOnly } : {}) })
    }
  })
  // استعلام مُنفَّذ مرّ تدفقه بسطر دمج SQL مُبلَّغ عنه: ثغرة واحدة تُعرض عند سطر الدمج.
  // استعلام مُنفَّذ مرّ تدفقه بسطر دمج SQL: ثغرة واحدة تُعرض عند سطر التنفيذ (المصرف الفعلي)، ويبقى
  // سطر الدمج خطوة في المسار؛ شاهد محرك آخر عند سطر الدمج يُضم إليها في التحقق (mergeFlowWitnesses).
  const throughExec = new Set(out.filter((item) => item.ruleId === 'sem.sql.exec-var' && item.flow).flatMap((item) => item.flow!.map((step) => step.line)))
  return dedupe(out.filter((item) => item.ruleId !== 'sem.sql.concat' || !item.flow || !throughExec.has(item.line)))
}

/** برهان «ثوابت فقط» إن صحّ لتعبير كل تطابق للمصرف في السطر؛ وإلا null. */
function provenForEveryMatch(code: string[], index: number, line: string, rule: Rule, family: LangFamily): string | null {
  let proof: string | null = null
  // تطابقات داخل النص الحرفي نفسه (update … set … where) تمثّل مصرفاً واحداً: يُبرهن على أولها فقط.
  const strings = [...line.matchAll(/"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|`(?:[^`\\]|\\.)*`/g)].map((s) => [s.index, s.index + s[0].length] as const)
  const seen = new Set<number>()
  // تُحفظ أعلام النمط الأصلي (i مثلاً)؛ إسقاطها يغيّر التطابق الأول.
  for (const match of line.matchAll(new RegExp(rule.sink.source, `${rule.sink.flags.replace('g', '')}g`))) {
    const literal = strings.findIndex(([from, to]) => match.index >= from && match.index < to)
    if (literal >= 0) {
      if (seen.has(literal)) continue
      seen.add(literal)
    }
    const expr = rule.expr ? rule.expr(line, match as RegExpExecArray) : line
    if (expr == null) continue
    proof = constantOnlyProof(code, index, expr, family)
    if (!proof) return null
  }
  return proof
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
