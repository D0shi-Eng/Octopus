/** جلسة الإصلاح: لقطة، قبول انتقائي، تحقق، وإيقاف عند الحارس. */

import { randomUUID } from 'node:crypto'
import type { AgentDefinition } from '../domain/agent'
import type { RunLimits } from '../domain/limits'
import { mergeLimits } from '../domain/limits'
import type { CheckResult, FixProposal, ScanReport, VerifyResult } from '../domain/report'
import type { StopReason } from '../guards/reasons'
import { RunGuard } from '../guards/run-guard'
import { selectAgents } from '../agents/select'
import { prepareGit, rollbackGit, type GitPrep } from '../fix/git'
import { proposalFiles, proposeFixes, readProjectFile } from '../fix/propose'
import { clearSnapshot, restoreSnapshot, saveSnapshot, snapshotExists } from '../fix/snapshot'
import { loadMemory, rememberDecision, saveMemory } from '../memory/project-memory'
import { honesty } from '../report/honesty'
import { detectStack } from '../tools/detect-stack'
import { inventory, readTextFile } from '../tools/inventory'
import { detectChecks } from '../tools/test-plan'
import { runAllowed } from '../tools/command'
import { runInSandbox, type ChecksPolicy } from '../sandbox/docker'
import { shortHash } from '../util/hash'
import { runDeterministic } from './deterministic'
import { materializeAccepted, type MaterializeResult } from './materialize'
import { proposalsForAcceptedFingerprints } from './repair'
import { consultRole } from './role-consult'
import type { LlmProvider } from '../providers/types'

export interface FixSessionOptions {
  root: string
  catalog: AgentDefinition[]
  limits?: Partial<RunLimits>
  locale?: 'ar' | 'en'
  now?: () => number
  runId?: string
  fixProvider?: LlmProvider | null
  fixModel?: string
  /** أين تُشغَّل أوامر المشروع (اختبار/فحص): حاوية معزولة افتراضياً، أو الجهاز بموافقة صريحة، أو لا شيء. */
  checksPolicy?: ChecksPolicy
}

export class FixSession {
  readonly runId: string
  get root(): string {
    return this.options.root
  }
  proposals: FixProposal[] = []
  git: GitPrep = { mode: 'backup', reason: 'not-started' }
  private report: ScanReport | null = null
  private readonly guard: RunGuard
  private readonly limits: RunLimits
  private accepted = new Set<string>()
  private lastChecks: CheckResult[] = []
  private lastNotes: string[] = []

  constructor(private readonly options: FixSessionOptions) {
    this.limits = mergeLimits(options.limits)
    this.runId = options.runId ?? randomUUID().slice(0, 8)
    this.guard = new RunGuard(this.limits, options.now)
  }

  async open(report: ScanReport): Promise<{ proposals: FixProposal[]; git: GitPrep }> {
    this.report = report
    this.guard.start()
    this.proposals = await proposeFixes(this.options.root, report.findings)
    const files = proposalFiles(this.proposals)
    await saveSnapshot(this.options.root, this.runId, files)
    this.git = await prepareGit(this.options.root, `octopus/fix-${this.runId}`)
    if (this.options.fixProvider && this.options.fixModel) {
      const note = await consultRole(this.options.fixProvider, this.options.fixModel, 'fix', this.proposals.slice(0, 8).map((item) => `${item.file}: ${item.title}\n${item.diff.slice(0, 600)}`))
      if (note) this.lastNotes.push(note)
    }
    return { proposals: this.proposals, git: this.git }
  }

  async apply(ids: string[]): Promise<MaterializeResult> {
    if (!this.report) throw new Error('الجلسة لم تُفتح')
    this.accepted = new Set(ids)
    const result = await materializeAccepted(this.options.root, this.runId, this.report.findings, this.proposals, this.accepted)
    this.lastNotes = result.notes
    await this.remember(ids)
    return result
  }

