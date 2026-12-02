/** جسر آمن: الواجهة لا تصل إلى نظام الملفات إلا عبر هذه الدوال. */

import { contextBridge, ipcRenderer, webUtils } from 'electron'
import type { ScanEvent } from '@core/domain/events'
import type { ScanReport, VerifyResult } from '@core/domain/report'
import type { CliReport } from '@core/cli/types'
import type { AppSettings } from '@shared/settings'

const api = {
  selectFolder: () => ipcRenderer.invoke('dialog:folder') as Promise<string | null>,
  assessProject: (root: string) => ipcRenderer.invoke('project:assess', root) as Promise<{
    kind: 'project' | 'empty' | 'parent' | 'not-project'
    name: string
    children: string[]
    messageAr: string
    messageEn: string
  }>,
  pathForFile: (file: File) => webUtils.getPathForFile(file),
  samplePath: () => ipcRenderer.invoke('sample:path') as Promise<string>,
  getSettings: () => ipcRenderer.invoke('settings:get') as Promise<AppSettings>,
  saveSettings: (settings: AppSettings) => ipcRenderer.invoke('settings:save', settings) as Promise<AppSettings>,
  secretStatus: () => ipcRenderer.invoke('secrets:status') as Promise<Record<string, { present: boolean; plain: boolean }>>,
  setSecret: (id: string, value: string) => ipcRenderer.invoke('secrets:set', id, value),
  keychainAvailable: () => ipcRenderer.invoke('secrets:keychain') as Promise<boolean>,
  detectClis: () => ipcRenderer.invoke('cli:detect') as Promise<CliReport[]>,
  testProvider: (providerId: string, model: string, baseUrl: string) =>
    ipcRenderer.invoke('provider:test', providerId, model, baseUrl) as Promise<{ ok: boolean; message: string }>,
  probeModels: (providerId: string, baseUrl: string) =>
    ipcRenderer.invoke('provider:probe', providerId, baseUrl) as Promise<{ listed: string[]; accepted: string[]; rejected: string[]; discovered?: string[]; error?: string }>,
  scan: (root: string) => ipcRenderer.invoke('scan:start', root) as Promise<ScanReport>,
  cancelScan: () => ipcRenderer.invoke('scan:cancel') as Promise<void>,
  onScanEvent: (cb: (event: ScanEvent) => void) => {
    const listener = (_event: unknown, payload: ScanEvent) => cb(payload)
    ipcRenderer.on('scan:event', listener)
    return () => ipcRenderer.removeListener('scan:event', listener)
  },
  openFix: (report: ScanReport) => ipcRenderer.invoke('fix:open', report),
  applyFix: (runId: string, ids: string[]) => ipcRenderer.invoke('fix:apply', runId, ids),
  verifyFix: (runId: string) => ipcRenderer.invoke('fix:verify', runId) as Promise<VerifyResult>,
  rollbackFix: (runId: string) => ipcRenderer.invoke('fix:rollback', runId) as Promise<void>,
  exportReport: (report: ScanReport, verify: VerifyResult | null, format: 'md' | 'html' | 'pdf' | 'sarif' | 'sbom', locale: 'ar' | 'en') =>
    ipcRenderer.invoke('report:export', report, verify, format, locale) as Promise<string | null>,
  memoryLayers: (root: string) => ipcRenderer.invoke('memory:layers', root) as Promise<{
    summary: { runs: number; decisions: number; fixes: number; failures: number; chats: number; lastRunAt: string | null }
    auditRecords: number | null
    chats: Array<{ role: 'user' | 'assistant'; content: string; source?: 'local' | 'model'; at: string }>
  } | null>,
  decide: (root: string, fingerprint: string, action: 'accepted' | 'rejected') => ipcRenderer.invoke('memory:decide', root, fingerprint, action),
  askChat: (
    messages: Array<{ role: 'user' | 'assistant'; content: string }>,
    findings: Array<{ fingerprint: string; severity: string; file: string; line: number | null; ruleId: string; title: string; safePatch: boolean }>,
    focusFingerprint: string | null,
    model: string,
    effort: 'low' | 'medium' | 'high' | 'max',
    root: string | null
  ) => ipcRenderer.invoke('chat:ask', { messages, findings, focusFingerprint, model, effort, root }) as Promise<{ ok: boolean; source: 'local' | 'model'; text: string; included: number; omitted: number }>
}

contextBridge.exposeInMainWorld('octopus', api)

export type OctopusApi = typeof api
