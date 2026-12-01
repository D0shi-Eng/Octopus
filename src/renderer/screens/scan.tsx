/** تقدم الفحص: الوكلاء الذين اشتغلوا والذين تُركوا. */

import { useStore } from '../state/store'
import { Octopus } from '../components/octopus'

export function ScanScreen() {
  const store = useStore()
  const ar = store.settings.locale === 'ar'
  const tx = (a: string, e: string) => (ar ? a : e)
  const agents = store.events.filter((event) => event.type === 'agent')
  const findings = store.events.filter((event) => event.type === 'finding').length
  return (
    <div className="grid-2">
      <div className="card stage">
        <div style={{ width: 220 }}><Octopus working={store.scanning} /></div>
        <h2>{store.scanning ? tx('الفحص جارٍ', 'Scan in progress') : tx('انتهى هذا الجزء', 'This part finished')}</h2>
        <p className="muted">{tx(`${findings} نتيجة حتى الآن`, `${findings} findings so far`)}</p>
        {store.scanning && <button className="btn" type="button" onClick={() => void store.cancel()}>{tx('إيقاف', 'Stop')}</button>}
      </div>
      <div className="card">
        <strong>{tx('الوكلاء', 'Agents')}</strong>
        {store.events.filter((event) => event.type === 'log').slice(-2).map((event, index) => event.type === 'log' ? <p key={index} className="error">{event.message}</p> : null)}
        <div style={{ display: 'grid', gap: '0.45rem', marginTop: '0.8rem' }}>
          {agents.slice(-12).map((event, index) => event.type === 'agent' ? (
            <div key={`${event.agentId}-${index}`} className="row" style={{ justifyContent: 'space-between' }}>
              <span>{event.name}</span>
              <span className="chip">{event.status}{event.count != null ? ` · ${event.count}` : ''}</span>
            </div>
          ) : null)}
          {agents.length === 0 && <p className="muted">{tx('بانتظار أول وكيل…', 'Waiting for the first agent…')}</p>}
        </div>
      </div>
    </div>
  )
}
