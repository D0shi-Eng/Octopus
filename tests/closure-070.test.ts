import { describe, expect, it } from 'vitest'
import { analyzeFile } from '../src/core/analysis/semantic'
import { fileConstants } from '../src/core/analysis/field-constants'
import { deadSink } from '../src/core/analysis/taint'

describe('class-field constants in path conditions', () => {
  const javaClass = (fields: string[], body: string[]) => ['class C {', ...fields, '  void f(HttpServletRequest r) throws Exception {', ...body, '  }', '}']

  it('reads private and final fields written only at declaration, and constant zero-arg methods', () => {
    const lines = javaClass(
      ['  private static final boolean PSF_FALSE = false;', '  private boolean privateTrue = true;', '  private int privateFive = 5;', '  private boolean returnsTrue() {', '    return privateTrue;', '  }'],
      ['    if (PSF_FALSE) {', '      Runtime.getRuntime().exec(r.getParameter("c"));', '    }']
    )
    const env = fileConstants(lines, 'java')
    expect(env.get('PSF_FALSE')).toBe(false)
    expect(env.get('privateTrue')).toBe(true)
    expect(env.get('privateFive')).toBe(5)
    expect(env.get('returnsTrue()')).toBe(true)
    expect(deadSink(lines, lines.findIndex((l) => l.includes('exec(')), 'java')).toBe(true)
  })

  it('a field condition of privateFive != 5 marks the branch dead; a constant method too', () => {
    const lines = javaClass(['  private int privateFive = 5;', '  private boolean returnsFalse() { return false; }'],
      ['    if (privateFive != 5) {', '      Runtime.getRuntime().exec(r.getParameter("c"));', '    }', '    if (returnsFalse()) {', '      Runtime.getRuntime().exec(r.getParameter("d"));', '    }'])
    expect(deadSink(lines, lines.findIndex((l) => l.includes('"c"')), 'java')).toBe(true)
    expect(deadSink(lines, lines.findIndex((l) => l.includes('"d"')), 'java')).toBe(true)
  })

  const unknown: Array<[string, string[]]> = [
    ['a field written elsewhere', ['  private boolean flag = false;', '  void set() { flag = true; }']],
    ['a field written through this', ['  private boolean flag = false;', '  void set() { this.flag = true; }']],
    ['a public non-final field (writable from another file)', ['  public static boolean flag = false;']],
    ['a field shadowed by a parameter', ['  private boolean flag = false;', '  void g(boolean flag) { }']],
    ['a field incremented', ['  private int flag = 0;', '  void inc() { flag++; }']]
  ]
  for (const [label, fields] of unknown) {
    it(`keeps the branch live for ${label}`, () => {
      const lines = javaClass(fields, ['    if (flag) {', '      Runtime.getRuntime().exec(r.getParameter("c"));', '    }'])
      expect(deadSink(lines, lines.findIndex((l) => l.includes('exec(')), 'java')).toBe(false)
    })
  }

  it('reads Python module constants and JS top-level consts, not reassigned ones', () => {
    expect(fileConstants(['DEBUG = False', 'def f():', '    pass'], 'py').get('DEBUG')).toBe(false)
    expect(fileConstants(['DEBUG = False', 'def f():', '    global DEBUG', '    DEBUG = True'], 'py').has('DEBUG')).toBe(false)
    expect(fileConstants(['DEBUG = False', 'def f(DEBUG):', '    pass'], 'py').has('DEBUG')).toBe(false)
    expect(fileConstants(['const LIMIT = 3', 'function f() {}'], 'js').get('LIMIT')).toBe(3)
    expect(fileConstants(['const LIMIT = 3', 'function f(LIMIT) {}'], 'js').has('LIMIT')).toBe(false)
  })
})

// إغلاق 0.7.0: أسباب جذرية للإنذارات الكاذبة وتحليل الكائنات بين الملفات.

