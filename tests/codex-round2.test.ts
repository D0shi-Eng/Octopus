import { describe, expect, it } from 'vitest'
import { analyzeFile } from '../src/core/analysis/semantic'

// مراجعة Codex المستقلة الثانية لجولة التدفق (12 بنداً): كل حالة ثغرة حقيقية يجب ألا تُفقد.
const flows = (file: string, code: string, cls: string) => analyzeFile(file, code).filter((item) => item.cls === cls && item.flow).map((item) => item.line)
const servlet = (body: string[]) => ['class T {', '  void doGet(HttpServletRequest request, HttpServletResponse response) throws Exception {', '    String p = request.getParameter("p");', ...body, '  }', ...EXTRA.splice(0), '}'].join('\n')
const EXTRA: string[] = []

describe('Codex round 2: no real vulnerability is lost', () => {
  it('1. a summary keeps every contributing parameter', () => {
    EXTRA.push('  String pick(String a, String b) { if (a.isEmpty()) { return b; } return a; }')
    expect(flows('T.java', servlet(['    String q = pick("x", p);', '    response.getWriter().print(q);']), 'xss')).toContain(5)
  })
  it('2. an inline early return counts', () => {
    EXTRA.push('  String clean(String v) {', '    if (v.length() > 3) return v;', '    return "safe";', '  }')
    expect(flows('T.java', servlet(['    String q = clean(p);', '    response.getWriter().print(q);']), 'xss')).toContain(5)
  })
  it('3. a same-name method in another class is ambiguous, not clean', () => {
    const code = ['class Safe {', '  String clean(String v) {', '    return "safe";', '  }', '}', 'class Dirty {', '  String clean(String v) { return v; }', '}', 'class T {', '  void doGet(HttpServletRequest request, HttpServletResponse response) throws Exception {', '    String p = request.getParameter("p");', '    String q = new Dirty().clean(p);', '    response.getWriter().print(q);', '  }', '}'].join('\n')
    expect(flows('T.java', code, 'xss')).toContain(13)
  })
  it('4. Python bound methods account for self', () => {
    const code = ['from flask import Response', 'class H:', '    def clean(self, v):', '        return v', '    def run(self, form):', '        q = self.clean(form["v"])', '        return Response(q, mimetype="text/html")'].join('\n')
    expect(flows('h.py', code, 'xss')).toContain(7)
  })
  it('5. an alias mutation is seen through the original container', () => {
    expect(flows('T.java', servlet(['    java.util.HashMap<String, String> a = new java.util.HashMap<String, String>();', '    a.put("k", "safe");', '    java.util.HashMap<String, String> b = a;', '    b.put("k", p);', '    String q = a.get("k");', '    response.getWriter().print(q);']), 'xss')).toContain(9)
  })
  it('6. a clean overwrite inside a condition does not clean the slot', () => {
    expect(flows('T.java', servlet(['    java.util.HashMap<String, String> m = new java.util.HashMap<String, String>();', '    m.put("k", p);', '    if (p.length() > 5) {', '      m.put("k", "safe");', '    }', '    String q = m.get("k");', '    response.getWriter().print(q);']), 'xss')).toContain(10)
  })
  it('7. JavaScript pop ignores its argument and removes the last element', () => {
    const code = ["app.get('/', (req, res) => {", '  const xs = []', '  xs.push(req.query.p)', '  xs.push("safe")', '  xs.pop(0)', '  const q = xs[0]', '  res.send(q)', '})'].join('\n')
    expect(flows('a.js', code, 'xss')).toContain(7)
  })
  it('8. floating-point division is not integer division', () => {
    expect(flows('T.java', servlet(['    String q = p;', '    if (1.0 / 2.0 == 0) q = "safe";', '    response.getWriter().print(q);']), 'xss')).toContain(6)
  })
  it('9. nesting comes from braces, not indentation', () => {
    expect(flows('T.java', servlet(['    String q = p;', '    if (p.length() > 5) {', '    if (1 == 1) q = "safe";', '    }', '    response.getWriter().print(q);']), 'xss')).toContain(8)
  })
  it('10a. a Content-Type set only in a dead or conditional branch does not hide XSS', () => {
    const code = ["app.get('/', (req, res) => {", '  const q = req.query.p', '  if (false) {', "    res.type('text/plain')", '  }', '  res.send(q)', '})'].join('\n')
    expect(flows('a.js', code, 'xss')).toContain(6)
  })
  it('10b. the last declaration on a line wins, and another receiver does not count', () => {
    expect(flows('T.java', servlet(['    response.setContentType("text/plain"); response.setContentType("text/html");', '    response.getWriter().print(p);']), 'xss')).toContain(5)
    expect(flows('T.java', servlet(['    other.setContentType("text/plain");', '    response.getWriter().print(p);']), 'xss')).toContain(5)
  })
  it('11. Java SQL on a statement with any variable name', () => {
    expect(flows('T.java', servlet(['    java.sql.Statement s = connection.createStatement();', '    s.execute(p);']), 'sqli')).toContain(5)
  })
  it('12. a local exec bound to something else is not a command sink', () => {
    const code = ["import cp from 'child_process'", 'export function run(p) {', '  const exec = RegExp.prototype.exec.bind(/x/)', '  exec(p)', '}'].join('\n')
    expect(flows('r.js', code, 'command-injection')).toEqual([])
  })
})

