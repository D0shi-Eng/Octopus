/** انحدارات المراجعة المستقلة الثانية (N01–N11): كل اختبار يثبّت السيناريو الذي وصفه المدقق. */
import { describe, expect, it } from 'vitest'
import { analyzeFile } from '../src/core/analysis/semantic'
import { analyzeTemplates } from '../src/core/analysis/template-flow'
import { parsePocOutput } from '../src/core/poc/runner'
import { classOf } from '../src/core/verify/classify'
import type { Finding } from '../src/core/domain/finding'

const flows = (file: string, text: string) => analyzeFile(file, text).filter((item) => item.flow).map((item) => item.cls)

describe('taint regressions', () => {
  it('N01: self-dependent reassignment keeps taint', () => {
    expect(flows('a.py', 'def f(v):\n    v = v.strip()\n    eval(v)\n')).toContain('code-injection')
  })
  it('N02: numeric conversion inside a branch does not kill taint', () => {
    expect(flows('a.py', 'def f(v, clean):\n    if clean:\n        v = int(v)\n    eval(v)\n')).toContain('code-injection')
    expect(flows('a.py', 'def f(v):\n    v = int(v)\n    eval(v)\n')).toEqual([])
  })
  it('N03: a lookup with a tainted default carries taint', () => {
    expect(flows('a.py', 'DEFAULTS = {}\ndef f(v):\n    expr = DEFAULTS.get("missing", v)\n    eval(expr)\n')).toContain('code-injection')
  })
  it('N04: a SQL escaper is not an HTML sanitizer', () => {
    expect(flows('a.js', 'export function card(v) {\n  return `<div>${escapeSql(v)}</div>`\n}\n')).toContain('xss')
    expect(flows('a.js', 'export function card(v) {\n  return `<div>${escapeHtml(v)}</div>`\n}\n')).toEqual([])
  })
  it('N07: promisified execFile is not shell execution', () => {
    expect(flows('a.js', "const run = promisify(execFile)\nexport async function f(v) {\n  await run('/bin/echo', [v])\n}\n")).not.toContain('command-injection')
  })
})

describe('templates', () => {
  const view = (expr: string) => `from flask import request, render_template\n@app.route('/c')\ndef card():\n    return render_template('card.html', body=${expr})\n`
  it('N05: HTML-escaped bindings do not flow into raw output', () => {
    const tainted = analyzeTemplates(new Map([['views.py', view('request.args.get("q")')], ['templates/card.html', '{{ body|safe }}']]))
    expect(tainted.length).toBe(1)
    expect(tainted[0].flow?.[0].file).toBe('views.py')
    const escaped = analyzeTemplates(new Map([['views.py', view('escape(request.args.get("q"))')], ['templates/card.html', '{{ body|safe }}']]))
    expect(escaped).toEqual([])
  })
  it('N11: same-line autoescape block is honored', () => {
    const out = analyzeTemplates(new Map([['views.py', view('request.args.get("q")')], ['templates/card.html', '{% autoescape false %}{{ body }}{% endautoescape %}']]))
    expect(out.length).toBe(1)
  })
})

describe('verification', () => {
  it('N08: a model flow class is recognized, a literal class is not', () => {
    const f = (ruleId: string) => ({ id: 'm_1', agentId: 'llm', ruleId, severity: 'high', title: '', explanation: '', suggestion: '', file: 'a.js', line: 1, confidence: 'low', fingerprint: 'x' }) as unknown as Finding
    expect(classOf(f('model.js-eval'), null)).toBe('code-injection')
    expect(classOf(f('model.npm-audit'), null)).toBe('rule:model.npm-audit')
    expect(classOf(f('model.sem.js.eval'), null)).toBe('rule:model.sem.js.eval')
  })
  it('N10: a completion record must cover every requested case', () => {
    const keys = new Set(['a', 'b'])
    const rows = parsePocOutput(['{"begin":"a"}', '{"key":"a","status":"pass","detail":"x"}', '{"done":1}'].map((r) => 'OCTOPUS_POC n ' + r).join('\n'), 'n', keys)
    expect(rows.every((row) => row.status === 'blocked')).toBe(true)
  })
})

describe('F02: Python os import placement', () => {
  it('inserts after docstring and __future__, and ignores aliased imports', async () => {
    const { applySafePatch } = await import('../src/core/fix/apply-patch')
    const patch = { kind: 'literal-to-env' as const, file: 'a.py', line: 3, envName: 'API_KEY', style: 'python' as const }
    const out = applySafePatch('"""Module."""\nfrom __future__ import annotations\nAPI_KEY = "sk_live_abcdef123456"\n', patch)
    expect(out.ok && out.text).toBe('"""Module."""\nfrom __future__ import annotations\nimport os\nAPI_KEY = os.environ["API_KEY"]\n')
    const aliased = applySafePatch('import os as operating\nAPI_KEY = "sk_live_abcdef123456"\n', { ...patch, line: 2 })
    expect(aliased.ok && aliased.text.split('\n')).toContain('import os')
  })
})