describe('constant-only proof reaches flow-required sinks', () => {
  it('emits a constant-only witness for a Java exec sink fed only literals', () => {
    const code = [
      'class C {',
      '  private void good() throws Throwable {',
      '    String data;',
      '    if (cond()) {',
      '      data = null;',
      '    } else {',
      '      data = "foo";',
      '    }',
      '    String osCommand = "/bin/ls ";',
      '    Process p = Runtime.getRuntime().exec(osCommand + data);',
      '  }',
      '}'
    ].join('\n')
    const items = analyzeFile('C.java', code).filter((item) => item.cls === 'command-injection')
    expect(items).toHaveLength(1)
    expect(items[0].flow).toBeNull()
    expect(items[0].constantOnly).toMatch(/literal/)
  })

  it('stays silent when the value is neither traced nor proven constant', () => {
    const code = ['class C {', '  void f(String data) {', '    Runtime.getRuntime().exec(helper.build(data));', '  }', '}'].join('\n')
    const items = analyzeFile('C.java', code).filter((item) => item.cls === 'command-injection')
    expect(items.every((item) => item.flow != null)).toBe(true)
  })
})

describe('cross-file objects: DI, this, interfaces, callbacks, constant arguments', () => {
  async function reachOf(files: Record<string, string>) {
    const { buildFileModel } = await import('../src/core/analysis/syntax/model')
    const { analyzeReach } = await import('../src/core/analysis/callgraph')
    const models = []
    for (const [file, text] of Object.entries(files)) {
      const model = await buildFileModel(file, text)
      if (model) models.push(model)
    }
    const semantic = Object.entries(files).flatMap(([file, text]) => analyzeFile(file, text))
    return analyzeReach(models, semantic, new Map(Object.entries(files)))
  }
  const repoTs = 'export class UserRepo {\n  find(id) {\n    return db.query("SELECT * FROM u WHERE id = " + id)\n  }\n}\n'

  it('follows a constructor-injected TS dependency to the sink in another file', async () => {
    const reach = await reachOf({
      'src/repo.ts': repoTs,
      'src/ctrl.ts': "import { UserRepo } from './repo'\nexport class Ctrl {\n  constructor(private repo: UserRepo) {}\n  get(req) {\n    return this.repo.find(req.query.id)\n  }\n}\n"
    })
    expect(reach.get('src/repo.ts:3:sqli')?.origin).toBe('request')
  })

  it('resolves an interface-typed Java field to its single implementation', async () => {
    const reach = await reachOf({
      'src/Store.java': 'public interface Store {\n  void save(String v);\n}\n',
      'src/SqlStore.java': 'public class SqlStore implements Store {\n  public void save(String v) {\n    stmt.executeQuery("SELECT * FROM t WHERE v = \'" + v + "\'");\n  }\n}\n',
      'src/Api.java': 'public class Api {\n  private final Store store;\n  Api(Store store) { this.store = store; }\n  public void handle(HttpServletRequest request) {\n    this.store.save(request.getParameter("v"));\n  }\n}\n'
    })
    expect(reach.get('src/SqlStore.java:3:sqli')?.origin).toBe('request')
  })

  it('does not guess between two implementations', async () => {
    const reach = await reachOf({
      'src/Store.java': 'public interface Store {\n  void save(String v);\n}\n',
      'src/SqlStore.java': 'public class SqlStore implements Store {\n  public void save(String v) {\n    stmt.executeQuery("SELECT * FROM t WHERE v = \'" + v + "\'");\n  }\n}\n',
      'src/MemStore.java': 'public class MemStore implements Store {\n  public void save(String v) {\n    list.add(v);\n  }\n}\n',
      'src/Api.java': 'public class Api {\n  private final Store store;\n  public void handle(HttpServletRequest request) {\n    store.save(request.getParameter("v"));\n  }\n}\n'
    })
    expect(reach.get('src/SqlStore.java:3:sqli')?.origin).not.toBe('request')
  })

  it('follows self.method and a Python service attribute', async () => {
    const reach = await reachOf({
      'app/repo.py': 'class Repo:\n    def find(self, name):\n        cursor.execute("SELECT * FROM u WHERE n = \'%s\'" % name)\n',
      'app/views.py': 'from app.repo import Repo\n\nclass View:\n    def __init__(self):\n        self.repo = Repo()\n\n    def get(self, request):\n        self.repo.find(request.args.get("n"))\n'
    })
    expect(reach.get('app/repo.py:3:sqli')?.origin).toBe('request')
  })

  it('carries request data through a callback passed to a helper', async () => {
    const reach = await reachOf({
      'src/a.js': "function run(v, fn) {\n  return fn(v)\n}\nfunction sink(q) {\n  return db.query(\"SELECT * FROM t WHERE q = '\" + q + \"'\")\n}\nexport function handler(req) {\n  return run(req.query.q, sink)\n}\n"
    })
    expect(reach.get('src/a.js:5:sqli')?.origin).toBe('request')
  })

  it('treats a local proven constant at the call site as a constant argument', async () => {
    const reach = await reachOf({
      'src/A.java': 'class A {\n  private void sink(String data) throws Exception {\n    Runtime.getRuntime().exec("ls " + data);\n  }\n  private void good() throws Exception {\n    String data = "foo";\n    sink(data);\n  }\n}\n'
    })
    expect(reach.get('src/A.java:3:command-injection')?.origin).toBe('constant-only')
  })

  it('keeps a non-constant local argument unresolved', async () => {
    const reach = await reachOf({
      'src/A.java': 'class A {\n  private void sink(String data) throws Exception {\n    Runtime.getRuntime().exec("ls " + data);\n  }\n  private void bad() throws Exception {\n    String data = System.getenv("X");\n    sink(data);\n  }\n}\n'
    })
    expect(reach.get('src/A.java:3:command-injection')?.origin).not.toBe('constant-only')
  })
})

