/** جسور النافذة نحو النواة: تسجيل مجموعات القنوات فقط؛ كل مجموعة في ملفها تحت handlers/. */

import type { BrowserWindow } from 'electron'
import { readSettings } from '../settings-file'
import { registerExportHandlers } from './handlers/export'
import { registerMemoryHandlers } from './handlers/memory'
import { registerScanHandlers } from './handlers/scan'
import { registerSettingsHandlers } from './handlers/settings'

export function registerIpc(getWindow: () => BrowserWindow | null): void {
  getWindow()?.setTitle(readSettings().locale === 'en' ? 'Octopus' : 'أخطبوط')
  registerSettingsHandlers(getWindow)
  registerScanHandlers()
  registerExportHandlers(getWindow)
  registerMemoryHandlers()
}