describe('V02: absence in an unread file is not a resolution', () => {
  it('keeps a catalog finding whose file was not reread', async () => {
    const { reportAfterFixVerify } = await import('../src/core/report/refresh')
    const finding = { id: 'c1', agentId: 'lang.js.security', ruleId: 'js-eval', severity: 'high', title: 't', explanation: '', suggestion: '', file: 'src/a.js', line: 2, confidence: 'high', fingerprint: 'fp' } as unknown as Finding
    const report = { findings: [finding], coverage: { agentsSkippedNoLlm: [], unscanned: [], unreadable: [], ignored: [], files: [], scanners: [], catalogSize: 1, agentsSelected: 0, agentsRan: 0, filesSeen: 1, filesRead: 1, truncated: false, binaries: 0, dependencyFiles: 0, unscannedCount: 0 } } as unknown as Parameters<typeof reportAfterFixVerify>[0]
    expect(reportAfterFixVerify(report, [], ['src/b.js']).findings.map((f) => f.recheck)).toEqual(['not-rechecked'])
    expect(reportAfterFixVerify(report, [], ['src/a.js']).findings).toEqual([])
  })
})

describe('real-project findings (POLARIS)', () => {
  it('a vendored Python standard library is a dependency, not project code', async () => {
    const { mkdtemp, mkdir, writeFile, rm } = await import('node:fs/promises')
    const { tmpdir } = await import('node:os')
    const path = await import('node:path')
    const { inventory } = await import('../src/core/tools/inventory')
    const root = await mkdtemp(path.join(tmpdir(), 'oct-vendored-'))
    const lib = path.join(root, 'runtimes', 'python', 'Lib')
    await mkdir(lib, { recursive: true })
    for (const file of ['os.py', 'site.py', 'abc.py', 'bdb.py']) await writeFile(path.join(lib, file), 'x = 1\n')
    await mkdir(path.join(root, 'lib'), { recursive: true })
    await writeFile(path.join(root, 'lib', 'helpers.py'), 'y = 2\n')
    const listed = await inventory(root)
    const zone = (rel: string) => listed.files.find((file) => file.path === rel)?.zone
    expect(zone('runtimes/python/Lib/bdb.py')).toBe('dependency')
    expect(zone('lib/helpers.py')).toBe('project')
    await rm(root, { recursive: true, force: true })
  })

  it('an environment variable name in quotes is not a secret', async () => {
    const { verifyFindings } = await import('../src/core/verify/pipeline')
    const finding = { id: 'c1', agentId: 'lang.js.security', ruleId: 'hardcoded-secret-node', severity: 'critical', title: 't', explanation: '', suggestion: '', file: 'src/e2e/suite.ts', line: 1, confidence: 'high', fingerprint: 'fp' } as unknown as Finding
    const out = verifyFindings({ findings: [finding], texts: new Map([['src/e2e/suite.ts', 'const TOKEN_ENV = "APP_CONNECTOR_TEST_TOKEN";\n']]), semantic: [] } as unknown as Parameters<typeof verifyFindings>[0])
    const all = [...out.kept, ...out.rejected]
    expect(all.every((item) => item.verification?.verdict !== 'confirmed')).toBe(true)
    expect(all.some((item) => item.verification?.gates.source.status === 'fail')).toBe(true)
  })
})

describe('CI: every local semgrep rule maps to an explicit class', () => {
  it('no offline rule falls back to an unknown class', async () => {
    const { readFileSync } = await import('node:fs')
    const ids = [...readFileSync('catalog/semgrep/offline.yml', 'utf8').matchAll(/^\s*- id:\s*(\S+)/gm)].map((m) => m[1])
    expect(ids.length).toBeGreaterThan(10)
    for (const id of ids) {
      const f = { id: 'sg', agentId: 'semgrep', ruleId: `semgrep-${id}`, severity: 'high', file: 'a.py', line: 1 } as unknown as Finding
      expect(classOf(f, null), id).not.toMatch(/^rule:/)
    }
  })
})

describe('real-project findings (Faiq)', () => {
  it('a lowercase word label is not a secret, a random key still is', async () => {
    const { looksLikeSecret } = await import('../src/core/analysis/semantic')
    expect(looksLikeSecret('private_key_block')).toBe(false)
    expect(looksLikeSecret('secret_assignment')).toBe(false)
    expect(looksLikeSecret('q8Zt2vLx9RkP4mW7')).toBe(true)
  })
})
