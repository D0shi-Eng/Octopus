/** يبني المزوّد من الإعدادات. جلسة الأداة لا تتحول إلى مفتاح HTTP. */

import { createCliProvider } from '@core/cli/provider'
import { specByProviderId, usableAsSession, usableCliModel } from '@core/cli/specs'
import { detectInstalledClis } from '@core/cli/system-probe'
import { createProvider, keyProblem } from '@core/providers/factory'
import type { LlmProvider } from '@core/providers/types'
import type { RoleChoice } from '@shared/settings'
import { readSettings } from './settings-file'
import { getSecret } from './secrets/store'

export async function resolveProvider(role: RoleChoice, cwd?: string): Promise<{ provider: LlmProvider | null; model: string; note?: string }> {
  const settings = readSettings()
  const providerId = role.providerId || settings.providerId
  const model = role.model || settings.model
  if (providerId === 'local-rules') return { provider: null, model: 'rules' }
  if (providerId.startsWith('cli:')) return resolveCli(providerId, model, cwd)
  const apiKey = getSecret(providerId)
  const problem = keyProblem(providerId, apiKey)
  if (problem) return { provider: null, model, note: problem }
  return {
    provider: createProvider(providerId, { apiKey, model, baseUrl: settings.baseUrl || undefined }),
    model
  }
}

async function resolveCli(providerId: string, requested: string, cwd?: string): Promise<{ provider: LlmProvider | null; model: string; note?: string }> {
  const spec = specByProviderId(providerId)
  if (!spec || !usableAsSession(spec)) {
    return { provider: null, model: '', note: 'هذه الأداة لا تُستخدم كجلسة. / This CLI is not used as a session.' }
  }
  const model = usableCliModel(spec, requested)
  const reports = await detectInstalledClis()
  const report = reports.find((item) => item.providerId === providerId)
  if (!report || report.state === 'missing' || !report.path) {
    return { provider: null, model, note: 'الأداة غير مثبتة. / The CLI is not installed.' }
  }
  if (report.state !== 'logged-in') {
    return { provider: null, model, note: `${report.detailAr}\n${report.detailEn}` }
  }
  return { provider: createCliProvider(spec, report.path, model, { cwd }), model }
}
