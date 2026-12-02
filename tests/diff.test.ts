import { describe, expect, it } from 'vitest'
import { applySafePatch } from '@core/fix/apply-patch'
import { applyUnifiedDiff, unifiedDiff } from '@core/patch/diff'

describe('الفرق والرقعة', () => {
  it('يعيد تطبيق الفرق إلى النص الجديد', () => {
    const before = 'سطر\nقديم\nأخير\n'
    const after = 'سطر\nجديد\nأخير\n'
    const diff = unifiedDiff('src/a.js', before, after)
    const applied = applyUnifiedDiff(before, diff)
    expect(applied.ok).toBe(true)
    if (applied.ok) expect(applied.text).toBe(after)
  })

  it('يرفض فرقاً لا يطابق السياق', () => {
    const diff = unifiedDiff('src/a.js', 'a\nb\n', 'a\nB\n')
    const applied = applyUnifiedDiff('x\ny\n', diff)
    expect(applied.ok).toBe(false)
  })

  it('يستبدل سراً بمتغير بيئة دون الإبقاء على القيمة في الرقعة', () => {
    const patch = { kind: 'literal-to-env' as const, file: 'src/config.js', line: 1, envName: 'API_KEY', style: 'node' as const }
    const applied = applySafePatch('export const apiKey = "sk-live-EXAMPLEKEY123456";\n', patch)
    expect(applied.ok).toBe(true)
    if (applied.ok) {
      expect(applied.text).toContain('process.env.API_KEY')
      expect(applied.text).not.toContain('EXAMPLEKEY')
    }
  })

  it('يستبدل الحرفي المرتبط بالمعرّف لا أول نص طويل في السطر', () => {
    const patch = { kind: 'literal-to-env' as const, file: 'src/config.js', line: 1, envName: 'API_KEY', style: 'node' as const, ident: 'apiKey' }
    const applied = applySafePatch('const label = "password reset"; const apiKey = "sk-live-EXAMPLEKEY123456";\n', patch)
    expect(applied.ok).toBe(true)
    if (applied.ok) {
      expect(applied.text).toContain('const label = "password reset"')
      expect(applied.text).toContain('process.env.API_KEY')
      expect(applied.text).not.toContain('EXAMPLEKEY')
    }
    expect(JSON.stringify(patch)).not.toContain('EXAMPLEKEY')
  })

  it('يعطّل eval بمعرّف واحد ويرفض استدعاءً مركباً', () => {
    const simple = applySafePatch('  return eval(code);\n', { kind: 'disable-eval', file: 'src/auth.js', line: 1 })
    expect(simple.ok).toBe(true)
    if (simple.ok) expect(simple.text).toBe("  throw new Error('eval disabled by Octopus security patch: review required');\n")
    const nested = applySafePatch('return foo(eval(code));\n', { kind: 'disable-eval', file: 'src/auth.js', line: 1 })
    expect(nested.ok).toBe(false)
  })

  it('لا يطبّق رقعة SQL قديمة تضع ? بلا ربط قيمة (F02)', () => {
    const applied = applySafePatch('  return "SELECT * FROM users WHERE id = " + id;\n', { kind: 'sql-placeholder', file: 'src/query.js', line: 1 })
    expect(applied.ok).toBe(false)
  })

  it('يضيف import os لرقعة Python إن غاب (F02)', () => {
    const patch = { kind: 'literal-to-env' as const, file: 'a.py', line: 1, envName: 'API_KEY', style: 'python' as const }
    const bare = applySafePatch('API_KEY = "sk_live_abcdef123456"\n', patch)
    expect(bare.ok && bare.text).toBe('import os\nAPI_KEY = os.environ["API_KEY"]\n')
    const present = applySafePatch('API_KEY = "sk_live_abcdef123456"\nimport sys, os\n', patch)
    expect(present.ok && present.text.startsWith('API_KEY')).toBe(true)
  })

  it('يحوّل innerHTML إلى textContent', () => {
    const patch = { kind: 'replace-span' as const, file: 'src/render.js', line: 1, search: '.innerHTML', replace: '.textContent' }
    const applied = applySafePatch('el.innerHTML = name;\n', patch)
    expect(applied.ok).toBe(true)
    if (applied.ok) expect(applied.text).toBe('el.textContent = name;\n')
  })
})
