/** جسور النافذة نحو الفحص والإصلاح والإعدادات. المنطق يبقى في النواة. */

import { app, BrowserWindow, dialog, ipcMain, type IpcMainInvokeEvent } from 'electron'
import { readFile, writeFile } from 'node:fs/promises'
import { detectInstalledClis } from '@core/cli/system-probe'
import { FOLDER_DIALOG_PROPERTIES } from '@core/tools/folder-dialog'
import { assessProjectFolder } from '@core/tools/project-shape'
import { realRoot } from '@core/util/path'
import { knownProviderIds, validBaseUrl, validateSettings } from '@core/settings/validate'
import { loadCatalog } from '@core/agents/load-catalog'
import type { ScanReport, VerifyResult } from '@core/domain/report'
import { FixSession } from '@core/orchestrator/fix-session'
import { scanProject } from '@core/orchestrator/scan'
import { collectCompletion } from '@core/providers/collect'
import { createProvider, keyProblem } from '@core/providers/factory'
import { probeModels } from '@core/providers/model-probe'
import { presetById } from '@core/providers/presets'
import { reportToHtml } from '@core/report/html'
import { reportToMarkdown } from '@core/report/markdown'
import type { AppSettings } from '@shared/settings'
import { catalogDir, sampleProject } from '../paths'
import { prepareWritableSample } from '../sample-copy'
import path from 'node:path'
import { buildChatContext, chatSystemPrompt, localChatReply, normalizeEffort, type ChatFindingRef } from '@core/chat/context'
import { loadMemory, rememberChat, rememberDecision, saveMemory, summarizeMemory } from '@core/memory/project-memory'
import { resolveProvider } from '../provider'
import { getSecret, keychainAvailable, secretStatus, setSecret } from '../secrets/store'
import { readSettings, writeSettings } from '../settings-file'
import { isTrustedSender } from '@shared/ipc-sender'
import { reportToSarif } from '@core/report/sarif'
import { buildSbom } from '@core/report/sbom'

const sessions = new Map<string, FixSession>()
let catalogPromise: ReturnType<typeof loadCatalog> | null = null
let scanAbort: AbortController | null = null

function catalog() {
  catalogPromise ??= loadCatalog(catalogDir())
  return catalogPromise
}

