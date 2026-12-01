import { describe, expect, it } from 'vitest'
import { validateSettings, validBaseUrl } from '@core/settings/validate'
import { allowAppNavigation } from '@shared/navigation'
import { defaultSettings } from '@shared/settings'

function base() {
  return defaultSettings()
}

describe('التحقق من الإعدادات', () => {
  it('يقبل العنوان المحلي ويرفض file وjavascript والمضيف الفارغ', () => {
    expect(validBaseUrl('http://127.0.0.1:1234/v1')).toBe(true)
    expect(validBaseUrl('')).toBe(true)
    expect(validBaseUrl('file:///etc/passwd')).toBe(false)
    expect(validBaseUrl('javascript:alert(1)')).toBe(false)
    expect(validBaseUrl('http:///no-host')).toBe(false)
    expect(validBaseUrl('http://.')).toBe(false)
    expect(validBaseUrl('http://169.254.169.254/latest')).toBe(false)
    expect(validBaseUrl('https://user:secret@api.example.com/v1')).toBe(false)
    expect(validBaseUrl('http://example.com/v1')).toBe(false)
    expect(validBaseUrl('http://192.168.1.20:1234/v1')).toBe(true)
    expect(validBaseUrl('http://8.8.8.8/v1')).toBe(false)
    expect(validBaseUrl('https://api.openai.com/v1')).toBe(true)
    expect(validBaseUrl('http://localhost:11434/v1')).toBe(true)
    expect(allowAppNavigation('file:///C:/Windows/system32/notepad.exe', undefined)).toBe(false)
    expect(allowAppNavigation('http://127.0.0.1:5173/index.html', 'http://127.0.0.1:5173')).toBe(true)
    expect(allowAppNavigation('http://evil.example', 'http://127.0.0.1:5173')).toBe(false)
  })

  it('يثبت الأسقف ويرفض مزوّداً مجهولاً', () => {
    const settings = base()
    settings.limits.maxIterations = 99
    settings.limits.maxAgents = 0
    const result = validateSettings(settings)
    expect(result.ok).toBe(true)
    if (result.ok) {
      expect(result.settings.limits.maxIterations).toBe(8)
      expect(result.settings.limits.maxAgents).toBe(1)
    }
    const bad = validateSettings({ ...settings, providerId: 'cli:not-real' })
    expect(bad.ok).toBe(false)
    const cli = validateSettings({ ...settings, providerId: 'cli:claude', roles: { ...settings.roles, analyze: { providerId: 'cli:claude', model: 'cli-session' } } })
    expect(cli.ok).toBe(true)
  })
})
