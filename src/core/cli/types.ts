/** حالة أداة سطر أوامر كما تُعرض في الإعدادات. بلا أسرار. */

export type CliState = 'missing' | 'installed' | 'logged-in'

export interface CliReport {
  id: string
  providerId: string
  labelAr: string
  labelEn: string
  state: CliState
  path?: string
  detailAr: string
  detailEn: string
  selectable: boolean
  subscriptionAr?: string
  subscriptionEn?: string
}

export interface CliRunResult {
  exitCode: number | null
  output: string
  stdout?: string
  stderr?: string
  timedOut: boolean
}

export interface CliProbe {
  locate(binaries: string[]): Promise<string | null>
  run(bin: string, args: string[], timeoutMs: number): Promise<CliRunResult>
}
