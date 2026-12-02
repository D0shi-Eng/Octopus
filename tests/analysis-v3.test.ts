/** 0.3.0: شجرة Tree-sitter، التدفق بين الملفات، الكاشفات البنيوية، البوابة 4، وأمان cmd.exe. */
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { buildFileModel } from '@core/analysis/syntax/model'
import { analyzeReach } from '@core/analysis/callgraph'
import { analyzeFile } from '@core/analysis/semantic'
import { blankStrings } from '@core/analysis/lexer'
import { detectArchitecture, isPhantomBody } from '@core/architecture/detectors'
import { parsePocOutput, pocCases } from '@core/poc/runner'
import { verifyFindings } from '@core/verify/pipeline'
import { cmdArgsSafe, resolveNpmShim } from '@core/cli/cmd-shim'
import { parseModelList } from '@core/cli/detect'
import { probeModels } from '@core/providers/model-probe'
import { inventory } from '@core/tools/inventory'
import type { Finding } from '@core/domain/finding'

const roots: string[] = []
afterEach(async () => {
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })))
})

async function models(files: Record<string, string>) {
  const out = []
  for (const [file, text] of Object.entries(files)) {
    const model = await buildFileModel(file, text)
    if (model) out.push(model)
  }
  return out
}

describe('Tree-sitter', () => {
  it('يستخرج الدوال والاستدعاءات والاستيرادات لـ JS وPython وGo', async () => {
    const js = await buildFileModel('src/a.js', "import { find } from './repo.js'\nexport function handler(req) {\n  return find(req.query.id)\n}\nconst helper = (x) => x\n")
    expect(js?.functions.map((fn) => [fn.name, fn.exported, fn.params])).toEqual(expect.arrayContaining([['handler', true, ['req']], ['helper', false, ['x']]]))
    expect(js?.imports[0]).toMatchObject({ local: 'find', imported: 'find', source: './repo.js' })
    expect(js?.calls.some((call) => call.callee === 'find' && call.caller === 'handler')).toBe(true)
    const py = await buildFileModel('app/x.py', 'from app.db import run\n\ndef view(q):\n    return run(q)\n\ndef _hidden():\n    pass\n')
    expect(py?.functions.map((fn) => [fn.name, fn.exported])).toEqual([['view', true], ['_hidden', false]])
    const go = await buildFileModel('main.go', 'package main\nfunc Handle(id string) { query(id) }\nfunc query(x string) {}\n')
    expect(go?.functions.map((fn) => [fn.name, fn.exported])).toEqual([['Handle', true], ['query', false]])
  })
})

describe('التدفق بين الدوال والملفات', () => {
  const files = {
    'src/routes.js': "import { findUser } from './repo.js'\nexport function handler(req, res) {\n  const id = req.query.id\n  res.send(findUser(id))\n}\nexport function health() {\n  return inner('status')\n}\nfunction inner(name) {\n  return \"SELECT v FROM s WHERE n = '\" + name + \"'\"\n}\n",
    'src/repo.js': 'export function findUser(id) {\n  return "SELECT * FROM users WHERE id = " + id\n}\n'
  }
  const texts = new Map(Object.entries(files))

  it('يربط مدخل الطلب في ملف بالمصرف في ملف آخر', async () => {
    const semantic = Object.entries(files).flatMap(([file, text]) => analyzeFile(file, text))
    const reach = analyzeReach(await models(files), semantic, texts)
    const sink = reach.get('src/repo.js:2:sqli')
    expect(sink?.origin).toBe('request')
    expect(sink?.trace[0]).toMatchObject({ file: 'src/routes.js', kind: 'source' })
  })

  // سلوك 0.3.0: لا مدخل خارجي يصل إلى المصرف، فيُرفض بالدليل ويبقى ظاهراً في قائمة المرفوض.
  it('دالة غير مصدّرة كل مستدعيها ثوابت: البوابة 2 تفشل وتُرفض بالدليل', async () => {
    const semantic = Object.entries(files).flatMap(([file, text]) => analyzeFile(file, text))
    const reach = analyzeReach(await models(files), semantic, texts)
    expect(reach.get('src/routes.js:10:sqli')?.origin).toBe('constant-only')
    const finding = { id: 'f1', agentId: 'core', ruleId: 'sql-concat', severity: 'high', title: 't', explanation: 'e', suggestion: 's', file: 'src/routes.js', line: 10, confidence: 'high', fingerprint: 'x' } as Finding
    const out = verifyFindings({ findings: [finding], semantic, texts, reach })
    expect(out.kept).toHaveLength(0)
    expect(out.rejected[0].verification?.verdict).toBe('rejected')
    expect(out.rejected[0].verification?.gates.flow.status).toBe('fail')
    expect(out.rejected[0].verification?.reason).toContain('Unreachable by untrusted input')
  })
})