  /** التحقق ثم إعادة الرقع التي قبلها المستخدم فقط، إن عاد العيب نفسه. */
  async verify(allowRepair = true, reviewer?: { provider: LlmProvider; model: string } | null): Promise<VerifyResult> {
    if (!this.report) throw new Error('الجلسة لم تُفتح')
    let stop: StopReason = 'completed'
    while (true) {
      const decision = this.guard.beginIteration()
      if (decision.action === 'stop') {
        stop = decision.reason
        break
      }
      this.lastChecks = await this.runChecks()
      const failed = this.lastChecks.filter((check) => !check.ok)
      if (failed.length === 0) {
        stop = 'completed'
        break
      }
      const signature = shortHash(failed.map((check) => `${check.id}\n${check.outputTail}`).join('\n---\n'))
      const recurring = this.guard.recordError(signature)
      await this.rememberFailure(signature, failed.map((check) => check.outputTail).join('\n').slice(0, 500))
      if (recurring.action === 'stop') {
        stop = recurring.reason
        break
      }
      if (!allowRepair) {
        stop = 'no_safe_progress'
        break
      }
      const progressed = await this.tryRepair()
      if (!progressed) {
        stop = this.guard.snapshot().reason ?? 'no_safe_progress'
        break
      }
    }
    if (reviewer?.provider) {
      const note = await consultRole(
        reviewer.provider,
        reviewer.model,
        'verify',
        this.lastChecks.map((check) => `${check.id} exit ${check.exitCode ?? 'none'} ok ${check.ok}`)
      )
      if (note) this.lastNotes.push(note)
    }
    return this.finish(stop)
  }

  async rollback(): Promise<void> {
    if (await snapshotExists(this.options.root, this.runId)) await restoreSnapshot(this.options.root, this.runId)
    await rollbackGit(this.options.root, this.git)
    await clearSnapshot(this.options.root, this.runId)
  }

  private async tryRepair(): Promise<boolean> {
    const acceptedFingerprints = new Set(
      this.proposals.filter((item) => this.accepted.has(item.id)).map((item) => item.fingerprint)
    )
    const freshFindings = (await this.rescan()).findings
    const fresh = await proposeFixes(this.options.root, freshFindings)
    const allowed = proposalsForAcceptedFingerprints(acceptedFingerprints, fresh)
    if (this.report) {
      for (const finding of freshFindings) {
        if (!acceptedFingerprints.has(finding.fingerprint)) continue
        if (!this.report.findings.some((item) => item.fingerprint === finding.fingerprint)) this.report.findings.push(finding)
      }
    }
    let added = false
    for (const proposal of allowed) {
      const attempt = this.guard.recordFindingAttempt(proposal.findingId)
      if (attempt.action !== 'continue') continue
      if (!this.proposals.some((item) => item.id === proposal.id)) this.proposals.push(proposal)
      this.accepted.add(proposal.id)
      added = true
    }
    if (!added) return false
    const result = await materializeAccepted(this.options.root, this.runId, this.report?.findings ?? [], this.proposals, this.accepted)
    this.lastNotes.push(...result.notes)
    for (const file of result.touched) {
      const text = await readProjectFile(this.options.root, file)
      if (text == null) continue
      const hashed = this.guard.recordFileHash(file, shortHash(text))
      if (hashed.action === 'stop') return false
    }
    if (result.applied.length === 0) return false
    await this.remember([...this.accepted])
    return this.guard.snapshot().reason == null
  }

  private async rescan() {
    const listed = await inventory(this.options.root)
    const projectFiles = listed.files.filter((file) => file.zone === 'project')
    const stack = await detectStack(this.options.root, projectFiles)
    const plan = selectAgents(this.options.catalog, stack, 0)
    const memory = await loadMemory(this.options.root)
    const ran = await runDeterministic({
      agents: plan.deterministic,
      root: this.options.root,
      files: projectFiles,
      stack,
      locale: this.options.locale ?? 'ar',
      memory
    })
    // الملفات التي قُرئت فعلاً: غياب نتيجة في ملف لم يُقرأ ليس دليلاً على حلّها (V02).
    const readable = await Promise.all(projectFiles.filter((file) => file.kind === 'text').map(async (file) => ((await readTextFile(file.absPath)) == null ? null : file.path)))
    return { findings: ran.findings, rechecked: readable.filter((file): file is string => file != null) }
  }

