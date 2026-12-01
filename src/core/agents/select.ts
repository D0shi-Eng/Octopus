/** اختيار الوكلاء المطابقين للمكدس. الكتالوج الكبير لا يُشغَّل كله. */

import type { AgentDefinition } from '../domain/agent'
import type { StackProfile } from '../domain/events'

export interface AgentPlan {
  deterministic: AgentDefinition[]
  llm: AgentDefinition[]
}

export function selectAgents(catalog: AgentDefinition[], stack: StackProfile, maxLlm: number): AgentPlan {
  const ranked = catalog
    .filter((agent) => !agent.id.startsWith('audit.'))
    .map((agent) => ({ agent, score: scoreAgent(agent, stack) }))
    .filter((item) => item.score > 0)
    .sort((a, b) => b.score - a.score || a.agent.id.localeCompare(b.agent.id))
  return {
    deterministic: ranked
      .filter((item) => (item.agent.patterns?.length ?? 0) > 0 || (item.agent.projectRules?.length ?? 0) > 0)
      .map((item) => item.agent),
    llm: ranked.filter((item) => item.agent.checklistAr.length > 0).slice(0, maxLlm).map((item) => item.agent)
  }
}

function scoreAgent(agent: AgentDefinition, stack: StackProfile): number {
  const languageOk = agent.languages.length === 0 || agent.languages.some((language) => stack.languages.includes(language))
  const frameworkOk = agent.frameworks.length === 0 || agent.frameworks.some((framework) => stack.frameworks.includes(framework))
  if (!languageOk || !frameworkOk) return 0
  let score = agent.priority
  if (agent.core) score += 30
  if (agent.languages.some((language) => stack.languages.includes(language))) score += 40
  if (agent.frameworks.some((framework) => stack.frameworks.includes(framework))) score += 50
  if (agent.languages.length === 0 && agent.frameworks.length === 0) score += 6
  if ((agent.patterns?.length ?? 0) > 0) score += 15
  return score
}
