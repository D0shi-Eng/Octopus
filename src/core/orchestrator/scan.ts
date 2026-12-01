/** جولة الفحص: جرد، اختيار، طابور، نموذج عند وجود مفتاح، ثم تقرير صادق. */

import { existsSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import path from 'node:path'
import type { AgentDefinition } from '../domain/agent'
import type { ScanEvent } from '../domain/events'
import { mergeLimits, type RunLimits } from '../domain/limits'
import type { ScanReport, ScannerStatus } from '../domain/report'
import { RunGuard } from '../guards/run-guard'
import type { StopReason } from '../guards/reasons'
import { runLlmAgent } from '../agents/llm-runner'
import { selectAgents } from '../agents/select'
import { loadMemory, saveMemory } from '../memory/project-memory'
import type { LlmProvider } from '../providers/types'
import { runExternalScanners, type ExternalScan } from '../scanners/external'
import { coverInventory } from '../scanners/cover'
import { auditLibraries } from '../scanners/libraries'
import { detectStack } from '../tools/detect-stack'
import { inventory } from '../tools/inventory'
import { runDeterministic } from './deterministic'
import { honesty } from '../report/honesty'
import { agentSkillText } from '../chat/context'
import { bindAgentSkills } from '../skills/bind'
import { loadSkillPack, readSkillFile } from '../skills/load'
import { runSecurityAudit } from '../skills/run-audit'
import { shortHash } from '../util/hash'
import { analyzeFile, type SemanticFinding } from '../analysis/semantic'
import { semanticAsFindings, verifyFindings, type ModelVote } from '../verify/pipeline'
import { runModelVerifier } from '../verify/model-verifier'
import { FLOW } from '../verify/classify'
import { projectStateDir } from '../state/paths'
import type { Finding } from '../domain/finding'

export interface ScanOptions {
  root: string
  catalog: AgentDefinition[]
  provider?: LlmProvider | null
  model?: string
  limits?: Partial<RunLimits>
  locale?: 'ar' | 'en'
  now?: () => number
  signal?: AbortSignal
  onEvent?: (event: ScanEvent) => void
  external?: (root: string, timeoutMs: number) => Promise<ExternalScan>
  skillDir?: string
  /** جذر مجلد الحالة (افتراضياً userData أو ~/.octopus-state). لا يُكتب شيء داخل المشروع. */
  stateDir?: string
}

export async function scanProject(options: ScanOptions): Promise<ScanReport> {
  const limits = mergeLimits(options.limits)
  const locale = options.locale ?? 'ar'
  const guard = new RunGuard(limits, options.now)
  guard.start()
  const startedAt = new Date().toISOString()
  const emit = options.onEvent ?? (() => undefined)
  emit({ type: 'phase', phase: 'inventory' })
  const listed = await inventory(options.root)
  const projectFiles = listed.files.filter((file) => file.zone === 'project')
  const stack = await detectStack(options.root, projectFiles)
  const plan = selectAgents(options.catalog, stack, limits.maxAgents)
  const memory = await loadMemory(options.root, options.stateDir)
  const selected = new Set([...plan.deterministic, ...plan.llm].map((agent) => agent.id))
  let stopReason: StopReason | null = null
  const stopped = () => {
    if (options.signal?.aborted) {
      stopReason = 'aborted'
      return true
    }
    const decision = guard.poll()
    if (decision.action === 'stop') {
      stopReason = decision.reason
      emit({ type: 'guard', reason: decision.reason })
      return true
    }
    return false
  }
  const covered = await coverInventory(listed.files, locale, stopped)

  emit({ type: 'phase', phase: 'agents', detail: String(plan.deterministic.length) })
  const deterministic = await runDeterministic({
    agents: plan.deterministic,
    root: options.root,
    files: projectFiles,
    stack,
    locale,
    texts: covered.texts,
    memory,
    shouldStop: stopped,
    onAgent: (agent, status, count) => {
      emit({
        type: 'agent',
        agentId: agent.id,
        name: locale === 'ar' ? agent.nameAr : agent.nameEn,
        status,
        count
      })
    }
  })
  const findings = [...deterministic.findings, ...covered.binaryFindings]
  // الماسحات الخارجية مستقلة عن النموذج، فتبدأ الآن بالتوازي بدل انتظار نهاية وكلاء النموذج.
  const external = options.external ?? ((root: string, timeoutMs: number) => runExternalScanners(root, timeoutMs, locale))
  const externalRun = stopped()
    ? null
    : Promise.all([
        external(options.root, limits.commandTimeoutMs),
        auditLibraries(options.root, projectFiles, locale).catch(() => ({
          status: { id: 'library-registry', state: 'failed' as const, detail: locale === 'ar' ? 'تعذّر فحص السجل.' : 'The registry check failed.' },
          findings: [] as Finding[]
        }))
      ])
  const runNotes = [...deterministic.notes]
  for (const finding of findings) emit({ type: 'finding', finding })

  const ran = new Set(deterministic.ran)
  let inputTokens = 0
  let outputTokens = 0
  let costUsd = 0
  let tokensEstimated = false
  let llmFindings = 0
  const modelRan = new Set<string>()
  const provider = options.provider && options.provider.kind !== 'local-rules' ? options.provider : null
  const skillRoot = options.skillDir ?? defaultSkillDir()
  const skillPack = provider ? await loadSkillPack(skillRoot) : null
  const cleanCode = provider ? await readFile(path.join(path.dirname(skillRoot), 'clean-code', 'SKILL.md'), 'utf8').catch(() => '') : ''
  if (provider && !stopped()) {
    emit({ type: 'phase', phase: 'model' })
    // عدة وكلاء بالتوازي ضمن حد ثابت؛ العدادات المشتركة تُحدَّث بين نقاط الانتظار فقط.
    const queue = [...plan.llm]
    const runAgent = async (agent: AgentDefinition): Promise<void> => {
      if (stopped() || findings.length >= limits.maxFindings || llmFindings >= limits.maxLlmFindings) return
      emit({ type: 'agent', agentId: agent.id, name: locale === 'ar' ? agent.nameAr : agent.nameEn, status: 'start' })
      const binding = bindAgentSkills(agent)
      const securityExcerpt = skillPack && binding.files[0] ? await readSkillFile(skillPack, binding.files[0]) : ''
      const skillExcerpt = agentSkillText(cleanCode, securityExcerpt)
      const result = await runLlmAgent({
        agent,
        provider,
        model: options.model || provider.defaultModel,
        root: options.root,
        files: projectFiles.filter((file) => file.kind === 'text' && !file.sensitive),
        texts: covered.texts,
        skillExcerpt,
        locale,
        guard,
        maxSteps: limits.maxStepsPerAgent,
        maxFileBytes: limits.maxFileBytes,
        maxFindings: Math.max(0, limits.maxLlmFindings - llmFindings)
      })
      inputTokens += result.inputTokens
      outputTokens += result.outputTokens
      costUsd += result.costUsd
      tokensEstimated = tokensEstimated || result.estimated
      if (result.note && !runNotes.includes(result.note)) {
        runNotes.push(result.note)
        emit({ type: 'log', message: result.note })
      }
      let added = 0
      for (const finding of result.findings) {
        if (findings.some((item) => item.fingerprint === finding.fingerprint)) continue
        if (findings.length >= limits.maxFindings) {
          stopReason = 'max_findings'
          break
        }
        if (llmFindings >= limits.maxLlmFindings) {
          const note = locale === 'ar' ? 'توقف وكلاء النموذج عند سقف نتائج النموذج.' : 'Model agents stopped at the model finding cap.'
          if (!runNotes.includes(note)) runNotes.push(note)
          break
        }
        findings.push(finding)
        llmFindings++
        emit({ type: 'finding', finding })
        added++
      }
      ran.add(agent.id)
      modelRan.add(agent.id)
      emit({ type: 'agent', agentId: agent.id, name: locale === 'ar' ? agent.nameAr : agent.nameEn, status: 'done', count: added })
    }
    const worker = async () => {
      for (let next = queue.shift(); next; next = queue.shift()) await runAgent(next)
    }
    await Promise.all(Array.from({ length: Math.max(1, Math.min(limits.llmConcurrency, queue.length)) }, worker))
  }
  const skipped = plan.llm.filter((agent) => !modelRan.has(agent.id)).map((agent) => agent.id)
  for (const id of skipped) {
    const agent = plan.llm.find((item) => item.id === id)
    if (agent) emit({ type: 'agent', agentId: id, name: locale === 'ar' ? agent.nameAr : agent.nameEn, status: 'skipped' })
  }

  let scanners: ScannerStatus[] = [
    { id: 'npm-audit', state: 'skipped', detail: 'لم يُطلب' },
    { id: 'semgrep', state: 'skipped' }
  ]
  if (externalRun) {
    const [extra, libraries] = await externalRun
    scanners = [...extra.statuses, libraries.status]
    for (const finding of [...extra.findings, ...libraries.findings]) {
      if (!findings.some((item) => item.fingerprint === finding.fingerprint) && findings.length < limits.maxFindings) findings.push(finding)
    }
  }

  // المحلل الدلالي: محرك مستقل عن أنماط الكتالوج، شاهد ثانٍ وتتبع تدفق.
  emit({ type: 'phase', phase: 'verify' })
  const semantic: SemanticFinding[] = []
  for (const file of projectFiles) {
    const text = covered.texts.get(file.path)
    if (text != null && file.kind === 'text' && file.zone === 'project') semantic.push(...analyzeFile(file.path, text))
  }
  findings.push(...semanticAsFindings(semantic, findings, covered.texts))
  scanners = [...scanners, { id: 'semantic-analyzer', state: 'ran', detail: `${semantic.length} candidate(s), ${semantic.filter((item) => item.flow).length} with a traced flow` }]

  // مدقق نموذجي معاكس لمرشحات الحقن التي لم تجد شاهداً ثانياً، إن وُجد مزوّد.
  let votes: ModelVote[] = []
  if (provider && !stopped()) {
    const firstPass = verifyFindings({ findings, semantic, texts: covered.texts })
    const candidates = firstPass.kept
      .filter((item) => item.verification?.verdict === 'needs_validation' && item.file && item.line && FLOW.has(item.verification.cls) && item.verification.gates.corroboration.status === 'fail')
      .map((item) => ({ file: item.file!, line: item.line!, cls: item.verification!.cls }))
    if (candidates.length) {
      const verifier = await runModelVerifier({ provider, model: options.model || provider.defaultModel, guard, candidates, texts: covered.texts, max: 10 })
      votes = verifier.votes
      inputTokens += verifier.inputTokens
      outputTokens += verifier.outputTokens
      costUsd += verifier.costUsd
      scanners = [...scanners, { id: 'model-verifier', state: 'ran', detail: `${verifier.votes.length} vote(s), ${verifier.dropped} dropped for unverifiable quotes` }]
    }
  }
  const verified = verifyFindings({ findings, semantic, texts: covered.texts, modelVotes: votes })
  findings.length = 0
  findings.push(...verified.kept)

  const stateDir = projectStateDir(options.root, options.stateDir)
  try {
    const audit = await runSecurityAudit({
      stateDir,
      root: options.root,
      skillDir: skillRoot,
      findings: [...verified.kept, ...verified.rejected],
      stack,
      files: projectFiles
    })
    runNotes.push(audit.summaryAr, audit.summaryEn)
    scanners = [...scanners, { id: 'security-audit', state: audit.validatorsPassed ? 'ran' : 'failed', detail: audit.summaryEn }]
  } catch (error) {
    const message = error instanceof Error ? error.message : 'audit failed'
    runNotes.push(`تعذّر كتابة تدقيق security-audit: ${message}`, `The security-audit write failed: ${message}`)
    scanners = [...scanners, { id: 'security-audit', state: 'failed', detail: message }]
  }
  if (findings.length >= limits.maxFindings) stopReason = stopReason ?? 'max_findings'

  const coverage = {
    catalogSize: options.catalog.length,
    agentsSelected: selected.size,
    agentsRan: ran.size,
    agentsSkippedNoLlm: skipped,
    filesSeen: listed.seen,
    filesRead: covered.files.filter((file) => file.mode === 'full-text' && file.bytesScanned === file.size).length,
    truncated: covered.unscannedCount > 0,
    binaries: covered.binaries,
    dependencyFiles: covered.dependencyFiles,
    unscanned: covered.unscanned,
    unscannedCount: covered.unscannedCount,
    unreadable: covered.unreadable,
    ignored: listed.ignored,
    files: covered.files,
    scanners
  }
  const words = honesty(coverage, findings.length)
  const report: ScanReport = {
    id: shortHash(`${options.root}:${startedAt}`).slice(0, 12),
    root: options.root,
    projectName: path.basename(options.root),
    startedAt,
    finishedAt: new Date().toISOString(),
    stack,
    findings,
    coverage,
    cost: { inputTokens, outputTokens, estimatedUsd: costUsd, tokensEstimated },
    guard: guard.snapshot(),
    notes: runNotes,
    honestyAr: words.ar,
    honestyEn: words.en,
    stopReason,
    rejected: verified.rejected,
    verdicts: verified.summary
  }
  memory.runs.push({ id: report.id, at: report.finishedAt, findingCount: findings.length, stopReason })
  memory.findings = findings.map((finding) => ({
    fingerprint: finding.fingerprint,
    ruleId: finding.ruleId,
    file: finding.file,
    line: finding.line,
    severity: finding.severity,
    title: finding.title
  }))
  await saveMemory(options.root, memory, options.stateDir)
  emit({ type: 'phase', phase: 'done' })
  return report
}

/** مجلد حزمة المهارة: من موارد التطبيق المثبّت أو من المستودع أثناء التطوير. */
function defaultSkillDir(): string {
  const resources = (process as NodeJS.Process & { resourcesPath?: string }).resourcesPath
  const packaged = resources ? path.join(resources, 'catalog', 'skills', 'security-audit') : null
  return packaged && existsSync(packaged) ? packaged : path.join(process.cwd(), 'catalog', 'skills', 'security-audit')
}