describe('المصارف داخل النصوص الحرفية', () => {
  it('blankStrings يحفظ الطول ويمحو المحتوى', () => {
    const line = "if (x.includes('eval(')) y()"
    expect(blankStrings(line)).toHaveLength(line.length)
    expect(blankStrings(line)).not.toContain('eval')
  })

  it('لا ينتج المحلل الدلالي مصرفاً من نص حرفي', () => {
    expect(analyzeFile('a.js', "const hint = 'never call eval(x) here'\n")).toEqual([])
    expect(analyzeFile('a.js', "const re = 'rejectUnauthorized: false'\n")).toEqual([])
  })

  it('البوابة 1 ترفض نتيجة كتالوج مصرفها داخل نص فقط', () => {
    const texts = new Map([['a.js', "check(src.includes('eval('))\n"]])
    const finding = { id: 'f', agentId: 'core', ruleId: 'js-eval', severity: 'high', title: 't', explanation: 'e', suggestion: 's', file: 'a.js', line: 1, confidence: 'high', fingerprint: 'q' } as Finding
    const out = verifyFindings({ findings: [finding], semantic: [], texts })
    expect(out.rejected[0]?.verification?.gates.source.detail).toContain('string literal')
  })
})

describe('الكاشفات البنيوية', () => {
  it('تجد التصدير الميت والدالة الوهمية والاستيراد المكسور وربط IPC الناقص والدورة', async () => {
    const files = {
      'src/a.js': "import { b } from './b.js'\nimport { gone } from './missing.js'\nexport function a() { return b() }\nexport function unused() { return 1 }\n",
      'src/b.js': "import { a } from './a.js'\nexport function b() { return save() }\nexport function save() {\n  throw new Error('not implemented')\n}\n",
      'src/renderer.js': "ipcRenderer.invoke('scan:start')\nipcRenderer.invoke('scan:ghost')\n",
      'src/main.js': "ipcMain.handle('scan:start', () => 1)\nipcMain.handle('scan:orphan', () => 1)\n"
    }
    const issues = detectArchitecture(await models(files), new Map(Object.entries(files)), Object.keys(files))
    const kinds = issues.map((item) => `${item.kind}:${item.title}`)
    expect(kinds).toEqual(expect.arrayContaining([
      'dead-export:Unused export unused',
      'phantom-function:Phantom implementation save',
      'broken-import:Broken import ./missing.js',
      'missing-wiring:IPC channel scan:ghost has no handler',
      'missing-wiring:IPC handler scan:orphan is never called',
      'import-cycle:Import cycle'
    ]))
    expect(kinds.some((item) => item.includes('Unused export a'))).toBe(false)
  })

  it('isPhantomBody يميز الجسم الحقيقي من الفارغ', () => {
    expect(isPhantomBody('{}')).toBe(true)
    expect(isPhantomBody(':\n    pass')).toBe(true)
    expect(isPhantomBody("{ throw new Error('TODO') }")).toBe(true)
    expect(isPhantomBody('{ return a + b }')).toBe(false)
  })
})

