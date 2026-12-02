/** إعدادات التطبيق القابلة للحفظ. المفاتيح ليست هنا. */

import type { RunLimits } from '@core/domain/limits'
import { DEFAULT_LIMITS } from '@core/domain/limits'

/** أين تُشغَّل أوامر المشروع المفحوص: حاوية معزولة، الجهاز (موافقة صريحة)، أو لا شيء. */
export type ChecksPolicy = 'sandbox' | 'host' | 'off'

export interface RoleChoice {
  providerId: string
  model: string
}

export interface AppSettings {
  locale: 'ar' | 'en'
  theme: 'dark' | 'light'
  providerId: string
  model: string
  baseUrl: string
  roles: { analyze: RoleChoice; fix: RoleChoice; verify: RoleChoice }
  limits: RunLimits
  checksPolicy: ChecksPolicy
  /** إقرار المستخدم بأن رخصة CodeQL تنطبق على مشروعه (مجاني للمصادر المفتوحة فقط). افتراضياً false. */
  codeqlLicensed: boolean
}

export function defaultSettings(): AppSettings {
  const local = { providerId: 'local-rules', model: 'rules' }
  return {
    locale: 'ar',
    theme: 'dark',
    providerId: 'local-rules',
    model: 'rules',
    baseUrl: '',
    roles: { analyze: local, fix: { ...local }, verify: { ...local } },
    limits: { ...DEFAULT_LIMITS },
    checksPolicy: 'sandbox',
    codeqlLicensed: false
  }
}
