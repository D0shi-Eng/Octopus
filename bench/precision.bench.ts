/** يقيس Precision/Recall للفحص الحتمي على مجموعة موسومة يدوياً، ويكتب النتيجة في bench/results. */
import type { Finding } from '@core/domain/finding'
import { appendFile, cp, mkdtemp, readFile, readdir, rm, writeFile, mkdir } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { expect, it } from 'vitest'
import { loadCatalog } from '@core/agents/load-catalog'
import { scanProject } from '@core/orchestrator/scan'
import type { ExternalScan } from '@core/scanners/external'

interface Label { file: string; line: number; cls: string; modelOnly?: boolean }
interface Hit { file?: string; line?: number; cls?: string; verification?: { cls?: string } }

// BENCH_CORPUS=corpus-blind يقيس على مجموعة ملصقاتها في مجلدها؛ BENCH_CORPUS_DIR مسار مطلق
// لمجموعة محجوبة خارج المستودع (لا يقرؤها الوكيل، تُقرأ ملصقاتها هنا فقط للتسجيل).
const corpusName = process.env.BENCH_CORPUS ?? 'corpus'
const corpus = process.env.BENCH_CORPUS_DIR ?? path.join(process.cwd(), 'bench', corpusName)
const blind = Boolean(process.env.BENCH_CORPUS_DIR) || corpusName !== 'corpus'
const HARDENING = new Set(['no-tests', 'wildcard-deps', 'typescript-without-config', 'registry-newer'])
const quiet: ExternalScan = { statuses: [], findings: [] }
const near = (hit: Hit, label: Label) => hit.file === label.file && Math.abs((hit.line ?? 0) - label.line) <= 1
const classOfHit = (hit: Hit) => hit.cls ?? hit.verification?.cls
/** المطابقة تتطلب الفئة نفسها؛ نتيجة بلا فئة معروفة (قاعدة عامة) تُقبل بالموقع فقط وتُعدّ في wrongClass إن خالفت. */
const sameClass = (hit: Hit, label: Label) => {
  const cls = classOfHit(hit)
  return !cls || cls.startsWith('rule:') || cls === label.cls
}

async function confirmedHits(root: string, stateDir: string): Promise<Hit[]> {
  for (const dir of [path.join(stateDir), path.join(root, '.octopus', 'security-audit')]) {
    const found = await findFile(dir, 'findings.json')
    if (!found) continue
    const records = JSON.parse(await readFile(found, 'utf8')) as Array<{ verdict: string; evidence?: Array<{ file: string; line: number }> }>
    return records.filter((r) => r.verdict === 'confirmed').map((r) => ({ file: r.evidence?.[0]?.file, line: r.evidence?.[0]?.line, cls: (r as { cls?: string }).cls }))
  }
  return []
}

async function findFile(dir: string, name: string): Promise<string | null> {
  try {
    for (const entry of await readdir(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name)
      if (entry.isFile() && entry.name === name) return full
      if (entry.isDirectory()) {
        const nested = await findFile(full, name)
        if (nested) return nested
      }
    }
  } catch {
    return null
  }
  return null
}

/** مطابقة واحد-لواحد بالفئة والموقع: نتيجة واحدة لا تغطي ملصقين، وفئة خاطئة قرب ملصق ليست إصابة. */
function score(hits: Hit[], labels: Label[]) {
  const used = new Set<number>()
  let tp = 0
  for (const label of labels) {
    const index = hits.findIndex((hit, i) => !used.has(i) && near(hit, label) && sameClass(hit, label))
    if (index >= 0) { used.add(index); tp++ }
  }
  const unused = hits.map((hit, i) => ({ hit, i })).filter(({ i }) => !used.has(i))
  const wrongClass = unused.filter(({ hit }) => labels.some((label) => near(hit, label) && !sameClass(hit, label))).length
  const fpList = unused.map(({ hit }) => `${hit.file}:${hit.line}:${(hit as { ruleId?: string }).ruleId ?? 'audit'}:${classOfHit(hit) ?? '-'}`)
  return { tp, fp: unused.length, fn: labels.length - tp, total: hits.length, wrongClass, fpList }
}

