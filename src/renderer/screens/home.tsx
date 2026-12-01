/** الصفحة الأولى: اختيار مجلد المشروع نفسه. */

import { useState } from 'react'
import { useStore } from '../state/store'
import { Octopus } from '../components/octopus'

export function HomeScreen() {
  const store = useStore()
  const ar = store.settings.locale === 'ar'
  const tx = (a: string, e: string) => (ar ? a : e)
  const [over, setOver] = useState(false)
  const ready = store.folder?.kind === 'project'

  return (
    <section className="hero">
      <Octopus />
      <div>
        <p className="eyebrow">{tx('مراجعة لمن لا يستطيع قراءة المشروع كله', 'Review for people who cannot read the whole project')}</p>
        <h1>{tx('الأخطبوط يمسك العيوب قبل أن تتسع.', 'The octopus catches defects before they spread.')}</h1>
        <p className="lede">
          {tx(
            'وكلاء متخصصون يُختارون حسب لغات المشروع. الإصلاح فرق صغير يمكن رفضه، والتوقف صريح حين لا يبقى تقدم آمن.',
            'Specialists are chosen from the project stack. A fix is a small diff you can reject, and the run stops when safe progress ends.'
          )}
        </p>
        <div
          className="drop"
          data-over={over}
          onDragOver={(event) => {
            event.preventDefault()
            setOver(true)
          }}
          onDragLeave={() => setOver(false)}
          onDrop={(event) => {
            event.preventDefault()
            setOver(false)
            const file = event.dataTransfer.files[0]
            if (!file || !window.octopus) return
            void store.openProject(window.octopus.pathForFile(file))
          }}
        >
          <div className="project-pick">
            <p className="eyebrow">{tx('مجلد المشروع', 'Project folder')}</p>
            <strong>{store.folder?.name ?? store.project?.split(/[/\\]/).pop() ?? tx('لم يُختر مجلد بعد', 'No folder chosen yet')}</strong>
            <p className="path" dir="ltr">{store.project ?? tx('يُفحص هذا المجلد فقط، لا المجلدات التي بداخله.', 'Only this folder is scanned, not the folders inside a parent.')}</p>
          </div>
          <div className="row">
            <button className="btn-coral" type="button" onClick={() => void window.octopus?.selectFolder().then((picked) => { if (picked) return store.openProject(picked) })}>
              {tx('اختيار مجلد', 'Choose folder')}
            </button>
            <button className="btn" type="button" onClick={() => void store.openSample()}>
              {tx('المشروع التجريبي', 'Sample project')}
            </button>
          </div>
        </div>
        {store.project && (
          <div className="row scan-row">
            <button className="btn-coral" type="button" disabled={!ready} onClick={() => void store.scan()}>
              {tx('ابدأ الفحص', 'Start scan')}
            </button>
            {!ready && store.folder && <p className="muted">{ar ? store.folder.messageAr : store.folder.messageEn}</p>}
          </div>
        )}
      </div>
    </section>
  )
}
