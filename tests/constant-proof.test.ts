import { describe, expect, it } from 'vitest'
import { constantOnlyProof } from '../src/core/analysis/constant-proof'
import type { LangFamily } from '../src/core/analysis/lexer'

// يعيد البرهان للسطر الذي يحوي SINK، والتعبير هو ما بين القوسين بعده.
function prove(code: string, family: LangFamily): string | null {
  const lines = code.split('\n')
  const index = lines.findIndex((line) => line.includes('SINK('))
  const expr = /SINK\((.*)\)/.exec(lines[index])![1]
  return constantOnlyProof(lines, index, expr, family)
}

describe('constant-only proof', () => {
  it('proves Java locals assigned only literals in every branch', () => {
    expect(prove(['void good(HttpServletRequest request) {', '  String data;', '  if (cond()) {', '    data = null;', '  } else {', '    data = "foo";', '  }', '  SINK("select * from t where n=\'" + data + "\'");', '}'].join('\n'), 'java')).toMatch(/literal constant/)
  })

  it('proves Python, JS and Go literal-only locals', () => {
    expect(prove(['def f():', '    q = "a"', '    if x:', '        q = "b"', '    SINK("select " + q)'].join('\n'), 'py')).not.toBeNull()
    expect(prove(['function f() {', '  let q = "a"', '  SINK("select " + q)', '}'].join('\n'), 'js')).not.toBeNull()
    expect(prove(['func f() {', '  q := "a"', '  SINK("select " + q)', '}'].join('\n'), 'go')).not.toBeNull()
  })

  const unproved: Array<[string, string, LangFamily]> = [
    ['a parameter', ['void f(String data) {', '  SINK("x" + data);', '}'].join('\n'), 'java'],
    ['a field (no local declaration)', ['void f() {', '  data = "a";', '  SINK("x" + data);', '}'].join('\n'), 'java'],
    ['a non-literal assignment in another branch', ['void f(HttpServletRequest r) {', '  String data = "a";', '  if (c) { data = r.getParameter("n"); }', '  SINK("x" + data);', '}'].join('\n'), 'java'],
    ['a write after the sink inside a loop', ['void f(HttpServletRequest r) {', '  String data = "a";', '  while (c) {', '    SINK("x" + data);', '    data = r.getParameter("n");', '  }', '}'].join('\n'), 'java'],
    ['compound assignment', ['function f(input) {', '  let q = "a"', '  q += input', '  SINK("x" + q)', '}'].join('\n'), 'js'],
    ['a call in the sink expression', ['function f() {', '  let q = "a"', '  SINK("x" + q + read())', '}'].join('\n'), 'js'],
    ['member access in the sink expression', ['function f() {', '  let q = "a"', '  SINK("x" + q.v)', '}'].join('\n'), 'js'],
    ['a template literal', ['function f() {', '  let q = "a"', '  SINK(`x${q}`)', '}'].join('\n'), 'js'],
    ['an f-string', ['def f():', '    q = "a"', '    SINK(f"x{q}")'].join('\n'), 'py'],
    ['a Python global', ['def f():', '    global q', '    q = "a"', '    SINK("x" + q)'].join('\n'), 'py'],
    ['tuple unpacking', ['def f(a):', '    q = "a"', '    q, z = a, 1', '    SINK("x" + q)'].join('\n'), 'py'],
    ['a for-loop variable', ['def f(items):', '    q = "a"', '    for q in items:', '        SINK("x" + q)'].join('\n'), 'py'],
    ['Go multi-assign from a call', ['func f(r *http.Request) {', '  q := "a"', '  q, err := read(r)', '  SINK("x" + q)', '}'].join('\n'), 'go'],
    ['a destructuring assignment', ['function f(o) {', '  let q = "a"', '  ;[q] = o', '  SINK("x" + q)', '}'].join('\n'), 'js'],
    // من مراجعة Codex المستقلة:
    ['a Python annotated assignment', ['def f():', '    q = "0"', '    q: str = read_user_code()', '    SINK(q)'].join('\n'), 'py'],
    ['a block-local declaration shadowing an outer binding', ['function f() {', '  {', '    let q = "0"', '  }', '  SINK(q)', '}'].join('\n'), 'js'],
    ['a Java block-local declaration (sink reads a field)', ['void f() {', '  {', '    String q = "0";', '  }', '  SINK("x" + q);', '}'].join('\n'), 'java'],
    ['self as the sink value', ['def run(self):', '    SINK(self)'].join('\n'), 'py'],
    ['this as the sink value', ['function f() {', '  SINK(this)', '}'].join('\n'), 'js'],
    ['an escaping address (Go Fscan)', ['func f(r *http.Request) {', '  q := "safe"', '  fmt.Fscan(r.Body, &q)', '  SINK(q)', '}'].join('\n'), 'go'],
    // وُجد بقياس OWASP Java (BenchmarkTest00109): الإسناد يمتد على عدة أسطر.
    ['a multi-line assignment', ['void f(HttpServletRequest r) {', '  String bar = "";', '  if (p != null) {', '    bar =', '        new String(decode(p));', '  }', '  SINK("x" + bar);', '}'].join('\n'), 'java'],
    ['Java declaration via return only', ['void f() {', '  if (c) return data;', '  SINK("x" + data);', '}'].join('\n'), 'java']
  ]
  for (const [label, code, family] of unproved) {
    it(`does not prove when ${label}`, () => expect(prove(code, family)).toBeNull())
  }
})