describe('helpers imported by name across files', () => {
  async function flows(files: Record<string, string>, file: string) {
    const { buildProjectIndex } = await import('../src/core/analysis/project-index')
    const project = buildProjectIndex(new Map(Object.entries(files)))
    return analyzeFile(file, files[file], project).filter((item) => item.cls === 'sqli' && item.flow)
  }
  const helpersPy = 'def to_id(v):\n    return 42\n\ndef keep(v):\n    return v\n'
  const view = (name: string, extra = '') => `from app.helpers import ${name}\n${extra}\ndef get(request):\n    q = ${name.split(' as ').pop()}(request.args.get("q"))\n    cursor.execute("SELECT * FROM t WHERE id = " + q)\n`

  it('a Python helper that returns a constant clears the taint', async () => {
    expect(await flows({ 'app/helpers.py': helpersPy, 'app/views.py': view('to_id') }, 'app/views.py')).toHaveLength(0)
  })
  it('a Python helper that returns its argument keeps the taint, including through an alias', async () => {
    expect(await flows({ 'app/helpers.py': helpersPy, 'app/views.py': view('keep') }, 'app/views.py')).toHaveLength(1)
    expect(await flows({ 'app/helpers.py': helpersPy, 'app/views.py': view('keep as k') }, 'app/views.py')).toHaveLength(1)
  })
  it('a local definition shadows the import (conservative: local body decides)', async () => {
    expect(await flows({ 'app/helpers.py': helpersPy, 'app/views.py': view('to_id', 'def to_id(v):\n    return v\n') }, 'app/views.py')).toHaveLength(1)
  })
  it('a JS named import resolves through ES modules and require destructuring', async () => {
    const helpers = 'export function toId(v) {\n  return 7\n}\n'
    const es = "import { toId } from './helpers.js'\nexport function h(req) {\n  const q = toId(req.query.q)\n  return db.query(\"SELECT * FROM t WHERE id = \" + q)\n}\n"
    const cjs = "const { toId } = require('./helpers')\nexports.h = function (req) {\n  const q = toId(req.query.q)\n  return db.query(\"SELECT * FROM t WHERE id = \" + q)\n}\n"
    expect(await flows({ 'src/helpers.js': helpers, 'src/h.js': es }, 'src/h.js')).toHaveLength(0)
    expect(await flows({ 'src/helpers.js': helpers, 'src/h.js': cjs }, 'src/h.js')).toHaveLength(0)
  })
  it('an unknown module keeps the taint', async () => {
    expect(await flows({ 'app/views.py': view('to_id') }, 'app/views.py')).toHaveLength(1)
  })
})

