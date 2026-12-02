/** قنوات الفحص وجلسة الإصلاح. */

import path from 'node:path'
import { loadCatalog } from '@core/agents/load-catalog'
import type { ScanReport } from '@core/domain/report'
import { FixSession } from '@core/orchestrator/fix-session'
import { scanProject } from '@core/orchestrator/scan'
import { narrowTrustedReport } from '@core/report/refresh'
import { assessProjectFolder } from '@core/tools/project-shape'
import { realRoot } from '@core/util/path'
import { catalogDir } from '../../paths'
import { resolveProvider } from '../../provider'
import { readSettings } from '../../settings-file'
import { handle } from '../guard'

const sessions = new Map<string, FixSession>()
/**
 * آخر تقرير أنتجه الفحص في العملية الرئيسية لكل مشروع: مصدر الحقيقة لجلسة الإصلاح.
 * الواجهة لا تستطيع إدخال نتيجة أو رقعة؛ يمكنها فقط تضييق القائمة ببصمات موجودة.
 */
const trustedReports = new Map<string, ScanReport>()
let catalogPromise: ReturnType<typeof loadCatalog> | null = null
let scanAbort: AbortController | null = null

function catalog() {
  catalogPromise ??= loadCatalog(catalogDir())
  return catalogPromise
}

function keepSession(session: FixSession): void {
  sessions.set(session.runId, session)
  while (sessions.size > 8) {
    const oldest = sessions.keys().next().value
    if (!oldest) break
    sessions.delete(oldest)
  }
}

function sessionOf(runId: string): FixSession {
  const session = sessions.get(runId)
  if (!session) throw new Error('جلسة الإصلاح غير موجودة')
  return session
}

export function registerScanHandlers(): void {
  handle('scan:start', async (event, root: string) => {
    scanAbort?.abort()
    scanAbort = new AbortController()
    const settings = readSettings()
    const { agents, errors } = await catalog()
    if (errors.length) event.sender.send('scan:event', { type: 'log', message: errors.slice(0, 3).join(' | ') })
    const project = realRoot(root)
    if (!project) throw new Error(settings.locale === 'en' ? 'Choose a folder, not a file.' : 'اختر مجلدًا، لا ملفًا.')
    const shape = await assessProjectFolder(project)
    if (shape.kind !== 'project') throw new Error(settings.locale === 'en' ? shape.messageEn : shape.messageAr)
    const resolved = await resolveProvider(settings.roles.analyze, project)
    if (resolved.note) event.sender.send('scan:event', { type: 'log', message: resolved.note })
    const report = await scanProject({
      root: project,
      catalog: agents,
      provider: resolved.provider,
      model: resolved.model,
      limits: settings.limits,
      locale: settings.locale,
      signal: scanAbort.signal,
      skillDir: path.join(path.dirname(catalogDir()), 'skills', 'security-audit'),
      // البوابة 4 تعمل فقط حين يختار المستخدم الحاوية المعزولة؛ لا إثبات على الجهاز أبداً.
      poc: settings.checksPolicy === 'sandbox',
      codeql: settings.codeqlLicensed,
      onEvent: (payload) => event.sender.send('scan:event', payload)
    })
    trustedReports.set(project, report)
    return report
  })
  handle('scan:cancel', () => {
    scanAbort?.abort()
  })
  handle('fix:open', async (_event, report: ScanReport) => {
    const settings = readSettings()
    const { agents } = await catalog()
    const project = realRoot(typeof report?.root === 'string' ? report.root : '')
    if (!project) throw new Error('المسار ليس مجلداً')
    const trusted = trustedReports.get(project)
    if (!trusted) throw new Error(settings.locale === 'en' ? 'Scan this project before opening fixes.' : 'افحص المشروع قبل فتح الإصلاح.')
    const authoritative = narrowTrustedReport(trusted, report)
    const fix = await resolveProvider(settings.roles.fix, project)
    const session = new FixSession({
      root: project, catalog: agents, limits: settings.limits, locale: settings.locale,
      fixProvider: fix.provider, fixModel: fix.model, checksPolicy: settings.checksPolicy
    })
    const opened = await session.open(authoritative)
    keepSession(session)
    return { runId: session.runId, ...opened }
  })
  handle('fix:apply', async (_event, runId: string, ids: unknown) => {
    if (!Array.isArray(ids) || ids.some((id) => typeof id !== 'string')) throw new Error('قائمة الرقع غير صالحة')
    return sessionOf(runId).apply(ids)
  })
  handle('fix:verify', async (_event, runId: string) => {
    const session = sessionOf(runId)
    const reviewer = await resolveProvider(readSettings().roles.verify, session.root)
    return session.verify(true, reviewer.provider ? { provider: reviewer.provider, model: reviewer.model } : null)
  })
  handle('fix:rollback', async (_event, runId: string) => {
    const session = sessions.get(runId)
    if (!session) return
    await session.rollback()
    sessions.delete(runId)
  })
}
