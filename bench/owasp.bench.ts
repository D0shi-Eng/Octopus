/**
 * قياس على OWASP Benchmark (Python/Java) أو أي مجموعة بنمط "ملف اختبار ↔ فئة ↔ حقيقي/زائف".
 * طريقة التسجيل المعتمدة لدى OWASP: نتيجة من الفئة الصحيحة في ملف الاختبار = إنذار لذلك الاختبار.
 * TPR وFPR وYouden (TPR − FPR) لكل فئة، على مستويين: كل ادعاء أمني، والمؤكد فقط.
 * لا يلمس القياس ملفات الاختبار ولا يُكيّف القواعد عليها؛ المسار خارج المستودع.
 *
 * OWASP_ROOT=<مجلد المستودع> OWASP_EXPECTED=<csv> OWASP_SRC=<مجلد الاختبارات النسبي> OWASP_LABEL=<اسم>
 */
import { mkdtemp, readFile, rm, writeFile, mkdir } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { expect, it } from 'vitest'
import { loadCatalog } from '@core/agents/load-catalog'
import { scanProject } from '@core/orchestrator/scan'
import type { Finding } from '@core/domain/finding'
import type { ExternalScan } from '@core/scanners/external'

/** فئات OWASP ← فئات أخطبوط. ما لا يقابله شيء يُقاس كما هو (غالباً Recall صفري). */
const CATEGORY: Record<string, string> = {
  pathtraver: 'path-traversal', xss: 'xss', codeinj: 'code-injection', deserialization: 'deserialization',
  cmdi: 'command-injection', sqli: 'sqli', xxe: 'xxe', ldapi: 'ldapi', xpathi: 'xpathi', redirect: 'redirect',
  hash: 'weak-hash', crypto: 'weak-crypto', weakrand: 'weak-random', securecookie: 'secure-cookie', trustbound: 'trust-boundary'
}

const quiet: ExternalScan = { statuses: [], findings: [] }

interface Case { test: string; category: string; real: boolean }

function testOf(file: string | undefined): string | null {
  return /(BenchmarkTest\d{5})/.exec(file ?? '')?.[1] ?? null
}

it('OWASP Benchmark scorecard', async () => {
  const root = process.env.OWASP_ROOT
  if (!root) return
  const expected = (await readFile(process.env.OWASP_EXPECTED!, 'utf8')).split('\n').filter((line) => /^BenchmarkTest/.test(line))
  const cases: Case[] = expected.map((line) => {
    const [test, category, real] = line.split(',')
    return { test, category, real: real.trim() === 'true' }
  })
  const scanRoot = path.join(root, process.env.OWASP_SRC ?? '')
  const stateDir = await mkdtemp(path.join(tmpdir(), 'octo-owasp-'))
  const { agents } = await loadCatalog(path.join(process.cwd(), 'catalog', 'agents'))
  const started = performance.now()
  const report = await scanProject({ root: scanRoot, catalog: agents, external: async () => quiet, locale: 'en', stateDir, poc: false } as Parameters<typeof scanProject>[0])
  const millis = performance.now() - started
  await rm(stateDir, { recursive: true, force: true })

  const flagged = (level: 'claims' | 'confirmed') => {
    const out = new Map<string, Set<string>>()
    for (const finding of report.findings as Finding[]) {
      const v = finding.verification
      if (!v || v.verdict === 'rejected' || v.verdict === 'hardening' || v.verdict === 'structural') continue
      if (level === 'confirmed' && v.verdict !== 'confirmed') continue
      if (level === 'claims' && finding.severity === 'info') continue
      const test = testOf(finding.file)
      if (!test) continue
      if (!out.has(test)) out.set(test, new Set())
      out.get(test)!.add(v.cls)
    }
    return out
  }

  const score = (hits: Map<string, Set<string>>) => {
    const per: Record<string, { tp: number; fn: number; fp: number; tn: number }> = {}
    for (const c of cases) {
      const row = (per[c.category] ??= { tp: 0, fn: 0, fp: 0, tn: 0 })
      const hit = hits.get(c.test)?.has(CATEGORY[c.category] ?? c.category) ?? false
      if (c.real) hit ? row.tp++ : row.fn++
      else hit ? row.fp++ : row.tn++
    }
    const withRates = Object.fromEntries(Object.entries(per).map(([k, r]) => {
      const tpr = r.tp + r.fn ? r.tp / (r.tp + r.fn) : 0
      const fpr = r.fp + r.tn ? r.fp / (r.fp + r.tn) : 0
      return [k, { ...r, tpr: +tpr.toFixed(3), fpr: +fpr.toFixed(3), youden: +(tpr - fpr).toFixed(3) }]
    }))
    const covered = Object.entries(withRates).filter(([k]) => ['pathtraver', 'xss', 'codeinj', 'deserialization', 'cmdi', 'sqli'].includes(k))
    const avg = (key: 'tpr' | 'fpr' | 'youden', rows: typeof covered) => +(rows.reduce((s, [, r]) => s + r[key], 0) / Math.max(rows.length, 1)).toFixed(3)
    return {
      perCategory: withRates,
      coveredClasses: { tpr: avg('tpr', covered), fpr: avg('fpr', covered), youden: avg('youden', covered) },
      allCategories: { tpr: avg('tpr', Object.entries(withRates)), fpr: avg('fpr', Object.entries(withRates)), youden: avg('youden', Object.entries(withRates)) }
    }
  }

  if (process.env.OWASP_DEBUG) {
    const lines = (report.findings as Finding[]).filter((f) => f.verification && f.verification.verdict !== 'rejected').map((f) => [f.file, f.line, f.ruleId, f.severity, f.verification!.verdict, f.verification!.cls].join(' '))
    await writeFile(process.env.OWASP_DEBUG, lines.join(String.fromCharCode(10)))
  }
  const result = { label: process.env.OWASP_LABEL ?? 'owasp', cases: cases.length, scanMillis: Math.round(millis), findings: report.findings.length, claims: score(flagged('claims')), confirmed: score(flagged('confirmed')) }
  await mkdir(path.join(process.cwd(), 'bench', 'results'), { recursive: true })
  await writeFile(path.join(process.cwd(), 'bench', 'results', `${result.label}.json`), JSON.stringify(result, null, 2))
  console.log(JSON.stringify({ label: result.label, scanMillis: result.scanMillis, claims: result.claims.coveredClasses, confirmed: result.confirmed.coveredClasses }))
  expect(result.cases).toBeGreaterThan(0)
}, 3_600_000)
