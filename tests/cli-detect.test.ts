import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { detectClis } from '@core/cli/detect'
import { findInPath } from '@core/cli/locate'
import { sanitizedEnv } from '@core/cli/exec'
import type { CliProbe } from '@core/cli/types'

function probe(map: Record<string, { exitCode: number; output: string }>, present: string[]): CliProbe {
  return {
    async locate(binaries) {
      return present.find((name) => binaries.includes(name)) ?? null
    },
    async run(_bin, args) {
      const key = args.join(' ')
      const hit = map[key]
      return { exitCode: hit?.exitCode ?? 1, output: hit?.output ?? '', timedOut: false }
    }
  }
}

describe('كشف أدوات سطر الأوامر', () => {
  it('يميّز الغياب والتثبيت والدخول دون ادّعاء جلسة للأدوات بلا أمر حالة', async () => {
    const reports = await detectClis(
      probe(
        {
          'auth status': { exitCode: 0, output: '{"loggedIn": true}' },
          'login status': { exitCode: 1, output: 'not logged in' },
          models: { exitCode: 0, output: 'You are logged in with SuperGrok' }
        },
        ['claude', 'codex', 'grok', 'openai']
      )
    )
    const byId = Object.fromEntries(reports.map((item) => [item.id, item]))
    expect(byId.claude.state).toBe('logged-in')
    expect(byId.claude.selectable).toBe(true)
    expect(byId.codex.state).toBe('installed')
    expect(byId.codex.selectable).toBe(false)
    expect(byId.grok.state).toBe('logged-in')
    expect(byId.openai.selectable).toBe(false)
    expect(byId.qwen.state).toBe('missing')
    expect(byId.zcode.state).toBe('missing')
    expect(byId.zcode.detailAr).toContain('zcode')
    expect(byId.gemini.selectable).toBe(false)
  })

  it('يجد npm.cmd على ويندوز بلا صدفة', () => {
    const root = path.win32.join('C:\\Tools', 'npm')
    const found = findInPath({
      names: ['npm'],
      pathEnv: 'C:\\Windows',
      extraDirs: [root],
      platform: 'win32',
      exists: (full) => full === path.win32.join(root, 'npm.cmd')
    })
    expect(found?.endsWith('npm.cmd')).toBe(true)
  })

  it('لا ينسخ مفاتيح API إلى بيئة الأداة', () => {
    const env = sanitizedEnv({ PATH: '/bin', XAI_API_KEY: 'secret', OPENAI_API_KEY: 'secret', HOME: '/home/me' })
    expect(env.XAI_API_KEY).toBeUndefined()
    expect(env.OPENAI_API_KEY).toBeUndefined()
    expect(env.HOME).toBe('/home/me')
  })
})
