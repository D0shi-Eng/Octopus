import { describe, expect, it } from 'vitest'
import { analyzeFile } from '../src/core/analysis/semantic'

// أسباب إغفال عامة وُجدت على مجموعة تطوير (blind4 بعد استهلاكها). الأمثلة هنا مكتوبة من جديد لا منسوخة.
const at = (file: string, code: string, line: number) =>
  analyzeFile(file, code).filter((item) => item.line === line && item.flow).map((item) => item.cls)

describe('flow coverage', () => {
  it('inline compound assignment after a condition carries taint (Java)', () => {
    const code = ['class P {', '  static void show(HttpServletResponse response, Map<String, String> form) throws IOException {', '    String who = form.get("who");', '    String html = "<div>";', '    if (who != null) html += "<b>" + who + "</b>";', '    response.getWriter().print(html);', '  }', '}'].join('\n')
    expect(at('P.java', code, 6)).toContain('xss')
  })

  it('inline compound assignment and a map literal carry taint into fmt.Fprint (Go)', () => {
    const code = ['func show(w http.ResponseWriter, r *http.Request) {', '\tm := map[string]string{"t": r.URL.Query().Get("t")}', '\tout := "<div>"', '\tif m["t"] != "" { out += m["t"] }', '\tfmt.Fprint(w, out)', '}'].join('\n')
    expect(at('h.go', code, 5)).toContain('xss')
  })

  it('a list that received tainted text taints its join (Python Response html)', () => {
    const code = ['from flask import Response', 'def show(form):', '    label = form["label"]', '    chunks = ["<div>"]', '    chunks.append("<b>" + label + "</b>")', '    return Response("".join(chunks), mimetype="text/html")'].join('\n')
    expect(at('v.py', code, 6)).toContain('xss')
  })

  it('execSync with a variable built from a parameter (JS)', () => {
    const code = ["const cp = require('child_process')", 'exports.lookup = function (task) {', "  let line = 'nslookup '", '  line = line + task.domain', '  return cp.execSync(line)', '}'].join('\n')
    expect(at('ops.js', code, 5)).toContain('command-injection')
    // مستقبِل لم يُربط بـ child_process ليس مصرف أوامر.
    expect(at('ops.js', code.replace("require('child_process')", "require('./cache')"), 5)).toEqual([])
  })

  it('Express send of a variable that holds request text as HTML', () => {
    const code = ["app.get('/hi', (req, res) => {", "  let page = '<h1>Hi</h1>'", "  if (req.query.n) page += '<p>' + req.query.n + '</p>'", "  res.type('html').send(page)", '})'].join('\n')
    expect(at('app.js', code, 4)).toContain('xss')
  })

  it('Express send typed as text or JSON is not XSS', () => {
    const code = ["app.get('/t', (req, res) => {", '  const v = req.query.v', "  res.type('text').send(v)", '  res.json(v)', '})'].join('\n')
    expect(analyzeFile('app.js', code).filter((item) => item.cls === 'xss')).toEqual([])
  })

  it('node-serialize unserialize of a parameter is deserialization', () => {
    const code = ['export function load(job) {', '  const box = { data: job.blob }', '  return serializer.unserialize(box.data)', '}'].join('\n')
    expect(at('w.ts', code, 3)).toContain('deserialization')
  })

  it('an executed SQL statement is reported once at the execute call, with the concatenation as a flow step', () => {
    const code = ['def find(selection):', '    name = selection["name"]', "    sql = \"SELECT * FROM t WHERE n = '\" + name + \"'\"", '    with sqlite3.connect("x.db") as connection:', '        return connection.execute(sql).fetchall()'].join('\n')
    const found = analyzeFile('r.py', code).filter((item) => item.cls === 'sqli')
    expect(found.map((item) => item.line)).toEqual([5])
    expect(found[0].flow?.some((step) => step.line === 3)).toBe(true)
  })
})

describe('every semantic rule has a vulnerability class', () => {
  it('no semantic rule id falls back to an unknown class (found on blind4: new rules scored as rule:sem.*)', async () => {
    const { readFileSync } = await import('node:fs')
    const { classOf } = await import('../src/core/verify/classify')
    const ids = [...readFileSync('src/core/analysis/semantic.ts', 'utf8').matchAll(/id: '(sem\.[\w.-]+)'/g)].map((m) => m[1])
    expect(ids.length).toBeGreaterThan(20)
    const unknown = ids.filter((ruleId) => classOf({ ruleId, file: 'a.js', line: 1 } as never, null).startsWith('rule:'))
    expect(unknown).toEqual([])
  })
})

