import { describe, expect, it } from 'vitest'
import { consultRole } from '../src/core/orchestrator/role-consult'
import type { CompletionRequest, LlmProvider } from '../src/core/providers/types'

function provider(answer: string, seen: CompletionRequest[] = []): LlmProvider {
  return {
    id: 'fake', models: ['m'],
    async *complete(request: CompletionRequest) {
      seen.push(request)
      yield { type: 'text', text: answer }
      yield { type: 'done', finishReason: 'stop' }
    }
  } as unknown as LlmProvider
}

describe('model role consultation', () => {
  it('drops an answer that imitates a tool call (seen live from Claude Code with tools disabled)', async () => {
    const note = await consultRole(provider('<invoke name="Read"> <parameter name="file_path">src/a.js</parameter>'), 'm', 'fix', ['src/a.js: eval\n- eval(code)'])
    expect(note).toBeNull()
  })

  it('fences repository content and states that the role has no tools', async () => {
    const seen: CompletionRequest[] = []
    const note = await consultRole(provider('Replace eval with JSON.parse.', seen), 'm', 'fix', ['src/a.js: eval\n- eval(code)'])
    expect(note).toBe('دور الإصلاح: Replace eval with JSON.parse.')
    expect(seen[0].messages[0].content).toMatch(/no tools/)
    expect(seen[0].messages[1].content).toMatch(/^<<<UNTRUSTED [0-9a-f]+>>>/)
  })
})
