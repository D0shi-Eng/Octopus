/** شريحة الإعدادات: تحميلها وحفظها، وكشف أدوات CLI، وتطبيق السمة واللغة على المستند. */

import { useEffect, useRef, useState } from 'react'
import type { CliReport } from '@core/cli/types'
import { defaultSettings, type AppSettings } from '@shared/settings'

export interface SettingsSlice {
  settings: AppSettings
  clis: CliReport[]
  saveSettings: (settings: AppSettings) => Promise<void>
}

function applyDocument(settings: AppSettings): void {
  document.documentElement.dataset.theme = settings.theme
  document.documentElement.lang = settings.locale
  document.documentElement.dir = settings.locale === 'ar' ? 'rtl' : 'ltr'
}

/** `onSettingsScreen` يعيد كشف الأدوات عند فتح شاشة الإعدادات. */
export function useSettingsSlice(onSettingsScreen: boolean): SettingsSlice {
  const [settings, setSettings] = useState<AppSettings>(defaultSettings())
  const [clis, setClis] = useState<CliReport[]>([])
  const detected = useRef(false)

  useEffect(() => {
    if (!window.octopus) return
    void window.octopus.getSettings().then((loaded) => {
      setSettings(loaded)
      applyDocument(loaded)
    })
  }, [])

  useEffect(() => {
    // مرة عند البدء، ثم كلما فُتحت شاشة الإعدادات (لا عند مغادرتها).
    if (!window.octopus || (detected.current && !onSettingsScreen)) return
    detected.current = true
    void window.octopus.detectClis?.().then(setClis).catch(() => setClis([]))
  }, [onSettingsScreen])

  useEffect(() => {
    applyDocument(settings)
    document.title = settings.locale === 'en' ? 'Octopus' : 'أخطبوط'
    localStorage.setItem('octopus-theme', settings.theme)
    localStorage.setItem('octopus-locale', settings.locale)
  }, [settings.theme, settings.locale])

  return {
    settings,
    clis,
    saveSettings: async (next) => setSettings(window.octopus ? await window.octopus.saveSettings(next) : next)
  }
}
