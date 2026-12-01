/** مقارنة إصدارات مثبّتة بسجل حقيقي. إن تعذّر الاتصال فلا يُخترع رقم. */

import { readFile } from 'node:fs/promises'
import type { FileEntry } from '../domain/events'
import type { Finding } from '../domain/finding'
import { withLocale } from '../domain/present'
import type { ScannerStatus } from '../domain/report'
import { resolveInside } from '../util/path'
import { shortHash } from '../util/hash'

export interface LibraryAudit {
  status: ScannerStatus
  findings: Finding[]
}

interface Pinned {
  name: string
  version: string
  file: string
  ecosystem: 'npm' | 'pypi'
}

export async function auditLibraries(
  root: string,
  files: FileEntry[],
  locale: 'ar' | 'en',
  fetchImpl: typeof fetch = fetch,
  budgetMs = 8_000
): Promise<LibraryAudit> {
  const pinned = await pinnedDependencies(root, files)
  if (pinned.length === 0) {
    return {
      status: {
        id: 'library-registry',
        state: 'skipped',
        detail: locale === 'ar' ? 'لا إصدارات مثبّتة بدقة تُقارَن' : 'No exact installed versions to compare'
      },
      findings: []
    }
  }
  const findings: Finding[] = []
  const unchecked: string[] = []
  const deadline = Date.now() + budgetMs
  let failed = false
  for (const dep of pinned) {
    if (Date.now() > deadline) {
      unchecked.push(dep.name)
      continue
    }
    const latest = await registryVersion(dep, fetchImpl)
    if (!latest) {
      failed = true
      unchecked.push(dep.name)
      continue
    }
    if (latest.deprecated) {
      findings.push(make(dep, locale, 'registry-deprecated', 'medium', {
        titleAr: `الحزمة ${dep.name} معلّمة كمهجورة في السجل`,
        titleEn: `Package ${dep.name} is marked deprecated in the registry`,
        explanationAr: `الملف ${dep.file} يثبت ${dep.version}. السجل قال: ${latest.deprecated}`,
        explanationEn: `${dep.file} pins ${dep.version}. The registry said: ${latest.deprecated}`,
        suggestionAr: 'اقرأ رسالة السجل قبل استبدال الحزمة.',
        suggestionEn: 'Read the registry notice before replacing the package.'
      }))
    }
    if (isOlder(dep.version, latest.version)) {
      findings.push(make(dep, locale, 'registry-newer', 'low', {
        titleAr: `السجل يعلن إصداراً أحدث من ${dep.name}`,
        titleEn: `The registry lists a newer ${dep.name}`,
        explanationAr: `${dep.file} يثبت ${dep.version}. رد السجل: ${latest.version}. لم يُخترع الرقم.`,
        explanationEn: `${dep.file} pins ${dep.version}. The registry replied: ${latest.version}. The number was not invented.`,
        suggestionAr: 'اقرأ سجل التغيير قبل التحديث. وجود إصدار أحدث ليس ثغرة بحد ذاته.',
        suggestionEn: 'Read the changelog before upgrading. A newer release is not itself a vulnerability.'
      }))
    }
  }
  const missed = unchecked.length ? (locale === 'ar' ? ` لم يُفحص: ${unchecked.slice(0, 8).join('، ')}` : ` Not checked: ${unchecked.slice(0, 8).join(', ')}`) : ''
  return {
    status: {
      id: 'library-registry',
      state: failed && findings.length === 0 ? 'failed' : 'ran',
      detail: (failed
        ? locale === 'ar'
          ? 'تعذّر الاتصال بالسجل لبعض الحزم، ولم يُستنتج إصدار لها.'
          : 'The registry could not be reached for some packages, so no version was inferred for them.'
        : locale === 'ar'
          ? `قورن ${pinned.length - unchecked.length} إصداراً.`
          : `Compared ${pinned.length - unchecked.length} versions.`) + missed
    },
    findings
  }
}

