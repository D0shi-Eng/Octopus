/** مرحلة وكلاء النموذج: يعملون بالتوازي ضمن حد ثابت، وكل وكيل يرى ملفات لغته فقط. */

import { readFile } from 'node:fs/promises'
import path from 'node:path'
import type { AgentDefinition } from '../../domain/agent'
import type { FileEntry } from '../../domain/events'
import type { LlmProvider } from '../../providers/types'
import { runLlmAgent } from '../../agents/llm-runner'
import { agentSkillText } from '../../chat/context'
import { bindAgentSkills } from '../../skills/bind'
import { loadSkillPack, readSkillFile } from '../../skills/load'
import type { ScanRun } from '../scan-run'

export async function runModelAgents(run: ScanRun, options: {
  agents: AgentDefinition[]
  provider: LlmProvider
  model?: string
  root: string
  files: FileEntry[]
  texts: Map<string, string>
  skillRoot: string
}): Promise<Set<string>> {
  const ran = new Set<string>()
  if (run.stopped()) return ran
  run.emit({ type: 'phase', phase: 'model' })
  const skillPack = await loadSkillPack(options.skillRoot)
  const cleanCode = await readFile(path.join(path.dirname(options.skillRoot), 'clean-code', 'SKILL.md'), 'utf8').catch(() => '')
  const name = (agent: AgentDefinition) => (run.locale === 'ar' ? agent.nameAr : agent.nameEn)
  let modelFindings = 0
  const queue = [...options.agents]

  const runAgent = async (agent: AgentDefinition): Promise<void> => {
    if (run.stopped() || run.findings.length >= run.limits.maxFindings || modelFindings >= run.limits.maxLlmFindings) return
    run.emit({ type: 'agent', agentId: agent.id, name: name(agent), status: 'start' })
    const binding = bindAgentSkills(agent)
    const securityExcerpt = skillPack && binding.files[0] ? await readSkillFile(skillPack, binding.files[0]) : ''
    const result = await runLlmAgent({
      agent,
      provider: options.provider,
      model: options.model || options.provider.defaultModel,
      root: options.root,
      files: options.files.filter((file) => file.kind === 'text' && !file.sensitive),
      texts: options.texts,
      skillExcerpt: agentSkillText(cleanCode, securityExcerpt),
      locale: run.locale,
      guard: run.guard,
      maxSteps: run.limits.maxStepsPerAgent,
      maxFileBytes: run.limits.maxFileBytes,
      maxFindings: Math.max(0, run.limits.maxLlmFindings - modelFindings),
      signal: run.abortSignal
    })
    run.addUsage(result)
    if (result.note) {
      run.note(result.note)
      run.emit({ type: 'log', message: result.note })
    }
    let added = 0
    for (const finding of result.findings) {
      if (modelFindings >= run.limits.maxLlmFindings) {
        run.note(run.locale === 'ar' ? 'توقف وكلاء النموذج عند سقف نتائج النموذج.' : 'Model agents stopped at the model finding cap.')
        break
      }
      if (!run.addFinding(finding)) continue
      modelFindings++
      added++
      run.emit({ type: 'finding', finding })
    }
    ran.add(agent.id)
    run.emit({ type: 'agent', agentId: agent.id, name: name(agent), status: 'done', count: added })
  }

  const worker = async () => {
    for (let next = queue.shift(); next; next = queue.shift()) await runAgent(next)
  }
  await Promise.all(Array.from({ length: Math.max(1, Math.min(run.limits.llmConcurrency, queue.length)) }, worker))
  return ran
}
