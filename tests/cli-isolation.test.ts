import { existsSync, readdirSync } from 'node:fs'
import { describe, expect, it, vi } from 'vitest'

// S08: أداة المزوّد لا تُشغَّل في مجلد المشروع أبداً؛ مجلد عمل مؤقت فارغ يُحذف بعدها.
const seen: Array<{ cwd?: string; entries: string[]; args: string[] }> = []
vi.mock('../src/core/cli/exec', () => ({
  invocationAllowed: () => true,
  runSpec: async (_bin: string, args: string[], _t: number, cwd?: string) => {
    seen.push({ cwd, entries: cwd ? readdirSync(cwd) : [], args })
    return { exitCode: 0, stdout: 'ok', stderr: '', output: 'ok', timedOut: false }
  }
}))

describe('vendor CLI sessions are isolated from the project (S08)', () => {
  it('every CLI runs in an empty temporary folder that is removed afterwards', async () => {
    const { CLI_SPECS } = await import('../src/core/cli/specs')
    const { createCliProvider } = await import('../src/core/cli/provider')
    for (const spec of CLI_SPECS) {
      const provider = createCliProvider(spec, spec.binaries[0], spec.defaultModel)
      for await (const _part of provider.complete({ model: spec.defaultModel, messages: [{ role: 'user', content: 'hi' }] } as never)) void _part
    }
    expect(seen.length).toBe(CLI_SPECS.length)
    for (const run of seen) {
      expect(run.cwd).toMatch(/octopus-cli-/)
      expect(run.entries).toEqual([])
      expect(existsSync(run.cwd!)).toBe(false)
    }
  })

  it('Claude Code gets no tools, no settings, memory files or MCP servers', async () => {
    const { CLI_SPECS } = await import('../src/core/cli/specs')
    const args = CLI_SPECS.find((spec) => spec.id === 'claude')!.promptArgs('sonnet').args
    expect(args[args.indexOf('--tools') + 1]).toBe('')
    expect(args[args.indexOf('--setting-sources') + 1]).toBe('')
    expect(args).toContain('--strict-mcp-config')
  })
})
