/** ربط كل نتيجة بمحركها وفئتها. الفئة هي ادعاء المحرك الذي وجدها، لا حكم التحقق. */

import type { Finding } from '../domain/finding'
import type { Engine } from '../domain/verification'

export function engineOf(finding: Finding): Engine {
  // هوية المحرك من أصل النتيجة لا من معرّف القاعدة: نتيجة النموذج تبقى نموذجاً مهما سمّت قاعدتها.
  if (finding.id.startsWith('m_') || finding.ruleId.startsWith('model.')) return 'model'
  if (finding.ruleId.startsWith('sem.')) return 'semantic'
  if (finding.ruleId.startsWith('arch.')) return 'architecture'
  if (finding.agentId === 'semgrep' || finding.ruleId.startsWith('semgrep-')) return 'semgrep'
  if (finding.agentId === 'sarif' || finding.ruleId.startsWith('sarif-')) return 'sarif'
  if (finding.agentId === 'gitleaks' || finding.ruleId.startsWith('gitleaks-')) return 'gitleaks'
  if (finding.ruleId === 'npm-audit' || finding.ruleId.startsWith('osv-')) return 'dependency'
  if (finding.ruleId === 'registry-newer' || finding.agentId === 'library-registry') return 'registry'
  if (finding.ruleId === 'antivirus-hit' || finding.agentId === 'binary') return 'binary'
  if (finding.id.startsWith('m_')) return 'model'
  if (PROJECT_RULES.has(finding.ruleId)) return 'project-rule'
  return 'catalog'
}

/** قواعد مستوى المشروع: ملاحظات تحصين لا ثغرات. */
export const PROJECT_RULES = new Set(['no-tests', 'wildcard-deps', 'docker-latest', 'typescript-without-config', 'tracked-env'])

/** قواعد تحصين بلا فئة ثغرة: تُعرض ملاحظةً ولا تدخل سجل الثغرات. */
export const HARDENING_RULES = new Set(['no-tests', 'wildcard-deps', 'typescript-without-config', 'registry-newer'])

const DIRECT: Array<[RegExp, string]> = [
  [/^(?:js-eval|sec\.topic\.(?:ssti))$/, 'code-injection'],
  [/^(?:sql-concat|sec\.topic\.sqli)$/, 'sqli'],
  [/^(?:tls-disable|sec\.topic\.tls)$/, 'tls'],
  [/^(?:hardcoded-secret-\w+|sec\.topic\.secrets|sec\.topic\.ci-secret|tracked-env)$/, 'secret'],
  [/^(?:dom-innerhtml|react-raw-html|sec\.topic\.xss|sec\.topic\.markdown-xss)$/, 'xss'],
  [/^sec\.topic\.command-injection$/, 'command-injection'],
  [/^sec\.topic\.deserialization$/, 'deserialization'],
  [/^(?:sec\.topic\.path-traversal|sec\.topic\.zip-slip)$/, 'path-traversal'],
  [/^(?:sec\.topic\.container-root|docker-root)$/, 'container-root'],
  [/^(?:sec\.topic\.image-pin|docker-latest)$/, 'image-pin'],
  [/^sec\.topic\.debug-endpoint$/, 'debug'],
  [/^(?:npm-audit|osv-.+)$/, 'vulnerable-dependency'],
  [/^sem\.secret\./, 'secret'],
  // معرّفات CodeQL القياسية (js/…, py/…, go/…) المستوردة عبر SARIF.
  [/^sarif-\w+\/sql-injection$/, 'sqli'],
  [/^sarif-\w+\/(?:code-injection|unsafe-code-construction)$/, 'code-injection'],
  [/^sarif-\w+\/(?:command-line-injection|command-injection|shell-command-injection-from-environment)$/, 'command-injection'],
  [/^sarif-\w+\/(?:path-injection|zipslip)$/, 'path-traversal'],
  [/^sarif-\w+\/(?:xss|reflected-xss|reflective-xss|stored-xss|xss-through-dom)$/, 'xss'],
  [/^sarif-\w+\/unsafe-deserialization$/, 'deserialization'],
  [/^sarif-\w+\/(?:hardcoded-credentials|hardcoded-credential)$/, 'secret'],
  [/^gitleaks-/, 'secret'],
  // قواعد semgrep المحلية (catalog/semgrep/offline.yml): فئة صريحة لكل قاعدة لا تخمين من نص السطر.
  [/^semgrep-octopus-(?:eval|new-function|py-eval)$/, 'code-injection'],
  [/^semgrep-octopus-innerhtml$/, 'xss'],
  [/^semgrep-octopus-(?:js-tls-off|verify-false|go-insecure-tls)$/, 'tls'],
  [/^semgrep-octopus-(?:js|go)-sql-concat$|^semgrep-octopus-py-sql-fstring$/, 'sqli'],
  [/^semgrep-octopus-(?:js-child-exec|py-shell-true|py-os-system|go-shell)$/, 'command-injection'],
  [/^semgrep-octopus-(?:py-pickle|py-yaml-load)$/, 'deserialization'],
  [/^semgrep-octopus-py-debug$/, 'debug']
]

