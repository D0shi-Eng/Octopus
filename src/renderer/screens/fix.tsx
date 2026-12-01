/** مراجعة رقعة واحدة في كل مرة: قبول، تطبيق، ثم تحقق. */

import { useState } from 'react'
import { presentText } from '@core/domain/present'
import { gitReasonText } from '@core/fix/git-reason'
import { checkStatusLabel } from '@core/report/checks'
import { STOP_LABEL_AR, STOP_LABEL_EN } from '@core/report/honesty'
import { DiffView } from '../components/diff-view'
import { Octopus } from '../components/octopus'
import { useStore } from '../state/store'
import { canFix, isFixBusy } from '../state/fix-machine'

export function FixScreen() {
  const store = useStore()
  const fix = store.fix
  const ar = store.settings.locale === 'ar'
  const locale = ar ? 'ar' : 'en'
  const tx = (a: string, e: string) => (ar ? a : e)
  const [index, setIndex] = useState(0)
  if (!fix) return null
  const busy = isFixBusy(fix.phase)
  const current = fix.proposals[index]
  const acceptedCount = Object.values(fix.accepted).filter(Boolean).length
  return (
    <div className="desk">
      <aside className="rail">
        <p className="eyebrow">{tx('خطوات الإغلاق', 'How a fix closes')}</p>
        <ol className="steps">
          <li data-on={fix.phase === 'review'}>{tx('1. اقبل الرقعة أو اتركها', '1. Accept a patch or leave it')}</li>
          <li data-on={fix.phase === 'applying'}>{tx('2. التطبيق يكتب الفرق فقط', '2. Apply writes only that diff')}</li>
          <li data-on={fix.phase === 'done'}>{tx('3. التحقق يعيد الفحص ولا يبرئ المشروع', '3. Verify rescans and does not clear the project')}</li>
        </ol>
        <p className="muted small">{fix.gitMode === 'branch' ? tx('على فرع git', 'On a git branch') : tx('نسخة احتياطية', 'Backup copy')}</p>
        <p className="muted small">{gitReasonText(fix.gitReason, locale) ?? tx('يمكن التراجع عن الجولة.', 'This run can be rolled back.')}</p>
        <p className="muted small">{tx(`${acceptedCount} مقبولة من ${fix.proposals.length}`, `${acceptedCount} accepted of ${fix.proposals.length}`)}</p>
      </aside>
      <section className="sheet">
        {busy && (
          <div className="card stage">
            <div style={{ width: 180 }}><Octopus working /></div>
            <h2>
              {fix.phase === 'planning' && tx('تجهيز الفروق', 'Preparing diffs')}
              {fix.phase === 'applying' && tx('كتابة الفروق المقبولة', 'Writing accepted diffs')}
              {fix.phase === 'verifying' && tx('إعادة الفحص', 'Scanning again')}
            </h2>
          </div>
        )}
        {!busy && fix.proposals.length === 0 && <p className="honesty">{tx('لا رقع آلية آمنة. ما تبقى اقتراحات يدوية، وليس صك براءة.', 'No safe automatic patches. The rest are manual suggestions, not a clean bill.')}</p>}
        {!busy && current && (
          <article className="proposal focus-patch">
            <header className="row" style={{ justifyContent: 'space-between' }}>
              <div>
                <p className="eyebrow">{tx(`رقعة ${index + 1} من ${fix.proposals.length}`, `Patch ${index + 1} of ${fix.proposals.length}`)}</p>
                <h2>{presentText(current.title, current.copy?.titleAr, current.copy?.titleEn, locale)}</h2>
                <p className="path" dir="ltr">{current.file}</p>
              </div>
              <button className={fix.accepted[current.id] ? 'btn-coral' : 'btn'} type="button" data-active={fix.accepted[current.id] ? 'true' : 'false'} onClick={() => store.toggleFix(current.id)}>
                {fix.accepted[current.id] ? tx('مقبولة', 'Accepted') : tx('اقبل هذه الرقعة', 'Accept this patch')}
              </button>
            </header>
            <p>{presentText(current.rationale, current.copy?.suggestionAr, current.copy?.suggestionEn, locale)}</p>
            <DiffView diff={current.diff} />
            <div className="row">
              <button className="btn" type="button" disabled={index === 0} onClick={() => setIndex(index - 1)}>{tx('السابقة', 'Previous')}</button>
              <button className="btn" type="button" disabled={index >= fix.proposals.length - 1} onClick={() => setIndex(index + 1)}>{tx('التالية', 'Next')}</button>
              <button className="btn-coral" type="button" disabled={acceptedCount === 0} onClick={() => void store.applyFix()}>{tx('طبّق المقبول', 'Apply accepted')}</button>
              <button className="btn" type="button" disabled={!canFix(fix.phase, 'verify')} onClick={() => void store.verifyFix()}>{tx('تحقق', 'Verify')}</button>
              <button className="btn" type="button" onClick={() => void store.rollback()}>{tx('تراجع', 'Roll back')}</button>
            </div>
            {fix.applied.length > 0 && <p className="muted">{tx(`طُبّق ${fix.applied.length}. هذا لا يعني أن بقية الملاحظات أُغلقت.`, `Applied ${fix.applied.length}. That does not close the other findings.`)}</p>}
          </article>
        )}
        {fix.verify && (
          <div className="card">
            <h2>{tx('بعد التحقق', 'After verification')}</h2>
            <p>{ar ? STOP_LABEL_AR[fix.verify.stopReason] : STOP_LABEL_EN[fix.verify.stopReason]}</p>
            <p className="honesty">{ar ? fix.verify.honestyAr : fix.verify.honestyEn}</p>
            {fix.verify.unresolvedFindings.slice(0, 6).map((finding) => (
              <p key={finding.id}>{presentText(finding.title, finding.copy?.titleAr, finding.copy?.titleEn, locale)}{finding.file ? ` — ${finding.file}` : ''}</p>
            ))}
            {fix.verify.checks.map((check) => <p key={check.id} className="muted">{checkStatusLabel(check, locale)}</p>)}
          </div>
        )}
      </section>
    </div>
  )
}
