/** قراءة إعدادات الواجهة من مجلد المستخدم وكتابتها. */

import { readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { app } from 'electron'
import { validateSettings } from '@core/settings/validate'
import { defaultSettings, type AppSettings } from '@shared/settings'

export function settingsPath(): string {
  return path.join(app.getPath('userData'), 'settings.json')
}

export function readSettings(): AppSettings {
  try {
    const parsed = JSON.parse(readFileSync(settingsPath(), 'utf8')) as unknown
    const result = validateSettings(parsed)
    return result.ok ? result.settings : defaultSettings()
  } catch {
    return defaultSettings()
  }
}

export function writeSettings(settings: AppSettings): void {
  writeFileSync(settingsPath(), JSON.stringify(settings, null, 2))
}
