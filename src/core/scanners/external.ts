/** أدوات خارجية اختيارية. غيابها لا يوقف الفحص. semgrep يعمل بلا شبكة وبقواعد المستودع فقط. */

import { knownToolDirs } from '../tools/tool-dirs'
import { accessSync, constants, existsSync } from 'node:fs'
import path from 'node:path'
import { findInPath } from '../cli/locate'
import type { Finding } from '../domain/finding'
import { withLocale } from '../domain/present'
import type { ScannerStatus } from '../domain/report'
import { runAllowed, runKnownBinary } from '../tools/command'
import { shortHash } from '../util/hash'
import { runCodeql } from './codeql'
import { runGitleaks, runOsv } from './supply-chain'

export interface ExternalScan {
  statuses: ScannerStatus[]
  findings: Finding[]
}

export function semgrepArgs(rulesPath: string): string[] {
  // لا يوجد خيار --offline في semgrep (كان يُفشل كل تشغيل). ملف قواعد محلي + --metrics=off يكفيان لعدم الاتصال.
  return ['scan', '--metrics=off', '--disable-version-check', '--json', '--quiet', '--config', rulesPath]
}

export function offlineSemgrepRules(): string {
  const candidates = [
    path.join(process.cwd(), 'catalog', 'semgrep', 'offline.yml'),
    path.join((process as NodeJS.Process & { resourcesPath?: string }).resourcesPath ?? '', 'catalog', 'semgrep', 'offline.yml')
  ]
  return candidates.find((item) => item && existsSync(item)) ?? candidates[0]
}

/** codeql: إقرار المستخدم برخصة CodeQL؛ بدونه لا يُشغَّل. */
export async function runExternalScanners(root: string, timeoutMs: number, locale: 'ar' | 'en' = 'ar', options: { codeql?: boolean } = {}): Promise<ExternalScan> {
  const budget = Math.min(timeoutMs, 20_000)
  // الأدوات مستقلة، فتعمل بالتوازي.
  const results = await Promise.all([
    npmAudit(root, budget, locale),
    runSemgrep(root, budget, locale),
    runAntivirus(root, budget, locale),
    runGitleaks(root, budget, which),
    runOsv(root, budget, which),
    // CodeQL أبطأ بكثير، فيأخذ المهلة الكاملة لا ميزانية الأدوات السريعة.
    runCodeql(root, timeoutMs, locale, options.codeql === true, which)
  ])
  return { statuses: results.map((item) => item.status), findings: results.flatMap((item) => item.findings) }
}

async function npmAudit(root: string, timeoutMs: number, locale: 'ar' | 'en'): Promise<{ status: ScannerStatus; findings: Finding[] }> {
  if (!(await which('npm'))) return { status: { id: 'npm-audit', state: 'unavailable', detail: 'npm غير متاح' }, findings: [] }
  // بلا بيان وقفل في الجذر نفسه يصعد npm إلى مجلد أب وينسب ثغراته إلى هذا المشروع.
  if (!hasNpmLock(root)) return { status: { id: 'npm-audit', state: 'skipped', detail: 'no package.json with a lockfile at the project root' }, findings: [] }
  const result = await runAllowed('npm', ['audit', '--json'], root, timeoutMs, { bytes: REPORT_BYTES })
  if (result.timedOut) return { status: { id: 'npm-audit', state: 'failed', detail: 'انتهت المهلة' }, findings: [] }
  if (result.truncated) return { status: { id: 'npm-audit', state: 'failed', detail: `report exceeded ${REPORT_BYTES} bytes and was not parsed` }, findings: [] }
  try {
    const json = JSON.parse(result.output) as { vulnerabilities?: Record<string, { severity?: string }> }
    const all = Object.entries(json.vulnerabilities ?? {})
    const findings = all.slice(0, RESULT_CAP).map(([name, info]) => ({
      id: `npm_${shortHash(name).slice(0, 10)}`,
      agentId: 'deps.manifest',
      ruleId: 'npm-audit',
      severity: normalize(info.severity),
      ...withLocale(locale, {
        titleAr: `تبعية مبلغ عنها: ${name}`,
        titleEn: `Reported dependency: ${name}`,
        explanationAr: 'أبلغ npm audit عن هذه الحزمة. لم يُتحقق من الاستغلال يدوياً.',
        explanationEn: 'npm audit reported this package. Exploitation was not verified by hand.',
        suggestionAr: 'راجع الإصدار المتأثر وحدّث الحزمة بعد قراءة سجل التغيير.',
        suggestionEn: 'Check the affected version and update the package after reading its changelog.'
      }),
      file: 'package.json',
      confidence: 'medium' as const,
      fingerprint: shortHash(`npm-audit:${name}`)
    }))
    return { status: { id: 'npm-audit', state: 'ran', detail: shownDetail(findings.length, all.length) }, findings }
  } catch {
    return { status: { id: 'npm-audit', state: 'failed', detail: 'تعذّر قراءة الناتج أو لا يوجد بيان قابل للفحص' }, findings: [] }
  }
}

