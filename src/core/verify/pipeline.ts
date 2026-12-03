/**
 * خط التحقق: يجمع ادعاءات كل المحركات على (ملف، سطر، فئة) ثم يمرّرها على أربع بوابات.
 * القاعدة: لا تأكيد من محرك واحد، ولا تأكيد لحقن بلا مسار تدفق، ولا شيء من تعليق أو سطر مفقود.
 * البوابات تُسقط أو تُبقي «يحتاج تحقق»؛ لا ترفع نتيجة بلا شاهد مستقل.
 */

import { createHash } from 'node:crypto'
import { familyOf, isTestOrFixturePath, stripComments, stripStrings } from '../analysis/lexer'
import { CWE, type SemanticFinding, type VulnClass } from '../analysis/semantic'
import type { Finding } from '../domain/finding'
import type { Engine, GateResult, Verification, Verdict } from '../domain/verification'
import { classFitsFile, classOf, engineOf, FLOW, HARDENING_RULES, LITERAL } from './classify'
import type { SinkReach } from '../analysis/callgraph'

/** نتيجة البوابة 4 لكل مصرف: PoC نُفِّذ في حاوية معزولة. */
export interface ExecutionEvidence {
  status: 'pass' | 'fail' | 'not_run'
  detail: string
}

export interface ModelVote {
  file: string
  line: number
  cls: string
  verdict: 'supported' | 'refuted'
  reason: string
}

export interface VerifyInput {
  findings: Finding[]
  semantic: SemanticFinding[]
  /** نصوص الملفات كما قرأها الجرد. */
  texts: Map<string, string>
  modelVotes?: ModelVote[]
  /** وصول المدخل بين الدوال والملفات، بمفتاح ملف:سطر:فئة. */
  reach?: Map<string, SinkReach>
  /** أدلة التنفيذ المعزول، بالمفتاح نفسه. */
  execution?: Map<string, ExecutionEvidence>
}

export interface VerifyOutput {
  kept: Finding[]
  rejected: Finding[]
  summary: { confirmed: number; needsValidation: number; rejected: number; hardening: number; structural: number }
}

interface Cluster {
  file?: string
  line?: number
  cls: string
  members: Array<{ finding: Finding; engine: Engine }>
  semantic: SemanticFinding[]
}

const pass = (detail: string): GateResult => ({ status: 'pass', detail })
const fail = (detail: string): GateResult => ({ status: 'fail', detail })
const na = (detail: string): GateResult => ({ status: 'n/a', detail })

function lineOf(texts: Map<string, string>, file: string | undefined, line: number | undefined): { raw: string | null; code: string | null } {
  if (!file) return { raw: null, code: null }
  const text = texts.get(file)
  if (text == null) return { raw: null, code: null }
  if (!line) return { raw: text, code: text }
  const raw = text.split('\n')[line - 1]
  if (raw == null) return { raw: null, code: null }
  const code = stripComments(text, familyOf(file))[line - 1] ?? ''
  return { raw, code }
}

function sameSpot(a: Cluster, file: string | undefined, line: number | undefined, cls: string): boolean {
  if (a.cls !== cls || a.file !== file) return false
  if (a.line == null || line == null) return true
  return a.line === line
}

/**
 * ثغرة واحدة لها سطران: الدمج (sql = "..." + x) والتنفيذ (db.execute(sql)). الشاهد الدلالي يُبلّغ عند
 * المصرف، وقد يشير محرك آخر إلى سطر الدمج. عنقود بلا شاهد دلالي يقع سطره على خطوة في مسار تدفق
 * دلالي من الفئة والملف نفسيهما يُضم إلى عنقود المصرف شاهداً مستقلاً، فلا يُعدّ ثغرتين ولا يضيع التأكيد.
 */
