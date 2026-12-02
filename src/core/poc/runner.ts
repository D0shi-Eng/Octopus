/**
 * البوابة 4: يختار المصارف القابلة للإثبات، ويكتب حزمة إثبات لكل لغة، ويشغّلها في حاوية
 * بلا شبكة على نسخة مؤقتة من المشروع. أي فشل في التشغيل يبقى «لم يُنفَّذ» ولا يصير تأكيداً.
 */

import { randomBytes } from 'node:crypto'
import { lstatSync } from 'node:fs'
import { cp, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import type { Finding } from '../domain/finding'
import type { FileModel } from '../analysis/syntax/model'
import type { ExecutionEvidence } from '../verify/pipeline'
import { dockerBinary, dockerEnv, dockerReady, IMAGES, sandboxArgs } from '../sandbox/docker'
import { spawnCaptured } from '../tools/spawn-file'
import { jsHarness } from './harness-js'
import { pyHarness } from './harness-py'
import type { PocCase, PocResult } from './types'

const SUPPORTED = new Set(['code-injection', 'sqli', 'xss', 'path-traversal', 'command-injection', 'deserialization'])

/** يبني حالات الإثبات من النتائج التي مرّت بالبوابتين 1 و2. */
export function pocCases(findings: Finding[], models: FileModel[], texts: Map<string, string>): PocCase[] {
  const byFile = new Map(models.map((model) => [model.file, model]))
  const cases: PocCase[] = []
  for (const finding of findings) {
    const check = finding.verification
    if (!check || !finding.file || !finding.line || check.context === 'test') continue
    if (!SUPPORTED.has(check.cls) || check.gates.flow.status !== 'pass') continue
    const model = byFile.get(finding.file)
    if (!model || (model.lang !== 'javascript' && model.lang !== 'typescript' && model.lang !== 'python')) continue
    const fn = model.functions
      .filter((item) => item.startLine <= finding.line! && item.endLine >= finding.line!)
      .sort((a, b) => (a.endLine - a.startLine) - (b.endLine - b.startLine))[0]
    if (!fn || !fn.exported) continue
    // الوسيط المصدر: أول خطوة في هذا الملف داخل الدالة.
    const local = check.flow?.find((step) => (step.file ?? finding.file) === finding.file && step.kind === 'source' && fn.params.includes(step.name))
      ?? check.flow?.find((step) => fn.params.includes(step.name))
    const index = local ? fn.params.indexOf(local.name) : -1
    if (index < 0) continue
    const sinkText = texts.get(finding.file)?.split('\n')[finding.line - 1] ?? ''
    const tables = [...sinkText.matchAll(/\b(?:FROM|INTO|UPDATE|JOIN)\s+([A-Za-z_]\w*)/gi)].map((m) => m[1])
    cases.push({ key: `${finding.file}:${finding.line}:${check.cls}`, file: finding.file, fn: fn.name, params: fn.params, index, cls: check.cls, sinkText, tables })
  }
  return cases.slice(0, 20)
}

/**
 * يقبل فقط أسطراً تبدأ بالمفتاح العشوائي لهذا التشغيل، وبتسلسل صارم: begin لكل حالة مطلوبة مرة واحدة،
 * ثم نتيجة واحدة لها، ثم done بعدد الحالات. أي سجل زائد أو مكرر أو خارج الترتيب (مثل نتيجة تطبعها
 * شيفرة الهدف قبل نتيجة الحزمة) يحجب الحالات؛ وغياب done يعني تشغيلاً ناقصاً فلا نتيجة تُعتمد.
 */
export function parsePocOutput(output: string, nonce: string, keys: Set<string>): PocResult[] {
  if (!nonce) return []
  const prefix = `OCTOPUS_POC ${nonce} `
  const records: Array<Record<string, unknown>> = []
  for (const raw of output.split('\n')) {
    const line = raw.replace(/\r$/, '')
    if (!line.startsWith(prefix)) continue
    try {
      records.push(JSON.parse(line.slice(prefix.length)) as Record<string, unknown>)
    } catch {
      records.push({})
    }
  }
  const sequence = readSequence(records, keys)
  if ('rows' in sequence) return sequence.rows
  const affected = sequence.begun.length ? sequence.begun : [...keys]
  return affected.map((key) => ({ key, status: 'blocked' as const, detail: sequence.reason }))
}

const FORGED = 'proof record sequence invalid (possible forgery)'

function readSequence(records: Array<Record<string, unknown>>, keys: Set<string>): { rows: PocResult[] } | { begun: string[]; reason: string } {
  const rows: PocResult[] = []
  const begun: string[] = []
  let open: string | null = null
  for (const [index, record] of records.entries()) {
    if (typeof record.begin === 'string') {
      if (open !== null || !keys.has(record.begin) || begun.includes(record.begin)) return { begun, reason: FORGED }
      begun.push(record.begin)
      open = record.begin
    } else if (typeof record.done === 'number') {
      if (open !== null || record.done !== begun.length || index !== records.length - 1) return { begun, reason: FORGED }
      if (begun.length !== keys.size) return { begun, reason: 'proof run did not cover every requested case' }
      return { rows }
    } else if (typeof record.key === 'string' && ['pass', 'fail', 'blocked'].includes(String(record.status))) {
      if (record.key !== open) return { begun, reason: FORGED }
      rows.push({ key: record.key, status: record.status as PocResult['status'], detail: String(record.detail ?? '') })
      open = null
    } else return { begun, reason: FORGED }
  }
  return records.length === 0 ? { rows: [] } : { begun, reason: 'proof run ended without completion record' }
}

/** لا تُنسخ الروابط الرمزية: قد تشير خارج النسخة المؤقتة فيكتب المضيف عبرها. */
function copyable(source: string): boolean {
  if (['.git', '.octopus', '.octopus-poc', 'node_modules'].includes(path.basename(source))) return false
  try {
    return !lstatSync(source).isSymbolicLink()
  } catch {
    return false
  }
}

export async function runPoc(root: string, cases: PocCase[], timeoutMs: number): Promise<{ evidence: Map<string, ExecutionEvidence>; note: string }> {
  const evidence = new Map<string, ExecutionEvidence>()
  if (cases.length === 0) return { evidence, note: 'No candidate qualified for a proof test.' }
  const bin = dockerBinary()
  if (!bin || !(await dockerReady(bin))) return { evidence, note: 'Docker is not available; gate 4 was not run.' }
  const work = await mkdtemp(path.join(tmpdir(), 'octopus-poc-'))
  try {
    await cp(root, work, { recursive: true, filter: copyable })
    await mkdir(path.join(work, '.octopus-poc'), { recursive: true })
    const groups: Array<{ cases: PocCase[]; file: string; image: string; command: string[] }> = [
      { cases: cases.filter((c) => !c.file.endsWith('.py')), file: 'harness.mjs', image: IMAGES.node, command: ['node', '/work/.octopus-poc/harness.mjs'] },
      { cases: cases.filter((c) => c.file.endsWith('.py')), file: 'harness.py', image: IMAGES.python3, command: ['python3', '/work/.octopus-poc/harness.py'] }
    ]
    let ran = 0
    for (const group of groups) {
      if (group.cases.length === 0) continue
      // wx: يفشل إن وُجد الملف مسبقاً بدل أن يتبع رابطاً.
      await writeFile(path.join(work, '.octopus-poc', group.file), group.file.endsWith('.py') ? pyHarness(group.cases) : jsHarness(group.cases), { flag: 'wx' })
      const [command, ...args] = group.command
      const nonce = randomBytes(16).toString('hex')
      const name = `octopus-poc-${nonce.slice(0, 12)}`
      const result = await spawnCaptured(bin, sandboxArgs(group.image, work, command, args, { name, env: { OCTOPUS_POC_NONCE: nonce }, readOnlyWork: true }), { timeoutMs, env: dockerEnv(bin) })
      // قتل عميل docker لا يوقف الحاوية؛ الإزالة القسرية صريحة عند المهلة.
      if (result.timedOut) await spawnCaptured(bin, ['rm', '-f', name], { timeoutMs: 30_000, env: dockerEnv(bin) })
      ran++
      const rows = parsePocOutput(result.stdout, nonce, new Set(group.cases.map((c) => c.key)))
      for (const row of rows) {
        if (row.status === 'pass') evidence.set(row.key, { status: 'pass', detail: row.detail })
        else if (row.status === 'fail') evidence.set(row.key, { status: 'fail', detail: row.detail })
        else evidence.set(row.key, { status: 'not_run', detail: `Proof test blocked: ${row.detail}` })
      }
      if (result.timedOut) for (const c of group.cases) if (!evidence.has(c.key)) evidence.set(c.key, { status: 'not_run', detail: 'Proof test timed out.' })
    }
    const passed = [...evidence.values()].filter((item) => item.status === 'pass').length
    return { evidence, note: `Gate 4: ${cases.length} proof test(s) in ${ran} isolated container run(s); ${passed} reproduced.` }
  } finally {
    await rm(work, { recursive: true, force: true })
  }
}