describe('البوابة 4', () => {
  it('يقرأ ناتج الحزمة ويتجاهل الأسطر الأخرى', () => {
    const keys = new Set(['a.js:2:sqli', 'b.js:3:xss'])
    const rows = parsePocOutput('noise\nOCTOPUS_POC n1 {"begin":"a.js:2:sqli"}\nOCTOPUS_POC n1 {"key":"a.js:2:sqli","status":"pass","detail":"d"}\nOCTOPUS_POC n1 {"done":1}\n', 'n1', keys)
    expect(rows).toEqual([{ key: 'a.js:2:sqli', status: 'pass', detail: 'd' }])
  })

  it('يرفض سجلات بلا المفتاح العشوائي أو لمفاتيح غير مطلوبة، ويحجب المتعارضة', () => {
    const keys = new Set(['a.js:2:sqli'])
    expect(parsePocOutput('OCTOPUS_POC {"key":"a.js:2:sqli","status":"pass","detail":"forged"}', 'n1', keys)).toEqual([])
    // نتيجة بلا begin لمفتاح غير مطلوب: سجل مزوّر يحجب الحالات المطلوبة ولا يؤكد شيئاً.
    expect(parsePocOutput('OCTOPUS_POC n1 {"key":"other:1:xss","status":"pass","detail":"x"}', 'n1', keys).every((row) => row.status === 'blocked')).toBe(true)
    const conflict = parsePocOutput('OCTOPUS_POC n1 {"key":"a.js:2:sqli","status":"pass","detail":"x"}\nOCTOPUS_POC n1 {"key":"a.js:2:sqli","status":"fail","detail":"y"}', 'n1', keys)
    expect(conflict[0].status).toBe('blocked')
    // نتيجة يطبعها الهدف داخل الحالة قبل نتيجة الحزمة: تكرار يحجب الحالة.
    const forged = parsePocOutput(['{"begin":"a.js:2:sqli"}', '{"key":"a.js:2:sqli","status":"pass","detail":"x"}', '{"key":"a.js:2:sqli","status":"fail","detail":"y"}', '{"done":1}'].map((r) => 'OCTOPUS_POC n1 ' + r).join('\n'), 'n1', keys)
    expect(forged).toEqual([{ key: 'a.js:2:sqli', status: 'blocked', detail: 'proof record sequence invalid (possible forgery)' }])
    // تشغيل بلا done لا يُعتمد.
    const partial = parsePocOutput('OCTOPUS_POC n1 {"begin":"a.js:2:sqli"}\nOCTOPUS_POC n1 {"key":"a.js:2:sqli","status":"pass","detail":"x"}', 'n1', keys)
    expect(partial[0].status).toBe('blocked')
  })

  it('ينشئ حالة إثبات فقط لدالة مصدّرة مع وسيط معروف يصل إلى المصرف', async () => {
    const text = 'export function run(code) {\n  return eval(code)\n}\nfunction hidden(code) {\n  return eval(code)\n}\n'
    const semantic = analyzeFile('src/a.js', text)
    const texts = new Map([['src/a.js', text]])
    const findings = [2, 5].map((line) => ({ id: `f${line}`, agentId: 'core', ruleId: 'js-eval', severity: 'high', title: 't', explanation: 'e', suggestion: 's', file: 'src/a.js', line, confidence: 'high', fingerprint: `p${line}` }) as Finding)
    const out = verifyFindings({ findings, semantic, texts })
    const cases = pocCases(out.kept, await models({ 'src/a.js': text }), texts)
    expect(cases.map((item) => [item.fn, item.index, item.cls])).toEqual([['run', 0, 'code-injection']])
  })

  it('تأكيد بالتنفيذ يكفي مع مسار تدفق حتى بشاهد واحد، وفشل الإثبات لا يرفع الحكم', () => {
    const text = 'export function run(code) {\n  return eval(code)\n}\n'
    const semantic = analyzeFile('src/a.js', text)
    const texts = new Map([['src/a.js', text]])
    const passed = verifyFindings({ findings: [], semantic: [], texts, execution: new Map() })
    expect(passed.kept).toHaveLength(0)
    const sem = { id: 's', agentId: 'semantic-analyzer', ruleId: 'sem.js.eval', severity: 'high', title: 't', explanation: 'e', suggestion: 's', file: 'src/a.js', line: 2, confidence: 'medium', fingerprint: 's1' } as Finding
    const ok = verifyFindings({ findings: [sem], semantic, texts, execution: new Map([['src/a.js:2:code-injection', { status: 'pass', detail: 'marker = 42' }]]) })
    expect(ok.kept[0].verification?.verdict).toBe('confirmed')
    expect(ok.kept[0].verification?.reason).toContain('execution')
    const failed = verifyFindings({ findings: [sem], semantic, texts, execution: new Map([['src/a.js:2:code-injection', { status: 'fail', detail: 'not evaluated' }]]) })
    expect(failed.kept[0].verification?.verdict).toBe('needs_validation')
  })

  it('فشل الإثبات يغلب اتفاق محرّكين ساكنين (مراجعة Codex #5)', () => {
    const text = 'export function run(code) {\n  return eval(code)\n}\n'
    const semantic = analyzeFile('src/a.js', text)
    const texts = new Map([['src/a.js', text]])
    const base = { severity: 'high', title: 't', explanation: 'e', suggestion: 's', file: 'src/a.js', line: 2, confidence: 'high' }
    const two = [
      { ...base, id: 'c', agentId: 'core', ruleId: 'js-eval', fingerprint: 'c1' },
      { ...base, id: 's', agentId: 'semantic-analyzer', ruleId: 'sem.js.eval', fingerprint: 's1' }
    ] as Finding[]
    const fail = verifyFindings({ findings: two, semantic, texts, execution: new Map([['src/a.js:2:code-injection', { status: 'fail', detail: 'guarded' }]]) })
    expect(fail.kept.every((item) => item.verification?.verdict !== 'confirmed')).toBe(true)
  })
})

