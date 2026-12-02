/**
 * قياس على Juliet Java 1.3 (NIST SARD) بالمنهجية القياسية: كل حالة أحادية الملف فيها دالة bad()
 * معيبة ودوال good*() سليمة. إنذار من الفئة الصحيحة داخل bad = إيجابي صحيح، وداخل good* = إيجابي كاذب.
 * الحالات متعددة الملفات (_a.._e، _bad، _good، _base) خارج القياس. لا تُكيَّف القواعد على هذه الحالات.
 *
 * JULIET_ROOT=<.../Java/src/testcases> JULIET_LABEL=<اسم> [JULIET_CWES=CWE89_SQL_Injection,...]
 */
import { mkdtemp, readdir, readFile, rm, writeFile, mkdir } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { expect, it } from 'vitest'
import { loadCatalog } from '@core/agents/load-catalog'
import { scanProject } from '@core/orchestrator/scan'
import type { Finding } from '@core/domain/finding'

const CLASS: Record<string, string> = {
  CWE78_OS_Command_Injection: 'command-injection',
  CWE89_SQL_Injection: 'sqli',
  CWE80_XSS: 'xss',
  CWE81_XSS_Error_Message: 'xss',
  CWE83_XSS_Attribute: 'xss',
  CWE23_Relative_Path_Traversal: 'path-traversal',
  CWE36_Absolute_Path_Traversal: 'path-traversal'
}

const MULTI_FILE = /_[a-e]\.java$|_bad\.java$|_good\w*\.java$|_base\.java$/

async function javaFiles(dir: string): Promise<string[]> {
  const out: string[] = []
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const abs = path.join(dir, entry.name)
    if (entry.isDirectory()) out.push(...(await javaFiles(abs)))
    else if (entry.name.endsWith('.java') && entry.name.startsWith('CWE') && !MULTI_FILE.test(entry.name)) out.push(abs)
  }
  return out
}

/** نطاقات أسطر دوال bad وgood* بموازنة الأقواس. */
function methodRanges(text: string): { bad: Array<[number, number]>; good: Array<[number, number]> } {
  const lines = text.split('\n')
  const bad: Array<[number, number]> = []
  const good: Array<[number, number]> = []
  for (let i = 0; i < lines.length; i++) {
    const head = /^\s*(?:public|private)\s+(?:static\s+)?void\s+(bad|good\w+)\s*\(/.exec(lines[i])
    if (!head) continue
    let depth = 0
    let opened = false
    let end = i
    for (let j = i; j < lines.length; j++) {
      for (const ch of lines[j]) {
        if (ch === '{') { depth++; opened = true }
        else if (ch === '}') depth--
      }
      if (opened && depth === 0) { end = j; break }
    }
    ;(head[1] === 'bad' ? bad : good).push([i + 1, end + 1])
  }
  return { bad, good }
}

it('Juliet Java scorecard', async () => {
  const root = process.env.JULIET_ROOT
  if (!root) return
  const wanted = (process.env.JULIET_CWES ?? Object.keys(CLASS).join(',')).split(',')
  const { agents } = await loadCatalog(path.join(process.cwd(), 'catalog', 'agents'))
  const perCwe: Record<string, unknown> = {}
  const totals = { claims: { tp: 0, fn: 0, fp: 0, tn: 0 }, confirmed: { tp: 0, fn: 0, fp: 0, tn: 0 } }
  const started = performance.now()
  for (const cwe of wanted) {
    const dir = path.join(root, cwe)
    const files = await javaFiles(dir)
    const stateDir = await mkdtemp(path.join(tmpdir(), 'octo-juliet-'))
    const report = await scanProject({ root: dir, catalog: agents, external: async () => ({ statuses: [], findings: [] }), locale: 'en', stateDir, poc: false } as Parameters<typeof scanProject>[0])
    await rm(stateDir, { recursive: true, force: true })
    const byFile = new Map<string, Finding[]>()
    for (const finding of report.findings as Finding[]) {
      const v = finding.verification
      if (!finding.file || !finding.line || !v || v.cls !== CLASS[cwe]) continue
      if (v.verdict === 'rejected' || v.verdict === 'hardening' || v.verdict === 'structural' || finding.severity === 'info') continue
      byFile.set(finding.file, [...(byFile.get(finding.file) ?? []), finding])
    }
    const rows = { claims: { tp: 0, fn: 0, fp: 0, tn: 0 }, confirmed: { tp: 0, fn: 0, fp: 0, tn: 0 } }
    for (const abs of files) {
      const rel = path.relative(dir, abs).split(path.sep).join('/')
      const ranges = methodRanges(await readFile(abs, 'utf8'))
      const found = byFile.get(rel) ?? []
      for (const level of ['claims', 'confirmed'] as const) {
        const hits = found.filter((finding) => level === 'claims' || finding.verification?.verdict === 'confirmed')
        const inside = (spans: Array<[number, number]>) => hits.some((finding) => spans.some(([a, b]) => finding.line! >= a && finding.line! <= b))
        const row = rows[level]
        if (ranges.bad.length) inside(ranges.bad) ? row.tp++ : row.fn++
        if (ranges.good.length) inside(ranges.good) ? row.fp++ : row.tn++
      }
    }
    for (const level of ['claims', 'confirmed'] as const) for (const k of ['tp', 'fn', 'fp', 'tn'] as const) totals[level][k] += rows[level][k]
    perCwe[cwe] = { cases: files.length, ...Object.fromEntries((['claims', 'confirmed'] as const).map((level) => [level, rates(rows[level])])) }
  }
  const result = { label: process.env.JULIET_LABEL ?? 'juliet', scanMillis: Math.round(performance.now() - started), perCwe, total: { claims: rates(totals.claims), confirmed: rates(totals.confirmed) } }
  await mkdir(path.join(process.cwd(), 'bench', 'results'), { recursive: true })
  await writeFile(path.join(process.cwd(), 'bench', 'results', `${result.label}.json`), JSON.stringify(result, null, 2))
  console.log(JSON.stringify(result.total))
  expect(Object.keys(perCwe).length).toBeGreaterThan(0)
}, 3_600_000)

function rates(r: { tp: number; fn: number; fp: number; tn: number }) {
  const tpr = r.tp + r.fn ? r.tp / (r.tp + r.fn) : 0
  const fpr = r.fp + r.tn ? r.fp / (r.fp + r.tn) : 0
  return { ...r, tpr: +tpr.toFixed(3), fpr: +fpr.toFixed(3), youden: +(tpr - fpr).toFixed(3) }
}
