/** يكتب سجلات security-audit من أحكام بوابات التحقق. لا يحكم بنفسه ولا ينسب عملاً لوكيل لم يعمل. */

import { mkdir } from 'node:fs/promises'
import path from 'node:path'
import type { Finding } from '../domain/finding'
import type { StackProfile } from '../domain/events'
import type { FileEntry } from '../domain/events'
import { auditFailure, dispatchAuditTool } from '../agents/audit-dispatch'
import { companionsForStack } from './bind'
import { loadSkillPack } from './load'
import { AUDIT_DIR, loadValidators } from './audit-tools'

/** معرّف بوابات أخطبوط التي تكتب السجل. ليس وكيلاً نموذجياً. */
const CHECKER = 'octopus-gates'

export interface AuditSummary {
  summaryAr: string
  summaryEn: string
  confirmed: number
  needsValidation: number
  rejected: number
  hardening: number
  validatorsPassed: boolean
}

export async function runSecurityAudit(options: {
  /** مجلد حالة المشروع خارج المستودع. */
  stateDir: string
  root: string
  skillDir: string
  /** نتائج مرّت على بوابات التحقق (المقبولة والمرفوضة معاً). */
  findings: Finding[]
  stack: StackProfile
  files: FileEntry[]
}): Promise<AuditSummary> {
  const pack = await loadSkillPack(options.skillDir)
  if (!pack) {
    return empty('حزمة security-audit غير موجودة، ولم يُكتب تدقيق.', 'The security-audit pack is missing, so no audit was written.')
  }
  // الكاتب الآمن يشترط وجود الجذر؛ مجلد الحالة يُنشأ هنا لا داخل المشروع.
  await mkdir(options.stateDir, { recursive: true })
  let priorFindings: unknown = null
  let priorLedger: unknown = null
  try {
    priorFindings = valueOf(await dispatchAuditTool('read_audit', { file: 'findings.json' }, options.stateDir, options.skillDir))
    priorLedger = valueOf(await dispatchAuditTool('read_audit', { file: 'coverage-ledger.json' }, options.stateDir, options.skillDir))
  } catch (error) {
    const message = auditFailure(error)
    return empty(`تعذّرت قراءة تدقيق سابق بأمان: ${message}`, `A previous audit file could not be read safely: ${message}`)
  }
  const priorFingerprints = new Set(fingerprintsOf(priorFindings))
  const { ledger: ledgerValidator } = loadValidators(pack)
  const canonical = ledgerValidator.canonicalCoverageId
  if (!canonical) return empty('مدقق السجل لا يصدّر معرّف التغطية.', 'The ledger validator does not export a coverage id.')

  const companions = companionsForStack(options.stack)
  const records: unknown[] = []
  const units: Array<Record<string, unknown>> = []
  const enginesUsed = new Set<string>()
  let hardening = 0
  for (const finding of options.findings) {
    const check = finding.verification
    if (!check) continue
    if (check.verdict === 'hardening') {
      hardening++
      continue
    }
    if (!finding.file || finding.file.includes(':') || finding.file.includes('\\')) continue
    check.engines.forEach((engine) => enginesUsed.add(engine))
    const fingerprint = safeFingerprint(finding.fingerprint, finding.ruleId)
    const title = finding.copy?.titleEn || finding.title
    const description = finding.copy?.explanationEn || finding.explanation
    const line = finding.line ?? 1
    const trace = traceOf(finding)
    const evidence = check.engines.map((engine) => ({ file: finding.file, line, description: `Reported independently by engine ${engine}.` }))
    if (check.verdict === 'confirmed') {
      records.push(confirmedRecord(finding, fingerprint, title, description, trace, evidence))
    } else if (check.verdict === 'rejected') {
      records.push({ verdict: 'rejected', fingerprint, title, description, claimed_root_cause: finding.ruleId, trace, evidence, reason: check.reason })
    } else {
      records.push({
        verdict: 'needs_validation', fingerprint, title, description, claimed_root_cause: finding.ruleId, trace, evidence,
        blockers: [check.reason],
        validation_plan: { local: 'Write a unit test that drives untrusted input to the cited sink in an isolated sandbox and observe the result.' }
      })
    }
    const refs = {
      surface: finding.file,
      boundary: `source-${fingerprint}`,
      subsystem: options.stack.languages[0] ?? 'app',
      attack_class: companions[0] ?? 'ATTACK-CLASSES.md'
    }
    const prior = priorFingerprints.has(fingerprint) ? 'prior_needs_validation' : 'new'
    units.push(check.verdict === 'confirmed'
      ? coveredUnit(canonical, refs, finding.file, fingerprint, check.engines)
      : blockedUnit(canonical, refs, finding.file, fingerprint, prior, check.engines, check.reason))
  }
  const gate4 = options.findings.map((finding) => finding.verification?.gates.execution.status)
  const executed = gate4.filter((status) => status === 'pass' || status === 'fail').length
  const reproduced = gate4.filter((status) => status === 'pass').length
  const seenFingerprints = new Set<string>()
  const uniqueRecords = records.filter((record) => {
    const fingerprint = String((record as { fingerprint?: string }).fingerprint ?? '')
    if (!fingerprint || seenFingerprints.has(fingerprint)) return false
    seenFingerprints.add(fingerprint)
    return true
  })
  uniqueRecords.sort((a, b) => String((a as { fingerprint: string }).fingerprint).localeCompare(String((b as { fingerprint: string }).fingerprint)))
  units.sort((a, b) => String(a.coverage_id).localeCompare(String(b.coverage_id)))
  const uniqueUnits = dedupeUnits(units)
  const findingCheck = await dispatchAuditTool('validate_findings', { records: uniqueRecords }, options.stateDir, options.skillDir) as { ok?: boolean; errors?: string[] }
  const ledgerCheck = await dispatchAuditTool('validate_coverage', { units: uniqueUnits }, options.stateDir, options.skillDir) as { ok?: boolean; errors?: string[] }
  const findingErrors = findingCheck.errors ?? ['validator missing']
  const ledgerErrors = ledgerCheck.errors ?? ['validator missing']
  const validatorsPassed = findingCheck.ok === true && ledgerCheck.ok === true
  try {
    await dispatchAuditTool('write_audit', { file: 'run-metadata.json', value: {
      run_id: 'octopus-security-audit',
      repo: path.basename(options.root),
      target: options.root,
      source_ref: 'working-tree',
      profile: 'quick',
      scope_paths: options.files.filter((file) => file.zone === 'project').slice(0, 40).map((file) => file.path),
      budget: null,
      execution_policy: executed > 0 ? 'static-analysis-with-sandboxed-poc' : 'static-analysis-only',
      selected_companion_files: companions,
      prior_run_paths: priorLedger ? [AUDIT_DIR] : [],
      shared_file_owners: { ledger: CHECKER, findings: CHECKER },
      run_status: validatorsPassed ? 'complete' : 'incomplete',
      incomplete_reason: validatorsPassed ? null : 'validator_rejected_records',
      // المحركات التي عملت فعلاً في هذه الجولة، لا أسماء أدوار.
      engines_run: [...enginesUsed].sort(),
      record_checker: CHECKER,
      // الملاحظة تتبع ما جرى فعلاً في البوابة 4، لا نصاً ثابتاً (V07).
      note: executed > 0
        ? `Static analysis plus ${executed} sandboxed proof test(s) in Docker without network; ${reproduced} reproduced.`
        : 'Static analysis only. No exploit payload was executed. Gate 4 (execution) was not run.'
    } }, options.stateDir, options.skillDir)
    await dispatchAuditTool('write_audit', { file: 'findings.json', value: uniqueRecords }, options.stateDir, options.skillDir)
    await dispatchAuditTool('write_audit', { file: 'coverage-ledger.json', value: uniqueUnits }, options.stateDir, options.skillDir)
    await dispatchAuditTool('write_audit', { file: 'architecture.json', value: {
      languages: options.stack.languages,
      frameworks: options.stack.frameworks,
      companions,
      hardening,
      prior_records: priorFingerprints.size
    } }, options.stateDir, options.skillDir)
  } catch (error) {
    const message = auditFailure(error)
    return empty(`تعذّرت كتابة التدقيق بأمان: ${message}`, `The audit files could not be written safely: ${message}`)
  }
  const counts = countVerdicts(uniqueRecords)
  const summaryAr = validatorsPassed
    ? `تدقيق security-audit: ${counts.confirmed} مؤكد بشاهدين مستقلين، ${counts.needs_validation} بانتظار تحقق، ${counts.rejected} مرفوض، و${hardening} ملاحظة تحصين. ${executed > 0 ? `نُفّذ ${executed} اختبار إثبات معزول، تكرر منها ${reproduced}.` : 'لم يُنفَّذ أي استغلال.'}`
    : `تدقيق security-audit ناقص: المدقق رفض السجلات (${findingErrors.length} نتائج، ${ledgerErrors.length} تغطية). لم يُدّعَ الاكتمال. ${[...findingErrors, ...ledgerErrors].slice(0, 3).join(' | ')}`
  const summaryEn = validatorsPassed
    ? `security-audit: ${counts.confirmed} confirmed by two independent engines, ${counts.needs_validation} need validation, ${counts.rejected} rejected, and ${hardening} hardening notes. ${executed > 0 ? `${executed} sandboxed proof test(s) ran; ${reproduced} reproduced.` : 'No exploit was executed.'}`
    : `security-audit is incomplete: validators rejected the records (${findingErrors.length} findings, ${ledgerErrors.length} coverage). Completeness was not claimed. ${[...findingErrors, ...ledgerErrors].slice(0, 3).join(' | ')}`
  return { summaryAr, summaryEn, confirmed: counts.confirmed, needsValidation: counts.needs_validation, rejected: counts.rejected, hardening, validatorsPassed }
}