// مراجعة Codex المستقلة الأولى لـ 0.7.0 (R1–R10): كل حالة تعيد إنتاج المثال المبلّغ عنه.
describe('Codex review R1-R10 regressions', () => {
  const exec = (cond: string) => ['  void f(HttpServletRequest request) throws Exception {', `    if (${cond}) {`, '      Runtime.getRuntime().exec(request.getParameter("q"));', '    }', '  }']
  const sinkOf = (lines: string[], needle = 'exec(') => lines.findIndex((l) => l.includes(needle))

  it('R1: an overridable method is not a constant; a private/final/static one is', () => {
    const open = ['class C {', '  boolean allowed() { return false; }', ...exec('allowed()'), '}']
    expect(deadSink(open, sinkOf(open), 'java')).toBe(false)
    const closed = ['class C {', '  private boolean allowed() { return false; }', ...exec('allowed()'), '}']
    expect(deadSink(closed, sinkOf(closed), 'java')).toBe(true)
  })

  it('R2: a JS class-method parameter shadows a file constant', () => {
    expect(fileConstants(['const FLAG = false;', 'class C {', '  f(FLAG, req) {', '    if (FLAG) {', '      eval(req.query.q);', '    }', '  }', '}'], 'js').has('FLAG')).toBe(false)
    expect(fileConstants(['const FLAG = false;', 'function f(req) {', '  if (FLAG) {', '    eval(req.query.q);', '  }', '}'], 'js').get('FLAG')).toBe(false)
  })

  it('R3: a Python import rebinding the name voids the constant', () => {
    expect(fileConstants(['FLAG = False', 'from config import FLAG', '', 'def f(request):', '    if FLAG:', '        os.system(request.args.get("q"))'], 'py').has('FLAG')).toBe(false)
  })

  it('R4: a Java >>>= write voids the field constant', () => {
    const lines = ['class C {', '  private int flag = 8;', '  void change() { flag >>>= 1; }', ...exec('flag != 8'), '}']
    expect(deadSink(lines, sinkOf(lines), 'java')).toBe(false)
  })

  async function pyFlows(files: Record<string, string>, file: string) {
    const { buildProjectIndex } = await import('../src/core/analysis/project-index')
    return analyzeFile(file, files[file], buildProjectIndex(new Map(Object.entries(files)))).filter((item) => item.cls === 'command-injection' && item.flow)
  }

  it('R5: a parameter with the imported name keeps the taint', async () => {
    const files = { 'helpers.py': 'def clean(v):\n    return 42\n', 'app.py': 'from helpers import clean\n\ndef f(request, clean):\n    q = clean(request.args.get("q"))\n    os.system(q)\n' }
    expect(await pyFlows(files, 'app.py')).toHaveLength(1)
  })

  it('R6: an import from an external package does not resolve to a same-named local file', async () => {
    const files = { 'helpers.py': 'def clean(v):\n    return 42\n', 'app.py': 'from external.helpers import clean\n\ndef f(request):\n    q = clean(request.args.get("q"))\n    os.system(q)\n' }
    expect(await pyFlows(files, 'app.py')).toHaveLength(1)
    const resolved = { 'external/helpers.py': 'def clean(v):\n    return 42\n', 'app.py': files['app.py'] }
    expect(await pyFlows(resolved, 'app.py')).toHaveLength(0)
  })

  async function reach(files: Record<string, string>) {
    const { buildFileModel } = await import('../src/core/analysis/syntax/model')
    const { analyzeReach } = await import('../src/core/analysis/callgraph')
    const models = []
    for (const [file, text] of Object.entries(files)) { const m = await buildFileModel(file, text); if (m) models.push(m) }
    const semantic = Object.entries(files).flatMap(([file, text]) => analyzeFile(file, text))
    return analyzeReach(models, semantic, new Map(Object.entries(files)))
  }

  it('R7: a receiver type from another function does not leak to an untyped parameter', async () => {
    const r = await reach({
      'src/repo.ts': 'export class Repo {\n  find(id) {\n    return db.query("SELECT * FROM t WHERE id = " + id)\n  }\n}\n',
      'src/a.ts': "import { Repo } from './repo'\nfunction setup() {\n  const repo = new Repo();\n}\nexport function handle(req, repo) {\n  repo.find(req.query.id);\n}\n"
    })
    expect(r.get('src/repo.ts:3:sqli')?.origin).not.toBe('request')
  })

  it('R8: a callback parameter reassigned before the call is not followed', async () => {
    const r = await reach({ 'src/a.js': "function sink(q) {\n  db.query(\"SELECT * FROM t WHERE q = \" + q);\n}\nfunction run(v, fn) {\n  fn = noop;\n  fn(v);\n}\nfunction noop(v) {}\nexport function handler(req) {\n  run(req.query.q, sink);\n}\n" })
    expect(r.get('src/a.js:2:sqli')?.origin).not.toBe('request')
  })

  it('R9: a Python case capture rebinding the variable does not yield a rejection witness', async () => {
    const { verifyFindings } = await import('../src/core/verify/pipeline')
    const text = 'def f(request):\n    q = "safe"\n    match request.args.get("q"):\n        case q:\n            pass\n    cursor.execute(q)\n'
    const semantic = analyzeFile('app.py', text)
    expect(semantic.some((item) => item.constantOnly)).toBe(false)
    const finding = { id: 'x', agentId: 'sarif', ruleId: 'py.sqli', severity: 'high', title: 'SQL injection', explanation: 'e', suggestion: 's', file: 'app.py', line: 6, confidence: 'high', fingerprint: 'fp' } as never
    const out = verifyFindings({ findings: [finding], semantic, texts: new Map([['app.py', text]]), reach: new Map() })
    expect(out.rejected.filter((f: { verification?: { verdict: string } }) => f.verification?.verdict === 'rejected')).toHaveLength(0)
  })

  it('R10: receiver resolution stays near-linear on many typed files', async () => {
    const files: Record<string, string> = {}
    for (let i = 0; i < 300; i++) {
      files[`src/r${i}.ts`] = `export class Repo${i} {\n  find(id) { return db.query("SELECT " + id) }\n}\nexport function handle${i}(req, repo: Repo${i}) {\n  repo.find(req.query.id)\n}\n`
    }
    const started = performance.now()
    const r = await reach(files)
    expect(performance.now() - started).toBeLessThan(20_000)
    expect(r.get('src/r7.ts:2:sqli')?.origin).toBe('request')
  }, 60_000)
})

