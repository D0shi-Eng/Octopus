/** بوابات التحقق، المحلل الدلالي، تتبع التدفق، والمدقق النموذجي: لا تأكيد بلا دليل من نوعه. */
import { cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { familyOf, isTestOrFixturePath, stripComments } from '@core/analysis/lexer'
import { analyzeFile, looksLikeSecret } from '@core/analysis/semantic'
import { traceFlow } from '@core/analysis/taint'
import type { Finding } from '@core/domain/finding'
import { verifyFindings } from '@core/verify/pipeline'
import { parseVote, quoteNear } from '@core/verify/model-verifier'
import { loadCatalog } from '@core/agents/load-catalog'
import { scanProject } from '@core/orchestrator/scan'
import { projectStateDir } from '@core/state/paths'

const roots: string[] = []
afterEach(async () => {
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })))
})

function finding(partial: Partial<Finding>): Finding {
  return {
    id: partial.id ?? `f_${Math.random().toString(36).slice(2, 8)}`,
    agentId: partial.agentId ?? 'core.test',
    ruleId: partial.ruleId ?? 'js-eval',
    severity: partial.severity ?? 'high',
    title: 'title',
    explanation: 'explanation',
    suggestion: 'suggestion',
    file: partial.file,
    line: partial.line,
    confidence: partial.confidence ?? 'high',
    fingerprint: partial.fingerprint ?? Math.random().toString(36)
  }
}

describe('المحلل المعجمي', () => {
  it('يزيل التعليقات ويبقي النصوص وترقيم الأسطر', () => {
    const lines = stripComments('a = "x // not comment"\n// eval(x)\nb() /* eval(y) */ + 1', 'js')
    expect(lines).toHaveLength(3)
    expect(lines[0]).toContain('"x // not comment"')
    expect(lines[1].trim()).toBe('')
    expect(lines[2]).not.toContain('eval')
    expect(stripComments('x = 1  # eval(y)\ns = "#keep"', 'py')[1]).toContain('#keep')
  })

  it('يتعرّف على مسارات الاختبار واللغات', () => {
    expect(isTestOrFixturePath('test/a.js')).toBe(true)
    expect(isTestOrFixturePath('src/a.spec.ts')).toBe(true)
    expect(isTestOrFixturePath('app/views.py')).toBe(false)
    expect(familyOf('Dockerfile')).toBe('docker')
    expect(familyOf('.env')).toBe('env')
  })
})

describe('تتبع التدفق', () => {
  it('يتتبع وسيط الدالة إلى المصرف عبر متغير وسيط', () => {
    const code = ['function find(id) {', '  const where = "id = " + id', '  return db.query("SELECT * FROM t WHERE " + where)', '}']
    const flow = traceFlow(code, 2, '"SELECT * FROM t WHERE " + where', 'js')
    expect(flow?.map((step) => step.kind)).toEqual(['source', 'propagation', 'sink'])
  })

  it('يتتبع قيمة طلب في Go', () => {
    const code = ['func h(w http.ResponseWriter, r *http.Request) {', '  id := r.URL.Query().Get("id")', '  db.Query("SELECT 1 WHERE id=" + id)', '}']
    expect(traceFlow(code, 2, '"SELECT 1 WHERE id=" + id', 'go')?.[0].kind).toBe('source')
  })

  it('لا يخترع مساراً لثابت', () => {
    const code = ['function f() {', '  const sql = "SELECT 1"', '  return db.query(sql)', '}']
    expect(traceFlow(code, 2, 'sql)', 'js')).toBeNull()
  })
})

describe('المحلل الدلالي', () => {
  it('لا يبلّغ عن eval داخل تعليق', () => {
    expect(analyzeFile('a.js', '// eval(userInput)\nconst x = 1\n')).toEqual([])
  })

  it('يميز السر الحقيقي من القيمة البديلة', () => {
    expect(looksLikeSecret('sk-live-EXAMPLEKEY123456')).toBe(true)
    expect(looksLikeSecret('changeme')).toBe(false)
    expect(looksLikeSecret('your-api-key')).toBe(false)
    const found = analyzeFile('src/config.js', 'export const apiKey = "sk-live-EXAMPLEKEY123456"\nexport const k = process.env.API_KEY\n')
    expect(found.map((item) => [item.cls, item.line])).toEqual([['secret', 1]])
  })

  it('يجد الحقن مع تدفق في بايثون ولا يجده في الاستعلام المعامل', () => {
    const vuln = analyzeFile('v.py', 'def f(conn, uid):\n    return conn.execute(f"SELECT * FROM u WHERE id = {uid}")\n')
    expect(vuln[0]?.cls).toBe('sqli')
    expect(vuln[0]?.flow).not.toBeNull()
    expect(analyzeFile('s.py', 'def f(conn, uid):\n    return conn.execute("SELECT * FROM u WHERE id = ?", (uid,))\n')).toEqual([])
  })
})

