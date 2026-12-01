/** أحداث تبثّها جولة الفحص إلى الواجهة. */

import type { StopReason } from '../guards/reasons'
import type { Finding } from './finding'

export type ScanEvent =
  | { type: 'phase'; phase: string; detail?: string }
  | { type: 'agent'; agentId: string; name: string; status: 'start' | 'done' | 'skipped'; count?: number }
  | { type: 'finding'; finding: Finding }
  | { type: 'log'; message: string }
  | { type: 'guard'; reason: StopReason }

export interface StackProfile {
  languages: string[]
  frameworks: string[]
  packageManagers: string[]
  signals: string[]
}

export interface FileEntry {
  path: string
  absPath: string
  size: number
  language: string | null
  sensitive: boolean
  /** text يُقرأ بالكامل. binary لا يُدّعى أنه مصدر. */
  kind: 'text' | 'binary'
  /** dependency تُراجع للمكتبات والملفات التنفيذية، لا حرفاً حرفاً كنص المشروع. */
  zone: 'project' | 'dependency'
}