describe('المصرف في الكود مع وسائط حرفية (مراجعة Codex #7)', () => {
  it('يبقي exec.Command("sh","-c",x) في Go ويرفض eval داخل نص', () => {
    const go = 'package main\nfunc run(input string) {\n  exec.Command("sh", "-c", input).Run()\n}\n'
    expect(analyzeFile('main.go', go).some((item) => item.cls === 'command-injection')).toBe(true)
    expect(analyzeFile('src/a.js', 'const help = "use eval(code) carefully"\n').some((item) => item.cls === 'code-injection')).toBe(false)
  })
})

describe('أمان تشغيل أدوات CLI على ويندوز', () => {
  it('يرفض وسائط يفسرها cmd.exe', () => {
    expect(cmdArgsSafe(['--print', 'plain prompt'])).toBe(true)
    expect(cmdArgsSafe(['a" & calc & "b'])).toBe(false)
    expect(cmdArgsSafe(['%USERNAME%'])).toBe(false)
  })

  it('يحل shim npm إلى سكربت Node بلا cmd.exe', async () => {
    const dir = await mkdtemp(path.join(tmpdir(), 'oct-shim-'))
    roots.push(dir)
    await writeFile(path.join(dir, 'node.exe'), '')
    await writeFile(path.join(dir, 'tool.js'), '')
    await writeFile(path.join(dir, 'tool.cmd'), '@ECHO off\r\n"%_prog%"  "%dp0%\\tool.js" %*\r\n')
    expect(resolveNpmShim(path.join(dir, 'tool.cmd'), () => null)).toEqual({ command: path.join(dir, 'node.exe'), prefix: [path.join(dir, 'tool.js')] })
  })
})

describe('اكتشاف النماذج', () => {
  it('يقرأ قائمة agy models', () => {
    expect(parseModelList('Fetching available models...\ngemini-4-hydrogen-high\tGemini 4 Hydrogen (High)\ngemini-4-hydrogen-low\tGemini\n')).toEqual(['gemini-4-hydrogen-high', 'gemini-4-hydrogen-low'])
  })

  it('المزوّد المحلي يقبل ما يعلنه الخادم فقط', async () => {
    const fetchImpl = (async () => new Response(JSON.stringify({ data: [{ id: 'llama3.2:1b' }] }))) as unknown as typeof fetch
    const probe = await probeModels({ kind: 'openai-compatible', baseUrl: 'http://127.0.0.1:11434/v1', apiKey: '', listed: [], fetchImpl })
    expect(probe.accepted).toEqual(['llama3.2:1b'])
  })
})

