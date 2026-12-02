/** التقرير: درجة واحدة في كل مرة، والملاحظات مجمّعة حسب الملف. */

import { useMemo, useState } from 'react'
import { presentText } from '@core/domain/present'
import { filterChoices, type SeverityFilter } from '@core/domain/severity'
import { STOP_LABEL_AR, STOP_LABEL_EN } from '@core/report/honesty'
import { countsBySeverity, firstBusySeverity, groupByFile } from '@core/report/triage'
import { useStore } from '../state/store'
import { VerdictBadge, VerificationPanel } from '../components/verification'

export function ReportScreen() {
  const store = useStore()
  const report = store.report
  const ar = store.settings.locale === 'ar'
  const locale = ar ? 'ar' : 'en'
  const tx = (a: string, e: string) => (ar ? a : e)
  const initial = report ? firstBusySeverity(report.findings) : 'all'
  const [filter, setFilter] = useState<SeverityFilter>(initial)
  const [openId, setOpenId] = useState<string | null>(null)
  const counts = useMemo(() => countsBySeverity(report?.findings ?? []), [report])
  if (!report) return <p className="muted">{tx('لا تقرير بعد.', 'No report yet.')}</p>
  const visible = report.findings.filter((finding) => filter === 'all' || finding.severity === filter)
  const groups = groupByFile(visible)
  return (
    <div className="desk">
      <aside className="rail">
        <p className="eyebrow">{tx('ماذا أراجع الآن', 'What to review now')}</p>
        <div className="sev-list" role="toolbar" aria-label={tx('تصفية الخطورة', 'Severity filter')}>
          {filterChoices(filter).map((choice) => {
            const count = choice.id === 'all' ? report.findings.length : counts[choice.id]
            return (
              <button key={choice.id} type="button" className="sev-btn" data-active={choice.active ? 'true' : 'false'} aria-pressed={choice.active} onClick={() => setFilter(choice.id)}>
                <span>{choice.id === 'all' ? tx('الكل', 'All') : choice.id}</span>
                <strong>{count}</strong>
              </button>
            )
          })}
        </div>
        <p className="muted small">{tx(`${report.coverage.filesRead} ملفات قُرئت بالكامل · ${report.coverage.agentsRan} وكلاء اشتغلوا من ${report.coverage.agentsSelected}. الكتالوج ${report.coverage.catalogSize} وليس تغطية كاملة.`, `${report.coverage.filesRead} files fully read · ${report.coverage.agentsRan} of ${report.coverage.agentsSelected} selected agents ran. Catalog size ${report.coverage.catalogSize} is not full coverage.`)}</p>
        <button className="btn-coral" type="button" onClick={() => void store.startFix()}>{tx('راجع الرقع الآمنة', 'Review safe patches')}</button>
        <div className="row">
          <button className="btn" type="button" onClick={() => void store.exportReport('md')}>Markdown</button>
          <button className="btn" type="button" onClick={() => void store.exportReport('html')}>HTML</button>
          <button className="btn" type="button" onClick={() => void store.exportReport('pdf')}>PDF</button>
          <button className="btn" type="button" onClick={() => void store.exportReport('sarif')}>SARIF</button>
          <button className="btn" type="button" onClick={() => void store.exportReport('sbom')}>SBOM</button>
        </div>
      </aside>
      <section className="sheet">
        <h1 className="sheet-title">{report.projectName}</h1>
        <p className="honesty">{ar ? report.honestyAr : report.honestyEn}</p>
        {report.verdicts && (
          <p className="muted">
            {tx(
              `بعد بوابات التحقق: ${report.verdicts.confirmed} مؤكد · ${report.verdicts.needsValidation} يحتاج تحقق · ${report.verdicts.hardening} تحصين · ${report.verdicts.structural ?? 0} بنيوي · ${report.verdicts.rejected} مرفوض (لا يُعد).`,
              `After verification gates: ${report.verdicts.confirmed} confirmed · ${report.verdicts.needsValidation} need validation · ${report.verdicts.hardening} hardening · ${report.verdicts.structural ?? 0} structural · ${report.verdicts.rejected} rejected (not counted).`
            )}
          </p>
        )}
        {report.stopReason && <p className="muted">{ar ? STOP_LABEL_AR[report.stopReason] : STOP_LABEL_EN[report.stopReason]}</p>}
        {groups.length === 0 && <p className="muted">{tx('لا ملاحظات في هذه الدرجة.', 'No findings at this severity.')}</p>}
        {groups.map((group) => (
          <section key={group.file || 'project'} className="file-group">
            <h2>{group.file || tx('على مستوى المشروع', 'Project level')}</h2>
            {group.items.map((finding) => {
              const open = openId === finding.id
              return (
                <article key={finding.id} className="finding" data-open={open}>
                  <button type="button" className="finding-head" onClick={() => setOpenId(open ? null : finding.id)}>
                    <span className={`sev sev-${finding.severity}`}>{finding.severity}</span>
                    <strong>{presentText(finding.title, finding.copy?.titleAr, finding.copy?.titleEn, locale)}</strong>
                    <VerdictBadge verification={finding.verification} ar={ar} />
                    {finding.recheck === 'not-rechecked' ? <span className="chip" data-recheck="stale">{ar ? 'لم يُعَد فحصها بعد الإصلاح' : 'Not rechecked after fix'}</span> : null}
                    <span className="muted">{finding.line ? `:${finding.line}` : ''}</span>
                  </button>
                  {open && (
                    <div className="finding-body">
                      <p>{presentText(finding.explanation, finding.copy?.explanationAr, finding.copy?.explanationEn, locale)}</p>
                      <p>{presentText(finding.suggestion, finding.copy?.suggestionAr, finding.copy?.suggestionEn, locale)}</p>
                      {finding.snippet && <code className="chip">{finding.snippet}</code>}
                      <VerificationPanel verification={finding.verification} ar={ar} />
                      <p className="muted">{finding.agentId}{finding.safePatch ? tx(' · رقعة آمنة متاحة', ' · safe patch available') : tx(' · بلا رقعة آلية', ' · no automatic patch')}</p>
                      {finding.priorDecision === 'rejected' && <p className="honesty">{tx('سُجّل إغلاق مراجعة. السطر لم يُحذف من الملف بهذا القرار.', 'A review close was recorded. This decision did not delete the line from the file.')}</p>}
                      <div className="row">
                        {finding.safePatch && <button className="btn-coral" type="button" onClick={() => void store.startFix()}>{tx('افتح الإصلاح', 'Open fix')}</button>}
                        <button className="btn" type="button" onClick={() => void store.closeFinding(finding.fingerprint)}>{tx('أغلق كمراجعة', 'Close as reviewed')}</button>
                        <button className="btn" type="button" onClick={() => store.askAbout(finding.fingerprint)}>{tx('اسأل عن هذه', 'Ask about this')}</button>
                      </div>
                    </div>
                  )}
                </article>
              )
            })}
          </section>
        ))}
      </section>
    </div>
  )
}
