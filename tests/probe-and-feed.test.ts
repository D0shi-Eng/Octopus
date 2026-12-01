import { describe, expect, it } from 'vitest'
import { FixSession } from '@core/orchestrator/fix-session'
import { consultRole } from '@core/orchestrator/role-consult'
import { probeModels } from '@core/providers/model-probe'
import { ScriptedProvider } from '@core/providers/scripted'
import { findingsFromSemgrep, semgrepArgs } from '@core/scanners/external'
import { checkUpdateFeed } from '@core/update/feed'

describe('قبول النماذج والتحديث وsemgrep', () => {
  it('يفصل المعرّف الظاهر عن المعرّف الذي يرجعه الحساب', async () => {
    const fetchImpl = (async () => new Response(JSON.stringify({ data: [{ id: 'gpt-6.1-sol' }] }), { status: 200 })) as typeof fetch
    const probe = await probeModels({
      kind: 'openai-compatible',
      baseUrl: 'https://api.openai.com/v1',
      apiKey: 'test',
      listed: ['gpt-6.1-sol', 'gpt-6-luna'],
      fetchImpl
    })
    expect(probe.accepted).toEqual(['gpt-6.1-sol'])
    expect(probe.rejected).toEqual(['gpt-6-luna'])
    expect(probe.error).toBeUndefined()
  })

  it('يبني أمر semgrep بلا شبكة ويقرأ JSON', () => {
    const args = semgrepArgs('catalog/semgrep/offline.yml')
    expect(args).toEqual(expect.arrayContaining(['--metrics=off', '--config', 'catalog/semgrep/offline.yml']))
    expect(args.some((arg) => arg.includes('http'))).toBe(false)
    const findings = findingsFromSemgrep(JSON.stringify({ results: [{ check_id: 'octopus-eval', path: 'C:/app/src/a.js', start: { line: 2 }, extra: { message: 'eval', severity: 'ERROR' } }] }), 'C:/app', 'en')
    expect(findings?.[0]?.ruleId).toBe('semgrep-octopus-eval')
    expect(findings?.[0]?.file?.replaceAll('\\', '/')).toBe('src/a.js')
  })

  it('لا ينزّل تحديثاً بلا خلاصة، ويقارن الإصدار عند وجودها', async () => {
    expect((await checkUpdateFeed('0.1.1', undefined)).state).toBe('disabled')
    const fetchImpl = (async () => new Response(JSON.stringify({ version: '0.1.2' }), { status: 200 })) as typeof fetch
    const next = await checkUpdateFeed('0.1.1', 'https://updates.example/octopus', fetchImpl)
    expect(next.state).toBe('available')
    expect(next.detail).toBe('0.1.2')
  })

  it('يستشير دور الإصلاح دون أن يكتب رقعة', async () => {
    const provider = new ScriptedProvider([() => [{ type: 'text', text: 'The local patch is enough.' }, { type: 'done', finishReason: 'stop' }]])
    const note = await consultRole(provider, 'mock', 'fix', ['src/a.js:abc'])
    expect(note).toContain('The local patch is enough.')
    expect(provider.calls[0]?.messages[0]?.content).toContain('Do not write code')
    expect(new FixSession({ root: 'unused', catalog: [] }).root).toBe('unused')
  })
})