  /**
   * أوامر المشروع (npm test، pytest، go test…) تنفّذ كوداً يملكه المشروع المفحوص.
   * لا تُشغَّل على الجهاز إلا إذا اختار المستخدم ذلك صراحة؛ الافتراضي حاوية بلا شبكة.
   */
  private async runChecks(): Promise<CheckResult[]> {
    const policy = this.options.checksPolicy ?? 'sandbox'
    const listed = await inventory(this.options.root)
    const commands = await detectChecks(this.options.root, listed.files)
    const checks: CheckResult[] = []
    for (const command of commands) {
      const base = { id: command.id, command: command.command, args: command.args }
      if (policy === 'off') {
        checks.push({ ...base, exitCode: null, timedOut: false, outputTail: 'Project commands are disabled in settings.', ok: false, where: 'skipped' })
        continue
      }
      const result = policy === 'host'
        ? await runAllowed(command.command, command.args, this.options.root, this.limits.commandTimeoutMs)
        : await runInSandbox(this.options.root, command.command, command.args, this.limits.commandTimeoutMs)
      const ran = result.exitCode !== null || result.timedOut
      checks.push({
        ...base,
        exitCode: result.exitCode,
        timedOut: result.timedOut,
        outputTail: result.output.slice(-1200),
        ok: result.exitCode === 0 && !result.timedOut,
        where: ran ? policy : 'skipped'
      })
    }
    return checks
  }

  private async finish(stop: StopReason): Promise<VerifyResult> {
    const rescan = await this.rescan()
    const unresolvedFindings = rescan.findings
    const unresolvedChecks = this.lastChecks.filter((check) => !check.ok)
    const coverage = this.report?.coverage ?? {
      catalogSize: this.options.catalog.length,
      agentsSelected: 0,
      agentsRan: 0,
      agentsSkippedNoLlm: [],
      filesSeen: 0,
      filesRead: 0,
      truncated: false,
      binaries: 0,
      dependencyFiles: 0,
      unscanned: [],
      unscannedCount: 0,
      unreadable: [],
      ignored: [],
      files: [],
      scanners: []
    }
    const words = honesty(coverage, unresolvedFindings.length)
    const verify: VerifyResult = {
      checks: this.lastChecks,
      iterations: this.guard.snapshot().iterations,
      stopReason: stop,
      unresolvedFindings,
      recheckedFiles: rescan.rechecked,
      unresolvedChecks,
      notes: [
        ...this.lastNotes,
        stop === 'completed'
          ? 'الفحوصات التي شُغّلت نجحت ضمن التغطية الحالية، وهذا لا يعني خلو المشروع من العيوب.'
          : 'توقف الإصلاح قبل ادّعاء الاكتمال.'
      ],
      honestyAr: words.ar,
      honestyEn: words.en
    }
    return verify
  }

  private async remember(ids: string[]): Promise<void> {
    const memory = await loadMemory(this.options.root)
    const accepted = new Set(ids)
    for (const proposal of this.proposals) {
      if (!accepted.has(proposal.id)) continue
      rememberDecision(memory, { fingerprint: proposal.fingerprint, action: 'accepted', at: new Date().toISOString() })
      memory.fixes.push({ at: new Date().toISOString(), fingerprint: proposal.fingerprint, file: proposal.file, summary: proposal.title })
    }
    memory.fixes = memory.fixes.slice(-80)
    await saveMemory(this.options.root, memory)
  }

  private async rememberFailure(signature: string, detail: string): Promise<void> {
    const memory = await loadMemory(this.options.root)
    memory.failures.push({ at: new Date().toISOString(), signature, detail })
    await saveMemory(this.options.root, memory)
  }
}
