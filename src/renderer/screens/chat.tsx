/** محادثة عن المشروع. الرسائل تُحفظ في ذاكرة المشروع وتُستعاد عند فتحه. */

import { useEffect, useState } from 'react'
import { CLI_SPECS } from '@core/cli/specs'
import { buildChatContext } from '@core/chat/context'
import { presentText } from '@core/domain/present'
import { PROVIDER_PRESETS } from '@core/providers/presets'
import { applyRoleModel } from '@shared/apply-model'
import { useStore } from '../state/store'

export function ChatScreen() {
  const store = useStore()
  const ar = store.settings.locale === 'ar'
  const tx = (a: string, e: string) => (ar ? a : e)
  const [draft, setDraft] = useState('')
  const [layers, setLayers] = useState<{ runs: number; decisions: number; fixes: number; failures: number; lastRunAt: string | null; auditRecords: number | null } | null>(null)
  const role = store.settings.roles.analyze
  const models = CLI_SPECS.find((item) => item.providerId === role.providerId)?.models
    ?? PROVIDER_PRESETS.find((item) => item.id === role.providerId)?.models
    ?? []
  const model = store.chatModel || role.model
  const focus = store.report?.findings.find((finding) => finding.fingerprint === store.chatFocus)
  const preview = buildChatContext(
    (store.report?.findings ?? []).map((finding) => ({
      fingerprint: finding.fingerprint,
      severity: finding.severity,
      file: finding.file ?? '',
      line: finding.line ?? null,
      ruleId: finding.ruleId,
      title: finding.title,
      safePatch: Boolean(finding.safePatch)
    })),
    store.chatFocus
  )

  useEffect(() => {
    if (!store.project || !window.octopus) return
    void window.octopus.memoryLayers(store.project).then((value) => {
      if (!value) return
      setLayers({ ...value.summary, auditRecords: value.auditRecords })
    })
  }, [store.project, store.report])

  return (
    <div className="desk">
      <aside className="rail">
        <p className="eyebrow">{tx('طبقات الذاكرة', 'Memory layers')}</p>
        <article className="layer">
          <strong>{tx('جلسة المحادثة', 'Chat session')}</strong>
          <p className="muted small">{tx(`${store.chatTurns.length} رسائل محفوظة في ذاكرة هذا المشروع. تبقى بعد إغلاق التطبيق وتُستعاد عند فتح المجلد نفسه.`, `${store.chatTurns.length} messages are stored in this project's memory. They remain after the app closes and return when the same folder is opened.`)}</p>
        </article>
        <article className="layer">
          <strong>{tx('ذاكرة المشروع', 'Project memory')}</strong>
          <p className="muted small">{layers ? tx(`${layers.runs} جولات · ${layers.decisions} قرارات · ${layers.fixes} إصلاحات`, `${layers.runs} runs · ${layers.decisions} decisions · ${layers.fixes} fixes`) : tx('لا مشروع مفتوح', 'No open project')}</p>
        </article>
        <article className="layer">
          <strong>{tx('سجل التدقيق', 'Audit ledger')}</strong>
          <p className="muted small">{layers?.auditRecords == null ? tx('لا سجل في .octopus بعد', 'No ledger in .octopus yet') : tx(`${layers.auditRecords} سجلات. ليست حكماً بأن المشروع سليم.`, `${layers.auditRecords} records. Not a verdict that the project is clean.`)}</p>
        </article>
        <p className="muted small">{tx(`سيُرسل ${preview.included} ملاحظة${preview.omitted ? ` ويُستبعد ${preview.omitted} مع ذكر العدد` : ''}. مهارة الكود النظيف تُرفق هنا ومع وكلاء النموذج، وهي ليست دليلاً لكل لغة.`, `This message includes ${preview.included} findings${preview.omitted ? ` and omits ${preview.omitted}, and says so` : ''}. The clean-code skill is attached here and to model agents. It is not a guide for every language.`)}</p>
        {focus && <p className="honesty">{tx(`السؤال عن: ${focus.ruleId}`, `Asking about: ${focus.ruleId}`)}</p>}
      </aside>
      <section className="sheet chat">
        <header>
          <h1 className="sheet-title">{tx('محادثة المشروع', 'Project chat')}</h1>
          <p className="muted">{store.folder?.name ?? tx('اختر مشروعاً من البداية حتى تتعلق الإجابات بفحصه.', 'Choose a project from Home so answers refer to its scan.')}</p>
        </header>
        {focus && (
          <article className="focus-card">
            <p className="eyebrow">{focus.severity} · {focus.ruleId}</p>
            <strong>{presentText(focus.title, focus.copy?.titleAr, focus.copy?.titleEn, ar ? 'ar' : 'en')}</strong>
            <p className="path" dir="ltr">{focus.file ?? tx('المشروع', 'project')}{focus.line ? `:${focus.line}` : ''}</p>
            <p className="muted small">{focus.safePatch
              ? tx('لها رقعة آمنة. القبول ثم التطبيق ثم التحقق ثم التراجع يتم من شاشة الإصلاح. هذه المحادثة لا تكتب الملف.', 'A safe patch exists. Accept, apply, verify, and roll back on the Fix screen. This chat does not write the file.')
              : tx('لا رقعة آلية. الإصلاح يدوي. إغلاق المراجعة يسجّل قراراً ولا يحذف السطر.', 'No automatic patch. The fix is manual. Closing a review records a decision and does not delete the line.')}</p>
            {focus.safePatch && <button className="btn-coral" type="button" onClick={() => void store.startFix()}>{tx('افتح الإصلاح', 'Open fix')}</button>}
          </article>
        )}
        <div className="thread">
          {store.chatTurns.length === 0 && (
            <div className="row">
              <button className="btn" type="button" onClick={() => void store.sendChat(tx('ما الذي يمكن إصلاحه آلياً، وما الذي يبقى مفتوحاً؟', 'What can be fixed automatically, and what stays open?'))}>{tx('كيف يُغلق الإصلاح؟', 'How does a fix close?')}</button>
              <button className="btn" type="button" onClick={() => void store.sendChat(tx('ما الفرق بين إغلاق ملاحظة وتطبيق رقعة؟', 'What is the difference between closing a finding and applying a patch?'))}>{tx('الإغلاق مقابل الرقعة', 'Close versus patch')}</button>
            </div>
          )}
          {store.chatTurns.map((turn, index) => (
            <article key={`${turn.role}-${index}`} className={turn.role === 'user' ? 'bubble mine' : 'bubble'}>
              <p className="eyebrow">{turn.role === 'user' ? tx('أنت', 'You') : turn.source === 'model' ? tx('النموذج', 'Model') : tx('محلي بلا نموذج', 'Local, no model')}</p>
              <p>{turn.content}</p>
              {turn.omitted ? <p className="muted small">{tx(`هذه الإجابة بُنيت على ${turn.included} ملاحظة. استُبعد ${turn.omitted} ولم يرها النموذج.`, `This reply was built from ${turn.included} findings. ${turn.omitted} were omitted and the model did not see them.`)}</p> : null}
            </article>
          ))}
        </div>
        <form className="composer" onSubmit={(event) => { event.preventDefault(); void store.sendChat(draft).then(() => setDraft('')) }}>
          <div className="composer-tools">
            <label>{tx('نموذج التحليل', 'Analyze model')}
              <select value={model} onChange={(event) => {
                const next = event.target.value
                store.setChatModel(next)
                void store.saveSettings(applyRoleModel(store.settings, 'analyze', next))
              }}>
                {models.map((id) => <option key={id} value={id}>{id}</option>)}
                {model && !models.includes(model) ? <option value={model}>{model}</option> : null}
              </select>
            </label>
            <label>{tx('الجهد', 'Effort')}
              <select value={store.chatEffort} onChange={(event) => store.setChatEffort(event.target.value as 'low' | 'medium' | 'high' | 'max')}>
                <option value="low">{tx('منخفض', 'Low')}</option>
                <option value="medium">{tx('متوسط', 'Medium')}</option>
                <option value="high">{tx('عالٍ', 'High')}</option>
                <option value="max">{tx('أقصى', 'Max')}</option>
              </select>
            </label>
            <p className="muted small">{tx('الحساب قد يرفض معرّفاً ظاهراً في القائمة. الجهد يغيّر عمق الشرح لا صلاحية الكتابة.', 'The account may reject a listed model. Effort changes how deep the explanation is, not permission to write.')}</p>
          </div>
          <textarea value={draft} rows={3} placeholder={tx('اسأل عن هذه الملاحظة أو عن خطوات الإصلاح', 'Ask about this finding or the fix steps')} onChange={(event) => setDraft(event.target.value)} />
          <button className="btn-coral" type="submit" disabled={store.chatBusy || !draft.trim()}>{store.chatBusy ? tx('يرسل', 'Sending') : tx('إرسال', 'Send')}</button>
        </form>
      </section>
    </div>
  )
}
