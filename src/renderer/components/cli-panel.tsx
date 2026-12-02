/** لوحة أدوات سطر الأوامر: مثبتة، أو مسجّلة، أو غائبة. */

import { useState } from 'react'
import { CLI_SPECS } from '@core/cli/specs'
import type { CliReport } from '@core/cli/types'
import { useProvider } from '@shared/apply-model'
import type { AppSettings } from '@shared/settings'
import { ModelField } from './model-field'

export function CliPanel(props: {
  ar: boolean
  reports: CliReport[]
  draft: AppSettings
  onUse: (next: AppSettings) => void
}) {
  const tx = (arText: string, enText: string) => (props.ar ? arText : enText)
  const [picked, setPicked] = useState<Record<string, string>>({})
  return (
    <section className="card cli-card">
      <div>
        <p className="eyebrow">{tx('جلسات الاشتراك', 'Subscription sessions')}</p>
        <h2>{tx('أدوات سطر الأوامر', 'Command-line tools')}</h2>
        <p className="muted">
          {tx(
            'الاشتراك يُستخدم عبر الأداة نفسها. لا نقرأ ملفات الرموز ولا نرسلها إلى واجهة HTTP. معرّف في القائمة قد يرفضه الحساب.',
            'A subscription is used through that CLI. Token files are not read and are not sent to an HTTP API. The account may reject a listed model id.'
          )}
        </p>
      </div>
      <div className="cli-table">
      {props.reports.map((report) => {
        const spec = CLI_SPECS.find((item) => item.providerId === report.providerId)
        const model = picked[report.id] ?? spec?.defaultModel ?? ''
        const active = props.draft.providerId === report.providerId
        return (
          <article key={report.id} className="cli-row" data-on={active} data-state={report.state}>
            <div className="cli-id">
              <strong>{props.ar ? report.labelAr : report.labelEn}</strong>
              <span className="status-pill" data-state={report.state}>{label(report.state, props.ar)}</span>
            </div>
            <p className="muted small">{props.ar ? report.detailAr : report.detailEn}</p>
            {report.selectable && spec && (report.models?.length || spec.models.length) ? (
              <ModelField
                label={tx('النموذج', 'Model')}
                customLabel={tx('معرّف آخر', 'Other model id')}
                models={report.models?.length ? report.models : spec.models}
                value={model}
                onChange={(next) => setPicked((current) => ({ ...current, [report.id]: next }))}
              />
            ) : <p className="muted small">{report.selectable ? tx('بلا علامة نموذج موثّقة', 'No documented model flag') : tx('ليست جلسة قابلة للاختيار', 'Not offered as a session')}</p>}
            <button
              className="btn"
              type="button"
              data-active={active ? 'true' : 'false'}
              disabled={!report.selectable}
              onClick={() => props.onUse(useProvider(props.draft, report.providerId, spec?.passesModel ? model : ''))}
            >
              {active ? tx('مستخدمة', 'In use') : tx('استخدم', 'Use')}
            </button>
          </article>
        )
      })}
      </div>
    </section>
  )
}

function label(state: CliReport['state'], ar: boolean): string {
  if (state === 'logged-in') return ar ? 'مثبتة ومسجّلة' : 'installed and logged in'
  if (state === 'installed') return ar ? 'مثبتة' : 'installed'
  return ar ? 'غير مثبتة' : 'not installed'
}
