/** كشف التثبيت والدخول بأوامر الحالة فقط. لا قراءة لملفات الرموز. */

import { CLI_SPECS } from './specs'
import type { CliProbe, CliReport } from './types'

export async function detectClis(probe: CliProbe): Promise<CliReport[]> {
  const reports: CliReport[] = []
  for (const spec of CLI_SPECS) {
    const bin = await probe.locate(spec.binaries)
    if (!bin) {
      reports.push({
        id: spec.id,
        providerId: spec.providerId,
        labelAr: spec.labelAr,
        labelEn: spec.labelEn,
        state: 'missing',
        detailAr: spec.detailAr,
        detailEn: spec.detailEn,
        selectable: false,
        subscriptionAr: spec.subscriptionAr,
        subscriptionEn: spec.subscriptionEn
      })
      continue
    }
    let loggedIn = false
    if (spec.selectable === 'when-logged-in' && spec.statusArgs) {
      const result = await probe.run(bin, spec.statusArgs, 8_000)
      loggedIn = !result.timedOut && spec.classify(result.exitCode, result.output)
    }
    reports.push({
      id: spec.id,
      providerId: spec.providerId,
      labelAr: spec.labelAr,
      labelEn: spec.labelEn,
      state: loggedIn ? 'logged-in' : 'installed',
      path: bin,
      detailAr: loggedIn ? spec.detailAr : `${spec.detailAr} الحالة الآن: مثبتة وغير مؤكدة الدخول.`,
      detailEn: loggedIn ? spec.detailEn : `${spec.detailEn} Current state: installed, login not confirmed.`,
      selectable: loggedIn && spec.selectable === 'when-logged-in',
      subscriptionAr: spec.subscriptionAr,
      subscriptionEn: spec.subscriptionEn
    })
  }
  return reports
}