function traceOf(finding: Finding): Array<Record<string, unknown>> {
  const flow = finding.verification?.flow
  if (flow?.length) {
    // المخطط يسمي المصدر entrypoint.
    return flow.map((step) => ({ kind: step.kind === 'source' ? 'entrypoint' : step.kind, file: step.file ?? finding.file, line: step.line, scope: 'source', description: `${step.kind}: ${step.name}` }))
  }
  return [{ kind: 'sink', file: finding.file, line: finding.line ?? 1, scope: 'source', description: 'Construct located in source by static analysis.' }]
}

function valueOf(result: unknown): unknown {
  if (!result || typeof result !== 'object' || !('value' in result)) return null
  return (result as { value?: unknown }).value ?? null
}

function empty(summaryAr: string, summaryEn: string): AuditSummary {
  return { summaryAr, summaryEn, confirmed: 0, needsValidation: 0, rejected: 0, hardening: 0, validatorsPassed: false }
}

function blockedUnit(
  canonical: (refs: Record<string, string>) => string,
  refs: Record<string, string>,
  file: string,
  fingerprint: string,
  prior: string,
  engines: string[],
  reason: string
): Record<string, unknown> {
  const attempts = engines.slice(0, 2).map((engine, index) => ({
    wave: index + 1,
    status: 'blocked',
    agent_id: engine,
    reviewed_paths: [file],
    local_checks: [sourceCheck(engine, file, `Engine ${engine} reported this location. Target not executed.`)],
    result_fingerprints: [],
    unresolved: [`Candidate ${fingerprint}: ${reason}`.slice(0, 300)],
    reassignment_reason: 'Verification gates did not reach a confirmed verdict.'
  }))
  return {
    coverage_id: canonical(refs),
    canonical_refs: refs,
    surface: refs.surface,
    boundary: `Source review ${fingerprint}`,
    subsystem: refs.subsystem,
    attack_class: refs.attack_class,
    starting_paths: [file],
    ordinary_attack_class_block: 'ATTACK-CLASSES.md',
    selected_companion_blocks: [refs.attack_class],
    excluded_blocks: [],
    prior_status: prior,
    attempts,
    wave: attempts.length + 1,
    status: 'blocked',
    agent_id: CHECKER,
    reviewed_paths: [file],
    local_checks: [sourceCheck(CHECKER, file, reason.slice(0, 300))],
    result_fingerprints: [],
    unresolved: [`Needs validation for ${fingerprint}; not covered.`]
  }
}

