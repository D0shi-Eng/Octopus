/**
 * تصدير SARIF 2.1.0 لأدوات CI ومنصات المستودعات.
 * الحكم والبوابات ومسار التدفق تُنقل كما هي؛ «يحتاج تحقق» لا يُرفع إلى error.
 */

import type { Finding } from '../domain/finding'
import type { ScanReport } from '../domain/report'

const LEVEL: Record<string, 'error' | 'warning' | 'note'> = {
  critical: 'error', high: 'error', medium: 'warning', low: 'note', info: 'note'
}

function level(finding: Finding): 'error' | 'warning' | 'note' {
  const verdict = finding.verification?.verdict
  if (verdict === 'hardening') return 'note'
  if (verdict === 'needs_validation') return LEVEL[finding.severity] === 'error' ? 'warning' : 'note'
  return LEVEL[finding.severity] ?? 'note'
}

export function reportToSarif(report: ScanReport, version: string): string {
  const rules = new Map<string, Record<string, unknown>>()
  const results = report.findings.map((finding) => {
    if (!rules.has(finding.ruleId)) {
      rules.set(finding.ruleId, {
        id: finding.ruleId,
        shortDescription: { text: finding.copy?.titleEn || finding.title },
        help: { text: finding.copy?.suggestionEn || finding.suggestion },
        properties: finding.verification?.cwe ? { tags: [finding.verification.cwe, 'security'] } : { tags: ['octopus'] }
      })
    }
    const location = finding.file
      ? [{ physicalLocation: { artifactLocation: { uri: finding.file, uriBaseId: '%SRCROOT%' }, region: { startLine: finding.line ?? 1 } } }]
      : []
    const flow = finding.verification?.flow
    return {
      ruleId: finding.ruleId,
      level: level(finding),
      message: { text: `${finding.copy?.titleEn || finding.title}. ${finding.verification?.reason ?? ''}`.trim() },
      locations: location,
      partialFingerprints: { octopusFingerprint: finding.fingerprint },
      ...(finding.baseline ? { baselineState: finding.baseline } : {}),
      ...(finding.priorDecision === 'rejected' ? { suppressions: [{ kind: 'external', justification: 'Dismissed by the user in Octopus' }] } : {}),
      ...(flow?.length && finding.file
        ? {
            codeFlows: [{
              threadFlows: [{
                locations: flow.map((step) => ({
                  location: {
                    physicalLocation: { artifactLocation: { uri: step.file ?? finding.file, uriBaseId: '%SRCROOT%' }, region: { startLine: step.line } },
                    message: { text: `${step.kind}: ${step.name}` }
                  }
                }))
              }]
            }]
          }
        : {}),
      properties: {
        verdict: finding.verification?.verdict ?? 'unverified',
        engines: finding.verification?.engines ?? [],
        gates: finding.verification?.gates ?? null,
        context: finding.verification?.context ?? null
      }
    }
  })
  const sarif = {
    $schema: 'https://json.schemastore.org/sarif-2.1.0.json',
    version: '2.1.0',
    runs: [{
      tool: { driver: { name: 'Octopus', version, informationUri: 'https://github.com/D0shi-Eng/Octopus', rules: [...rules.values()] } },
      originalUriBaseIds: { SRCROOT: { description: { text: report.projectName } } },
      results,
      properties: { verdicts: report.verdicts ?? null, scanners: report.coverage.scanners }
    }]
  }
  return `${JSON.stringify(sarif, null, 2)}\n`
}