describe('a response explicitly typed as non-HTML is not an XSS sink', () => {
  it('Java setContentType text/plain earlier in the method', () => {
    const code = ['class S {', '  void doGet(HttpServletRequest request, HttpServletResponse response) throws IOException {', '    String q = request.getParameter("q");', '    response.setContentType("text/plain;charset=UTF-8");', '    response.getWriter().print(q);', '  }', '}'].join('\n')
    expect(analyzeFile('S.java', code).filter((item) => item.cls === 'xss')).toEqual([])
  })
  it('the latest declaration wins: text/html after text/plain is still XSS', () => {
    const code = ['class S {', '  void doGet(HttpServletRequest request, HttpServletResponse response) throws IOException {', '    String q = request.getParameter("q");', '    response.setContentType("text/plain");', '    response.setContentType("text/html");', '    response.getWriter().print(q);', '  }', '}'].join('\n')
    expect(at('S.java', code, 6)).toContain('xss')
  })
  it('Go Content-Type application/json before fmt.Fprint', () => {
    const code = ['func h(w http.ResponseWriter, r *http.Request) {', '\tv := r.URL.Query().Get("v")', '\tw.Header().Set("Content-Type", "application/json")', '\tfmt.Fprint(w, v)', '}'].join('\n')
    expect(analyzeFile('h.go', code).filter((item) => item.cls === 'xss')).toEqual([])
  })
  it('Express res.type text on an earlier line', () => {
    const code = ["app.get('/t', (req, res) => {", '  const v = req.query.v', "  res.type('text/plain')", '  res.send(v)', '})'].join('\n')
    expect(analyzeFile('app.js', code).filter((item) => item.cls === 'xss')).toEqual([])
  })
})

describe('element- and key-precise containers', () => {
  const java = (body: string[]) => ['class T {', '  void doGet(HttpServletRequest request, HttpServletResponse response) throws IOException {', '    String param = request.getParameter("p");', '    String bar = "x";', ...body, '    response.getWriter().print(bar);', '  }', '}'].join('\n')
  const sinkLine = (body: string[]) => 5 + body.length
  it('list: the tainted element was removed by position before get', () => {
    const body = ['    java.util.List<String> vals = new java.util.ArrayList<String>();', '    vals.add("safe");', '    vals.add(param);', '    vals.add("moresafe");', '    vals.remove(0);', '    bar = vals.get(1);']
    expect(analyzeFile('T.java', java(body)).filter((item) => item.cls === 'xss' && item.flow)).toEqual([])
  })
  it('list: get returns the tainted element', () => {
    const body = ['    java.util.List<String> vals = new java.util.ArrayList<String>();', '    vals.add("safe");', '    vals.add(param);', '    vals.remove(0);', '    bar = vals.get(0);']
    expect(at('T.java', java(body), sinkLine(body))).toContain('xss')
  })
  it('map: a different literal key is clean, the same key is tainted', () => {
    const clean = ['    java.util.HashMap<String, Object> m = new java.util.HashMap<String, Object>();', '    m.put("keyA", "a_Value");', '    m.put("keyB", param);', '    bar = (String) m.get("keyA");']
    expect(analyzeFile('T.java', java(clean)).filter((item) => item.cls === 'xss' && item.flow)).toEqual([])
    const dirty = [...clean.slice(0, 3), '    bar = (String) m.get("keyB");']
    expect(at('T.java', java(dirty), sinkLine(dirty))).toContain('xss')
  })
  it('an unknown container operation falls back to tainting the whole container', () => {
    const body = ['    java.util.List<String> vals = new java.util.ArrayList<String>();', '    vals.add(param);', '    java.util.Collections.reverse(vals);', '    vals.remove(0);', '    vals.sort(null);', '    bar = vals.get(0);']
    expect(at('T.java', java(body), sinkLine(body))).toContain('xss')
  })
  it('Python list pop by index and dict keys', () => {
    const code = ['def show(form):', '    v = form["v"]', '    xs = []', '    xs.append("ok")', '    xs.append(v)', '    xs.pop(1)', '    d = {}', '    d["a"] = "ok"', '    return Response("<b>" + xs[0] + "</b>", mimetype="text/html")'].join('\n')
    expect(analyzeFile('v.py', code).filter((item) => item.cls === 'xss' && item.flow)).toEqual([])
  })
})