async function pinnedDependencies(root: string, files: FileEntry[]): Promise<Pinned[]> {
  const out: Pinned[] = []
  const pkg = files.find((file) => file.zone === 'project' && file.path === 'package.json')
  const lock = files.find((file) => file.zone === 'project' && (file.path === 'package-lock.json' || file.path === 'npm-shrinkwrap.json'))
  if (pkg) {
    const direct = await readJson(root, pkg.path)
    const locked = lock ? await lockVersions(root, lock.path) : {}
    const deps = {
      ...(objectOf(direct?.dependencies)),
      ...(objectOf(direct?.devDependencies))
    }
    for (const [name, range] of Object.entries(deps)) {
      const version = locked[name] ?? exact(range)
      if (version) out.push({ name, version, file: locked[name] ? lock!.path : 'package.json', ecosystem: 'npm' })
    }
  }
  const requirements = files.find((file) => file.zone === 'project' && file.path === 'requirements.txt')
  if (requirements) {
    const text = await readFileSafe(root, requirements.path)
    for (const line of text.split('\n')) {
      const match = line.trim().match(/^([A-Za-z0-9_.-]+)==(\d+\.\d+\.\d+)/)
      if (match) out.push({ name: match[1], version: match[2], file: 'requirements.txt', ecosystem: 'pypi' })
    }
  }
  return out
}

async function registryVersion(dep: Pinned, fetchImpl: typeof fetch): Promise<{ version: string; deprecated?: string } | null> {
  const url = dep.ecosystem === 'npm'
    ? `https://registry.npmjs.org/${dep.name.replace('/', '%2f')}/latest`
    : `https://pypi.org/pypi/${encodeURIComponent(dep.name)}/json`
  try {
    const response = await fetchImpl(url, { signal: AbortSignal.timeout(4_000) })
    if (!response.ok) return null
    const json = await response.json() as { version?: string; deprecated?: string; info?: { version?: string } }
    const version = dep.ecosystem === 'npm' ? json.version : json.info?.version
    if (!version || !exact(version)) return null
    return { version, deprecated: typeof json.deprecated === 'string' && json.deprecated ? json.deprecated : undefined }
  } catch {
    return null
  }
}

function make(dep: Pinned, locale: 'ar' | 'en', ruleId: string, severity: Finding['severity'], copy: Parameters<typeof withLocale>[1]): Finding {
  const fingerprint = shortHash(`${ruleId}:${dep.name}:${dep.version}`)
  return {
    id: `lib_${fingerprint.slice(0, 10)}`,
    agentId: 'deps.registry',
    ruleId,
    severity,
    ...withLocale(locale, copy),
    file: dep.file,
    confidence: 'high',
    fingerprint
  }
}

function exact(version: string | undefined): string | null {
  const match = version?.trim().match(/^(\d+\.\d+\.\d+)$/)
  return match ? match[1] : null
}

function isOlder(installed: string, latest: string): boolean {
  const left = installed.split('.').map(Number)
  const right = latest.split('.').map(Number)
  for (let i = 0; i < 3; i++) {
    if (left[i] < right[i]) return true
    if (left[i] > right[i]) return false
  }
  return false
}

function objectOf(value: unknown): Record<string, string> {
  if (!value || typeof value !== 'object') return {}
  return value as Record<string, string>
}

async function lockVersions(root: string, rel: string): Promise<Record<string, string>> {
  const json = await readJson(root, rel)
  const packages = objectOf(json?.packages)
  const versions: Record<string, string> = {}
  for (const [key, value] of Object.entries(packages)) {
    if (!key.startsWith('node_modules/')) continue
    const name = key.slice('node_modules/'.length)
    if (name.includes('node_modules/')) continue
    const version = exact((value as { version?: string }).version)
    if (version) versions[name] = version
  }
  return versions
}

async function readJson(root: string, rel: string): Promise<Record<string, unknown> | null> {
  try {
    return JSON.parse(await readFileSafe(root, rel)) as Record<string, unknown>
  } catch {
    return null
  }
}

async function readFileSafe(root: string, rel: string): Promise<string> {
  const abs = resolveInside(root, rel)
  if (!abs) return ''
  return readFile(abs, 'utf8')
}