describe('بوابات التحقق', () => {
  const texts = new Map<string, string>([
    ['src/a.js', 'export function run(code) {\n  return eval(code)\n}\n// eval(comment)\n'],
    ['test/a.test.js', 'export function run(code) {\n  return eval(code)\n}\n'],
    ['src/h.js', 'export const agent = new https.Agent({ rejectUnauthorized: false })\n']
  ])

  it('C1: محرك واحد لا يكفي للتأكيد مهما كانت ثقته', () => {
    const out = verifyFindings({ findings: [finding({ file: 'src/a.js', line: 2, confidence: 'high' })], semantic: [], texts })
    expect(out.kept[0].verification?.verdict).toBe('needs_validation')
    expect(out.summary.confirmed).toBe(0)
  })

  it('تأكيد الحقن يحتاج شاهدين مستقلين ومسار تدفق', () => {
    const semantic = analyzeFile('src/a.js', texts.get('src/a.js')!)
    const out = verifyFindings({ findings: [finding({ file: 'src/a.js', line: 2 })], semantic, texts })
    const check = out.kept[0].verification!
    expect(check.verdict).toBe('confirmed')
    expect(check.engines).toEqual(expect.arrayContaining(['catalog', 'semantic']))
    expect(check.gates.flow.status).toBe('pass')
    expect(check.gates.execution.status).toBe('not_run')
  })

  it('يرفض نتيجة على سطر تعليق ولا يعدّها', () => {
    const out = verifyFindings({ findings: [finding({ file: 'src/a.js', line: 4 })], semantic: [], texts })
    expect(out.kept).toHaveLength(0)
    expect(out.rejected[0].verification?.gates.source.status).toBe('fail')
  })

  it('يرفض سطراً غير موجود', () => {
    const out = verifyFindings({ findings: [finding({ file: 'src/a.js', line: 99 })], semantic: [], texts })
    expect(out.summary.rejected).toBe(1)
  })

  it('لا يؤكد في مسار اختبار حتى مع شاهدين', () => {
    const semantic = analyzeFile('test/a.test.js', texts.get('test/a.test.js')!)
    const out = verifyFindings({ findings: [finding({ file: 'test/a.test.js', line: 2 })], semantic, texts })
    expect(out.kept[0].verification?.verdict).toBe('needs_validation')
    expect(out.kept[0].verification?.context).toBe('test')
  })

  it('فئة حرفية تُؤكد بشاهدين بلا مسار تدفق', () => {
    const semantic = analyzeFile('src/h.js', texts.get('src/h.js')!)
    const out = verifyFindings({ findings: [finding({ file: 'src/h.js', line: 1, ruleId: 'tls-disable' })], semantic, texts })
    expect(out.kept[0].verification?.verdict).toBe('confirmed')
    expect(out.kept[0].verification?.gates.flow.status).toBe('n/a')
  })

  it('C6: ثغرة اعتمادية من قاعدة بيانات موثوقة ليست «تحصيناً»', () => {
    const out = verifyFindings({ findings: [finding({ ruleId: 'npm-audit', file: 'package.json', agentId: 'deps.manifest' }), finding({ ruleId: 'npm-audit', file: 'package.json', agentId: 'deps.manifest' })], semantic: [], texts })
    expect(out.kept).toHaveLength(2)
    expect(out.kept.every((item) => item.verification?.verdict === 'confirmed' && item.verification.cls === 'vulnerable-dependency')).toBe(true)
  })

  it('ملاحظات المشروع تبقى تحصيناً', () => {
    const out = verifyFindings({ findings: [finding({ ruleId: 'no-tests', severity: 'low' })], semantic: [], texts })
    expect(out.kept[0].verification?.verdict).toBe('hardening')
  })
})

