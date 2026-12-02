/**
 * حالة الواجهة: تجمع الشرائح (الإعدادات، الإصلاح، المحادثة) حول المشروع المفتوح والفحص.
 * الطلبات تمر عبر الجسر فقط؛ كل شريحة تملك حالتها وتتلقى سياق الجلسة المشترك.
 */

import { createContext, useContext, useRef, useState, type ReactNode } from 'react'
import type { ScanEvent } from '@core/domain/events'
import type { ScanReport } from '@core/domain/report'
import type { ProjectShape } from '@shared/project-shape'
import { useChatSlice, type ChatSlice } from './chat-slice'
import { useFixSlice, type FixSlice } from './fix-slice'
import { errorText, type SessionContext, type View } from './session'
import { useSettingsSlice, type SettingsSlice } from './settings-slice'

export type { View } from './session'
export type { ChatTurn } from './chat-slice'

interface ProjectSlice {
  view: View
  setView: (view: View) => void
  project: string | null
  folder: ProjectShape | null
  openProject: (root: string) => Promise<void>
  openSample: () => Promise<void>
  scanning: boolean
  events: ScanEvent[]
  report: ScanReport | null
  error: string | null
  scan: () => Promise<void>
  cancel: () => Promise<void>
  exportReport: (format: 'md' | 'html' | 'pdf' | 'sarif' | 'sbom') => Promise<void>
  closeFinding: (fingerprint: string) => Promise<void>
}

type Store = ProjectSlice & SettingsSlice & Omit<FixSlice, 'resetFix'> & Omit<ChatSlice, 'setChatTurns' | 'setChatFocus'>

const Ctx = createContext<Store | null>(null)

export function StoreProvider({ children }: { children: ReactNode }) {
  const [view, setView] = useState<View>('home')
  const [project, setProject] = useState<string | null>(null)
  const [folder, setFolder] = useState<ProjectShape | null>(null)
  const [scanning, setScanning] = useState(false)
  const [events, setEvents] = useState<ScanEvent[]>([])
  const [report, setReport] = useState<ScanReport | null>(null)
  const [baseline, setBaseline] = useState<ScanReport | null>(null)
  const [error, setError] = useState<string | null>(null)
  const scanLock = useRef(false)
  const generation = useRef(0)

  const session: SessionContext = { project, report, baseline, generation, setReport, setError, setView }
  const settingsSlice = useSettingsSlice(view === 'settings')
  const { resetFix, ...fixSlice } = useFixSlice(session)
  const { setChatTurns, setChatFocus, ...chatSlice } = useChatSlice(session, settingsSlice.settings)

  // فتح مجلد: تصفير الحالة ثم تقييمه وتحميل ذاكرة المحادثة إن بقي هو الأحدث.
  const loadProject = async (root: string) => {
    const opened = ++generation.current
    setProject(root)
    setReport(null)
    setBaseline(null)
    resetFix()
    setView('home')
    setChatTurns([])
    setChatFocus(null)
    if (!window.octopus) return
    const shape = await window.octopus.assessProject(root)
    if (generation.current !== opened) return
    setFolder(shape)
    setError(null)
    const layers = await window.octopus.memoryLayers(root)
    if (generation.current !== opened || !layers) return
    setChatTurns(layers.chats.map((turn) => ({ role: turn.role, content: turn.content, source: turn.source })))
  }

  const projectSlice: ProjectSlice = {
    view, setView, project, folder, scanning, events, report, error,
    openProject: loadProject,
    openSample: async () => {
      if (window.octopus) await loadProject(await window.octopus.samplePath())
    },
    scan: async () => {
      if (scanLock.current || !project || !window.octopus || (folder && folder.kind !== 'project')) return
      scanLock.current = true
      setScanning(true)
      setEvents([])
      setError(null)
      setView('scan')
      const off = window.octopus.onScanEvent((event) => setEvents((current) => [...current.slice(-80), event]))
      // نتيجة فحص لمشروع أُغلق أثناء التشغيل لا تكتب فوق المشروع المفتوح الآن (A03).
      const started = generation.current
      try {
        const next = await window.octopus.scan(project)
        if (generation.current !== started) return
        setReport(next)
        setBaseline(next)
        setView('report')
      } catch (caught) {
        if (generation.current === started) setError(errorText(caught, 'تعذّر الفحص'))
      } finally {
        off()
        scanLock.current = false
        setScanning(false)
      }
    },
    cancel: async () => {
      await window.octopus?.cancelScan()
    },
    exportReport: async (format) => {
      if (!report || !window.octopus) return
      await window.octopus.exportReport(report, fixSlice.fix?.verify ?? null, format, settingsSlice.settings.locale)
    },
    closeFinding: async (fingerprint) => {
      if (!project || !window.octopus) return
      await window.octopus.decide(project, fingerprint, 'rejected')
      setReport((current) => current ? {
        ...current,
        findings: current.findings.map((finding) => finding.fingerprint === fingerprint ? { ...finding, priorDecision: 'rejected' } : finding)
      } : current)
    }
  }

  return <Ctx.Provider value={{ ...projectSlice, ...settingsSlice, ...fixSlice, ...chatSlice }}>{children}</Ctx.Provider>
}

export function useStore(): Store {
  const value = useContext(Ctx)
  if (!value) throw new Error('store')
  return value
}
