/** ذاكرة المشروع على القرص: نتائج وقرارات وإصلاحات وإخفاقات. */

import { mkdir, readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import type { DecisionRecord, Finding } from '../domain/finding'
import { redactSecrets } from '../util/text'
import { projectStateDir } from '../state/paths'

export interface FailureRecord {
  at: string
  signature: string
  detail: string
}

export interface FixRecord {
  at: string
  fingerprint: string
  file: string
  summary: string
}

export interface RunRecord {
  id: string
  at: string
  findingCount: number
  stopReason: string | null
}

export interface StoredChat {
  at: string
  role: 'user' | 'assistant'
  content: string
  source?: 'local' | 'model'
}

export interface ProjectMemory {
  version: 1
  updatedAt: string
  runs: RunRecord[]
  findings: Array<Pick<Finding, 'fingerprint' | 'ruleId' | 'file' | 'line' | 'severity' | 'title'>>
  decisions: DecisionRecord[]
  fixes: FixRecord[]
  failures: FailureRecord[]
  chats: StoredChat[]
}

function empty(): ProjectMemory {
  return { version: 1, updatedAt: new Date(0).toISOString(), runs: [], findings: [], decisions: [], fixes: [], failures: [], chats: [] }
}

/** الذاكرة خارج المستودع: ملف memory.json داخل المشروع المفحوص لا يُقرأ أبداً. */
export function memoryPath(root: string, base?: string): string {
  return path.join(projectStateDir(root, base), 'memory.json')
}

export async function loadMemory(root: string, base?: string): Promise<ProjectMemory> {
  try {
    const parsed = JSON.parse(await readFile(memoryPath(root, base), 'utf8')) as Partial<ProjectMemory>
    if (!parsed || parsed.version !== 1) return empty()
    return {
      version: 1,
      updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : new Date(0).toISOString(),
      runs: asRecords<RunRecord>(parsed.runs).slice(-20),
      findings: asRecords<ProjectMemory['findings'][number]>(parsed.findings).slice(-500),
      decisions: asRecords<DecisionRecord>(parsed.decisions).slice(-200),
      fixes: asRecords<FixRecord>(parsed.fixes).slice(-80),
      failures: asRecords<FailureRecord>(parsed.failures).slice(-40),
      chats: asRecords<StoredChat>(parsed.chats).filter(validChat).slice(-40)
    }
  } catch {
    return empty()
  }
}

export async function saveMemory(root: string, memory: ProjectMemory, base?: string): Promise<void> {
  await mkdir(path.dirname(memoryPath(root, base)), { recursive: true })
  memory.updatedAt = new Date().toISOString()
  memory.runs = memory.runs.slice(-20)
  memory.findings = memory.findings.slice(-500)
  memory.decisions = memory.decisions.slice(-200)
  memory.fixes = memory.fixes.slice(-80)
  memory.failures = memory.failures.slice(-40)
  memory.chats = (memory.chats ?? []).slice(-40)
  await writeFile(memoryPath(root, base), redactSecrets(JSON.stringify(memory, null, 2)), 'utf8')
}

export function rememberDecision(memory: ProjectMemory, decision: DecisionRecord): void {
  memory.decisions = memory.decisions.filter((item) => item.fingerprint !== decision.fingerprint)
  memory.decisions.push(decision)
}

export function priorDecision(memory: ProjectMemory, fingerprint: string): DecisionRecord['action'] | undefined {
  for (let index = memory.decisions.length - 1; index >= 0; index--) {
    if (memory.decisions[index]?.fingerprint === fingerprint) return memory.decisions[index].action
  }
  return undefined
}

export function rememberChat(memory: ProjectMemory, turn: StoredChat): void {
  if (turn.role !== 'user' && turn.role !== 'assistant') return
  const content = turn.content.trim().slice(0, 2_000)
  if (!content) return
  memory.chats ??= []
  memory.chats.push({
    at: turn.at,
    role: turn.role,
    content,
    source: turn.source === 'model' || turn.source === 'local' ? turn.source : undefined
  })
  memory.chats = memory.chats.slice(-40)
}

export interface MemorySummary {
  runs: number
  decisions: number
  fixes: number
  failures: number
  chats: number
  lastRunAt: string | null
}

/** ملخص الطبقات المحفوظة، بما فيها المحادثة المرتبطة بالمشروع. */
export function summarizeMemory(memory: ProjectMemory): MemorySummary {
  return {
    runs: memory.runs.length,
    decisions: memory.decisions.length,
    fixes: memory.fixes.length,
    failures: memory.failures.length,
    chats: memory.chats.length,
    lastRunAt: memory.runs.at(-1)?.at ?? null
  }
}

function asRecords<T>(value: unknown): T[] {
  return Array.isArray(value) ? value.filter((item) => item && typeof item === 'object') as T[] : []
}

function validChat(item: StoredChat): boolean {
  return (item.role === 'user' || item.role === 'assistant') && typeof item.content === 'string' && typeof item.at === 'string'
}