describe('الجرد', () => {
  it('يتجاهل مخرجات البناء ويذكرها في التغطية، ويقرأ الملف المتجاهل من git', async () => {
    const root = await mkdtemp(path.join(tmpdir(), 'oct-gen-'))
    roots.push(root)
    for (const dir of ['out', 'dist', 'src']) await import('node:fs/promises').then((fs) => fs.mkdir(path.join(root, dir)))
    await writeFile(path.join(root, 'out', 'bundle.js'), 'eval(x)')
    await writeFile(path.join(root, 'src', 'app.min.js'), 'eval(x)')
    await writeFile(path.join(root, 'src', 'app.js'), 'export const a = 1')
    const listed = await inventory(root)
    expect(listed.files.map((file) => file.path)).toEqual(['src/app.js'])
    expect(listed.ignored.map((item) => item.path).sort()).toEqual(expect.arrayContaining(['out', 'src/app.min.js']))
  })
})

describe('معالجة أخطاء المزوّد', () => {
  it('خطأ المزوّد (مثل 404 لنموذج غير موجود) يعود finishReason=error ولا يُسقط الجولة', async () => {
    const { collectCompletion } = await import('@core/providers/collect')
    const failing = {
      id: 'x', labelAr: 'x', labelEn: 'x', kind: 'openai-compatible' as const, defaultModel: 'm', models: ['m'],
      // eslint-disable-next-line require-yield
      async *complete() { throw new Error('رد المزوّد 404: model not found') }
    }
    const result = await collectCompletion(failing, { model: 'm', messages: [{ role: 'user', content: 'hi' }] })
    expect(result.finishReason).toBe('error')
    expect(result.text).toContain('404')
  })
})

describe('ترتيب وسائط الأدوات وإعداد جيميناي', async () => {
  const { CLI_SPECS, deliverCliPrompt } = await import('@core/cli/specs')
  const { detectClis } = await import('@core/cli/detect')
  it('Antigravity: الموجّه يلي --print مباشرة', () => {
    const spec = CLI_SPECS.find((item) => item.id === 'antigravity')!
    const plan = deliverCliPrompt(spec, 'gemini-4-hydrogen-high', 'hello')
    expect(plan.args.slice(-2)).toEqual(['--print', 'hello'])
  })
  it('Gemini: -m ثم -p ثم الموجّه، وتُختار فقط مع إعداد مصادقة محفوظ', async () => {
    const spec = CLI_SPECS.find((item) => item.id === 'gemini')!
    expect(deliverCliPrompt(spec, 'gemini-3.5-flash-lite', 'hi').args).toEqual(['--skip-trust', '-m', 'gemini-3.5-flash-lite', '-p', 'hi'])
    expect(spec.isolatedCwd).toBe(true)
    const probe = (configured: boolean) => ({ locate: async (names: string[]) => (names.includes('gemini') ? 'gemini' : null), run: async () => ({ exitCode: 1, output: '', timedOut: false }), configured: async () => configured })
    expect((await detectClis(probe(true))).find((item) => item.id === 'gemini')?.selectable).toBe(true)
    expect((await detectClis(probe(false))).find((item) => item.id === 'gemini')?.selectable).toBe(false)
  })
})

describe('اختيار ملف قابل للتشغيل على ويندوز', async () => {
  const { runnableOnPlatform } = await import('@core/cli/system-probe')
  it('يتجاهل سكربت npm بلا امتداد ويقبل ‎.cmd', () => {
    expect(runnableOnPlatform('C:\npm\gemini', 'win32')).toBe(false)
    expect(runnableOnPlatform('C:\npm\gemini.cmd', 'win32')).toBe(true)
    expect(runnableOnPlatform('/usr/bin/gemini', 'linux')).toBe(true)
  })
})