// مراجعة Codex الثانية (S1–S12).
describe('Codex review S1-S12 regressions', () => {
  async function verifyRejects(file: string, text: string, line: number, cls: string, files: Record<string, string> = {}) {
    const { verifyFindings } = await import('../src/core/verify/pipeline')
    const { buildProjectIndex } = await import('../src/core/analysis/project-index')
    const all = { ...files, [file]: text }
    const semantic = analyzeFile(file, text, buildProjectIndex(new Map(Object.entries(all))))
    const finding = { id: 'x', agentId: 'sarif', ruleId: `ext.${cls}`, severity: 'high', title: cls, explanation: 'e', suggestion: 's', file, line, confidence: 'high', fingerprint: 'fp' } as never
    const out = verifyFindings({ findings: [finding], semantic, texts: new Map(Object.entries(all)), reach: new Map() })
    return out.rejected.some((f: { verification?: { verdict: string } }) => f.verification?.verdict === 'rejected')
  }

  it('S1: a constant proof for one call does not reject another call on the same line', async () => {
    const text = 'export function f(req) {\n  const safe = "SELECT 1";\n  const q = req.query.q;\n  db.query(safe); db.query(q);\n}\n'
    expect(await verifyRejects('a.js', text, 4, 'sqli')).toBe(false)
  })

  it('S2: a private constant method of another class in the same file is not used', async () => {
    const lines = ['class A {', '  private boolean allowed() { return false; }', '}', 'class B extends Base {', '  void f(HttpServletRequest request) throws Exception {', '    if (allowed()) {', '      Runtime.getRuntime().exec(request.getParameter("q"));', '    }', '  }', '}']
    expect(deadSink(lines, lines.findIndex((l) => l.includes('exec(')), 'java')).toBe(false)
  })

  it('S3: def/class with the same name voids a Python constant', () => {
    expect(fileConstants(['FLAG = False', '', 'def FLAG():', '    return True'], 'py').has('FLAG')).toBe(false)
    expect(fileConstants(['FLAG = False', 'class FLAG:', '    pass'], 'py').has('FLAG')).toBe(false)
  })

  it('S4: a multi-line match/case capture blocks the constant proof', async () => {
    const text = 'def f(request):\n    q = "safe"\n    match request.args.get("q"):\n        case (\n            q\n        ):\n            pass\n    cursor.execute(q)\n'
    expect(analyzeFile('app.py', text).some((item) => item.constantOnly)).toBe(false)
    expect(await verifyRejects('app.py', text, 8, 'sqli')).toBe(false)
  })

  async function flows(files: Record<string, string>, file: string, cls: string) {
    const { buildProjectIndex } = await import('../src/core/analysis/project-index')
    return analyzeFile(file, files[file], buildProjectIndex(new Map(Object.entries(files)))).filter((item) => item.cls === cls && item.flow)
  }

  it('S5: an import path with .. is not resolved to a different same-named module', async () => {
    const files = {
      'src/view.js': "import { clean } from './lib/../helpers.js'\nexport function f(req) {\n  const q = clean(req.query.q)\n  return db.query(\"SELECT \" + q)\n}\n",
      'src/helpers.js': 'export function clean(v) {\n  return v\n}\n',
      'src/lib/helpers.js': 'export function clean(v) {\n  return 42\n}\n'
    }
    expect(await flows(files, 'src/view.js', 'sqli')).toHaveLength(1)
  })

  it('S6: a helper rebound later in its own module is not summarized', async () => {
    const files = { 'helpers.py': 'def clean(v):\n    return 42\n\nclean = lambda v: v\n', 'app.py': 'from helpers import clean\n\ndef f(request):\n    q = clean(request.args.get("q"))\n    os.system(q)\n' }
    expect(await flows(files, 'app.py', 'command-injection')).toHaveLength(1)
  })

  it('S7: a parameter after a nested default shadows a JS constant', () => {
    expect(fileConstants(['const FLAG = false;', 'function f({x = Math.random()}, FLAG, req) {', '  if (FLAG) {', '    eval(req.query.q);', '  }', '}'], 'js').has('FLAG')).toBe(false)
  })

  it('S8: a TS method parameter with a return type shadows an imported helper', async () => {
    const files = {
      'src/helpers.ts': 'export function clean(v) {\n  return 42\n}\n',
      'src/app.ts': "import { clean } from './helpers'\nclass C {\n  f(req, clean): void {\n    const q = clean(req.query.q)\n    db.query(\"SELECT \" + q)\n  }\n}\n"
    }
    expect(await flows(files, 'src/app.ts', 'sqli')).toHaveLength(1)
  })

  async function reach(files: Record<string, string>) {
    const { buildFileModel } = await import('../src/core/analysis/syntax/model')
    const { analyzeReach } = await import('../src/core/analysis/callgraph')
    const models = []
    for (const [file, text] of Object.entries(files)) { const m = await buildFileModel(file, text); if (m) models.push(m) }
    const semantic = Object.entries(files).flatMap(([file, text]) => analyzeFile(file, text))
    return analyzeReach(models, semantic, new Map(Object.entries(files)))
  }

  it('S9: a this-field does not take its type from a same-named local in another method', async () => {
    const r = await reach({
      'src/repo.ts': 'export class Repo {\n  find(q) {\n    return db.query("SELECT " + q)\n  }\n}\n',
      'src/app.ts': "import { Repo } from './repo'\nexport class C {\n  constructor(repo) { this.repo = repo }\n  setup() {\n    const repo = new Repo()\n  }\n  handle(req) {\n    this.repo.find(req.query.q)\n  }\n}\n"
    })
    expect(r.get('src/repo.ts:3:sqli')?.origin).not.toBe('request')
  })

  it('S10: a callback parameter used as a loop target is not followed', async () => {
    const r = await reach({ 'app.py': 'import os\n\ndef sink(q):\n    os.system(q)\n\ndef noop(v):\n    pass\n\ndef run(v, fn):\n    for fn in [noop]:\n        fn(v)\n\ndef handler(request):\n    run(request.args.get("q"), sink)\n' })
    expect(r.get('app.py:4:command-injection')?.origin).not.toBe('request')
  })

  it('S11/S12: many receivers in one file and many distinct helper modules stay fast', async () => {
    const big = ['class Repo { find(x) { return db.query("SELECT " + x) } }']
    for (let i = 0; i < 1500; i++) big.push(`function h${i}(req, repo: Repo) {`, '  repo.find(req.query.id)', '}')
    let started = performance.now()
    await reach({ 'src/big.ts': big.join('\n') })
    expect(performance.now() - started).toBeLessThan(20_000)
    const files: Record<string, string> = {}
    for (let i = 0; i < 400; i++) {
      files[`src/helper${i}.js`] = 'export function clean(v) { return 42 }\n'
      files[`src/caller${i}.js`] = `import { clean } from './helper${i}'\nexport function h(req) {\n  return db.query("SELECT " + clean(req.query.q))\n}\n`
    }
    const { buildProjectIndex } = await import('../src/core/analysis/project-index')
    const project = buildProjectIndex(new Map(Object.entries(files)))
    started = performance.now()
    for (let i = 0; i < 400; i++) analyzeFile(`src/caller${i}.js`, files[`src/caller${i}.js`], project)
    expect(performance.now() - started).toBeLessThan(20_000)
  }, 120_000)
})

