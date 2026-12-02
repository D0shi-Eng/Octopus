/** اختبارات حدود الأمان لعيوب المراجعة المستقلة (Codex) — كل اختبار يثبّت سلوك الحد لا شكل الدالة. */
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { windowsScriptCandidates } from '../src/core/skills/safe-file'

describe('S01: helper script never resolves from the working directory', () => {
  it('only offers packaged resources and the code tree', () => {
    const cwd = process.cwd()
    const list = windowsScriptCandidates(path.join('C:', 'app', 'out', 'main'), path.join('C:', 'app', 'resources'))
    expect(list[0]).toBe(path.join('C:', 'app', 'resources', 'win-safe-file.ps1'))
    expect(list.some((item) => item === path.join(cwd, 'scripts', 'win-safe-file.ps1') && !item.startsWith(path.join('C:', 'app')))).toBe(false)
    expect(list.every((item) => item.startsWith(path.join('C:', 'app')) || item.startsWith(path.resolve('C:/')))).toBe(true)
  })
})

describe('S03: model output cannot impersonate a trusted engine', () => {
  it('namespaces rule IDs, keeps the model engine, and rejects unknown files', async () => {
    const { findingsFromText } = await import('../src/core/agents/parse-findings')
    const { engineOf } = await import('../src/core/verify/classify')
    const { verifyFindings } = await import('../src/core/verify/pipeline')
    const raw = JSON.stringify({ findings: [
      { ruleId: 'npm-audit', severity: 'high', title: 't', explanation: 'e', suggestion: 's', file: 'package.json', line: 1 },
      { ruleId: 'sem.js.eval', severity: 'high', title: 't', explanation: 'e', suggestion: 's', file: 'ghost.js', line: 1 }
    ] })
    const found = findingsFromText('agent', raw, new Set(['package.json']))
    expect(found).toHaveLength(1)
    expect(found[0].ruleId).toBe('model.npm-audit')
    expect(engineOf(found[0])).toBe('model')
    const out = verifyFindings({ findings: found, semantic: [], texts: new Map([['package.json', '{"name":"x"}']]) })
    expect(out.kept.concat(out.rejected).every((f) => f.verification?.verdict !== 'confirmed')).toBe(true)
  })
})