function mergeFlowWitnesses(clusters: Cluster[]): void {
  for (const sink of clusters) {
    for (const item of sink.semantic) {
      // فقط استعلام بُني في سطر ونُفِّذ في آخر (المعامل نفسه)؛ مصرف مستقل على سطر انتشار في فئة
      // أخرى (insertAdjacentHTML ثم document.write) يبقى نتيجة منفصلة (مراجعة Codex).
      if (item.ruleId !== 'sem.sql.exec-var') continue
      const steps = new Set((item.flow ?? []).filter((step) => step.kind !== 'sink' && (step.file ?? item.file) === item.file).map((step) => step.line))
      if (steps.size === 0) continue
      for (let index = clusters.length - 1; index >= 0; index--) {
        const other = clusters[index]
        if (other === sink || other.semantic.length > 0 || other.cls !== sink.cls || other.file !== sink.file || other.line == null || !steps.has(other.line)) continue
        sink.members.push(...other.members)
        clusters.splice(index, 1)
      }
    }
  }
}

/** اسم مصدر طلب صريح (لا معامل دالة). */
const REQUEST_NAME = /\b(?:req|request|r)\.|\bprocess\.argv|\bsys\.argv|\binput\s*\(|\bos\.Args|location\.|document\.cookie/

export function verifyFindings(input: VerifyInput): VerifyOutput {
  const clusters: Cluster[] = []
  for (const finding of input.findings) {
    const engine = engineOf(finding)
    const cls = classOf(finding, lineOf(input.texts, finding.file, finding.line).raw)
    // كل إنذار اعتمادية مستقل (حزمة مختلفة في الملف نفسه بلا سطر).
    let cluster = engine === 'dependency' ? undefined : clusters.find((item) => sameSpot(item, finding.file, finding.line, cls))
    if (!cluster) {
      cluster = { file: finding.file, line: finding.line, cls, members: [], semantic: [] }
      clusters.push(cluster)
    }
    if (cluster.line == null && finding.line != null) cluster.line = finding.line
    cluster.members.push({ finding, engine })
  }
  for (const item of input.semantic) {
    const cluster = clusters.find((entry) => sameSpot(entry, item.file, item.line, item.cls))
    if (cluster) cluster.semantic.push(item)
  }
  mergeFlowWitnesses(clusters)

  const kept: Finding[] = []
  const rejected: Finding[] = []
  const summary = { confirmed: 0, needsValidation: 0, rejected: 0, hardening: 0, structural: 0 }
  for (const cluster of clusters) {
    const verification = judge(cluster, input)
    const representative = withEvidenceSeverity(pickRepresentative(cluster), cluster, verification.verdict)
    const finding: Finding = { ...representative, verification }
    if (verification.verdict === 'rejected') {
      rejected.push(finding)
      summary.rejected++
      continue
    }
    if (verification.verdict === 'confirmed') summary.confirmed++
    else if (verification.verdict === 'hardening') summary.hardening++
    else if (verification.verdict === 'structural') summary.structural++
    else summary.needsValidation++
    kept.push(finding)
  }
  return { kept, rejected, summary }
}

const SEVERITY_ORDER = ['critical', 'high', 'medium', 'low', 'info'] as const

/**
 * تطابق رمز من الكتالوج (info) قد يمثّل عنقوداً أثبت المحلل الدلالي فيه تدفقاً:
 * الخطورة تتبع أقوى دليل في العنقود لا أول محرك ادّعاه.
 */
function withEvidenceSeverity(finding: Finding, cluster: Cluster, verdict: Verdict): Finding {
  if (verdict !== 'confirmed' && verdict !== 'needs_validation') return finding
  const traced = cluster.semantic.filter((item) => item.flow || item.literal)
  if (traced.length === 0) return finding
  const best = traced.map((item) => item.severity).sort((a, b) => SEVERITY_ORDER.indexOf(a) - SEVERITY_ORDER.indexOf(b))[0]
  return SEVERITY_ORDER.indexOf(best) < SEVERITY_ORDER.indexOf(finding.severity) ? { ...finding, severity: best } : finding
}

function pickRepresentative(cluster: Cluster): Finding {
  const order = ['critical', 'high', 'medium', 'low', 'info']
  const sorted = [...cluster.members].sort((a, b) => order.indexOf(a.finding.severity) - order.indexOf(b.finding.severity))
  const best = sorted[0].finding
  // اقتراح الرقعة الآمنة يُحفظ من أي عضو يملكها.
  const patch = cluster.members.find((member) => member.finding.safePatch)?.finding.safePatch
  return patch && !best.safePatch ? { ...best, safePatch: patch } : best
}

function judge(cluster: Cluster, input: VerifyInput): Verification {
  const engines = [...new Set(cluster.members.map((member) => member.engine))]
  const cls = cluster.cls
  const cwe = CWE[cls as VulnClass]
  const spot = `${cluster.file}:${cluster.line}:${cluster.cls}`
  const executed = input.execution?.get(spot)
  const execution: GateResult = executed ?? { status: 'not_run', detail: 'No payload or proof test was executed against the target.' }
  const reach = input.reach?.get(spot)
  const ruleIds = cluster.members.map((member) => member.finding.ruleId)

  if (ruleIds.every((id) => id.startsWith('arch.'))) {
    // دليل حتمي من نموذج الشيفرة؛ البوابة 1 تبقى سارية على السطر.
    const { raw } = lineOf(input.texts, cluster.file, cluster.line)
    if (cluster.file && cluster.line && raw == null) {
      return { verdict: 'rejected', cls, engines, gates: { source: fail('The cited line could not be read again.'), flow: na('Structural.'), corroboration: na('Structural.'), execution }, reason: 'Cited line missing.' }
    }
    return {
      verdict: 'structural', cls, engines,
      gates: { source: pass('Location read from the syntax tree.'), flow: na('Structural finding.'), corroboration: na('Deterministic syntax-tree evidence.'), execution },
      reason: cluster.members[0].finding.explanation
    }
  }
  if (ruleIds.every((id) => HARDENING_RULES.has(id))) {
    return {
      verdict: 'hardening', cls, cwe, engines,
      gates: { source: na('Project-level note.'), flow: na('Not an injection class.'), corroboration: na('Hardening notes are not vulnerabilities.'), execution },
      reason: 'Hardening note, not a vulnerability.'
    }
  }

  if (cls === 'vulnerable-dependency') {
    return {
      verdict: 'confirmed', cls, cwe: 'CWE-1395', engines,
      gates: {
        source: pass('The package is declared in the project manifest or lockfile.'),
        flow: na('Reachability of the vulnerable code was not analyzed.'),
        corroboration: pass('Advisory from an authoritative vulnerability database matched the installed version.'),
        execution
      },
      reason: 'Known advisory for the installed version. Reachability not analyzed.'
    }
  }

  // البوابة 1: المصدر.
  const { raw, code } = lineOf(input.texts, cluster.file, cluster.line)
  let source: GateResult
  const byteLevel = engines.every((engine) => engine === 'binary' || engine === 'registry' || engine === 'dependency')
  if (!cluster.file) source = na('Project-level finding without a file.')
  else if (raw == null && byteLevel) source = na('Not a text file; the scanner read its bytes.')
  else if (raw == null && cluster.line == null) source = na('File-level finding.')
  else if (raw == null) source = fail('The cited file or line could not be read again.')
  else if (cluster.line && code != null && code.trim() === '') source = fail('The cited line is a comment or blank, not code.')
  else if (!classFitsFile(cls, cluster.file)) source = fail(`Class ${cls} does not apply to this file type.`)
  else if (cluster.line && code != null && sinkOnlyInString(cls, code) && cluster.semantic.length === 0) source = fail('The matched sink appears only inside a string literal, not as code.')
  // قيمة السر الوحيدة في السطر اسم متغير بيئة ("APP_TEST_TOKEN")، لا سر (وُجد على مشروع حقيقي).
  else if (cls === 'secret' && raw != null && envNameOnly(raw)) source = fail('The quoted value is an environment variable name, not a secret.')
  else source = pass('The cited line exists and is code.')

  const context = cluster.file && isTestOrFixturePath(cluster.file) ? 'test' as const : undefined

  if (source.status === 'fail') {
    return {
      verdict: 'rejected', cls, cwe, engines,
      gates: { source, flow: na('Skipped after gate 1.'), corroboration: na('Skipped after gate 1.'), execution },
      context,
      reason: source.detail
    }
  }

  // دالة غير مصدّرة وكل مواقع استدعائها ثوابت: لا مدخل خارجي يصل إلى المصرف. يُرفض بالدليل ويبقى في قائمة المرفوض.
  if (FLOW.has(cls) && reach?.origin === 'constant-only' && execution.status !== 'pass') {
    return {
      verdict: 'rejected', cls, cwe, engines,
      gates: { source, flow: fail(reach.detail), corroboration: na('Skipped after gate 2.'), execution },
      reach: reach.origin, context,
      reason: `Unreachable by untrusted input: ${reach.detail}`
    }
  }

  // برهان محلي: كل شاهد دلالي أثبت أن متغيرات المصرف لا تُسند إلا ثوابت داخل الدالة.
  const constantProof = cluster.semantic.length > 0 && cluster.semantic.every((item) => item.constantOnly) ? cluster.semantic[0].constantOnly! : null
  if (FLOW.has(cls) && constantProof && reach?.origin !== 'request' && execution.status !== 'pass') {
    return {
      verdict: 'rejected', cls, cwe, engines,
      gates: { source, flow: fail(constantProof), corroboration: na('Skipped after gate 2.'), execution },
      reach: 'constant-only', context,
      reason: `Unreachable by untrusted input: ${constantProof}`
    }
  }

  // البوابة 2: التدفق.
  const localFlow = cluster.semantic.find((item) => item.flow)?.flow ?? null
  const flowEvidence = reach?.origin === 'request' ? reach.trace : localFlow
  let flow: GateResult
  if (LITERAL.has(cls)) flow = na('Literal-value class: the value in source is the evidence.')
  else if (FLOW.has(cls)) {
    if (reach?.origin === 'constant-only') flow = fail(reach.detail)
    else if (reach?.origin === 'request') flow = pass(reach.detail)
    // معامل دالة داخلية غير مصدّرة ولا مستدعٍ يمرّر إليها مدخلاً خارجياً: المعامل ليس مصدراً غير موثوق.
    else if (reach?.origin === 'parameter' && reach.exported === false && localFlow?.[0]?.kind === 'source' && !REQUEST_NAME.test(localFlow[0].name)) {
      flow = fail(`${reach.detail} The function is not exported, so the parameter is not an untrusted entry point.`)
    }
    else flow = localFlow
      ? pass(`Untrusted value traced from line ${localFlow[0].line} (${localFlow[0].name}) to the sink.`)
      : fail('No path from an untrusted source to this sink was traced.')
  } else flow = na('No flow model for this class.')

  // البوابة 3: شاهدان مستقلان.
  const witnesses = new Set<Engine>(engines)
  // شاهد الرفض فقط (witnessOnly) لا يُحسب محركاً مؤيِّداً.
  if (cluster.semantic.some((item) => !item.witnessOnly)) witnesses.add('semantic')
  const votes = (input.modelVotes ?? []).filter((vote) => vote.file === cluster.file && vote.line === cluster.line && vote.cls === cls)
  const supported = votes.find((vote) => vote.verdict === 'supported')
  const refuted = votes.find((vote) => vote.verdict === 'refuted')
  // صوت المدقق النموذجي لا يُحسب إن كان الشاهد الآخر الوحيد نموذجاً أيضاً.
  if (supported && [...witnesses].some((engine) => engine !== 'model')) witnesses.add('model-verifier')
  const independent = [...witnesses]
  const corroboration = independent.length >= 2
    ? pass(`Independent engines agree: ${independent.join(', ')}.`)
    : fail(`Only one engine reported this: ${independent.join(', ') || 'none'}.`)

  const known = LITERAL.has(cls) || FLOW.has(cls)
  let verdict: Verdict = 'needs_validation'
  let reason = 'Needs validation: '
  if (!known) reason += 'no verification model for this rule class.'
  else if (context === 'test') reason += 'located in a test or fixture path.'
  else if (flow.status === 'fail') reason += flow.detail
  else if (execution.status === 'pass') {
    verdict = 'confirmed'
    reason = `Confirmed by execution in an isolated container: ${execution.detail}`
  } else if (execution.status === 'fail') {
    // إثبات نُفِّذ ولم يتكرر يغلب الاتفاق الساكن: لا تأكيد متناقض مع دليل تنفيذ سلبي.
    reason += `proof test ran in an isolated container and did not reproduce: ${execution.detail}`
  } else if (corroboration.status !== 'pass') reason += corroboration.detail
  else {
    verdict = 'confirmed'
    reason = LITERAL.has(cls)
      ? 'Confirmed by two independent engines on a literal value in source. Target not executed.'
      : 'Confirmed statically: two independent engines and a traced source-to-sink flow. Target not executed.'
  }
  if (execution.status === 'fail' && !reason.includes('did not reproduce')) reason += ` Proof test ran but did not reproduce: ${execution.detail}`
  if (refuted && verdict === 'needs_validation') reason += ` Model verifier disputes it: ${refuted.reason.slice(0, 160)}`

  return {
    verdict, cls, cwe, engines: [...witnesses],
    gates: { source, flow, corroboration, execution },
    flow: flowEvidence ?? undefined,
    reach: reach?.origin,
    context,
    reason
  }
}

/** نتائج المحلل الدلالي التي لم يدّعها أي محرك آخر: تُضاف كنتائج مستقلة بمحركها. */
export function semanticAsFindings(items: SemanticFinding[], existing: Finding[], texts: Map<string, string>): Finding[] {
  const out: Finding[] = []
  for (const item of items) {
    if (item.witnessOnly) continue
    const claimed = existing.some((finding) => finding.file === item.file && finding.line === item.line &&
      classOf(finding, lineOf(texts, finding.file, finding.line).raw) === item.cls)
    if (claimed) continue
    const fingerprint = `sem:${item.file}:${item.line}:${item.cls}`
    out.push({
      id: `s_${createHash('sha256').update(fingerprint).digest('hex').slice(0, 16)}`,
      agentId: 'semantic-analyzer',
      ruleId: item.ruleId,
      severity: item.severity,
      title: `${item.cls} (${item.cwe})`,
      explanation: item.flow
        ? `Untrusted data flows from line ${item.flow[0].line} to this sink.`
        : item.literal ? 'Insecure literal value in source.' : 'Sink present; no untrusted source was traced.',
      suggestion: SUGGEST[item.cls],
      file: item.file,
      line: item.line,
      confidence: item.flow || item.literal ? 'medium' : 'low',
      fingerprint
    })
  }
  return out
}

const SUGGEST: Record<VulnClass, string> = {
  'code-injection': 'Remove dynamic evaluation; parse data explicitly.',
  'command-injection': 'Pass an argument array without a shell and validate inputs.',
  sqli: 'Use parameterized queries.',
  xss: 'Use textContent or a vetted sanitizer.',
  deserialization: 'Use a safe format (JSON) or a safe loader.',
  'path-traversal': 'Resolve the path and check it stays inside the allowed directory.',
  secret: 'Move the secret to an environment variable or secret store and rotate it.',
  tls: 'Keep certificate verification enabled.',
  debug: 'Disable debug mode in production settings.',
  'container-root': 'Run the container as a non-root user.',
  'image-pin': 'Pin the base image to a version or digest.'
}

/** كلمات المصرف كما تظهر في الكود. SQL مستثنى لأن نصه حرفي بطبيعته. */
const SINK_CODE: Record<string, RegExp> = {
  'code-injection': /\beval\s*\(|\bnew\s+Function\b|\bexec\s*\(/,
  'command-injection': /\b(?:exec|execSync|system|spawn|popen|Popen|call|run|check_output|Command)\b/,
  xss: /innerHTML|outerHTML|dangerouslySetInnerHTML|document\.write|v-html|\.html\s*\(/,
  deserialization: /pickle|yaml|unserialize|marshal|ObjectInputStream|BinaryFormatter|Marshal/,
  'path-traversal': /\b(?:open|readFile\w*|sendFile|createReadStream|join)\b/
}

/** المصرف يظهر في السطر لكنه يختفي بعد حذف النصوص الحرفية: إذن هو نص لا كود. */
function sinkOnlyInString(cls: string, code: string): boolean {
  const pattern = SINK_CODE[cls]
  if (!pattern) return false
  return pattern.test(code) && !pattern.test(stripStrings(code))
}

/** كل النصوص الحرفية في السطر أسماء متغيرات بيئة بأحرف كبيرة وشرطات سفلية. */
function envNameOnly(line: string): boolean {
  const values = [...line.matchAll(/(['"`])([^'"`]*)\1/g)].map((match) => match[2])
  return values.length > 0 && values.every((value) => /^[A-Z][A-Z0-9]*(?:_[A-Z0-9]+)+$/.test(value))
}