/** سقف حجم تقرير الأداة الخارجية وعدد ما يُعرض منه؛ ما فوقه يُعلَن جزئياً. */
const REPORT_BYTES = 32 * 1024 * 1024
const RESULT_CAP = 200

function shownDetail(shown: number, total: number): string {
  return shown < total ? `partial: ${shown} of ${total} results shown (cap ${RESULT_CAP})` : `${total} results`
}

function normalize(value?: string): Finding['severity'] {
  if (value === 'critical' || value === 'high' || value === 'low') return value
  if (value === 'moderate' || value === 'medium') return 'medium'
  return 'info'
}

async function runSemgrep(root: string, timeoutMs: number, locale: 'ar' | 'en'): Promise<{ status: ScannerStatus; findings: Finding[] }> {
  if (!(await which('semgrep'))) return { status: { id: 'semgrep', state: 'unavailable', detail: 'غير مثبّت' }, findings: [] }
  const rules = offlineSemgrepRules()
  if (!existsSync(rules)) return { status: { id: 'semgrep', state: 'failed', detail: 'قواعد semgrep المحلية غير موجودة' }, findings: [] }
  const result = await runAllowed('semgrep', semgrepArgs(rules), root, timeoutMs, { bytes: REPORT_BYTES })
  if (result.timedOut) return { status: { id: 'semgrep', state: 'failed', detail: 'انتهت المهلة' }, findings: [] }
  if (result.truncated) return { status: { id: 'semgrep', state: 'failed', detail: `report exceeded ${REPORT_BYTES} bytes and was not parsed` }, findings: [] }
  const findings = findingsFromSemgrep(result.output, root, locale)
  if (findings == null) return { status: { id: 'semgrep', state: 'failed', detail: result.output.slice(0, 180) || 'تعذّر قراءة JSON' }, findings: [] }
  // العد الأصلي يُحفظ والقطع يُعلَن (V05).
  return { status: { id: 'semgrep', state: 'ran', detail: `${shownDetail(Math.min(findings.length, RESULT_CAP), findings.length)}; offline local rules` }, findings: findings.slice(0, RESULT_CAP) }
}

export function findingsFromSemgrep(output: string, root: string, locale: 'ar' | 'en'): Finding[] | null {
  const start = output.indexOf('{')
  if (start < 0) return null
  try {
    const json = JSON.parse(output.slice(start)) as { results?: Array<{ check_id?: string; path?: string; start?: { line?: number }; extra?: { message?: string; severity?: string } }> }
    return (json.results ?? []).map((item) => {
      const file = relativeTo(root, item.path ?? '')
      const ruleId = (item.check_id ?? 'semgrep').split('.').pop() ?? 'semgrep'
      const fingerprint = shortHash(`semgrep:${file}:${item.start?.line ?? 0}:${ruleId}`)
      return {
        id: `sg_${fingerprint.slice(0, 10)}`,
        agentId: 'semgrep',
        ruleId: `semgrep-${ruleId}`,
        severity: item.extra?.severity === 'ERROR' ? 'high' as const : 'medium' as const,
        ...withLocale(locale, {
          titleAr: `semgrep: ${ruleId}`,
          titleEn: `semgrep: ${ruleId}`,
          explanationAr: item.extra?.message || 'قاعدة محلية. لم يُشغَّل استغلال.',
          explanationEn: item.extra?.message || 'Local rule. No exploit was run.',
          suggestionAr: 'راجع السطر. القواعد المحلية لا تتصل بالسجل.',
          suggestionEn: 'Review the line. The local rules do not contact a registry.'
        }),
        file,
        line: item.start?.line,
        confidence: 'medium' as const,
        fingerprint
      }
    })
  } catch {
    return null
  }
}