describe('function boundaries', () => {
  it('a JS if block is not a function head (older bug found while fixing item 10)', async () => {
    const { enclosingFunction } = await import('../src/core/analysis/taint')
    const code = ["app.get('/', (req, res) => {", '  const q = req.query.p', '  if (q) {', '    res.send(q)', '  }', '})']
    expect(enclosingFunction(code, 3, 'js')?.index).toBe(0)
  })
})

describe('a sink in a branch that never executes', () => {
  it('is rejected with evidence (blind3 decoy pattern, after the function-head fix)', () => {
    const code = ['function describe(input) {', '  if (false) {', '    return eval(input);', '  }', "  return 'fixed';", '}', 'module.exports = { describe }'].join('\n')
    const found = analyzeFile('c.js', code).filter((item) => item.cls === 'code-injection')
    expect(found.every((item) => !item.flow && item.constantOnly)).toBe(true)
  })
  it('a sink in a live constant branch is still reported', () => {
    const code = ['function describe(input) {', '  if (true) {', '    return eval(input);', '  }', '}', 'module.exports = { describe }'].join('\n')
    expect(analyzeFile('c.js', code).some((item) => item.cls === 'code-injection' && item.flow)).toBe(true)
  })
})

describe('container operations certain relative to their own block', () => {
  it('a list created and edited in the same branch stays precise (OWASP Python pattern)', () => {
    const code = ['def run(param):', '    bar = "alsosafe"', '    if param:', '        lst = []', "        lst.append('safe')", '        lst.append(param)', "        lst.append('moresafe')", '        lst.pop(0)', '        bar = lst[1]', '    open("/data/" + bar, "rb")'].join('\n')
    expect(analyzeFile('p.py', code).filter((item) => item.cls === 'path-traversal' && item.flow)).toEqual([])
  })
  it('an edit in a different later branch is not certain', () => {
    const code = ['def run(param, a, b):', '    if a:', '        lst = []', '        lst.append(param)', '    if b:', '        lst.pop(0)', '        lst.append("safe")', '    open("/data/" + lst[0], "rb")'].join('\n')
    expect(analyzeFile('p.py', code).some((item) => item.cls === 'path-traversal' && item.flow)).toBe(true)
  })
})

describe('response type declared on the path to the sink (blind5 post-hoc)', () => {
  const servletTail = (body: string[]) => ['class S {', '  void doGet(HttpServletRequest request, HttpServletResponse response) throws Exception {', ...body, '  }', '}'].join('\n')
  it('text/plain in the same else-if block as the sink suppresses XSS', () => {
    const code = servletTail(['    String v = request.getParameter("v");', '    if ("/a".equals(v)) {', '      response.setContentType("text/html");', '      response.getWriter().write("<p>ok</p>");', '    } else if ("/b".equals(v)) {', '      response.setContentType("text/plain");', '      response.getWriter().write(v);', '    }'])
    expect(analyzeFile('S.java', code).filter((item) => item.cls === 'xss' && item.flow)).toEqual([])
  })
  it('text/plain inside try before the sink in the same try suppresses XSS', () => {
    const code = servletTail(['    try {', '      response.setContentType("text/plain");', '      String v = request.getParameter("v");', '      if (v != null) {', '        response.getWriter().write(v);', '      }', '    } catch (Exception e) {}'])
    expect(analyzeFile('S.java', code).filter((item) => item.cls === 'xss' && item.flow)).toEqual([])
  })
  it('text/plain in a sibling block that closed before the sink does not', () => {
    const code = servletTail(['    String v = request.getParameter("v");', '    if (v.isEmpty()) {', '      response.setContentType("text/plain");', '    }', '    response.getWriter().write(v);'])
    expect(analyzeFile('S.java', code).some((item) => item.cls === 'xss' && item.flow)).toBe(true)
  })
})