function sourceCheck(agentId: string, file: string, result: string) {
  return {
    agent_id: agentId,
    reviewed_paths: [file],
    invariant: 'Confirmation needs a code line, two independent engines, and a traced flow for injection classes.',
    method: 'source',
    result,
    artifact: null
  }
}

function dedupeUnits(units: Array<Record<string, unknown>>): Array<Record<string, unknown>> {
  const seen = new Set<string>()
  const out: Array<Record<string, unknown>> = []
  for (const unit of units) {
    const id = String(unit.coverage_id)
    if (seen.has(id)) continue
    seen.add(id)
    out.push(unit)
  }
  return out
}

function severityScore(value: string): 'informational' | 'low' | 'medium' | 'high' | 'critical' {
  if (value === 'critical' || value === 'high' || value === 'medium' || value === 'low') return value
  return 'informational'
}

function confirmedRecord(
  finding: Finding,
  fingerprint: string,
  title: string,
  description: string,
  trace: Array<Record<string, unknown>>,
  evidence: Array<Record<string, unknown>>
): Record<string, unknown> {
  const score = severityScore(finding.severity)
  const confidence = finding.verification?.flow ? 'high' : 'medium'
  const gates = finding.verification?.gates
  return {
    verdict: 'confirmed',
    fingerprint,
    title,
    description,
    root_cause: finding.verification?.cwe ?? finding.ruleId,
    intended_behavior: 'Untrusted input must not reach this construct, and insecure literals must not ship.',
    trace,
    evidence,
    conditions: [],
    execution: {
      // وصف التنفيذ من دليل البوابة 4 لهذه النتيجة نفسها (V07-b).
      attacker_perspective: gates?.execution.status === 'pass' || gates?.execution.status === 'fail'
        ? 'Sandboxed proof test in Docker without network, plus static analysis.'
        : 'Static analysis of the repository; no live caller.',
      payloads: gates?.execution.status === 'pass' || gates?.execution.status === 'fail'
        ? [`Sandboxed proof payload for ${finding.verification?.cls ?? 'this class'}: ${gates.execution.status}.`]
        : ['None. Static analysis only.'],
      instructions: [
        `Gate 1 (source): ${gates?.source.detail ?? 'n/a'}`,
        `Gate 2 (flow): ${gates?.flow.detail ?? 'n/a'}`,
        `Gate 3 (independent engines): ${gates?.corroboration.detail ?? 'n/a'}`,
        `Gate 4 (execution): ${gates?.execution.detail ?? 'n/a'}`
      ],
      observed_result: finding.verification?.reason ?? 'Confirmed by verification gates.'
    },
    remediation: { strategy: finding.copy?.suggestionEn || finding.suggestion || 'Change the cited line.' },
    severity: {
      likelihood: { score, reason: 'Derived from the rule class and the traced flow.' },
      impact: { score, reason: 'Impact is limited to what static analysis shows.' },
      overall_severity: score
    },
    confidence: { score: confidence, reason: finding.verification?.flow ? 'Two independent engines and a traced source-to-sink flow.' : 'Two independent engines on a literal value.' }
  }
}

