/** عرض حكم التحقق والبوابات الأربع لكل نتيجة. */

import type { Verification } from '@core/domain/verification'

const VERDICT_AR: Record<string, string> = { confirmed: 'مؤكد', needs_validation: 'يحتاج تحقق', rejected: 'مرفوض', hardening: 'تحصين', structural: 'بنيوي' }
const VERDICT_EN: Record<string, string> = { confirmed: 'Confirmed', needs_validation: 'Needs validation', rejected: 'Rejected', hardening: 'Hardening', structural: 'Structural' }
const GATE_AR = { source: 'المصدر', flow: 'التدفق', corroboration: 'شاهد مستقل', execution: 'تنفيذ معزول' }
const GATE_EN = { source: 'Source', flow: 'Flow', corroboration: 'Independent witness', execution: 'Sandboxed execution' }

export function VerdictBadge({ verification, ar }: { verification?: Verification; ar: boolean }) {
  if (!verification) return null
  return (
    <span className="chip verdict" data-verdict={verification.verdict}>
      {(ar ? VERDICT_AR : VERDICT_EN)[verification.verdict]}
    </span>
  )
}

export function VerificationPanel({ verification, ar }: { verification?: Verification; ar: boolean }) {
  if (!verification) return null
  const labels = ar ? GATE_AR : GATE_EN
  return (
    <div className="gates">
      <p className="muted small">
        {verification.cwe ? `${verification.cwe} · ` : ''}
        {ar ? 'المحركات: ' : 'Engines: '}{verification.engines.join(', ')}
        {verification.context === 'test' ? (ar ? ' · مسار اختبار' : ' · test path') : ''}
      </p>
      <ul className="gate-list">
        {(Object.keys(labels) as Array<keyof typeof labels>).map((key) => (
          <li key={key} data-status={verification.gates[key].status}>
            <strong>{labels[key]}</strong> <span className="muted">{verification.gates[key].status}</span> — {verification.gates[key].detail}
          </li>
        ))}
      </ul>
      {verification.flow && (
        <p className="muted small">{verification.flow.map((step) => `${step.kind}:${step.name}@${step.line}`).join(' → ')}</p>
      )}
      <p className="small">{verification.reason}</p>
    </div>
  )
}
