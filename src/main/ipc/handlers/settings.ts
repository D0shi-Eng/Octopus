/** قنوات المشروع والإعدادات والمفاتيح واختبار المزوّدين. */

import { app, dialog, type BrowserWindow } from 'electron'
import path from 'node:path'
import { detectInstalledClis } from '@core/cli/system-probe'
import { FOLDER_DIALOG_PROPERTIES } from '@core/tools/folder-dialog'
import { assessProjectFolder } from '@core/tools/project-shape'
import { knownProviderIds, validBaseUrl, validateSettings } from '@core/settings/validate'
import { collectCompletion } from '@core/providers/collect'
import { createProvider, keyProblem } from '@core/providers/factory'
import { probeModels } from '@core/providers/model-probe'
import { presetById } from '@core/providers/presets'
import type { AppSettings } from '@shared/settings'
import { sampleProject } from '../../paths'
import { prepareWritableSample } from '../../sample-copy'
import { resolveProvider } from '../../provider'
import { getSecret, keychainAvailable, secretStatus, setSecret } from '../../secrets/store'
import { readSettings, writeSettings } from '../../settings-file'
import { handle } from '../guard'

const title = (locale: string) => (locale === 'en' ? 'Octopus' : 'أخطبوط')

export function registerSettingsHandlers(getWindow: () => BrowserWindow | null): void {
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
    getWindow()?.setTitle(title(result.settings.locale))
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
  handle('provider:test', (_event, providerId: string, model: string, baseUrl: string) => testProvider(providerId, model, baseUrl))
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
}

/** اختبار اتصال حقيقي بطلب قصير؛ الفشل يُعاد نصاً ولا يُخفى. */
async function testProvider(providerId: string, model: string, baseUrl: string): Promise<{ ok: boolean; message: string }> {
  try {
    if (providerId === 'local-rules') return { ok: true, message: 'المحرك المحلي لا يحتاج اتصالاً' }
    if (providerId.startsWith('cli:')) {
      const resolved = await resolveProvider({ providerId, model })
      if (!resolved.provider) return { ok: false, message: resolved.note ?? 'الجلسة غير متاحة' }
      const result = await collectCompletion(resolved.provider, { model: resolved.model, maxTokens: 32, messages: [{ role: 'user', content: 'Reply with the word ok and nothing else.' }] })
      if (result.finishReason === 'error' || result.finishReason === 'timeout') return { ok: false, message: result.text.slice(0, 500) }
      return { ok: true, message: result.text.slice(0, 160) || 'تم الاتصال' }
    }
    if (typeof baseUrl === 'string' && baseUrl && !validBaseUrl(baseUrl)) return { ok: false, message: 'عنوان المزوّد يجب أن يكون http أو https' }
    const apiKey = getSecret(providerId)
    const problem = keyProblem(providerId, apiKey)
    if (problem) return { ok: false, message: problem }
    const provider = createProvider(providerId, { apiKey, model, baseUrl: baseUrl || undefined })
    const result = await collectCompletion(provider, { model, maxTokens: 16, messages: [{ role: 'user', content: 'Reply with the word ok' }] })
    if (result.finishReason === 'error' || result.finishReason === 'timeout') return { ok: false, message: result.text.slice(0, 500) }
    return { ok: true, message: result.text.slice(0, 80) || 'تم الاتصال' }
  } catch (error) {
    return { ok: false, message: error instanceof Error ? error.message : 'فشل الاتصال' }
  }
}
