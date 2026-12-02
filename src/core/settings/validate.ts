/** تنظيف الإعدادات قبل الحفظ. العناوين الغريبة والمزوّد المجهول يُرفضان. */

import { DEFAULT_LIMITS, type RunLimits } from '../domain/limits'
import { cliProviderIds } from '../cli/specs'
import { PROVIDER_PRESETS } from '../providers/presets'
import { defaultSettings, type AppSettings, type RoleChoice } from '../../shared/settings'

const BOUNDS: Record<keyof RunLimits, [number, number]> = {
  maxIterations: [1, 8],
  maxAttemptsPerFinding: [1, 4],
  maxAgents: [1, 16],
  maxStepsPerAgent: [1, 12],
  maxTokens: [1_000, 2_000_000],
  maxCostUsd: [0, 50],
  maxDurationMs: [5_000, 30 * 60 * 1000],
  maxFiles: [1, 2_000],
  maxFileBytes: [1_000, 1_000_000],
  maxFindings: [1, 500],
  commandTimeoutMs: [1_000, 120_000],
  maxLlmFindings: [1, 80],
  llmConcurrency: [1, 4]
}

export function knownProviderIds(): string[] {
  return [...PROVIDER_PRESETS.map((item) => item.id), ...cliProviderIds()]
}

export function validBaseUrl(value: string): boolean {
  if (!value.trim()) return true
  let url: URL
  try {
    url = new URL(value)
  } catch {
    return false
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return false
  if (url.username || url.password) return false
  if (/^[a-z][a-z0-9+.-]*:\/\/\//i.test(value.trim())) return false
  const host = url.hostname.replace(/^\[|\]$/g, '').toLowerCase()
  if (!host || host === '.') return false
  if (isMetadataHost(host) || isBlockedAddress(host)) return false
  if (url.protocol === 'http:' && !cleartextHostAllowed(host)) return false
  return true
}

function cleartextHostAllowed(host: string): boolean {
  if (host === 'localhost' || host === '::1' || host.endsWith('.localhost') || host.endsWith('.local')) return true
  const parts = ipv4(host)
  if (parts) {
    const [first, second] = parts
    if (first === 127 || first === 10) return true
    if (first === 192 && second === 168) return true
    return first === 172 && second >= 16 && second <= 31
  }
  if (!host.includes(':')) return false
  return /^f[cd][0-9a-f]{0,2}$/i.test(host.split(':')[0] ?? '')
}

function isMetadataHost(host: string): boolean {
  return host === 'metadata.google.internal' || host.endsWith('.metadata.google.internal')
}

function ipv4(host: string): number[] | null {
  const match = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/)
  if (!match) return null
  const parts = match.slice(1).map((part) => Number(part))
  return parts.some((part) => part > 255) ? null : parts
}

function isBlockedAddress(host: string): boolean {
  if (host === '0.0.0.0' || host === '::') return true
  const parts = ipv4(host)
  if (!parts) return false
  const [first, second] = parts
  if (first === 0) return true
  return first === 169 && second === 254
}

export function validateSettings(input: unknown, allowed: string[] = knownProviderIds()): { ok: true; settings: AppSettings } | { ok: false; error: string } {
  if (!input || typeof input !== 'object') return { ok: false, error: 'إعدادات غير صالحة' }
  const raw = input as Partial<AppSettings>
  if (raw.locale !== 'ar' && raw.locale !== 'en') return { ok: false, error: 'لغة غير معروفة' }
  if (raw.theme !== 'dark' && raw.theme !== 'light') return { ok: false, error: 'سمة غير معروفة' }
  if (typeof raw.baseUrl !== 'string' || !validBaseUrl(raw.baseUrl)) return { ok: false, error: 'عنوان المزوّد يجب أن يكون http أو https' }
  const providerId = typeof raw.providerId === 'string' ? raw.providerId : ''
  if (!allowed.includes(providerId)) return { ok: false, error: 'مزوّد غير معروف' }
  const roles = raw.roles
  if (!roles?.analyze || !roles.fix || !roles.verify) return { ok: false, error: 'أدوار النموذج ناقصة' }
  for (const role of [roles.analyze, roles.fix, roles.verify]) {
    if (!allowed.includes(role.providerId)) return { ok: false, error: 'مزوّد الدور غير معروف' }
    if (typeof role.model !== 'string' || role.model.length > 80) return { ok: false, error: 'اسم النموذج غير صالح' }
  }
  return {
    ok: true,
    settings: {
      locale: raw.locale,
      theme: raw.theme,
      providerId,
      model: typeof raw.model === 'string' ? raw.model.slice(0, 80) : defaultSettings().model,
      baseUrl: raw.baseUrl.trim(),
      roles: {
        analyze: cleanRole(roles.analyze),
        fix: cleanRole(roles.fix),
        verify: cleanRole(roles.verify)
      },
      limits: clampLimits(raw.limits),
      // أي قيمة غير معروفة تعود إلى الحاوية المعزولة، لا إلى الجهاز.
      checksPolicy: raw.checksPolicy === 'host' || raw.checksPolicy === 'off' ? raw.checksPolicy : 'sandbox',
      // true صريح فقط؛ أي قيمة أخرى أو إعداد قديم بلا الحقل = غير مُقرّ.
      codeqlLicensed: raw.codeqlLicensed === true
    }
  }
}

function cleanRole(role: RoleChoice): RoleChoice {
  return { providerId: role.providerId, model: role.model.slice(0, 80) }
}

export function clampLimits(input: Partial<RunLimits> | undefined): RunLimits {
  const next = { ...DEFAULT_LIMITS }
  if (!input) return next
  for (const key of Object.keys(BOUNDS) as (keyof RunLimits)[]) {
    const value = input[key]
    if (typeof value !== 'number' || !Number.isFinite(value)) continue
    const [min, max] = BOUNDS[key]
    next[key] = Math.min(max, Math.max(min, value))
  }
  return next
}