async function runAntivirus(root: string, timeoutMs: number, locale: 'ar' | 'en'): Promise<{ status: ScannerStatus; findings: Finding[] }> {
  if (await which('clamscan')) {
    const result = await runAllowed('clamscan', ['--infected', '--no-summary', '--recursive', root], root, timeoutMs)
    if (result.timedOut) return { status: { id: 'antivirus', state: 'failed', detail: 'انتهت مهلة clamscan' }, findings: [] }
    const hits = result.output.split('\n').map((line) => line.trim()).filter((line) => line.endsWith('FOUND')).slice(0, 10)
    return {
      status: { id: 'antivirus', state: 'ran', detail: hits.length ? `clamscan: ${hits.length}` : 'clamscan: لا تطابق' },
      findings: hits.map((line) => virusFinding(line, locale))
    }
  }
  const defender = path.join(process.env.ProgramFiles ?? 'C:\\Program Files', 'Windows Defender', 'MpCmdRun.exe')
  if (process.platform === 'win32' && existsSync(defender)) {
    const result = await runKnownBinary(defender, ['-Scan', '-ScanType', '3', '-File', root, '-DisableRemediation'], root, timeoutMs)
    if (result.timedOut) return { status: { id: 'antivirus', state: 'failed', detail: 'انتهت مهلة Windows Defender' }, findings: [] }
    const threat = defenderReportedThreat(result.exitCode, result.output)
    return {
      status: { id: 'antivirus', state: result.exitCode === 0 || result.exitCode === 2 ? 'ran' : 'failed', detail: threat ? 'Windows Defender أبلغ عن تطابق' : 'Windows Defender أنهى الفحص بلا اسم مخترع' },
      findings: threat ? [virusFinding(result.output.slice(0, 180), locale)] : []
    }
  }
  return { status: { id: 'antivirus', state: 'unavailable', detail: 'لا clamscan ولا Windows Defender' }, findings: [] }
}

function virusFinding(detail: string, locale: 'ar' | 'en'): Finding {
  const fingerprint = shortHash(`av:${detail.slice(0, 120)}`)
  return {
    id: `av_${fingerprint.slice(0, 10)}`,
    agentId: 'antivirus',
    ruleId: 'antivirus-hit',
    severity: 'high',
    ...withLocale(locale, {
      titleAr: 'محرك الحماية أبلغ عن تطابق',
      titleEn: 'The installed scanner reported a match',
      explanationAr: detail.slice(0, 240),
      explanationEn: detail.slice(0, 240),
      suggestionAr: 'راجع الملف الذي سمّاه المحرك. لا يُحذف تلقائياً.',
      suggestionEn: 'Review the file named by the scanner. Nothing is deleted automatically.'
    }),
    confidence: 'medium',
    fingerprint
  }
}

function relativeTo(root: string, file: string): string {
  if (!file) return ''
  const rel = path.relative(root, file).split(path.sep).join('/')
  return rel.startsWith('..') ? file.split(path.sep).join('/') : rel
}

function which(command: string): Promise<boolean> {
  const found = findInPath({
    names: [command],
    pathEnv: process.env.PATH ?? '',
    extraDirs: knownToolDirs(),
    platform: process.platform,
    exists: (full) => {
      try {
        accessSync(full, constants.F_OK)
        return true
      } catch {
        return false
      }
    }
  })
  return Promise.resolve(found != null)
}

/**
 * MpCmdRun يطبع «found no threats» عند النظافة، فكلمة threat وحدها ليست تطابقاً.
 * التطابق: رمز الخروج 2، أو «found N threats» بعدد موجب.
 */
export function defenderReportedThreat(exitCode: number | null, output: string): boolean {
  if (exitCode === 2) return true
  return /found\s+[1-9]\d*\s+threats?/i.test(output)
}

/** npm audit يحتاج package.json وملف قفل في جذر المشروع نفسه. */
export function hasNpmLock(root: string): boolean {
  return existsSync(path.join(root, 'package.json')) &&
    (existsSync(path.join(root, 'package-lock.json')) || existsSync(path.join(root, 'npm-shrinkwrap.json')))
}