it('precision / recall on the labeled corpus', async () => {
  const labelsAll = JSON.parse(await readFile(blind ? path.join(corpus, 'labels.json') : path.join(process.cwd(), 'bench', 'labels.json'), 'utf8')) as Record<string, Label[] | string>
  const { agents } = await loadCatalog(path.join(process.cwd(), 'catalog', 'agents'))
  const rows: Record<string, unknown> = {}
  const zero = () => ({ tp: 0, fp: 0, fn: 0, total: 0 })
  const sum = { all: zero(), serious: zero(), claims: zero(), confirmed: zero() }
  let millis = 0
  for (const [project, value] of Object.entries(labelsAll)) {
    if (project.startsWith('_') || !Array.isArray(value)) continue
    const labels = value.filter((label) => !label.modelOnly)
    const root = await mkdtemp(path.join(tmpdir(), `oct-bench-${project}-`))
    const stateDir = await mkdtemp(path.join(tmpdir(), 'oct-bench-state-'))
    await cp(path.join(corpus, project), root, { recursive: true })
    const started = performance.now()
    const report = await scanProject({ root, catalog: agents, external: process.env.BENCH_EXTERNAL ? undefined : async () => quiet, locale: 'en', stateDir, poc: Boolean(process.env.BENCH_POC) } as Parameters<typeof scanProject>[0])
    millis += performance.now() - started
    const all = score(report.findings, labels)
    const serious = score(report.findings.filter((f) => f.severity !== 'info'), labels)
    // ادعاءات ثغرات فقط: بلا ملاحظات التحصين على مستوى المشروع (نفس المرشح قبل التطوير وبعده).
    // الملصقات تغطي ثغرات الكود فقط: البنيوية (arch.*) وتحذيرات الاعتماديات (osv-*) تُعدّ منفصلة
    // ولا تُحسب صواباً أو خطأً على ملصقات الكود.
    const codeOnly = (f: Finding) => !f.ruleId.startsWith('arch.') && !f.ruleId.startsWith('osv-')
    const claims = score(report.findings.filter((f) => f.severity !== 'info' && !HARDENING.has(f.ruleId) && codeOnly(f)), labels)
    const verifiedHits = report.findings.filter((f) => f.verification?.verdict === 'confirmed' && codeOnly(f))
    const dependencyAdvisories = report.findings.filter((f) => f.ruleId.startsWith('osv-')).length
    const structural = report.findings.filter((f) => f.ruleId.startsWith('arch.')).length
    const confirmed = score(report.findings.some((f) => f.verification) ? verifiedHits : await confirmedHits(root, stateDir), labels)
    if (process.env.BENCH_DEBUG) for (const f of report.findings) await appendFile(process.env.BENCH_DEBUG, [project, f.file, f.line, f.ruleId, f.verification?.verdict, f.verification?.cls, f.verification?.engines?.join('+'), f.verification?.reason].join(' ') + '\n')
    rows[project] = { labels: labels.length, all, serious, claims, confirmed, dependencyAdvisories, structural }
    for (const [key, s] of Object.entries({ all, serious, claims, confirmed })) {
      const target = sum[key as keyof typeof sum]
      target.tp += s.tp; target.fp += s.fp; target.fn += s.fn; target.total += s.total
    }
    await rm(root, { recursive: true, force: true })
    await rm(stateDir, { recursive: true, force: true })
  }
  const metrics = Object.fromEntries(Object.entries(sum).map(([key, s]) => [key, {
    ...s,
    precision: s.tp + s.fp ? +(s.tp / (s.tp + s.fp)).toFixed(3) : null,
    recall: s.tp + s.fn ? +(s.tp / (s.tp + s.fn)).toFixed(3) : null
  }]))
  const label = process.env.BENCH_LABEL ?? 'run'
  await mkdir(path.join(process.cwd(), 'bench', 'results'), { recursive: true })
  // مجموعة مختومة: تُكتب المقاييس الإجمالية فقط كي لا تكشف المواقع لأي وكيل لاحق.
  await writeFile(path.join(process.cwd(), 'bench', 'results', `${label}.json`), JSON.stringify({ label, catalogSize: agents.length, scanMillis: Math.round(millis), metrics, ...(process.env.BENCH_CORPUS_DIR ? {} : { rows }) }, null, 2))
  console.log(JSON.stringify({ label, catalogSize: agents.length, scanMillis: Math.round(millis), metrics }, null, 1))
  expect(Object.keys(rows).length).toBeGreaterThanOrEqual(blind ? 1 : 7)
  // المجموعة العمياء للقياس والإبلاغ فقط؛ عتبات القبول تخص المجموعة المرجعية.
  if (blind) return
  // معايير القبول: لا تأكيد كاذب، ودقة الادعاءات وتغطية المؤكد فوق العتبة.
  const m = metrics as Record<string, { fp: number; precision: number | null; recall: number | null }>
  expect(m.confirmed.fp).toBe(0)
  expect(m.claims.precision ?? 0).toBeGreaterThanOrEqual(0.95)
  expect(m.confirmed.recall ?? 0).toBeGreaterThanOrEqual(0.8)
})
