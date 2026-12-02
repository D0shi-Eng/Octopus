/** جولة الفحص: تنسيق المراحل فقط. كل مرحلة في ملفها تحت phases/. */

import { existsSync } from 'node:fs'
import path from 'node:path'
import type { AgentDefinition } from '../domain/agent'
import type { ScanEvent } from '../domain/events'
import { mergeLimits, type RunLimits } from '../domain/limits'
import type { ScanReport } from '../domain/report'
import { RunGuard } from '../guards/run-guard'
import { selectAgents } from '../agents/select'
import { loadMemory } from '../memory/project-memory'
import type { LlmProvider } from '../providers/types'
import { coverInventory } from '../scanners/cover'
import { detectStack } from '../tools/detect-stack'
import { inventory } from '../tools/inventory'
import { runDeterministic } from './deterministic'
import { ScanRun } from './scan-run'
import { runModelAgents } from './phases/model-agents'
import { mergeExternal, startExternal, type ExternalRunner } from './phases/external'
import { analyzeAndVerify } from './phases/analysis'
import { buildReport, writeAudit } from './phases/finalize'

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
  external?: ExternalRunner
  skillDir?: string
  /** جذر مجلد الحالة (افتراضياً userData أو ~/.octopus-state). لا يُكتب شيء داخل المشروع. */
  stateDir?: string
  /** البوابة 4: تشغيل اختبارات إثبات في Docker. معطلة افتراضياً في النواة؛ التطبيق يفعّلها مع سياسة الحاوية. */
  poc?: boolean
  /** تشغيل CodeQL المحلي بعد إقرار المستخدم برخصته (مجاني للمصادر المفتوحة فقط). */
  codeql?: boolean
}

export async function scanProject(options: ScanOptions): Promise<ScanReport> {
  const limits = mergeLimits(options.limits)
  const guard = new RunGuard(limits, options.now)
  guard.start()
  const startedAt = new Date().toISOString()
  const run = new ScanRun(limits, options.locale ?? 'ar', guard, options.onEvent ?? (() => undefined), options.signal)
  const name = (agent: AgentDefinition) => (run.locale === 'ar' ? agent.nameAr : agent.nameEn)

  run.emit({ type: 'phase', phase: 'inventory' })
  const listed = await inventory(options.root)
  const files = listed.files.filter((file) => file.zone === 'project')
  const stack = await detectStack(options.root, files)
  const plan = selectAgents(options.catalog, stack, limits.maxAgents)
  const memory = await loadMemory(options.root, options.stateDir)
  const covered = await coverInventory(listed.files, run.locale, () => run.stopped())

  run.emit({ type: 'phase', phase: 'agents', detail: String(plan.deterministic.length) })
  const deterministic = await runDeterministic({
    agents: plan.deterministic, root: options.root, files, stack, locale: run.locale, texts: covered.texts, memory,
    shouldStop: () => run.stopped(),
    onAgent: (agent, status, count) => run.emit({ type: 'agent', agentId: agent.id, name: name(agent), status, count })
  })
  for (const finding of [...deterministic.findings, ...covered.binaryFindings]) {
    run.findings.push(finding)
    run.emit({ type: 'finding', finding })
  }
  deterministic.notes.forEach((note) => run.note(note))

  const external = startExternal(run, options.root, files, options.external, { codeql: options.codeql })
  const provider = options.provider && options.provider.kind !== 'local-rules' ? options.provider : null
  const skillRoot = options.skillDir ?? defaultSkillDir()
  const modelRan = provider
    ? await runModelAgents(run, { agents: plan.llm, provider, model: options.model, root: options.root, files, texts: covered.texts, skillRoot })
    : new Set<string>()
  const skipped = plan.llm.filter((agent) => !modelRan.has(agent.id))
  for (const agent of skipped) run.emit({ type: 'agent', agentId: agent.id, name: name(agent), status: 'skipped' })
  await mergeExternal(run, external)

  const verified = await analyzeAndVerify(run, { root: options.root, files, texts: covered.texts, provider, model: options.model, poc: Boolean(options.poc) })
  await writeAudit(run, { root: options.root, stateDir: options.stateDir, skillRoot, verified, stack, files })

  const report = await buildReport(run, {
    root: options.root, startedAt, stack, verified, memory, stateDir: options.stateDir,
    coverage: {
      catalogSize: options.catalog.length,
      agentsSelected: new Set([...plan.deterministic, ...plan.llm].map((agent) => agent.id)).size,
      agentsRan: new Set([...deterministic.ran, ...modelRan]).size,
      agentsSkippedNoLlm: skipped.map((agent) => agent.id),
      filesSeen: listed.seen,
      filesRead: covered.files.filter((file) => file.mode === 'full-text' && file.bytesScanned === file.size).length,
      truncated: covered.unscannedCount > 0,
      binaries: covered.binaries,
      dependencyFiles: covered.dependencyFiles,
      unscanned: covered.unscanned,
      unscannedCount: covered.unscannedCount,
      unreadable: covered.unreadable,
      ignored: listed.ignored,
      files: covered.files
    }
  })
  run.emit({ type: 'phase', phase: 'done' })
  return report
}

/** مجلد حزمة المهارة: من موارد التطبيق المثبّت أو من المستودع أثناء التطوير. */
function defaultSkillDir(): string {
  const resources = (process as NodeJS.Process & { resourcesPath?: string }).resourcesPath
  const packaged = resources ? path.join(resources, 'catalog', 'skills', 'security-audit') : null
  return packaged && existsSync(packaged) ? packaged : path.join(process.cwd(), 'catalog', 'skills', 'security-audit')
}