describe('قواعد عامة من المجموعة العمياء', () => {
  it('تكتشف HTML بقالب في res.send وpathlib وos.ReadFile وfmt.Fprintf', () => {
    const has = (file: string, text: string, cls: string) => analyzeFile(file, text).some((item) => item.cls === cls)
    expect(has('r.js', 'app.get("/", (req, res) => res.send(`<div>${req.query.q}</div>`))\n', 'xss')).toBe(true)
    expect(has('s.py', 'def read(name):\n    return (BASE / name).read_bytes()\n', 'path-traversal')).toBe(true)
    expect(has('s.go', 'func f(name string) {\n\tos.ReadFile(filepath.Join("a", name))\n}\n', 'path-traversal')).toBe(true)
    expect(has('h.go', 'func h(w http.ResponseWriter, r *http.Request) {\n\tfmt.Fprintf(w, "<h1>%s</h1>", r.URL.Query().Get("n"))\n}\n', 'xss')).toBe(true)
    expect(has('r.js', 'res.send(`plain ${count}`)\n', 'xss')).toBe(false)
  })
})

describe('استيراد SARIF ومحوّل CodeQL', async () => {
  const { findingsFromSarif } = await import('@core/scanners/sarif-import')
  const { runCodeql } = await import('@core/scanners/codeql')
  const { engineOf, classOf } = await import('@core/verify/classify')
  const root = path.resolve('proj')
  const sarif = (uri: string, rule = 'js/sql-injection') => JSON.stringify({ runs: [{ tool: { driver: { name: 'CodeQL' } }, results: [{ ruleId: rule, level: 'error', message: { text: 'm' }, locations: [{ physicalLocation: { artifactLocation: { uri }, region: { startLine: 8 } } }] }] }] })
  it('يحوّل نتيجة CodeQL إلى محرك sarif وفئة sqli', () => {
    const [finding] = findingsFromSarif(sarif('src/store.js'), root, 'en')!
    expect(finding).toMatchObject({ file: 'src/store.js', line: 8, ruleId: 'sarif-js/sql-injection', severity: 'high' })
    expect(engineOf(finding)).toBe('sarif')
    expect(classOf(finding, null)).toBe('sqli')
  })
  it('يرفض مسارات خارج المشروع وJSON غير صالح', () => {
    expect(findingsFromSarif(sarif('../../etc/passwd'), root, 'en')).toEqual([])
    expect(findingsFromSarif('not json', root, 'en')).toBeNull()
  })
  it('لا يشغّل CodeQL دون إقرار الرخصة', async () => {
    let asked = false
    const out = await runCodeql(root, 1000, 'en', false, async () => { asked = true; return true })
    expect(out.status.state).toBe('skipped')
    expect(out.status.detail).toContain('open-source')
    expect(asked).toBe(false)
  })
})

describe('حزم الإثبات لا تكسر حزمة العملية الرئيسية', () => {
  it('لا سطر يبدأ بـ import داخل قوالب الحزم (electron-vite يحقن الرقع بعده)', async () => {
    const { readFile } = await import('node:fs/promises')
    for (const file of ['src/core/poc/harness-js.ts', 'src/core/poc/harness-py.ts']) {
      const lines = (await readFile(file, 'utf8')).split(/\r?\n/).filter((line) => /^import\s/.test(line))
      expect(lines.every((line) => line.startsWith('import type '))).toBe(true)
    }
  })
})

describe('مستخدم الحاوية', async () => {
  const { containerUser } = await import('@core/sandbox/docker')
  it('يطابق مستخدم المضيف على لينكس ويثبت 1000 على ويندوز أو للجذر', () => {
    expect(containerUser('linux', 1001, 127)).toBe('1001:127')
    expect(containerUser('linux', 0, 0)).toBe('1000:1000')
    expect(containerUser('win32', 1001, 127)).toBe('1000:1000')
  })
})
