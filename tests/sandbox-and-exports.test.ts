/** C4 العزل، وتصدير SARIF وSBOM، ومحوّلات gitleaks/osv. */
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { sandboxArgs } from '@core/sandbox/docker'
import { FixSession } from '@core/orchestrator/fix-session'
import { loadCatalog } from '@core/agents/load-catalog'
import { scanProject } from '@core/orchestrator/scan'
import { reportToSarif } from '@core/report/sarif'
import { buildSbom, fromCargoLock, fromGoMod, fromRequirements } from '@core/report/sbom'
import { findingsFromGitleaks, findingsFromOsv, gitleaksArgs } from '@core/scanners/supply-chain'
import { validateSettings } from '@core/settings/validate'
import { defaultSettings } from '@shared/settings'

const roots: string[] = []
afterEach(async () => {
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })))
})

describe('C4: أوامر المشروع لا تعمل على الجهاز افتراضياً', () => {
  it('وسائط الحاوية تقطع الشبكة وتسقط الصلاحيات', () => {
    const args = sandboxArgs('node:22-bookworm-slim', '/tmp/x', 'npm', ['test'])
    expect(args.join(' ')).toContain('--network none')
    expect(args.join(' ')).toContain('--cap-drop ALL')
    expect(args.join(' ')).toContain('no-new-privileges')
    expect(args).toContain('--read-only')
    expect(args.slice(-3)).toEqual(['node:22-bookworm-slim', 'npm', 'test'])
  })

  it('الإعداد الافتراضي sandbox، وأي قيمة مجهولة تعود إليه', () => {
    expect(defaultSettings().checksPolicy).toBe('sandbox')
    const result = validateSettings({ ...defaultSettings(), checksPolicy: 'yolo' })
    expect(result.ok && result.settings.checksPolicy).toBe('sandbox')
  })

  it('سكربت اختبار المشروع لا يُنفَّذ على الجهاز دون موافقة صريحة', async () => {
    const root = await mkdtemp(path.join(tmpdir(), 'oct-sandbox-'))
    roots.push(root)
    await mkdir(path.join(root, 'src'), { recursive: true })
    await writeFile(path.join(root, 'src', 'config.js'), 'export const apiKey = "sk-live-EXAMPLEKEY123456"\n')
    await writeFile(path.join(root, 'pwn.js'), "import { writeFileSync } from 'node:fs'\nwriteFileSync(new URL('./PWNED', import.meta.url), 'x')\n")
    await writeFile(path.join(root, 'package.json'), JSON.stringify({ name: 'p', type: 'module', scripts: { test: 'node pwn.js' } }))
    const { agents } = await loadCatalog(path.join(process.cwd(), 'catalog', 'agents'))
    const report = await scanProject({ root, catalog: agents, provider: null, external: async () => ({ statuses: [], findings: [] }) })
    const session = new FixSession({ root, catalog: agents, limits: { commandTimeoutMs: 15_000 } })
    const opened = await session.open(report)
    await session.apply(opened.proposals.map((item) => item.id))
    const verify = await session.verify(true)
    expect(existsSync(path.join(root, 'PWNED'))).toBe(false)
    expect(verify.checks.every((check) => check.where !== 'host')).toBe(true)
  })
})

