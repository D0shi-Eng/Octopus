/** تحميل كل ملفات JSON تحت مجلد الكتالوج وقت التشغيل. */

import { readdir, readFile } from 'node:fs/promises'
import path from 'node:path'
import type { AgentDefinition } from '../domain/agent'
import { validateAgent } from './validate'

export interface CatalogLoad {
  agents: AgentDefinition[]
  errors: string[]
}

export async function loadCatalog(dir: string): Promise<CatalogLoad> {
  const agents: AgentDefinition[] = []
  const errors: string[] = []
  const seen = new Set<string>()
  for (const file of await collect(dir)) {
    try {
      const result = validateAgent(JSON.parse(await readFile(file, 'utf8')) as unknown)
      if (typeof result === 'string') {
        errors.push(`${path.basename(file)}: ${result}`)
        continue
      }
      if (seen.has(result.id)) {
        errors.push(`${result.id}: معرّف مكرر`)
        continue
      }
      seen.add(result.id)
      agents.push(result)
    } catch (error) {
      errors.push(`${path.basename(file)}: ${error instanceof Error ? error.message : 'JSON غير صالح'}`)
    }
  }
  return { agents, errors }
}

async function collect(dir: string): Promise<string[]> {
  const out: string[] = []
  const entries = await readdir(dir, { withFileTypes: true })
  for (const entry of entries) {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) out.push(...(await collect(full)))
    else if (entry.isFile() && entry.name.endsWith('.json')) out.push(full)
  }
  return out.sort()
}
