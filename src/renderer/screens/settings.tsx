/** اختيار المزوّد والنموذج في لوحتين، ثم جلسات سطر الأوامر. */

import { useEffect, useState } from 'react'
import { PROVIDER_PRESETS } from '@core/providers/presets'
import { applyRoleModel, applySharedModel, useProvider } from '@shared/apply-model'
import type { AppSettings } from '@shared/settings'
import { CliPanel } from '../components/cli-panel'
import { ModelField } from '../components/model-field'
import { useStore } from '../state/store'

export function SettingsScreen() {
  const store = useStore()
  const ar = store.settings.locale === 'ar'
  const tx = (a: string, e: string) => (ar ? a : e)
  const [draft, setDraft] = useState<AppSettings>(store.settings)
  const [key, setKey] = useState('')
  const [status, setStatus] = useState<Record<string, { present: boolean; plain: boolean }>>({})
  const [keychain, setKeychain] = useState(true)
  const [message, setMessage] = useState('')
  // نماذج أعلنها الخادم فعلاً (Ollama ونقاط محلية)، لا قائمة مفترضة.
  const [discovered, setDiscovered] = useState<Record<string, string[]>>({})
  const localProvider = draft.providerId === 'ollama' || draft.providerId === 'openai-local'
  useEffect(() => {
    if (!localProvider) return
    void window.octopus?.probeModels(draft.providerId, draft.baseUrl).then((result) => {
      if (result.discovered?.length) setDiscovered((current) => ({ ...current, [draft.providerId]: result.discovered! }))
    })
  }, [draft.providerId, draft.baseUrl, localProvider])

  useEffect(() => {
    setDraft(store.settings)
    void window.octopus?.secretStatus().then(setStatus)
    void window.octopus?.keychainAvailable().then(setKeychain)
  }, [store.settings])

  const preset = PROVIDER_PRESETS.find((item) => item.id === draft.providerId)
  const cliSelected = draft.providerId.startsWith('cli:')
  const apply = async (next: AppSettings) => {
    setDraft(next)
    document.documentElement.dataset.theme = next.theme
    document.documentElement.lang = next.locale
    document.documentElement.dir = next.locale === 'ar' ? 'rtl' : 'ltr'
    await store.saveSettings(next)
  }
  return (
    <div className="stack">
      <div className="row">
        <button className="btn" type="button" onClick={() => void apply({ ...draft, locale: draft.locale === 'ar' ? 'en' : 'ar' })}>{draft.locale === 'ar' ? 'English' : 'العربية'}</button>
        <button className="btn" type="button" onClick={() => void apply({ ...draft, theme: draft.theme === 'dark' ? 'light' : 'dark' })}>{draft.theme === 'dark' ? tx('فاتح', 'Light') : tx('داكن', 'Dark')}</button>
      </div>
      {!keychain && <p className="error">{tx('سلسلة مفاتيح النظام غير متاحة. لن يُحفظ المفتاح حتى تتوفر.', 'The OS keychain is unavailable. The key will not be stored until it is.')}</p>}
      <div className="desk">
        <aside className="rail">
          <p className="eyebrow">{tx('المزوّد', 'Provider')}</p>
          <div className="provider-list">
            {PROVIDER_PRESETS.map((item) => (
              <button key={item.id} type="button" className="provider-row" data-active={draft.providerId === item.id ? 'true' : 'false'} onClick={() => setDraft(useProvider(draft, item.id, item.defaultModel))}>
                <strong>{ar ? item.labelAr : item.labelEn}</strong>
                <span className="muted">{status[item.id]?.plain ? tx('مفتاح قديم بلا تشفير', 'old key is unencrypted') : status[item.id]?.present ? tx('مفتاح محفوظ', 'key stored') : item.defaultModel || tx('اكتب المعرّف', 'type an id')}</span>
              </button>
            ))}
          </div>
        </aside>
        <section className="sheet">
          <p className="eyebrow">{cliSelected ? tx('جلسة سطر أوامر', 'CLI session') : (ar ? preset?.labelAr : preset?.labelEn)}</p>
          <h1 className="sheet-title">{cliSelected ? draft.model || tx('افتراضي الحساب', 'Account default') : tx('النموذج الذي يحلّل ويصلح', 'Model for analyze and fix')}</h1>
          <p className="muted">{cliSelected ? tx('المفتاح لا يُحفظ هنا. الاشتراك يبقى داخل الأداة.', 'No API key is stored here. The subscription stays inside the CLI.') : (ar ? preset?.docsAr : preset?.docsEn)}</p>
          <div className="card form-card">
            {!cliSelected && (
              <ModelField
                label={tx('قائمة النماذج', 'Model list')}
                customLabel={tx('معرّف آخر', 'Other model id')}
                models={discovered[draft.providerId]?.length ? discovered[draft.providerId] : (preset?.models ?? [])}
                value={draft.model}
                onChange={(model) => setDraft(applySharedModel({ ...draft, model }, model))}
              />
            )}
            {!cliSelected && (
              <>
                <label>{tx('عنوان بديل', 'Base URL override')}<input value={draft.baseUrl} placeholder={preset?.baseUrl} onChange={(event) => setDraft({ ...draft, baseUrl: event.target.value })} /></label>
                <label>{tx('مفتاح API', 'API key')}<input type="password" value={key} onChange={(event) => setKey(event.target.value)} /></label>
              </>
            )}
            <div className="row">
              <button className="btn-coral" type="button" onClick={() => void store.saveSettings(draft).then(async () => {
                if (key.trim() && !cliSelected) {
                  try {
                    await window.octopus?.setSecret(draft.providerId, key)
                    setKey('')
                  } catch (error) {
                    setMessage(error instanceof Error ? error.message : tx('تعذّر حفظ المفتاح', 'The key could not be saved'))
                  }
                }
              })}>{tx('حفظ', 'Save')}</button>
              <button className="btn" type="button" onClick={() => void window.octopus?.testProvider(draft.providerId, draft.model, draft.baseUrl).then((result) => setMessage(result.message))}>{tx('اختبر', 'Test')}</button>
              <button className="btn" type="button" onClick={() => void window.octopus?.probeModels(draft.providerId, draft.baseUrl).then((result) => { if (result.discovered?.length) setDiscovered((current) => ({ ...current, [draft.providerId]: result.discovered! })); setMessage(result.error ? result.error : tx(`مقبول: ${result.accepted.join(', ') || 'لا شيء'} · مرفوض: ${result.rejected.join(', ') || 'لا شيء'}`, `Accepted: ${result.accepted.join(', ') || 'none'} · Rejected: ${result.rejected.join(', ') || 'none'}`)) })}>{tx('تحقق من قبول النماذج', 'Check which models the account accepts')}</button>
            </div>
            {message && <p className={message.startsWith('fail') || message.includes('فشل') ? 'error' : 'muted'}>{message}</p>}
            <p className="muted small">{tx('القائمة الثابتة ليست إثباتاً. زر التحقق يسأل الحساب عن المعرّفات المقبولة.', 'The static list is not proof. The check asks the account which ids it accepts.')}</p>
            {(['analyze', 'fix', 'verify'] as const).map((role) => (
              <ModelField
                key={role}
                label={role === 'analyze' ? tx('دور التحليل', 'Analyze role') : role === 'fix' ? tx('دور الإصلاح', 'Fix role') : tx('دور التحقق', 'Verify role')}
                customLabel={tx('معرّف آخر', 'Other model id')}
                models={preset?.models ?? []}
                value={draft.roles[role].model}
                onChange={(model) => setDraft(applyRoleModel(draft, role, model))}
              />
            ))}
          </div>
        </section>
      </div>
      <CliPanel ar={ar} reports={store.clis} draft={draft} onUse={(next) => void apply(next)} />
      <details className="card">
        <summary>{tx('أسقف الحلقة', 'Loop caps')}</summary>
        <div className="grid-2" style={{ marginTop: '0.8rem' }}>
          <label>{tx('سقف المحاولات', 'Iteration cap')}<input type="number" value={draft.limits.maxIterations} onChange={(event) => setDraft({ ...draft, limits: { ...draft.limits, maxIterations: Number(event.target.value) } })} /></label>
          <label>{tx('سقف لكل نتيجة', 'Cap per finding')}<input type="number" value={draft.limits.maxAttemptsPerFinding} onChange={(event) => setDraft({ ...draft, limits: { ...draft.limits, maxAttemptsPerFinding: Number(event.target.value) } })} /></label>
          <label>{tx('سقف الرموز', 'Token cap')}<input type="number" value={draft.limits.maxTokens} onChange={(event) => setDraft({ ...draft, limits: { ...draft.limits, maxTokens: Number(event.target.value) } })} /></label>
          <label>{tx('سقف التكلفة $', 'Cost cap $')}<input type="number" step="0.1" value={draft.limits.maxCostUsd} onChange={(event) => setDraft({ ...draft, limits: { ...draft.limits, maxCostUsd: Number(event.target.value) } })} /></label>
        </div>
      </details>
      <details className="card" open>
        <summary>{tx('تشغيل أوامر المشروع', 'Running project commands')}</summary>
        <p className="muted" style={{ marginTop: '0.6rem' }}>
          {tx('الاختبار والفحص (npm test، pytest، go test) ينفّذان كوداً يملكه المشروع المفحوص.', 'Tests and lint (npm test, pytest, go test) execute code owned by the scanned project.')}
        </p>
        <label>
          {tx('المكان', 'Where')}
          <select value={draft.checksPolicy} onChange={(event) => setDraft({ ...draft, checksPolicy: event.target.value as AppSettings['checksPolicy'] })}>
            <option value="sandbox">{tx('حاوية Docker معزولة بلا شبكة (موصى به)', 'Isolated Docker container, no network (recommended)')}</option>
            <option value="off">{tx('لا تشغّل أوامر المشروع', 'Do not run project commands')}</option>
            <option value="host">{tx('على هذا الجهاز مباشرة — خطر: كود المشروع يعمل بصلاحياتك', 'Directly on this machine — risk: project code runs with your privileges')}</option>
          </select>
        </label>
      </details>
      <details className="card">
        <summary>CodeQL</summary>
        <p className="muted" style={{ marginTop: '0.6rem' }}>
          {tx('محرك ثالث اختياري إن كان codeql مثبتاً. رخصته مجانية للمصادر المفتوحة فقط؛ الشيفرة الخاصة تحتاج ترخيص GitHub Code Security.', 'An optional third engine when codeql is installed. Its licence is free for open-source code only; private code needs a GitHub Code Security licence.')}
        </p>
        <label className="row" style={{ gap: '0.5rem' }}>
          <input type="checkbox" checked={draft.codeqlLicensed} onChange={(event) => setDraft({ ...draft, codeqlLicensed: event.target.checked })} />
          {tx('أُقر بأن رخصة CodeQL تسمح باستخدامه على مشاريعي', 'I confirm the CodeQL licence permits use on my projects')}
        </label>
      </details>
    </div>
  )
}
