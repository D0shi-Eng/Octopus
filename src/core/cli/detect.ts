/** كشف التثبيت والدخول بأوامر الحالة فقط. لا قراءة لملفات الرموز. */

import { CLI_SPECS, usableAsSession } from './specs'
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
    let models: string[] | undefined
    if (spec.selectable === 'when-logged-in' && spec.statusArgs) {
      const result = await probe.run(bin, spec.statusArgs, 15_000)
      loggedIn = !result.timedOut && spec.classify(result.exitCode, result.output)
      if (loggedIn && spec.statusArgs[0] === 'models') models = parseModelList(result.output)
    } else if (spec.selectable === 'when-configured') {
      loggedIn = (await probe.configured?.(spec.id)) ?? false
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
      selectable: loggedIn && usableAsSession(spec),
      subscriptionAr: spec.subscriptionAr,
      subscriptionEn: spec.subscriptionEn,
      models
    })
  }
  return reports
}

/** أول عمود من كل سطر يشبه معرّف نموذج (مثل «gemini-4-hydrogen-high<TAB>Gemini 4 …»). */
export function parseModelList(output: string): string[] {
  const ids = output
    .split(/\r?\n/)
    .map((line) => line.trim().split(/\s+/)[0] ?? '')
    .filter((id) => /^[a-z0-9][\w.:/-]{2,79}$/i.test(id) && /\d|-/.test(id))
  return [...new Set(ids)].slice(0, 40)
}