/** يرفض أي نداء لا يأتي من صفحة التطبيق نفسها. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function handle(channel: string, listener: (event: IpcMainInvokeEvent, ...args: any[]) => unknown): void {
  ipcMain.handle(channel, (event, ...args) => {
    if (!isTrustedSender(event.senderFrame?.url, process.env.ELECTRON_RENDERER_URL)) throw new Error('مصدر النداء غير موثوق')
    return listener(event, ...args)
  })
}

export function registerIpc(getWindow: () => BrowserWindow | null): void {
  getWindow()?.setTitle(readSettings().locale === 'en' ? 'Octopus' : 'أخطبوط')
  handle('dialog:folder', async () => {
    const injected = process.env.OCTOPUS_E2E === '1' ? process.env.OCTOPUS_E2E_DIR : ''
    if (injected) return injected
    const win = getWindow()
    if (!win) return null
    const result = await dialog.showOpenDialog(win, { properties: [...FOLDER_DIALOG_PROPERTIES] })
    return result.canceled ? null : result.filePaths[0]
  })
  handle('sample:path', () => prepareWritableSample(sampleProject(), path.join(app.getPath('userData'), 'samples', 'vulnerable-shop')))
  handle('project:assess', (_event, root: string) => assessProjectFolder(String(root ?? '')))
  handle('settings:get', () => readSettings())
  handle('settings:save', (_event, settings: AppSettings) => {
    const result = validateSettings(settings)
    if (!result.ok) throw new Error(result.error)
    writeSettings(result.settings)
    getWindow()?.setTitle(result.settings.locale === 'en' ? 'Octopus' : 'أخطبوط')
    return readSettings()
  })
  handle('cli:detect', () => detectInstalledClis())
  handle('secrets:status', () => secretStatus())
  handle('secrets:set', (_event, id: string, value: string) => {
    if (!knownProviderIds().includes(id) || id.startsWith('cli:')) throw new Error('لا يُحفظ مفتاح لهذه الأداة')
    if (typeof value !== 'string') throw new Error('مفتاح غير صالح')
    setSecret(id, value)
    return secretStatus()
  })
  handle('secrets:keychain', () => keychainAvailable())
  handle('provider:test', async (_event, providerId: string, model: string, baseUrl: string) => {
    try {
      if (providerId === 'local-rules') return { ok: true, message: 'المحرك المحلي لا يحتاج اتصالاً' }
      if (providerId.startsWith('cli:')) {
        const resolved = await resolveProvider({ providerId, model })
        if (!resolved.provider) return { ok: false, message: resolved.note ?? 'الجلسة غير متاحة' }
        const result = await collectCompletion(resolved.provider, {
          model: resolved.model,
          maxTokens: 32,
          messages: [{ role: 'user', content: 'Reply with the word ok and nothing else.' }]
        })
        if (result.finishReason === 'error' || result.finishReason === 'timeout') return { ok: false, message: result.text.slice(0, 500) }
        return { ok: true, message: result.text.slice(0, 160) || 'تم الاتصال' }
      }
      if (typeof baseUrl === 'string' && baseUrl && !validBaseUrl(baseUrl)) return { ok: false, message: 'عنوان المزوّد يجب أن يكون http أو https' }
      const apiKey = getSecret(providerId)
      const problem = keyProblem(providerId, apiKey)
      if (problem) return { ok: false, message: problem }
      const provider = createProvider(providerId, { apiKey, model, baseUrl: baseUrl || undefined })
      const result = await collectCompletion(provider, {
        model,
        maxTokens: 16,
        messages: [{ role: 'user', content: 'Reply with the word ok' }]
      })
      return { ok: true, message: result.text.slice(0, 80) || 'تم الاتصال' }
    } catch (error) {
      return { ok: false, message: error instanceof Error ? error.message : 'فشل الاتصال' }
    }
  })
  handle('provider:probe', async (_event, providerId: string, baseUrl: string) => {
    const preset = presetById(String(providerId ?? ''))
    if (!preset) return { listed: [], accepted: [], rejected: [], error: 'مزوّد غير معروف' }
    const settings = readSettings()
    const apiKey = preset.kind === 'local-rules' ? '' : getSecret(preset.id)
    return probeModels({
      kind: preset.kind,
      baseUrl: (typeof baseUrl === 'string' && baseUrl) || settings.baseUrl || preset.baseUrl,
      apiKey,
      listed: preset.models
    })
  })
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
    return scanProject({
      root: project,
      catalog: agents,
      provider: resolved.provider,
      model: resolved.model,
      limits: settings.limits,
      locale: settings.locale,
      signal: scanAbort.signal,
      skillDir: path.join(path.dirname(catalogDir()), 'skills', 'security-audit'),
      onEvent: (payload) => event.sender.send('scan:event', payload)
    })
  })
  handle('scan:cancel', () => {
    scanAbort?.abort()
  })
  handle('fix:open', async (_event, report: ScanReport) => {
    const settings = readSettings()
    const { agents } = await catalog()
    const project = realRoot(report.root)
    if (!project) throw new Error('المسار ليس مجلداً')
    const fix = await resolveProvider(settings.roles.fix, project)
    const session = new FixSession({
      root: project,
      catalog: agents,
      limits: settings.limits,
      locale: settings.locale,
      fixProvider: fix.provider,
      fixModel: fix.model,
      checksPolicy: settings.checksPolicy
    })
    const opened = await session.open(report)
    keepSession(session)
    return { runId: session.runId, ...opened }
  })
  handle('fix:apply', async (_event, runId: string, ids: unknown) => {
    const session = sessions.get(runId)
    if (!session) throw new Error('جلسة الإصلاح غير موجودة')
    if (!Array.isArray(ids) || ids.some((id) => typeof id !== 'string')) throw new Error('قائمة الرقع غير صالحة')
    return session.apply(ids)
  })
  handle('fix:verify', async (_event, runId: string) => {
    const session = sessions.get(runId)
    if (!session) throw new Error('جلسة الإصلاح غير موجودة')
    const settings = readSettings()
    const reviewer = await resolveProvider(settings.roles.verify, session.root)
    return session.verify(true, reviewer.provider ? { provider: reviewer.provider, model: reviewer.model } : null)
  })
  handle('fix:rollback', async (_event, runId: string) => {
    const session = sessions.get(runId)
    if (!session) return
    await session.rollback()
    sessions.delete(runId)
  })
  handle('report:export', async (_event, report: ScanReport, verify: VerifyResult | null, format: string, localeArg: unknown) => {
    if (format !== 'md' && format !== 'html' && format !== 'pdf' && format !== 'sarif' && format !== 'sbom') throw new Error('صيغة التصدير غير معروفة')
    const win = getWindow()
    if (!win) return null
    if (format === 'sarif' || format === 'sbom') {
      const project = realRoot(report.root)
      const save = await dialog.showSaveDialog(win, {
        defaultPath: `octopus-${report.projectName}.${format === 'sarif' ? 'sarif' : 'cdx.json'}`,
        filters: [{ name: format === 'sarif' ? 'SARIF' : 'CycloneDX', extensions: [format === 'sarif' ? 'sarif' : 'json'] }]
      })
      if (save.canceled || !save.filePath) return null
      if (format === 'sarif') await writeFile(save.filePath, reportToSarif(report, app.getVersion()), 'utf8')
      else {
        if (!project) throw new Error('المسار ليس مجلداً')
        await writeFile(save.filePath, (await buildSbom(project, report.projectName, app.getVersion())).json, 'utf8')
      }
      return save.filePath
    }
    const filters =
      format === 'pdf'
        ? [{ name: 'PDF', extensions: ['pdf'] }]
        : format === 'html'
          ? [{ name: 'HTML', extensions: ['html'] }]
          : [{ name: 'Markdown', extensions: ['md'] }]
    const save = await dialog.showSaveDialog(win, { defaultPath: `octopus-${report.projectName}.${format === 'md' ? 'md' : format}`, filters })
    if (save.canceled || !save.filePath) return null
    const locale = localeArg === 'en' || localeArg === 'ar' ? localeArg : readSettings().locale
    if (format === 'pdf') {
      const pdfWindow = new BrowserWindow({
        show: false,
        webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false }
      })
      await pdfWindow.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(reportToHtml(report, verify, locale))}`)
      const data = await pdfWindow.webContents.printToPDF({ printBackground: true })
      pdfWindow.destroy()
      await writeFile(save.filePath, data)
    } else {
      const body = format === 'html' ? reportToHtml(report, verify, locale) : reportToMarkdown(report, verify, locale)
      await writeFile(save.filePath, body, 'utf8')
    }
    return save.filePath
  })
  handle('memory:layers', async (_event, root: string) => {
    const project = realRoot(String(root ?? ''))
    if (!project) return null
    const memory = await loadMemory(project)
    let auditRecords: number | null = null
    try {
      const raw = JSON.parse(await readFile(path.join(project, '.octopus', 'security-audit', 'findings.json'), 'utf8')) as unknown
      auditRecords = Array.isArray(raw) ? raw.length : null
    } catch {
      auditRecords = null
    }
    return { summary: summarizeMemory(memory), auditRecords, chats: memory.chats }
  })
  handle('memory:decide', async (_event, root: string, fingerprint: string, action: string) => {
    const project = realRoot(String(root ?? ''))
    if (!project) throw new Error('المسار ليس مجلداً')
    if (action !== 'accepted' && action !== 'rejected') throw new Error('قرار غير معروف')
    if (typeof fingerprint !== 'string' || !fingerprint) throw new Error('بصمة ناقصة')
    const memory = await loadMemory(project)
    rememberDecision(memory, { fingerprint, action, at: new Date().toISOString() })
    await saveMemory(project, memory)
    return summarizeMemory(memory)
  })
  handle('chat:ask', async (_event, body: unknown) => {
    const settings = readSettings()
    const messages = sanitizeChat(body)
    const packed = chatPayload(body)
    const cleanPath = path.join(path.dirname(catalogDir()), 'skills', 'clean-code', 'SKILL.md')
    const clean = await readFile(cleanPath, 'utf8').catch(() => '')
    const effort = normalizeEffort(body && typeof body === 'object' && 'effort' in body ? body.effort : 'medium')
    const requestedModel = body && typeof body === 'object' && 'model' in body && typeof body.model === 'string' ? body.model : ''
    const project = body && typeof body === 'object' && 'root' in body && typeof body.root === 'string' ? realRoot(body.root) : null
    const lastUser = [...messages].reverse().find((item) => item.role === 'user')?.content
    const resolved = await resolveProvider({ ...settings.roles.analyze, model: requestedModel || settings.roles.analyze.model })
    if (!resolved.provider) {
      const text = localChatReply(settings.locale)
      await persistChat(project, lastUser, text, 'local')
      return { ok: false, source: 'local' as const, text, included: packed.included, omitted: packed.omitted }
    }
    const result = await collectCompletion(resolved.provider, {
      model: resolved.model,
      maxTokens: effort === 'low' ? 280 : effort === 'medium' ? 700 : effort === 'high' ? 1200 : 1600,
      messages: [
        { role: 'system', content: chatSystemPrompt(settings.locale, packed.text, clean.slice(0, 2_000), effort) },
        ...messages
      ]
    })
    const failed = result.finishReason === 'error' || result.finishReason === 'timeout'
    const text = result.text.slice(0, 4_000) || localChatReply(settings.locale)
    await persistChat(project, lastUser, text, failed ? 'local' : 'model')
    return { ok: !failed, source: failed ? 'local' as const : 'model' as const, text, included: packed.included, omitted: packed.omitted }
  })
}

function keepSession(session: FixSession): void {
  sessions.set(session.runId, session)
  while (sessions.size > 8) {
    const oldest = sessions.keys().next().value
    if (!oldest) break
    sessions.delete(oldest)
  }
}

async function persistChat(root: string | null, user: string | undefined, assistant: string, source: 'local' | 'model'): Promise<void> {
  if (!root) return
  const memory = await loadMemory(root)
  if (user) rememberChat(memory, { role: 'user', content: user, at: new Date().toISOString() })
  rememberChat(memory, { role: 'assistant', content: assistant, source, at: new Date().toISOString() })
  await saveMemory(root, memory)
}

function chatPayload(body: unknown): { text: string; included: number; omitted: number } {
  if (!body || typeof body !== 'object' || !('findings' in body) || !Array.isArray(body.findings)) {
    return { text: '', included: 0, omitted: 0 }
  }
  const findings: ChatFindingRef[] = body.findings.slice(0, 500).flatMap((item) => {
    if (!item || typeof item !== 'object') return []
    const row = item as Partial<ChatFindingRef>
    if (typeof row.fingerprint !== 'string' || typeof row.ruleId !== 'string') return []
    return [{
      fingerprint: row.fingerprint.slice(0, 80),
      severity: typeof row.severity === 'string' ? row.severity.slice(0, 20) : 'info',
      file: typeof row.file === 'string' ? row.file.slice(0, 240) : '',
      line: typeof row.line === 'number' ? row.line : null,
      ruleId: row.ruleId.slice(0, 80),
      title: typeof row.title === 'string' ? row.title.slice(0, 180) : '',
      safePatch: row.safePatch === true
    }]
  })
  const focus = 'focusFingerprint' in body && typeof body.focusFingerprint === 'string' ? body.focusFingerprint : null
  return buildChatContext(findings, focus)
}

function sanitizeChat(body: unknown): Array<{ role: 'user' | 'assistant'; content: string }> {
  if (!body || typeof body !== 'object' || !('messages' in body) || !Array.isArray(body.messages)) return []
  return body.messages.slice(-8).flatMap((item) => {
    if (!item || typeof item !== 'object') return []
    const role = 'role' in item && item.role === 'assistant' ? 'assistant' : 'user'
    const content = 'content' in item && typeof item.content === 'string' ? item.content.slice(0, 2_000) : ''
    return content.trim() ? [{ role, content }] : []
  })
}
