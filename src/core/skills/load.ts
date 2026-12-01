/** يحمّل مهارة security-audit كما نُسخت من Cloudflare. */

import { readFile, readdir } from 'node:fs/promises'
import path from 'node:path'

export interface SkillPack {
  dir: string
  name: string
  description: string
  body: string
  files: string[]
}

const COMPANIONS = [
  'RECONNAISSANCE.md',
  'HUNTING.md',
  'ATTACK-CLASSES.md',
  'MEMORY-SAFETY-AND-BINARY.md',
  'AI-AND-LLM.md',
  'WEB-PROTOCOL-AND-AUTH.md',
  'CLIENT-SIDE.md',
  'SUPPLY-CHAIN-AND-RELEASE.md',
  'CLOUD-AND-DEPLOYMENT.md',
  'PROTOCOLS-RPC-AND-MESSAGING.md',
  'RESOURCE-EXHAUSTION-AND-AVAILABILITY.md',
  'DATA-ISOLATION-AND-LIFECYCLE.md',
  'DESKTOP-MOBILE-AND-LOCAL-IPC.md',
  'VALIDATION-AND-REPORTING.md'
] as const

export async function loadSkillPack(dir: string): Promise<SkillPack | null> {
  try {
    const raw = await readFile(path.join(dir, 'SKILL.md'), 'utf8')
    const present = new Set(await readdir(dir))
    if (!present.has('report-schema.json') || !present.has('validate-findings.cjs') || !present.has('LICENSE')) return null
    const files = COMPANIONS.filter((name) => present.has(name))
    const name = raw.match(/^name:\s*(.+)$/m)?.[1]?.trim() ?? 'security-audit'
    const description = raw.match(/^description:\s*(.+)$/m)?.[1]?.trim() ?? ''
    return { dir, name, description, body: raw, files }
  } catch {
    return null
  }
}

/** مقتطف ملف واحد. لا يُجمع المنهج كله في طلب. */
export async function readSkillFile(pack: SkillPack, name: string, maxChars = 2_400): Promise<string> {
  if (!pack.files.includes(name) && name !== 'SKILL.md') return ''
  const text = name === 'SKILL.md' ? pack.body : await readFile(path.join(pack.dir, name), 'utf8')
  if (text.length <= maxChars) return text
  return `${text.slice(0, maxChars)}\n\n[truncated skill excerpt; the rest of this file was not sent]`
}
