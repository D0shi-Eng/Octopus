/**
 * قائمة مكوّنات CycloneDX 1.5 من ملفات القفل والبيانات المعروفة، بلا شبكة.
 * المصادر: package-lock.json، requirements.txt، go.mod، Cargo.lock. ما لا يُقرأ يُذكر في الملاحظات.
 */

import { readFile } from 'node:fs/promises'
import { randomUUID } from 'node:crypto'
import { resolveInside } from '../util/path'

export interface SbomComponent {
  name: string
  version: string
  purl: string
  scope?: 'required' | 'optional'
}

export function fromPackageLock(text: string): SbomComponent[] {
  const json = JSON.parse(text) as { packages?: Record<string, { version?: string; dev?: boolean }> }
  const out: SbomComponent[] = []
  for (const [key, info] of Object.entries(json.packages ?? {})) {
    if (!key.startsWith('node_modules/') || !info.version) continue
    const name = key.slice(key.lastIndexOf('node_modules/') + 'node_modules/'.length)
    out.push({ name, version: info.version, purl: `pkg:npm/${name.replace('@', '%40')}@${info.version}`, scope: info.dev ? 'optional' : 'required' })
  }
  return out
}

export function fromRequirements(text: string): SbomComponent[] {
  return text.split('\n').flatMap((line) => {
    const match = /^\s*([A-Za-z0-9_.-]+)\s*==\s*([A-Za-z0-9_.+-]+)/.exec(line)
    if (!match) return []
    const name = match[1].toLowerCase()
    return [{ name, version: match[2], purl: `pkg:pypi/${name}@${match[2]}` }]
  })
}

export function fromGoMod(text: string): SbomComponent[] {
  const out: SbomComponent[] = []
  let block = false
  for (const raw of text.split('\n')) {
    const line = raw.trim()
    if (line.startsWith('require (')) { block = true; continue }
    if (block && line === ')') { block = false; continue }
    const match = (block ? /^([^\s]+)\s+(v[^\s]+)/ : /^require\s+([^\s]+)\s+(v[^\s]+)/).exec(line)
    if (match) out.push({ name: match[1], version: match[2], purl: `pkg:golang/${match[1]}@${match[2]}` })
  }
  return out
}

export function fromCargoLock(text: string): SbomComponent[] {
  const out: SbomComponent[] = []
  for (const block of text.split('[[package]]').slice(1)) {
    const name = /name\s*=\s*"([^"]+)"/.exec(block)?.[1]
    const version = /version\s*=\s*"([^"]+)"/.exec(block)?.[1]
    if (name && version) out.push({ name, version, purl: `pkg:cargo/${name}@${version}` })
  }
  return out
}

const SOURCES: Array<[string, (text: string) => SbomComponent[]]> = [
  ['package-lock.json', fromPackageLock],
  ['requirements.txt', fromRequirements],
  ['go.mod', fromGoMod],
  ['Cargo.lock', fromCargoLock]
]

export async function buildSbom(root: string, projectName: string, toolVersion: string): Promise<{ json: string; notes: string[] }> {
  const components: SbomComponent[] = []
  const notes: string[] = []
  for (const [file, parse] of SOURCES) {
    const abs = resolveInside(root, file)
    if (!abs) continue
    let text: string
    try {
      text = await readFile(abs, 'utf8')
    } catch {
      continue
    }
    try {
      components.push(...parse(text))
    } catch {
      notes.push(`${file} could not be parsed`)
    }
  }
  if (components.length === 0) notes.push('No supported lockfile or manifest with pinned versions was found.')
  const seen = new Set<string>()
  const unique = components.filter((item) => (seen.has(item.purl) ? false : (seen.add(item.purl), true)))
  const bom = {
    bomFormat: 'CycloneDX',
    specVersion: '1.5',
    serialNumber: `urn:uuid:${randomUUID()}`,
    version: 1,
    metadata: {
      timestamp: new Date().toISOString(),
      tools: { components: [{ type: 'application', name: 'Octopus', version: toolVersion }] },
      component: { type: 'application', name: projectName, 'bom-ref': 'root' },
      properties: notes.map((note) => ({ name: 'octopus:note', value: note }))
    },
    components: unique.map((item) => ({ type: 'library', 'bom-ref': item.purl, name: item.name, version: item.version, purl: item.purl, ...(item.scope ? { scope: item.scope } : {}) }))
  }
  return { json: `${JSON.stringify(bom, null, 2)}\n`, notes }
}
