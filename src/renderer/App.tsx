/** هيكل النافذة: شريط علوي والمشهد الحالي. */

import { HomeScreen } from './screens/home'
import { ScanScreen } from './screens/scan'
import { ReportScreen } from './screens/report'
import { FixScreen } from './screens/fix'
import { SettingsScreen } from './screens/settings'
import { ChatScreen } from './screens/chat'
import { useStore } from './state/store'

export function App() {
  const store = useStore()
  const ar = store.settings.locale === 'ar'
  const tx = (a: string, e: string) => (ar ? a : e)
  return (
    <div className="shell">
      <header className="topbar">
        <button className="brand" type="button" onClick={() => store.setView('home')}>
          <strong>{tx('أخطبوط', 'Octopus')}</strong>
          <span>Octopus</span>
        </button>
        <nav className="nav">
          <button type="button" data-active={store.view === 'home'} onClick={() => store.setView('home')}>{tx('البداية', 'Home')}</button>
          <button type="button" data-active={store.view === 'report'} disabled={!store.report} onClick={() => store.setView('report')}>{tx('التقرير', 'Report')}</button>
          <button type="button" data-active={store.view === 'fix'} disabled={!store.fix && !store.report} onClick={() => store.report && void store.startFix()}>{tx('الإصلاح', 'Fix')}</button>
          <button type="button" data-active={store.view === 'chat'} onClick={() => store.setView('chat')}>{tx('المحادثة', 'Chat')}</button>
          <button type="button" data-active={store.view === 'settings'} onClick={() => store.setView('settings')}>{tx('الإعدادات', 'Settings')}</button>
        </nav>
        <button className="icon-btn" type="button" onClick={() => void store.saveSettings({ ...store.settings, theme: store.settings.theme === 'dark' ? 'light' : 'dark' })} aria-label="theme">
          {store.settings.theme === 'dark' ? '☀' : '☾'}
        </button>
        <button className="icon-btn" type="button" onClick={() => void store.saveSettings({ ...store.settings, locale: ar ? 'en' : 'ar' })}>
          {ar ? 'EN' : 'ع'}
        </button>
      </header>
      <main className="page">
        {store.error && <p className="error">{store.error}</p>}
        {store.view === 'home' && <HomeScreen />}
        {store.view === 'scan' && <ScanScreen />}
        {store.view === 'report' && <ReportScreen key={store.report?.id ?? 'none'} />}
        {store.view === 'fix' && <FixScreen />}
        {store.view === 'chat' && <ChatScreen />}
        {store.view === 'settings' && <SettingsScreen />}
      </main>
    </div>
  )
}
