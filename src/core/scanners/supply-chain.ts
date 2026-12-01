/**
 * محوّلات اختيارية لأدوات مفتوحة المصدر مثبّتة على الجهاز:
 * gitleaks (أسرار، MIT) و osv-scanner (ثغرات اعتماديات لكل النظم البيئية، Apache-2.0).
 * غياب الأداة لا يوقف الفحص، ويُعلن في حالة الماسحات بدل ادعاء تغطية.
 */

import type { Finding } from '../domain/finding'
import type { ScannerStatus } from '../domain/report'
import { runAllowed } from '../tools/command'
import { shortHash } from '../util/hash'

export interface ToolScan {
  status: ScannerStatus
  findings: Finding[]
}

type Which = (command: string) => Promise<boolean>

export function gitleaksArgs(root: string): string[] {
  // --redact: القيمة السرية لا تصل إلى ناتج الأداة ولا إلى التقرير.
  return ['dir', root, '--no-banner', '--redact', '--report-format', 'json', '--report-path', '-', '--exit-code', '0']
}

export function findingsFromGitleaks(output: string, root: string): Finding[] | null {
  const start = output.indexOf('[')
  if (start < 0) return output.trim() === '' ? [] : null
  try {
    const items = JSON.parse(output.slice(start)) as Array<{ RuleID?: string; File?: string; StartLine?: number; Description?: string }>
    return items.slice(0, 50).map((item) => {
      const file = relative(root, item.File ?? '')
      const fingerprint = shortHash(`gitleaks:${file}:${item.StartLine ?? 0}:${item.RuleID ?? ''}`)
      return {
        id: `gl_${fingerprint.slice(0, 10)}`,
        agentId: 'gitleaks',
        ruleId: `gitleaks-${item.RuleID ?? 'secret'}`,
        severity: 'high' as const,
        title: `Secret detected: ${item.RuleID ?? 'generic'}`,
        explanation: item.Description ?? 'gitleaks matched a secret pattern. The value was redacted.',
        suggestion: 'Rotate the credential and load it from a secret store.',
        file,
        line: item.StartLine,
        confidence: 'medium' as const,
        fingerprint
      }
    })
  } catch {
    return null
  }
}

export function osvArgs(root: string): string[] {
  return ['scan', 'source', '--recursive', '--format', 'json', root]
}

interface OsvOutput {
  results?: Array<{
    source?: { path?: string }
    packages?: Array<{
      package?: { name?: string; version?: string; ecosystem?: string }
      vulnerabilities?: Array<{ id?: string; summary?: string; database_specific?: { severity?: string } }>
    }>
  }>
}

export function findingsFromOsv(output: string, root: string): Finding[] | null {
  const start = output.indexOf('{')
  if (start < 0) return null
  try {
    const json = JSON.parse(output.slice(start)) as OsvOutput
    const out: Finding[] = []
    for (const result of json.results ?? []) {
      const file = relative(root, result.source?.path ?? '')
      for (const entry of result.packages ?? []) {
        for (const vuln of entry.vulnerabilities ?? []) {
          const name = `${entry.package?.ecosystem ?? ''}/${entry.package?.name ?? ''}@${entry.package?.version ?? ''}`
          const fingerprint = shortHash(`osv:${name}:${vuln.id ?? ''}`)
          out.push({
            id: `osv_${fingerprint.slice(0, 10)}`,
            agentId: 'osv-scanner',
            ruleId: `osv-${vuln.id ?? 'unknown'}`,
            severity: severity(vuln.database_specific?.severity),
            title: `${vuln.id ?? 'Advisory'} in ${name}`,
            explanation: vuln.summary ?? 'OSV database lists this version as vulnerable.',
            suggestion: 'Upgrade to a fixed version listed in the advisory.',
            file: file || undefined,
            confidence: 'high',
            fingerprint
          })
        }
      }
    }
    return out.slice(0, 100)
  } catch {
    return null
  }
}

export async function runGitleaks(root: string, timeoutMs: number, which: Which): Promise<ToolScan> {
  if (!(await which('gitleaks'))) return { status: { id: 'gitleaks', state: 'unavailable', detail: 'not installed' }, findings: [] }
  const result = await runAllowed('gitleaks', gitleaksArgs(root), root, timeoutMs)
  if (result.timedOut) return { status: { id: 'gitleaks', state: 'failed', detail: 'timed out' }, findings: [] }
  const findings = findingsFromGitleaks(result.output, root)
  if (findings == null) return { status: { id: 'gitleaks', state: 'failed', detail: result.output.slice(0, 160) }, findings: [] }
  return { status: { id: 'gitleaks', state: 'ran', detail: `${findings.length} finding(s), values redacted` }, findings }
}

export async function runOsv(root: string, timeoutMs: number, which: Which): Promise<ToolScan> {
  if (!(await which('osv-scanner'))) return { status: { id: 'osv-scanner', state: 'unavailable', detail: 'not installed' }, findings: [] }
  const result = await runAllowed('osv-scanner', osvArgs(root), root, timeoutMs)
  if (result.timedOut) return { status: { id: 'osv-scanner', state: 'failed', detail: 'timed out' }, findings: [] }
  const findings = findingsFromOsv(result.output, root)
  if (findings == null) return { status: { id: 'osv-scanner', state: 'failed', detail: result.output.slice(0, 160) }, findings: [] }
  return { status: { id: 'osv-scanner', state: 'ran', detail: `${findings.length} advisory match(es)` }, findings }
}

function severity(value?: string): Finding['severity'] {
  const v = (value ?? '').toLowerCase()
  if (v === 'critical' || v === 'high' || v === 'low') return v
  if (v === 'moderate' || v === 'medium') return 'medium'
  return 'medium'
}

function relative(root: string, file: string): string {
  const normalized = file.replace(/\\/g, '/')
  const base = root.replace(/\\/g, '/').replace(/\/$/, '')
  return normalized.toLowerCase().startsWith(`${base.toLowerCase()}/`) ? normalized.slice(base.length + 1) : normalized
}