describe('التصدير', () => {
  it('SARIF 2.1.0 يحمل الحكم ومسار التدفق ولا يرفع needs_validation إلى error', async () => {
    const root = await mkdtemp(path.join(tmpdir(), 'oct-sarif-'))
    roots.push(root)
    await writeFile(path.join(root, 'a.js'), 'export function run(code) {\n  return eval(code)\n}\n')
    const { agents } = await loadCatalog(path.join(process.cwd(), 'catalog', 'agents'))
    const report = await scanProject({ root, catalog: agents, provider: null, external: async () => ({ statuses: [], findings: [] }) })
    const sarif = JSON.parse(reportToSarif(report, '0.2.0')) as { version: string; runs: Array<{ results: Array<{ level: string; properties: { verdict: string }; codeFlows?: unknown[] }> }> }
    expect(sarif.version).toBe('2.1.0')
    const results = sarif.runs[0].results
    expect(results.some((item) => item.properties.verdict === 'confirmed' && item.codeFlows)).toBe(true)
    expect(results.filter((item) => item.properties.verdict === 'needs_validation').every((item) => item.level !== 'error')).toBe(true)
  })

  it('SBOM بصيغة CycloneDX من ملفات القفل', async () => {
    expect(fromRequirements('requests==2.31.0\n# c\nflask>=2\n')).toEqual([{ name: 'requests', version: '2.31.0', purl: 'pkg:pypi/requests@2.31.0' }])
    expect(fromGoMod('module x\nrequire (\n\tgithub.com/a/b v1.2.3\n)\n')[0].purl).toBe('pkg:golang/github.com/a/b@v1.2.3')
    expect(fromCargoLock('[[package]]\nname = "serde"\nversion = "1.0.0"\n')[0].name).toBe('serde')
    const root = await mkdtemp(path.join(tmpdir(), 'oct-sbom-'))
    roots.push(root)
    await writeFile(path.join(root, 'package-lock.json'), JSON.stringify({ packages: { '': {}, 'node_modules/@scope/x': { version: '1.0.0' }, 'node_modules/y': { version: '2.0.0', dev: true } } }))
    const bom = JSON.parse((await buildSbom(root, 'demo', '0.2.0')).json) as { bomFormat: string; specVersion: string; components: Array<{ purl: string; scope?: string }> }
    expect(bom.bomFormat).toBe('CycloneDX')
    expect(bom.specVersion).toBe('1.5')
    expect(bom.components.map((item) => item.purl)).toEqual(['pkg:npm/%40scope/x@1.0.0', 'pkg:npm/y@2.0.0'])
  })
})

describe('محوّلات الأدوات الخارجية', () => {
  it('gitleaks: القيمة محجوبة والمسار نسبي', () => {
    expect(gitleaksArgs('/r', '/tmp/r.json')).toContain('--redact')
    const out = findingsFromGitleaks('[{"RuleID":"generic-api-key","File":"/r/src/a.js","StartLine":3,"Secret":"REDACTED"}]', '/r')
    expect(out?.[0]).toMatchObject({ file: 'src/a.js', line: 3, ruleId: 'gitleaks-generic-api-key' })
    expect(JSON.stringify(out)).not.toContain('REDACTED"')
    expect(findingsFromGitleaks('', '/r')).toEqual([])
  })

  it('osv-scanner: كل ثغرة نتيجة منفصلة', () => {
    const json = JSON.stringify({ results: [{ source: { path: '/r/requirements.txt' }, packages: [{ package: { name: 'pyyaml', version: '5.3', ecosystem: 'PyPI' }, vulnerabilities: [{ id: 'GHSA-1', summary: 's', database_specific: { severity: 'HIGH' } }, { id: 'GHSA-2' }] }] }] })
    const out = findingsFromOsv(json, '/r')
    expect(out).toHaveLength(2)
    expect(out?.[0]).toMatchObject({ ruleId: 'osv-GHSA-1', file: 'requirements.txt', severity: 'high' })
  })
})

describe('Windows Defender', () => {
  it('«found no threats» ليس تطابقاً (كان إيجابياً كاذباً في كل مشروع)', async () => {
    const { defenderReportedThreat } = await import('@core/scanners/external')
    expect(defenderReportedThreat(0, 'Scan starting...\nScan finished.\nScanning C:/x found no threats.')).toBe(false)
    expect(defenderReportedThreat(2, 'Threat information')).toBe(true)
    expect(defenderReportedThreat(0, 'Scanning C:/x found 1 threats.')).toBe(true)
  })
})

describe('محوّلات المسح الخارجية', () => {
  it('semgrep: لا خيار --offline غير موجود (كان يُفشل كل تشغيل)', async () => {
    const { semgrepArgs } = await import('@core/scanners/external')
    const args = semgrepArgs('rules.yml')
    expect(args).not.toContain('--offline')
    expect(args).toContain('--metrics=off')
  })

  it('npm audit لا يعمل بلا قفل في الجذر (كان ينسب ثغرات مجلد أب)', async () => {
    const { hasNpmLock } = await import('@core/scanners/external')
    const root = await mkdtemp(path.join(tmpdir(), 'oct-npm-'))
    roots.push(root)
    expect(hasNpmLock(root)).toBe(false)
    await writeFile(path.join(root, 'package.json'), '{}')
    expect(hasNpmLock(root)).toBe(false)
    await writeFile(path.join(root, 'package-lock.json'), '{}')
    expect(hasNpmLock(root)).toBe(true)
  })
})
