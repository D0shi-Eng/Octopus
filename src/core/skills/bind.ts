/** يربط وكيلاً بملف مهارة واحد أو ملفين، لا بكل المنهج. */

import type { AgentDefinition } from '../domain/agent'
import type { StackProfile } from '../domain/events'

export interface SkillBinding {
  files: string[]
}

const BY_KEYWORD: Array<{ test: RegExp; files: string[] }> = [
  { test: /xss|innerhtml|dom|client|browser|csrf/, files: ['CLIENT-SIDE.md'] },
  { test: /auth|session|jwt|cookie|oauth|web|http|tls/, files: ['WEB-PROTOCOL-AND-AUTH.md', 'ATTACK-CLASSES.md'] },
  { test: /secret|supply|dependenc|lockfile|ci\b|release|npm/, files: ['SUPPLY-CHAIN-AND-RELEASE.md'] },
  { test: /cloud|docker|kubernetes|iam|container|deploy/, files: ['CLOUD-AND-DEPLOYMENT.md'] },
  { test: /llm|prompt|model|agent/, files: ['AI-AND-LLM.md'] },
  { test: /memory|binary|native|wasm|overflow/, files: ['MEMORY-SAFETY-AND-BINARY.md'] },
  { test: /rpc|grpc|queue|kafka|messaging/, files: ['PROTOCOLS-RPC-AND-MESSAGING.md'] },
  { test: /exhaust|dos|timeout|availability|resource/, files: ['RESOURCE-EXHAUSTION-AND-AVAILABILITY.md'] },
  { test: /isolation|tenant|lifecycle|retention|privacy/, files: ['DATA-ISOLATION-AND-LIFECYCLE.md'] },
  { test: /electron|desktop|mobile|ipc|webview/, files: ['DESKTOP-MOBILE-AND-LOCAL-IPC.md'] }
]

export function bindAgentSkills(agent: AgentDefinition): SkillBinding {
  if (agent.skills?.length) return { files: agent.skills.slice(0, 2) }
  const hay = `${agent.id} ${agent.domain} ${agent.keywords.join(' ')} ${agent.nameEn}`.toLowerCase()
  const hit = BY_KEYWORD.find((item) => item.test.test(hay))
  if (hit) return { files: hit.files }
  if (agent.domain === 'security' || agent.id.startsWith('sec.')) return { files: ['ATTACK-CLASSES.md'] }
  return { files: [] }
}

export function companionsForStack(stack: StackProfile): string[] {
  const files = new Set<string>(['ATTACK-CLASSES.md'])
  const signal = `${stack.languages.join(' ')} ${stack.frameworks.join(' ')} ${stack.packageManagers.join(' ')}`.toLowerCase()
  if (/javascript|typescript|html/.test(signal)) files.add('CLIENT-SIDE.md')
  if (/docker|kubernetes/.test(signal)) files.add('CLOUD-AND-DEPLOYMENT.md')
  if (/electron/.test(signal)) files.add('DESKTOP-MOBILE-AND-LOCAL-IPC.md')
  if (stack.packageManagers.length > 0) files.add('SUPPLY-CHAIN-AND-RELEASE.md')
  return [...files]
}
