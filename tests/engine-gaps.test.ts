/**
 * فجوات عامة في المحرك ظهرت في مجموعة التطوير (holdout-v1). الحالات مكتوبة من الصفر.
 */
import { describe, expect, it } from 'vitest'
import { analyzeFile } from '../src/core/analysis/semantic'
import { traceFlow } from '../src/core/analysis/taint'
import { analyzeTemplates } from '../src/core/analysis/template-flow'
import { readFileSync } from 'node:fs'

const flows = (file: string, lines: string[], cls: string) =>
  analyzeFile(file, lines.join('\n')).filter((f) => f.cls === cls && f.flow).map((f) => f.line)

describe('SQL executed from a variable built elsewhere', () => {
  it('flags execute/query/prepare of a tainted variable in py, js and go', () => {
    expect(flows('a.py', ['def find(word):', '    sql = build(word)', '    return db.execute(sql).fetchall()'], 'sqli')).toEqual([3])
    expect(flows('a.js', ['function find(word) {', '  const sql = build(word)', '  return db.prepare(sql).all()', '}'], 'sqli')).toEqual([3])
    expect(flows('a.go', ['func (r *Repo) Find(word string) error {', '\tq := build(word)', '\t_, err := r.DB.Query(q)', '\treturn err', '}'], 'sqli')).toEqual([3])
  })
  it('does not flag a constant or parameterized statement', () => {
    expect(flows('b.py', ['def all():', '    sql = "SELECT 1"', '    return db.execute(sql)'], 'sqli')).toEqual([])
    expect(flows('b.js', ['function one(id) {', "  return db.prepare('SELECT * FROM t WHERE id = ?').get(id)", '}'], 'sqli')).toEqual([])
  })
})

describe('promisified exec alias', () => {
  it('treats const sh = promisify(exec) as a command sink', () => {
    const src = ["const { exec } = require('child_process')", 'const sh = util.promisify(exec)', 'async function ping(host) {', '  const cmd = `ping -c1 ${host}`', '  return sh(cmd)', '}']
    expect(flows('p.js', src, 'command-injection')).toEqual([5])
  })
})

describe('new Function body is its last argument', () => {
  it('flags a tainted body even when the first arguments are constant names', () => {
    expect(flows('f.ts', ['export function make(body: string) {', "  return new Function('x', `return ${body}`)", '}'], 'code-injection')).toEqual([2])
    expect(flows('f.ts', ['export function make(n: string) {', "  return new Function('x', 'return x * 2')", '}'], 'code-injection')).toEqual([])
  })
})

describe('HTML built in a returned template literal', () => {
  it('flags unescaped interpolation and ignores escaped values', () => {
    expect(flows('v.ts', ['export function card(text: string) {', '  return `<section><b>${text}</b></section>`', '}'], 'xss')).toEqual([2])
    expect(flows('v.ts', ['export function card(text: string) {', '  return `<section><b>${escapeHtml(text)}</b></section>`', '}'], 'xss')).toEqual([])
  })
})

describe('inline Jinja template rendered with request data', () => {
  it('links from_string(... | safe) to render(var=tainted)', () => {
    const src = ['def banner(msg):', "    tpl = env.from_string('<div>{{ msg | safe }}</div>')", '    return tpl.render(msg=msg)']
    const out = analyzeTemplates(new Map([['ui.py', src.join('\n')]]))
    expect(out.map((f) => `${f.file}:${f.line}`)).toEqual(['ui.py:2'])
  })
})

describe('secrets', () => {
  it('detects byte-string keys with a high-entropy body', () => {
    expect(analyzeFile('k.py', "SIGNING_KEY = b'svc_sign_9f2c1d7e8a4b4c6d9e0f1a2b3c4d5e6f'").some((f) => f.cls === 'secret')).toBe(true)
    expect(analyzeFile('k.py', "CACHE_KEY = 'user_profile_v2'").some((f) => f.cls === 'secret')).toBe(false)
  })
})

describe('file sinks fed by a joined path variable', () => {
  it('follows join → variable → read in js, py and go', () => {
    expect(flows('r.js', ['app.get("/f", async (req, res) => {', '  const p = path.join(root, req.query.f)', '  res.send(await fs.readFile(p))', '})'], 'path-traversal')).toEqual([3])
    expect(flows('r.py', ['def get(name):', '    target = BASE / name', '    return target.read_text()'], 'path-traversal')).toEqual([3])
    expect(flows('r.go', ['func h(w http.ResponseWriter, r *http.Request) {', '\tp := filepath.Join("d", r.URL.Query().Get("f"))', '\tb, _ := os.ReadFile(p)', '\tw.Write(b)', '}'], 'path-traversal')).toEqual([3])
  })
})

describe('lookup in a constant map does not carry taint', () => {
  it('drops taint when the tainted value is only an index key', () => {
    const lines = ['function pick(key) {', '  const file = NAMES[key]', '  return read(file)', '}']
    expect(traceFlow(lines, 2, 'file)', 'js')).toBeNull()
    expect(traceFlow(['def pick(key):', '    file = NAMES.get(key)', '    return read(file)'], 2, 'file)', 'py')).toBeNull()
  })
})

describe('catalog command pattern covers CommandContext', () => {
  it('matches exec.CommandContext(ctx, "sh", "-c", …)', () => {
    const agent = JSON.parse(readFileSync('catalog/agents/languages/lang.go.security.json', 'utf8')) as { patterns: Array<{ regex: string; flags?: string }> }
    expect(agent.patterns.some((p) => new RegExp(p.regex, p.flags).test('\treturn exec.CommandContext(ctx, "sh", "-c", c).Output()'))).toBe(true)
  })
})

describe('reassignment kills taint only outside branches', () => {
  it('drops taint after a top-level constant reassignment', () => {
    expect(traceFlow(['function f(x) {', '  x = "42"', '  return eval(x)', '}'], 2, 'x)', 'js')).toBeNull()
  })
  it('keeps taint when the clean assignment is inside a branch', () => {
    const lines = ['def f(v):', '    if ok():', '        v = "safe"', '    return run(v)']
    expect(traceFlow(lines, 3, 'v)', 'py')).not.toBeNull()
  })
})

describe('CommonJS modules in the call graph', () => {
  it('treats exports.f as exported and resolves require() namespace calls to request data', async () => {
    const { buildFileModel } = await import('../src/core/analysis/syntax/model')
    const { analyzeReach } = await import('../src/core/analysis/callgraph')
    const texts = new Map([
      ['lib/runner.js', ["const { exec } = require('child_process')", 'exports.run = function run(arg) {', "  exec('ls ' + arg)", '}'].join('\n')],
      ['web.js', ["const runner = require('./lib/runner')", "app.get('/x', (req, res) => {", '  runner.run(req.query.p)', '})'].join('\n')]
    ])
    const models = (await Promise.all([...texts].map(([f, t]) => buildFileModel(f, t)))).filter((m) => m != null)
    expect(models.find((m) => m.file === 'lib/runner.js')?.functions.find((f) => f.name === 'run')?.exported).toBe(true)
    const semantic = [...texts].flatMap(([f, t]) => analyzeFile(f, t))
    const reach = analyzeReach(models, semantic, texts)
    expect([...reach.values()].some((r) => r.origin === 'request')).toBe(true)
  })
})
