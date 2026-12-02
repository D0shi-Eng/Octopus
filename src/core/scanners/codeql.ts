/**
 * محوّل CodeQL اختياري. رخصة CodeQL CLI تسمح به مجاناً لقواعد الشيفرة مفتوحة المصدر فقط؛
 * الشيفرة الخاصة تحتاج ترخيص GitHub Code Security. لذلك لا يعمل إلا بإقرار صريح من المستخدم،
 * ولا يثبّته أخطبوط ولا ينزّل حزم استعلامات (يستخدم الحزم المضمّنة في التثبيت المحلي).
 */

import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import type { Finding } from '../domain/finding'
import type { ScannerStatus } from '../domain/report'
import { runAllowed } from '../tools/command'
import { findingsFromSarif } from './sarif-import'

export const CODEQL_LICENSE_NOTE = 'CodeQL CLI is free only for open-source codebases; private code needs a GitHub Code Security licence.'

const LANGS: Array<[string, RegExp]> = [
  ['javascript', /\.(?:[cm]?jsx?|tsx?)$/i],
  ['python', /\.py$/i],
  ['go', /\.go$/i]
]
const SKIP = new Set(['node_modules', '.git', 'dist', 'out', 'build', 'vendor', '__pycache__'])

/** لغات CodeQL المدعومة هنا دون بناء (build-mode=none) والموجودة فعلاً في المشروع. */
export async function codeqlLanguages(root: string, limit = 3_000): Promise<string[]> {
  const found = new Set<string>()
  const queue = [root]
  let seen = 0
  while (queue.length && seen < limit && found.size < LANGS.length) {
    const dir = queue.shift()!
    const entries = await readdir(dir, { withFileTypes: true }).catch(() => [])
    for (const entry of entries) {
      seen++
      if (entry.isSymbolicLink()) continue
      if (entry.isDirectory()) {
        if (!SKIP.has(entry.name)) queue.push(path.join(dir, entry.name))
      } else {
        for (const [lang, pattern] of LANGS) if (pattern.test(entry.name)) found.add(lang)
      }
    }
  }
  return LANGS.map(([lang]) => lang).filter((lang) => found.has(lang))
}

export async function runCodeql(
  root: string,
  timeoutMs: number,
  locale: 'ar' | 'en',
  licensed: boolean,
  which: (name: string) => Promise<boolean>
): Promise<{ status: ScannerStatus; findings: Finding[] }> {
  if (!licensed) return { status: { id: 'codeql', state: 'skipped', detail: `Licence not acknowledged. ${CODEQL_LICENSE_NOTE}` }, findings: [] }
  if (!(await which('codeql'))) return { status: { id: 'codeql', state: 'unavailable', detail: 'codeql is not installed' }, findings: [] }
  const langs = await codeqlLanguages(root)
  if (langs.length === 0) return { status: { id: 'codeql', state: 'skipped', detail: 'no JavaScript/TypeScript, Python or Go sources' }, findings: [] }
  const work = await mkdtemp(path.join(tmpdir(), 'octopus-codeql-'))
  try {
    const findings: Finding[] = []
    const notes: string[] = []
    for (const lang of langs) {
      const db = path.join(work, lang)
      const created = await runAllowed('codeql', ['database', 'create', db, `--language=${lang}`, '--build-mode=none', `--source-root=${root}`, '--overwrite', '--quiet'], root, timeoutMs)
      if (created.exitCode !== 0) {
        notes.push(`${lang}: database failed${created.timedOut ? ' (timeout)' : ''}`)
        continue
      }
      const sarif = path.join(work, `${lang}.sarif`)
      const analyzed = await runAllowed('codeql', ['database', 'analyze', db, '--format=sarif-latest', `--output=${sarif}`, '--no-download', `codeql/${lang}-queries`, '--quiet'], root, timeoutMs)
      if (analyzed.exitCode !== 0) {
        notes.push(`${lang}: analyze failed${analyzed.timedOut ? ' (timeout)' : ''}`)
        continue
      }
      const parsed = findingsFromSarif(await readFile(sarif, 'utf8').catch(() => ''), root, locale)
      if (parsed) findings.push(...parsed)
      else notes.push(`${lang}: unreadable SARIF`)
    }
    const ran = langs.length > notes.length
    return {
      status: { id: 'codeql', state: ran ? 'ran' : 'failed', detail: `${findings.length} result(s) for ${langs.join(', ')}${notes.length ? `; ${notes.join('; ')}` : ''}` },
      findings
    }
  } finally {
    await rm(work, { recursive: true, force: true })
  }
}