describe('المدقق النموذجي المعاكس', () => {
  const text = 'function f(x) {\n  return eval(x)\n}\n'
  it('يقبل الصوت فقط مع اقتباس حرفي قرب السطر', () => {
    expect(quoteNear(text, 2, 'return eval(x)')).toBe(true)
    expect(quoteNear(text, 2, 'eval(userInput)')).toBe(false)
    const candidate = { file: 'a.js', line: 2, cls: 'code-injection' }
    expect(parseVote(candidate, text, '{"verdict":"supported","sink_quote":"return eval(x)","reason":"x is a parameter"}')?.verdict).toBe('supported')
    expect(parseVote(candidate, text, '{"verdict":"supported","sink_quote":"exec(payload)","reason":"made up"}')).toBeNull()
    expect(parseVote(candidate, text, 'no json')).toBeNull()
  })

  it('صوت المدقق يُحسب شاهداً ثانياً للمحرك غير النموذجي فقط', () => {
    const texts = new Map([['a.js', text]])
    const votes = [{ file: 'a.js', line: 2, cls: 'code-injection', verdict: 'supported' as const, reason: 'r' }]
    const fromModel = verifyFindings({ findings: [finding({ id: 'm_1', file: 'a.js', line: 2, confidence: 'low' })], semantic: [], texts, modelVotes: votes })
    expect(fromModel.kept[0].verification?.verdict).toBe('needs_validation')
  })
})

describe('C5: الفحص لا يكتب داخل المستودع', () => {
  it('يكتب الذاكرة وسجل التدقيق في مجلد الحالة فقط', async () => {
    const root = await mkdtemp(path.join(tmpdir(), 'oct-state-'))
    roots.push(root)
    await cp(path.join(process.cwd(), 'examples', 'vulnerable-shop'), root, { recursive: true })
    const { agents } = await loadCatalog(path.join(process.cwd(), 'catalog', 'agents'))
    const report = await scanProject({ root, catalog: agents, provider: null, external: async () => ({ statuses: [], findings: [] }) })
    expect(existsSync(path.join(root, '.octopus'))).toBe(false)
    expect(existsSync(path.join(projectStateDir(root), 'memory.json'))).toBe(true)
    expect(report.verdicts?.confirmed).toBeGreaterThan(0)
    expect(report.coverage.scanners.find((item) => item.id === 'security-audit')?.state).toBe('ran')
    // كل مؤكد يحمل شاهدين على الأقل.
    expect(report.findings.filter((item) => item.verification?.verdict === 'confirmed').every((item) => item.verification!.engines.length >= 2)).toBe(true)
    const metadata = JSON.parse(await readFile(path.join(projectStateDir(root), 'security-audit', 'run-metadata.json'), 'utf8')) as { engines_run: string[]; roles?: unknown }
    expect(metadata.roles).toBeUndefined()
    expect(metadata.engines_run).toEqual(expect.arrayContaining(['catalog', 'semantic']))
  })

  it('تعليق eval في مشروع سليم لا يصبح نتيجة مؤكدة (كان إيجابياً كاذباً مؤكداً قبل الإصلاح)', async () => {
    const root = await mkdtemp(path.join(tmpdir(), 'oct-clean-'))
    roots.push(root)
    await writeFile(path.join(root, 'index.js'), '// Never call eval( on user input.\nexport const ok = 1\n')
    const { agents } = await loadCatalog(path.join(process.cwd(), 'catalog', 'agents'))
    const report = await scanProject({ root, catalog: agents, provider: null, external: async () => ({ statuses: [], findings: [] }) })
    expect(report.findings.some((item) => item.verification?.verdict === 'confirmed')).toBe(false)
    expect(report.findings.some((item) => item.file === 'index.js' && item.line === 1)).toBe(false)
  })
})

describe('الأداء', () => {
  it('المحلل الدلالي يمر على 6000 سطر في أقل من ثانيتين', () => {
    const chunk = 'export function f(a) {\n  const q = "SELECT * FROM t WHERE id = " + a\n  return db.query(q)\n}\n// eval(x) in a comment\n'
    const text = chunk.repeat(1200)
    const started = performance.now()
    const found = analyzeFile('big.js', text)
    const elapsed = performance.now() - started
    expect(found.length).toBe(1200)
    expect(elapsed).toBeLessThan(2000)
  })
})