function coveredUnit(
  canonical: (refs: Record<string, string>) => string,
  refs: Record<string, string>,
  file: string,
  fingerprint: string,
  engines: string[]
): Record<string, unknown> {
  return {
    coverage_id: canonical(refs),
    canonical_refs: refs,
    surface: refs.surface,
    boundary: `Source review ${fingerprint}`,
    subsystem: refs.subsystem,
    attack_class: refs.attack_class,
    starting_paths: [file],
    ordinary_attack_class_block: 'ATTACK-CLASSES.md',
    selected_companion_blocks: [refs.attack_class],
    excluded_blocks: [],
    prior_status: 'new',
    attempts: [],
    wave: 1,
    status: 'covered',
    agent_id: CHECKER,
    reviewed_paths: [file],
    local_checks: [sourceCheck(CHECKER, file, `Confirmed by independent engines: ${engines.join(', ')}. No program was started.`)],
    result_fingerprints: [],
    unresolved: []
  }
}

function safeFingerprint(value: string, ruleId: string): string {
  const cleaned = value.replace(/[^A-Za-z0-9._:/@+-]/g, '')
  if (/^[A-Za-z0-9]/.test(cleaned) && cleaned.length > 0) return cleaned.slice(0, 80)
  const fallback = ruleId.replace(/[^A-Za-z0-9._:/@+-]/g, '')
  return /^[A-Za-z0-9]/.test(fallback) ? fallback : `f${fallback}`
}

function fingerprintsOf(value: unknown): string[] {
  if (!Array.isArray(value)) return []
  return value.flatMap((item) => (item && typeof item === 'object' && 'fingerprint' in item && typeof item.fingerprint === 'string' ? [item.fingerprint] : []))
}

function countVerdicts(records: unknown[]): { confirmed: number; needs_validation: number; rejected: number } {
  const counts = { confirmed: 0, needs_validation: 0, rejected: 0 }
  for (const record of records) {
    if (!record || typeof record !== 'object' || !('verdict' in record)) continue
    const verdict = (record as { verdict?: string }).verdict
    if (verdict === 'confirmed' || verdict === 'needs_validation' || verdict === 'rejected') counts[verdict]++
  }
  return counts
}
