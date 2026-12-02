/** حالة الواجهة. الطلبات تمر عبر الجسر فقط. */

import { createContext, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import type { ScanEvent } from '@core/domain/events'
import type { GitBackupReason } from '@core/fix/git-reason'
import type { FixProposal, ScanReport, VerifyResult } from '@core/domain/report'
import { reportAfterFixVerify, reportWithoutFingerprints } from '@core/report/refresh'
import type { CliReport } from '@core/cli/types'
import { defaultSettings, type AppSettings } from '@shared/settings'
import type { ProjectShape } from '@shared/project-shape'
import { canFix, nextFixPhase, type FixEvent, type FixPhase } from './fix-machine'

export type View = 'home' | 'scan' | 'report' | 'fix' | 'chat' | 'settings'

export interface ChatTurn {
  role: 'user' | 'assistant'
  content: string
  source?: 'local' | 'model'
  included?: number
  omitted?: number
}

interface FixState {
  runId: string
  proposals: FixProposal[]
  gitMode: string
  gitReason?: GitBackupReason
  accepted: Record<string, boolean>
  phase: FixPhase
  verify: VerifyResult | null
  applied: string[]
}

interface Store {
  view: View
  setView: (view: View) => void
  settings: AppSettings
  clis: CliReport[]
  saveSettings: (settings: AppSettings) => Promise<void>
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
  fix: FixState | null
  startFix: () => Promise<void>
  toggleFix: (id: string) => void
  applyFix: () => Promise<void>
  verifyFix: () => Promise<void>
  rollback: () => Promise<void>
  exportReport: (format: 'md' | 'html' | 'pdf' | 'sarif' | 'sbom') => Promise<void>
  closeFinding: (fingerprint: string) => Promise<void>
  chatTurns: ChatTurn[]
  chatFocus: string | null
  chatBusy: boolean
  chatModel: string
  chatEffort: 'low' | 'medium' | 'high' | 'max'
  setChatModel: (model: string) => void
  setChatEffort: (effort: 'low' | 'medium' | 'high' | 'max') => void
  sendChat: (text: string) => Promise<void>
  askAbout: (fingerprint: string) => void
}

const Ctx = createContext<Store | null>(null)

export function StoreProvider({ children }: { children: ReactNode }) {
  const [view, setView] = useState<View>('home')
  const [settings, setSettings] = useState<AppSettings>(defaultSettings())
  const [clis, setClis] = useState<CliReport[]>([])
  const [project, setProject] = useState<string | null>(null)
  const [folder, setFolder] = useState<ProjectShape | null>(null)
  const [scanning, setScanning] = useState(false)
  const [events, setEvents] = useState<ScanEvent[]>([])
  const [report, setReport] = useState<ScanReport | null>(null)
  const [baseline, setBaseline] = useState<ScanReport | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [fix, setFix] = useState<FixState | null>(null)
  const [chatTurns, setChatTurns] = useState<ChatTurn[]>([])
  const [chatFocus, setChatFocus] = useState<string | null>(null)
  const [chatBusy, setChatBusy] = useState(false)
  const [chatModel, setChatModel] = useState('')
  const [chatEffort, setChatEffort] = useState<'low' | 'medium' | 'high' | 'max'>('medium')
  const scanLock = useRef(false)
  const openGen = useRef(0)
  const chatLock = useRef(false)

  // ينقل المرحلة عبر الآلة فقط، ويتجاهل الانتقال إن تغيّرت الجولة أو كان غير مسموح.
  const stepFix = (runId: string, event: FixEvent, patch: Partial<FixState> = {}) =>
    setFix((current) => {
      if (!current || current.runId !== runId) return current
      const phase = nextFixPhase(current.phase, event)
      return phase ? { ...current, ...patch, phase } : current
    })

  // فتح مجلد: تصفير الحالة ثم تقييمه وتحميل ذاكرة المحادثة إن بقي هو الأحدث.
  const loadProject = async (root: string, generation: number) => {
    setProject(root)
    setReport(null)
    setBaseline(null)
    setFix(null)
    setView('home')
    setChatTurns([])
    setChatFocus(null)
    if (!window.octopus) return
    const shape = await window.octopus.assessProject(root)
    if (openGen.current !== generation) return
    setFolder(shape)
    setError(null)
    const layers = await window.octopus.memoryLayers(root)
    if (openGen.current !== generation || !layers) return
    setChatTurns(layers.chats.map((turn) => ({ role: turn.role, content: turn.content, source: turn.source })))
  }

  useEffect(() => {
    if (!window.octopus) return
    void window.octopus.detectClis?.().then(setClis).catch(() => setClis([]))
    void window.octopus.getSettings().then((loaded) => {
      setSettings(loaded)
      document.documentElement.dataset.theme = loaded.theme
      document.documentElement.lang = loaded.locale
      document.documentElement.dir = loaded.locale === 'ar' ? 'rtl' : 'ltr'
    })
  }, [])

  useEffect(() => {
    if (view !== 'settings' || !window.octopus) return
    void window.octopus.detectClis().then(setClis).catch(() => setClis([]))
  }, [view])

  useEffect(() => {
    document.documentElement.dataset.theme = settings.theme
    document.documentElement.lang = settings.locale
    document.documentElement.dir = settings.locale === 'ar' ? 'rtl' : 'ltr'
    document.title = settings.locale === 'en' ? 'Octopus' : 'أخطبوط'
    localStorage.setItem('octopus-theme', settings.theme)
    localStorage.setItem('octopus-locale', settings.locale)
  }, [settings.theme, settings.locale])

  const api = useMemo<Store>(() => ({
    view, setView, settings, clis, project, folder, scanning, events, report, error, fix, chatTurns, chatFocus, chatBusy, chatModel, chatEffort, setChatModel, setChatEffort,
    saveSettings: async (next) => {
      const saved = window.octopus ? await window.octopus.saveSettings(next) : next
      setSettings(saved)
    },
    openProject: async (root) => {
      await loadProject(root, ++openGen.current)
    },
    openSample: async () => {
      if (!window.octopus) return
      const root = await window.octopus.samplePath()
      await loadProject(root, ++openGen.current)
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
      const generation = openGen.current
      try {
        const next = await window.octopus.scan(project)
        if (openGen.current !== generation) return
        setReport(next)
        setBaseline(next)
        setView('report')
      } catch (caught) {
        if (openGen.current === generation) setError(caught instanceof Error ? caught.message : 'تعذّر الفحص')
      } finally {
        off()
        scanLock.current = false
        setScanning(false)
      }
    },
    cancel: async () => {
      await window.octopus?.cancelScan()
    },
    startFix: async () => {
      if (!report || !window.octopus) return
      setView('fix')
      setFix({ runId: '', proposals: [], gitMode: '', accepted: {}, phase: 'planning', verify: null, applied: [] })
      // كل اكتمال إصلاح مربوط بالمشروع الذي بدأه (A03).
      const generation = openGen.current
      try {
        const opened = await window.octopus.openFix(report)
        if (openGen.current !== generation) return
        const accepted: Record<string, boolean> = {}
        for (const proposal of opened.proposals) accepted[proposal.id] = false
        setFix({
          runId: opened.runId,
          proposals: opened.proposals,
          gitMode: opened.git.mode,
          gitReason: opened.git.reason,
          accepted,
          phase: 'review',
          verify: null,
          applied: []
        })
      } catch (caught) {
        setError(caught instanceof Error ? caught.message : 'تعذّر تجهيز الإصلاح')
        setFix(null)
        setView('report')
      }
    },
    toggleFix: (id) => {
      setFix((current) => current && canFix(current.phase, 'toggle') ? { ...current, accepted: { ...current.accepted, [id]: !current.accepted[id] } } : current)
    },
    applyFix: async () => {
      if (!fix || !window.octopus || !canFix(fix.phase, 'apply')) return
      const runId = fix.runId
      const ids = Object.entries(fix.accepted).filter(([, on]) => on).map(([id]) => id)
      const proposals = fix.proposals
      stepFix(runId, 'apply')
      try {
        const generation = openGen.current
        const result = await window.octopus.applyFix(runId, ids)
        if (openGen.current !== generation) return
        const appliedIds = new Set(result.applied)
        const fingerprints = proposals.filter((item) => appliedIds.has(item.id)).map((item) => item.fingerprint)
        setReport((current) => (current ? reportWithoutFingerprints(current, fingerprints) : current))
        stepFix(runId, 'applied', { applied: result.applied })
      } catch (caught) {
        setError(caught instanceof Error ? caught.message : 'تعذّر التطبيق')
        stepFix(runId, 'applied')
      }
    },
    verifyFix: async () => {
      if (!fix || !window.octopus || !canFix(fix.phase, 'verify')) return
      const runId = fix.runId
      stepFix(runId, 'verify')
      try {
        const generation = openGen.current
        const verify = await window.octopus.verifyFix(runId)
        if (openGen.current !== generation) return
        setReport((current) => (current ? reportAfterFixVerify(current, verify.unresolvedFindings, verify.recheckedFiles) : current))
        stepFix(runId, 'verified', { verify })
      } catch (caught) {
        setError(caught instanceof Error ? caught.message : 'تعذّر التحقق')
        stepFix(runId, 'verifyFailed')
      }
    },
    rollback: async () => {
      if (!fix || !window.octopus || !canFix(fix.phase, 'rollback')) return
      await window.octopus.rollbackFix(fix.runId)
      setReport(baseline)
      setFix(null)
      setView('report')
    },
    exportReport: async (format) => {
      if (!report || !window.octopus) return
      await window.octopus.exportReport(report, fix?.verify ?? null, format, settings.locale)
    },
    closeFinding: async (fingerprint) => {
      if (!project || !window.octopus) return
      await window.octopus.decide(project, fingerprint, 'rejected')
      setReport((current) => current ? {
        ...current,
        findings: current.findings.map((finding) => finding.fingerprint === fingerprint ? { ...finding, priorDecision: 'rejected' } : finding)
      } : current)
    },
    sendChat: async (text) => {
      const content = text.trim()
      if (!content || chatLock.current || !window.octopus) return
      chatLock.current = true
      const next = [...chatTurns, { role: 'user' as const, content }]
      setChatTurns(next)
      setChatBusy(true)
      const refs = (report?.findings ?? []).map((finding) => ({
        fingerprint: finding.fingerprint,
        severity: finding.severity,
        file: finding.file ?? '',
        line: finding.line ?? null,
        ruleId: finding.ruleId,
        title: finding.title,
        safePatch: Boolean(finding.safePatch)
      }))
      const generation = openGen.current
      try {
        const answer = await window.octopus.askChat(next.map(({ role, content: body }) => ({ role, content: body })), refs, chatFocus, chatModel || settings.roles.analyze.model, chatEffort, project)
        if (openGen.current !== generation) return
        setChatTurns([...next, { role: 'assistant', content: answer.text, source: answer.source, included: answer.included, omitted: answer.omitted }])
      } catch (caught) {
        if (openGen.current === generation) setChatTurns([...next, { role: 'assistant', content: caught instanceof Error ? caught.message : 'تعذّرت المحادثة', source: 'local' }])
      } finally {
        chatLock.current = false
        setChatBusy(false)
      }
    },
    askAbout: (fingerprint) => {
      setChatFocus(fingerprint)
      setView('chat')
    }
  }), [view, settings, clis, project, folder, scanning, events, report, error, fix, baseline, chatTurns, chatFocus, chatBusy, chatModel, chatEffort])

  return <Ctx.Provider value={api}>{children}</Ctx.Provider>
}

export function useStore(): Store {
  const value = useContext(Ctx)
  if (!value) throw new Error('store')
  return value
}