describe('composite literal keys (ConfigParser-style set(section, key, value))', () => {
  const py = (getKey: string) => ['import configparser', 'def run(param):', "    bar = 'safe'", '    conf = configparser.ConfigParser()', "    conf.add_section('s')", "    conf.set('s', 'keyA', 'a_Value')", "    conf.set('s', 'keyB', param)", `    bar = conf.get('s', '${getKey}')`, '    exec(bar)'].join('\n')
  it('a different composite key is clean', () => {
    expect(analyzeFile('c.py', py('keyA')).filter((item) => item.flow)).toEqual([])
  })
  it('the same composite key is tainted', () => {
    expect(at('c.py', py('keyB'), 9)).toContain('code-injection')
  })
})

describe('only real containers absorb taint through method calls', () => {
  const java = (body: string[]) => ['class T {', '  void doGet(HttpServletRequest request, HttpServletResponse response) throws Exception {', '    String param = request.getParameter("p");', ...body, '  }', '}'].join('\n')
  it('MessageDigest.update(tainted) does not make the digest object a carrier', () => {
    const body = ['    java.security.MessageDigest md = java.security.MessageDigest.getInstance("SHA-256");', '    md.update(param.getBytes());', '    String h = md.toString();', '    stmt.executeQuery("select * from t where h=\'" + h + "\'");']
    expect(analyzeFile('T.java', java(body)).filter((item) => item.cls === 'sqli' && item.flow)).toEqual([])
  })
  it('StringBuilder.append(tainted) does', () => {
    const body = ['    StringBuilder sb = new StringBuilder();', '    sb.append("select * from t where n=\'").append(param);', '    stmt.executeQuery(sb.toString());']
    expect(at('T.java', java(body), 6)).toContain('sqli')
  })
})

describe('constant conditions: dead branches carry nothing', () => {
  const java = (body: string[]) => ['class T {', '  void doGet(HttpServletRequest request, HttpServletResponse response) throws Exception {', '    String param = request.getParameter("p");', '    String bar;', '    int num = 86;', ...body, '    response.getWriter().print(bar);', '  }', '}'].join('\n')
  const line = (body: string[]) => 6 + body.length
  it('if/else on one line: the live branch is the constant one', () => {
    const body = ['    if ((7 * 42) - num > 200) bar = "always";', '    else bar = param;']
    expect(analyzeFile('T.java', java(body)).filter((item) => item.cls === 'xss' && item.flow)).toEqual([])
  })
  it('if/else on one line: the live branch carries the parameter', () => {
    const body = ['    if ((7 * 42) - num > 1000) bar = "never";', '    else bar = param;']
    expect(at('T.java', java(body), line(body))).toContain('xss')
  })
  it('ternary with a constant condition', () => {
    const safe = ['    bar = (7 * 18) + num > 200 ? "always" : param;']
    expect(analyzeFile('T.java', java(safe)).filter((item) => item.cls === 'xss' && item.flow)).toEqual([])
    const live = ['    bar = (7 * 18) + num > 1000 ? "never" : param;']
    expect(at('T.java', java(live), line(live))).toContain('xss')
  })
  it('block form with braces', () => {
    const body = ['    if ((500 / 42) + num > 200) {', '      bar = param;', '    } else {', '      bar = "always";', '    }']
    expect(analyzeFile('T.java', java(body)).filter((item) => item.cls === 'xss' && item.flow)).toEqual([])
  })
  it('a condition that depends on input is never treated as constant', () => {
    const body = ['    if (param.length() > 200) bar = "x";', '    else bar = param;']
    expect(at('T.java', java(body), line(body))).toContain('xss')
  })
})