describe('summaries across files (Module.fn(x))', () => {
  it('a helper in another module that escapes clears XSS; one that passes the value through does not', async () => {
    const { buildProjectIndex } = await import('../src/core/analysis/project-index')
    const project = buildProjectIndex(new Map([
      ['src/MemberInput.java', ['public class MemberInput {', '  public static String html(String v) {', '    return org.apache.commons.text.StringEscapeUtils.escapeHtml4(v);', '  }', '  public static String raw(String v) {', '    return v.trim();', '  }', '}'].join('\n')]
    ]))
    const servlet = (call: string) => ['class S {', '  void doGet(HttpServletRequest request, HttpServletResponse response) throws Exception {', '    String v = request.getParameter("v");', `    response.getWriter().write("<p>" + MemberInput.${call}(v) + "</p>");`, '  }', '}'].join('\n')
    expect(analyzeFile('S.java', servlet('html'), project).filter((item) => item.cls === 'xss' && item.flow)).toEqual([])
    expect(analyzeFile('S.java', servlet('raw'), project).some((item) => item.cls === 'xss' && item.flow)).toBe(true)
    // بلا فهرس يبقى السلوك المحافظ (الاستدعاء يحمل وسيطه).
    expect(analyzeFile('S.java', servlet('html')).some((item) => item.cls === 'xss' && item.flow)).toBe(true)
  })
  it('a module name shared by two files is ambiguous and stays conservative', async () => {
    const { buildProjectIndex } = await import('../src/core/analysis/project-index')
    const project = buildProjectIndex(new Map([
      ['a/pages.py', 'import html\ndef render(v):\n    return html.escape(v)\n'],
      ['b/pages.py', 'def render(v):\n    return v\n']
    ]))
    const code = ['from flask import Response', 'def show(form):', '    return Response(pages.render(form["t"]), mimetype="text/html")'].join('\n')
    expect(analyzeFile('v.py', code, project).some((item) => item.cls === 'xss' && item.flow)).toBe(true)
  })
})

describe('Codex round 3 (cross-file additions)', () => {
  it('an unrelated file with the same name does not lend its summary to a local object', async () => {
    const { buildProjectIndex } = await import('../src/core/analysis/project-index')
    const project = buildProjectIndex(new Map([['safe.js', 'exports.render = function (v) { return "ok"; };\n']]))
    const code = ['const safe = { render(v) { return v; } };', 'export function show(req, res) {', '  const body = safe.render(req.query.q);', '  res.send(body);', '}'].join('\n')
    expect(analyzeFile('route.js', code, project).some((item) => item.cls === 'xss' && item.flow)).toBe(true)
    // مرتبط فعلاً بالوحدة: يُستخدم الملخص.
    const bound = ["const safe = require('./safe');", 'export function show(req, res) {', '  const body = safe.render(req.query.q);', '  res.send(body);', '}'].join('\n')
    expect(analyzeFile('route.js', bound, project).some((item) => item.cls === 'xss' && item.flow)).toBe(false)
  })
  it('a possible HTML override in a branch cancels an earlier text/plain', () => {
    const code = ['class S {', '  void doGet(HttpServletRequest request, HttpServletResponse response) throws Exception {', '    try {', '      response.setContentType("text/plain");', '      if ("html".equals(request.getParameter("mode"))) {', '        response.setContentType("text/html");', '      }', '      response.getWriter().write(request.getParameter("q"));', '    } catch (Exception e) {}', '  }', '}'].join('\n')
    expect(analyzeFile('S.java', code).some((item) => item.cls === 'xss' && item.flow)).toBe(true)
  })
})
