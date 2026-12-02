/** مرحلة الأدوات الخارجية: تبدأ مبكراً وتعمل بالتوازي مع وكلاء النموذج، ثم تُدمج نتائجها. */

import type { FileEntry } from '../../domain/events'
import type { Finding } from '../../domain/finding'
import type { ScannerStatus } from '../../domain/report'
import { auditLibraries } from '../../scanners/libraries'
import { runExternalScanners, type ExternalScan } from '../../scanners/external'
import type { ScanRun } from '../scan-run'

export type ExternalRunner = (root: string, timeoutMs: number) => Promise<ExternalScan>

export function startExternal(run: ScanRun, root: string, files: FileEntry[], runner?: ExternalRunner, options: { codeql?: boolean } = {}): Promise<[ExternalScan, { status: ScannerStatus; findings: Finding[] }]> | null {
  if (run.stopped()) return null
  const external = runner ?? ((target: string, timeoutMs: number) => runExternalScanners(target, timeoutMs, run.locale, options))
  return Promise.all([
    external(root, run.limits.commandTimeoutMs),
    auditLibraries(root, files, run.locale).catch(() => ({
      status: { id: 'library-registry', state: 'failed' as const, detail: run.locale === 'ar' ? 'تعذّر فحص السجل.' : 'The registry check failed.' },
      findings: [] as Finding[]
    }))
  ])
}

export async function mergeExternal(run: ScanRun, pending: ReturnType<typeof startExternal>): Promise<void> {
  if (!pending) {
    run.scanner({ id: 'npm-audit', state: 'skipped', detail: 'لم يُطلب' })
    run.scanner({ id: 'semgrep', state: 'skipped' })
    return
  }
  const [extra, libraries] = await pending
  for (const status of [...extra.statuses, libraries.status]) run.scanner(status)
  for (const finding of [...extra.findings, ...libraries.findings]) run.addFinding(finding)
}
