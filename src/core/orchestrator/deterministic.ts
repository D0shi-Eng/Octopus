/** تشغيل الوكلاء الحتميين عبر الطابور والسبورة. */

import type { AgentDefinition } from '../domain/agent'
import type { FileEntry, StackProfile } from '../domain/events'
import type { Finding } from '../domain/finding'
import { findingsFromPatterns } from '../scanners/patterns'
import { findingsFromProjectRules } from '../scanners/project-rules'
import { Blackboard } from '../memory/blackboard'
import { classOf } from '../verify/classify'
import { priorDecision, type ProjectMemory } from '../memory/project-memory'
import { TaskQueue } from './queue'

export async function runDeterministic(options: {
  agents: AgentDefinition[]
  root: string
  files: FileEntry[]
  stack: StackProfile
  locale: 'ar' | 'en'
  texts?: Map<string, string>
  memory: ProjectMemory
  onAgent?: (agent: AgentDefinition, status: 'start' | 'done', count?: number) => void
  shouldStop?: () => boolean
}): Promise<{ findings: Finding[]; notes: string[]; ran: string[] }> {
  // فئة الثغرة جزء من مفتاح التكرار: وكيل format-string لا يُخفي شاهد XSS على السطر نفسه.
  const board = new Blackboard((finding) => classOf(finding, finding.snippet ?? null))
  const queue = new TaskQueue<AgentDefinition>()
  for (const agent of options.agents) queue.push(agent)
  const ran: string[] = []
  while (queue.size > 0) {
    if (options.shouldStop?.()) break
    const agent = queue.shift()
    if (!agent) break
    options.onAgent?.(agent, 'start')
    const found = [
      ...(await findingsFromPatterns(agent, options.root, options.files, options.locale, options.texts)),
      ...(agent.projectRules
        ? await findingsFromProjectRules(agent.id, agent.projectRules, options.root, options.files, options.stack, options.locale)
        : [])
    ]
    let added = 0
    for (const finding of found) {
      const prior = priorDecision(options.memory, finding.fingerprint)
      if (prior) finding.priorDecision = prior
      if (!board.addFinding(finding)) continue
      if (finding.file) board.claim(finding.file, agent.id)
      added++
    }
    ran.push(agent.id)
    options.onAgent?.(agent, 'done', added)
  }
  return { findings: board.findings, notes: board.notes, ran }
}
