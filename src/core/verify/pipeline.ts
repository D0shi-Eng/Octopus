/**
 * خط التحقق: يجمع ادعاءات كل المحركات على (ملف، سطر، فئة) ثم يمرّرها على أربع بوابات.
 * القاعدة: لا تأكيد من محرك واحد، ولا تأكيد لحقن بلا مسار تدفق، ولا شيء من تعليق أو سطر مفقود.
 * البوابات تُسقط أو تُبقي «يحتاج تحقق»؛ لا ترفع نتيجة بلا شاهد مستقل.
 */

import { familyOf, isTestOrFixturePath, stripComments } from '../analysis/lexer'
import { CWE, type SemanticFinding, type VulnClass } from '../analysis/semantic'
import type { Finding } from '../domain/finding'
import type { Engine, GateResult, Verification, Verdict } from '../domain/verification'
import { classFitsFile, classOf, engineOf, FLOW, HARDENING_RULES, LITERAL } from './classify'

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
}

export interface VerifyOutput {
  kept: Finding[]
  rejected: Finding[]
  summary: { confirmed: number; needsValidation: number; rejected: number; hardening: number }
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

  const kept: Finding[] = []
  const rejected: Finding[] = []
  const summary = { confirmed: 0, needsValidation: 0, rejected: 0, hardening: 0 }
  for (const cluster of clusters) {
    const verification = judge(cluster, input)
    const representative = pickRepresentative(cluster)
    const finding: Finding = { ...representative, verification }
    if (verification.verdict === 'rejected') {
      rejected.push(finding)
      summary.rejected++
      continue
    }
    if (verification.verdict === 'confirmed') summary.confirmed++
    else if (verification.verdict === 'hardening') summary.hardening++
    else summary.needsValidation++
    kept.push(finding)
  }
  return { kept, rejected, summary }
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
  const execution: GateResult = { status: 'not_run', detail: 'No payload or proof test was executed against the target.' }
  const ruleIds = cluster.members.map((member) => member.finding.ruleId)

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

  // البوابة 2: التدفق.
  const flowEvidence = cluster.semantic.find((item) => item.flow)?.flow ?? null
  let flow: GateResult
  if (LITERAL.has(cls)) flow = na('Literal-value class: the value in source is the evidence.')
  else if (FLOW.has(cls)) flow = flowEvidence
    ? pass(`Untrusted value traced from line ${flowEvidence[0].line} (${flowEvidence[0].name}) to the sink.`)
    : fail('No path from an untrusted source to this sink was traced.')
  else flow = na('No flow model for this class.')

  // البوابة 3: شاهدان مستقلان.
  const witnesses = new Set<Engine>(engines)
  if (cluster.semantic.length > 0) witnesses.add('semantic')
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
  else if (corroboration.status !== 'pass') reason += corroboration.detail
  else if (flow.status === 'fail') reason += flow.detail
  else {
    verdict = 'confirmed'
    reason = LITERAL.has(cls)
      ? 'Confirmed by two independent engines on a literal value in source. Target not executed.'
      : 'Confirmed statically: two independent engines and a traced source-to-sink flow. Target not executed.'
  }
  if (refuted && verdict === 'needs_validation') reason += ` Model verifier disputes it: ${refuted.reason.slice(0, 160)}`

  return {
    verdict, cls, cwe, engines: [...witnesses],
    gates: { source, flow, corroboration, execution },
    flow: flowEvidence ?? undefined,
    context,
    reason
  }
}

/** نتائج المحلل الدلالي التي لم يدّعها أي محرك آخر: تُضاف كنتائج مستقلة بمحركها. */
export function semanticAsFindings(items: SemanticFinding[], existing: Finding[], texts: Map<string, string>): Finding[] {
  const out: Finding[] = []
  for (const item of items) {
    const claimed = existing.some((finding) => finding.file === item.file && finding.line === item.line &&
      classOf(finding, lineOf(texts, finding.file, finding.line).raw) === item.cls)
    if (claimed) continue
    const fingerprint = `sem:${item.file}:${item.line}:${item.cls}`
    out.push({
      id: `s_${Buffer.from(fingerprint).toString('base64url').slice(0, 12)}`,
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