describe('constant conditions: Python blocks and the nested guard', () => {
  it('Python if/else block on a constant condition', () => {
    const code = ['def run(param):', '    num = 106', "    bar = 'x'", '    if (7 * 18) + num > 200:', "        bar = 'always'", '    else:', '        bar = param', '    exec(bar)'].join('\n')
    expect(analyzeFile('c.py', code).filter((item) => item.flow)).toEqual([])
  })
  it('a constant-true branch nested inside a data-dependent branch does not kill taint', () => {
    const code = ['class T {', '  void doGet(HttpServletRequest request, HttpServletResponse response) throws Exception {', '    String bar = request.getParameter("p");', '    if (bar.length() > 3) {', '      if ((7 * 42) > 1) bar = "safe";', '    }', '    response.getWriter().print(bar);', '  }', '}'].join('\n')
    expect(at('T.java', code, 7)).toContain('xss')
  })
  it('a loop variable is never a constant', () => {
    const code = ['class T {', '  void doGet(HttpServletRequest request, HttpServletResponse response) throws Exception {', '    String p = request.getParameter("p");', '    String bar = "x";', '    for (int i = 0; i < 3; i++) {', '      if (i > 1) bar = p;', '    }', '    response.getWriter().print(bar);', '  }', '}'].join('\n')
    expect(at('T.java', code, 8)).toContain('xss')
  })
})

describe('function summaries: a call carries only what its body returns', () => {
  const java = (helper: string[]) => ['class T {', '  void doGet(HttpServletRequest request, HttpServletResponse response) throws Exception {', '    String param = request.getParameter("p");', '    String bar = new Helper().doSomething(request, param);', '    response.getWriter().print(bar);', '  }', '  private class Helper {', '    public String doSomething(HttpServletRequest request, String param) {', ...helper, '    }', '  }', '}'].join('\n')
  it('a helper that HTML-escapes its parameter returns clean text for XSS', () => {
    expect(analyzeFile('T.java', java(['      String bar = org.apache.commons.lang.StringEscapeUtils.escapeHtml(param);', '      return bar;'])).filter((item) => item.cls === 'xss' && item.line === 5 && item.flow)).toEqual([])
  })
  it('a helper that returns its parameter carries the taint', () => {
    expect(at('T.java', java(['      String bar = param.trim();', '      return bar;']), 5)).toContain('xss')
  })
  it('a helper that returns a constant carries nothing', () => {
    expect(analyzeFile('T.java', java(['      return "fixed";'])).filter((item) => item.cls === 'xss' && item.line === 5 && item.flow)).toEqual([])
  })
  it('JS and Python same-file helpers', () => {
    const js = ['function wrap(v) {', '  return "<b>" + v + "</b>"', '}', 'function clean(v) {', '  return "fixed"', '}', "app.get('/a', (req, res) => {", '  const page = wrap(req.query.q)', '  res.send(page)', '})', "app.get('/b', (req, res) => {", '  const page = clean(req.query.q)', '  res.send(page)', '})'].join('\n')
    expect(at('a.js', js, 9)).toContain('xss')
    expect(analyzeFile('a.js', js).filter((item) => item.line === 13 && item.flow)).toEqual([])
    const py = ['import html', 'def safe(v):', '    return html.escape(v)', 'def show(form):', '    text = safe(form["t"])', '    return Response("<p>" + text + "</p>", mimetype="text/html")'].join('\n')
    expect(analyzeFile('v.py', py).filter((item) => item.flow)).toEqual([])
  })
})

describe('function summaries stay conservative (regression found on blind3)', () => {
  it('a one-line helper body still carries its parameter', () => {
    const code = ['function norm(e) { return e.trim(); }', 'export function transform(expression) {', '  const source = norm(expression)', '  return eval(source)', '}'].join('\n')
    expect(at('t.js', code, 4)).toContain('code-injection')
  })
  it('a template-literal one-liner carries its parameter into SQL', () => {
    const code = ["function pred(v) { return `berth = '${v}'`; }", 'export function search(value) {', "  return db.prepare('SELECT * FROM cargo WHERE ' + pred(value)).all();", '}'].join('\n')
    expect(at('c.js', code, 3)).toContain('sqli')
  })
  it('an expression-bodied arrow helper is unknown, so the call keeps its arguments', () => {
    const code = ['const wrap = (r) => "return (" + r + ");"', 'export function quote(rule) {', '  const f = new Function("seats", wrap(rule))', '  return f(1)', '}'].join('\n')
    expect(at('r.js', code, 3)).toContain('code-injection')
  })
})
