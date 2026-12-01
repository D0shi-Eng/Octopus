/** تشغيل الأداة الرسمية بمصفوفة وسائط. بلا صدفة وبلا تمرير مفاتيح API. */

import path from 'node:path'
import { spawnCaptured } from '../tools/spawn-file'
import { candidateNames } from './locate'
import type { CliSpec } from './specs'
import type { CliRunResult } from './types'

const STRIP = /^(ANTHROPIC_API_KEY|OPENAI_API_KEY|CODEX_API_KEY|XAI_API_KEY|GEMINI_API_KEY|GOOGLE_API_KEY|DASHSCOPE_API_KEY|DEEPSEEK_API_KEY|ZHIPU_API_KEY|CLAUDE_CODE_OAUTH_TOKEN)$/

export function sanitizedEnv(source: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv {
  const next: NodeJS.ProcessEnv = {}
  for (const [key, value] of Object.entries(source)) {
    if (!STRIP.test(key)) next[key] = value
  }
  return next
}

export function invocationAllowed(bin: string, spec: CliSpec): boolean {
  const base = path.basename(bin).toLowerCase()
  const names = spec.binaries.flatMap((name) => [...candidateNames(name, 'win32'), ...candidateNames(name, 'linux')])
  return names.some((name) => name.toLowerCase() === base)
}

export async function runSpec(bin: string, args: string[], timeoutMs: number, cwd?: string, stdin?: string): Promise<CliRunResult> {
  if (args.some((arg) => /[\0\r\n]/.test(arg)) || (stdin != null && stdin.includes('\0'))) {
    return { exitCode: null, output: 'وسيط غير مقبول', stdout: '', stderr: 'وسيط غير مقبول', timedOut: false }
  }
  const result = await spawnCaptured(bin, args, { cwd, timeoutMs, env: sanitizedEnv(), stdin })
  return {
    exitCode: result.exitCode,
    stdout: result.stdout.slice(-12_000),
    stderr: result.stderr.slice(-4_000),
    output: `${result.stdout}${result.stderr}`.slice(-12_000),
    timedOut: result.timedOut
  }
}
