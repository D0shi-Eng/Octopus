/**
 * جذور انخفاض Recall في القياس الأعمى (0.714):
 * 1) التحويل الرقمي لا يُعامل كمعقِّم فيُؤكَّد حقن كود كاذب.
 * 2) قالب يعرض متغيراً بلا تهريب (`| safe`) لا يُربط بقيمة الطلب الممررة من ملف آخر.
 * 3) مصارف XSS والمسارات الشائعة غائبة عن أنماط الكتالوج فلا يوجد شاهد ثانٍ.
 * الحالات هنا مكتوبة من الصفر وليست نسخاً من المجموعة العمياء.
 */

import { describe, expect, it } from 'vitest'
import { traceFlow } from '../src/core/analysis/taint'
import { analyzeTemplates } from '../src/core/analysis/template-flow'
import { readFileSync } from 'node:fs'

/** يُختبر الكتالوج المولَّد كما يُشحن، لا البذرة. */
const shipped = (id: string) => {
  const agent = JSON.parse(readFileSync(`catalog/agents/security/sec.topic.${id}.json`, 'utf8')) as { patterns: Array<{ regex: string; flags?: string }> }
  return new RegExp(agent.patterns[0].regex, agent.patterns[0].flags)
}

describe('numeric conversion sanitizes taint', () => {
  it('drops taint after float()/int() in Python', () => {
    const lines = ['def area(raw):', '    size = float(raw)', '    return eval("size * size", {"__builtins__": {}}, {"size": size})']
    expect(traceFlow(lines, 2, 'size * size", {"__builtins__": {}}, {"size": size})', 'py')).toBeNull()
  })
  it('drops taint after Number()/parseInt() in JS and strconv in Go', () => {
    expect(traceFlow(['function f(q) {', '  const n = Number(q)', '  eval(n)', '}'], 2, 'n)', 'js')).toBeNull()
    expect(traceFlow(['function f(q) {', '  const n = parseInt(q, 10)', '  eval(n)', '}'], 2, 'n)', 'js')).toBeNull()
    expect(traceFlow(['func f(q string) {', '\tn, _ := strconv.Atoi(q)', '\trun(n)', '}'], 2, 'n)', 'go')).toBeNull()
  })
  it('keeps taint when the conversion is only part of the expression', () => {
    const lines = ['def f(raw):', '    expr = raw + str(float(1))', '    eval(expr)']
    expect(traceFlow(lines, 2, 'expr)', 'py')).not.toBeNull()
  })
})

describe('template flow across files', () => {
  const view = [
    'from flask import render_template, request',
    '@app.get("/note")',
    'def note():',
    '    return render_template("note.html", body=request.args.get("b"),',
    '                           heading="fixed")'
  ].join('\n')
  const tpl = ['<h1>{{ heading }}</h1>', '<p>{{ body|safe }}</p>', '<p>{{ heading | safe }}</p>'].join('\n')

  it('flags an unescaped template variable bound to request data', () => {
    const out = analyzeTemplates(new Map([['web/views.py', view], ['web/templates/note.html', tpl]]))
    expect(out).toHaveLength(1)
    expect(out[0]).toMatchObject({ file: 'web/templates/note.html', line: 2, cls: 'xss' })
    expect(out[0].flow?.[0]).toMatchObject({ kind: 'source' })
  })
  it('ignores escaped output and constant bindings', () => {
    const safeTpl = '<p>{{ body }}</p>'
    expect(analyzeTemplates(new Map([['views.py', view], ['templates/note.html', safeTpl]]))).toHaveLength(0)
  })
  it('handles Express res.render with EJS raw output', () => {
    const route = ["app.get('/c', (req, res) => {", "  res.render('card', { msg: req.query.m, title: 'x' })", '})'].join('\n')
    const ejs = '<h2><%= title %></h2>\n<div><%- msg %></div>'
    const out = analyzeTemplates(new Map([['server.js', route], ['views/card.ejs', ejs]]))
    expect(out.map((f) => `${f.file}:${f.line}`)).toEqual(['views/card.ejs:2'])
  })
})

describe('catalog sink coverage (second engine)', () => {
  const xss = shipped('xss')
  const path = shipped('path-traversal')
  it('covers HTML template literals sent in responses and raw template output', () => {
    expect(xss.test('res.send(`<p>${req.query.q}</p>`)')).toBe(true)
    expect(xss.test('{{ value|safe }}')).toBe(true)
    expect(xss.test('<%- body %>')).toBe(true)
    expect(xss.test('res.send(`plain ${x}`)')).toBe(false)
  })
  it('covers joined filesystem paths in Go, Python and Node', () => {
    expect(path.test('os.ReadFile(filepath.Join(dir, name))')).toBe(true)
    expect(path.test('return (BASE / name).read_text()')).toBe(true)
    expect(path.test('open(os.path.join(root, name))')).toBe(true)
    expect(path.test('fs.readFileSync(path.join(dir, file))')).toBe(true)
    expect(path.test('os.ReadFile("static.txt")')).toBe(false)
  })
})

describe('constant evaluated code', () => {
  it('does not trace a flow when eval runs a fixed string and data arrives only as locals', async () => {
    const { analyzeFile } = await import('../src/core/analysis/semantic')
    const text = ['def grow(n):', "    return eval('n + 1', {'__builtins__': {}}, {'n': n})", 'def run(code):', '    return eval(code)'].join('\n')
    const hits = analyzeFile('m.py', text).filter((f) => f.cls === 'code-injection')
    expect(hits.map((f) => f.line)).toEqual([4])
  })
})

describe('blackboard keeps distinct classes on one line', () => {
  it('does not let one rule hide a different vulnerability class at the same spot', async () => {
    const { Blackboard } = await import('../src/core/memory/blackboard')
    const base = { agentId: 'a', severity: 'info' as const, title: 't', explanation: 'e', suggestion: 's', file: 'h.go', line: 3, confidence: 'low' as const, snippet: 'fmt.Fprintf(w, "<b>%s</b>", v)' }
    const board = new Blackboard((f) => f.ruleId)
    expect(board.addFinding({ ...base, id: '1', ruleId: 'sec.topic.format-string', fingerprint: 'x1' })).toBe(true)
    expect(board.addFinding({ ...base, id: '2', ruleId: 'sec.topic.xss', fingerprint: 'x2' })).toBe(true)
    expect(board.addFinding({ ...base, id: '3', ruleId: 'sec.topic.xss', fingerprint: 'x3' })).toBe(false)
  })
})