// مراجعة Codex النهائية (T1–T5).
describe('Codex final review T1-T5 regressions', () => {
  async function reach(files: Record<string, string>) {
    const { buildFileModel } = await import('../src/core/analysis/syntax/model')
    const { analyzeReach } = await import('../src/core/analysis/callgraph')
    const models = []
    for (const [file, text] of Object.entries(files)) { const m = await buildFileModel(file, text); if (m) models.push(m) }
    const semantic = Object.entries(files).flatMap(([file, text]) => analyzeFile(file, text))
    return analyzeReach(models, semantic, new Map(Object.entries(files)))
  }
  async function flows(files: Record<string, string>, file: string, cls: string) {
    const { buildProjectIndex } = await import('../src/core/analysis/project-index')
    return analyzeFile(file, files[file], buildProjectIndex(new Map(Object.entries(files)))).filter((item) => item.cls === cls && item.flow)
  }

  it('T1: a tuple assignment voids a Python module constant', () => {
    expect(fileConstants(['FLAG = False', '', 'def f(request):', '    FLAG, other = (request.args.get("flag"), 0)', '    if FLAG:', '        os.system(request.args.get("q"))'], 'py').has('FLAG')).toBe(false)
  })

  it('T2: an import inside the function blocks the constant proof', () => {
    const text = 'def f():\n    q = "SELECT 1"\n    from inputs import q\n    cursor.execute(q)\n'
    expect(analyzeFile('app.py', text).some((item) => item.constantOnly)).toBe(false)
  })

  it('T3: a callback edge applies only to the call site that passed that callback', async () => {
    const r = await reach({ 'src/a.js': 'function noop(q) {}\nfunction run(v, fn) {\n  fn(v);\n}\nfunction sink(q) {\n  db.query("SELECT " + q);\n}\nexport function handle(req) {\n  run("safe", sink);\n  run(req.query.q, noop);\n}\n' })
    expect(r.get('src/a.js:6:sqli')?.origin).not.toBe('request')
  })

  it('T4: an aliased import does not resolve to an unrelated class with the alias name', async () => {
    const r = await reach({
      'src/unsafe.ts': 'class Repo {\n  find(q) {\n    return db.query("SELECT " + q);\n  }\n}\n',
      'src/safe.ts': 'export class SafeRepo {\n  find(q) {\n    return q.length;\n  }\n}\n',
      'src/app.ts': 'import { SafeRepo as Repo } from "./safe";\nexport function handler(req, repo: Repo) {\n  repo.find(req.query.q);\n}\n'
    })
    expect(r.get('src/unsafe.ts:3:sqli')?.origin).not.toBe('request')
  })

  it('T5: a helper module that re-imports the name is not summarized from its stale definition', async () => {
    const files = {
      'external.py': 'def clean(v):\n    return v\n',
      'helpers.py': 'def clean(v):\n    return 42\n\nfrom external import clean\n',
      'app.py': 'from helpers import clean\n\ndef f(request):\n    q = clean(request.args.get("q"))\n    cursor.execute(q)\n'
    }
    expect(await flows(files, 'app.py', 'sqli')).toHaveLength(1)
  })
})

// انحدار وُجد بقياس Juliet بعد إصلاح S1: نمط SQL يطابق عدة كلمات داخل نص حرفي واحد.
describe('S1 fix keeps proofs for literal SQL with several keywords', () => {
  it('a literal multi-keyword SQL statement keeps its constant-only proof', () => {
    const text = 'class C {\n  void g() throws Exception {\n    s = c.prepareStatement("update users set hitcount=hitcount+1 where name=?");\n  }\n}\n'
    expect(analyzeFile('C.java', text).some((item) => item.cls === 'sqli' && item.constantOnly)).toBe(true)
  })
})