/** كلمات السطر نفسه لقواعد الكتالوج العامة (lang.*.security مثلاً) التي تغطي أكثر من فئة. */
const BY_TEXT: Array<[RegExp, string]> = [
  [/\beval\s*\(|new\s+Function\s*\(|(?<![\w.])exec\s*\(/, 'code-injection'],
  [/shell\s*=\s*True|os\.system|child_process|exec\.Command|Runtime\.getRuntime|shell_exec|passthru/, 'command-injection'],
  [/pickle\.loads?|yaml\.load|marshal\.load|unserialize|ObjectInputStream|BinaryFormatter|Marshal\.load/, 'deserialization'],
  [/innerHTML|outerHTML|dangerouslySetInnerHTML|document\.write|template\.HTML/, 'xss'],
  [/rejectUnauthorized|verify\s*=\s*False|InsecureSkipVerify|VERIFY_NONE|SSL_VERIFYPEER|TrustAllCerts|ValidationCallback/, 'tls'],
  [/\b(?:SELECT|INSERT|UPDATE|DELETE)\b/i, 'sqli'],
  [/^\s*USER\s+(?:root|0)\b/i, 'container-root']
]

const SEMANTIC_CLASS: Record<string, string> = {
  'sem.js.eval': 'code-injection', 'sem.py.eval': 'code-injection',
  'sem.py.shell': 'command-injection', 'sem.js.exec': 'command-injection', 'sem.go.shell': 'command-injection',
  'sem.sql.concat': 'sqli', 'sem.js.html': 'xss', 'sem.py.deser': 'deserialization',
  'sem.py.path': 'path-traversal', 'sem.js.path': 'path-traversal', 'sem.py.pathlib': 'path-traversal', 'sem.go.path': 'path-traversal',
  'sem.js.send-html': 'xss', 'sem.go.html': 'xss', 'sem.template.raw': 'xss', 'sem.py.flask-return': 'xss', 'sem.js.html-return': 'xss',
  'sem.js.function': 'code-injection', 'sem.sql.exec-var': 'sqli', 'sem.js.exec-alias': 'command-injection',
  'sem.js.exec-var': 'command-injection', 'sem.js.send-var': 'xss', 'sem.js.unserialize': 'deserialization', 'sem.go.fprint-var': 'xss', 'sem.py.response-html': 'xss',
  'sem.js.path-var': 'path-traversal', 'sem.py.path-var': 'path-traversal', 'sem.go.path-var': 'path-traversal',
  'sem.js.tls': 'tls', 'sem.py.tls': 'tls', 'sem.go.tls': 'tls', 'sem.py.debug': 'debug',
  'sem.java.sql': 'sqli', 'sem.java.exec': 'command-injection', 'sem.java.path': 'path-traversal', 'sem.java.xss': 'xss',
  'sem.docker.root': 'container-root', 'sem.docker.latest': 'image-pin'
}

export function classOf(finding: Finding, lineText: string | null): string {
  const semantic = SEMANTIC_CLASS[finding.ruleId]
  if (semantic) return semantic
  // نتيجة النموذج: البادئة model. تحفظ هوية المحرك، والفئة من بقية المعرّف (N08). sem.* لا تُقبل منه.
  const rule = finding.ruleId.startsWith('model.') ? finding.ruleId.slice(6) : finding.ruleId
  if (rule !== finding.ruleId && rule.startsWith('sem.')) return `rule:${finding.ruleId}`
  for (const [pattern, cls] of DIRECT) {
    if (!pattern.test(rule)) continue
    // من النموذج تُقبل فئات التدفق فقط؛ فئات الدليل الحرفي أو الاعتماديات تبقى لمحركاتها.
    if (rule !== finding.ruleId && !FLOW.has(cls)) return `rule:${finding.ruleId}`
    return cls
  }
  if (/^(?:lang\.[\w-]+\.(?:security|reliability)|fw\.[\w-]+\.security|semgrep-.+)$/.test(finding.ruleId) && lineText) {
    for (const [pattern, cls] of BY_TEXT) if (pattern.test(lineText)) return cls
  }
  return `rule:${finding.ruleId}`
}

/** فئات يمكن تأكيدها بالقيمة الحرفية وحدها مع شاهد ثانٍ. */
export const LITERAL = new Set(['secret', 'tls', 'debug', 'container-root', 'image-pin'])
/** فئات تحتاج مسار تدفق من مصدر غير موثوق. */
export const FLOW = new Set(['code-injection', 'command-injection', 'sqli', 'xss', 'deserialization', 'path-traversal'])

/** الفئة تنطبق على هذا النوع من الملفات؟ تمنع مثلاً «حقن SQL» داخل ملف Markdown. */
export function classFitsFile(cls: string, file: string): boolean {
  const base = file.split('/').pop() ?? file
  const ext = base.includes('.') ? base.split('.').pop()!.toLowerCase() : ''
  const doc = ['md', 'markdown', 'txt', 'rst', 'adoc', 'html', 'htm', 'svg', 'csv'].includes(ext)
  if (cls === 'container-root' || cls === 'image-pin') return /dockerfile|containerfile/i.test(base)
  if (FLOW.has(cls)) return !doc || (cls === 'xss' && (ext === 'html' || ext === 'htm' || ext === 'svg'))
  return true
}
